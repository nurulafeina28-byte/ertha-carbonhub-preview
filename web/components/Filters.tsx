'use client';
import { useEffect, useState } from 'react'; import { api, FUEL } from '@/lib/api'; import { Btn, Card, Field, inp } from './ui';
const STATUSES = ['draft', 'submitted', 'under_review', 'clarification_required', 'approved', 'rejected'];
export function Filters({ org, onApply, status, months, flags, scope }: { org: string; onApply: (f: Record<string, string>) => void; status?: boolean; months?: boolean; flags?: boolean; scope?: boolean }) {
  const [look, setLook] = useState<any>({ facilities: [], departments: [], periods: [] }); const [f, setF] = useState<Record<string, string>>({}); const [flagInfo, setFlagInfo] = useState<any>({});
  useEffect(() => { setF({}); api('GET', `/api/lookups?org=${org}`).then(setLook).catch(() => {}); if (flags) api('GET', '/api/quality/flags').then(setFlagInfo).catch(() => {}); }, [org, flags]); const set = (k: string) => (e: any) => setF({ ...f, [k]: e.target.value });
  const Sel = (k: string, label: string, opts: [string, string][]) => <Field label={label}><select aria-label={label} className={inp} value={f[k] ?? ''} onChange={set(k)}><option value="">All</option>{opts.map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></Field>;
  return <Card><div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))' }}>{scope && Sel('scope', 'Scope', [['1', 'Scope 1'], ['2', 'Scope 2'], ['3', 'Scope 3'], ['0', 'ESG data']])}{Sel('period', 'Reporting period', look.periods.map((p: any) => [p.id, p.label]))}{Sel('facility', 'Facility', look.facilities.map((p: any) => [p.id, p.name]))}{Sel('department', 'Department', look.departments.map((p: any) => [p.id, p.name]))}
    {Sel('category', 'Category', [['stationary', 'Stationary'], ['mobile', 'Mobile'], ['fugitive', 'Fugitive']])}{Sel('fuel', 'Fuel / refrigerant', [...new Set(Object.values(FUEL).flat().map((x) => x[0]))].map((x) => [x, x]))}
    {status && Sel('status', 'Status', STATUSES.map((x) => [x, x.replace(/_/g, ' ')]))}{flags && Sel('flag', 'Data quality flag', Object.entries(flagInfo).map(([k, v]: any) => [k, v.title]))}
    {months && <><Field label="From month"><input aria-label="From month" type="month" className={inp} value={f.from ?? ''} onChange={set('from')} /></Field><Field label="To month"><input aria-label="To month" type="month" className={inp} value={f.to ?? ''} onChange={set('to')} /></Field></>}</div>
    <div className="mt-3 flex gap-2"><Btn kind="primary" onClick={() => onApply(f)}>Apply filters</Btn><Btn onClick={() => { setF({}); onApply({}); }}>Clear</Btn></div></Card>;
}
