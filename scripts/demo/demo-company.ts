// Loads a SAMPLE company for demonstrations: "Demo Company Sdn. Bhd. (SAMPLE DATA)". Everything goes through the real API, so every
// validation, RLS, segregation-of-duties and workflow rule applies exactly as in real use. The activity figures are made up (clearly
// labelled SAMPLE in every record); the emission factors are NOT made up: they come from published sources (data/demo/factors.csv,
// DESNZ 2026, plus the Energy Commission grid factor and IPCC AR6 refrigerant values already in the preview seed).
// Statuses are set up to show the whole workflow: FY2025 and Jan-Sep 2026 approved, Oct 2026 waiting for review (one sent back for
// clarification, one rejected), Nov 2026 still drafts, Dec 2026 not entered yet.
import fs from 'node:fs'; import path from 'node:path'; import { SignJWT } from 'jose';
for (const k of ['SUPABASE_JWT_SECRET', 'SUPABASE_URL']) if (!process.env[k]) throw new Error(`${k} must be set (see scripts/demo.sh)`);
process.env.STORAGE_DRIVER ??= 'fs';
const DIR = path.resolve(import.meta.dirname, '../../data/demo'); if (!fs.existsSync(path.join(DIR, 'factors.csv'))) { console.log('No data/demo folder: sample company not loaded.'); process.exit(0); }
const { createServer, closePool } = await import('../../server.ts'); const srv = createServer({ authAdmin: { invite: async () => { throw new Error('no invitations in sample data loading'); } } }); await new Promise<void>((r) => srv.listen(0, r)); const base = `http://127.0.0.1:${(srv.address() as any).port}`;
const U = { SUPER: '00000000-0000-0000-0000-000000000001', CONS: '00000000-0000-0000-0000-000000000002', OWNER: '00000000-0000-0000-0000-000000000007' }; // the sample company has its OWN client sign-ins (demo6/7/8); demo3/4/5 belong to the real company only
const key = new TextEncoder().encode(process.env.SUPABASE_JWT_SECRET!); const tok: Record<string, string> = {};
const go = async (u: string, m: string, p: string, body?: any, raw?: Buffer) => { tok[u] ??= await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(u).setAudience('authenticated').setIssuer(`${process.env.SUPABASE_URL}/auth/v1`).setIssuedAt().setExpirationTime('30m').sign(key);
  const r = await fetch(base + p, { method: m, headers: { authorization: 'Bearer ' + tok[u], ...(body ? { 'content-type': 'application/json' } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) }); const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${m} ${p}: ${d?.error ?? r.status}`); if (d && d.failed > 0) throw new Error(`${m} ${p}: ${JSON.stringify(d.results.filter((x: any) => !x.ok).slice(0, 3))}`); if (d && d.committed === false) throw new Error(`${m} ${p}: ${JSON.stringify(d.errors?.slice(0, 5))}`); return d; };
const NAME = 'Demo Company Sdn. Bhd. (SAMPLE DATA)';
const { id: ORG } = await go(U.SUPER, 'POST', '/api/orgs', { name: NAME, country: 'MY', reporting_currency: 'MYR', reporting_year: 2026, base_year: 2025, industry: 'Manufacturing (sample)', boundary_approach: 'operational_control', operational_boundary: 'Head office in Kuala Lumpur and factory in Shah Alam (sample company for demonstrations)', business_activities: 'SAMPLE DATA for demonstrations: not a real company', employee_count: 85 });
await go(U.SUPER, 'POST', '/api/members', { org_id: ORG, email: 'demo2@example.invalid', role: 'consultant' });
for (const [n, role] of [[6, 'client_admin'], [7, 'client_data_owner'], [8, 'client_management']] as const) await go(U.SUPER, 'POST', '/api/members', { org_id: ORG, email: `demo${n}@example.invalid`, role });
const HQ = 'Head office, Kuala Lumpur', FAC = 'Factory, Shah Alam';
for (const name of [HQ, FAC]) await go(U.CONS, 'POST', `/api/orgs/${ORG}/facilities`, { name, country: 'MY', grid_region: 'MY-PEN' });
for (const name of ['Administration', 'Production', 'Logistics', 'Human resources']) await go(U.CONS, 'POST', `/api/orgs/${ORG}/departments`, { name });
const periods: Record<string, string> = {};
for (const y of ['2025', '2026']) periods[y] = (await go(U.CONS, 'POST', `/api/orgs/${ORG}/periods`, { label: `FY${y}`, start_date: `${y}-01-01`, end_date: `${y}-12-31` })).id;
await go(U.CONS, 'PUT', `/api/orgs/${ORG}/periods/${periods['2025']}`, { employees: 85, revenue: 18500000, floor_area_m2: 6200, production_output: 1450, production_unit: 'tonnes' });
await go(U.CONS, 'PUT', `/api/orgs/${ORG}/periods/${periods['2026']}`, { employees: 88, revenue: 19800000, floor_area_m2: 6200, production_output: 1520, production_unit: 'tonnes' });
for (const c of ['cat5', 'cat6', 'cat7']) await go(U.CONS, 'PUT', `/api/orgs/${ORG}/scope3/${c}`, { status: 'active' });
const fr = await go(U.SUPER, 'POST', `/api/factors/import?name=factors.csv&org=${ORG}`, undefined, fs.readFileSync(path.join(DIR, 'factors.csv')));
console.log(`Sample company factors: ${fr.results.length} published factor versions saved for ${NAME} only.`);

// Made-up but realistic monthly activity, the same every time (seeded), with 2026 a little lower than 2025 to show progress.
let seed = 20251; const rnd = (lo: number, hi: number, dp = 0) => { seed = (seed * 16807) % 2147483647; return +(lo + ((seed - 1) / 2147483646) * (hi - lo)).toFixed(dp); };
const H = ['reporting_month', 'facility', 'department', 'scope', 'category', 'fuel_type', 'quantity', 'unit', 'asset_ref', 'description', 'remarks', 'distance_km', 'calc_method', 'assumptions'];
const esc = (v: any) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
const rowsFor = (y: number, mo: number) => { const m = `${y}-${String(mo).padStart(2, '0')}`, k = y === 2026 ? 0.93 : 1, out: any[] = [];
  const r = (facility: string, department: string, scope: number, category: string, fuel: string, q: number, unit: string, ref: string, desc: string, extra: any = {}) => out.push({ reporting_month: m, facility, department, scope, category, fuel_type: fuel, quantity: q, unit, asset_ref: `${ref}-${m}`, description: `SAMPLE: ${desc}`, remarks: 'Sample data for demonstrations', calc_method: scope === 3 ? 'activity' : '', ...extra });
  r(HQ, 'Administration', 2, 'electricity', '', Math.round(rnd(8800, 10600) * k), 'kWh', 'TNB-HQ', 'Head office electricity bill');
  r(FAC, 'Production', 2, 'electricity', '', Math.round(rnd(38000, 47000) * k), 'kWh', 'TNB-FAC', 'Factory electricity bill');
  r(FAC, 'Production', 1, 'stationary', 'natural_gas', Math.round(rnd(1700, 2300) * k), 'm3', 'GAS-BOILER', 'Boiler natural gas (Gas Malaysia bill)');
  r(FAC, 'Production', 1, 'stationary', 'lpg', Math.round(rnd(280, 380) * k), 'kg', 'LPG-FORKLIFT', 'LPG for forklifts');
  if (mo % 3 === 0) r(FAC, 'Production', 1, 'stationary', 'diesel', rnd(150, 300), 'L', 'GEN-1', 'Standby generator diesel (quarterly top-up)');
  r(FAC, 'Logistics', 1, 'mobile', 'diesel', Math.round(rnd(900, 1250) * k), 'L', 'LORRY-FLEET', 'Delivery lorries diesel (fuel cards)');
  r(HQ, 'Administration', 1, 'mobile', 'petrol', Math.round(rnd(240, 360) * k), 'L', 'CAR-POOL', 'Company cars petrol (fuel cards)');
  if ((y === 2025 && (mo === 3 || mo === 9)) || (y === 2026 && mo === 4)) r(FAC, 'Production', 1, 'fugitive', 'R-410A', rnd(1.5, 3, 1), 'kg', 'AC-FAC', 'Air-conditioner refrigerant top-up (service report)');
  const commute = 'Staff commuting survey: one-way distance x 2 x working days, scaled to all staff';
  r(HQ, 'Human resources', 3, 'cat7', 'commute_car_average_petrol', Math.round(rnd(16000, 19500) * k), 'km', 'COMMUTE-CAR', 'Staff commuting by car', { assumptions: commute });
  r(HQ, 'Human resources', 3, 'cat7', 'commute_motorbike_average', Math.round(rnd(5200, 6800)), 'km', 'COMMUTE-MOTO', 'Staff commuting by motorbike', { assumptions: commute });
  r(HQ, 'Human resources', 3, 'cat7', 'commute_bus', Math.round(rnd(2000, 3000)), 'km', 'COMMUTE-BUS', 'Staff commuting by bus', { assumptions: commute });
  r(HQ, 'Human resources', 3, 'cat7', 'commute_mrt', Math.round(rnd(3500, 4800) / k), 'km', 'COMMUTE-MRT', 'Staff commuting by MRT', { assumptions: commute });
  if ([2, 5, 9, 11].includes(mo)) r(HQ, 'Administration', 3, 'cat6', 'travel_international_flight', Math.round(rnd(6000, 12500)), 'km', 'FLIGHTS', 'Overseas trips (travel agent report)');
  r(HQ, 'Administration', 3, 'cat6', 'travel_business_car', Math.round(rnd(1400, 2500)), 'km', 'MILEAGE', 'Mileage claims');
  if (mo % 2 === 0) r(HQ, 'Administration', 3, 'cat6', 'travel_national_rail', Math.round(rnd(300, 900)), 'km', 'RAIL', 'ETS train trips');
  r(FAC, 'Production', 3, 'cat5', 'waste_domestic_landfill', Math.round(rnd(1800, 2600) * k), 'kg', 'WASTE-LF', 'General waste to landfill (waste contractor weighbridge slip)');
  r(FAC, 'Production', 3, 'cat5', 'waste_paper_board', Math.round(rnd(380, 620) / k), 'kg', 'WASTE-PAPER', 'Cardboard recycling (recycler receipt)');
  r(FAC, 'Production', 3, 'cat5', 'waste_plastics', Math.round(rnd(180, 340) / k), 'kg', 'WASTE-PLASTIC', 'Plastic recycling (recycler receipt)');
  return out; };
// One small sample evidence file per month (the same file is linked to that month's records, as a real "evidence pack" would be).
const pdf = (t: string) => Buffer.from(`%PDF-1.4\n% SAMPLE evidence pack: ${t}. Sample data for demonstrations, not a real document.\n%%EOF\n`);
let counts = { approved: 0, pending: 0, clarification: 0, rejected: 0, draft: 0 };
for (const y of [2025, 2026]) {
  const months = Array.from({ length: y === 2026 ? 11 : 12 }, (_, i) => i + 1); const all = months.flatMap((mo) => rowsFor(y, mo));
  const csv = [H.join(','), ...all.map((r) => H.map((h) => esc(r[h])).join(','))].join('\n');
  await go(U.OWNER, 'POST', `/api/import?org=${ORG}&period=${periods[String(y)]}&name=sample_FY${y}.csv`, undefined, Buffer.from(csv));
  const recs: any[] = await go(U.CONS, 'GET', `/api/records?org=${ORG}&period=${periods[String(y)]}`);
  for (const r of recs) if (!r.emissions) throw new Error(`Sample record ${r.asset_ref} has no calculation`);
  for (const mo of months) { const m = `${y}-${String(mo).padStart(2, '0')}`; const ids = recs.filter((r) => String(r.reporting_month).slice(0, 7) === m).map((r) => r.id); if (!ids.length) continue;
    if (y === 2026 && mo === 11) { counts.draft += ids.length; continue; } // still being entered
    const doc = await go(U.OWNER, 'POST', `/api/records/${ids[0]}/evidence?name=sample-evidence-${m}.pdf`, undefined, pdf(m));
    if (ids.length > 1) await go(U.OWNER, 'POST', '/api/records/bulk/evidence', { ids: ids.slice(1), document_id: doc.id });
    await go(U.OWNER, 'POST', '/api/records/bulk/submit', { ids });
    if (y === 2026 && mo === 10) { // waiting for the consultant; one sent back with a question, one rejected
      const lorry = recs.find((r) => r.asset_ref === `LORRY-FLEET-${m}`).id, gas = recs.find((r) => r.asset_ref === `GAS-BOILER-${m}`).id;
      await go(U.CONS, 'POST', '/api/records/bulk/review', { ids: [lorry], action: 'clarify', note: 'SAMPLE: the fuel-card total looks higher than usual. Please confirm the litres and attach the fuel-card statement.' });
      await go(U.CONS, 'POST', '/api/records/bulk/review', { ids: [gas], action: 'reject', note: 'SAMPLE: the bill attached is for September, not October. Please attach the October bill and resubmit.' });
      counts.clarification++; counts.rejected++; counts.pending += ids.length - 2; continue; }
    await go(U.CONS, 'POST', '/api/records/bulk/review', { ids, action: 'approve' }); counts.approved += ids.length; }
  console.log(`Sample company FY${y}: ${recs.length} records.`);
}
// ESG data and reporting frameworks, so those two pages have something to show. Everything here is made up and labelled SAMPLE. It goes through the same
// evidence, submit and approval steps, and only for the months whose carbon records are approved (FY2025 and Jan-Sep 2026). Waste is added up from the
// sample's own Scope 3 waste records, so the two pages agree. A few items are left open on purpose, to show how gaps are listed.
const metrics: any[] = await go(U.CONS, 'GET', `/api/esg/metrics?org=${ORG}`); const byCode = Object.fromEntries(metrics.map((x) => [x.code, x])); let esgN = 0;
const MONTHLY = ['WA-WITHDRAW-THIRD', 'WA-DISCHARGE', 'WS-SCHEDULED', 'WS-GENERAL', 'WS-RECYCLED', 'WS-LANDFILL', 'SA-HOURS-WORKED', 'SA-LTI', 'SA-RECORDABLE', 'SA-FATALITIES'];
const YEARLY: Record<string, [number, number]> = { 'PE-HEADCOUNT': [85, 88], 'PE-FEMALE': [34, 37], 'PE-NEW-HIRES': [9, 11], 'PE-LEAVERS': [7, 8], 'TR-HOURS': [1190, 1408], 'DV-WOMEN-BOARD': [20, 40], 'DV-WOMEN-MGMT': [33, 36], 'GV-BOARD-INDEP': [40, 40], 'GV-ANTICORR-TRAINED': [82, 94], 'GV-CORRUPTION': [0, 0], 'CO-INVESTMENT': [18000, 25000] };
for (const code of [...MONTHLY, ...Object.keys(YEARLY)]) await go(U.CONS, 'PUT', `/api/esg/metrics?org=${ORG}`, { metric_id: byCode[code].id, active: true });
for (const [yi, y] of [2025, 2026].entries()) {
  const waste: any[] = (await go(U.CONS, 'GET', `/api/records?org=${ORG}&period=${periods[String(y)]}&scope=3&category=cat5`)); const ids: string[] = [];
  const add = async (code: string, month: string, quantity: number, what: string) => { const x = byCode[code]; ids.push((await go(U.OWNER, 'POST', '/api/records', { org_id: ORG, period_id: periods[String(y)], scope: 0, category: x.area, fuel_type: code, unit: x.unit, reporting_month: month, quantity, description: `SAMPLE: ${what}`, remarks: 'Sample data for demonstrations' })).id); };
  for (let mo = 1; mo <= (y === 2026 ? 9 : 12); mo++) { const m = `${y}-${String(mo).padStart(2, '0')}`; const t = (f: string) => waste.filter((w) => w.fuel_type === f && String(w.reporting_month).slice(0, 7) === m).reduce((a, w) => a + w.quantity, 0) / 1000;
    const recycled = +(t('waste_paper_board') + t('waste_plastics')).toFixed(3), landfill = +t('waste_domestic_landfill').toFixed(3), water = (y === 2026 ? 395 : 430) + ((mo * 37) % 60);
    await add('WA-WITHDRAW-THIRD', m, water, 'Water bills, office and factory'); await add('WA-DISCHARGE', m, Math.round(water * 0.8), 'Sewerage bill'); await add('WS-SCHEDULED', m, +(0.08 + ((mo * 7) % 5) / 100).toFixed(2), 'Scheduled waste consignment notes');
    await add('WS-GENERAL', m, +(recycled + landfill).toFixed(3), 'Total of landfill and recycling slips'); await add('WS-RECYCLED', m, recycled, 'Recycler receipts'); await add('WS-LANDFILL', m, landfill, 'Waste contractor weighbridge slips');
    await add('SA-HOURS-WORKED', m, (y === 2026 ? 88 : 85) * 168, 'Payroll hours'); await add('SA-LTI', m, y === 2025 && mo === 6 ? 1 : 0, 'Safety committee log'); await add('SA-RECORDABLE', m, (y === 2025 && (mo === 6 || mo === 10)) || (y === 2026 && mo === 3) ? 1 : 0, 'Safety committee log'); await add('SA-FATALITIES', m, 0, 'Safety committee log'); }
  for (const [code, v] of Object.entries(YEARLY)) await add(code, `${y}-01`, v[yi], 'Human resources and board records');
  const doc = await go(U.OWNER, 'POST', `/api/records/${ids[0]}/evidence?name=sample-esg-evidence-${y}.pdf`, undefined, pdf(`ESG ${y}`)); await go(U.OWNER, 'POST', '/api/records/bulk/evidence', { ids: ids.slice(1), document_id: doc.id });
  await go(U.OWNER, 'POST', '/api/records/bulk/submit', { ids }); await go(U.CONS, 'POST', '/api/records/bulk/review', { ids, action: 'approve' }); esgN += ids.length;
}
for (const framework of ['GRI', 'BURSA', 'IFRS', 'SEDG']) await go(U.CONS, 'PUT', `/api/frameworks?org=${ORG}`, { framework, active: true });
const ANSWERS: Record<string, [string, 'ready' | 'draft']> = {
  'BURSA C5(c)': ['64 employees attended health and safety training in the year, including forklift and chemical handling refreshers.', 'ready'],
  'BURSA C7(a)': ['About 72% of purchasing spend went to suppliers based in Malaysia.', 'ready'], 'BURSA C8(a)': ['No substantiated complaints about customer privacy or loss of customer data were received.', 'ready'],
  'IFRS S1 Governance': ['The board reviews sustainability matters twice a year. The general manager is responsible for day-to-day delivery and reports to the board.', 'ready'],
  'IFRS S1 Risk management': ['Sustainability risks are scored with the same likelihood and impact scale as other business risks and reviewed every quarter.', 'ready'],
  'IFRS S2 Governance': ['The board approves the climate target. The facilities manager reports progress on energy and emissions every quarter.', 'ready'],
  'IFRS S2 Risk management': ['Flooding at the factory and rising electricity tariffs are tracked in the company risk register.', 'ready'],
  'IFRS S2 Strategy': ['Draft: higher electricity cost is the main climate-related risk. Scenario analysis has not been done yet.', 'draft'],
  'SEDG S1.1': ['No incidents of child labour or forced labour were identified.', 'ready'], 'SEDG G1.1': ['The board has five directors.', 'ready'], 'SEDG G2.1': ['Policies in place: code of conduct, anti-corruption, whistleblowing, and health and safety.', 'ready'],
};
const disc = await go(U.CONS, 'GET', `/api/frameworks/disclosures?org=${ORG}&period=${periods['2026']}`); const left = new Set(Object.keys(ANSWERS));
for (const fw of disc.frameworks) for (const d of fw.disclosures) { const k = `${fw.framework} ${d.code}`; const a = ANSWERS[k]; if (!a) continue; left.delete(k); await go(U.CONS, 'PUT', `/api/frameworks/responses?org=${ORG}`, { period_id: periods['2026'], disclosure_id: d.id, response: `SAMPLE: ${a[0]}`, status: a[1] }); }
if (left.size) throw new Error(`Sample answers without a disclosure: ${[...left].join(', ')}`);
console.log(`Sample company ESG: ${esgN} approved entries, 4 frameworks, ${Object.keys(ANSWERS).length} written answers.`);
// A reduction target and two initiatives, so the Targets page has something to show.
const t = await go(U.CONS, 'POST', `/api/targets?org=${ORG}`, { name: 'Cut Scope 1 and 2 by 30% by 2030 (sample)', scopes: '1+2', base_period_id: periods['2025'], target_year: 2030, reduction_pct: 30, description: 'SAMPLE target for demonstrations.' });
await go(U.CONS, 'POST', `/api/initiatives?org=${ORG}`, { target_id: t.id, name: 'LED lighting retrofit, factory (sample)', category: 'energy_efficiency', scope: 2, owner: 'Facilities manager', status: 'in_progress', start_date: '2026-03-01', capex: 45000, annual_cost_saving: 18000, expected_reduction_t: 12 });
await go(U.CONS, 'POST', `/api/initiatives?org=${ORG}`, { target_id: t.id, name: 'Rooftop solar PV, factory (sample)', category: 'renewable_energy', scope: 2, owner: 'Plant manager', status: 'planned', capex: 380000, annual_cost_saving: 95000, expected_reduction_t: 85 });
console.log(`Sample company loaded: ${counts.approved} approved, ${counts.pending} waiting for review, ${counts.clarification} sent back for clarification, ${counts.rejected} rejected, ${counts.draft} drafts.`);
srv.close(); await closePool();
