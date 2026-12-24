import { test } from 'node:test'; import assert from 'node:assert/strict'; import { progress, measure, linear, type Totals } from './targets.ts'; import { evaluate } from './frameworks.ts';
const T = (s1: number, s2: number, s3 = 0, pending: Record<string, number> = {}, s2m = s2): Totals => ({ s1, s2, s2m, s3, approved: { 1: s1 ? 1 : 0, 2: s2 ? 1 : 0, 3: s3 ? 1 : 0 }, pending });
const P = (y: number, extra: any = {}) => ({ id: 'p' + y, label: 'FY' + y, start_date: `${y}-01-01`, end_date: `${y}-12-31`, ...extra });
const tgt = (o: any = {}) => ({ id: 't1', scopes: '1+2', scope2_basis: 'location', metric: 'absolute', base_period_id: 'p2022', target_year: 2030, reduction_pct: 40, ...o });
test('targets: measure needs approved data in every covered scope and a denominator', () => {
  assert.deepEqual(measure(tgt(), P(2022), T(100, 50)).value, 150); assert.equal(measure(tgt({ scope2_basis: 'market' }), P(2022), T(100, 50, 0, {}, 20)).value, 120);
  assert.equal(measure(tgt({ scopes: '1+2+3' }), P(2022), T(100, 50)).value, null, 'no Scope 3 data -> not measured, never treated as zero');
  assert.equal(measure(tgt({ metric: 'per_employee' }), P(2022), T(100, 50)).value, null); assert.equal(measure(tgt({ metric: 'per_employee' }), P(2022, { employees: 30 }), T(100, 50)).value, 5);
});
test('targets: progress, straight-line path, on-track and labelled forecast', () => {
  const periods = [P(2022), P(2023), P(2024)]; const em = { p2022: T(100, 100), p2023: T(95, 90), p2024: T(90, 80) };
  const g = progress(tgt(), periods, em, [{ target_id: 't1', status: 'planned', expected_reduction_t: 20 }, { target_id: 't1', status: 'cancelled', expected_reduction_t: 99 }]) as any;
  assert.equal(g.baseValue, 200); assert.equal(g.targetValue, 120); assert.equal(g.latest.value, 170); assert.equal(g.progressPct, 37.5);
  assert.equal(g.series.find((s: any) => s.year === 2024).path, 180); assert.equal(g.onTrack, true);
  assert.match(g.forecast.label, /FORECAST/); assert.equal(g.forecast.value, 80); assert.equal(g.forecast.meetsTarget, true);
  assert.equal(g.initiatives.expected_reduction_t, 20, 'cancelled initiatives do not count'); assert.equal(g.initiatives.coversGapPct, 40); assert.match(g.initiatives.label, /ESTIMATE/);
});
test('targets: no base data, pending records and single-year data are explained', () => {
  assert.equal(progress(tgt(), [P(2022)], {}).state, 'no_base');
  const g = progress(tgt(), [P(2022), P(2023)], { p2022: T(100, 100), p2023: T(120, 100, 0, { 2: 3 }) }) as any; assert.equal(g.onTrack, false); assert.match(g.notes.join(' '), /3 record\(s\) waiting/);
  const one = progress(tgt(), [P(2022)], { p2022: T(100, 100) }) as any; assert.equal(one.forecast, null); assert.match(one.notes.join(' '), /two different years/);
  assert.equal(linear([{ x: 1, y: 2 }]), null);
});
test('targets: frameworks use targets and measured initiative reductions only', () => {
  const ctx: any = { carbon: { approved: {}, approvedRecords: {}, provisionalRecords: {}, byCat: {}, catRecords: {}, scope2Market: 0 }, esg: { metrics: [], derived: {}, gridElectricity_kWh: null }, period: { start_date: '2024-01-01', end_date: '2024-12-31' }, currency: 'MYR', targets: [], initiatives: [] };
  assert.equal(evaluate({ source: 'targets' }, ctx).status, 'missing'); assert.equal(evaluate({ source: 'targets' }, ctx, { response: 'No target yet because ...', status: 'ready' }).status, 'complete');
  ctx.targets = [{ name: 'Net zero path', status: 'active', reduction_pct: 40, scopes: '1+2', metric: 'absolute', target_year: 2030, progress: { state: 'ok', baseYear: 2022, progressPct: 37.5 } }];
  const e = evaluate({ source: 'targets' }, ctx); assert.equal(e.status, 'complete'); assert.equal(e.values[0].value, 37.5);
  ctx.initiatives = [{ name: 'LED', status: 'completed', scope: 2, actual_reduction_t: 12, actual_basis: 'meter readings', end_date: '2024-06-30' }, { name: 'Solar', status: 'in_progress', scope: 2, actual_reduction_t: null, end_date: null }, { name: 'Old', status: 'completed', scope: 2, actual_reduction_t: 5, actual_basis: 'x', end_date: '2023-06-30' }];
  const i2 = evaluate({ source: 'initiatives:2' }, ctx); assert.equal(i2.status, 'complete'); assert.equal(i2.values.length, 1); assert.equal(i2.values[0].value, 12);
  assert.equal(evaluate({ source: 'initiatives:1' }, ctx).status, 'missing');
});
// A year that is still being filled in: months 1 to 9 approved in the later year, 12 in the base year.
const M = (y: number, n: number, v: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${y}-${String(i + 1).padStart(2, '0')}`, { v, m: v }]));
const TM = (y: number, n: number, v1: number, v2: number, waiting: Record<string, string[]> = {}): Totals => ({ ...T(v1 * n, v2 * n), months: { 1: M(y, n, v1), 2: M(y, n, v2) }, waiting });
test('targets: a part year is compared with the same months of the base year, never with the whole year', () => {
  const g = progress(tgt(), [P(2022), P(2023)], { p2022: TM(2022, 12, 10, 10), p2023: TM(2023, 9, 9, 9) }) as any;
  assert.equal(g.latest.value, 162); assert.equal(g.latest.partial, true); assert.equal(g.latest.months, 'Jan to Sep'); assert.equal(g.latest.changePct, -10); assert.equal(g.latest.estimate, 216);
  assert.equal(g.progressPct, 25, '10% lower against a 40% target, not 81% from the missing months'); assert.equal(g.onTrack, true); assert.equal(g.forecast, null); assert.match(g.notes.join(' '), /same months of FY2022 \(Jan to Sep\).*two complete years/);
  assert.equal(g.series.find((s: any) => s.year === 2023).actual, null); assert.equal(g.series.find((s: any) => s.year === 2023).estimate, 216);
});
test('targets: months still waiting for approval are left out; a closed year counts as complete', () => {
  const w = progress(tgt(), [P(2022), P(2023)], { p2022: TM(2022, 12, 10, 10), p2023: TM(2023, 12, 9, 9, { 2: ['2023-12'] }) }) as any; assert.equal(w.latest.partial, true); assert.equal(w.progressPct, 25);
  const c = progress(tgt(), [P(2022), P(2023, { status: 'closed' })], { p2022: TM(2022, 12, 10, 10), p2023: TM(2023, 9, 9, 9) }) as any; assert.equal(c.latest.partial, false); assert.equal(c.latest.value, 162); assert.ok(c.forecast);
  const f = progress(tgt(), [P(2022), P(2023)], { p2022: TM(2022, 12, 10, 10), p2023: TM(2023, 12, 9, 9) }) as any; assert.equal(f.latest.partial, false); assert.equal(f.progressPct, 25); assert.ok(f.forecast);
  const n = progress(tgt(), [P(2022), P(2023)], { p2022: TM(2022, 3, 10, 10), p2023: { ...T(5, 5), months: { 1: { '2023-08': { v: 5, m: 5 } }, 2: { '2023-08': { v: 5, m: 5 } } }, waiting: {} } }) as any; assert.equal(n.progressPct, null); assert.equal(n.onTrack, null); assert.match(n.notes.join(' '), /cannot be worked out/);
  const e = progress(tgt({ metric: 'per_employee' }), [P(2022, { employees: 10 }), P(2023, { employees: 20 })], { p2022: TM(2022, 12, 10, 10), p2023: TM(2023, 9, 10, 10) }) as any; assert.equal(e.latest.changePct, -50, 'intensity uses each year’s own employees');
});
