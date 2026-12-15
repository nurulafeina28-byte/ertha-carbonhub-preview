# Step 2: energy, water, waste and ESG data

Step 2 adds a new **ESG data** page to CarbonHub. It covers energy, water, waste, people, training, health and safety, diversity, governance and community. Nothing was removed, carbon results are unchanged, and every existing test still passes.

## What you can do now

1. **Choose what each client reports.** On the ESG data page, a consultant or client admin clicks "Choose indicators" and ticks the indicators that client reports. There are 30 starter indicators, for example:
   - water withdrawn by source, and water discharged;
   - scheduled waste, recycled waste and landfill waste;
   - hours worked and lost-time injuries;
   - headcount, women on the board, and anti-corruption training.
2. **Enter data.** Pick an indicator, a facility (or the whole organisation), the month and the value. Monthly indicators get one entry per facility per month. Yearly indicators, such as headcount, get one entry per reporting period.
3. **Same approval as carbon.** Each ESG entry opens on the normal record page. You attach the bill or report as evidence, submit it, and a consultant reviews and approves it. The ESG entry follows every rule a carbon record does:
   - another person must approve it;
   - approved entries are locked;
   - closed periods can't be changed;
   - every action is in the audit trail.
4. **See performance.** The ESG data page shows:
   - monthly charts for energy, water and waste;
   - a completeness bar for each indicator, such as "3/12 months";
   - standard figures worked out from approved data: water consumed (withdrawn minus discharged), waste diverted (%), lost-time injury frequency per million hours, female employees (%), staff turnover (%) and training hours per employee.
5. **Grid electricity without typing it twice.** Grid electricity is taken from approved Scope 2 records, so you don't enter it again.

## How it is built (simple version)

ESG entries are stored in the same table as carbon records, marked as "ESG". This means they automatically get the same security as carbon records. Each client only sees its own data, permissions and segregation of duties apply, evidence is required, and the audit log and period locking cover them. The block on direct database access also applies. ESG entries never have an emissions calculation, and they never appear in carbon totals or carbon reports.

The database change (migration 0009) adds two tables: the indicator list and each client's choice of indicators. It also allows the "ESG" type in the records table. Existing records are not changed.

## Rules that protect data quality

The database refuses:
- an indicator the client has not switched on;
- the wrong unit, for example litres for a water indicator measured in m3;
- a percentage above 100;
- the same indicator, facility and month entered twice;
- a yearly indicator entered in any month other than the first month of the period.

Zero is accepted, because "0 lost-time injuries" is a real answer. Ratios stay blank, not zero, when an input is missing.

The GRI references show where an indicator is usually disclosed. They are not a claim of compliance. Framework mapping (GRI, SEDG, Bursa, IFRS) comes in step 3.

## Sample data on the preview

The sample company "ABC Manufacturing (ILLUSTRATIVE DEMO)" now has illustrative ESG figures for January to March 2025: water, waste, safety and people data. Some entries are drafts or awaiting review, so you can try the workflow. All the sample figures are made up for the demo.

## Test results (2026-12-15)

| Suite | Result | New in step 2 |
|---|---|---|
| Unit | 41 / 41 pass | 2 tests (ratios, months) |
| Database security (RLS) | 254 / 254 pass | 29 tests |
| End-to-end API | 59 / 59 pass | 3 tests |
| Browser (Playwright) | 65 / 65 pass | 4 checks |
| Standalone demo | 22 / 22 pass | ESG left out of the carbon-only demo |
| Secret scan | 7 / 7 pass | none |
| Sample-data check | pass | ESG sample data verified |

Two browser tests were updated because the empty-list message now says "No records match these filters", without "Scope 1". The browser test script was also fixed so that it stops the web server it starts.

## Not in this step

- **Framework checklists and ESG reports:** step 3.
- **Importing ESG data from Excel:** you can enter ESG data on screen now. Bulk upload of ESG values can be added later if you want it.
