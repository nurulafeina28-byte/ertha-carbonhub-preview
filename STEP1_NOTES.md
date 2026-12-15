# Step 1: sharper carbon accounting and checks

This is the first of eight steps in the plan for ASUENE-inspired features. It builds on the redesign version (commit 2db8e45). Nothing was removed. The approval workflow, roles, and Phase 1 security controls all work as before, and every existing test still passes.

## What changed, in plain language

**1. CarbonHub prefers verified emission factors.**
When both a verified factor (with a real source) and an illustrative placeholder exist for the same fuel, CarbonHub now uses the verified one. Before, a placeholder could win if it was tagged with a more specific location.

**2. Older factors are never used silently.**
A factor for the record's year may not exist yet, because factors are often published a year or two late. In that case CarbonHub still uses the latest earlier year, as before. Now it also says so:
- the record's calculation box shows "No 2025 factor exists yet, so the 2024 factor was used";
- the record gets a new **"Older emission factor used"** data-quality warning.

**3. Factors can be split by gas (CO2, CH4, N2O).**
When adding a factor or a new version, open "Optional: split by gas":
- enter kg of each gas per unit, as published;
- choose the IPCC set (AR5 or AR6).

CarbonHub works out the CO2e value, and the database refuses a value that does not match the gas split. Each record's calculation then shows its emissions by gas. Factors entered as a single CO2e value still work exactly as before.

**4. Factors can link to their source.**
Each factor can store a web link to the publication it came from. The link appears in the factor library and on each record.

**5. No more tiny rounding errors.**
Results are rounded to 6 decimal places, so a value such as 0.30000000000000004 kg is stored as 0.3 kg. This changes results by less than a millionth of a kilogram.

**6. Three new automatic checks.** These appear on the record page and the Data quality page:
- **Calculation failed** (error, blocks approval): the record cannot be calculated, for example because its factor was deactivated. Before, this only showed as "n/a".
- **Big change from last year** (information): this month's total for the same facility and activity is more than 50% higher or lower than the same month last year.
- **Older emission factor used** (warning): see point 2.

**7. A new "Months with no data" panel on the Data quality page.**
It lists every Scope 1 or Scope 2 activity that has bills for some months of the reporting period but not others, for example "Plant 2 diesel: missing Feb, Apr, May". Scope 3 is left out because it is often reported once a year.

**8. Bulk factor upload (super admin only).**
The Emission factors page has a new "Upload many factors from Excel or CSV" card. You download the template, fill it in, click "Check file" to find mistakes without saving anything, then click "Upload factors". The upload follows these rules:
- An existing code gets a new version. Its category, activity, unit and location must match, so a factor can't be changed by accident.
- A new code becomes a new factor.
- If any row is wrong, nothing is saved, and each problem is listed by row number.
- Rows are saved as illustrative unless they say `is_illustrative = no`, and verified rows must name their source.
- The example rows in the template are refused, so placeholder numbers can't slip in.

## What did not change

- **Approved results:** they keep the exact factor version and calculation they were approved with.
- **Existing data:** all existing factors and records stay as they are. The database change (migration 0008) only adds optional columns.
- **Security:** only super admins can add or upload factors, and factor versions still can't be edited or deleted. The block on direct database access from Phase 1 also covers the new columns.
- **Docker and paid services:** none were added.

## Test results (run on this branch, 2026-12-15)

| Suite | Result | New in Step 1 |
|---|---|---|
| Unit (calculation engine, checks, factor rules) | 39 / 39 pass | 4 tests |
| Database security (RLS) | 225 / 225 pass | 11 tests |
| End-to-end API (real database) | 56 / 56 pass | 5 tests |
| Browser (real app, Playwright) | 61 / 61 pass | 5 checks |
| Standalone demo (engine matches server) | 22 / 22 pass | uses the same rounding |
| Secret scan | 7 / 7 pass | — |
| Demo data check | pass | — |

**One test was changed on purpose.** A unit test expected 1 GJ of heat × 0.2 to give 55.55555555555556 kg. It now expects 55.555556 kg because of the 6-decimal rounding.

## Still to do in later steps

- **Factor approval workflow** (a second person approves new factors) and **client-specific factor sets**: step 8.
- **The year-on-year check** compares with last year only when last year's records are in CarbonHub.
