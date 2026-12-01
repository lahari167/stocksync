# StockSync: project status

## Done
- Backend: models, services, API, auth, roles, tenancy, audit, CSV, analytics, OpenAPI, demo seed.
- Frontend: all screens in the brief, with loading, empty, error and success states.
- Tests: pytest against PostgreSQL, Playwright workflows and responsive screen sweeps.
- Delivery: Docker Compose, Vercel configuration and README.

Measured results are in [README.md](README.md#measured-results).

## Not done
- No live Vercel or Neon deployment (needs your accounts). Steps are in the README.
- See "Not verified and known limitations" in the README.

## Local dev
- Postgres runs in Docker container `stocksync-postgres` on port **5442**.
- API on **8723**, web on **5273**. Other containers already use 8000, 8010 and 5173 on this machine.
