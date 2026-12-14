# Ertha CarbonHub: setup and configuration
See `STAGING_CHECKLIST.md` for the staging deployment checklist and what is and is not verified.

Structure: `server.ts` + `lib/` = API (Node 22); `web/` = Next.js 16 + React 19 + TypeScript + Tailwind 4 + Recharts UI (proxies `/api/*` to the API); `supabase/migrations/` = database (0001-0006); `tests/` = RLS, API, browser and Supabase integration tests.

## Status
Verified locally (PostgreSQL 16 + Supabase stub + mock auth): calculation engine, migrations 0001-0004 and RLS, API workflow, import/export, browser UI.
**NOT verified against a real Supabase project:** Supabase Auth (login, reset, invite emails), Supabase Storage policies and bucket limits, JWT key setup.
Run `npm run test:supabase` against a staging project before trusting any of these. Do not treat the system as production-ready until it passes.

## 1. Supabase project
1. Create a **staging** project (separate from production).
2. Apply migrations in order from `supabase/migrations/` (0001 -> 0007) with the Supabase CLI (`supabase db push`) or the SQL editor.
   0004 creates the private `evidence` bucket (10 MB limit, MIME allow-list) and org-scoped Storage policies. Confirm in Dashboard > Storage that the bucket is **not public**.
2a. **Turn off direct table access from the browser (required, Phase 1 security).** In Dashboard > Project Settings > Data API, remove `public` from **Exposed schemas** (or disable the Data API). The CarbonHub web app never queries tables directly; it only uses Supabase for sign-in and Storage. Migration 0007 also blocks Data API requests at the database level (it refuses any request whose login role is `authenticator`), so this is two layers, not one.
    The API's `DATABASE_URL` must therefore log in as `postgres` (or another dedicated role that can `SET ROLE authenticated`), **never** as `authenticator`.
3. Authentication settings: enable Email provider; disable public sign-ups (Auth > Providers > Email > "Allow new users to sign up" off) so access is invitation-only;
   set Site URL and Redirect URLs to your app URL; require email confirmation; set JWT expiry to 3600s or less; consider enabling leaked-password protection and MFA.
4. Customise the Invite and Reset Password email templates if required (the links must return to your app URL).
5. Create the first super administrator: create the user in Auth > Users, then run in the SQL editor:
   `insert into platform_roles(user_id, role) values ('<auth user uuid>', 'super_admin');`
6. Create client organisations, facilities, departments and reporting periods (SQL or future UI), assign consultants (super admin only) and invite client users from the Users tab.
7. Load verified emission factors through the Emission factors tab (super admin). The demo seed (`scripts/seed-dev.sql`) is **local only**; never load it into staging/production.

## 2. Environment variables (server)
| Variable | Purpose |
|---|---|
| `NODE_ENV=production` | Disables fs storage, requires DATABASE_URL, enforces TLS to the database |
| `DATABASE_URL` | Supabase Postgres connection string (use the pooler, transaction mode). The role must be able to `SET ROLE authenticated` (the default `postgres` role can) |
| `SUPABASE_URL` | Project URL. Used for JWT issuer/JWKS verification and Storage |
| `SUPABASE_JWT_SECRET` | Only for projects still on legacy HS256 JWTs. Omit when using asymmetric signing keys (verified via JWKS) |
| `SUPABASE_ANON_KEY` | Public key, served to the browser for login and used for Storage calls with the user's token |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret.** Server only. Used solely to send invitations after the database has approved the inviter |
| `APP_URL` | Where invitation links return to |
Never expose the service-role key or JWT secret to the browser or commit them.

## 3. Run locally (dev, no Supabase)
Easiest on Windows, macOS or Linux: the Docker preview, see `PREVIEW.md`. On Ubuntu/Debian with PostgreSQL 16: `npm run demo` (see README.md). Manual steps:
`npm install && (cd web && npm install)`, `npm run db:dev` (local PostgreSQL 16), then in three terminals: the mock auth server (`tests/mock-gotrue.ts`, demo users demo1..demo6@example.invalid / `correct-horse`, **testing only**), the API (`npm run dev`, port 3001) and the web app (`cd web && npm run dev`, port 3000). Set `SUPABASE_JWT_SECRET`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `STORAGE_DRIVER=fs` for the API.
Tests: `npm run test:unit`, `test:rls`, `test:e2e`, `test:ui` (builds the web app, runs the browser tests), `test:all`. `test:supabase` needs a staging project (see checklist).

## 4. Known limitations
- Not verified against a real Supabase project (see checklist section A).
- Access tokens stay valid until expiry after sign-out (keep JWT expiry short).
- Evidence checks are structural; document contents are not read.
- Invitation sent but membership insert failing can leave an orphan invited user (retrying adds the membership without a second email).
- Report PDFs use built-in fonts (no logo image); very wide tables use small type.
- Uploads through the web proxy are limited to 12 MB by configuration (evidence limit is 10 MB).
- Scope 2/3 are implemented (migration 0006); category-specific Scope 3 forms are still generic.
