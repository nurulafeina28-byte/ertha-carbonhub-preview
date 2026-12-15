# Ertha CarbonHub: hosted preview

A browser link to the **real application** (the unchanged Next.js web app, CarbonHub API, calculation engine and PostgreSQL database with all migrations and Row-Level Security), loaded with **sample data** for a fictitious company. No Docker, nothing to install on your computer.

## How it is put together

`deploy/launcher.mjs` starts, inside one web service:
- a private PostgreSQL 16 database used only by this preview (it runs inside the service, holds the sample company plus the company data from `data/company/` (the client Carbon Emission Tracker, including real employee names in commuting descriptions), and is rebuilt from scratch every time the service starts);
- the app's own mock sign-in service (`tests/mock-gotrue.ts`), the API (`server.ts`) and the Next.js web app, exactly as `npm run demo` does;
- a front door on the public URL that asks for a **preview access code** before anything else is reachable, then sends `/auth/v1/*` to the mock sign-in service and everything else to the web app. The mock service's test helpers are never reachable from outside.

The app code is not changed. `render.yaml` (repository root) tells Render how to build and start it.

## Secrets

- No Supabase URL, anon key, service-role key or real database credential exists in this preview.
- The sign-in signing secret and the database password are random values made fresh at every start, held only inside the service, and never sent to the browser. A restart signs everyone out.
- `PREVIEW_ACCESS_CODE` is stored in Render's environment settings, not in the repository.

## Accounts (password for all: `correct-horse`)

| Email | Role |
|---|---|
| demo1@example.invalid | Ertha super administrator |
| demo2@example.invalid | Ertha consultant (assigned to ABC Manufacturing) |
| demo3@example.invalid | ABC client administrator |
| demo4@example.invalid | ABC data owner |
| demo5@example.invalid | ABC management (read-only) |
| demo6@example.invalid | Data owner at a different client (sees none of ABC) |

## What is real and what is sample

| Area | In the hosted preview |
|---|---|
| Records, evidence workflow, review and approval, segregation of duties, closed periods, audit trail | **Real backend** (API + database + RLS) |
| Scope 1, 2 and 3 calculations, live calculation preview | **Real engine**, using illustrative factors |
| Dashboards, consultant overview, data quality, factor library, organisation settings, PDF / Excel / CSV reports | **Real backend**, reading the preview database |
| Client isolation (demo6 sees nothing of ABC) | **Real** (database RLS) |
| Sign-in | **Mock** sign-in service with six fixed demo accounts. Forgot-password and invitation emails are not sent. |
| Evidence files | Stored on the preview service's own disk, deleted at restart (production: private Supabase Storage) |
| Company data | **Sample data** for ABC Manufacturing FY2025, loaded through the real API at start |
| Emission factors | **Illustrative placeholders**, marked ILLUSTRATIVE in the app. Not for real reporting. |
| Not built yet (roadmap) | AI document extraction, ESG metrics, framework reports (Bursa, NSRF, IFRS S1/S2), targets and decarbonisation |

## Behaviour on Render's free plan

- After 15 minutes with no visitors the service sleeps. The next visit takes about a minute to wake and shows a "starting" page that refreshes by itself.
- Waking up, redeploying or restarting **resets the preview to the original sample data**. Anything you entered is cleared. This is deliberate: the preview never keeps data.
- The free plan has 512 MB of memory, which is enough for one or two reviewers. A paid instance (Render "Starter") does not sleep, so entries stay until the next restart or deploy.

## Run the same thing on any Linux host without Docker

```
npm ci && (cd web && npm ci && npm run build) && (cd deploy && npm ci)
PREVIEW_ACCESS_CODE=choose-a-code PUBLIC_URL=https://your-host node deploy/launcher.mjs
```
Run it as a normal (non-root) user; PostgreSQL refuses to start as root.
