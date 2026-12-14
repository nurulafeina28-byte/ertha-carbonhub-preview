import { test } from 'node:test'; import assert from 'node:assert/strict';
import { calculate, convert, scope2, type Factor } from './calc.ts';
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
// TEST VALUES ONLY: arbitrary numbers to test arithmetic, not real emission factors.
const f: Factor = { id: 'T1', version: 1, unit: 'L', co2e: 2, source: 'TEST', isIllustrative: true };
test('kgCO2e and tCO2e', () => { const r = calculate({ activityValue: 1000, activityUnit: 'L', factor: f, method: 'fuel' }); near(r.kgCO2e, 2000); near(r.tCO2e, 2); });
test('unit conversion kL->L', () => { near(convert(1, 'kL', 'L'), 1000); near(calculate({ activityValue: 1, activityUnit: 'kL', factor: f, method: 'fuel' }).kgCO2e, 2000); });
test('incompatible units rejected', () => assert.throws(() => calculate({ activityValue: 1, activityUnit: 'kWh', factor: f, method: 'fuel' }), /Incompatible/));
test('gas-specific uses GWP version', () => {
  const g: Factor = { id: 'T2', version: 1, unit: 'L', source: 'TEST', gases: { CO2: 1, CH4: 0.1, N2O: 0.01 } };
  near(calculate({ activityValue: 1, activityUnit: 'L', factor: g, gwp: 'AR5', method: 'fuel' }).kgCO2e, 1 + 2.8 + 2.65);
  near(calculate({ activityValue: 1, activityUnit: 'L', factor: g, gwp: 'AR6', method: 'fuel' }).kgCO2e, 1 + 2.79 + 2.73);
  assert.throws(() => calculate({ activityValue: 1, activityUnit: 'L', factor: g, method: 'fuel' }), /GWP/);
});
test('refrigerant via GWP', () => { const r: Factor = { id: 'T3', version: 1, unit: 'kg', gwpOverride: 1000, source: 'TEST' }; near(calculate({ activityValue: 2.5, activityUnit: 'kg', factor: r, method: 'refrigerant' }).tCO2e, 2.5); });
test('invalid input rejected', () => { assert.throws(() => calculate({ activityValue: -1, activityUnit: 'L', factor: f, method: 'fuel' })); assert.throws(() => calculate({ activityValue: NaN, activityUnit: 'L', factor: f, method: 'fuel' })); });
test('scope 2 dual reporting', () => { const grid: Factor = { id: 'G', version: 3, unit: 'kWh', co2e: 0.5, source: 'TEST' }; const s = scope2(1000, grid, { renewableKWh: 400 }); near(s.location.kgCO2e, 500); near(s.market.kgCO2e, 300); });
test('trace keeps factor version + illustrative flag', () => { const r = calculate({ activityValue: 1, activityUnit: 'L', factor: f, method: 'fuel' }); assert.equal(r.factorVersion, 1); assert.equal(r.illustrative, true); assert.match(r.formula, /kgCO2e/); });
