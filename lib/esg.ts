// Step 2: ESG data (energy, water, waste, people, training, safety, diversity, governance, community).
// ESG entries are activity_records with scope 0, so entry, evidence, submit, review, approval, reopen and audit use the existing endpoints.
// This module adds the indicator settings and the ESG summary. Derived figures use standard published formulas only; no values are assumed.
import { convert } from './engine/calc.ts';

export const AREAS = ['energy', 'water', 'waste', 'people', 'training', 'safety', 'diversity', 'governance', 'community'] as const;
export const AREA_LABEL: Record<string, string> = { energy: 'Energy', water: 'Water', waste: 'Waste', people: 'People', training: 'Training', safety: 'Health and safety', diversity: 'Diversity', governance: 'Governance', community: 'Community' };
const PROV = ['draft', 'submitted', 'under_review', 'clarification_required'];
const ym = (d: string) => String(d).slice(0, 7);

// Months of a period that have passed (up to `now`), as YYYY-MM.
export function periodMonths(start: string, end: string, now = new Date().toISOString().slice(0, 7)): string[] {
  const out: string[] = []; for (let d = new Date(ym(start) + '-01T00:00:00Z'); d.toISOString().slice(0, 10) <= String(end).slice(0, 10) && d.toISOString().slice(0, 7) <= now; d.setUTCMonth(d.getUTCMonth() + 1)) out.push(d.toISOString().slice(0, 7));
  return out;
}

// Ratios from approved totals. Each returns null when its inputs are missing, so nothing is shown as zero by accident.
export function derived(t: Record<string, number | undefined>) {
  const has = (...k: string[]) => k.every((x) => t[x] !== undefined); const sum = (...k: string[]) => k.reduce((a, x) => a + (t[x] ?? 0), 0); const anyOf = (...k: string[]) => k.some((x) => t[x] !== undefined);
  const r = (n: number) => Math.round(n * 1e6) / 1e6;
  const withdrawn = anyOf('WA-WITHDRAW-THIRD', 'WA-WITHDRAW-GROUND', 'WA-WITHDRAW-SURFACE', 'WA-RAINWATER') ? sum('WA-WITHDRAW-THIRD', 'WA-WITHDRAW-GROUND', 'WA-WITHDRAW-SURFACE', 'WA-RAINWATER') : null;
  const generated = anyOf('WS-SCHEDULED', 'WS-GENERAL') ? sum('WS-SCHEDULED', 'WS-GENERAL') : null; const diverted = anyOf('WS-RECYCLED', 'WS-COMPOSTED') ? sum('WS-RECYCLED', 'WS-COMPOSTED') : null;
  const hours = t['SA-HOURS-WORKED'], head = t['PE-HEADCOUNT'];
  return {
    water_withdrawn_m3: withdrawn === null ? null : r(withdrawn),
    water_consumed_m3: withdrawn !== null && has('WA-DISCHARGE') ? r(withdrawn - t['WA-DISCHARGE']!) : null,              // GRI 303-5: withdrawal minus discharge
    waste_generated_t: generated === null ? null : r(generated),
    waste_diverted_t: diverted === null ? null : r(diverted),
    waste_diversion_pct: generated && diverted !== null ? r((diverted / generated) * 100) : null,
    ltifr_per_million_hours: hours && has('SA-LTI') ? r((t['SA-LTI']! * 1e6) / hours) : null,                              // lost-time injuries x 1,000,000 / hours worked
    recordable_rate_per_million_hours: hours && has('SA-RECORDABLE') ? r((t['SA-RECORDABLE']! * 1e6) / hours) : null,
    female_employees_pct: head && has('PE-FEMALE') ? r((t['PE-FEMALE']! / head) * 100) : null,
    turnover_pct: head && has('PE-LEAVERS') ? r((t['PE-LEAVERS']! / head) * 100) : null,
    training_hours_per_employee: head && has('TR-HOURS') ? r(t['TR-HOURS']! / head) : null,
  };
}

export async function esgRoute(m: string, p: string, url: URL, c: any, H: any): Promise<{ code?: number; body?: any } | null> {
  const { HttpErr, readBody } = H; const json = async () => { const b = await readBody(H.req, 1e6); return b.length ? JSON.parse(b.toString()) : {}; };
  if (!p.startsWith('/api/esg/')) return null; const org = url.searchParams.get('org') ?? ''; if (!/^[0-9a-f-]{36}$/.test(org)) throw new HttpErr(400, 'org is required');
  if (!(await c.query('select has_org($1) ok', [org])).rows[0].ok) throw new HttpErr(403, 'Not permitted');
  if (m === 'GET' && p === '/api/esg/metrics') return { body: (await c.query(`select m.id, m.code, m.pillar, m.area, m.name, m.unit, m.frequency, m.gri_ref, m.description, coalesce(o.active, false) enabled
    from esg_metrics m left join org_esg_metrics o on o.metric_id = m.id and o.org_id = $1 where m.active order by m.sort, m.code`, [org])).rows };
  if (m === 'PUT' && p === '/api/esg/metrics') { const b = await json(); if (!/^[0-9a-f-]{36}$/.test(String(b.metric_id ?? ''))) throw new HttpErr(400, 'metric_id is required');
    if (!(await c.query('select is_org_manager($1) ok', [org])).rows[0].ok) throw new HttpErr(403, 'Only a consultant or client administrator can choose indicators');
    await c.query('insert into org_esg_metrics(org_id, metric_id, active) values ($1,$2,$3) on conflict (org_id, metric_id) do update set active = excluded.active, updated_at = now()', [org, b.metric_id, b.active !== false]); return { body: { ok: true } }; }
  if (m === 'GET' && p === '/api/esg/summary') return { body: await esgSummary(c, org, url.searchParams.get('period'), H) };
  return null;
}

// ESG summary for one client and period (latest period when none is given). Also used by the framework disclosures (step 3).
export async function esgSummary(c: any, org: string, period: string | null, H: any) {
  {
    const periods = (await c.query('select id, label, start_date, end_date, status from reporting_periods where org_id=$1 order by start_date desc', [org])).rows;
    const pid = period || periods[0]?.id; const pe = periods.find((x: any) => x.id === pid); if (!pe) return { period: null, periods, areas: [], derived: derived({}), totals: {}, gridElectricity_kWh: null };
    const metrics = (await c.query(`select m.* from esg_metrics m join org_esg_metrics o on o.metric_id = m.id and o.org_id = $1 and o.active where m.active order by m.sort, m.code`, [org])).rows;
    const rows = (await H.recordRows(c, org, { period: pe.id, scope: '0' })).filter((r: any) => r.status !== 'rejected'); const months = periodMonths(pe.start_date, pe.end_date);
    const totals: Record<string, number> = {};
    const out = metrics.map((mt: any) => { const rs = rows.filter((r: any) => r.fuel_type === mt.code); const ap = rs.filter((r: any) => r.status === 'approved'), pv = rs.filter((r: any) => PROV.includes(r.status));
      const sumOf = (a: any[]) => Math.round(a.reduce((s, r) => s + Number(r.quantity), 0) * 1e6) / 1e6; const byMonth: Record<string, number> = {}; for (const r of ap) byMonth[ym(r.reporting_month)] = (byMonth[ym(r.reporting_month)] ?? 0) + Number(r.quantity);
      // Percentages and headcounts are not added up across facilities or months: the latest approved value is used.
      const level = mt.unit === '%' || mt.code === 'PE-HEADCOUNT' || mt.code === 'PE-FEMALE'; const latest = [...ap].sort((a: any, b: any) => String(b.reporting_month).localeCompare(String(a.reporting_month)))[0];
      const approved = ap.length ? (level ? Number(latest.quantity) : sumOf(ap)) : null; if (approved !== null) totals[mt.code] = approved;
      const expected = mt.frequency === 'annual' ? 1 : months.length; const have = new Set(rs.map((r: any) => ym(r.reporting_month))).size;
      return { code: mt.code, area: mt.area, name: mt.name, unit: mt.unit, frequency: mt.frequency, gri_ref: mt.gri_ref, approved, provisional: pv.length ? (level ? null : sumOf(pv)) : null, entries: rs.length, approvedEntries: ap.length,
        monthsWithData: Math.min(have, expected), monthsExpected: expected, completenessPct: expected ? Math.round((Math.min(have, expected) / expected) * 100) : null, byMonth }; });
    const grid = (await c.query(`select quantity, unit from approved_emissions where org_id=$1 and period_id=$2 and scope=2 and category='electricity'`, [org, pe.id])).rows;
    let kwh: number | null = null; for (const g of grid) { try { kwh = (kwh ?? 0) + convert(Number(g.quantity), g.unit, 'kWh'); } catch { /* non-energy unit: not counted */ } }
    return { period: pe, periods, months, areas: AREAS.map((a) => ({ area: a, label: AREA_LABEL[a], metrics: out.filter((x: any) => x.area === a) })).filter((a) => a.metrics.length), derived: derived(totals), totals, metrics: out,
      gridElectricity_kWh: kwh === null ? null : Math.round(kwh * 1e6) / 1e6, note: 'Figures are approved data unless marked provisional. Grid electricity comes from approved Scope 2 records, so it is not entered twice. Ratios use only approved values.' }; }
}
