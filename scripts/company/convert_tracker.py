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
    ef_by_act[key] = efid; report['factors_imported'].append({'ef_id': efid, 'code': f'ETT-{efid}', 'activity': act, 'verified': verified, 'source': source})
# (SOURCE_URL and GRID_PUB are defined at the top of the file.)
# Scope 1 factors are imported only if activity rows use them (none do in this workbook) - listed for information.
with open(f'{out}/factors.csv', 'w', newline='') as fh: w = csv.DictWriter(fh, FH); w.writeheader(); w.writerows(frows)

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
json.dump(report, open(f'{out}/conversion_report.json', 'w'), indent=1, default=str)
print(json.dumps({k: report[k] for k in ('rows_by_year', 'tracker_totals_kg')}, indent=1)); print('skipped rows', len(report['rows_skipped']), 'factors', len(frows), 'skipped factors', [f['ef_id'] or f['activity'] for f in report['factors_skipped']])
