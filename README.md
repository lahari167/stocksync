# StockSync

Inventory, order and supplier management for small businesses and retail stores.

## Try the demo

```bash
docker compose up --build
```

Open <http://localhost:5273> and select **Explore the demo store**. You can also sign in with one of these accounts:

| Role | Email | Password |
|---|---|---|
| Owner | `owner@demo.stocksync.dev` | `stocksync-demo` |
| Manager | `manager@demo.stocksync.dev` | `stocksync-demo` |
| Staff | `staff@demo.stocksync.dev` | `stocksync-demo` |

The demo store has 28 products, 5 suppliers and about 120 days of orders. For a public demo, see [Deployment](#deployment-vercel--neon).

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, TanStack Query, Recharts
- **Backend:** Python 3.12+, Django 5.2, Django REST Framework, SimpleJWT, drf-spectacular
- **Database:** PostgreSQL 16 locally, Neon in production
- **Tests:** pytest (against PostgreSQL) and Playwright
- **Deployment:** two Vercel projects, no workers, queues or paid services required

## Features

| Area | What it does |
|---|---|
| Inventory | Products, categories, SKUs, barcodes, pricing; on hand, reserved, available and sold; low-stock thresholds; adjustments with a mandatory reason; full movement history; search, filter, sort, paginate; CSV import and export; archive and restore |
| Orders | Multi-line orders that reserve stock on creation; confirm, fulfil, cancel; printable invoice |
| Purchasing | Supplier profiles linked to products; purchase orders; partial or full receiving; purchase history |
| Analytics | Inventory value, revenue and gross profit, low and out-of-stock lists, best sellers, trends over selectable ranges |
| Access | Organization sign-up and onboarding; owner, manager and staff roles; tenant isolation; audit log |

## Architecture

```mermaid
flowchart LR
  B[Browser<br/>React SPA] -->|static files| FE[Vercel project: frontend]
  B -->|/api/* same origin| FE
  FE -->|rewrite| API[Vercel project: backend<br/>Django WSGI function]
  API -->|pooled connection| DB[(Neon PostgreSQL)]
  CLI[Developer or CI] -->|migrate, direct connection| DB
```

```
backend/
  apps/core        permissions, tenancy mixin, error envelope, idempotency
  apps/accounts    organizations, users, JWT auth, team
  apps/inventory   products, categories, stock ledger, CSV
  apps/orders      order state machine and reservation
  apps/purchasing  suppliers, purchase orders, receiving
  apps/analytics   read-only reporting queries
  apps/audit       append-only audit log
  tests/
frontend/
  src/lib          API client, auth, formatting, types
  src/components   UI kit, data table, app shell
  src/pages        one folder per area
  e2e/             Playwright specs
```

Business rules live in `services.py` modules. Views validate input, check permissions and call a service.

## Data model

```mermaid
erDiagram
  ORGANIZATION ||--o{ USER : employs
  ORGANIZATION ||--o{ CATEGORY : has
  ORGANIZATION ||--o{ PRODUCT : stocks
  ORGANIZATION ||--o{ SUPPLIER : buys_from
  ORGANIZATION ||--o{ ORDER : sells
  ORGANIZATION ||--o{ PURCHASE_ORDER : places
  ORGANIZATION ||--o{ AUDIT_LOG : records
  ORGANIZATION ||--o{ IDEMPOTENCY_RECORD : dedupes
  CATEGORY |o--o{ PRODUCT : groups
  PRODUCT ||--o{ INVENTORY_MOVEMENT : history
  PRODUCT ||--o{ ORDER_ITEM : sold_as
  PRODUCT ||--o{ PURCHASE_ORDER_ITEM : bought_as
  ORDER ||--|{ ORDER_ITEM : contains
  SUPPLIER ||--o{ SUPPLIER_PRODUCT : offers
  PRODUCT ||--o{ SUPPLIER_PRODUCT : offered_by
  SUPPLIER ||--o{ PURCHASE_ORDER : receives
  PURCHASE_ORDER ||--|{ PURCHASE_ORDER_ITEM : contains
  PURCHASE_ORDER ||--o{ GOODS_RECEIPT : delivered_by
  GOODS_RECEIPT ||--|{ GOODS_RECEIPT_ITEM : contains
  PURCHASE_ORDER_ITEM ||--o{ GOODS_RECEIPT_ITEM : fulfils

  ORGANIZATION {
    bigint id PK
    string name
    string slug UK
    string currency
    string timezone
    int next_order_number
    int next_po_number
  }
  USER {
    bigint id PK
    string email UK
    string role "owner, manager, staff"
    bool is_active
  }
  PRODUCT {
    bigint id PK
    string sku "unique per org"
    string barcode "unique per org when set"
    decimal unit_price
    decimal unit_cost
    int on_hand ">= 0"
    int reserved ">= 0 and <= on_hand"
    int sold
    int low_stock_threshold
    bool is_archived
  }
  INVENTORY_MOVEMENT {
    bigint id PK
    string movement_type
    int on_hand_delta
    int reserved_delta
    int on_hand_after
    int reserved_after
    string reason
    string reference_label
  }
  ORDER {
    bigint id PK
    int number "unique per org"
    string status
    decimal subtotal
    decimal tax_amount
    decimal total
    decimal total_cost
  }
  ORDER_ITEM {
    int quantity "> 0"
    decimal unit_price
    decimal unit_cost "snapshot"
  }
  PURCHASE_ORDER {
    int number "unique per org"
    string status
    decimal total_cost
  }
  PURCHASE_ORDER_ITEM {
    int quantity_ordered
    int quantity_received "<= ordered"
    decimal unit_cost
  }
```

Money uses `Decimal` and `NUMERIC(12,2)` with half-up rounding. The API sends money as strings.

## Concurrency and correctness

**Row locks.** Every stock change runs in `transaction.atomic()`. It locks the order or purchase order first, then the products with `SELECT … FOR UPDATE` in ascending id order. The fixed order prevents deadlocks between orders that share products. Availability is checked after the lock, so two buyers cannot both take the last unit.

**One write path.** Only `apply_movement` changes `on_hand` or `reserved`. It writes one ledger row for each change. Catalog edits save explicit columns, so they cannot overwrite stock.

**Database backstops.** CHECK constraints reject negative stock, reservations above stock on hand and over-receipt. Triggers reject `UPDATE` and `DELETE` on the movement ledger and the audit log.

**State machines.**

```mermaid
stateDiagram-v2
  [*] --> pending: create (reserve)
  pending --> confirmed
  confirmed --> fulfilled: ship
  pending --> cancelled: release
  confirmed --> cancelled: release
```

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> ordered
  draft --> cancelled
  ordered --> cancelled
  ordered --> partially_received: receive
  ordered --> received: receive all
  partially_received --> partially_received
  partially_received --> received
```

Repeating a transition that already happened returns the current record and changes nothing. Any other illegal transition returns `409 invalid_transition`.

**Idempotency keys.** Order creation, purchase order creation, receiving and stock adjustment accept an `Idempotency-Key` header. A unique index on (organization, key) makes concurrent duplicates wait, then replay the first response with `Idempotent-Replayed: true`. A key reused with a different body returns `422`. A failed request releases its key.

## API

Interactive documentation is at `/api/docs` (Swagger) and `/api/redoc`. The OpenAPI schema is at `/api/schema`.

All endpoints except `register`, `login`, `refresh`, `logout`, `health` and the documentation need `Authorization: Bearer <access token>`.

| Resource | Endpoints | Minimum role to write |
|---|---|---|
| Auth | `POST /api/auth/{register,login,refresh,logout,change-password}`, `GET/PATCH /api/auth/me` | self |
| Organization | `GET/PATCH /api/organization`, `POST /api/organization/complete-onboarding` | owner |
| Members | `GET/POST /api/members`, `GET/PATCH /api/members/{id}` | owner (managers can read) |
| Categories | `/api/categories` (CRUD) | manager |
| Products | `GET/POST /api/products`, `GET/PATCH /api/products/{id}`, `POST …/{id}/{adjust,archive,unarchive}`, `GET …/{id}/movements`, `GET …/export`, `POST …/import` | manager |
| Movements | `GET /api/movements` | read only |
| Orders | `GET/POST /api/orders`, `GET /api/orders/{id}`, `POST …/{id}/{confirm,fulfill,cancel}` | staff (cancel: manager) |
| Suppliers | `GET/POST /api/suppliers`, `GET/PATCH /api/suppliers/{id}` | manager |
| Purchase orders | `GET/POST /api/purchase-orders`, `GET/PATCH …/{id}`, `POST …/{id}/{mark-ordered,receive,cancel}` | manager (receive: staff) |
| Analytics | `GET /api/analytics/{overview,sales,top-products,stock-alerts,categories}` | read only |
| Audit | `GET /api/audit-logs` | read only, manager and above |

Lists return `{count, page, page_size, total_pages, results}`. They accept `page`, `page_size` (up to 200), `search` and `ordering`. Categories and members are not paginated.

Errors always look like this:

```json
{ "error": { "code": "insufficient_stock", "message": "Not enough stock: …", "details": { "shortages": [] } } }
```

Records from another organization return `404`, not `403`.

## Security model

- The access token (15 minutes) stays in memory. The refresh token (7 days) is an `HttpOnly`, `SameSite=Lax` cookie scoped to `/api/auth/`.
- Refresh and logout also require `X-Requested-With`. Other endpoints do not read cookies, so Django's CSRF middleware is not used.
- A password change revokes all other sessions.
- The server enforces roles and organization scoping.
- CSV import and export guard against spreadsheet formula injection on export and reject invalid files as a whole.
- The demo workspace blocks password and team changes.

## Local setup

### With Docker

```bash
docker compose up --build
```

Open <http://localhost:5273>. The API container migrates and seeds the demo store on start. Set `DB_PORT`, `API_PORT` or `WEB_PORT` if a port is taken.

### Without Docker for the app

Requires Python 3.12+, Node 22+ and Docker for PostgreSQL.

```bash
docker compose up -d db

cd backend
python -m venv .venv
.venv/Scripts/activate        # macOS/Linux: source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
python manage.py migrate
python manage.py seed_demo
python manage.py runserver 8723

# second terminal
cd frontend
npm ci
npm run dev
```

`python manage.py seed_demo` creates the demo store. Add `--reset` to rebuild it.

### Environment variables (backend)

| Variable | Purpose |
|---|---|
| `DJANGO_SECRET_KEY` | Required when `DJANGO_DEBUG` is false |
| `DJANGO_DEBUG` | `false` in production |
| `DJANGO_ALLOWED_HOSTS` | Comma-separated host names |
| `CORS_ALLOWED_ORIGINS`, `CSRF_TRUSTED_ORIGINS` | Browser origins allowed to call the API directly |
| `DATABASE_URL` | Runtime connection (Neon pooled string) |
| `DATABASE_URL_UNPOOLED` | Used by `migrate` and `seed_demo` when set |
| `JWT_ACCESS_MINUTES`, `JWT_REFRESH_DAYS` | Token lifetimes |
| `AUTH_COOKIE_SECURE` | Defaults to true when debug is off |
| `AUTH_THROTTLE_RATE` | Login and register rate, default `20/min` |

## Deployment (Vercel + Neon)

You need a GitHub, a Vercel and a Neon account. Nothing here creates infrastructure for you. Commands are for PowerShell.

### 1. Push to GitHub

Create an empty repository on GitHub, then run in the project folder:

```powershell
git remote add origin https://github.com/<you>/stocksync.git
git push -u origin main
```

### 2. Create the database

Create a Neon project. Copy the **pooled** and the **direct** connection strings. Then create the tables and the demo store from your machine:

```powershell
cd backend
python -m venv .venv
.venv/Scripts/pip install -r requirements.txt
$env:DATABASE_URL = "<pooled connection string>"
$env:DATABASE_URL_UNPOOLED = "<direct connection string>"
$env:DJANGO_SECRET_KEY = "<long random string>"
.venv/Scripts/python manage.py migrate
.venv/Scripts/python manage.py seed_demo
```

`seed_demo` makes **Explore the demo store** work on the public site. It takes longer against a remote database than locally. The demo passwords are public, so anyone can change demo data. Rebuild it with `seed_demo --reset`.

### 3. Deploy the API

In Vercel, import the repository and set **Root Directory** to `backend`. Add these environment variables:

| Name | Value |
|---|---|
| `DJANGO_SECRET_KEY` | long random string |
| `DJANGO_DEBUG` | `false` |
| `DJANGO_ALLOWED_HOSTS` | your API domain, for example `stocksync-api.vercel.app` |
| `DATABASE_URL` | Neon pooled connection string |
| `CORS_ALLOWED_ORIGINS` | `https://<web domain>` |
| `CSRF_TRUSTED_ORIGINS` | `https://<web domain>` |

You learn the web domain in step 4. Update the last two values then and redeploy.

### 4. Deploy the web app

1. In [frontend/vercel.json](frontend/vercel.json), replace `REPLACE-WITH-YOUR-API.vercel.app` with your API domain.
2. Commit and push the change.
3. In Vercel, import the same repository again and set **Root Directory** to `frontend`.

### 5. Check

Open `https://<web domain>/api/health`. It returns `{"status": "ok"}`. Then open the site and select **Explore the demo store**.

### Vercel Python runtime notes

Checked against Vercel's documentation on 2026-12-01.

- Vercel detects Django from `manage.py` and `WSGI_APPLICATION`. [backend/vercel.json](backend/vercel.json) sets `maxDuration` and trims the bundle.
- Python 3.12 is pinned in `backend/.python-version`. Dependencies are listed in both `requirements.txt` and `pyproject.toml`, and a test keeps them equal.
- Request and response bodies are limited to 4.5 MB. CSV import is capped at 2 MB and 5,000 rows. A very large CSV export could exceed the response limit.
- Functions are stateless. Persistent database connections are off and server-side cursors are disabled for PgBouncer.
- Vercel runs `collectstatic` when `STATIC_ROOT` is set.

## Testing

```bash
cd backend
pytest                      # needs PostgreSQL
pytest -m concurrency
ruff check . && mypy apps config

cd frontend
npm run typecheck && npm run lint && npm run build
npx playwright install chromium
npm run test:e2e            # starts its own API and database (stocksync_e2e)
```

`E2E_DATABASE_URL` and `E2E_PYTHON` override the defaults.

### Measured results

Run on 2026-12-01, Windows 11, PostgreSQL 16 in Docker.

| Check | Result |
|---|---|
| `pytest` | 93 passed |
| `pytest -m concurrency` | 6 passed |
| `ruff check` | clean |
| `mypy` (50 source files) | no issues |
| `tsc` | no errors |
| `eslint` | 0 errors, 5 fast-refresh warnings |
| `vite build` | succeeded; charting code loads only on chart pages |
| Playwright | 10 passed: 7 workflows and 3 screen sweeps |
| `npm audit` | 0 vulnerabilities |
| `docker compose up` | API health, demo login, web and API docs responded |

The screen sweeps visit the screens at 390×844, 820×1180 and 1440×900. They fail on horizontal page overflow or console errors, and save screenshots to `frontend/e2e/screenshots/`.

The concurrency tests cover: two buyers for the last unit; twelve orders for five units; opposite-order multi-line orders; five requests with one idempotency key; fulfil against cancel; three receipts against one purchase order.

## Not verified and known limitations

- **No live Vercel or Neon deployment was made.** It needs your accounts. The configuration follows the documentation but has not run there.
- Login throttling uses per-process memory. On serverless it limits each instance separately. Use a shared cache or Vercel Firewall rules for real protection.
- No email is sent: no password reset, verification or invitations. Owners set temporary passwords.
- Logout clears the cookie but does not revoke a copied refresh token. A password change does.
- Idempotency records are never purged.
- Order and purchase order numbering locks the organization row, so creation is serialised per organization.
- One currency per organization. Changing it relabels amounts and does not convert them.
- Tax is one rate per order.
- Browser tests run in Chromium only. Printing the invoice was not tested on a printer.
- `manage.py check --deploy` reports four warnings: CSRF middleware (see Security model), HSTS subdomains, HSTS preload and SSL redirect. Vercel redirects HTTP to HTTPS.
- Light theme only.
