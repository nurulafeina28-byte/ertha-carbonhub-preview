# Step 3: Reporting frameworks and ESG reports

## What you can do now
- **Choose frameworks per client** on the new **Frameworks** page (consultants and client administrators): GRI, Bursa Malaysia, IFRS S1/S2 (Malaysia's NSRF) and SEDG.
- **See how complete each disclosure is.** Every disclosure shows *Complete*, *Partial* or *Missing*, the figures CarbonHub already has, and in plain words what is still missing.
  - Figures come **only from approved data**: the carbon inventory (Scope 1, 2 and 3, intensity) and the ESG indicators from step 2.
  - Draft or pending records are never used. Instead, the page says how many records are still waiting for approval.
- **Write the narrative answers** that numbers cannot cover, for example governance, climate risks, policies, or breakdowns CarbonHub does not collect yet (such as age groups). An answer can be a *Draft* or *Ready*. Answers are locked when the reporting period is closed, and every change is in the audit log.
- **Download a draft report** for each framework as PDF, Excel or CSV. It contains a disclosure index, the written answers and a "gaps to close" list.

## What it will never do
- It never says a client **complies** with a framework. "Complete" only means CarbonHub has the information that disclosure asks for. Every report carries a DRAFT banner saying so.
- It never fills a gap by guessing. Two examples:
  - Energy in MWh (GRI 302-1, Bursa C4(a), SEDG E2.1) adds up approved grid electricity, solar used on site and fuel energy stated on bills (GJ). If fuel is used but its energy is not reported, the disclosure stays *Partial*, because CarbonHub does not turn litres into energy by itself.
  - Bursa C11(c) needs both business travel and employee commuting. If either is missing, it stays *Partial*.

## Disclosures included (65)
| Framework | Count | Examples |
|---|---|---|
| GRI | 20 | 2-7, 2-9, 205-2/3, 302-1, 303-3/4/5, 305-1 to 305-5, 306-3/4/5, 401-1, 403-9, 404-1, 405-1 |
| Bursa Malaysia | 18 | C1(a), C1(c), C2(a), C3(a)/(b), C4(a), C5(a)/(b)/(c), C6(a)/(c), C7(a), C8(a), C9(a), C10(a), C11(a)/(b)/(c) |
| IFRS S1/S2 (NSRF) | 10 | Governance, strategy, risk management (S1 and S2), S2 29(a) Scope 1/2/3, climate targets |
| SEDG | 17 | E1.1, E1.2, E1.5, E2.1, E3.1, E4.1, S1.1, S2.1, S2.2, S3.1, S3.2, S4.1, S5.1, G1.1, G2.1, G4.1, G4.2 |

The wording is a short summary of each requirement. Please check the codes against the editions you report under. The SEDG list follows the Capital Markets Malaysia guide (October 2023 edition). If you use a later SEDG edition, tell me and I will update the list. Disclosures that depend on later steps (targets in step 4, suppliers in step 6) are answered in writing for now.

## Security (same protections as the rest of CarbonHub)
- Database migration `0011_step3_frameworks.sql` adds three tables:
  - the disclosure catalogue, which only a super admin can change;
  - each client's chosen frameworks;
  - the written answers.
- Each client sees only its own choices and answers. Data owners and management can read them but not change them. Direct database (Data API) access is blocked. Answers cannot be deleted. Closed periods lock them. Everything is audited.

## Sample data
The sample company "ABC Manufacturing" now reports against GRI and Bursa and has one sample draft answer. Your company organisation has no frameworks chosen yet. Tick the ones you report against on the Frameworks page.

## Tests (all passing)
Unit 46 (5 new), database security 279 (18 new), API workflow 61 (1 new), browser UI 69 (4 new), standalone 22, secrets 7, and the one-command demo check.

## Still to come
- A Word (.docx) version of the draft report. It needs one free library, which I will add if you want it.
- Targets and initiatives (step 4), which will fill GRI 305-5 and the IFRS S2 targets automatically.
