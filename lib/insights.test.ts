import { test } from 'node:test'; import assert from 'node:assert/strict'; import { outliers, periodChanges, concentration, workflow } from './insights.ts';
const row = (m: string, q: number, o: any = {}) => ({ scope: 2, category: 'electricity', fuel_type: null, unit: 'kWh', facility: 'KL office', status: 'approved', reporting_month: `${m}-01`, quantity: q, ...o });
test('insights: a far-off month is flagged with plain numbers, normal variation is not', () => {
  const base = ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06', '2025-07'].map((m, i) => row(m, [1000, 1040, 980, 1010, 1060, 990, 1020][i]));
  assert.equal(outliers(base).length, 0); const o = outliers([...base, row('2025-08', 3000)]); assert.equal(o.length, 1); assert.match(o[0].title, /Unusual high value: Purchased electricity, KL office, 2025-08/); assert.match(o[0].detail, /3,000 kWh/);
  assert.equal(outliers([...base, row('2025-08', 3000)], (m) => m < '2025-08').length, 0, 'only months of the chosen period are reported');
  assert.equal(outliers([...base, row('2025-08', 3000, { status: 'rejected' })]).length, 0, 'rejected records are ignored');
  assert.equal(outliers([row('2025-01', 1), row('2025-02', 900)]).length, 0, 'too few months: no claim made');
});
test('insights: period change needs approved data in both periods', () => {
  const a = { label: 'FY2024', start: '2024-01-01', byKey: { 'Scope 1': 100, 'Scope 2': 50 } }, b = { label: 'FY2025', start: '2025-01-01', byKey: { 'Scope 1': 140, 'Scope 2': 48, 'Scope 3': 9 } };
  const ch = periodChanges([b, a]); assert.equal(ch.length, 1); assert.match(ch[0].title, /Scope 1: up 40% from FY2024 to FY2025/); assert.equal(periodChanges([a]).length, 0);
});
test('insights: hotspot and workflow prompts', () => {
  assert.match(concentration({ 'Scope 2 Purchased electricity': 60, 'Scope 3 Cat 6': 40 })[0].title, /60% of approved emissions/); assert.equal(concentration({ a: 30, b: 35, c: 35 }).length, 0); assert.equal(concentration({}).length, 0);
  const now = Date.parse('2026-01-31T00:00:00Z'); const w = workflow([{ status: 'submitted', submitted_at: '2026-01-01T00:00:00Z' }, { status: 'submitted', submitted_at: '2026-01-30T00:00:00Z' }, { status: 'draft' }, { status: 'clarification_required' }], now);
  assert.deepEqual(w.map((x) => x.kind), ['review_backlog', 'clarification', 'drafts']); assert.match(w[0].title, /^1 record/);
});
test('insights: an unfinished year is compared over the same months only', () => {
  const v = (n: number, x: number) => ({ closed: false, v: Object.fromEntries(Array.from({ length: n }, (_, i) => [i, x])) });
  const a = { label: 'FY2025', start: '2025-01-01', byKey: { 'Scope 1': 120, 'Scope 2': 120 }, bySide: { 'Scope 1': v(12, 10), 'Scope 2': v(12, 10) } }, b = { label: 'FY2026', start: '2026-01-01', byKey: { 'Scope 1': 81, 'Scope 2': 45 }, bySide: { 'Scope 1': v(9, 9), 'Scope 2': v(9, 5) } };
  const ch = periodChanges([a, b]); assert.equal(ch.length, 1, 'Scope 1 fell 10% over the same months, not 32%'); assert.match(ch[0].title, /Scope 2: down 50% from FY2025 to FY2026 \(same months: Jan to Sep\)/);
});
