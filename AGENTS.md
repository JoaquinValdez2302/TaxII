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

When adding a module, follow the target layout and boundaries in `docs/plan.md` (section 5). M1 identity, M2 clients, M3 drivers, M4 location, M5 dispatch, M6 trips (including the shared-rides variant C) and M7 tariffs (parameters, quotes, simulated payment methods, payment orders, cancellation charges, refunds, administrative history and driver settlements) are implemented; M8–M9 are pending. API contract: `openapi.yaml` and `docs/api.md`.

Cross-module calls go through ports only — never a direct query against another module's schema. M5 reaches M3 via `evaluarCandidato` / `reservar` / `ocupar` / `liberarReserva` / `liberar`, and M4 via `buscarCercanos` / `estimarRuta`. Assignment races follow the order fixed in `docs/adr/ADR 4`: reserve the driver in M3, claim the request in M5 with `SELECT ... FOR UPDATE`, then compensate with `liberarReserva` (returns the driver to `disponible`) — not `liberar` (takes them off duty; that one is for ending a trip). Never introduce the reverse order.

M6 owns the `viajes` schema and provides the `ServicioViajes` port that M2 and M3 consume, so those modules no longer return `503`. Its state machine lives as data in `src/dominio/viajes/modelos.js` (`TRANSICIONES`) — add states there, never as `if` chains in the use cases. The trip start code is stored as a SHA-256 hash only and is issued by the passenger, so nothing may return it in clear except that one emission response. M2/M3 ↔ M6 is a real dependency cycle, broken by `crearServicioViajesDiferido` in `composicion.js` (ADR 8, decision 6): keep it there, out of the domain. Cancellation-charge amounts now come from M7's `ServicioTarifas` adapter (`origen: 'tarifas'`); M7 persists versioned parameters in `tarifas.parametros` and owns the simulated payment methods, payment orders, cancellation charges, refunds, administrative history and driver settlements. Only M8–M9 remain pending.

The system must be runnable on a machine with none of the external technologies installed: `npm ci && npm run dev:memoria` starts it with the in-memory adapters, no `.env`, no Docker and no PostgreSQL. Keep that true — every new repository needs an in-memory adapter alongside its PostgreSQL one, and anything that only works against a real database belongs behind a port. Seeding goes through `sembrarUsuariosEnRepositorio` (the `RepositorioUsuarios` port) so it works in both modes; `src/infra/db/semilla.js` keeps the SQL upsert used by `npm run setup`/`seed`, and the user list has a single source in `src/infra/semilla/usuariosDePrueba.js`. In-memory races are atomic only because Node is single-threaded, which is a weaker guarantee than the engine's: claims about unique indexes, `FOR UPDATE` or conditional SQL need a `tests/integracion/*-pg.test.js`.

## Agent profiles

Project agents live in `.opencode/agents/`:

- `backend-planner` — primary planning/orchestration agent; delegates approved implementation slices to `backend-dev` and reviews/commits them.
- `backend-dev` — backend implementation subagent; cannot be selected directly as a primary agent.
- `frontend-orchestrator` — coordinates frontend work and delegates to `frontend-dev`.
- `frontend-dev` — implements the SvelteKit frontend.

Backend skills live in `.opencode/skills/`: `backend-planning`, `backend-architecture`,
`backend-postgres`, `backend-concurrency-idempotency`, `backend-security`, `backend-testing` and
`backend-observability`. Load the relevant skills before planning or coding.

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
- If `git diff` shows entire files changed, it may be CRLF/LF churn; `.gitattributes` normalizes everything to LF, but a working copy from before it was added can still show the churn. Use `git diff --ignore-space-at-eol` to see the real changes, and `git add --renormalize .` to clear it.
- Zod 4 `.default(x)` returns `x` as-is when the key is missing — it does **not** run the inner schema or its `transform`. So `enum(['true','false']).transform(...).default('false')` yields the *string* `'false'`, which is truthy. Boolean env flags therefore put `.optional()` before the `transform` and use no `.default()`; reach for `.prefault()` if a validated default is ever needed. `tests/integracion/entorno.test.js` exercises each flag absent, `'true'` and `'false'`, because this only misbehaved when the variable was missing.
- ESLint lints `.mjs` too, so the config block that supplies `globals.node` covers `**/*.js` and `**/*.mjs`; a new extension needs adding there or everything reads as undefined.
