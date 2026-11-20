---
name: Backend Testing
description: Build the TaxII domain, integration, security and concurrency test suites with node:test
---

## When to use

Use this skill when adding or changing backend behavior, fixing a regression, or preparing a phase
acceptance report.

## Test levels

### Domain

- Location: `tests/dominio/`.
- No HTTP, no PostgreSQL, no Docker.
- Use domain entities, use cases, in-memory repositories and fake ports.
- Cover business rules, boundaries, invalid states and state-machine transitions.
- These tests prove the domain is isolated from infrastructure.

### Integration

- Location: `tests/integracion/`.
- Run the real Express app and, when configured, the real PostgreSQL database.
- Files ending `-pg.test.js` require PostgreSQL and skip when it is unreachable.
- Use `tests/ayudas/app.js` (`crearAppDePrueba`, `peticion`) for in-memory HTTP tests.
- Verify status, response shape, contract fields, persistence and permissions.
- A database test must leave a known state; use unique identifiers or clean up.

### Security

- Location: `tests/seguridad/`.
- Cross-resource access, role escalation, prototype pollution, SQL injection, rate limiting, headers,
  CORS, oversized bodies, malformed JSON and secret leakage.
- Assert the rejection code, not only the status.

### Concurrency

- Location: `tests/concurrencia/`.
- Use `Promise.all` over HTTP or repository calls.
- Assert the final state:
  - exactly one winner;
  - one active trip/request;
  - capacity never exceeded;
  - one effect for one idempotency key.
- Add a PostgreSQL counterpart for guarantees that depend on SQL.

## Rules

- Framework: `node:test` + `node:assert/strict`. Do not introduce Jest/Vitest for the backend.
- A single `npm test` runs all levels via the glob in `package.json`.
- Do not weaken or delete an existing test to make a change pass.
- Prefer a test that fails before the fix and passes after.
- Do not assert only that no error occurred; assert the resulting data.
- Tests must be deterministic. Avoid depending on wall-clock timing, insertion order or external
  services. Use injectable clocks or generous deterministic windows where necessary.
- Tests must not depend on real secrets or external paid services.
- Keep test data non-personal and clearly fake.

## Commands

```bash
npm test
npm run test:watch
npm run lint
```

With PostgreSQL running and prepared:

```bash
npm run setup
DATABASE_URL=postgres://taxii:taxii@localhost:5432/taxii npm test
```

If the database is not available, PostgreSQL tests skip. Report that honestly.

## Coverage

Coverage percentage is not the goal. Prioritize:

- every state transition;
- every authorization boundary;
- every invariant that can be broken by concurrency;
- every error code users or clients depend on;
- every bug found in review or attack testing.
