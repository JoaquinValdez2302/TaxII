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

When adding a module, follow the target layout and boundaries in `docs/plan.md` (section 5). M1 identity, M2 clients, M3 drivers, M4 location, M5 dispatch, M6 trips (including the shared-rides variant C), M7 tariffs (parameters, quotes, simulated payment methods, payment orders, cancellation charges, refunds, administrative history and driver settlements) and M8 notifications (durable-event consumer with QR verification, PDF receipts, support tickets and delivery retries, ADR 12/13) are implemented; M9 is pending. API contract: `openapi.yaml` and `docs/api.md`.

Cross-module calls go through ports only — never a direct query against another module's schema. M5 reaches M3 via `evaluarCandidato` / `reservar` / `ocupar` / `liberarReserva` / `liberar`, and M4 via `buscarCercanos` / `estimarRuta`. Assignment races follow the order fixed in `docs/adr/ADR 4`: reserve the driver in M3, claim the request in M5 with `SELECT ... FOR UPDATE`, then compensate with `liberarReserva` (returns the driver to `disponible`) — not `liberar` (takes them off duty; that one is for ending a trip). Never introduce the reverse order.

M6 owns the `viajes` schema and provides the `ServicioViajes` port that M2 and M3 consume, so those modules no longer return `503`. Its state machine lives as data in `src/dominio/viajes/modelos.js` (`TRANSICIONES`) — add states there, never as `if` chains in the use cases. The trip start code is stored as a SHA-256 hash only and is issued by the passenger, so nothing may return it in clear except that one emission response. M2/M3 ↔ M6 is a real dependency cycle, broken by `crearServicioViajesDiferido` in `composicion.js` (ADR 8, decision 6): keep it there, out of the domain. Cancellation-charge amounts now come from M7's `ServicioTarifas` adapter (`origen: 'tarifas'`); M7 persists versioned parameters in `tarifas.parametros` and owns the simulated payment methods, payment orders, cancellation charges, refunds, administrative history and driver settlements. M8 is a consumer of durable events, not an orchestrator (ADR 13): emitting modules write an outbox row in the same transaction as the business fact (`despacho`/`viajes`/`tarifas.outbox_eventos`), a per-module relay publishes it after commit, and the M8 consumer dedupes by `eventoId`. The cache and messaging adapters are chosen by `CACHE_ADAPTADOR` (`memoria`|`redis`) and `MENSAJERIA_ADAPTADOR` (`memoria`|`rabbitmq`), both defaulting to `memoria`; the real adapters are rejected unless `PERSISTENCIA=postgres`. Only M9 remains pending.

The system must be runnable on a machine with none of the external technologies installed: `npm ci && npm run dev:memoria` starts it with the in-memory adapters, no `.env`, no Docker and no PostgreSQL. Keep that true — every new repository needs an in-memory adapter alongside its PostgreSQL one, and anything that only works against a real database belongs behind a port. Redis and RabbitMQ are no exception: with `CACHE_ADAPTADOR=memoria` and `MENSAJERIA_ADAPTADOR=memoria` (the defaults) `dev:memoria` stays broker-free, and the real adapters are only composed under `PERSISTENCIA=postgres`. Seeding goes through `sembrarUsuariosEnRepositorio` (the `RepositorioUsuarios` port) so it works in both modes; `src/infra/db/semilla.js` keeps the SQL upsert used by `npm run setup`/`seed`, and the user list has a single source in `src/infra/semilla/usuariosDePrueba.js`. In-memory races are atomic only because Node is single-threaded, which is a weaker guarantee than the engine's: claims about unique indexes, `FOR UPDATE` or conditional SQL need a `tests/integracion/*-pg.test.js`.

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

- Migrations are auto-discovered from `src/infra/db/migraciones/`, sorted by filename. The M8 slice added `023_outbox_eventos.sql`, `024_viajes_qr_tokens.sql` and `025_notificaciones.sql`. Add new files as `NNN_nombre.sql` with the next number; never edit an already-applied migration because `public.migraciones` records filenames only.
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
- A `*-pg.test.js` builds its env by passing an explicit object to `validarEntorno`, which **replaces** `process.env`: anything not listed takes the schema default, not the CI value. `RATE_LIMIT_LOGIN_MAX` defaults to 5 and every user these suites create performs one login, so any file that creates more than five users must pass it.
- In a concurrency test, assert the invariants, not one error code. A loser in the assignment race legitimately gets `OFERTA_NO_VIGENTE` (its offer was moved to `descartada` inside the winner's transaction), `SOLICITUD_NO_DISPONIBLE` (lost the early exit or the atomic claim) or `CONDUCTOR_NO_DISPONIBLE` (lost the M3 reservation), depending on the interleaving. In-memory adapters serialize the race on Node's single thread and always produce the second one, so a whitelist that passes there asserts an ordering real PostgreSQL does not guarantee. The same mistake has now broken CI three times.
- Never write a wall-clock literal into a fixture that has to line up with rows a migration seeded with `NOW()`. `tarifas.parametros` version 1 starts whenever `npm run setup` ran; `crearParametros` closes the active version at the new one's `vigente_desde`; and the table enforces `vigente_hasta >= vigente_desde`. A hardcoded date therefore violates the `parametros_check` CHECK on every database created after that instant — permanently, not intermittently, and only in CI, where the database is new each run. Derive the value from the row under test instead (see `tests/integracion/tarifas-pg.test.js`). A `relojControlable` injected into the domain is a different thing and stays fine: it never reads the real clock.
- `npm run <script> -- --flag` does not work in PowerShell, so never document a CLI that way. `npm` there is the `npm.ps1` wrapper, which forwards with `$args`, and PowerShell removes a bare `--` as its own end-of-parameters marker. npm then parses each `--flag` as one of its own config keys and forwards only the unclaimed bare values, so `npm run carga -- --choferes 500` reaches the script as `500`. The value is unrecoverable at that point: npm leaves the flag in the environment as `npm_config_<name>`, but without it. Every CLI with flags therefore calls `exigirBanderasCompletas` (`src/infra/cli/argumentos.js`) and the docs invoke it directly with `node`. The environment check matters more than the leftover positionals, because a value-less flag leaves none behind: without it `npm run carga -- --ayuda` would silently start a 500-driver measurement instead of printing help, and `demo.mjs`'s manual parsing would silently fall back to its defaults.
- `crearAppDePrueba` does not start the periodic jobs; `src/servidor.js` does (`vencimientosDespacho.iniciar()`, `limpiezaUbicacion.iniciar()`, plus the M8 ones: the outbox relays, the RabbitMQ/Redis starts and `reintentosNotificaciones.iniciar()`). Anything measuring or exercising behaviour that depends on them must start them itself and let `cerrar()` stop them. Without the dispatch job nothing expires offers or **re-offers** requests, so a burst of simultaneous requests leaves almost all of them stuck in `buscando` — a crippled system that looks like a system under load. `scripts/carga.mjs` starts it in its `--propio` path for exactly this reason.
- Never import `redis`, `amqplib` or `pdf-lib` statically at the top level of a hot path: those packages cost seconds to load, and the memory mode must start without paying for them. Use a dynamic `import()` inside the adapter (see `src/composicion.js` for the Redis clients, `src/infra/mensajeria/publicadorRabbit.js`/`consumidorRabbit.js` for amqplib, and the `GeneradorComprobante` adapter for pdf-lib), and do the same in tests that exercise those adapters.
