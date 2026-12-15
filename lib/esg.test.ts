// Step 2: ESG ratios and period months. TEST VALUES ONLY.
import { test } from 'node:test'; import assert from 'node:assert/strict'; import { derived, periodMonths } from './esg.ts';
test('ESG ratios use standard formulas and stay empty when an input is missing', () => {
  const d = derived({ 'WA-WITHDRAW-THIRD': 1000, 'WA-RAINWATER': 50, 'WA-DISCHARGE': 800, 'WS-SCHEDULED': 2, 'WS-GENERAL': 8, 'WS-RECYCLED': 3, 'SA-HOURS-WORKED': 500000, 'SA-LTI': 2, 'PE-HEADCOUNT': 200, 'PE-FEMALE': 70, 'PE-LEAVERS': 20, 'TR-HOURS': 3000 });
  assert.equal(d.water_withdrawn_m3, 1050); assert.equal(d.water_consumed_m3, 250); assert.equal(d.waste_generated_t, 10); assert.equal(d.waste_diverted_t, 3); assert.equal(d.waste_diversion_pct, 30);
  assert.equal(d.ltifr_per_million_hours, 4); assert.equal(d.recordable_rate_per_million_hours, null); assert.equal(d.female_employees_pct, 35); assert.equal(d.turnover_pct, 10); assert.equal(d.training_hours_per_employee, 15);
  const e = derived({}); assert.ok(Object.values(e).every((v) => v === null), 'no data -> no ratios, never zero');
  assert.equal(derived({ 'SA-LTI': 1, 'SA-HOURS-WORKED': 0 }).ltifr_per_million_hours, null, 'no division by zero'); assert.equal(derived({ 'WA-WITHDRAW-THIRD': 10 }).water_consumed_m3, null);
});
test('period months stop at the current month', () => {
  assert.deepEqual(periodMonths('2025-01-01', '2025-12-31', '2026-12'), ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12']);
  assert.deepEqual(periodMonths('2025-01-01', '2025-12-31', '2025-03'), ['2025-01', '2025-02', '2025-03']); assert.deepEqual(periodMonths('2025-07-01', '2026-06-30', '2025-06'), []);
});
