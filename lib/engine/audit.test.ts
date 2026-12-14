import { test } from 'node:test'; import assert from 'node:assert/strict';
import { calculate, convert, scope2, type Factor } from './calc.ts';
const base = { id: 'T', version: 1, source: 'TEST' };
test('BUG1 currency must not convert silently', () => assert.throws(() => convert(100, 'MYR', 'USD')));
test('BUG2 CO2-only factor must not be treated as CO2e', () => {
  const f = { ...base, unit: 'L', co2e: 2, gasCoverage: 'CO2' } as unknown as Factor;
  assert.throws(() => calculate({ activityValue: 1, activityUnit: 'L', factor: f, method: 'fuel' }), /CO2e/);
});
test('BUG3 negative renewable kWh rejected', () => {
  const g: Factor = { ...base, unit: 'kWh', co2e: 0.5 };
  assert.throws(() => scope2(1000, g, { renewableKWh: -500 }));
});
test('BUG4 invalid factor values rejected', () => {
  for (const v of [NaN, -1, Infinity]) assert.throws(() => calculate({ activityValue: 1, activityUnit: 'L', factor: { ...base, unit: 'L', co2e: v }, method: 'fuel' }));
});
test('BUG5 method must match unit dimension', () => {
  assert.throws(() => calculate({ activityValue: 1, activityUnit: 'kWh', factor: { ...base, unit: 'kWh', co2e: 1 }, method: 'distance' }));
});
test('GJ->kWh exact', () => assert.ok(Math.abs(convert(1, 'GJ', 'kWh') - 1000 / 3.6) < 1e-9));
