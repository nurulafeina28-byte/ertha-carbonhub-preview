'use client';
// Step 4: reduction targets and initiatives. Progress from APPROVED emissions only; the path and the forecast are calculations and are labelled so.
import { useState } from 'react';
import { api, MANAGER_ROLES } from '@/lib/api'; import { useApp } from '@/components/Auth'; import { LineBox } from '@/components/Charts';
import { Btn, Card, Chip, Empty, ErrorBox, Field, Grid, Spinner, Stat, Table, Td, inp, useAsync, useFlash } from '@/components/ui';
const n3 = (v: any) => (v === null || v === undefined || v === '' ? '–' : (+v).toLocaleString('en-GB', { maximumFractionDigits: 3 }));
const n1 = (v: any) => (v === null || v === undefined ? '–' : (+v).toLocaleString('en-GB', { maximumFractionDigits: 1 }));
const SCOPES: [string, string][] = [['1+2', 'Scope 1 and 2'], ['1+2+3', 'Scope 1, 2 and 3'], ['1', 'Scope 1'], ['2', 'Scope 2'], ['3', 'Scope 3']];
const METRICS: [string, string][] = [['absolute', 'Absolute (tCO2e)'], ['per_employee', 'Intensity per employee'], ['per_revenue', 'Intensity per million revenue']];
const CATS: [string, string][] = [['energy_efficiency', 'Energy efficiency'], ['renewable_energy', 'Renewable energy'], ['fuel_switch', 'Fuel switch'], ['travel_commuting', 'Travel and commuting'], ['waste', 'Waste'], ['water', 'Water'], ['process', 'Process change'], ['other', 'Other']];
const IST: [string, string][] = [['idea', 'Idea'], ['planned', 'Planned'], ['in_progress', 'In progress'], ['completed', 'Completed'], ['cancelled', 'Cancelled']];
const TCHIP: Record<string, string> = { draft: 'draft', active: 'open', achieved: 'approved', retired: 'closed' };
const sel = (label: string, v: any, set: (x: string) => void, opts: [string, string][], blank?: string) => <select aria-label={label} className={inp} value={v ?? ''} onChange={(e) => set(e.target.value)}>{blank !== undefined && <option value="">{blank}</option>}{opts.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>;
export default function Page() {
  const { org, role } = useApp(); const fl = useFlash(); const can = MANAGER_ROLES.includes(role);
  const tg = useAsync(() => api('GET', `/api/targets?org=${org}`), [org]); const ins = useAsync(() => api('GET', `/api/initiatives?org=${org}`), [org]); const looks = useAsync(() => api('GET', `/api/lookups?org=${org}`), [org]);
  const [t, setT] = useState<any>({ scopes: '1+2', metric: 'absolute', scope2_basis: 'location', status: 'active' }); const [showT, setShowT] = useState(false);
  const [i, setI] = useState<any>({ category: 'energy_efficiency', status: 'planned' }); const [editI, setEditI] = useState(''); const [showI, setShowI] = useState(false);
  const reload = () => { tg.reload(); ins.reload(); };
  const saveT = () => fl.run(async () => { await api('POST', `/api/targets?org=${org}`, { ...t, target_year: Number(t.target_year), reduction_pct: Number(t.reduction_pct) }); setShowT(false); setT({ scopes: '1+2', metric: 'absolute', scope2_basis: 'location', status: 'active' }); reload(); }, 'Target saved.');
  const setStatus = (x: any, status: string) => fl.run(async () => { await api('PUT', `/api/targets/${x.id}?org=${org}`, { status }); reload(); }, 'Target updated.');
  const numOrNull = (v: any) => (v === '' || v === undefined || v === null ? null : Number(v));
  const saveI = () => fl.run(async () => { const b = { ...i, scope: numOrNull(i.scope), capex: numOrNull(i.capex), annual_cost_saving: numOrNull(i.annual_cost_saving), expected_reduction_t: numOrNull(i.expected_reduction_t), actual_reduction_t: numOrNull(i.actual_reduction_t), target_id: i.target_id || null, facility_id: i.facility_id || null };
    for (const k of ['id', 'org_id', 'target_name', 'facility_name', 'created_by', 'created_at', 'updated_at']) delete b[k];
    if (editI) await api('PUT', `/api/initiatives/${editI}?org=${org}`, b); else await api('POST', `/api/initiatives?org=${org}`, b); setShowI(false); setEditI(''); setI({ category: 'energy_efficiency', status: 'planned' }); reload(); }, 'Initiative saved.');
  const startEdit = (x: any) => { setEditI(x.id); setI({ ...x, start_date: x.start_date?.slice(0, 10) ?? '', end_date: x.end_date?.slice(0, 10) ?? '' }); setShowI(true); };
  const periods: any[] = tg.data?.periods ?? []; const targets: any[] = tg.data?.targets ?? []; const live = targets.filter((x) => x.status !== 'retired');
  return <><h1 className="mb-1 text-xl font-semibold">Targets and initiatives</h1>
    <p className="mb-3 text-xs text-sage">Set reduction targets against a base year and follow progress using approved emissions only. The straight-line path and the forecast are calculations, not measured results. Initiative savings are estimates until a measured reduction is recorded.</p>
    {(tg.error || ins.error) && <ErrorBox>{tg.error || ins.error}</ErrorBox>}{fl.node}
    {can && <div className="mb-3 flex gap-2"><Btn onClick={() => setShowT(!showT)}>{showT ? 'Close' : 'Set a target'}</Btn><Btn onClick={() => { setShowI(!showI); setEditI(''); setI({ category: 'energy_efficiency', status: 'planned' }); }}>{showI && !editI ? 'Close' : 'Add an initiative'}</Btn></div>}
    {showT && can && <Card title="New target"><div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))' }}>
      <Field label="Name"><input aria-label="Target name" className={inp} value={t.name ?? ''} onChange={(e) => setT({ ...t, name: e.target.value })} placeholder="e.g. Cut Scope 1 and 2 by 45%" /></Field>
      <Field label="Scopes covered">{sel('Target scopes', t.scopes, (v) => setT({ ...t, scopes: v }), SCOPES)}</Field>
      <Field label="Measure">{sel('Target measure', t.metric, (v) => setT({ ...t, metric: v }), METRICS)}</Field>
      <Field label="Scope 2 method">{sel('Target Scope 2 method', t.scope2_basis, (v) => setT({ ...t, scope2_basis: v }), [['location', 'Location-based'], ['market', 'Market-based']])}</Field>
      <Field label="Base year (reporting period)">{sel('Target base period', t.base_period_id, (v) => setT({ ...t, base_period_id: v }), periods.map((p) => [p.id, p.label]), 'Choose…')}</Field>
      <Field label="Target year"><input aria-label="Target year" type="number" className={inp} value={t.target_year ?? ''} onChange={(e) => setT({ ...t, target_year: e.target.value })} placeholder="2030" /></Field>
      <Field label="Reduction (%)"><input aria-label="Target reduction" type="number" min="0" max="100" step="any" className={inp} value={t.reduction_pct ?? ''} onChange={(e) => setT({ ...t, reduction_pct: e.target.value })} /></Field>
      <Field label="Status">{sel('Target status', t.status, (v) => setT({ ...t, status: v }), [['active', 'Active'], ['draft', 'Draft (can still change)']])}</Field>
      <Field label="Notes (optional)"><input aria-label="Target notes" className={inp} value={t.description ?? ''} onChange={(e) => setT({ ...t, description: e.target.value })} placeholder="e.g. method, approval by the board" /></Field></div>
      <p className="mt-2 text-xs text-sage">Once a target is active, its scopes, base year, target year and percentage are fixed. To change them, retire it and set a new one, so the history stays honest.</p>
      <div className="mt-3"><Btn kind="primary" onClick={saveT}>Save target</Btn></div></Card>}
    {tg.loading && !tg.data ? <Spinner /> : !targets.length ? <Card><Empty>No targets yet.{can ? ' Use "Set a target" to add one.' : ' Ask your consultant or administrator to set one.'}</Empty></Card>
      : targets.map((x: any) => { const g = x.progress; const fig = x.metric === 'absolute' ? n1 : n3; return <Card key={x.id} title={<span className="flex flex-wrap items-center gap-2">{x.name} <Chip s={TCHIP[x.status]} label={x.status} /></span>}
        actions={can ? <div className="flex gap-2">{x.status === 'draft' && <Btn onClick={() => setStatus(x, 'active')}>Activate</Btn>}{x.status === 'active' && <Btn onClick={() => setStatus(x, 'achieved')}>Mark achieved</Btn>}{x.status !== 'retired' && <Btn onClick={() => setStatus(x, 'retired')}>Retire</Btn>}</div> : null}>
        <p className="mb-3 text-sm">{x.reduction_pct}% lower {x.metric === 'absolute' ? '' : (x.metric === 'per_employee' ? 'per-employee ' : 'per-revenue ')}{SCOPES.find(([k]) => k === x.scopes)?.[1]} emissions{x.scopes.includes('2') ? ` (${x.scope2_basis}-based Scope 2)` : ''} by {x.target_year}, compared with {g.basePeriod ?? 'the base year'}.{x.description ? ` ${x.description}` : ''}</p>
        {g.state !== 'ok' ? <Empty>{g.notes.join(' ')}</Empty> : <>
          <Grid min={260}><Stat label={`Base year (${g.basePeriod})`} value={fig(g.baseValue)} sub={g.unit} /><Stat label={`Target (${x.target_year})`} value={fig(g.targetValue)} sub={g.unit} />
            {g.latest?.partial ? <Stat label={`${g.latest.period} so far, same months as ${g.basePeriod}`} value={g.latest.changePct === null ? '–' : g.latest.changePct === 0 ? 'No change' : `${n1(Math.abs(g.latest.changePct))}% ${g.latest.changePct < 0 ? 'lower' : 'higher'}`} sub={g.latest.changePct === null ? 'No fully approved month to compare yet' : g.latest.months} />
              : <Stat label={g.latest ? `Latest approved (${g.latest.period})` : 'Latest approved'} value={g.latest ? fig(g.latest.value) : '–'} sub={g.unit} />}
            <Stat label="Progress towards target" value={g.progressPct === null ? '–' : `${n1(g.progressPct)}%`} sub={g.onTrack === null ? (g.latest?.partial ? 'Needs approved months in both years' : 'Needs a later year') : g.onTrack ? 'On or ahead of the straight-line path' : 'Behind the straight-line path'} tone={g.onTrack === false ? 'warn' : undefined} />
            <Stat label="FORECAST for target year" value={g.forecast ? fig(g.forecast.value) : '–'} sub={g.forecast ? (g.forecast.meetsTarget ? 'Trend reaches the target (not measured)' : 'Trend misses the target (not measured)') : g.latest?.partial ? `Shown when ${g.latest.period} is complete` : 'Needs two approved years'} />
            <Stat label="Initiatives (estimate)" value={`${n3(g.initiatives.expected_reduction_t)} tCO2e`} sub={g.initiatives.coversGapPct !== null ? `Could cover ${n1(g.initiatives.coversGapPct)}% of the remaining gap` : `${g.initiatives.count} linked`} /></Grid>
          <LineBox title={`${x.name}: approved emissions, path and forecast (${g.unit})`} xKey="year" data={g.series} series={[{ key: 'actual', name: 'Approved emissions', color: '#0071e3' }, ...(g.latest?.partial && g.latest.estimate !== null ? [{ key: 'estimate', name: `ESTIMATE for ${g.latest.period} (same months compared)`, color: '#0071e3', dash: '3 3' }] : []), { key: 'path', name: 'Straight-line path to target', color: '#5aa9ff', dash: '6 4' }, ...(g.forecast ? [{ key: 'forecast', name: 'FORECAST (trend, not measured)', color: '#b45309', dash: '2 4' }] : [])]} />
          {!!g.notes.length && <ul className="mt-2 list-disc pl-5 text-xs text-sage">{g.notes.map((n: string, k: number) => <li key={k}>{n}</li>)}</ul>}</>}
      </Card>; })}
    {showI && can && <Card title={editI ? 'Change initiative' : 'New initiative'}><div className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(190px,1fr))' }}>
      <Field label="Name"><input aria-label="Initiative name" className={inp} value={i.name ?? ''} onChange={(e) => setI({ ...i, name: e.target.value })} placeholder="e.g. LED lighting retrofit" /></Field>
      <Field label="Type">{sel('Initiative type', i.category, (v) => setI({ ...i, category: v }), CATS)}</Field>
      <Field label="Scope it reduces">{sel('Initiative scope', i.scope ?? '', (v) => setI({ ...i, scope: v }), [['1', 'Scope 1'], ['2', 'Scope 2'], ['3', 'Scope 3']], 'Not set')}</Field>
      <Field label="Supports target">{sel('Initiative target', i.target_id ?? '', (v) => setI({ ...i, target_id: v }), live.map((x) => [x.id, x.name]), 'None')}</Field>
      <Field label="Facility">{sel('Initiative facility', i.facility_id ?? '', (v) => setI({ ...i, facility_id: v }), (looks.data?.facilities ?? []).map((f: any) => [f.id, f.name]), 'Whole organisation')}</Field>
      <Field label="Owner"><input aria-label="Initiative owner" className={inp} value={i.owner ?? ''} onChange={(e) => setI({ ...i, owner: e.target.value })} placeholder="Person or team" /></Field>
      <Field label="Status">{sel('Initiative status', i.status, (v) => setI({ ...i, status: v }), IST)}</Field>
      <Field label="Start date"><input aria-label="Initiative start" type="date" className={inp} value={i.start_date ?? ''} onChange={(e) => setI({ ...i, start_date: e.target.value })} /></Field>
      <Field label="End date"><input aria-label="Initiative end" type="date" className={inp} value={i.end_date ?? ''} onChange={(e) => setI({ ...i, end_date: e.target.value })} /></Field>
      <Field label="Investment (capex)"><input aria-label="Initiative capex" type="number" min="0" step="any" className={inp} value={i.capex ?? ''} onChange={(e) => setI({ ...i, capex: e.target.value })} /></Field>
      <Field label="Yearly cost saving"><input aria-label="Initiative saving" type="number" step="any" className={inp} value={i.annual_cost_saving ?? ''} onChange={(e) => setI({ ...i, annual_cost_saving: e.target.value })} /></Field>
      <Field label="Expected reduction (tCO2e per year, estimate)"><input aria-label="Initiative expected reduction" type="number" min="0" step="any" className={inp} value={i.expected_reduction_t ?? ''} onChange={(e) => setI({ ...i, expected_reduction_t: e.target.value })} /></Field>
      {i.status === 'completed' && <><Field label="Measured reduction (tCO2e)"><input aria-label="Initiative actual reduction" type="number" min="0" step="any" className={inp} value={i.actual_reduction_t ?? ''} onChange={(e) => setI({ ...i, actual_reduction_t: e.target.value })} /></Field>
        <Field label="How it was measured"><input aria-label="Initiative actual basis" className={inp} value={i.actual_basis ?? ''} onChange={(e) => setI({ ...i, actual_basis: e.target.value })} placeholder="e.g. TNB bills 6 months before and after" /></Field></>}
      <Field label="Description (optional)"><input aria-label="Initiative description" className={inp} value={i.description ?? ''} onChange={(e) => setI({ ...i, description: e.target.value })} /></Field></div>
      <div className="mt-3 flex gap-2"><Btn kind="primary" onClick={saveI}>Save initiative</Btn>{editI && <Btn onClick={() => { setShowI(false); setEditI(''); }}>Cancel</Btn>}</div></Card>}
    <Card title="Initiatives">{ins.loading && !ins.data ? <Spinner /> : !(ins.data ?? []).length ? <Empty>No initiatives yet.</Empty> :
      <Table head={['Initiative', 'Supports target', 'Scope', 'Owner', 'Status', 'Investment', 'Expected (estimate)', 'Measured reduction', 'End', '']}>{ins.data.map((x: any) => <tr key={x.id}>
        <Td><div className="font-medium">{x.name}</div><div className="text-xs text-sage">{CATS.find(([k]) => k === x.category)?.[1]}{x.facility_name ? ` · ${x.facility_name}` : ''}</div></Td><Td>{x.target_name ?? '–'}</Td><Td>{x.scope ? `Scope ${x.scope}` : '–'}</Td><Td>{x.owner ?? '–'}</Td>
        <Td><Chip s={x.status === 'completed' ? 'approved' : x.status === 'cancelled' ? 'closed' : x.status === 'in_progress' ? 'submitted' : 'draft'} label={IST.find(([k]) => k === x.status)?.[1]} /></Td><Td>{n3(x.capex)}</Td><Td>{x.expected_reduction_t === null ? '–' : `${n3(x.expected_reduction_t)} tCO2e/yr`}</Td>
        <Td>{x.actual_reduction_t === null ? '–' : <span title={x.actual_basis}>{n3(x.actual_reduction_t)} tCO2e</span>}</Td><Td>{x.end_date?.slice(0, 10) ?? '–'}</Td><Td>{can && <Btn onClick={() => startEdit(x)}>Edit</Btn>}</Td></tr>)}</Table>}
      <p className="mt-2 text-xs text-sage">Expected reductions are estimates and are never added to or taken from the inventory. A measured reduction (with how it was measured) feeds GRI 305-5 and SEDG E1.3, E1.4 and E1.6 on the Frameworks page.</p></Card></>;
}
