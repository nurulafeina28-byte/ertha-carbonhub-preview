'use client';
// Step 5: enterprise overview and automatic insights at the top of the dashboard. Read-only; insights are prompts to check, not conclusions.
import Link from 'next/link'; import { useState } from 'react'; import { api } from '@/lib/api';
import { Card, Chip, Empty, ErrorBox, Grid, Spinner, Stat, inp, useAsync } from './ui';
const n = (v: any, d = 2) => (v === null || v === undefined ? '–' : (+v).toLocaleString('en-GB', { maximumFractionDigits: d }));
export function Overview({ org }: { org: string }) {
  const [period, setPeriod] = useState(''); const [allIns, setAllIns] = useState(false); const ov = useAsync(() => api('GET', `/api/at-a-glance?org=${org}${period ? `&period=${period}` : ''}`), [org, period]);
  const ins = useAsync(() => api('GET', `/api/insights?org=${org}${period ? `&period=${period}` : ''}`), [org, period]); const o = ov.data;
  if (ov.loading && !o) return <Spinner />; if (ov.error) return <ErrorBox>{ov.error}</ErrorBox>; if (!o?.period) return null; const e = o.environment, w = o.workload;
  return <section aria-label="Overview" className="mb-6">
    <div className="mb-3 flex flex-wrap items-center gap-2"><h2 className="text-base font-semibold">At a glance: workload, targets and insights</h2><select aria-label="Overview period" className={inp + ' !w-auto'} value={period || o.period.id} onChange={(ev) => setPeriod(ev.target.value)}>{o.periods.map((p: any) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>{o.period.status === 'closed' && <Chip s="closed" label="Period closed" />}</div>
    <Grid min={280}>
      <Stat label="Energy used (approved)" value={e.energy_MWh === null ? '–' : `${n(e.energy_MWh, 1)} MWh`} sub={e.energy_MWh === null ? 'No approved energy data yet' : e.energyComplete ? 'Grid, solar and fuel energy' : 'Fuel energy (GJ) not reported yet'} tone={e.energy_MWh !== null && !e.energyComplete ? 'warn' : undefined} />
      <Stat label="Water withdrawn (approved)" value={e.water_withdrawn_m3 === null ? '–' : `${n(e.water_withdrawn_m3, 1)} m3`} sub={e.water_consumed_m3 === null ? '' : `${n(e.water_consumed_m3, 1)} m3 consumed`} />
      <Stat label="Waste generated (approved)" value={e.waste_generated_t === null ? '–' : `${n(e.waste_generated_t)} t`} sub={e.waste_diversion_pct === null ? '' : `${n(e.waste_diversion_pct, 1)}% diverted from disposal`} />
      <Stat label="Waiting for review" value={String(w.submitted)} sub={w.oldestPendingDays === null ? 'Nothing waiting' : `Oldest waiting ${w.oldestPendingDays} day(s)`} tone={w.oldestPendingDays !== null && w.oldestPendingDays > 14 ? 'warn' : undefined} />
      <Stat label="Drafts not submitted" value={String(w.draft)} sub={`${w.clarification} need clarification`} tone={w.clarification ? 'warn' : undefined} />
      <Stat label="Initiatives" value={String(o.initiatives.total)} sub={`${o.initiatives.completed} completed · ${n(o.initiatives.expected_reduction_t)} tCO2e/yr expected (estimate)`} /></Grid>
    <Grid min={320}>
      <Card title="Targets">{!o.targets.length ? <Empty>No active targets. <Link className="text-forest underline" href="/targets">Set one</Link>.</Empty> : <ul className="space-y-3">{o.targets.map((t: any) => <li key={t.id}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm"><Link className="font-medium text-forest underline" href="/targets">{t.name}</Link>{t.state !== 'ok' ? <Chip s="draft" label="Base year not measurable yet" /> : t.onTrack === null ? <Chip s="info" label="Needs a later year" /> : <Chip s={t.onTrack ? 'approved' : 'warning'} label={t.onTrack ? 'On track' : 'Behind path'} />}</div>
        <div className="mt-1 h-2 w-full rounded bg-mist" aria-hidden="true"><div className="h-2 rounded bg-forest" style={{ width: `${Math.max(0, Math.min(100, t.progressPct ?? 0))}%` }} /></div>
        <p className="mt-1 text-xs text-sage">{t.reduction_pct}% by {t.target_year}{t.progressPct !== null ? ` · ${n(t.progressPct, 1)}% of the way` : ''}{t.forecastMeets === null ? '' : t.forecastMeets ? ' · FORECAST: trend reaches it' : ' · FORECAST: trend misses it'}</p></li>)}</ul>}</Card>
      <Card title="Reporting frameworks">{!o.frameworks.length ? <Empty>No frameworks chosen. <Link className="text-forest underline" href="/frameworks">Choose them</Link>.</Empty> : <p className="text-sm">Reporting against {o.frameworks.join(', ')}. <Link className="text-forest underline" href="/frameworks">See which disclosures are complete</Link>.</p>}</Card></Grid>
    <Card title="Insights">{ins.loading && !ins.data ? <Spinner /> : ins.error ? <ErrorBox>{ins.error}</ErrorBox> : !ins.data.insights.length ? <Empty>Nothing unusual found for {o.period.label}.</Empty>
      : <ul className="divide-y divide-line">{(allIns ? ins.data.insights : [...ins.data.insights].sort((a: any, b: any) => (a.severity === 'warning' ? 0 : 1) - (b.severity === 'warning' ? 0 : 1)).slice(0, 4)).map((x: any, i: number) => <li key={i} className="flex flex-wrap items-start gap-3 py-2"><Chip s={x.severity === 'warning' ? 'warning' : 'info'} label={x.severity === 'warning' ? 'Check' : 'Note'} />
        <div className="min-w-0 flex-1"><div className="text-sm font-medium">{x.title}</div><div className="text-xs text-sage">{x.detail}</div></div>{x.link && <Link className="text-xs text-forest underline" href={x.link}>Open</Link>}</li>)}</ul>}
      {ins.data && ins.data.insights.length > 4 && <button type="button" onClick={() => setAllIns(!allIns)} className="mt-2 text-xs font-medium text-forest hover:underline">{allIns ? 'Show fewer' : `Show all ${ins.data.insights.length} insights`}</button>}
      {ins.data && <p className="mt-2 text-xs text-sage">{ins.data.method}</p>}</Card>
  </section>;
}
