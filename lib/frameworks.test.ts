import { test } from 'node:test'; import assert from 'node:assert/strict'; import { evaluate, frameworkReport, type Ctx } from './frameworks.ts';
const base = (o: Partial<Ctx> = {}): Ctx => ({ carbon: { approved: {}, approvedRecords: {}, provisionalRecords: {}, byCat: {}, catRecords: {}, scope2Market: 0 }, esg: { metrics: [], derived: {}, gridElectricity_kWh: null }, period: null, currency: 'MYR', ...o });
const carbon = (x: any) => ({ ...base().carbon, ...x });
test('frameworks: carbon disclosure uses approved data and flags pending records', () => {
  assert.equal(evaluate({ source: 'carbon:scope1' }, base()).status, 'missing');
  const c = base({ carbon: carbon({ approved: { scope1: 12.3456789 }, approvedRecords: { 1: 3 } }) }); const e = evaluate({ source: 'carbon:scope1' }, c);
  assert.equal(e.status, 'complete'); assert.deepEqual(e.values[0], { label: 'Scope 1', value: 12.345679, unit: 'tCO2e' });
  assert.equal(evaluate({ source: 'carbon:scope1' }, base({ carbon: carbon({ approved: { scope1: 1 }, approvedRecords: { 1: 1 }, provisionalRecords: { 1: 2 } }) })).status, 'partial');
  const only = evaluate({ source: 'carbon:scope1' }, base({ carbon: carbon({ provisionalRecords: { 1: 4 } }) })); assert.equal(only.status, 'missing'); assert.match(only.gaps[0], /4 Scope 1 record\(s\) are waiting/);
});
test('frameworks: Bursa Scope 3 needs business travel and commuting', () => {
  const c = base({ carbon: carbon({ approved: { scope3: 5 }, approvedRecords: { 3: 2 }, byCat: { cat6: 5 }, catRecords: { cat6: 2 } }) });
  const e = evaluate({ source: 'carbon:scope3:cat6,cat7' }, c); assert.equal(e.status, 'partial'); assert.match(e.gaps.join(' '), /category 7/);
});
test('frameworks: ESG and derived disclosures', () => {
  const metrics = [{ code: 'PE-HEADCOUNT', name: 'Employees', unit: 'people', approved: 100, provisional: null, entries: 1 }, { code: 'PE-FEMALE', name: 'Female', unit: 'people', approved: null, provisional: 40, entries: 1 }];
  const c = base({ esg: { metrics, derived: { water_withdrawn_m3: 2500, waste_generated_t: null }, gridElectricity_kWh: null } });
  const e = evaluate({ source: 'esg:PE-HEADCOUNT,PE-FEMALE' }, c); assert.equal(e.status, 'partial'); assert.match(e.gaps[0], /not yet approved/);
  assert.equal(evaluate({ source: 'esg:GV-CORRUPTION' }, c).gaps[0], 'Switch on the indicator GV-CORRUPTION on the ESG data page.');
  const w = evaluate({ source: 'derived:water_withdrawn_m3' }, c); assert.equal(w.status, 'complete'); assert.deepEqual(w.values[1], { label: 'Water withdrawn', value: 2.5, unit: 'megalitres' });
  assert.equal(evaluate({ source: 'derived:waste_generated_t' }, c).status, 'missing');
});
test('frameworks: energy total never converts litres; data gaps need a written answer', () => {
  const metrics = [{ code: 'EN-FUEL-GJ', name: 'Fuel', unit: 'GJ', approved: 36, provisional: null, entries: 1 }];
  const e = evaluate({ source: 'energy:total' }, base({ esg: { metrics, derived: {}, gridElectricity_kWh: 50000 } })); assert.equal(e.status, 'complete'); assert.equal(e.values[0].value, 60);
  const f = evaluate({ source: 'energy:total' }, base({ carbon: carbon({ approvedRecords: { 1: 2 } }), esg: { metrics: [], derived: {}, gridElectricity_kWh: 1000 } })); assert.equal(f.status, 'partial'); assert.match(f.gaps[0], /does not convert litres/);
  const c = base({ esg: { metrics: [{ code: 'DV-WOMEN-BOARD', name: 'Women on the board', unit: '%', approved: 30, provisional: null, entries: 1 }], derived: {}, gridElectricity_kWh: null } });
  assert.equal(evaluate({ source: 'esg:DV-WOMEN-BOARD', data_gap: true }, c).status, 'partial');
  assert.equal(evaluate({ source: 'esg:DV-WOMEN-BOARD', data_gap: true }, c, { response: 'Age groups: ...', status: 'ready' }).status, 'complete');
});
test('frameworks: narrative status and draft report never claims compliance', () => {
  assert.equal(evaluate({ source: 'narrative' }, base()).status, 'missing'); assert.equal(evaluate({ source: 'narrative' }, base(), { response: 'x', status: 'draft' }).status, 'partial'); assert.equal(evaluate({ source: 'narrative' }, base(), { response: 'x', status: 'ready' }).status, 'complete');
  const data = { period: { label: 'FY2025', start_date: '2025-01-01', end_date: '2025-12-31' }, frameworks: [{ name: 'GRI Standards', edition: 'x', total: 2, counts: { complete: 1, partial: 0, missing: 1 }, disclosures: [
    { code: '305-1', title: 'Scope 1', status: 'complete', source: 'carbon:scope1', values: [{ label: 'Scope 1', value: 1.5, unit: 'tCO2e' }], gaps: [], response: null }, { code: '2-9', title: 'Gov', status: 'missing', source: 'narrative', values: [], gaps: ['Needs a written answer.'], response: null }] }] };
  const r = frameworkReport({ name: 'Org' }, data, 'Tester'); assert.match(r.draftBanner!, /does not state compliance/); assert.equal(r.sections[1].table!.rows[0][3], 'Scope 1: 1.5 tCO2e'); assert.equal(r.sections[3].table!.rows.length, 1);
});
