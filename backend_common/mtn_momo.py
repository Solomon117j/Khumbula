import base64
import json
import os
import re
import uuid
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


class MTNMoMoError(Exception):
    pass


def get_mtn_momo_config():
    return {
        "base_url": os.getenv("MTN_MOMO_COLLECTION_BASE_URL", "https://sandbox.momodeveloper.mtn.com").rstrip("/"),
        "target_environment": os.getenv("MTN_MOMO_TARGET_ENVIRONMENT", "sandbox"),
        "subscription_key": os.getenv("MTN_MOMO_COLLECTION_SUBSCRIPTION_KEY", "").strip(),
        "api_user": os.getenv("MTN_MOMO_API_USER", "").strip(),
        "api_key": os.getenv("MTN_MOMO_API_KEY", "").strip(),
        "currency": os.getenv("MTN_MOMO_CURRENCY", "SZL").strip() or "SZL",
        "callback_base_url": os.getenv("MTN_MOMO_CALLBACK_BASE_URL", "").rstrip("/"),
    }


def is_mtn_momo_configured():
    config = get_mtn_momo_config()
    return all([
        config["subscription_key"],
        config["api_user"],
        config["api_key"],
        config["target_environment"],
        config["base_url"],
    ])


def normalize_msisdn(raw_number: str):
    digits = re.sub(r"\D", "", raw_number or "")
    if digits.startswith("268"):
        return digits
    if len(digits) == 8:
        return f"268{digits}"
    return digits


def _decode_response(response):
    raw = response.read().decode("utf-8").strip()
    if not raw:
        return None
    try:
        return json.loads(raw)
    except json.JSONDecodeError:
        return raw


def _request(method: str, url: str, headers: dict | None = None, payload: dict | None = None):
    body = None
    if payload is not None:
        body = json.dumps(payload).encode("utf-8")

    request = Request(url, data=body, method=method)
    for key, value in (headers or {}).items():
        if value is not None:
            request.add_header(key, str(value))

    try:
        with urlopen(request, timeout=30) as response:
            return response.status, dict(response.headers.items()), _decode_response(response)
    except HTTPError as error:
        message = _decode_response(error)
        raise MTNMoMoError(f"MTN MoMo request failed with status {error.code}: {message}")
    except URLError as error:
        raise MTNMoMoError(f"Could not reach MTN MoMo: {error.reason}")


def request_access_token():
    config = get_mtn_momo_config()
    credentials = base64.b64encode(f"{config['api_user']}:{config['api_key']}".encode("utf-8")).decode("utf-8")
    _, _, payload = _request(
        "POST",
        f"{config['base_url']}/collection/token/",
        headers={
            "Authorization": f"Basic {credentials}",
            "Ocp-Apim-Subscription-Key": config["subscription_key"],
        },
    )
    if not payload or "access_token" not in payload:
        raise MTNMoMoError("MTN MoMo token response did not include an access token")
    return payload["access_token"]


def request_to_pay(*, amount: str, mobile_number: str, external_id: str, payer_message: str, payee_note: str, callback_url: str | None = None):
    config = get_mtn_momo_config()
    access_token = request_access_token()
    reference_id = str(uuid.uuid4())
    headers = {
        "Authorization": f"Bearer {access_token}",
        "X-Reference-Id": reference_id,
        "X-Target-Environment": config["target_environment"],
        "Ocp-Apim-Subscription-Key": config["subscription_key"],
        "Content-Type": "application/json",
    }
    if callback_url:
        headers["X-Callback-Url"] = callback_url

    normalized_msisdn = normalize_msisdn(mobile_number)
    payload = {
        "amount": str(amount),
        "currency": config["currency"],
        "externalId": external_id,
        "payer": {
            "partyIdType": "MSISDN",
            "partyId": normalized_msisdn,
        },
        "payerMessage": payer_message,
        "payeeNote": payee_note,
    }
    status_code, _, _ = _request(
        "POST",
        f"{config['base_url']}/collection/v1_0/requesttopay",
        headers=headers,
        payload=payload,
    )
    if status_code not in (200, 202):
        raise MTNMoMoError(f"Unexpected MTN MoMo response status {status_code}")
    return {
        "referenceId": reference_id,
        "normalizedMsisdn": normalized_msisdn,
        "status": "PENDING",
        "currency": config["currency"],
    }


def get_request_to_pay_status(reference_id: str):
    config = get_mtn_momo_config()
    access_token = request_access_token()
    _, _, payload = _request(
        "GET",
        f"{config['base_url']}/collection/v1_0/requesttopay/{reference_id}",
        headers={
            "Authorization": f"Bearer {access_token}",
            "X-Target-Environment": config["target_environment"],
            "Ocp-Apim-Subscription-Key": config["subscription_key"],
        },
    )
    if not isinstance(payload, dict):
        raise MTNMoMoError("Unexpected MTN MoMo status response")
    return payload
