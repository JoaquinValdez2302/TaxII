# AGENTS.md

Backend for a shared-rides platform (Programación IV). Node 22 + Express 5 + PostgreSQL, ESM, hexagonal architecture. Spanish is used for domain identifiers, error codes, API messages, and docs; keep it consistent.

## Commands

- `npm run start:local` / `./scripts/iniciar.sh` — bootstrap DB, deps, migrations, seed, then dev server. `--prepare` sets everything up without starting the API.
- `npm run setup` — apply pending migrations **and** seed test users (requires `PERSISTENCIA=postgres`).
- `npm run migrate` / `npm run seed` — migrations only / seed only.
- `npm test` — all tests via `node --test`, forced serial (`--test-concurrency=1`). PostgreSQL integration tests skip automatically when the DB is unreachable.
- Single test file: `node --test tests/dominio/identidad/Usuario.test.js`.
- `npm run lint` — ESLint is the only static check; there is no typecheck or formatter config.

CI order is `npm ci` → `npm run lint` → `npm run setup` → `npm test` → `npm audit --audit-level=high` (see `.github/workflows/ci.yml`).

## Architecture

- `src/dominio/` — entities, use cases, ports, domain errors. It must not import Express, `pg`, `zod`, or other infrastructure.
- `src/infra/http/` — routers, Zod validation, auth/error middleware.
- `src/infra/db/` — PostgreSQL adapters and SQL migrations; `src/infra/memoria/` — in-memory adapters for tests.
- `src/composicion.js` — the only wiring point. New repositories/services must be wired there and selected by `PERSISTENCIA` (`postgres`/`memoria`).
- `src/config/entorno.js` — Zod-validated env; `cargarEntorno()` loads `.env` itself via `process.loadEnvFile`.
- `src/servidor.js` — startup and graceful shutdown; `src/setup.js`, `migrate.js`, `seed.js` are CLI entrypoints.

When adding a module, follow the target layout and boundaries in `docs/plan.md` (section 5). M1 identity, M2 clients, M3 drivers, M4 location and M5 dispatch are implemented; M6–M9 and the shared-rides variant are pending. API contract: `openapi.yaml` and `docs/api.md`.

Cross-module calls go through ports only — never a direct query against another module's schema. M5 reaches M3 via `evaluarCandidato` / `reservar` / `ocupar` / `liberarReserva` / `liberar`, and M4 via `buscarCercanos` / `estimarRuta`. Assignment races follow the order fixed in `docs/adr/ADR 4`: reserve the driver in M3, claim the request in M5 with `SELECT ... FOR UPDATE`, then compensate with `liberarReserva` (returns the driver to `disponible`) — not `liberar` (takes them off duty; that one is for ending a trip). Never introduce the reverse order.

## Database

- Migrations are auto-discovered from `src/infra/db/migraciones/`, sorted by filename. Add new files as `NNN_nombre.sql`; never edit an already-applied migration because `public.migraciones` records filenames only.
- One PostgreSQL schema per module (e.g. `identidad`); avoid cross-schema foreign keys/joins.
- Seed users and dev credentials live in `src/infra/db/semilla.js` and the README table.

## Conventions and gotchas

- Tests use `node:test` + `node:assert/strict`; use `tests/ayudas/app.js` (`crearAppDePrueba`, `peticion`) for HTTP tests against in-memory adapters.
- Throw subclasses of `ErrorDeDominio` (`src/dominio/errores.js`) with `codigo`/`estadoHttp`; the central middleware produces `{ error: { codigo, mensaje, detalles?, requestId } }`. Do not leak raw errors or stack traces.
- Validation schemas use `z.strictObject`, so unknown fields are rejected. Add body/params schemas under `src/infra/http/rutas/`.
- Endpoints that create resources or trigger side effects must use `ejecutarIdempotente` and accept `Idempotency-Key`; replay sets `idempotent-replayed: true`.
- Access tokens alone are not trusted: the auth middleware also checks the session is active and the user is not blocked.
- `JWT_SECRET` must be at least 32 chars; `DATABASE_URL` is required when `PERSISTENCIA=postgres`.
- If `git diff` shows entire files changed, it may be CRLF/LF churn (no `.gitattributes`); use `git diff --ignore-space-at-eol` to see real changes.
