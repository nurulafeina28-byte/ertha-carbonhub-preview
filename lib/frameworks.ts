// Step 3: reporting frameworks. Each disclosure is filled from APPROVED data only (carbon inventory or ESG indicators),
// or answered in writing. Ertha Sphere reports how complete each disclosure is; it never says a client complies with a framework.
import { esgSummary } from './esg.ts'; import { progress, loadTotals } from './targets.ts'; import { catLabel } from './catalogue.ts'; import { renderCsv, renderXlsx, renderPdf, type Report, type Cell } from './report.ts';

export const FRAMEWORKS: Record<string, { name: string; edition: string }> = {
  GRI: { name: 'GRI Standards', edition: 'GRI Universal Standards 2021 and topic standards' },
  BURSA: { name: 'Bursa Malaysia sustainability reporting', edition: 'Common sustainability matters and indicators (Main Market Listing Requirements)' },
  IFRS: { name: 'IFRS S1 and S2 (NSRF)', edition: 'ISSB standards as adopted in Malaysia through the National Sustainability Reporting Framework' },
  SEDG: { name: 'SEDG (Simplified ESG Disclosure Guide)', edition: 'Capital Markets Malaysia guide for SMEs' },
};
export type Status = 'complete' | 'partial' | 'missing';
export interface Value { label: string; value: number | null; unit: string }
export interface Ctx {
  carbon: { approved: Record<string, number>; approvedRecords: Record<string, number>; provisionalRecords: Record<string, number>; byCat: Record<string, number>; catRecords: Record<string, number>; scope2Market: number };
  esg: { metrics: any[]; derived: Record<string, number | null>; gridElectricity_kWh: number | null };
  period: { employees?: any; revenue?: any; start_date?: any; end_date?: any } | null; currency: string;
  targets?: any[]; initiatives?: any[];
}
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const DERIVED: Record<string, { label: string; unit: string }> = {
  water_withdrawn_m3: { label: 'Water withdrawn', unit: 'm3' }, water_consumed_m3: { label: 'Water consumed', unit: 'm3' }, waste_generated_t: { label: 'Waste generated', unit: 't' },
  waste_diverted_t: { label: 'Waste diverted from disposal', unit: 't' }, waste_diversion_pct: { label: 'Waste diversion rate', unit: '%' }, ltifr_per_million_hours: { label: 'Lost-time injury rate', unit: 'per 1,000,000 hours' },
  recordable_rate_per_million_hours: { label: 'Recordable injury rate', unit: 'per 1,000,000 hours' }, female_employees_pct: { label: 'Female employees', unit: '%' }, turnover_pct: { label: 'Employee turnover rate', unit: '%' },
  training_hours_per_employee: { label: 'Training hours per employee', unit: 'hours' },
};

// Works out the figures, status and gaps for one disclosure. Pure: all data comes in through ctx.
export function evaluate(d: { source: string; data_gap?: boolean }, ctx: Ctx, response?: { response: string; status: string } | null): { status: Status; values: Value[]; gaps: string[] } {
  const values: Value[] = [], gaps: string[] = []; const answered = !!response && response.status === 'ready' && response.response.trim().length > 0;
  let status: Status;
  const [kind, key = '', extra = ''] = d.source.split(':');
  if (d.source === 'narrative') { status = answered ? 'complete' : response?.response.trim() ? 'partial' : 'missing'; if (status !== 'complete') gaps.push(status === 'partial' ? 'The written answer is still a draft.' : 'Needs a written answer.'); return { status, values, gaps }; }
  if (kind === 'carbon' && key === 'intensity') {
    const total = (ctx.carbon.approved.scope1 ?? 0) + (ctx.carbon.approved.scope2 ?? 0) + (ctx.carbon.approved.scope3 ?? 0); const e = Number(ctx.period?.employees), rev = Number(ctx.period?.revenue);
    if (total > 0 && e > 0) values.push({ label: 'Emissions per employee (Scope 1 + 2 location + 3)', value: r6(total / e), unit: 'tCO2e per employee' });
    if (total > 0 && rev > 0) values.push({ label: `Emissions per million ${ctx.currency} revenue`, value: r6(total / (rev / 1e6)), unit: `tCO2e per million ${ctx.currency}` });
    status = values.length ? 'complete' : total > 0 ? 'partial' : 'missing'; if (!total) gaps.push('No approved emissions yet.'); else if (!values.length) gaps.push('Add employees or revenue to the reporting period (Organisation page).');
  } else if (kind === 'carbon') {
    const s = key.replace('scope', ''); const ap = ctx.carbon.approvedRecords[s] ?? 0, pv = ctx.carbon.provisionalRecords[s] ?? 0;
    if (ap) { values.push({ label: s === '2' ? 'Scope 2, location-based' : `Scope ${s}`, value: r6(ctx.carbon.approved[key] ?? 0), unit: 'tCO2e' }); if (s === '2') values.push({ label: 'Scope 2, market-based', value: r6(ctx.carbon.scope2Market), unit: 'tCO2e' }); }
    if (s === '3') for (const [cat, t] of Object.entries(ctx.carbon.byCat).sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))) values.push({ label: `Scope 3 ${catLabel(3, cat)}`, value: r6(t), unit: 'tCO2e' });
    const need = extra ? extra.split(',').filter((c) => !ctx.carbon.catRecords[c]) : [];
    status = !ap ? 'missing' : pv || need.length ? 'partial' : 'complete';
    if (!ap) gaps.push(pv ? `${pv} Scope ${s} record(s) are waiting for evidence or approval; only approved data is reported.` : `No Scope ${s} records for this period.`);
    else if (pv) gaps.push(`${pv} Scope ${s} record(s) are still waiting for approval and are not included.`);
    for (const c of need) gaps.push(`No approved ${catLabel(3, c)} (${c.replace('cat', 'category ')}) data.`);
  } else if (kind === 'esg') {
    const codes = key.split(','); let have = 0;
    for (const code of codes) { const m = ctx.esg.metrics.find((x) => x.code === code);
      if (!m) { gaps.push(`Switch on the indicator ${code} on the ESG data page.`); continue; }
      if (m.approved === null) { gaps.push(m.provisional !== null || m.entries ? `${m.name}: entered but not yet approved.` : `${m.name}: no data yet.`); continue; }
      have++; values.push({ label: m.name, value: m.approved, unit: m.unit }); if (m.provisional) gaps.push(`${m.name}: more entries are waiting for approval.`); }
    status = have === codes.length ? (gaps.length ? 'partial' : 'complete') : have ? 'partial' : 'missing';
  } else if (kind === 'derived') {
    const keys = key.split(','); let have = 0;
    for (const k of keys) { const v = ctx.esg.derived[k]; const meta = DERIVED[k] ?? { label: k, unit: '' }; if (v === null || v === undefined) { gaps.push(`${meta.label}: the indicators it is calculated from have no approved data.`); continue; } have++; values.push({ label: meta.label, value: v, unit: meta.unit });
      if (k === 'water_withdrawn_m3') values.push({ label: 'Water withdrawn', value: r6(v / 1000), unit: 'megalitres' }); }
    status = have === keys.length ? 'complete' : have ? 'partial' : 'missing';
  } else if (kind === 'energy') {
    const m = (code: string) => ctx.esg.metrics.find((x) => x.code === code)?.approved ?? null; const grid = ctx.esg.gridElectricity_kWh, solar = m('EN-ELEC-SOLAR'), exp = m('EN-ELEC-EXPORT'), fuel = m('EN-FUEL-GJ');
    const parts: Value[] = []; if (grid !== null) parts.push({ label: 'Grid electricity (from approved Scope 2 records)', value: r6(grid / 1000), unit: 'MWh' });
    if (solar !== null) parts.push({ label: 'Self-generated solar electricity used on site', value: r6((solar - (exp ?? 0)) / 1000), unit: 'MWh' }); if (fuel !== null) parts.push({ label: 'Fuel energy (as stated on bills)', value: r6(fuel / 3.6), unit: 'MWh' });
    if (parts.length) values.push({ label: 'Total energy consumption', value: r6(parts.reduce((a, p) => a + (p.value ?? 0), 0)), unit: 'MWh' }, ...parts);
    if (fuel === null && (ctx.carbon.approvedRecords['1'] ?? 0) > 0) gaps.push('Fuel is used (Scope 1) but its energy content is not reported. Enter "Fuel energy consumed" in GJ from bills; Ertha Sphere does not convert litres to energy by itself.');
    if (grid === null) gaps.push('No approved grid electricity records for this period.');
    status = !parts.length ? 'missing' : gaps.length ? 'partial' : 'complete';
  } else if (d.source === 'targets') {
    const ts = (ctx.targets ?? []).filter((t) => t.status === 'active' || t.status === 'achieved');
    for (const t of ts) values.push({ label: `${t.name}: ${t.reduction_pct}% lower ${t.metric === 'absolute' ? '' : t.metric.replace('_', ' ') + ' '}Scope ${t.scopes} emissions by ${t.target_year} vs ${t.progress.baseYear ?? 'base year'}${t.progress.progressPct !== null && t.progress.progressPct !== undefined ? `; progress so far${t.progress.latest?.partial ? ' (estimate: same months compared, ' + t.progress.latest.months + ')' : ''}` : ''}`, value: t.progress.progressPct ?? null, unit: t.progress.progressPct !== null && t.progress.progressPct !== undefined ? '% of the way' : '' });
    const measured = ts.filter((t) => t.progress.state === 'ok'); status = measured.length ? 'complete' : ts.length ? 'partial' : answered ? 'complete' : response?.response.trim() ? 'partial' : 'missing';
    if (!ts.length && !answered) gaps.push('No active target. Set one on the Targets page, or explain in a written answer why there is none.'); else if (!measured.length && ts.length) gaps.push('The base year of the target has no approved emissions yet.');
    return { status, values, gaps };
  } else if (kind === 'initiatives') {
    const ps = String(ctx.period?.start_date ?? '').slice(0, 10), pe = String(ctx.period?.end_date ?? '').slice(0, 10);
    const done = (ctx.initiatives ?? []).filter((i) => i.status === 'completed' && i.actual_reduction_t !== null && (key === 'all' || String(i.scope) === key) && String(i.end_date).slice(0, 10) >= ps && String(i.end_date).slice(0, 10) <= pe);
    for (const i of done) values.push({ label: `${i.name} (Scope ${i.scope ?? 'not set'}; measured: ${i.actual_basis})`, value: Number(i.actual_reduction_t), unit: 'tCO2e' });
    if (done.length > 1) values.unshift({ label: 'Total measured reduction from initiatives completed in the period', value: r6(done.reduce((a, i) => a + Number(i.actual_reduction_t), 0)), unit: 'tCO2e' });
    status = done.length || answered ? 'complete' : response?.response.trim() ? 'partial' : 'missing'; if (!done.length && !answered) gaps.push(`No completed initiative${key === 'all' ? '' : ` for Scope ${key}`} with a measured reduction ended in this period. Record one on the Targets page, or explain in a written answer.`);
    return { status, values, gaps };
  } else { status = 'missing'; gaps.push('Unknown data source.'); }
  if (d.data_gap && status === 'complete' && !answered) { status = 'partial'; gaps.push('A breakdown this disclosure asks for is not collected yet: add it in the written answer and mark it ready.'); }
  return { status, values, gaps };
}

async function context(c: any, org: string, pe: any, H: any): Promise<Ctx> {
  const ap = (await c.query(`select scope, category, sum(kgco2e) kg, sum(coalesce(kgco2e_market, kgco2e)) kgm, count(*)::int n from approved_emissions where org_id=$1 and period_id=$2 and scope in (1,2,3) group by 1,2`, [org, pe.id])).rows;
  const pv = (await c.query(`select scope, count(*)::int n from activity_records where org_id=$1 and period_id=$2 and scope in (1,2,3) and status in ('draft','submitted','under_review','clarification_required') group by 1`, [org, pe.id])).rows;
  const approved: Record<string, number> = {}, approvedRecords: Record<string, number> = {}, byCat: Record<string, number> = {}, catRecords: Record<string, number> = {}; let scope2Market = 0;
  for (const r of ap) { const s = String(r.scope); approved['scope' + s] = (approved['scope' + s] ?? 0) + Number(r.kg) / 1000; approvedRecords[s] = (approvedRecords[s] ?? 0) + r.n; if (s === '2') scope2Market += Number(r.kgm) / 1000; if (s === '3') { byCat[r.category] = (byCat[r.category] ?? 0) + Number(r.kg) / 1000; catRecords[r.category] = (catRecords[r.category] ?? 0) + r.n; } }
  const es = await esgSummary(c, org, pe.id, H); const o = (await c.query('select reporting_currency from organisations where id=$1', [org])).rows[0];
  const periods = (await c.query('select id, label, start_date, status, employees, revenue from reporting_periods where org_id=$1', [org])).rows; const inits = (await c.query('select * from initiatives where org_id=$1', [org])).rows; const em = await loadTotals(c, org);
  const targets = (await c.query("select * from targets where org_id=$1 and status in ('active','achieved')", [org])).rows.map((t: any) => ({ ...t, reduction_pct: Number(t.reduction_pct), progress: progress(t, periods, em, inits) }));
  return { targets, initiatives: inits, carbon: { approved, approvedRecords, provisionalRecords: Object.fromEntries(pv.map((r: any) => [String(r.scope), r.n])), byCat, catRecords, scope2Market }, esg: { metrics: es.metrics ?? [], derived: es.derived, gridElectricity_kWh: es.gridElectricity_kWh }, period: pe, currency: o?.reporting_currency || 'MYR' };
}

async function disclosures(c: any, org: string, periodId: string | null, only: string | null, H: any) {
  const periods = (await c.query('select id, label, start_date, end_date, status, employees, revenue from reporting_periods where org_id=$1 order by start_date desc', [org])).rows;
  const pe = periods.find((p: any) => p.id === periodId) ?? (periodId ? null : periods[0]); if (periodId && !pe) throw new H.HttpErr(404, 'Period not found');
  const chosen = (await c.query('select framework from org_frameworks where org_id=$1 and active', [org])).rows.map((r: any) => r.framework); const fws = only ? [only] : chosen;
  if (!pe) return { period: null, periods, chosen, frameworks: [] };
  const ctx = await context(c, org, pe, H); const nm = await H.nameMap(c);
  const ds = (await c.query('select * from framework_disclosures where active and framework = any($1) order by framework, sort, code', [fws])).rows;
  const rs = (await c.query('select disclosure_id, response, status, updated_by, updated_at from disclosure_responses where org_id=$1 and period_id=$2', [org, pe.id])).rows; const rmap = new Map(rs.map((r: any) => [r.disclosure_id, r]));
  const frameworks = fws.map((f: string) => { const items = ds.filter((d: any) => d.framework === f).map((d: any) => { const resp: any = rmap.get(d.id) ?? null; const e = evaluate(d, ctx, resp);
      return { id: d.id, code: d.code, topic: d.topic, title: d.title, requirement: d.requirement, source: d.source, note: d.note, ...e, response: resp ? { text: resp.response, status: resp.status, by: nm[resp.updated_by] ?? '', at: resp.updated_at } : null }; });
    const counts = { complete: 0, partial: 0, missing: 0 } as Record<Status, number>; for (const i of items) counts[i.status as Status]++;
    return { framework: f, ...FRAMEWORKS[f], counts, total: items.length, disclosures: items }; });
  return { period: { id: pe.id, label: pe.label, start_date: pe.start_date, end_date: pe.end_date, status: pe.status }, periods: periods.map((p: any) => ({ id: p.id, label: p.label, status: p.status })), chosen, frameworks,
    note: 'Figures come from approved data only. "Complete" means Ertha Sphere has the information the disclosure asks for; it is not a statement that the report complies with the framework.' };
}

const fmtV = (v: Value) => `${v.label}: ${v.value === null ? 'n/a' : Number(v.value.toFixed(3)).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${v.unit}`;
export function frameworkReport(org: any, data: any, generatedBy: string): Report {
  const f = data.frameworks[0]; const st = (s: Status) => (s === 'complete' ? 'Complete' : s === 'partial' ? 'Partial' : 'Missing');
  const idx: Cell[][] = f.disclosures.map((d: any) => [d.code, d.title, st(d.status), d.values.map(fmtV).join('; ') || (d.source === 'narrative' ? 'Written answer' : ''), d.source === 'narrative' ? 'Written answer' : 'Approved data']);
  const answers: Cell[][] = f.disclosures.filter((d: any) => d.response?.text?.trim()).map((d: any) => [d.code, d.title, d.response.status === 'ready' ? 'Ready' : 'Draft', d.response.text]);
  const gaps: Cell[][] = f.disclosures.filter((d: any) => d.gaps.length).map((d: any) => [d.code, d.title, st(d.status), d.gaps.join(' ')]);
  const notDone = f.counts.partial + f.counts.missing;
  return { type: 'framework', title: `${f.name}: draft disclosure report`, org, period: data.period, generatedAt: new Date().toISOString(), generatedBy,
    draftBanner: `DRAFT for review. ${f.counts.complete} of ${f.total} disclosures have the information they ask for${notDone ? `; ${notDone} still need data or a written answer` : ''}. This draft does not state compliance with ${f.name}; check it against the full standard before publishing.`,
    sections: [
      { heading: 'About this report', text: [`Framework: ${f.name} (${f.edition}).`, 'Figures come from APPROVED records only. Draft and pending records are not included.', 'Disclosure wording is summarised. Read the full standard for every requirement before publishing.'] },
      { heading: 'Disclosure index', table: { head: ['Code', 'Disclosure', 'Status', 'Figures', 'Source'], rows: idx } },
      { heading: 'Written answers', ...(answers.length ? { table: { head: ['Code', 'Disclosure', 'Answer status', 'Answer'], rows: answers } } : { text: ['No written answers yet.'] }) },
      { heading: 'Gaps to close', ...(gaps.length ? { table: { head: ['Code', 'Disclosure', 'Status', 'What is missing'], rows: gaps } } : { text: ['No gaps found.'] }) },
    ] };
}

export async function frameworkRoute(m: string, p: string, url: URL, c: any, id: { id: string }, H: any): Promise<{ code?: number; body?: any; raw?: any } | null> {
  if (!p.startsWith('/api/frameworks')) return null; const { HttpErr, readBody } = H; const json = async () => { const b = await readBody(H.req, 1e6); return b.length ? JSON.parse(b.toString()) : {}; };
  const org = url.searchParams.get('org') ?? ''; if (!/^[0-9a-f-]{36}$/.test(org)) throw new HttpErr(400, 'org is required'); if (!(await c.query('select has_org($1) ok', [org])).rows[0].ok) throw new HttpErr(403, 'Not permitted');
  const manager = async () => { if (!(await c.query('select is_org_manager($1) ok', [org])).rows[0].ok) throw new HttpErr(403, 'Only a consultant or client administrator can do this'); };
  if (m === 'GET' && p === '/api/frameworks') { const on = new Set((await c.query('select framework from org_frameworks where org_id=$1 and active', [org])).rows.map((r: any) => r.framework));
    const n = Object.fromEntries((await c.query('select framework, count(*)::int n from framework_disclosures where active group by 1')).rows.map((r: any) => [r.framework, r.n]));
    return { body: Object.entries(FRAMEWORKS).map(([k, v]) => ({ framework: k, ...v, active: on.has(k), disclosures: n[k] ?? 0 })) }; }
  if (m === 'PUT' && p === '/api/frameworks') { const b = await json(); if (!FRAMEWORKS[b.framework]) throw new HttpErr(400, 'Unknown framework'); await manager();
    await c.query('insert into org_frameworks(org_id, framework, active) values ($1,$2,$3) on conflict (org_id, framework) do update set active = excluded.active, updated_at = now()', [org, b.framework, b.active !== false]); return { body: { ok: true } }; }
  const fw = url.searchParams.get('framework'); if (fw && !FRAMEWORKS[fw]) throw new HttpErr(400, 'Unknown framework');
  if (m === 'GET' && p === '/api/frameworks/disclosures') return { body: await disclosures(c, org, url.searchParams.get('period'), fw, H) };
  if (m === 'PUT' && p === '/api/frameworks/responses') { const b = await json(); await manager();
    if (!/^[0-9a-f-]{36}$/.test(String(b.period_id ?? '')) || !/^[0-9a-f-]{36}$/.test(String(b.disclosure_id ?? ''))) throw new HttpErr(400, 'period_id and disclosure_id are required');
    const text = String(b.response ?? ''); if (text.length > 20000) throw new HttpErr(400, 'The answer is too long (20,000 characters at most)'); const status = b.status === 'ready' ? 'ready' : 'draft';
    if (status === 'ready' && !text.trim()) throw new HttpErr(400, 'An empty answer cannot be marked ready');
    await c.query(`insert into disclosure_responses(org_id, period_id, disclosure_id, response, status) values ($1,$2,$3,$4,$5) on conflict (org_id, period_id, disclosure_id) do update set response = excluded.response, status = excluded.status`, [org, b.period_id, b.disclosure_id, text, status]);
    return { body: { ok: true } }; }
  if (m === 'GET' && p === '/api/frameworks/report') { if (!fw) throw new HttpErr(400, 'framework is required'); const per = url.searchParams.get('period'); if (!per) throw new HttpErr(400, 'period is required');
    const fmt = url.searchParams.get('format') ?? 'pdf'; if (!['pdf', 'xlsx', 'csv'].includes(fmt)) throw new HttpErr(400, 'format must be pdf, xlsx or csv');
    const o = (await c.query('select * from organisations where id=$1', [org])).rows[0]; const data = await disclosures(c, org, per, fw, H); const nm = await H.nameMap(c);
    const rep = frameworkReport(o, data, nm[id.id] ?? id.id); const base = `${fw}_draft_${String(o.name).replace(/[^\w]+/g, '_').slice(0, 30)}_${data.period!.label}`.replace(/[^\w-]+/g, '_');
    if (fmt === 'csv') return { raw: { type: 'text/csv', name: `${base}.csv`, data: renderCsv(rep) } }; if (fmt === 'xlsx') return { raw: { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', name: `${base}.xlsx`, data: await renderXlsx(rep) } };
    return { raw: { type: 'application/pdf', name: `${base}.pdf`, data: await renderPdf(rep) } }; }
  return null;
}
