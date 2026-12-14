# Ertha CarbonHub

Multi-client carbon accounting platform by Ertha Energy: Scope 1, Scope 2 (location- and market-based) and Scope 3 (all 15 GHG Protocol categories), with data collection, review and approval, an emission factor library, a consolidated inventory dashboard and PDF / Excel / CSV reports.
Stack: Next.js 16, React 19, TypeScript, Tailwind 4, Recharts (`web/`); Node 22 API (`server.ts`, `lib/`); PostgreSQL with Row-Level Security (`supabase/migrations/0001-0007`).

## Status: read this first
| Level | What |
|---|---|
| **Implemented and tested locally** | Everything listed under Features, against local PostgreSQL 16, a Supabase stand-in and a **mock** sign-in service. Test results below. |
| **Verified against a real Supabase project** | **Nothing yet.** Supabase Auth (login, invitations, password-reset emails), Storage policies and real JWT keys have not been run against a live project. No project or credentials were available. |
| **Not implemented** | See "Not built" below. |

**Do not treat this as production-ready.** Emission factor values in the demo are illustrative placeholders, not official figures.

## Local preview
See **`PREVIEW.md`**: Docker on Windows, macOS or Linux (`docker compose -f docker-compose.preview.yml up --build`, then http://localhost:3000), or `npm run demo` on Ubuntu/Debian.

## Run the demo (one command)
Requires Node 22, PostgreSQL 16 on this machine (the script uses `runuser -u postgres`, Ubuntu/Debian), and `npm install` in `.` and `web/`.
```
npm install && (cd web && npm install)
npm run demo          # builds, starts everything, loads sample data, prints the accounts
```
Open http://localhost:3000. DEMO MODE uses a **mock** sign-in service (`tests/mock-gotrue.ts`) and **sample data** for "ABC Manufacturing Sdn. Bhd. (ILLUSTRATIVE DEMO)". Password for all accounts: `correct-horse`.

| Account | Role |
|---|---|
| demo1@example.invalid | Ertha super administrator |
| demo2@example.invalid | Ertha carbon consultant (assigned to ABC) |
| demo3@example.invalid | ABC client administrator |
| demo4@example.invalid | ABC client data owner |
| demo5@example.invalid | ABC client management |
| demo6@example.invalid | Other client data owner (separate tenant) |

A 3-minute walkthrough: sign in as demo4, add a Scope 2 record with a REC (see location 5.000 vs market-based side by side), upload evidence, submit; sign in as demo2, open Pending approvals, start review and approve; open the Dashboard, Scope 2, Scope 3 and Reports (Consolidated GHG Inventory PDF); sign in as demo6 and confirm ABC's data is invisible.

## Standalone HTML demo (no install)
`dist/ertha-carbonhub-demo.html` is a single file: double-click it. It runs entirely in your browser with the same sample data and the same calculation rules as the platform (checked: identical results for all 29 sample records), including the owner and consultant workflow, Scope 2 location and market results, Scope 3 methods, the dashboard and a printable report. It has no server, no sign-in and no storage: reload resets it. Rebuild with `npm run build:standalone`; test with `npm run test:standalone`.

## Features
- **Roles and tenancy:** Super admin, Consultant (assigned clients only), Client admin, Data owner, Management; isolation enforced by PostgreSQL RLS; invitations and member management; server-side session check option.
- **Scope 1:** stationary, mobile, fugitive; evidence; draft, submit, review, approve / reject / clarify; locked approvals with audited reopen.
- **Scope 2:** electricity, steam, heating, cooling; grid-region factors (Peninsular Malaysia, Sabah, Sarawak); location-based and market-based reported side by side and never added; renewable instruments (REC, GoO, PPA, green tariff) need a certificate reference; supplier-specific and residual-mix factors; documented fallback when neither exists.
- **Scope 3:** all 15 categories with relevance screening (active / excluded with justification / not assessed); methods: activity-based, spend-based (no silent currency conversion), mass x distance, supplier-specific; factors come only from the library.
- **Factor library:** sources, geography, effective year, units, versions (append-only), verified vs illustrative vs historical vs inactive; approved results keep the version used.
- **Dashboard and reports:** consolidated inventory (by scope, category, facility, month, period, intensity, completeness, approval status); 10 report types in PDF, Excel and CSV with approved and provisional figures separated.
- **Data quality:** advisory flags with explanations; never modifies data.
- **Integrity:** every calculation stores factor version, formula and an input hash; changed inputs cannot be approved on a stale calculation; audit trail for data, factors, members and evidence.
- **Phase 1 security (migration 0007):** the Supabase Data API cannot read or write application tables (all data goes through the API and its server-side engine); a stored calculation must match its engine trace; segregation of duties (nobody approves a record they created, own, submitted or changed); closed periods locked for every role; used factors keep their geography and verification status; data owners change only their own records. See `IMPLEMENTATION_REPORT_PHASE1.md`.

## Tests (latest local results)
Prerequisites for the browser and report tests: `pip install playwright pypdf && playwright install chromium`.

| Command | Result |
|---|---|
| `npm run test:unit` (engine, auth, files, import/export, quality, catalogue) | 35 / 35 (re-run 2026-12-14) |
| `npm run test:rls` (real PostgreSQL, adversarial RLS and workflow, incl. Phase 1 security) | 214 / 214 (re-run 2026-12-14) |
| `npm run test:e2e` (API over HTTP, signed tokens, reports parsed from PDF/XLSX/CSV) | 51 / 51 (re-run 2026-12-14) |
| `npm run test:ui` (production build in a real browser, mock sign-in) | 56 / 56 (re-run 2026-12-14) |
| `npm run test:secrets` (no service-role key or JWT-shaped secret in frontend or source) | 7 / 7 |
| `npm run demo:check` (demo data loads and verifies) | passed |
| `npm run test:supabase` (real Supabase integration) | **not run** (no project; test skips) |

## What you need to provide (never paste secrets into chat; use your host's secret store)
1. A Supabase **staging** project; apply `supabase/migrations/0001` to `0007` in order, and remove `public` from the Data API's exposed schemas (SETUP.md step 2a).
2. Environment variables on the API host: `DATABASE_URL`, `DATABASE_SSL_CA`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (API only), `SUPABASE_JWT_SECRET` (legacy HS256 only), `APP_URL`, `NODE_ENV=production`. On the web host: `API_URL` (build time) and `SUPABASE_URL`.
3. Supabase Auth settings (sign-ups off, redirect URLs `/accept-invite` and `/reset-password`, JWT expiry <= 1 h) and the first super administrator row.
4. **Verified emission factors** from authoritative sources (Energy Commission / Malaysian grid publications, DEFRA, IPCC, IEA). I did not and will not supply official values.
5. Then run `npm run test:supabase` against staging. See `STAGING_CHECKLIST.md` and `SECURITY_NOTES.md`.

## Not built / limitations
- Real Supabase verification (above). The planned staging verification suite is not written beyond the earlier skipped integration test.
- Category-specific Scope 3 calculators beyond the four generic methods; Scope 3 data for categories 8-15 depends on factors you load.
- Base-year recalculation, reduction targets and decarbonisation tracking, supplier engagement, subscription and billing, API integrations.
- Editing of organisation structure is limited to what the Organisation page offers (no deletion by design; deactivate instead).
- Evidence checks are structural; invoice contents are not read.
- Reports use built-in PDF fonts and no logo image.
- All demo factor values are placeholders. In the demo the illustrative residual-mix factor happens to be higher than the grid factor, so market-based can exceed location-based.
