---
name: Backend Concurrency and Idempotency
description: Resolve races with the ADR 4 lock order, conditional SQL, unique constraints and Idempotency-Key
---

## When to use

Use this skill for assignment, acceptance, cancellation, trip transitions, shared-ride capacity,
availability, payments or any operation that can receive concurrent requests.

## Core rules

A race exists when the result depends on interleaving between a read and a write. Node's single thread
does not remove races: between two `await` points another request can change the database.

Accepted solutions in this project:

1. transaction with the right isolation level;
2. explicit row lock (`SELECT ... FOR UPDATE`);
3. database constraint (`UNIQUE`, `CHECK`, partial index);
4. optimistic concurrency with a version or conditional update.

## Assignment order (ADR 4)

For M5 driver assignment, always:

1. reserve the driver in M3 (`reservar`);
2. claim the request in M5 with `SELECT ... FOR UPDATE`;
3. if the claim fails, compensate with `liberarReserva` (returns the driver to `disponible`);
4. never use `liberar` as the compensation for a failed claim; `liberar` is for ending/leaving a trip.

Never introduce the reverse order. Two operations that take driver and request locks in opposite
orders can deadlock.

## Idempotency

- Operations that create resources, charge, or trigger external effects accept `Idempotency-Key`.
- The key is scoped by operation and user where appropriate.
- The request fingerprint is hashed; the same key with a different body returns a conflict.
- The first response is stored and replayed.
- Concurrent requests with the same key either wait or return an explicit “in progress” conflict.
- A failed operation releases the reservation so a legitimate retry can proceed.
- Tests must send the same request twice and verify one effect, not just two successful responses.

## Required race tests

Maintain and extend:

- `Q-1`: 50 drivers accept the same request; exactly one wins.
- `Q-2`: passenger cancellation concurrent with driver acceptance; one defined terminal state, no
  driver left busy without a trip.
- `Q-3`: a driver with an active trip cannot accept another.
- `Q-4`: two passengers take the last shared seat; exactly one succeeds.
- `Q-5`: a passenger joins while the vehicle is already en route; capacity is never exceeded.
- `Q-6`: the same `Idempotency-Key` produces one effect.
- Payment/refund/activation races when M7/M9 exist.

Tests must verify the final database state, not only the HTTP status code.

## In-memory versus PostgreSQL

In-memory tests are useful but weaker: a Map operation is atomic because Node runs one JavaScript
thread. Any guarantee based on SQL constraints, `FOR UPDATE`, or conditional updates needs a
`tests/integracion/*-pg.test.js` test.

## Checklist

- [ ] Lock order documented and respected.
- [ ] Conditional update or unique constraint protects the invariant.
- [ ] Losers receive a clear domain error.
- [ ] Retry after a failed response does not duplicate the effect.
- [ ] Concurrent test exists and asserts the final state.
- [ ] PostgreSQL test exists for SQL-level guarantees.
