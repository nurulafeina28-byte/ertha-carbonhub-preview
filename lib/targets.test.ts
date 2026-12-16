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
