import json
import os

from fastapi import Depends, FastAPI, Header, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, EmailStr, Field

from backend_common.auth import generate_user_id, hash_password, issue_access_token, verify_access_token, verify_password
from backend_common.database import (
    create_billing_session,
    create_job,
    create_user,
    get_billing_session_for_user,
    get_entitlement,
    get_free_plan,
    get_job_for_user,
    get_plan,
    get_study_data,
    get_user_by_email,
    get_user_by_id,
    initialize_database,
    load_sample_plans,
    save_entitlement,
    save_study_data,
    summarize_analytics,
    update_billing_session,
)
from backend_common.mtn_momo import MTNMoMoError, get_mtn_momo_config, get_request_to_pay_status, is_mtn_momo_configured, request_to_pay

SANDBOX_REQUEST_TO_PAY_PROFILES = [
    {
        "key": "success",
        "label": "Success",
        "msisdn": "46733123464",
        "expectedStatus": "SUCCESSFUL",
        "description": "Simulates a successful payment after status refresh.",
    },
    {
        "key": "failed",
        "label": "Failed",
        "msisdn": "46733123450",
        "expectedStatus": "FAILED",
        "description": "Simulates a payment failure.",
    },
    {
        "key": "rejected",
        "label": "Rejected",
        "msisdn": "46733123451",
        "expectedStatus": "REJECTED",
        "description": "Simulates the payer rejecting the payment.",
    },
    {
        "key": "expired",
        "label": "Expired",
        "msisdn": "46733123452",
        "expectedStatus": "EXPIRED",
        "description": "Simulates a payment request expiring.",
    },
    {
        "key": "ongoing",
        "label": "Ongoing",
        "msisdn": "46733123453",
        "expectedStatus": "ONGOING",
        "description": "Simulates a payment that remains in progress.",
    },
    {
        "key": "delayed",
        "label": "Delayed",
        "msisdn": "46733123454",
        "expectedStatus": "PENDING",
        "description": "Simulates a delayed response that may stay pending for longer.",
    },
]


class AuthRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)


class EntitlementUpdate(BaseModel):
    plan_id: str = Field(alias="planId")


class StudyDataUpdate(BaseModel):
    data: dict


class JobRequest(BaseModel):
    job_type: str = Field(alias="jobType")
    payload: dict


class BillingSessionRequest(BaseModel):
    plan_id: str = Field(alias="planId")
    mobile_number: str | None = Field(default=None, alias="mobileNumber")


def sanitize_user(user: dict):
    return {
        "id": user["id"],
        "email": user["email"],
        "createdAt": user["createdAt"],
        "updatedAt": user["updatedAt"],
    }


def build_auth_response(user: dict):
    return {
        "token": issue_access_token(user),
        "user": sanitize_user(user),
    }


def get_current_user(authorization: str | None = Header(default=None)):
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")

    payload = verify_access_token(authorization.split(" ", 1)[1])
    if not payload:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid or expired token")

    user = get_user_by_id(payload["sub"])
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return user


def require_user_access(user_id: str, current_user: dict = Depends(get_current_user)):
    if current_user["id"] != user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User mismatch")
    return current_user


def parse_plan_amount(plan: dict):
    amount_value = plan.get("amountValue")
    if amount_value:
        return str(amount_value), plan.get("currencyCode", "SZL")
    numeric = "".join(char for char in plan["priceLabel"] if char.isdigit() or char == ".")
    return numeric or "0", plan.get("currencyCode", "SZL")


def grant_entitlement_for_session(session: dict):
    if not session or not session.get("planId"):
        return None
    plan = get_plan(session["planId"])
    return save_entitlement(session["userId"], plan)


def sync_billing_session(session: dict):
    if not session or session["provider"] != "mtn_momo" or not session.get("providerReference"):
        return session
    if session["status"] == "completed":
        return session

    try:
        provider_status = get_request_to_pay_status(session["providerReference"])
    except MTNMoMoError as error:
        return update_billing_session(
            session["id"],
            metadata_json=json.dumps({
                **session["metadata"],
                "statusCheckError": str(error),
            }),
        )

    status_value = str(provider_status.get("status", "PENDING")).upper()
    next_session_status = session["status"]
    if status_value == "SUCCESSFUL":
        next_session_status = "completed"
    elif status_value in {"FAILED", "REJECTED", "TIMEOUT", "CANCELLED"}:
        next_session_status = "failed"

    updated = update_billing_session(
        session["id"],
        status=next_session_status,
        provider_status=status_value,
        metadata_json=json.dumps({
            **session["metadata"],
            "providerStatusPayload": provider_status,
        }),
    )

    if status_value == "SUCCESSFUL":
        grant_entitlement_for_session(updated)
    return updated


app = FastAPI(title="Khumbuto API", version="0.3.0")

origins = [origin.strip() for origin in os.getenv("KHUMBUTO_ALLOWED_ORIGINS", "*").split(",") if origin.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins if origins else ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
def startup():
    initialize_database()


@app.get("/health")
def health():
    config = get_mtn_momo_config()
    return {
        "status": "ok",
        "mtnMomoConfigured": is_mtn_momo_configured(),
        "mtnMomoTargetEnvironment": config["target_environment"],
        "mtnMomoCurrency": config["currency"],
    }


@app.get("/v1/plans")
def plans():
    return {"plans": load_sample_plans()}


@app.get("/v1/billing/sandbox-profiles")
def billing_sandbox_profiles():
    config = get_mtn_momo_config()
    return {
        "targetEnvironment": config["target_environment"],
        "currency": config["currency"],
        "profiles": SANDBOX_REQUEST_TO_PAY_PROFILES,
    }


@app.post("/v1/auth/register")
def register(payload: AuthRequest):
    if get_user_by_email(payload.email):
        raise HTTPException(status_code=409, detail="Email already registered")

    user = create_user(
        generate_user_id(),
        payload.email,
        hash_password(payload.password),
    )
    save_entitlement(user["id"], get_free_plan())
    return build_auth_response(user)


@app.post("/v1/auth/login")
def login(payload: AuthRequest):
    user = get_user_by_email(payload.email)
    if not user or not verify_password(payload.password, user["passwordHash"]):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    return build_auth_response(user)


@app.get("/v1/auth/me")
def me(current_user: dict = Depends(get_current_user)):
    return {"user": sanitize_user(current_user)}


@app.get("/v1/users/{user_id}/entitlement")
def entitlement(user_id: str, current_user: dict = Depends(require_user_access)):
    return get_entitlement(user_id)


@app.post("/v1/users/{user_id}/entitlement")
def update_entitlement(user_id: str, payload: EntitlementUpdate, current_user: dict = Depends(require_user_access)):
    if payload.plan_id.startswith("premium"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Premium entitlements must come from billing webhooks")
    plan = get_plan(payload.plan_id)
    return save_entitlement(user_id, plan)


@app.get("/v1/users/{user_id}/study-data")
def study_data(user_id: str, current_user: dict = Depends(require_user_access)):
    return get_study_data(user_id)


@app.put("/v1/users/{user_id}/study-data")
def put_study_data(user_id: str, payload: StudyDataUpdate, current_user: dict = Depends(require_user_access)):
    return save_study_data(user_id, payload.data)


@app.get("/v1/users/{user_id}/analytics")
def analytics(user_id: str, current_user: dict = Depends(require_user_access)):
    return summarize_analytics(user_id)


@app.post("/v1/users/{user_id}/jobs")
def queue_job(user_id: str, payload: JobRequest, current_user: dict = Depends(require_user_access)):
    return create_job(user_id, payload.job_type, payload.payload)


@app.get("/v1/jobs/{job_id}")
def read_job(job_id: int, current_user: dict = Depends(get_current_user)):
    job = get_job_for_user(job_id, current_user["id"])
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return job


@app.post("/v1/billing/checkout-session")
def create_checkout_session(payload: BillingSessionRequest, current_user: dict = Depends(get_current_user)):
    plan = get_plan(payload.plan_id)
    if plan["tier"] != "premium":
        raise HTTPException(status_code=400, detail="Checkout is only required for premium plans")

    amount, currency = parse_plan_amount(plan)

    if is_mtn_momo_configured():
        if not payload.mobile_number:
            raise HTTPException(status_code=400, detail="A mobile number is required for MTN MoMo checkout")
        session = create_billing_session(
            current_user["id"],
            plan["id"],
            "checkout",
            provider="mtn_momo",
            amount=amount,
            currency=currency,
            customer_msisdn=payload.mobile_number,
            checkout_url="",
            provider_status="pending",
            metadata={
                "instructions": "Approve the payment request on the customer's MTN MoMo phone.",
                "provider": "MTN MoMo",
            },
        )
        try:
            config = get_mtn_momo_config()
            callback_url = None
            if config["callback_base_url"]:
                callback_url = f"{config['callback_base_url']}/v1/webhooks/mtn-momo/{session['id']}"
            payment_request = request_to_pay(
                amount=amount,
                mobile_number=payload.mobile_number,
                external_id=session["id"],
                payer_message="Khumbuto Premium",
                payee_note=f"{plan['statusLabel']} for Khumbuto",
                callback_url=callback_url,
            )
            return update_billing_session(
                session["id"],
                provider_reference=payment_request["referenceId"],
                provider_status=payment_request["status"],
                customer_msisdn=payment_request["normalizedMsisdn"],
                metadata_json=json.dumps({
                    **session["metadata"],
                    "instructions": (
                        f"Sandbox payment request created for {payment_request['normalizedMsisdn']}. "
                        "No real phone prompt is sent in MTN sandbox. Refresh payment status to observe the test outcome."
                        if config["target_environment"] == "sandbox"
                        else f"Payment request sent to {payment_request['normalizedMsisdn']}. Approve it on the phone, then refresh payment status if needed."
                    ),
                    "targetEnvironment": config["target_environment"],
                }),
            )
        except MTNMoMoError as error:
            return update_billing_session(
                session["id"],
                status="failed",
                provider_status="error",
                metadata_json=json.dumps({
                    **session["metadata"],
                    "error": str(error),
                }),
            )

    if payload.mobile_number:
        raise HTTPException(status_code=400, detail="MTN MoMo is not configured on the server yet")

    return create_billing_session(current_user["id"], plan["id"], "checkout")


@app.post("/v1/billing/portal-session")
def create_portal_session(current_user: dict = Depends(get_current_user)):
    return create_billing_session(current_user["id"], None, "portal")


@app.get("/v1/billing/sessions/{session_id}")
def get_billing_session_status(session_id: str, current_user: dict = Depends(get_current_user)):
    session = get_billing_session_for_user(session_id, current_user["id"])
    if not session:
        raise HTTPException(status_code=404, detail="Billing session not found")
    return sync_billing_session(session)


@app.get("/v1/users/{user_id}/bootstrap")
def bootstrap(user_id: str, current_user: dict = Depends(require_user_access)):
    return {
        "plans": load_sample_plans(),
        "entitlement": get_entitlement(user_id) or get_free_plan(),
        "studyData": get_study_data(user_id),
        "analytics": summarize_analytics(user_id),
    }
