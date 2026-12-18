# Final adjustments: what changed (plain language)

Branch `final-adjustments`, built on top of step 5 (dashboard and insights). Nothing has been removed from the database, the security rules or the approval workflow.

## 1. Sample data cleaned up
- The online preview no longer loads the made-up "ABC Manufacturing" company, its sample records or the placeholder ("illustrative") factors.
- It now starts with only **your company's data** from the Carbon Emission Tracker (551 records for FY2025 and FY2026, still drafts until evidence is attached and a consultant approves them). Each restart checks the totals against your spreadsheet and stops if they differ. They match exactly.
- The five sign-in accounts are kept, renamed to "Ertha Super Admin", "Ertha Consultant", "Company Client Admin", "Company Data Owner" and "Company Management". All of them now open your company.
- The automated tests still use the sample company in a separate test database. That data never reaches the preview.

## 2. Scope 1, 2 and 3 buttons removed from the menu
- The dashboard now has a **Scope** filter (Scope 1, 2, 3, ESG data) and a **Category** list that changes with the scope chosen (for example, Scope 3 lists the 15 categories). Together with period, facility, department and fuel, this gives every view from one place.
- The detailed Scope pages still exist (nothing was deleted). The dashboard links to them for people who need the full scope tables.

## 3. Upload bill (new "Upload bill" menu item)
- Choose a PDF or photo of a TNB, SESB or Sarawak Energy electricity bill, a water bill or a fuel receipt, then press **Read bill**.
- CarbonHub reads it **inside your browser** with free tools (PDF.js for normal PDFs, Tesseract for scanned PDFs and photos). The file is not sent to any AI service, and nothing is paid.
- It fills in the quantity (kWh, m³ or litres), month, billing period, account number, supplier, amount and grid region. Every value it read is marked **"Read from bill: please check"**. You can correct anything before saving.
- **Save as draft with the bill attached** creates a draft record and attaches the bill as evidence. It counts only after it is submitted and a consultant approves it, the same as any other record. The record page shows what was read from the bill.
- Limits: unusual layouts may not be read. In that case, fields stay empty and you type them in. Handwriting is not supported.

## 4. Guide
- A **Guide: how to use CarbonHub** button sits above Sign out. It walks through 7 steps: set up, add data, attach evidence and submit, review and approve, see results, set targets, and report.

## 5. Emission factors: latest published versions, with links
| Factor | Source | Status |
|---|---|---|
| Malaysia grid electricity 2022, 2023, 2024 (Peninsular 0.769 / 0.760 / **0.740**, Sabah, Sarawak) | Energy Commission (Suruhanjaya Tenaga), *Grid Emission Factor in Malaysia 2022-2024 (Provisional)*, published 23 Feb 2026, [link](https://myenergystats.st.gov.my/documents/d/guest/grid-emission-factor-gef-in-malaysia-2022-2024-provisional-) | Checked. Your tracker's 0.74 equals the latest published value. |
| Refrigerants R-32, R-134a, R-410A | IPCC AR6 (2021), WG I Chapter 7, [link](https://www.ipcc.ch/report/ar6/wg1/chapter/chapter-7/) | Checked |
| Travel, commuting and waste factors in your tracker (34) | UK DESNZ/DEFRA conversion factors, [link](https://www.gov.uk/government/collections/government-conversion-factors-for-company-reporting) | Linked, **not yet compared** with the 2026 edition (download blocked from my workspace) |
| Water supply (2) | Air Selangor Sustainability Report 2025, [link](https://hydrohub.airselangor.com/content/uploads/2025/06/Air-Selangor-Sustainability-Report-110525-compressed.pdf) | Linked, not yet checked against the page |
| Walking (0) | Your tracker, no source | Kept as Illustrative. Walking has no fuel, so 0 is normal, but it has no published source. |

Each link shows on the **Emission factors** page (click the source name). No value was invented or changed.

**What I need from you:** download the DESNZ 2026 flat file from
https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026
("Conversion factors 2026: flat file") and upload it here. I will then add the exact 2026 values as new factor versions, with the link. Old records keep the factor version they were calculated with.

## Tests (all passing)
unit 56 · security (RLS) 305 · API 63 · browser 83 · standalone 22 · secrets 7 · demo check pass.
Also checked: the preview start-up (as on Render) from an empty database: only your company loads, totals match, factor links show, bill reading files load, and there are no browser errors.
New browser tests cover: no Scope buttons in the menu, the guide, the scope and category filter, reading a PDF bill (2,010 kWh, March 2025), saving it as a draft with the bill attached, and reading a scanned image with OCR.
