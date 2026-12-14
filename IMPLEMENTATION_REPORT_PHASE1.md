# Ertha CarbonHub: Phase 1 implementation report (security)

Date: 14 December 2026. Scope: the two high-severity gaps from the audit, plus the medium and low findings that sit in the same code, and a local preview.

**Result:** fixed and tested locally. Every existing suite still passes, and 45 new security tests were added (41 database, 4 API). One item remains unverified: the behaviour on a live Supabase project, because none was available.

## 1. Backup

The original upload is kept unchanged in the project files as `carbonhub/backup/ertha-carbonhub-original-2026-12-14.zip`. All changes are additive: one new migration (`0007`), and no existing table, column, policy, page or endpoint was removed.

## 2. What was fixed

| # | Problem | Fix | Where |
|---|---|---|---|
| S1 | The browser's Supabase key could reach the database tables directly. A consultant could store a calculation with any kgCO2e value and set its factor version, then approve it. | Every table in `public` now refuses requests that arrive through Supabase's Data API (login role `authenticator`). This uses a restrictive RLS policy for reads and writes, plus a trigger that also covers `SECURITY DEFINER` functions such as `review_action`. Calculations and approvals therefore only happen through the CarbonHub API, which computes every figure with the server-side engine. The setup guide also says to remove `public` from the Data API's exposed schemas, which gives a second layer. | `0007` §S1, `SETUP.md` step 2a |
| S1b | A calculation row's value was not checked against anything. | A stored calculation must equal the engine trace it carries (location-based and market-based values). The existing approval guard still requires the inputs hash and factor version to match. | `0007` §S1b |
| S2 | The same consultant could enter, submit and approve a record. | Approval is refused when the approver created, owns, submitted or last changed the record's inputs. This applies to consultants and super administrators alike. New columns `created_by`, `inputs_changed_by` and `inputs_changed_at` are set by the database and cannot be supplied by the client. Existing rows are backfilled. On the record page, the Approve button is replaced by an explanation when it does not apply. | `0007` §S2, `server.ts` (`approvalBlockedReason`), record page |
| S4 | A closed reporting period still let consultants add and change records, and approved records in it could be reopened. | A closed period is locked for every role. A period cannot be closed while records await review. To correct a closed period, it is reopened first, and the reopening is audited. **This is a deliberate behaviour change:** one existing test that expected consultants to write into closed periods was updated. | `0007` §S4 |
| S5 | A factor already used in calculations could be switched between illustrative and verified, or moved to another geography. | These fields are now frozen once a factor is used, along with the existing freeze on code, unit and category. Source wording can still be corrected, and the correction is audited. | `0007` §S5 |
| S6 | A data owner could edit any draft in their client. | Data owners can change, submit or delete only their own records, and cannot reassign them. Client admins and consultants can still correct any record of their client. | `0007` §S2/S6 |

Storage was reviewed with no change needed. The evidence bucket is private, read access is scoped to the client, uploads require edit rights, and there are no update or delete policies. Writing the evidence record itself now goes only through the API.

## 3. Other changes

- `tests/mock-gotrue.ts`: the bind address is configurable (`MOCK_AUTH_HOST`) so the preview can expose the demo sign-in from a container. The default is unchanged.
- `scripts/supabase-stub.sql`: adds the `authenticator` role so tests can imitate Supabase's Data API.
- `tests/ui_next.py`: fixed a test bug that already existed before Phase 1. Next.js adds an empty `role=alert` element, so one assertion read the wrong element. It failed on the untouched original too.
- Scripts in `scripts/` and `tests/` lost their executable bit in the original zip. They are executable again.
- New: `PREVIEW.md`, `docker-compose.preview.yml`, `preview/` (local preview) and this report. `README.md`, `SETUP.md`, `STAGING_CHECKLIST.md` and `SECURITY_NOTES.md` were updated.

## 4. Test results

All runs were on 14 December 2026 against PostgreSQL 16, with the project's Supabase stand-in and mock sign-in.

| Suite | Before Phase 1 (original code) | After Phase 1 |
|---|---|---|
| Unit (engine, units, tokens, import/export, quality) | 35 / 35 | 35 / 35 |
| Database: RLS, workflow and new security tests | 173 / 173 | **214 / 214** (41 new) |
| API end-to-end over HTTP | 47 / 47 | **51 / 51** (4 new) |
| Browser UI (production build, Chromium) | 55 / 56 (test bug, see above) | 56 / 56 |
| Secret scan (no keys in the browser bundle or source) | n/a | 7 / 7 |
| Standalone demo | n/a | 22 / 22 |
| Demo data check (sample totals) | n/a | passed: Scope 1 16.491, Scope 2 109.600 location / 118.000 market, Scope 3 80.403 tCO2e |
| Real Supabase integration | not run | **not run** (no project available) |

How each of your checks was verified:

| Your check | Evidence |
|---|---|
| Scope 1 calculations correct | 1,000 L diesel gives 2.700 tCO2e (1000 L × 2.7 kgCO2e/L), shown live in the browser. The API test confirms that an approved LPG record equals quantity × library factor. |
| Existing factors and methods preserved | The sample-data totals are identical before and after Phase 1. No factor or engine code was changed. |
| Results cannot be manipulated | Database tests: Data API writes refused (5 tests), a calculation that does not match its trace is refused, a stale calculation cannot be approved. |
| Client data isolated | The 173 original isolation and RLS tests still pass. In the browser, a user from another client opening an ABC record gets "Not found". |
| Evidence uploads and submissions | API and browser tests cover upload, type checks, removal with a reason, and evidence required before submission and approval. |
| Reviewer and approver permissions | Segregation-of-duties tests (database and API). The browser shows the explanation instead of Approve, and a second reviewer can approve. |
| Approval workflows | Draft, submitted, under review, clarification, approved, rejected and reopen are all covered by the existing tests, which pass. |
| Existing features keep working | All five suites listed above pass. All 14 pages were opened as each of the 6 roles with no errors. |

## 5. Not verified

1. **A live Supabase project.** Supabase Auth, Storage policies, and the Data API lockout on Supabase's real `authenticator` role have only been tested locally. The staging checklist lists the exact checks, including two new Phase 1 checks.
2. **The Docker preview image build.** This workspace cannot download container images, so the Docker build was not run here. The same start-up script, database set-up and sample data were run directly on this machine, and the walkthrough in `PREVIEW.md` was clicked through in a real browser.

## 6. Remaining issues (next phases)

From the audit and still open:

- 2026 data quietly uses the 2025 factor.
- Verified factors are not preferred over illustrative ones.
- The CO2, CH4 and N2O breakdown and the GWP sets are not used.
- Results carry floating-point noise.
- The activity method accepts currency units.
- Scope 3 duplicates only produce a warning.
- Listing records is slow at large volumes.
- There are no data-gap checks.

These form Phase 2 (engine integrity).

Lower-risk items accepted for now: adding a member reveals whether an email already has an account; there is no API rate limiting; the content security policy allows `unsafe-inline`; there is no malware scan of uploads.

## 7. Still required before production

1. A Supabase staging project. Apply migrations 0001 to 0007, remove `public` from the exposed schemas, then run `npm run test:supabase` and the staging checklist.
2. Verified emission factors from authoritative sources (Energy Commission, DEFRA, IPCC, IEA). The sample factors are placeholders.
3. Backup and recovery: enable Supabase Point-in-Time Recovery on the production project, schedule a regular export of `audit_logs` to write-once storage, and test a restore.
4. Monitoring and alerting for the API, MFA for Ertha staff, API rate limiting, and malware scanning of uploads.
5. Hosting for the API (Node 22) and the web app, with secrets kept in the host's secret store.
