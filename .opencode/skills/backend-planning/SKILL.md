---
name: Backend Planning
description: Plan backend increments using TaxII requirements, module boundaries, traceability and acceptance criteria
---

## When to use

Use this skill when the user asks for a backend roadmap, a new module, an increment, a gap analysis,
or a decision about scope. It is also required before implementing a non-trivial backend feature.

## Sources of truth

Read, in this order:

1. `AGENTS.md` — repository conventions and current implementation notes.
2. `README.md` — visible scope and module status.
3. `docs/plan.md` — reconciled requirements, phases and backlog.
4. `docs/requisitos1.pdf` and `docs/requisitos2.md` — the two assignment baselines.
5. `openapi.yaml` and `docs/api.md` — the executable contract.
6. `docs/adr/` — accepted decisions and their constraints.
7. `docs/modelo.md` — entities, invariants and states.
8. Existing routes, domain services, ports and tests for the affected modules.

## Method

1. **Classify the request**
   - new module (M7, M8, M9)
   - increment of an existing module
   - backend gap blocking the frontend
   - fix/regression
   - documentation or quality gate.

2. **State the current behavior**
   - what endpoints exist;
   - what data is persisted;
   - what is simulated;
   - what is missing and why.

3. **Map requirements**
   Create a table:

   | Requirement | Module | Rule/use case | API | Data | Test |
   |---|---|---|---|---|---|

   Use the RF/RNF IDs from the assignment where possible. Add project IDs (`VC-*`, `Q-*`) when the
   original statement adds a rule that the new document does not name.

4. **Decide the slice**
   Prefer a small vertical slice:
   - one module or one coherent behavior;
   - one migration;
   - one contract change;
   - domain + HTTP + persistence + tests together.

5. **Analyze risks**
   - concurrency and lock order;
   - idempotency;
   - authorization by role and resource;
   - data ownership (no cross-schema queries);
   - external dependency failures and timeouts;
   - migration compatibility;
   - in-memory adapter parity;
   - impact on existing tests and frontend.

6. **Define acceptance criteria**
   Each criterion must be observable:
   - status code and response shape;
   - database state after the operation;
   - behavior under duplicate/concurrent requests;
   - error code and message class;
   - command that proves it.

7. **Provide an ordered task list**
   Put migrations, domain, ports, adapters, composition, HTTP, OpenAPI, tests and docs in dependency
   order. Call out which tasks can run in parallel.

## Rules

- Do not plan a frontend-only workaround for a missing backend capability.
- Do not plan direct SQL access to another module's schema.
- Do not propose changing an applied migration; add a new one.
- Do not claim a guarantee without a test that can fail if it is removed.
- Distinguish real integration from simulation. M7 payments, M8 notifications and M9 reservations are
  still pending unless the code says otherwise.
- If a requirement is ambiguous, list the decision needed and its impact. Do not silently choose.

## Output template

```text
Objective
Current state
Scope / out of scope
Requirement mapping
API changes
Data and migrations
Domain/use cases
Ports and adapters
Composition
Security and concurrency
Tests
Documentation/ADR
Ordered tasks and acceptance criteria
Risks and open questions
```
