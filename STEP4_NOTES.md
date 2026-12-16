# Step 4: Targets and initiatives

## What you can do now
- **Set reduction targets** on the new **Targets** page (consultants and client administrators). Each target records:
  - which scopes it covers (1, 2, 3, 1+2 or 1+2+3);
  - the Scope 2 method (location- or market-based);
  - absolute tCO2e or intensity (per employee or per million revenue);
  - a base year (a reporting period), a target year and the reduction percentage.
- **Follow progress** using **approved emissions only**: base year, target value, latest approved year, % of the way to the target, and whether you are on or behind a straight-line path. A chart shows approved emissions, the path (dashed) and the forecast (dotted).
- **Forecasts are labelled as forecasts.** A forecast is a straight-line trend through your approved years and needs at least two different years. It is never stored and never treated as a result.
- **Track initiatives**, for example LED retrofits, solar or fuel switches. Each one has a type, scope, linked target, facility, owner, status, dates, investment, yearly cost saving and expected reduction (an *estimate*).
  - When an initiative is completed, you can record a **measured reduction**. CarbonHub requires a short note on how it was measured, such as "TNB bills before and after".

## Safeguards
- **Missing data is never treated as zero.** If any covered scope has no approved data in a year, that year is not plotted, and the page says why. Records still waiting for approval are flagged, so you know a figure may change.
- **Targets cannot be quietly changed.** Once a target is active, its scopes, base year, target year and percentage are fixed. To change one, retire it and set a new target. Retired targets cannot come back. Nothing is deleted.
- **Estimates stay separate.** Expected savings are never added to or taken from the inventory.
- **Same protections as the rest of CarbonHub:**
  - each client sees only its own targets;
  - data owners and management can view them but not change them;
  - the base period must belong to the same client;
  - direct database access is blocked, and everything is in the audit log.

## Frameworks now filled automatically
- **IFRS S2 climate targets:** filled from active targets.
- **GRI 305-5 and the new SEDG E1.3, E1.4 and E1.6:** filled from completed initiatives with a measured reduction that ended in the period.
- A written answer can still add context, or explain why there is no target yet.

## Sample data
"ABC Manufacturing" has a sample 45% Scope 1+2 target for 2030 (base FY2025) and two sample initiatives. Only the base year shows, because the sample has one year of data. Your company organisation has no targets yet.

## Database
Migration `0012_step4_targets_initiatives.sql` adds two new tables, `targets` and `initiatives`. Existing data is unchanged.

## Tests (all passing)
Unit 50 (4 new), database security 305 (26 new), API workflow 62 (1 new), browser UI 74 (5 new), standalone 22, secrets 7, and the one-command demo check.
