// Step 1 (sharper carbon accounting): rounding, gas breakdown, factor input rules and the new data checks.
// TEST VALUES ONLY: arbitrary numbers to test arithmetic, not real emission factors.
import { test } from 'node:test'; import assert from 'node:assert/strict';
import { calculate, GWP, r6, type Factor } from './engine/calc.ts'; import { calcScope2 } from './engine/scopes.ts'; import { versionValues, yesNo, sourceUrl } from './factors.ts'; import { checkRecord, FLAG_INFO } from './quality.ts';
const F = (v: number, extra: Partial<Factor> = {}): Factor => ({ id: 'T', version: 1, unit: 'kWh', co2e: v, gasCoverage: 'CO2e', source: 'TEST', ...extra });
test('results carry no floating-point noise (rounded to 6 decimals)', () => {
  assert.equal(0.1 * 3, 0.30000000000000004); assert.equal(calculate({ activityValue: 3, activityUnit: 'kWh', factor: F(0.1), method: 'electricity' }).kgCO2e, 0.3);
  const r = calcScope2({ quantity: 0.3, unit: 'kWh', grid: F(1), renewable: { quantity: 0.1, instrumentType: 'REC', reference: 'R', emissionFactor: 0.2 } }); assert.equal(r.market.kgCO2e, 0.22); assert.equal(r6(1 / 3), 0.333333); });
test('gas breakdown is shown alongside the stored CO2e value, which stays authoritative', () => {
  const g = { CO2: 2, CH4: 0.001, N2O: 0.0001 }; const v = r6(2 + 0.001 * GWP.AR6.CH4 + 0.0001 * GWP.AR6.N2O);
  const r = calculate({ activityValue: 100, activityUnit: 'kWh', factor: F(v, { gases: g, gwp: 'AR6' }), method: 'electricity' });
  assert.equal(r.kgCO2e, r6(100 * v)); assert.equal(r.gwpVersion, 'AR6'); assert.deepEqual(r.gasBreakdownKgCO2e, { CO2: 200, CH4: r6(100 * 0.001 * 27.9), N2O: r6(100 * 0.0001 * 273) });
  assert.ok(Math.abs(Object.values(r.gasBreakdownKgCO2e!).reduce((a, b) => a + b, 0) - r.kgCO2e) < 1e-5);
  assert.equal(calculate({ activityValue: 1, activityUnit: 'kWh', factor: F(0.5), method: 'electricity' }).gasBreakdownKgCO2e, undefined); });
test('factor values: CO2e alone, or a gas split with a GWP set; both must agree', () => {
  assert.deepEqual(versionValues({ value: '0.5' }), { value: 0.5, co2: null, ch4: null, n2o: null, gwp_version: null });
  assert.equal(versionValues({ co2: 1, ch4: 1, n2o: 1, gwp_version: 'ar5' }).value, 1 + 28 + 265); assert.equal(versionValues({ co2: 1, ch4: 1, n2o: 1, gwp_version: 'AR6' }).value, 1 + 27.9 + 273);
  assert.throws(() => versionValues({ co2: 1 }), /GWP version/); assert.throws(() => versionValues({ value: 1, gwp_version: 'AR6' }), /only needed/); assert.throws(() => versionValues({}), /required/);
  assert.throws(() => versionValues({ value: 5, co2: 1, gwp_version: 'AR6' }), /does not match/); assert.equal(versionValues({ value: 1, co2: 1, gwp_version: 'AR6' }).value, 1);
  assert.throws(() => versionValues({ value: -1 }), /zero or more/); assert.throws(() => versionValues({ co2: 'abc', gwp_version: 'AR6' }), /zero or more/);
  assert.equal(yesNo('', true), true); assert.equal(yesNo('No', true), false); assert.throws(() => yesNo('maybe', true));
  assert.equal(sourceUrl(''), null); assert.equal(sourceUrl('https://x.org/a'), 'https://x.org/a'); assert.throws(() => sourceUrl('javascript:alert(1)'), /http/); });
const rec = { id: 'r', scope: 1, category: 'stationary', fuel_type: 'diesel', quantity: 100, description: 'd', department_id: 'x', status: 'draft' };
const doc = [{ sha256: 'a' }]; const codes = (x: { flags: { code: string }[] }) => x.flags.map((f) => f.code);
test('new checks: calculation error, older factor year, big change from last year', () => {
  assert.deepEqual(codes(checkRecord(rec, doc, 0, [])), []);
  const ce = checkRecord(rec, doc, 0, [], { calcError: 'No emission factor is available' }); assert.deepEqual(codes(ce), ['CALC_ERROR']); assert.equal(ce.flags[0].severity, 'error');
  assert.deepEqual(codes(checkRecord(rec, doc, 0, [], { factorYear: 2023, recordYear: 2025 })), ['FACTOR_YEAR_FALLBACK']); assert.deepEqual(codes(checkRecord(rec, doc, 0, [], { factorYear: 2025, recordYear: 2025 })), []);
  const up = checkRecord(rec, doc, 0, [], { yoy: { previous: 100, current: 160, unit: 'L' } }); assert.deepEqual(codes(up), ['YOY_CHANGE']); assert.match(up.flags[0].message, /\+60%/);
  assert.deepEqual(codes(checkRecord(rec, doc, 0, [], { yoy: { previous: 100, current: 150, unit: 'L' } })), []); assert.deepEqual(codes(checkRecord(rec, doc, 0, [], { yoy: { previous: 100, current: 40, unit: 'L' } })), ['YOY_CHANGE']);
  for (const c of ['CALC_ERROR', 'FACTOR_YEAR_FALLBACK', 'YOY_CHANGE']) assert.ok(FLAG_INFO[c]?.explanation && FLAG_INFO[c].action); });
