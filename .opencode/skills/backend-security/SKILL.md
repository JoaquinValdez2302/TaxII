---
name: Backend Security
description: Apply TaxII's authentication, per-resource authorization, validation, rate limiting, privacy and audit rules
---

## When to use

Use this skill for authentication, authorization, input validation, public endpoints, error handling,
rate limiting, CORS, secrets, location privacy and security tests.

## Authentication

- JWT access token with short TTL (default 15 minutes).
- Refresh token is opaque, stored hashed, rotated on use and revocable.
- The auth middleware verifies the JWT **and** that the session is active and the user is not blocked.
- Passwords use bcrypt or Argon2 with a declared cost. Never plain text, MD5 or unsalted SHA.
- Never log or return access tokens, refresh tokens, password hashes or verification codes.

## Authorization

- Enforce role and resource ownership in the backend on every protected route.
- `role` in the token is not enough: load the current user state where needed.
- Changing an identifier in the URL or body must return `403` or `404`, never another user's resource.
- A driver may only see their own offers, trips and profile; a passenger only their own requests,
  trips and ratings.
- An operator may cancel active trips; an administrator may approve drivers/vehicles and manage users.
- Add a test for every cross-resource access path.

## Validation

- Validate body, params, query and relevant headers with Zod.
- Use `z.strictObject`; unknown fields are rejected, not ignored.
- Validate enums, UUIDs, date formats, numeric ranges and string lengths.
- Protect against prototype pollution: reject `__proto__`, `constructor.prototype` and similar fields
  without relying on a name blacklist.
- Use parameterized SQL everywhere; never concatenate input into SQL.
- Enforce request size limits; the default JSON limit is 100 KB.
- Reject malformed JSON with a controlled error.

## Rate limiting and headers

- Rate-limit login and costly endpoints; return `429` with `Retry-After` and rate-limit headers.
- Use Helmet for security headers.
- Restrict CORS to configured origins; never `*` with credentials.
- Do not trust `X-Forwarded-For` unless `CONFIAR_EN_PROXY=true` and a trusted proxy exists.
- Do not log secrets or personal data; location coordinates and emails are sensitive.

## Error policy

- All HTTP errors use the central middleware and the shape
  `{ error: { codigo, mensaje, detalles?, requestId } }`.
- Never return stack traces, raw `pg` messages or table/column details.
- Map domain errors to HTTP in the web layer, not in the domain.
- Fail closed for security decisions. If an identity/authorization dependency is unavailable, deny the
  operation and log it.

## Privacy

- Location history is retained according to the documented policy.
- Tracking endpoints only expose position to the trip's current participant.
- Public or list endpoints must not expose emails, documents, exact coordinates or internal IDs that
  are not necessary.
- Metrics must not use user IDs, emails, coordinates or idempotency keys as labels.

## Required tests

- Cross-resource access for each role.
- Prototype pollution in body/query/params.
- SQL injection in a search or identifier field.
- Rate-limit trigger.
- Unknown fields and malformed bodies.
- Passwords and hashes never returned.
- Verification code never returned after its one-time emission.
