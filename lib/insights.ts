// Step 5: enterprise overview and automatic insights.
// Insights use simple, free statistics (median and median absolute deviation, period-on-period change, shares) on the client's own data.
// They point at things worth checking; they are not conclusions, they change no data, and no external or paid service is used.
import { catLabel } from './catalogue.ts'; import { esgSummary } from './esg.ts'; import { progress, loadTotals, likeForLike, monthsLabel, monthOffset, type Side } from './targets.ts'; import { missingMonths } from './ext.ts';

export interface Insight { severity: 'warning' | 'info'; kind: string; title: string; detail: string; link?: string }
const r = (n: number, d = 3) => Number(n.toFixed(d)); const fmt = (n: number) => r(n).toLocaleString('en-US', { maximumFractionDigits: 3 });
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y), m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const ym = (d: any) => String(d).slice(0, 7);
const label = (x: { scope: number; category: string; fuel_type?: string | null }) => x.scope === 0 ? String(x.fuel_type) : `${catLabel(x.scope, x.category)}${x.fuel_type && x.scope !== 2 ? ` (${x.fuel_type})` : ''}`;

// Monthly values that sit far from the series' usual level (modified z-score > 3.5, Iglewicz and Hoaglin). Needs 6+ months.
export function outliers(rows: any[], report: (month: string) => boolean = () => true): Insight[] {
  const series = new Map<string, { key: any; byMonth: Map<string, number> }>();
  for (const x of rows) { if (x.status === 'rejected' || ![0, 1, 2].includes(Number(x.scope))) continue; const k = [x.facility ?? '', x.scope, x.category, x.fuel_type ?? '', x.unit].join('|');
    const s = series.get(k) ?? { key: x, byMonth: new Map() }; s.byMonth.set(ym(x.reporting_month), (s.byMonth.get(ym(x.reporting_month)) ?? 0) + Number(x.quantity)); series.set(k, s); }
  const out: Insight[] = [];
  for (const { key, byMonth } of series.values()) { if (byMonth.size < 6) continue; const vals = [...byMonth.values()]; const med = median(vals); const mad = median(vals.map((v) => Math.abs(v - med))); if (!(mad > 0)) continue;
    for (const [m, v] of [...byMonth.entries()].sort()) { if (!report(m)) continue; const z = (0.6745 * (v - med)) / mad; if (Math.abs(z) <= 3.5) continue;
      out.push({ severity: 'warning', kind: 'unusual_value', title: `Unusual ${v > med ? 'high' : 'low'} value: ${label(key)}${key.facility ? `, ${key.facility}` : ''}, ${m}`,
        detail: `${fmt(v)} ${key.unit} against a usual monthly level of about ${fmt(med)} ${key.unit} (${fmt(v / med)} times). Check the bill or meter reading for this month.`, link: '/records' }); } }
  return out;
}

// Change between the two latest periods that both have approved emissions, by scope and by category (needs approved data in both).
// When one of the two years is not complete, only the months that both have are compared (bySide), so missing months never look like a reduction.
export function periodChanges(periodTotals: { label: string; start: string; byKey: Record<string, number>; bySide?: Record<string, Side> }[], threshold = 25): Insight[] {
  const ps = periodTotals.filter((p) => Object.keys(p.byKey).length).sort((a, b) => a.start.localeCompare(b.start)); if (ps.length < 2) return [];
  const [a, b] = ps.slice(-2); const out: Insight[] = [];
  for (const k of Object.keys(b.byKey)) { let before = a.byKey[k], now = b.byKey[k], months = ''; if (!(before > 0) || now === undefined) continue;
    if (a.bySide?.[k] && b.bySide?.[k]) { const c = likeForLike(a.bySide[k], b.bySide[k]); if (!c.full) { if (!c.common.length || !(c.a > 0)) continue; before = c.a; now = c.b; months = monthsLabel(b.start, c.common); } }
    const pct = ((now - before) / before) * 100; if (Math.abs(pct) < threshold) continue;
    out.push({ severity: pct > 0 ? 'warning' : 'info', kind: 'period_change', title: `${k}: ${pct > 0 ? 'up' : 'down'} ${fmt(Math.abs(r(pct, 1)))}% from ${a.label} to ${b.label}${months ? ` (same months: ${months})` : ''}`,
      detail: `Approved ${fmt(before)} tCO2e in ${a.label} and ${fmt(now)} tCO2e in ${b.label}${months ? ', counting only the months both years have' : ''}. ${pct > 0 ? 'Check whether activity really grew or a record is wrong or duplicated.' : 'Check whether this reflects a real reduction or missing data.'}`, link: '/dashboard' }); }
  return out;
}

// Largest source of approved emissions in the period: where reductions matter most.
export function concentration(byCat: Record<string, number>): Insight[] {
  const tot = Object.values(byCat).reduce((x, y) => x + y, 0); if (!(tot > 0)) return []; const [k, v] = Object.entries(byCat).sort((x, y) => y[1] - x[1])[0]; const share = (v / tot) * 100;
  return share >= 40 ? [{ severity: 'info', kind: 'hotspot', title: `${k} is ${fmt(share)}% of approved emissions`, detail: `${fmt(v)} of ${fmt(tot)} tCO2e. This is the biggest lever for reduction initiatives.`, link: '/targets' }] : [];
}

export function workflow(rows: any[], now = Date.now(), periodId = ''): Insight[] {
  const list = (status: string) => `/records?status=${status}${periodId ? `&period=${periodId}` : ''}`;
  const out: Insight[] = []; const waiting = rows.filter((x) => ['submitted', 'under_review'].includes(x.status) && x.submitted_at && now - new Date(x.submitted_at).getTime() > 14 * 864e5);
  if (waiting.length) out.push({ severity: 'warning', kind: 'review_backlog', title: `${waiting.length} record(s) waiting more than 14 days for review`, detail: 'A consultant should review them so they can count in the approved inventory.', link: '/approvals' });
  const drafts = rows.filter((x) => x.status === 'draft').length; const clar = rows.filter((x) => x.status === 'clarification_required').length;
  if (clar) out.push({ severity: 'warning', kind: 'clarification', title: `${clar} record(s) need clarification`, detail: 'The data owner must answer the reviewer\'s question and resubmit.', link: list('clarification_required') });
  if (drafts) out.push({ severity: 'info', kind: 'drafts', title: `${drafts} draft record(s) not yet submitted`, detail: 'Drafts are not part of the approved inventory until evidence is attached, they are submitted and a consultant approves them.', link: list('draft') });
  return out;
}

export async function insightsFor(c: any, org: string, periodId: string | null, H: any) {
  const periods = (await c.query('select id, label, start_date, end_date, status, employees, revenue from reporting_periods where org_id=$1 order by start_date', [org])).rows;
  const pe = periods.find((p: any) => p.id === periodId) ?? periods[periods.length - 1] ?? null;
  const rows = await H.recordRows(c, org, {}); const live = rows.filter((x: any) => x.status !== 'rejected'); const inPe = pe ? live.filter((x: any) => x.period_id === pe.id) : [];
  const ap = (await c.query('select period_id, scope, category, to_char(reporting_month,\'YYYY-MM\') mon, sum(kgco2e) kg from approved_emissions where org_id=$1 and scope in (1,2,3) group by 1,2,3,4', [org])).rows;
  const waiting = new Set(live.filter((x: any) => x.status !== 'approved').flatMap((x: any) => [`${x.period_id}|Scope ${x.scope}|${ym(x.reporting_month)}`, `${x.period_id}|Scope ${x.scope} ${catLabel(x.scope, x.category)}|${ym(x.reporting_month)}`]));
  const byPeriod = periods.map((p: any) => { const byKey: Record<string, number> = {}, bySide: Record<string, Side> = {}; for (const a of ap.filter((x: any) => x.period_id === p.id)) { const t = Number(a.kg) / 1000;
    for (const k of [`Scope ${a.scope}`, `Scope ${a.scope} ${catLabel(a.scope, a.category)}`]) { byKey[k] = (byKey[k] ?? 0) + t; const sd = (bySide[k] ??= { closed: p.status === 'closed', v: {} }); if (waiting.has(`${p.id}|${k}|${a.mon}`)) continue; const o = monthOffset(p.start_date, a.mon); sd.v[o] = (sd.v[o] ?? 0) + t; } }
    return { label: p.label, start: String(p.start_date), byKey, bySide }; });
  const catPe: Record<string, number> = {}; if (pe) for (const a of ap.filter((x: any) => x.period_id === pe.id)) { const ck = `Scope ${a.scope} ${catLabel(a.scope, a.category)}`; catPe[ck] = (catPe[ck] ?? 0) + Number(a.kg) / 1000; }
  const miss = (await missingMonths(c, org, live)).filter((m: any) => !pe || m.period === pe.label);
  const missI: Insight[] = miss.length ? [{ severity: 'warning', kind: 'missing_months', title: `${miss.length} monthly series have missing months${pe ? ` in ${pe.label}` : ''}`, detail: miss.slice(0, 3).map((m: any) => `${label({ scope: m.scope, category: m.category, fuel_type: m.activity })} at ${m.facility}: ${m.missing.length} month(s) missing`).join('; ') + (miss.length > 3 ? '; and more on the Data quality page.' : '.'), link: '/quality' }] : [];
  const inits = (await c.query('select * from initiatives where org_id=$1', [org])).rows; const em = await loadTotals(c, org);
  const tgI: Insight[] = (await c.query("select * from targets where org_id=$1 and status = 'active'", [org])).rows.flatMap((t: any) => { const g: any = progress(t, periods, em, inits);
    if (g.state !== 'ok') return [{ severity: 'info' as const, kind: 'target', title: `Target "${t.name}" cannot be measured yet`, detail: g.notes.join(' '), link: '/targets' }];
    if (g.onTrack === false) return [{ severity: 'warning' as const, kind: 'target', title: `Behind target: ${t.name}`, detail: `${g.latest.partial ? `Estimated full-year level ${fmt(g.latest.estimate)} ${g.unit} (same months compared: ${g.latest.months})` : `Latest approved ${fmt(g.latest.value)} ${g.unit}`} is above the straight-line path for ${g.latest.year}.${g.forecast ? ` FORECAST (trend, not measured): ${fmt(g.forecast.value)} ${g.unit} in ${t.target_year} against a target of ${fmt(g.targetValue)}.` : ''}`, link: '/targets' }];
    if (g.forecast && !g.forecast.meetsTarget) return [{ severity: 'warning' as const, kind: 'target', title: `Trend misses target: ${t.name}`, detail: `FORECAST (trend, not measured): ${fmt(g.forecast.value)} ${g.unit} in ${t.target_year} against a target of ${fmt(g.targetValue)}.`, link: '/targets' }];
    return []; });
  const list = [...workflow(inPe, Date.now(), pe?.id ?? ''), ...missI, ...outliers(live, (mo) => !pe || (mo >= ym(pe.start_date) && mo <= ym(pe.end_date))), ...periodChanges(byPeriod), ...concentration(catPe), ...tgI];
  list.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'warning' ? -1 : 1));
  return { period: pe ? { id: pe.id, label: pe.label } : null, insights: list, method: 'Automatic checks with simple statistics on your own data: unusual monthly values (median and median absolute deviation), change between the two latest approved periods over the same months (25% or more), the largest source of emissions, missing months, review backlog and target trends. They are prompts to check, not conclusions, and they never change data.' };
}

export async function overviewFor(c: any, org: string, periodId: string | null, H: any) {
  const periods = (await c.query('select id, label, start_date, end_date, status from reporting_periods where org_id=$1 order by start_date', [org])).rows; const pe = periods.find((p: any) => p.id === periodId) ?? periods[periods.length - 1] ?? null;
  if (!pe) return { period: null, periods: [] };
  const es = await esgSummary(c, org, pe.id, H); const m = (code: string) => (es.metrics ?? []).find((x: any) => x.code === code)?.approved ?? null;
  const parts = [es.gridElectricity_kWh !== null ? es.gridElectricity_kWh / 1000 : null, m('EN-ELEC-SOLAR') !== null ? (m('EN-ELEC-SOLAR') - (m('EN-ELEC-EXPORT') ?? 0)) / 1000 : null, m('EN-FUEL-GJ') !== null ? m('EN-FUEL-GJ') / 3.6 : null].filter((x) => x !== null) as number[];
  const st = (await c.query(`select status, count(*)::int n, min(submitted_at) oldest from activity_records where org_id=$1 and period_id=$2 group by 1`, [org, pe.id])).rows; const n = (s: string) => st.find((x: any) => x.status === s)?.n ?? 0;
  const oldest = st.filter((x: any) => ['submitted', 'under_review'].includes(x.status) && x.oldest).map((x: any) => new Date(x.oldest).getTime()).sort()[0];
  const fw = (await c.query('select framework from org_frameworks where org_id=$1 and active', [org])).rows.map((x: any) => x.framework);
  const inits = (await c.query('select * from initiatives where org_id=$1', [org])).rows; const em = await loadTotals(c, org); const allP = (await c.query('select id, label, start_date, status, employees, revenue from reporting_periods where org_id=$1', [org])).rows;
  const targets = (await c.query("select * from targets where org_id=$1 and status = 'active' order by created_at", [org])).rows.map((t: any) => { const g: any = progress(t, allP, em, inits); return { id: t.id, name: t.name, target_year: t.target_year, reduction_pct: Number(t.reduction_pct), state: g.state, progressPct: g.progressPct ?? null, onTrack: g.onTrack ?? null, forecastMeets: g.forecast?.meetsTarget ?? null, unit: g.unit }; });
  return { period: { id: pe.id, label: pe.label, status: pe.status }, periods: periods.map((p: any) => ({ id: p.id, label: p.label })).reverse(),
    environment: { energy_MWh: parts.length ? r(parts.reduce((x, y) => x + y, 0), 6) : null, energyComplete: m('EN-FUEL-GJ') !== null || !(em[pe.id]?.approved[1] > 0), water_withdrawn_m3: es.derived.water_withdrawn_m3, water_consumed_m3: es.derived.water_consumed_m3, waste_generated_t: es.derived.waste_generated_t, waste_diversion_pct: es.derived.waste_diversion_pct },
    workload: { draft: n('draft'), submitted: n('submitted') + n('under_review'), clarification: n('clarification_required'), approved: n('approved'), rejected: n('rejected'), oldestPendingDays: oldest ? Math.floor((Date.now() - oldest) / 864e5) : null },
    frameworks: fw, targets, initiatives: { total: inits.filter((i: any) => i.status !== 'cancelled').length, completed: inits.filter((i: any) => i.status === 'completed').length, expected_reduction_t: r(inits.filter((i: any) => i.status !== 'cancelled').reduce((a: number, i: any) => a + Number(i.expected_reduction_t ?? 0), 0), 6) },
    note: 'Energy, water and waste use approved ESG data and approved Scope 2 electricity. Workload counts every record in the period.' };
}

export async function insightRoute(m: string, p: string, url: URL, c: any, H: any): Promise<{ body: any } | null> {
  if (m !== 'GET' || !['/api/insights', '/api/at-a-glance'].includes(p)) return null; const org = url.searchParams.get('org') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(org)) throw new H.HttpErr(400, 'org is required'); if (!(await c.query('select has_org($1) ok', [org])).rows[0].ok) throw new H.HttpErr(403, 'Not permitted');
  const per = url.searchParams.get('period'); return { body: p === '/api/insights' ? await insightsFor(c, org, per, H) : await overviewFor(c, org, per, H) };
}
