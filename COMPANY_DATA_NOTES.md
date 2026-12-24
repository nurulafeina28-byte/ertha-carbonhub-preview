# Your company data in CarbonHub (Carbon Emission Tracker import)

## What was done
- Your workbook **Carbon Emission Tracker.xlsx** was converted into CarbonHub's normal import files (`data/company/`) by `scripts/company/convert_tracker.py`.
- `scripts/company/company-data.ts` loads it as a **second organisation**, "Company data (Carbon Emission Tracker)", next to the sample company. It goes through the real API, so every security rule, check and the audit log apply. You can rename the organisation on the Organisation page.
- Setup: one facility, "Kuala Lumpur office" (Malaysia), and two reporting periods, FY2025 and FY2026 (calendar years). Scope 3 categories 1, 5, 6 and 7 are switched on.
- **551 activity records**: 179 for 2025 and 372 for 2026. They are saved as **drafts**, because the spreadsheet has no evidence files and CarbonHub never approves without evidence and a consultant's review.
- Commuting descriptions keep the **real employee names**, as you chose.

## New feature: client-specific emission factors
Your tracker's factors are saved as **your company's own factor set**. They are used only for your company and never for other clients. The sample company keeps the shared library. On the Emission factors page, a new "Applies to" column shows who each factor belongs to, and super admins can add or upload factors for one client. This was planned for step 8 and has been brought forward because your data needs it. It is protected by database rules (migration `0010_client_factor_sets.sql`).

## Proof that the numbers match your spreadsheet
CarbonHub recalculated every record itself. Totals by area, in kg CO2e:

| Area | 2025 CarbonHub | 2025 tracker | 2026 CarbonHub | 2026 tracker |
|---|---|---|---|---|
| Electricity (Scope 2) | 16,229.680 | 16,229.680 | 13,234.900 | 13,234.900 |
| Water (Scope 3 cat 1) | 8.293 | 8.293 | 5.701 | 5.701 |
| Waste (Scope 3 cat 5) | none | none | 50.317 | 50.317 |
| Business travel (cat 6) | 19,209.298 | 19,209.298 | 29,874.774 | 29,874.774 |
| Commuting (cat 7) | 10,866.132 | 10,866.132 | 25,091.425 | 25,091.425 |

The loader stops with an error if any total differs. Your tracker's own arithmetic (quantity × factor) was also checked on every row, and no mistakes were found.

## What was left out, and why
- **Rows:** one water row (R00038, Feb 2026) with quantity 0, and the placeholder row "aa".
- **Factors:**
  - Diesel (EF001) and Petrol (EF002): no activity rows use them.
  - Wastewater: it has no factor ID, no 2025 value and no source.
  - The placeholder "aa".

## Please confirm these factor points (nothing was changed or guessed)
1. **CO2 or CO2e.** The factor unit says "kg CO₂/…" but your Read_Me says the results are kg CO₂e. CarbonHub treats the factors as CO2e, as your formula does.
2. **2026 grid factor.** The 2026 value is 0.74, the same as 2025 ("MYenergystat"). It looks carried forward, so please confirm it or give the 2026 published value.
3. **Waste factors.** Mixed cans, paper board, paper mixed and plastics all have the same value (0.00468568 in 2025, 0.00465358 in 2026). In DEFRA this is normally only true for the "closed-loop/open-loop recycling" rows, so please confirm these are the recycling factors you meant.
4. **MRT, LRT and Train** use the UK national rail factor as a stand-in. That is acceptable if it is noted as a proxy, but a Malaysian value would be better.
5. **Flights** use one factor per km, with no difference for short or long haul or for cabin class.
6. **Walking (EF021)** is 0 because walking uses no fuel or electricity. Since 2026-12-24 it cites the GHG Protocol Scope 3 guidance (Category 7, pages 92 to 93) and is no longer marked *illustrative*, so it does not trigger the placeholder-factor warning. No totals change.
7. **DEFRA values** could not be checked against gov.uk from here. Each factor says "confirm against the published source table".
8. **Similar flight rows** (same date and route) were kept. They probably mean several travellers. Please confirm.

## What happens next
- Records are drafts. To make them part of the approved inventory: attach evidence (a bill or log), submit, and have a consultant approve, as for any other record.
- **On the online preview the database is rebuilt at every restart.** Your data is reloaded each time, but approvals and evidence added in the preview are lost. For real use, load the same files into the production database.
- To update the data later: re-run `python3 scripts/company/convert_tracker.py <workbook.xlsx> data/company`, then redeploy.

## Tests (all passing)
Unit 41, database security 261 (7 new for client factors), API workflow 60 (1 new), browser UI 65, standalone 22, secrets 7, and the one-command demo check, which now also loads and verifies your company data.
