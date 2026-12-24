'use client';
import { useEffect, useState } from 'react'; import { api, FUEL } from '@/lib/api'; import { Btn, Card, Field, inp } from './ui'; import { activityLabel } from '@/lib/labels';
const S1C: [string, string][] = [['stationary', 'Scope 1: Stationary combustion'], ['mobile', 'Scope 1: Mobile combustion'], ['fugitive', 'Scope 1: Fugitive (refrigerants)']];
const S2C: [string, string][] = [['electricity', 'Scope 2: Purchased electricity'], ['steam', 'Scope 2: Steam'], ['heating', 'Scope 2: Heating'], ['cooling', 'Scope 2: Cooling']];
const S3N = ['Purchased goods and services', 'Capital goods', 'Fuel- and energy-related activities', 'Upstream transportation', 'Waste generated in operations', 'Business travel', 'Employee commuting', 'Upstream leased assets', 'Downstream transportation', 'Processing of sold products', 'Use of sold products', 'End-of-life of sold products', 'Downstream leased assets', 'Franchises', 'Investments'];
const S3C: [string, string][] = S3N.map((n, i) => [`cat${i + 1}`, `Scope 3: Cat ${i + 1} ${n}`]);
// Categories follow the chosen scope, so one dashboard can show any scope and category.
const CATS = (scope?: string): [string, string][] => (scope === '1' ? S1C : scope === '2' ? S2C : scope === '3' ? S3C : scope === '0' ? [] : [...S1C, ...S2C, ...S3C]);
const STATUSES = ['draft', 'submitted', 'under_review', 'clarification_required', 'approved', 'rejected'];
// The reporting year the dashboard opens on: the period that contains today, otherwise the most recent one that has started.
export const currentPeriod = (periods: any[]) => { const t = new Date().toISOString().slice(0, 10); const started = periods.filter((p) => String(p.start_date).slice(0, 10) <= t).sort((a, b) => String(b.start_date).localeCompare(String(a.start_date)));
  return periods.find((p) => String(p.start_date).slice(0, 10) <= t && t <= String(p.end_date).slice(0, 10)) ?? started[0] ?? periods[0]; };
export function Filters({ org, onApply, status, months, flags, scope, defaultPeriod, preset }: { org: string; onApply: (f: Record<string, string>) => void; status?: boolean; months?: boolean; flags?: boolean; scope?: boolean; defaultPeriod?: boolean; preset?: Record<string, string> | null }) {
  const [look, setLook] = useState<any>({ facilities: [], departments: [], periods: [] }); const [f, setF] = useState<Record<string, string>>({}); const [flagInfo, setFlagInfo] = useState<any>({});
  // preset: filters chosen by the page (the dashboard opens on one reporting year); shown here and restored by Clear.
  useEffect(() => { if (preset) setF(preset); }, [JSON.stringify(preset)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setF(preset ?? {}); api('GET', `/api/lookups?org=${org}`).then(setLook).catch(() => {}); if (flags) api('GET', '/api/quality/flags').then(setFlagInfo).catch(() => {}); }, [org, flags]); const set = (k: string) => (e: any) => setF(k === 'scope' ? { ...f, scope: e.target.value, category: '' } : { ...f, [k]: e.target.value });
  const Sel = (k: string, label: string, opts: [string, string][]) => <Field label={label}><select aria-label={label} className={inp} value={f[k] ?? ''} onChange={set(k)}><option value="">{k === 'period' && defaultPeriod ? 'All periods (added together)' : 'All'}</option>{opts.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></Field>;
  return <Card><div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))' }}>{scope && Sel('scope', 'Scope', [['1', 'Scope 1'], ['2', 'Scope 2'], ['3', 'Scope 3'], ['0', 'ESG data']])}{Sel('period', 'Reporting period', look.periods.map((p: any) => [p.id, p.label]))}{Sel('facility', 'Facility', look.facilities.map((p: any) => [p.id, p.name]))}{Sel('department', 'Department', look.departments.map((p: any) => [p.id, p.name]))}
    {Sel('category', 'Category', CATS(f.scope))}{(look.activities?.length ?? 0) > 0
      // Activities this organisation actually has records for, in plain words, narrowed by the chosen scope and category.
      ? Sel('fuel', 'Activity', [...new Map((look.activities as any[]).filter((a) => (!f.scope || String(a.scope) === f.scope) && (!f.category || a.category === f.category)).map((a) => [a.fuel_type, activityLabel(a.fuel_type)] as [string, string]))].sort((a, b) => a[1].localeCompare(b[1])))
      : Sel('fuel', 'Fuel / refrigerant', [...new Set(Object.values(FUEL).flat().map((x) => x[0]))].map((x) => [x, x]))}
    {status && Sel('status', 'Status', STATUSES.map((x) => [x, x.replace(/_/g, ' ')]))}{flags && Sel('flag', 'Data quality flag', Object.entries(flagInfo).map(([k, v]: any) => [k, v.title]))}
    {months && <><Field label="From month"><input aria-label="From month" type="month" className={inp} value={f.from ?? ''} onChange={set('from')} /></Field><Field label="To month"><input aria-label="To month" type="month" className={inp} value={f.to ?? ''} onChange={set('to')} /></Field></>}</div>
    <div className="mt-3 flex gap-2"><Btn kind="primary" onClick={() => onApply(f)}>Apply filters</Btn><Btn onClick={() => { const p: Record<string, string> = defaultPeriod && preset?.period ? { period: preset.period } : {}; setF(p); onApply(p); }}>Clear</Btn></div></Card>;
}
