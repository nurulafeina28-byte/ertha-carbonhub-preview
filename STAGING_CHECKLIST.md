# Staging deployment checklist (Ertha CarbonHub)

Never paste service-role keys, JWT secrets or database passwords into chat, tickets or the repository. Set them as environment variables / secrets in your hosting platform.

## A. Review of the Supabase integration (what the code does and what is verified)
| # | Area | Implementation | Verified locally | Verified on real Supabase |
|---|---|---|---|---|
| 1 | Authentication | supabase-js login in the browser; API accepts only `Authorization: Bearer` | Yes (mock auth server, 48 browser checks) | **No** |
| 2 | JWT verification | `lib/auth.ts`: HS256 secret or JWKS, audience, issuer, role=authenticated, rejects anon/service_role/expired/forged/alg=none | Yes (unit + API tests) | **No** (JWKS fetch from a real project untested) |
| 3 | Invitations | `auth.admin.inviteUserByEmail` after a database permission check; existing users are added without an email | Logic yes (fake admin) | **No** (email delivery, redirect) |
| 4 | Password reset | `resetPasswordForEmail` + `/reset-password` page | UI flow yes (mock) | **No** (email delivery) |
| 5 | Role management | Policies `can_manage_role`, no escalation, no self-edit | Yes (RLS 145 + API) | **No** |
| 6 | PostgreSQL connectivity | `pg` pool, `SET LOCAL ROLE authenticated` + JWT claims per transaction; TLS with `DATABASE_SSL_CA` | Local Postgres only | **No** (pooler, TLS, role membership) |
| 7 | Row-Level Security | Migrations 0001-0005 | Yes, local Postgres + Supabase stub | **No** (run `npm run test:supabase`) |
| 8 | Private Storage | Migration 0004 bucket + policies; user-token uploads | Policies on a stub; fs driver in tests | **No** |
| 9 | Evidence permissions | DB row (RLS) checked before every download; org-prefixed paths | Yes (API) | **No** |
| 10 | Sign-out / sessions | Client sign-out; short-lived access tokens; 401 returns to login | UI yes (mock) | **No**. Tokens already issued stay valid until expiry |

## B. Supabase project
- [ ] Create a separate **staging** project (never reuse production).
- [ ] Apply migrations 0001 -> 0007 in order (`supabase db push` or SQL editor). Confirm no errors.
- [ ] Data API: remove `public` from Project Settings > Data API > Exposed schemas (or disable the Data API).
- [ ] Phase 1 check: with the anon key and a real user token, call `GET {SUPABASE_URL}/rest/v1/activity_records` and `POST {SUPABASE_URL}/rest/v1/calculation_results`. Both must be refused or return no rows.
- [ ] Phase 1 check: confirm in the SQL editor that `select session_user` from the API's connection is NOT `authenticator` (the API must log in as `postgres` or a dedicated role).
- [ ] Storage: bucket `evidence` exists, **Public = off**, 10 MB limit, MIME allow-list present.
- [ ] Auth > Providers > Email: enabled; **public sign-ups disabled**; email confirmation required.
- [ ] Auth > URL configuration: Site URL = staging web URL; Redirect URLs include `<web>/accept-invite` and `<web>/reset-password`.
- [ ] JWT expiry 3600 s or less. Consider MFA and leaked-password protection.
- [ ] Email templates for Invite and Reset Password point back to the web URL.
- [ ] Create the first super administrator in Auth > Users, then: `insert into platform_roles(user_id, role) values ('<uuid>', 'super_admin');`
- [ ] Do **not** load `scripts/seed-dev.sql` (local demo only). Load verified emission factors through the app.
- [ ] REST API check: with the anon key and no session, `GET /rest/v1/activity_records` must return an error or no rows (migration 0004 revokes anon).

## C. Configuration (set as secrets/env vars, never commit)
API (`node --experimental-strip-types server.ts`): `NODE_ENV=production`, `DATABASE_URL`, `DATABASE_SSL_CA` (path to the Supabase CA certificate), `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (server only), `SUPABASE_JWT_SECRET` (only for legacy HS256 projects), `APP_URL` (web URL), `PORT`.
Web (`cd web && npm run build && npm start`): `API_URL` (internal URL of the API, set at **build time** because Next bakes rewrites into the build).
- [ ] The service-role key and JWT secret are present only on the API host.
- [ ] HTTPS in front of both; only the web app is public (the API can stay private behind the Next.js proxy).

## D. Deploy and smoke test
- [ ] Deploy API, then web. `GET <api>/healthz` returns ok; `GET <web>/login` loads.
- [ ] Sign in as the super administrator; create a client organisation; assign a consultant; invite a client data owner (check the email arrives and the link opens `/accept-invite`).
- [ ] Forgot password for a test user (email arrives, `/reset-password` works).
- [ ] As client data owner: enter a Scope 1 record, upload a PDF, submit. As consultant: review, approve. Check the dashboard and the PDF report.
- [ ] Sign out; confirm protected pages redirect to `/login`.

## E. Verification tests (do not claim real verification until these pass)
- [ ] `SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... npm run test:supabase` (staging only; it creates and deletes users and organisations). Run it from a trusted machine; do not share the keys.
- [ ] Manually confirm in two browsers: users of two different organisations cannot see each other's records, evidence files or reports, and a direct evidence URL for another organisation fails.
- [ ] Check Supabase logs for RLS or auth errors during the walkthrough.

## F. Sign-off criteria for "verified against real Supabase"
All of section E passes, section D is complete, and the results are recorded (date, project ref, commit). Until then the status is: **implemented and tested locally only**.

## G. Additions for Scope 2 / Scope 3 and sessions
- [ ] Migration 0006 applied (adds NOT NULL columns; apply to an empty or test database, not one with data you need to keep).
- [ ] `SESSION_CHECK` left on (default in production). After sign-out, a request with the old access token must return 401. If it does not, record the finding; do not claim revocation.
- [ ] Load **verified** emission factors (grid by region, residual mix, steam/heating/cooling, Scope 3) through the factor library; confirm no ILLUSTRATIVE factor remains in approved results before reporting externally.
- [ ] In the Organisation page set each facility's grid region (MY-PEN, MY-SAB, MY-SAR) and the reporting period's intensity denominators.
- [ ] On the Scope 3 page activate the relevant categories and give a justification for each excluded one.
- [ ] Run `npm run test:secrets` after building the web app.
