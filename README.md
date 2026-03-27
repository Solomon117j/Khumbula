# Khumbuto Spaced Repetition Chrome Extension

Khumbuto is a study-focused Chrome extension with spaced repetition, lectures, flashcards, reminders, and a freemium billing model in emalangeni. The repo now includes a lightweight production scaffold for backend plans, entitlements, sync, and worker jobs.

## What is working now
- Chrome extension UI with popup, dashboard, and billing pages
- Local flashcard creation and SM-2 review flow
- Background reminders and desktop notifications
- Free and Premium plan UI in emalangeni
- Local billing preview with remote entitlement support when an API is configured
- Backend auth with registration, login, and signed access tokens
- MTN MoMo-ready billing session flow for Eswatini-style mobile money collection
- Docker-ready backend scaffold for plans, entitlements, study-data sync, analytics, jobs, and billing webhooks

## What is still a scaffold
- Real payment processor checkout
- Verified subscription ownership
- Real AI quiz generation
- Real PDF generation
- Production-grade monitoring and deployment automation

## Repo layout
- `manifest.json`: Chrome extension manifest
- `popup/`: quick due-card experience
- `dashboard/`: main study workflow and Premium tools
- `billing/`: settings, pricing, entitlement actions, and backend connection UI
- `scripts/`: extension storage, background logic, notifications, utilities, and backend config/client helpers
- `data/`: packaged sample lectures and pricing plans
- `api/`: FastAPI service for plans, entitlements, analytics, jobs, and study-data sync
- `webhooks/`: FastAPI webhook service for billing events
- `worker/`: background job worker for AI/export job stubs
- `backend_common/`: shared SQLite persistence layer for backend services

## Extension install
1. Open `chrome://extensions` in Chrome.
2. Enable `Developer mode`.
3. Click `Load unpacked`.
4. Select this `khumbuto` folder.
5. Open the extension popup or dashboard.

## Local backend run
1. Review `.env.example` and adjust the defaults there, or point `docker-compose.yml` at your own env file.
2. Start the services with `docker compose up --build`.
3. The API will be available on `http://127.0.0.1:8000`.
4. The billing webhook service will be available on `http://127.0.0.1:8001`.

The default docker setup shares a `khumbuto_runtime` volume so the API, worker, and webhook services use the same SQLite database file.

## One-command dev restart
Use [restart-khumbuto-dev.ps1](c:/Users/acer/Documents/UoE/Python/khumbuto/restart-khumbuto-dev.ps1) to restart the backend and relaunch a dedicated Chrome dev profile with the unpacked extension loaded from this repo.

- Auto-select Docker if Docker Desktop is running, otherwise fall back to direct Python:
  `.\restart-khumbuto-dev.ps1`
- Force Docker mode:
  `.\restart-khumbuto-dev.ps1 -BackendMode docker`
- Force Python mode:
  `.\restart-khumbuto-dev.ps1 -BackendMode python`
- Restart backend only:
  `.\restart-khumbuto-dev.ps1 -NoChrome`

The script opens a separate Chrome profile under `runtime/chrome-dev-profile` so it does not disturb your normal Chrome session.

## Connecting the extension to the backend
1. Open the billing page from the extension.
2. In `Backend and Sync`, choose `Remote backend`.
3. Set `API base URL` to `http://127.0.0.1:8000`.
4. Set a `User ID`, for example `student-demo`.
5. Click `Save Connection`.
6. Use `Pull Study Data` or `Push Local Data` as needed.

When remote mode is active:
- plan cards load from the API if available
- users must register or log in before protected API calls work
- Premium actions create checkout sessions instead of directly granting entitlements
- when MTN MoMo credentials are configured, Premium checkout can send a real request-to-pay to an MTN number
- study data syncs to the backend and falls back to local storage if the API is unavailable

## MTN MoMo setup
Set these values in your env file before starting the backend:
- `MTN_MOMO_COLLECTION_BASE_URL`
- `MTN_MOMO_TARGET_ENVIRONMENT`
- `MTN_MOMO_COLLECTION_SUBSCRIPTION_KEY`
- `MTN_MOMO_API_USER`
- `MTN_MOMO_API_KEY`
- `MTN_MOMO_CURRENCY`
- `MTN_MOMO_CALLBACK_BASE_URL`

For Eswatini production, the target environment value should match MTN Swaziland in the MTN MoMo platform. In sandbox, use `sandbox`.

To provision sandbox credentials quickly from PowerShell, use [provision-mtn-momo-sandbox.ps1](c:/Users/acer/Documents/UoE/Python/khumbuto/provision-mtn-momo-sandbox.ps1). MTN's sandbox docs indicate that:
- you must subscribe to the `Collection` product first
- sandbox API users and keys are created through the provisioning API
- sandbox callback URLs must use `http`
- sandbox test currency is `EUR`

## API endpoints
- `GET /health`
- `GET /v1/plans`
- `POST /v1/auth/register`
- `POST /v1/auth/login`
- `GET /v1/auth/me`
- `POST /v1/billing/checkout-session`
- `POST /v1/billing/portal-session`
- `GET /v1/billing/sessions/{session_id}`
- `GET /v1/users/{user_id}/bootstrap`
- `GET /v1/users/{user_id}/entitlement`
- `POST /v1/users/{user_id}/entitlement`
- `GET /v1/users/{user_id}/study-data`
- `PUT /v1/users/{user_id}/study-data`
- `GET /v1/users/{user_id}/analytics`
- `POST /v1/users/{user_id}/jobs`
- `GET /v1/jobs/{job_id}`

## Production-readiness direction
The current scaffold is set up so you can add the remaining checklist items in the right places:
- authentication in front of the API and billing pages
- server-verified entitlements instead of local preview fallback
- payment processor checkout feeding the webhook service
- managed Postgres instead of SQLite
- real AI/export job handlers in `worker/`
- logging, rate limits, error tracking, and CI/CD
