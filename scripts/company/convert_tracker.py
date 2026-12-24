"""Convert the client's 'Carbon Emission Tracker.xlsx' into CarbonHub import files (factor upload + activity import).
Usage: python3 -I scripts/company/convert_tracker.py <tracker.xlsx> <out_dir>
Factors are taken exactly as recorded in the workbook; nothing is invented or substituted. Rows that cannot be imported are listed in conversion_report.json."""
import csv, json, sys, datetime, collections
import openpyxl

src, out = sys.argv[1], sys.argv[2]
# Links to the published source of each factor family. Checked 2026-12-18.
SOURCE_URL = {
  'MYenergystat': 'https://myenergystats.st.gov.my/documents/d/guest/grid-emission-factor-gef-in-malaysia-2022-2024-provisional-',
  'Air Selangor SR2025': 'https://hydrohub.airselangor.com/content/uploads/2025/06/Air-Selangor-Sustainability-Report-110525-compressed.pdf',
  'DEFRA': 'https://www.gov.uk/government/collections/government-conversion-factors-for-company-reporting',
}
# The tracker's grid factor (0.74) equals the latest published Peninsular Malaysia value, so it is cited exactly.
GRID_PUB = 'Energy Commission (Suruhanjaya Tenaga), Grid Emission Factor (GEF) in Malaysia 2022-2024 (Provisional), published 23 Feb 2026: Peninsular Malaysia 2024 = 0.740 kgCO2e/kWh, the latest year published, used for 2025 and 2026'
# DESNZ 2026 check (UK Government GHG Conversion Factors for Company Reporting 2026, full set, version 1, uploaded by the client 2026-12-18).
# For each tracker activity: (tracker 2026 value, how it is made up from the published tables, the full CO2e + WTT alternative).
# Every tracker 2026 value equals the published "kg CO2e of CO2 per unit" column + the WTT factor (travel) or the published per-tonne factor / 1000 (waste).
DESNZ26_URL = 'https://www.gov.uk/government/publications/greenhouse-gas-reporting-conversion-factors-2026'
DESNZ26 = {
  'waste_domestic_landfill': (0.49728993, "Waste disposal: Household residual waste, landfill 497.28993 kgCO2e/tonne / 1000", None),
  'waste_metal_mixed_cans': (0.00465358, "Waste disposal: Metal: mixed cans, closed-loop recycling 4.65358 kgCO2e/tonne / 1000", None),
  'waste_paper_board': (0.00465358, "Waste disposal: Paper and board: board, closed-loop recycling 4.65358 kgCO2e/tonne / 1000", None),
  'waste_paper_mixed': (0.00465358, "Waste disposal: Paper and board: mixed, closed-loop recycling 4.65358 kgCO2e/tonne / 1000", None),
  'waste_plastics': (0.00465358, "Waste disposal: Plastics: average plastics, closed-loop recycling 4.65358 kgCO2e/tonne / 1000", None),
  'travel_national_rail': (0.03953, "Business travel- land: National rail CO2 0.03056 + WTT- rail 0.00897", 0.03989),
  'travel_business_car': (0.20683, "Business travel- land: Average car, petrol CO2 0.16084 + WTT- cars average petrol 0.04599", 0.20751),
  'travel_international_flight': (0.16328, "Business travel- air: International, to/from non-UK, average passenger, with RF, CO2 0.14166 + WTT- flights 0.02162", 0.16415),
  'commute_car_average_diesel': (0.21243, "Business travel- land: Average car, diesel CO2 0.17097 + WTT- cars average diesel 0.04146", 0.21411),
  'commute_car_average_petrol': (0.20683, "Business travel- land: Average car, petrol CO2 0.16084 + WTT- cars average petrol 0.04599", 0.20751),
  'commute_car_large_diesel': (0.25807, "Business travel- land: Large car, diesel CO2 0.20737 + WTT- cars large diesel 0.0507", 0.25975),
  'commute_car_large_petrol': (0.34066, "Business travel- land: Large car, petrol CO2 0.26538 + WTT- cars large petrol 0.07528", 0.34134),
  'commute_bus': (0.15636, "Business travel- land: Local bus (not London) CO2 0.12462 + WTT- bus 0.03174", 0.15726),
  'commute_motorbike_average': (0.14094, "Business travel- land: Motorbike average CO2 0.11138 + WTT- motorbike average 0.02956", 0.14323),
  'commute_train': (0.02842, "Business travel- land: Light rail and tram CO2 0.02093 + WTT- rail light rail and tram 0.00749", 0.0287),
  'commute_mrt': (0.02842, "Business travel- land: Light rail and tram CO2 0.02093 + WTT- rail light rail and tram 0.00749 (UK light rail used for Malaysian MRT)", 0.0287),
  'commute_lrt': (0.02842, "Business travel- land: Light rail and tram CO2 0.02093 + WTT- rail light rail and tram 0.00749 (UK light rail used for Malaysian LRT)", 0.0287),
}
wb = openpyxl.load_workbook(src, data_only=True)

# Workbook activity -> (CarbonHub scope, category, activity_type code, unit). Names compared case-insensitively.
ACT = {
  'grid electricity': (2, 'electricity', 'electricity', 'kWh'),
  'water consumption': (3, 'cat1', 'water_supply_air_selangor', 'm3'),
  'domestic waste (landfill)': (3, 'cat5', 'waste_domestic_landfill', 'kg'),
  'metal: mixed cans': (3, 'cat5', 'waste_metal_mixed_cans', 'kg'),
  'paper and board: board': (3, 'cat5', 'waste_paper_board', 'kg'),
  'paper and board: mixed': (3, 'cat5', 'waste_paper_mixed', 'kg'),
  'plastics': (3, 'cat5', 'waste_plastics', 'kg'),
  'national rail': (3, 'cat6', 'travel_national_rail', 'km'),
  'business car': (3, 'cat6', 'travel_business_car', 'km'),
  'international flight': (3, 'cat6', 'travel_international_flight', 'km'),
  'car (average) - diesel': (3, 'cat7', 'commute_car_average_diesel', 'km'),
  'car (average) - petrol': (3, 'cat7', 'commute_car_average_petrol', 'km'),
  'car (large) - diesel': (3, 'cat7', 'commute_car_large_diesel', 'km'),
  'car (large) - petrol': (3, 'cat7', 'commute_car_large_petrol', 'km'),
  'bus': (3, 'cat7', 'commute_bus', 'km'),
  'motorbike (average)': (3, 'cat7', 'commute_motorbike_average', 'km'),
  'train': (3, 'cat7', 'commute_train', 'km'),
  'mrt': (3, 'cat7', 'commute_mrt', 'km'),
  'lrt': (3, 'cat7', 'commute_lrt', 'km'),
  'walk': (3, 'cat7', 'commute_walk', 'km'),
}
UNIT = {'kWh': 'kWh', 'm³': 'm3', 'kg': 'kg', 'km': 'km', 'Litres': 'L'}
FACILITY = {'Kuala Lumpur': 'Kuala Lumpur office'}
report = {'factors_imported': [], 'factors_skipped': [], 'factor_notes': [], 'rows_skipped': [], 'rows_by_year': {}, 'tracker_totals_kg': {}, 'activity_notes': []}

# ---- factors
FH = ['code', 'category', 'activity_type', 'geography', 'unit', 'value', 'effective_year', 'publication_year', 'source_org', 'source_publication', 'methodology', 'is_illustrative', 'source_url']
frows, ef_by_act = [], {}
ws = wb['Emission_Factors']; head = [c.value for c in ws[1]]; years = [(i, int(str(h)[3:])) for i, h in enumerate(head) if str(h or '').startswith('EF_20')]
for r in ws.iter_rows(min_row=2, values_only=True):
    if not any(v is not None for v in r): continue
    efid, scope, cat, act, unit, efunit, source = r[0], r[1], r[2], r[3], r[4], r[head.index('EF_Unit')], r[head.index('Source')]
    key = str(act or '').strip().lower(); m = ACT.get(key)
    if not efid or not m:
        report['factors_skipped'].append({'ef_id': efid, 'activity': act, 'reason': 'No EF_ID or no activity rows use it' if m is None and key not in ACT else 'No EF_ID', 'source': source,
                                          'values': {y: r[i] for i, y in years}}); continue
    sc, c3, code_type, u = m; category = 'scope2_electricity' if sc == 2 else f'scope3_{c3}'
    if UNIT.get(unit) != u: raise SystemExit(f'Unit mismatch for {act}: {unit}')
    verified = bool(source and str(source).strip())
    for i, y in years:
        v = r[i]
        if v is None: report['factor_notes'].append(f'{efid} {act}: no {y} value'); continue
        frows.append({'code': f'ETT-{efid}', 'category': category, 'activity_type': code_type, 'geography': 'MY' if sc == 2 else '', 'unit': u, 'value': repr(float(v)) if not isinstance(v, int) else str(v),
                      'effective_year': y, 'publication_year': '', 'source_org': (source or '').strip(),
                      'source_publication': (GRID_PUB if str(source).strip() == 'MYenergystat' and float(v) == 0.74 else f'Value as recorded in the client Carbon Emission Tracker ({efid}, EF_{y}); confirm against the published source table') if verified else '',
                      'source_url': SOURCE_URL.get(str(source or '').strip(), ''),
                      'methodology': f'Client tracker factor; unit recorded as "{efunit}", applied as kgCO2e per {u} (tracker formula: Emissions kgCO2e = quantity x factor)' + ('; includes well-to-tank per tracker notes' if c3 in ('cat6', 'cat7') else ''),
                      'is_illustrative': 'no' if verified else 'yes'})
        if str(source or '').strip() == 'DEFRA':
            d = DESNZ26.get(code_type); row = frows[-1]; row['source_url'] = DESNZ26_URL
            row['source_publication'] = 'UK Government GHG Conversion Factors for Company Reporting (DESNZ/DEFRA). 2026 values checked against the 2026 full set (version 1); 2025 values as recorded in the tracker (2025 edition, not re-checked)'
            if y == 2026:
                if not d or abs(float(v) - d[0]) > 1e-9: raise SystemExit(f'{efid} {act} 2026 value {v} does not match the DESNZ 2026 check table: review before importing')
                row['publication_year'] = '2026'
                row['methodology'] = f'Checked 2026-12-18 against DESNZ 2026 full set v1: {d[1]} = {d[0]}' + (f'. Covers CO2 only plus well-to-tank; the published full CO2e (CO2+CH4+N2O) plus well-to-tank would be {d[2]}' if d[2] else '')
                report['factor_notes'].append(f'{efid} {act}: 2026 value matches DESNZ 2026 ({d[1]})' + (f'; full CO2e + WTT would be {d[2]}' if d[2] else ''))
        if code_type == 'commute_walk':
            # Walking is truly zero, not a placeholder: no fuel or electricity is used. The tracker gives no source, so the GHG Protocol guidance is cited.
            if float(v) != 0: raise SystemExit(f'{efid} {act} {y} value {v} is not zero: review before importing')
            frows[-1].update({'source_org': 'GHG Protocol', 'publication_year': '2013', 'is_illustrative': 'no', 'source_url': 'https://ghgprotocol.org/sites/default/files/2022-12/Chapter7.pdf',
                              'source_publication': 'Technical Guidance for Calculating Scope 3 Emissions, Category 7: Employee Commuting, pages 92 to 93 (foot commuters counted at 0 kg CO2e per km)',
                              'methodology': 'Walking burns no fuel and uses no electricity, so its commuting emissions are zero. The same zero value is in the client tracker.'})
        if code_type == 'water_supply_air_selangor':
            # Confirmed by the client 2026-12-18: supplier-specific intensity, not a national water factor. Value unchanged (0.5183).
            row = frows[-1]
            if abs(float(v) - 0.5183) > 1e-12: raise SystemExit(f'{efid} {act} {y} value {v} differs from the confirmed Air Selangor intensity 0.5183: review before importing')
            row.update({'source_org': 'Pengurusan Air Selangor Sdn Bhd', 'publication_year': '2025',
                        'source_publication': 'Air Selangor Sustainability Report 2025, page 140, Performance Data: carbon emissions intensity per m3 of billed treated water (supplier-specific water supply emissions intensity; coverage Selangor, Kuala Lumpur and Putrajaya; reference year 2025)',
                        'methodology': ('Supplier-specific water supply emissions intensity calculated by Air Selangor from its 2025 Scope 1 and Scope 2 emissions per m3 of billed treated water. Not a national (Malaysia) water emission factor and not published by the Energy Commission. Coverage: Selangor, Kuala Lumpur and Putrajaya. Reference year 2025'
                                        + ('.' if y == 2025 else '; latest available value, applied to 2026 until Air Selangor publishes a 2026 figure.'))})
            report['factor_notes'].append(f'{efid} {act} {y}: Air Selangor supplier-specific intensity 0.5183 kgCO2e/m3 (SR2025 p.140), confirmed by client')
    ef_by_act[key] = efid; report['factors_imported'].append({'ef_id': efid, 'code': f'ETT-{efid}', 'activity': act, 'verified': verified, 'source': source})
# (SOURCE_URL and GRID_PUB are defined at the top of the file.)
# Scope 1 factors are imported only if activity rows use them (none do in this workbook) - listed for information.
with open(f'{out}/factors.csv', 'w', newline='') as fh: w = csv.DictWriter(fh, FH); w.writeheader(); w.writerows(frows)
# Client decision 2026-12-18: use the full published CO2e (CO2 + CH4 + N2O) plus well-to-tank for 2026 travel and commuting.
# Loaded as NEW factor versions on top of the tracker values (the tracker values stay in the factor history).
co2e_rows = []
for fr in frows:
    d = DESNZ26.get(fr['activity_type'])
    if fr['source_org'] == 'DEFRA' and fr['effective_year'] == 2026 and d and d[2]:
        co2e_rows.append({**fr, 'value': repr(d[2]), 'publication_year': '2026', 'methodology': f'DESNZ 2026 full set v1, {d[1].split(" CO2 ")[0]}: full CO2e (CO2 + CH4 + N2O) plus well-to-tank = {d[2]} kgCO2e per {fr["unit"]}. Replaces the tracker value {d[0]} (CO2 only plus well-to-tank), client decision 2026-12-18'})
with open(f'{out}/factors_desnz2026_co2e.csv', 'w', newline='') as fh: w = csv.DictWriter(fh, FH); w.writeheader(); w.writerows(co2e_rows)
FULL26 = {r['activity_type']: (DESNZ26[r['activity_type']][0], DESNZ26[r['activity_type']][2]) for r in co2e_rows}
report['expected_totals_kg'] = {}

# ---- activity data
AH = ['reporting_month', 'facility', 'department', 'scope', 'category', 'fuel_type', 'quantity', 'unit', 'asset_ref', 'description', 'remarks', 'distance_km', 'calc_method', 'grid_region', 'renewable_qty', 'instrument_type', 'instrument_ref', 'supplier_factor', 'supplier_unit', 'supplier_source', 'assumptions']
by_year = collections.defaultdict(list)
ws = wb['Activity_Data']; head = [c.value for c in ws[1]]; ix = {h: i for i, h in enumerate(head)}
for r in ws.iter_rows(min_row=2, values_only=True):
    if not any(v not in (None, '', ' ', '  ') for v in r): continue
    rid, date, act, q, unit = r[ix['Record_ID']], r[ix['Reporting_Date']], r[ix['Activity']], r[ix['Quantity']], r[ix['Unit']]
    key = str(act or '').strip().lower(); m = ACT.get(key)
    if not isinstance(date, datetime.datetime) or not m: report['rows_skipped'].append({'record_id': rid, 'activity': act, 'reason': 'Not a valid activity row (placeholder or empty)'}); continue
    if not isinstance(q, (int, float)) or q <= 0: report['rows_skipped'].append({'record_id': rid, 'date': date.date().isoformat(), 'activity': act, 'quantity': q, 'reason': 'Quantity is empty or zero; CarbonHub needs a quantity greater than zero'}); continue
    sc, c3, code_type, u = m; y = date.year
    if UNIT.get(unit) != u: raise SystemExit(f'Unit mismatch row {rid}: {unit}')
    kg = r[ix['Emission_kgCO2e']]; report['tracker_totals_kg'].setdefault(str(y), collections.Counter())[c3] += float(kg or 0)
    report['expected_totals_kg'].setdefault(str(y), collections.Counter())[c3] += float(kg or 0) + (float(q) * (FULL26[code_type][1] - FULL26[code_type][0]) if y == 2026 and code_type in FULL26 else 0)
    one_way, days = r[ix['One-Way Distance']], r[ix['Working Days']]
    row = {k: '' for k in AH}
    row.update({'reporting_month': date.strftime('%Y-%m'), 'facility': FACILITY.get(r[ix['Location']], r[ix['Location']]), 'scope': sc, 'category': c3, 'fuel_type': code_type if sc != 2 else '',
                'quantity': repr(float(q)) if not isinstance(q, int) else str(q), 'unit': u, 'asset_ref': rid, 'description': str(r[ix['Description']] or '').strip(),
                'remarks': f'Imported from Carbon Emission Tracker {rid}; tracker factor {r[ix["EF_ID"]]} = {r[ix["Emission_Factor"]]}; tracker result {kg} kgCO2e',
                'calc_method': 'activity' if sc == 3 else ''})
    if c3 == 'cat7': row['assumptions'] = f'Total distance = one-way distance x 2 x working days ({one_way} km x 2 x {days} days), per the tracker method.'
    by_year[y].append(row)
for y, rows in by_year.items():
    with open(f'{out}/activity_FY{y}.csv', 'w', newline='') as fh: w = csv.DictWriter(fh, AH); w.writeheader(); w.writerows(rows)
    report['rows_by_year'][str(y)] = len(rows)
report['tracker_totals_kg'] = {y: {k: round(v, 6) for k, v in c.items()} for y, c in report['tracker_totals_kg'].items()}
report['expected_totals_kg'] = {y: {k: round(v, 6) for k, v in c.items()} for y, c in report['expected_totals_kg'].items()}
json.dump(report, open(f'{out}/conversion_report.json', 'w'), indent=1, default=str)
print(json.dumps({k: report[k] for k in ('rows_by_year', 'tracker_totals_kg', 'expected_totals_kg')}, indent=1)); print('skipped rows', len(report['rows_skipped']), 'factors', len(frows), 'skipped factors', [f['ef_id'] or f['activity'] for f in report['factors_skipped']])
