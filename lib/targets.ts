// Step 4: reduction targets and initiatives.
// Progress uses APPROVED emissions only. The straight-line path and the forecast are calculated here, never stored, and always labelled.
// Initiative savings are people's estimates: shown next to the target, never added to or taken from the inventory.
// months: approved tCO2e by scope and month (YYYY-MM; v = location-based, m = market-based). waiting: months that still have records to approve, by scope.
export type Totals = { s1: number; s2: number; s2m: number; s3: number; approved: Record<string, number>; pending: Record<string, number>; months?: Record<string, Record<string, { v: number; m: number }>>; waiting?: Record<string, string[]> };
export interface PeriodRow { id: string; label: string; start_date: string; status?: string; employees?: any; revenue?: any }
const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 1 });
const r6 = (n: number) => Math.round(n * 1e6) / 1e6; const yearOf = (d: string) => Number(String(d).slice(0, 4));
export const SCOPE_SETS: Record<string, number[]> = { '1': [1], '2': [2], '3': [3], '1+2': [1, 2], '1+2+3': [1, 2, 3] };
export const METRIC_UNIT: Record<string, string> = { absolute: 'tCO2e', per_employee: 'tCO2e per employee', per_revenue: 'tCO2e per million revenue' };

// Like for like: two periods are only compared as whole years when each covers the months of the other (or is closed, which means it is final).
// Otherwise only the months that both have are compared, so a year that is still being filled in never looks like a reduction.
// Months are counted from the start of each period, so financial years that start in any month line up.
export interface Side { closed: boolean; v: Record<number, number> }
export function likeForLike(a: Side, b: Side): { full: boolean; common: number[]; a: number; b: number } {
  const A = Object.keys(a.v).map(Number), B = Object.keys(b.v).map(Number); const covers = (x: Side, y: number[]) => x.closed || y.every((k) => x.v[k] !== undefined);
  const full = covers(a, B) && covers(b, A); const common = A.filter((k) => b.v[k] !== undefined).sort((x, y) => x - y); const sum = (s: Side, ks: number[]) => ks.reduce((t, k) => t + s.v[k], 0);
  return { full, common, a: sum(a, full ? A : common), b: sum(b, full ? B : common) };
}
const mIndex = (ym: string) => Number(String(ym).slice(0, 4)) * 12 + Number(String(ym).slice(5, 7)) - 1;
export const monthOffset = (start: string, month: string) => mIndex(month) - mIndex(start);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function monthsLabel(start: string, offsets: number[]): string { const b = mIndex(start), out: string[] = []; const nm = (o: number) => MON[(b + o) % 12];
  for (let i = 0; i < offsets.length;) { let j = i; while (j + 1 < offsets.length && offsets[j + 1] === offsets[j] + 1) j++; out.push(j > i ? `${nm(offsets[i])} to ${nm(offsets[j])}` : nm(offsets[i])); i = j + 1; } return out.join(', '); }
// One scope of one period as a Side: approved months, leaving out months that still have records waiting for approval.
function side(p: PeriodRow, e: Totals, scope: number, market: boolean): Side { const v: Record<number, number> = {}; const wait = new Set(e.waiting?.[scope] ?? []);
  for (const [m, x] of Object.entries(e.months?.[scope] ?? {})) if (!wait.has(m)) v[monthOffset(p.start_date, m)] = market ? x.m : x.v; return { closed: p.status === 'closed', v }; }
// The later period against the base over the covered scopes. ratio = later / base (per employee or per revenue when the target is an intensity); null when nothing can be compared.
function against(t: any, base: PeriodRow, eb: Totals, p: PeriodRow, ep: Totals): { full: boolean; ratio: number | null; months: string; a: number; b: number } {
  if (!eb.months || !ep.months) return { full: true, ratio: null, months: '', a: 0, b: 0 };
  const cs = SCOPE_SETS[t.scopes].map((s) => { const mk = s === 2 && t.scope2_basis === 'market'; return likeForLike(side(base, eb, s, mk), side(p, ep, s, mk)); });
  if (cs.every((c) => c.full)) return { full: true, ratio: null, months: '', a: 0, b: 0 };
  const a = cs.reduce((x, c) => x + c.a, 0), b = cs.reduce((x, c) => x + c.b, 0); const labels = cs.filter((c) => !c.full).map((c) => monthsLabel(p.start_date, c.common)); const den = t.metric === 'per_employee' ? Number(base.employees) / Number(p.employees) : t.metric === 'per_revenue' ? Number(base.revenue) / Number(p.revenue) : 1;
  const ok = cs.every((c) => c.full || c.common.length) && a > 0; return { full: false, ratio: ok ? (b / a) * den : null, months: new Set(labels).size === 1 ? labels[0] : 'each scope over its own matching months', a: r6(a), b: r6(b) };
}

// The target's measure for one period, or null when it cannot be worked out (no approved data in a covered scope, or no denominator).
export function measure(t: { scopes: string; scope2_basis: string; metric: string }, p: PeriodRow, e: Totals | undefined): { value: number | null; missing: string[]; pending: number } {
  const sc = SCOPE_SETS[t.scopes]; const missing: string[] = []; let total = 0; let pending = 0;
  for (const s of sc) { pending += e?.pending[s] ?? 0; if (!e || !(e.approved[s] > 0)) { missing.push(`no approved Scope ${s} data`); continue; } total += s === 1 ? e.s1 : s === 2 ? (t.scope2_basis === 'market' ? e.s2m : e.s2) : e.s3; }
  if (missing.length) return { value: null, missing, pending };
  if (t.metric === 'per_employee') { const n = Number(p.employees); if (!(n > 0)) return { value: null, missing: ['no employee number on the period'], pending }; return { value: r6(total / n), missing, pending }; }
  if (t.metric === 'per_revenue') { const n = Number(p.revenue); if (!(n > 0)) return { value: null, missing: ['no revenue on the period'], pending }; return { value: r6(total / (n / 1e6)), missing, pending }; }
  return { value: r6(total), missing, pending };
}

// Least-squares straight line through (year, value). Needs two different years.
export function linear(pts: { x: number; y: number }[]): ((x: number) => number) | null {
  if (new Set(pts.map((p) => p.x)).size < 2) return null; const n = pts.length, mx = pts.reduce((a, p) => a + p.x, 0) / n, my = pts.reduce((a, p) => a + p.y, 0) / n;
  const b = pts.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / pts.reduce((a, p) => a + (p.x - mx) ** 2, 0); return (x) => my + b * (x - mx);
}

export function progress(t: any, periods: PeriodRow[], em: Record<string, Totals>, inits: any[] = []) {
  const base = periods.find((p) => p.id === t.base_period_id); const unit = METRIC_UNIT[t.metric]; const notes: string[] = [];
  if (!base) return { state: 'no_base', unit, notes: ['The base period was not found.'], series: [] };
  const baseYear = yearOf(base.start_date); const bm = measure(t, base, em[base.id]);
  const linked = inits.filter((i) => i.target_id === t.id && i.status !== 'cancelled'); const expected = r6(linked.reduce((a, i) => a + Number(i.expected_reduction_t ?? 0), 0));
  if (bm.value === null) return { state: 'no_base', unit, baseYear, notes: [`The base year (${base.label}) cannot be measured yet: ${bm.missing.join(', ')}.`], series: [], initiatives: { count: linked.length, expected_reduction_t: expected } };
  if (bm.pending) notes.push(`The base year still has ${bm.pending} record(s) waiting for approval, so its figure may change.`);
  const targetValue = r6(bm.value * (1 - Number(t.reduction_pct) / 100)); const span = t.target_year - baseYear;
  const path = (y: number) => r6(bm.value! - (bm.value! - targetValue) * Math.min(1, Math.max(0, (y - baseYear) / span)));
  const byYear = new Map<number, PeriodRow>(); for (const p of [...periods].sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)))) if (yearOf(p.start_date) >= baseYear) byYear.set(yearOf(p.start_date), p);
  const actual = [...byYear.entries()].map(([y, p]) => { const m = measure(t, p, em[p.id]); const c = m.value !== null && y > baseYear ? against(t, base, em[base.id], p, em[p.id]) : null; const partial = !!c && !c.full;
    // level: what the target is judged on. A full year uses its own figure; a part year uses the base year moved by the change over the same months (an estimate, labelled so).
    return { year: y, period: p.label, value: m.value, pending: m.pending, missing: m.missing, partial, c, level: !partial ? m.value : c!.ratio === null ? null : r6(bm.value! * c!.ratio) }; });
  const have = actual.filter((a) => a.value !== null); const latest = have[have.length - 1]; const later = latest && latest.year > baseYear && latest.level !== null; const whole = have.filter((a) => !a.partial); const lastWhole = whole[whole.length - 1];
  const progressPct = later && bm.value !== targetValue ? r6(((bm.value - latest.level!) / (bm.value - targetValue)) * 100) : null;
  const onTrack = later ? latest.level! <= path(latest.year) : null;
  if (latest?.partial) notes.push(latest.c!.ratio === null ? `${latest.period} has no month that is fully approved in both years yet, so progress cannot be worked out.`
    : `${latest.period} is not a full year of approved data yet, so it is compared with the same months of ${base.label} (${latest.c!.months}): ${num(latest.c!.b)} against ${num(latest.c!.a)} tCO2e${t.metric === 'absolute' ? '' : ', then adjusted for the ' + (t.metric === 'per_employee' ? 'employee' : 'revenue') + ' numbers of each year'}. The estimated full-year level assumes the remaining months change by the same share.`);
  if (latest?.pending) notes.push(`${latest.period} still has ${latest.pending} record(s) waiting for approval; its figure is not final.`);
  for (const a of actual) if (a.value === null && a.year > baseYear) notes.push(`${a.period} is not shown: ${a.missing.join(', ')}.`);
  // The forecast uses whole years only: a part year would pull the trend towards zero.
  const fit = linear(whole.map((a) => ({ x: a.year, y: a.value! }))); const lastYear = latest?.year ?? baseYear;
  const forecastValue = fit && t.target_year > lastWhole.year ? r6(Math.max(0, fit(t.target_year))) : null;
  if (!fit) notes.push(latest?.partial ? `A forecast needs two complete years, and ${latest.period} is not complete yet.` : 'A forecast needs approved data for at least two different years.');
  const years: number[] = []; for (let y = baseYear; y <= Math.max(t.target_year, lastYear); y++) years.push(y);
  const series = years.map((y) => { const a = actual.find((x) => x.year === y); return { year: y, actual: a && !a.partial ? a.value : null, path: path(y), estimate: latest?.partial && latest.level !== null ? (y === latest.year ? latest.level : y === lastWhole?.year ? lastWhole.value : null) : null,
    forecast: fit && y >= lastWhole.year && y <= t.target_year ? (y === lastWhole.year ? lastWhole.value : r6(Math.max(0, fit(y)))) : null }; });
  const gap = latest && latest.level !== null ? r6(latest.level - targetValue) : null;
  return { state: 'ok', unit, baseYear, basePeriod: base.label, baseValue: bm.value, targetValue, latest: latest ? { year: latest.year, period: latest.period, value: latest.value, partial: latest.partial, estimate: latest.partial ? latest.level : null, months: latest.partial ? latest.c!.months : null, changePct: latest.partial && latest.c!.ratio !== null ? r6((latest.c!.ratio - 1) * 100) : null } : null, progressPct, onTrack,
    forecast: forecastValue === null ? null : { label: 'FORECAST (straight-line trend of approved years; not a measured result)', value: forecastValue, meetsTarget: forecastValue <= targetValue },
    remainingGap: gap, initiatives: { count: linked.length, expected_reduction_t: expected, label: 'ESTIMATE entered by people; not part of the inventory', coversGapPct: gap && gap > 0 && t.metric === 'absolute' ? r6(Math.min(100, (expected / gap) * 100)) : null },
    series, notes };
}

const TCOLS = ['name', 'scopes', 'scope2_basis', 'metric', 'base_period_id', 'target_year', 'reduction_pct', 'status', 'description'];
const ICOLS = ['target_id', 'facility_id', 'name', 'description', 'category', 'scope', 'owner', 'status', 'start_date', 'end_date', 'capex', 'annual_cost_saving', 'expected_reduction_t', 'actual_reduction_t', 'actual_basis'];
const nz = (v: any) => (v === '' || v === undefined ? null : v);

export async function loadTotals(c: any, org: string): Promise<Record<string, Totals>> {
  const em: Record<string, Totals> = {}; const get = (p: string) => (em[p] ??= { s1: 0, s2: 0, s2m: 0, s3: 0, approved: {}, pending: {}, months: {}, waiting: {} });
  for (const r of (await c.query(`select period_id, scope, to_char(reporting_month,'YYYY-MM') mon, sum(kgco2e) kg, sum(coalesce(kgco2e_market, kgco2e)) kgm, count(*)::int n from approved_emissions where org_id=$1 and scope in (1,2,3) group by 1,2,3`, [org])).rows) {
    const e = get(r.period_id); const t = Number(r.kg) / 1000, tm = Number(r.kgm) / 1000; if (r.scope === 1) e.s1 += t; else if (r.scope === 2) { e.s2 += t; e.s2m += tm; } else e.s3 += t; e.approved[r.scope] = (e.approved[r.scope] ?? 0) + r.n; (e.months![r.scope] ??= {})[r.mon] = { v: t, m: tm }; }
  for (const r of (await c.query(`select period_id, scope, to_char(reporting_month,'YYYY-MM') mon, count(*)::int n from activity_records where org_id=$1 and scope in (1,2,3) and status in ('draft','submitted','under_review','clarification_required') group by 1,2,3`, [org])).rows) { const e = get(r.period_id); e.pending[r.scope] = (e.pending[r.scope] ?? 0) + r.n; (e.waiting![r.scope] ??= []).push(r.mon); }
  return em;
}

export async function targetRoute(m: string, p: string, url: URL, c: any, H: any): Promise<{ code?: number; body?: any } | null> {
  if (!/^\/api\/(targets|initiatives)(\/|$)/.test(p)) return null; const { HttpErr, readBody } = H; const json = async () => { const b = await readBody(H.req, 1e6); return b.length ? JSON.parse(b.toString()) : {}; };
  const org = url.searchParams.get('org') ?? ''; if (!/^[0-9a-f-]{36}$/.test(org)) throw new HttpErr(400, 'org is required'); if (!(await c.query('select has_org($1) ok', [org])).rows[0].ok) throw new HttpErr(403, 'Not permitted');
  const manager = async () => { if (!(await c.query('select is_org_manager($1) ok', [org])).rows[0].ok) throw new HttpErr(403, 'Only a consultant or client administrator can do this'); };
  const write = async (table: string, cols: string[], id: string | null, b: any) => { await manager(); const use = cols.filter((k) => b[k] !== undefined); if (!use.length) throw new HttpErr(400, 'Nothing to save');
    if (id) { const r = await c.query(`update ${table} set ${use.map((k, i) => `${k}=$${i + 3}`).join(',')} where id=$1 and org_id=$2`, [id, org, ...use.map((k) => nz(b[k]))]); if (!r.rowCount) throw new HttpErr(404, 'Not found'); return { body: { ok: true } }; }
    const r = await c.query(`insert into ${table}(org_id,${use.join(',')}) values ($1,${use.map((_, i) => '$' + (i + 2)).join(',')}) returning id`, [org, ...use.map((k) => nz(b[k]))]); return { code: 201, body: { id: r.rows[0].id } }; };
  let x: RegExpMatchArray | null;
  if (m === 'GET' && p === '/api/targets') {
    const periods = (await c.query('select id, label, start_date, end_date, status, employees, revenue from reporting_periods where org_id=$1 order by start_date', [org])).rows;
    const ts = (await c.query('select * from targets where org_id=$1 order by status = \'retired\', created_at', [org])).rows; const inits = (await c.query('select * from initiatives where org_id=$1', [org])).rows; const em = await loadTotals(c, org);
    return { body: { periods: periods.map((q: any) => ({ id: q.id, label: q.label, start_date: q.start_date })), targets: ts.map((t: any) => ({ ...t, reduction_pct: Number(t.reduction_pct), progress: progress(t, periods, em, inits) })),
      note: 'Progress uses approved emissions only. The straight-line path and forecasts are calculations, not measured results. Initiative savings are estimates.' } }; }
  if (m === 'POST' && p === '/api/targets') return write('targets', TCOLS, null, await json());
  if ((x = p.match(/^\/api\/targets\/([0-9a-f-]{36})$/)) && m === 'PUT') return write('targets', TCOLS, x[1], await json());
  if (m === 'GET' && p === '/api/initiatives') return { body: (await c.query(`select i.*, t.name target_name, f.name facility_name from initiatives i left join targets t on t.id = i.target_id left join facilities f on f.id = i.facility_id where i.org_id=$1 order by i.status = 'cancelled', i.created_at`, [org])).rows
    .map((i: any) => ({ ...i, ...Object.fromEntries(['capex', 'annual_cost_saving', 'expected_reduction_t', 'actual_reduction_t'].map((k) => [k, i[k] === null ? null : Number(i[k])])) })) };
  if (m === 'POST' && p === '/api/initiatives') return write('initiatives', ICOLS, null, await json());
  if ((x = p.match(/^\/api\/initiatives\/([0-9a-f-]{36})$/)) && m === 'PUT') return write('initiatives', ICOLS, x[1], await json());
  return null;
}
