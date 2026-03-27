import json
import os

from fastapi import FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, Field

from backend_common.database import (
    get_billing_session,
    initialize_database,
    mark_billing_session_status,
    save_entitlement,
    update_billing_session,
)
from backend_common.database import get_plan


class BillingWebhookPayload(BaseModel):
    user_id: str = Field(alias="userId")
    plan_id: str = Field(alias="planId")
    session_id: str | None = Field(default=None, alias="sessionId")
    status: str = "paid"


app = FastAPI(title="Khumbuto Webhooks", version="0.3.0")


@app.on_event("startup")
def startup():
    initialize_database()


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/v1/webhooks/billing")
def billing_webhook(
    payload: BillingWebhookPayload,
    x_khumbuto_webhook_secret: str | None = Header(default=None),
):
    expected_secret = os.getenv("KHUMBUTO_WEBHOOK_SECRET", "")
    if expected_secret and x_khumbuto_webhook_secret != expected_secret:
        raise HTTPException(status_code=401, detail="Invalid webhook secret")

    if payload.status != "paid":
        raise HTTPException(status_code=400, detail="Only paid billing events can update entitlements")

    plan = get_plan(payload.plan_id)
    entitlement = save_entitlement(payload.user_id, plan)
    if payload.session_id:
        update_billing_session(payload.session_id, status="completed", provider_status="SUCCESSFUL")
        mark_billing_session_status(payload.session_id, "completed")
    return entitlement


@app.api_route("/v1/webhooks/mtn-momo/{session_id}", methods=["POST", "PUT"])
async def mtn_momo_callback(session_id: str, request: Request):
    session = get_billing_session(session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Billing session not found")

    payload = await request.json()
    provider_status = str(payload.get("status", "PENDING")).upper()
    next_status = session["status"]
    if provider_status == "SUCCESSFUL":
        next_status = "completed"
    elif provider_status in {"FAILED", "REJECTED", "TIMEOUT", "CANCELLED"}:
        next_status = "failed"

    updated = update_billing_session(
        session_id,
        status=next_status,
        provider_status=provider_status,
        metadata_json=json.dumps({
            **session["metadata"],
            "callbackPayload": payload,
        }),
    )

    if provider_status == "SUCCESSFUL" and session.get("planId"):
        save_entitlement(session["userId"], get_plan(session["planId"]))

    return {"status": "accepted", "session": updated}
