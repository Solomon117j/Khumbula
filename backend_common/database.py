import json
import os
import secrets
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path


ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = ROOT_DIR / "runtime" / "khumbuto_prod.db"
PLANS_PATH = ROOT_DIR / "data" / "samplePlans.json"


def utc_now():
    return datetime.now(timezone.utc).isoformat()


def get_db_path():
    configured = os.getenv("KHUMBUTO_DB_PATH")
    return Path(configured) if configured else DEFAULT_DB_PATH


def ensure_parent_dir(path: Path):
    path.parent.mkdir(parents=True, exist_ok=True)


@contextmanager
def get_connection():
    db_path = get_db_path()
    ensure_parent_dir(db_path)
    connection = sqlite3.connect(db_path)
    connection.row_factory = sqlite3.Row
    try:
        yield connection
        connection.commit()
    finally:
        connection.close()


def ensure_column(connection, table_name: str, column_name: str, definition: str):
    rows = connection.execute(f"PRAGMA table_info({table_name})").fetchall()
    if any(row["name"] == column_name for row in rows):
        return
    connection.execute(f"ALTER TABLE {table_name} ADD COLUMN {column_name} {definition}")


def initialize_database():
    with get_connection() as connection:
        cursor = connection.cursor()
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY,
                email TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS entitlements (
                user_id TEXT PRIMARY KEY,
                plan_id TEXT NOT NULL,
                tier TEXT NOT NULL,
                billing_cycle TEXT,
                status_label TEXT NOT NULL,
                price_label TEXT NOT NULL,
                features_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS study_data (
                user_id TEXT PRIMARY KEY,
                payload_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS jobs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT NOT NULL,
                job_type TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                status TEXT NOT NULL,
                result_json TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )
        cursor.execute(
            """
            CREATE TABLE IF NOT EXISTS billing_sessions (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                plan_id TEXT,
                session_type TEXT NOT NULL,
                status TEXT NOT NULL,
                checkout_url TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            )
            """
        )

        ensure_column(connection, "billing_sessions", "provider", "TEXT NOT NULL DEFAULT 'mock'")
        ensure_column(connection, "billing_sessions", "amount", "TEXT")
        ensure_column(connection, "billing_sessions", "currency", "TEXT")
        ensure_column(connection, "billing_sessions", "customer_msisdn", "TEXT")
        ensure_column(connection, "billing_sessions", "provider_reference", "TEXT")
        ensure_column(connection, "billing_sessions", "provider_status", "TEXT")
        ensure_column(connection, "billing_sessions", "metadata_json", "TEXT NOT NULL DEFAULT '{}'")


def load_sample_plans():
    with PLANS_PATH.open("r", encoding="utf-8") as handle:
        payload = json.load(handle)
    return payload.get("plans", [])


def get_plan(plan_id: str):
    plans = load_sample_plans()
    for plan in plans:
        if plan["id"] == plan_id:
            return plan
    return plans[0]


def get_free_plan():
    return get_plan("free")


def create_user(user_id: str, email: str, password_hash: str):
    created_at = utc_now()
    with get_connection() as connection:
        connection.execute(
            """
            INSERT INTO users (id, email, password_hash, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?)
            """,
            (user_id, email.lower(), password_hash, created_at, created_at),
        )
    return get_user_by_id(user_id)


def get_user_by_email(email: str):
    with get_connection() as connection:
        row = connection.execute(
            "SELECT * FROM users WHERE email = ?",
            (email.lower(),),
        ).fetchone()
    if not row:
        return None
    return {
        "id": row["id"],
        "email": row["email"],
        "passwordHash": row["password_hash"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def get_user_by_id(user_id: str):
    with get_connection() as connection:
        row = connection.execute(
            "SELECT * FROM users WHERE id = ?",
            (user_id,),
        ).fetchone()
    if not row:
        return None
    return {
        "id": row["id"],
        "email": row["email"],
        "passwordHash": row["password_hash"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def get_entitlement(user_id: str):
    with get_connection() as connection:
        row = connection.execute(
            "SELECT * FROM entitlements WHERE user_id = ?",
            (user_id,),
        ).fetchone()

    if not row:
        return get_free_plan()

    return {
        "id": row["plan_id"],
        "tier": row["tier"],
        "billingCycle": row["billing_cycle"],
        "statusLabel": row["status_label"],
        "priceLabel": row["price_label"],
        "features": json.loads(row["features_json"]),
        "userId": user_id,
        "updatedAt": row["updated_at"],
    }


def save_entitlement(user_id: str, plan: dict):
    payload = (
        user_id,
        plan["id"],
        plan["tier"],
        plan.get("billingCycle"),
        plan["statusLabel"],
        plan["priceLabel"],
        json.dumps(plan["features"]),
        utc_now(),
    )
    with get_connection() as connection:
        connection.execute(
            """
            INSERT INTO entitlements (
                user_id, plan_id, tier, billing_cycle, status_label,
                price_label, features_json, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                plan_id = excluded.plan_id,
                tier = excluded.tier,
                billing_cycle = excluded.billing_cycle,
                status_label = excluded.status_label,
                price_label = excluded.price_label,
                features_json = excluded.features_json,
                updated_at = excluded.updated_at
            """,
            payload,
        )
    return get_entitlement(user_id)


def get_study_data(user_id: str):
    with get_connection() as connection:
        row = connection.execute(
            "SELECT payload_json, updated_at FROM study_data WHERE user_id = ?",
            (user_id,),
        ).fetchone()

    if not row:
        return {
            "userId": user_id,
            "data": {"lectures": [], "cards": []},
            "updatedAt": None,
        }

    return {
        "userId": user_id,
        "data": json.loads(row["payload_json"]),
        "updatedAt": row["updated_at"],
    }


def save_study_data(user_id: str, data: dict):
    updated_at = utc_now()
    with get_connection() as connection:
        connection.execute(
            """
            INSERT INTO study_data (user_id, payload_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                payload_json = excluded.payload_json,
                updated_at = excluded.updated_at
            """,
            (user_id, json.dumps(data), updated_at),
        )
    return get_study_data(user_id)


def summarize_analytics(user_id: str):
    study_data = get_study_data(user_id)["data"]
    lectures = study_data.get("lectures", [])
    cards = study_data.get("cards", [])
    due_count = 0
    now = datetime.now(timezone.utc)
    for card in cards:
        try:
            if datetime.fromisoformat(card["dueDate"].replace("Z", "+00:00")) <= now:
                due_count += 1
        except Exception:
            continue

    return {
        "userId": user_id,
        "lectureCount": len(lectures),
        "cardCount": len(cards),
        "dueCount": due_count,
    }


def create_job(user_id: str, job_type: str, payload: dict):
    created_at = utc_now()
    with get_connection() as connection:
        cursor = connection.execute(
            """
            INSERT INTO jobs (user_id, job_type, payload_json, status, result_json, created_at, updated_at)
            VALUES (?, ?, ?, 'pending', NULL, ?, ?)
            """,
            (user_id, job_type, json.dumps(payload), created_at, created_at),
        )
        job_id = cursor.lastrowid
    return get_job(job_id)


def get_job(job_id: int):
    with get_connection() as connection:
        row = connection.execute(
            "SELECT * FROM jobs WHERE id = ?",
            (job_id,),
        ).fetchone()
    if not row:
        return None
    return {
        "id": row["id"],
        "userId": row["user_id"],
        "jobType": row["job_type"],
        "payload": json.loads(row["payload_json"]),
        "status": row["status"],
        "result": json.loads(row["result_json"]) if row["result_json"] else None,
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def get_job_for_user(job_id: int, user_id: str):
    job = get_job(job_id)
    if not job or job["userId"] != user_id:
        return None
    return job


def get_pending_jobs():
    with get_connection() as connection:
        rows = connection.execute(
            "SELECT id FROM jobs WHERE status = 'pending' ORDER BY id ASC"
        ).fetchall()
    return [get_job(row["id"]) for row in rows]


def complete_job(job_id: int, result: dict):
    updated_at = utc_now()
    with get_connection() as connection:
        connection.execute(
            """
            UPDATE jobs
            SET status = 'completed', result_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (json.dumps(result), updated_at, job_id),
        )
    return get_job(job_id)


def create_billing_session(
    user_id: str,
    plan_id: str | None,
    session_type: str,
    *,
    provider: str = "mock",
    amount: str | None = None,
    currency: str | None = None,
    customer_msisdn: str | None = None,
    provider_reference: str | None = None,
    provider_status: str | None = "pending",
    metadata: dict | None = None,
    checkout_url: str | None = None,
):
    created_at = utc_now()
    session_id = f"bill_{secrets.token_hex(8)}"
    if checkout_url is None:
        suffix = "checkout" if session_type == "checkout" else "manage"
        checkout_url = f"https://billing.khumbuto.local/{suffix}/{session_id}"
    with get_connection() as connection:
        connection.execute(
            """
            INSERT INTO billing_sessions (
                id, user_id, plan_id, session_type, status, checkout_url, created_at, updated_at,
                provider, amount, currency, customer_msisdn, provider_reference, provider_status, metadata_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                session_id,
                user_id,
                plan_id,
                session_type,
                "pending",
                checkout_url,
                created_at,
                created_at,
                provider,
                amount,
                currency,
                customer_msisdn,
                provider_reference,
                provider_status,
                json.dumps(metadata or {}),
            ),
        )
    return get_billing_session(session_id)


def get_billing_session(session_id: str):
    with get_connection() as connection:
        row = connection.execute(
            "SELECT * FROM billing_sessions WHERE id = ?",
            (session_id,),
        ).fetchone()
    if not row:
        return None
    return {
        "id": row["id"],
        "userId": row["user_id"],
        "planId": row["plan_id"],
        "sessionType": row["session_type"],
        "status": row["status"],
        "checkoutUrl": row["checkout_url"],
        "provider": row["provider"],
        "amount": row["amount"],
        "currency": row["currency"],
        "customerMsisdn": row["customer_msisdn"],
        "providerReference": row["provider_reference"],
        "providerStatus": row["provider_status"],
        "metadata": json.loads(row["metadata_json"] or "{}"),
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
    }


def get_billing_session_for_user(session_id: str, user_id: str):
    session = get_billing_session(session_id)
    if not session or session["userId"] != user_id:
        return None
    return session


def get_billing_session_by_provider_reference(provider_reference: str):
    with get_connection() as connection:
        row = connection.execute(
            "SELECT id FROM billing_sessions WHERE provider_reference = ?",
            (provider_reference,),
        ).fetchone()
    if not row:
        return None
    return get_billing_session(row["id"])


def update_billing_session(session_id: str, **fields):
    if not fields:
        return get_billing_session(session_id)

    column_map = {
        "plan_id": "plan_id",
        "status": "status",
        "checkout_url": "checkout_url",
        "provider": "provider",
        "amount": "amount",
        "currency": "currency",
        "customer_msisdn": "customer_msisdn",
        "provider_reference": "provider_reference",
        "provider_status": "provider_status",
        "metadata_json": "metadata_json",
    }
    assignments = []
    values = []
    for key, value in fields.items():
        column = column_map.get(key)
        if not column:
            continue
        assignments.append(f"{column} = ?")
        values.append(value)

    if not assignments:
        return get_billing_session(session_id)

    assignments.append("updated_at = ?")
    values.append(utc_now())
    values.append(session_id)

    with get_connection() as connection:
        connection.execute(
            f"UPDATE billing_sessions SET {', '.join(assignments)} WHERE id = ?",
            tuple(values),
        )
    return get_billing_session(session_id)


def mark_billing_session_status(session_id: str, status: str):
    return update_billing_session(session_id, status=status)
