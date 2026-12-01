# StockSync: project status

## Done
- **Backend (Django 5.2 + DRF, `backend/`)**: done and verified.
  - Models: organizations, users and roles, categories, products, the immutable inventory ledger, orders, suppliers, purchase orders and goods receipts, the audit log, and idempotency records.
  - Database CHECK constraints stop negative stock and over-reservation.
  - Postgres triggers block UPDATE and DELETE on the ledger and the audit log.
  - Order state machine with row-locked reservation, in deadlock-safe lock order. Confirm, fulfil and cancel are idempotent.
  - Partial or full goods receiving that cannot over-receive.
  - `Idempotency-Key` replay, with concurrent duplicates handled.
  - CSV import (all-or-nothing) and CSV export (escaped against formula injection).
  - Analytics built from real records, an OpenAPI schema at `/api/docs`, and JWT auth with the refresh token in an HttpOnly cookie.
  - `python manage.py seed_demo --reset` creates the demo organization.
  - Measured: 87 pytest tests pass against PostgreSQL 16, in about 2 minutes 10 seconds. They include real multi-thread races for the last unit, oversell, deadlock, idempotency and receiving. ruff and mypy are clean.
- **Design**: `PRODUCT.md` and `DESIGN.md` set out the tokens, type, layout and component rules.
- **Frontend (`frontend/`)**: partly built.
  - Done: Vite, React, TypeScript and Tailwind v4 setup; the API client with refresh handling; auth context; UI kit (buttons, form fields, badges, panels, data table with a mobile layout, pagination, dialog, toasts); app shell with sidebar and mobile drawer; landing page; login, register and onboarding screens; dashboard; sales chart.

## Remaining
1. Frontend pages that `App.tsx` imports but that do not exist yet:
   - products: list, detail with history and adjust dialog, form with CSV import
   - orders: list, create, detail, invoice
   - suppliers: list, detail, form
   - purchase orders: list, create, detail with receiving
   - Analytics, AuditLog, Settings (organization, team, profile, categories), NotFound
2. Run `npm run lint`, `npm run typecheck` and `npm run build`, and fix what they report.
3. Playwright workflows, plus screenshots at mobile, tablet and desktop sizes.
4. Deployment and docs: `vercel.json` for both apps, Dockerfile and docker-compose, and a README with architecture and ER diagrams, the API and concurrency write-up, and measured results.

## Local dev
- Postgres runs in Docker container `stocksync-postgres` on port **5442**. Ports 5432 and 5433 were already taken by other containers.
- Backend: `cd backend && .venv/Scripts/python manage.py runserver 8010`
- Frontend: `cd frontend && npm run dev`. Vite proxies `/api` to `:8010`.
