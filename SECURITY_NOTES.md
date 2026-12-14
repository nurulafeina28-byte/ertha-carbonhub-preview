# Security notes: tokens, sessions and remaining risks

## How tokens and sessions work
- The browser signs in with Supabase Auth and receives an **access token** (short-lived JWT, default 1 hour) and a **refresh token** (rotating). supabase-js refreshes the access token automatically before expiry.
- The API never trusts a user id from the browser. Every request must carry `Authorization: Bearer <access token>`; the API verifies signature, issuer, audience, expiry and `role=authenticated`, rejects anonymous sessions, the anon key and the service-role key (tested locally with forged, expired, wrong-key, wrong-audience and alg=none tokens), then runs every database call as that user so PostgreSQL RLS decides access.
- **Expiry:** an expired token is refused immediately by the API (tested locally). Keep the Supabase JWT expiry at 1 hour or less.

## Should sign-out revoke the session? Yes.
- Browser sign-out (`supabase.auth.signOut()`) asks Supabase to revoke the refresh token, but a stateless access token already issued would stay valid until it expires.
- **Implemented:** `SESSION_CHECK` (default **on** when `NODE_ENV=production`). The API then requires the token's `session_id` to still exist in `auth.sessions` for that user on every request, so signing out, or deleting the user, ends API access immediately.
- **Verified:** locally only, against a stub `auth.sessions` table (session row removed -> next request 401; token without `session_id` refused; session of another user refused).
- **Not verified:** on a real Supabase project. The check assumes `auth.sessions(id, user_id)` exists and that tokens carry `session_id`. If a staging run shows otherwise, requests fail closed (401/500); set `SESSION_CHECK=off` temporarily and fix before relying on it. **Do not claim immediate revocation until `npm run test:supabase` passes against staging.**
- Not covered: banned users (`banned_until`) are not checked by the API; PostgREST/Storage accessed directly with a stolen unexpired token are not covered by the API check (they still enforce RLS but not sign-out). Short JWT expiry limits that window.
- Membership removal and role changes take effect immediately because RLS is evaluated on every query.

## Phase 1 hardening (migration 0007, 2026-12-14)
- **Data API lockout:** application tables in `public` refuse every request that arrives through Supabase's Data API (login role `authenticator`), by a restrictive RLS policy plus a trigger on every table. Combined with removing `public` from the exposed schemas, this means calculations and approvals can only happen through the CarbonHub API, which computes every figure with the server-side engine. Tested locally by connecting as `authenticator`; **not yet confirmed on a live Supabase project** (staging checklist).
- **Calculation integrity:** a stored `calculation_results` row must equal the engine trace it carries; the approval guard (0002/0006) still requires the inputs hash and factor version to match.
- **Segregation of duties:** approval is refused when the approver created, owns, submitted or last changed the record's inputs. Applies to consultants and super administrators alike.
- **Closed periods** are locked for every role; a period cannot be closed while records await review; reopening a period is audited.
- **Record ownership:** client data owners can change, submit or delete only their own records; client admins and consultants can correct any record of their client.
- **Factor freeze** now also covers geography and illustrative/verified status once a factor is used.

## Outstanding security issues and risks
1. Real Supabase Auth, Storage and policies unverified (see above).
2. No API-level rate limiting or brute-force protection (Supabase Auth has its own limits; the API does not).
3. Content-Security-Policy allows `'unsafe-inline'` scripts (Next.js requirement without nonces).
4. No malware scanning of uploaded evidence (type, size and magic-number checks only).
5. The database owner and service-role key bypass RLS by design; protect them (secrets manager, no use in the browser; the secret scan checks the bundle and source).
6. Audit logs are append-only through triggers, but a database owner can still alter them; export to a write-once store if regulators require it.
7. Supplier-specific factors are entered by users; they rely on evidence review.
8. Storage objects are retained after evidence removal (by design, for audit); an object can be orphaned if a transaction fails after upload.
9. MFA is not enforced by the application (configure in Supabase).
10. Backup, recovery and monitoring are not configured.
11. Adding a member tells a client administrator whether the email already has an account (low risk; left as is so the UI can say "invited" vs "added").
