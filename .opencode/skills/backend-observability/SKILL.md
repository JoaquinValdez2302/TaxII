---
name: Backend Observability
description: Apply TaxII's structured logs, request correlation, health checks, graceful shutdown and OpenTelemetry rules
---

## When to use

Use this skill when adding middleware, routes, use cases, background jobs, error handling, metrics,
health checks or telemetry.

## Logging

- Emit JSON lines, not free-form text.
- Use the project logger from `src/infra/observabilidad/logger.js`.
- Include:
  - `fecha`;
  - `nivel`;
  - `mensaje`;
  - `requestId` from `AsyncLocalStorage`;
  - `trace_id` / `span_id` when telemetry is active;
  - method, route, status and duration for HTTP.
- Never log passwords, hashes, tokens, refresh tokens, verification codes, full emails, exact
  coordinates, idempotency keys or request bodies with sensitive fields.
- Do not pass `requestId` as a function argument; read it from the async context.
- Log errors with server-side stack traces only in server logs; never in HTTP responses.
- One request must be traceable from access log to error log by `requestId`.

## Health and readiness

- `/health`: process is alive; no database dependency.
- `/ready`: PostgreSQL reachable and expected schema/migrations present; `503` when not ready.
- Do not collapse them into one endpoint.
- Add checks when a new mandatory dependency is introduced; they must not block indefinitely.

## Shutdown

- On `SIGTERM`/`SIGINT`:
  1. stop accepting new connections;
  2. finish in-flight requests;
  3. close pools and telemetry;
  4. force exit after a documented timeout and log it.
- Test or demonstrate with a slow request.

## OpenTelemetry

- Telemetry is optional and disabled by default (`OTEL_HABILITADO=false`).
- The SDK is loaded by `src/infra/observabilidad/otel-registro.mjs` before Express and `pg`.
- `OTEL_HABILITADO=true` requires a valid endpoint and, for remote endpoints, HTTPS and auth headers.
- Export traces, metrics and logs with `OTEL_*` variables validated in `src/config/entornoOtel.js`.
- Sampling is configurable; default is `parentbased_traceidratio` with `0.1`.
- Redact sensitive attributes and query parameters.
- Metrics must use low-cardinality labels: route, method, status, state, type. Never user IDs, emails,
  coordinates, idempotency keys or trip/person IDs.
- Business metric names follow `taxii.<area>.<metric>`.
- A local OTLP endpoint is allowed over HTTP only for loopback.
- Grafana Cloud setup and troubleshooting live in `docs/observabilidad.md`.

## Error handling

- One central error middleware at the end of the chain.
- Async route errors must be forwarded consistently (Express 5 async support or a single wrapper).
- Error responses contain a correlation identifier and a stable error code.
- Unknown errors return `500` with a generic message and are logged with full detail server-side.
- If headers were already sent, delegate to the default handler; do not write a second response.

## Checklist

- [ ] New route produces an access log with requestId.
- [ ] New error path is mapped to a stable code.
- [ ] New dependency is reflected in `/ready` if mandatory.
- [ ] New background task logs start, finish, duration and failures.
- [ ] No sensitive data in logs, metrics or telemetry.
- [ ] Shutdown closes any new resource.
