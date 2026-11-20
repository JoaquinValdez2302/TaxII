---
name: Backend Architecture
description: Apply TaxII's hexagonal architecture, module boundaries, ports, adapters and composition rules
---

## When to use

Use this skill when adding or changing a module, a port, an adapter, a use case, a repository or the
composition root.

## Structure

```text
src/dominio/                 entities, use cases, ports, domain errors
src/dominio/<modulo>/        one bounded context per module
src/dominio/puertos/         interfaces needed by the domain
src/infra/http/              Express routes, validation, auth and error middleware
src/infra/db/                PostgreSQL adapters and migrations
src/infra/memoria/           in-memory adapters for tests and demo mode
src/infra/externos/          maps, payments, notifications, identity clients
src/config/                  validated environment
src/composicion.js           the only wiring point
src/servidor.js              startup and graceful shutdown
```

The domain must not import Express, `pg`, Zod, `jsonwebtoken`, `jose`, HTTP clients or any other
infrastructure library.

## Module boundaries

- One PostgreSQL schema per module, e.g. `identidad`, `clientes`, `conductores`, `ubicacion`,
  `despacho`, `viajes`.
- A module owns its tables. No module queries another module's schema, even with a JOIN.
- Cross-module collaboration goes through ports exposed by the owning module.
- Examples in the current code:
  - M5 → M3: `evaluarCandidato`, `reservar`, `ocupar`, `liberarReserva`, `liberar`.
  - M5 → M4: `buscarCercanos`, `estimarRuta`.
  - M2/M3 → M6: `ServicioViajes`.
- The M2/M3 ↔ M6 cycle is broken by `crearServicioViajesDiferido` in `composicion.js`. Keep this
  indirection in composition, not in the domain.

## Ports and adapters

Every external dependency needs:

1. a port defined in domain terms;
2. a real adapter (`src/infra/db`, `src/infra/externos`);
3. an in-memory or fake adapter (`src/infra/memoria`);
4. wiring in `src/composicion.js`, selected by `PERSISTENCIA` or configuration.

Repositories return domain entities or plain domain values, not `pg` rows. Mapping belongs in the
adapter.

## Adding a module checklist

- [ ] Domain folder with entities and use cases.
- [ ] Ports for repositories and external services.
- [ ] Domain errors using `ErrorDeDominio` subclasses.
- [ ] SQL schema and migration (`NNN_nombre.sql`).
- [ ] PostgreSQL adapter.
- [ ] In-memory adapter with the same semantics.
- [ ] Composition wiring; no direct imports from HTTP to infrastructure.
- [ ] HTTP router with Zod schemas and route-level authorization.
- [ ] OpenAPI paths and `docs/api.md` updates.
- [ ] Domain, integration, security and concurrency tests.
- [ ] `docs/modelo.md` update for entities, states and invariants.

## Anti-patterns

- Business rules in Express handlers.
- SQL in a use case.
- A repository returning raw database rows.
- A module importing another module's repository.
- `composicion.js` importing domain logic directly into HTTP.
- Duplicating a rule in the frontend instead of exposing it through the API.
- Adding an adapter only for PostgreSQL with no in-memory counterpart.
