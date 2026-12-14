# Ertha CarbonHub: local preview

This runs the **real application** on your own computer: the actual Next.js web app, the actual CarbonHub API and calculation engine, and a real PostgreSQL database with all migrations (0001 to 0007) and Row-Level Security. It never connects to Supabase or any real client data.

Two things are stand-ins, and both are clearly labelled in the app:

| Part | In the preview | In production |
|---|---|---|
| Sign-in | **Mock sign-in service** (`tests/mock-gotrue.ts`): six fixed demo accounts, no emails | Supabase Auth |
| Evidence files | Saved inside the app container (`.data/evidence`) | Private Supabase Storage bucket |
| Data | **Sample data** for a fictitious company, entered through the real API | Your clients' data |
| Emission factors | **Illustrative placeholders**, marked ILLUSTRATIVE everywhere | Verified factors you load |

Everything else (calculations, approvals, segregation of duties, client isolation, evidence checks, reports, dashboards) is the real code.

## Option A: Docker (Windows, macOS or Linux)

1. Install **Docker Desktop** (https://www.docker.com/products/docker-desktop) and start it.
2. Unzip `ertha-carbonhub-phase1.zip`. Open a terminal (PowerShell on Windows, Terminal on macOS) in the unzipped `ertha-carbonhub` folder.
3. Run:
   ```
   docker compose -f docker-compose.preview.yml up --build
   ```
   The first run downloads PostgreSQL and Node and builds the app, so it takes about 3 to 6 minutes. When it is ready, the terminal shows a box starting "Ertha CarbonHub PREVIEW is running".
4. Open **http://localhost:3000** in your browser and sign in with one of the accounts below. The password for every account is `correct-horse`.
5. To stop, press `Ctrl+C`. To wipe the preview database and start fresh next time, run:
   ```
   docker compose -f docker-compose.preview.yml down
   ```

Ports used: 3000 (web app) and 54321 (mock sign-in). If another program uses port 3000, stop it first.

## Option B: Ubuntu / Debian (or WSL on Windows), without Docker

Requires Node 22 and PostgreSQL 16.
```
npm install && (cd web && npm install)
npm run demo
```
Then open http://localhost:3000. Press `Ctrl+C` to stop.

## Accounts

| Email | Role | What to try |
|---|---|---|
| demo1@example.invalid | Ertha super administrator | Emission factors, client organisations, approving records a consultant entered |
| demo2@example.invalid | Ertha consultant (assigned to ABC) | Pending approvals, review and approve client records, reports |
| demo3@example.invalid | ABC client administrator | Users, correcting any ABC draft |
| demo4@example.invalid | ABC data owner | New record, upload evidence, submit |
| demo5@example.invalid | ABC management (read-only) | Dashboard and reports, no edit buttons |
| demo6@example.invalid | Data owner at a different client | Confirms none of ABC's data is visible |

## A 10-minute review walkthrough

1. **demo4**: New record, Scope 1, stationary diesel, 1000 L. Watch the live calculation (factor, version, formula). Save, upload any PDF as evidence, then Submit for review.
2. **demo2**: Pending approvals, open the record, Start review, Approve. It moves into the approved inventory on the Dashboard.
3. **demo2**: create a record yourself, add evidence, submit and start review. The Approve button is replaced by a note: another reviewer must approve it (segregation of duties). Approve it as **demo1**.
4. **demo2**: Organisation, close the FY2025 period while a record is pending. It is refused until nothing awaits review. Once closed, no one can change its records until the period is reopened (and the reopening is audited).
5. **demo6**: confirm the ABC data is invisible.
6. Reports: download the Consolidated GHG Inventory as PDF or Excel. Approved and provisional figures are shown separately.

## Secrets

The preview uses throwaway values that exist only in `docker-compose.preview.yml` (preview database password, mock sign-in secret). No Supabase key, service-role key or real secret is used, and none reaches the browser. For a real deployment, see `SETUP.md` and `STAGING_CHECKLIST.md`.
