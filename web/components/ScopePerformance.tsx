'use client';
// Overall Scope 1 to 3 performance on the dashboard. Reads the /api/inventory result the dashboard already has.
// Official figures are approved records only. The person can choose to include provisional (draft and pending) figures; when they do,
// the section says so clearly. Scope 2 location-based is used in the totals; market-based is shown beside it and the two are never added together.
import { useEffect, useState } from 'react'; import { BarBox } from './Charts'; import { cx } from './ui';
const KEYS = ['scope1', 'scope2_location', 'scope2_market', 'scope3', 'total_location', 'total_market'] as const;
const COL = { scope1: '#0071e3', scope2_location: '#5aa9ff', scope3: '#a9d2ff' } as const;
const SER = [{ key: 'scope1', name: 'Scope 1', color: COL.scope1 }, { key: 'scope2_location', name: 'Scope 2 (location)', color: COL.scope2_location }, { key: 'scope3', name: 'Scope 3', color: COL.scope3 }];
const r3 = (o: any) => ({ ...o, scope1: +(+o.scope1).toFixed(3), scope2_location: +(+o.scope2_location).toFixed(3), scope3: +(+o.scope3).toFixed(3) });
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; const mon = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const n = (v: number) => (+v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const add = (a: any, b: any) => { const o: any = { ...a }; for (const k of KEYS) o[k] = (Number(a?.[k]) || 0) + (Number(b?.[k]) || 0); return o; };
// Sum two lists of rows keyed by `key` (month or period), keeping the order of `order` when given.
function merge(a: any[], b: any[], key: string, order?: string[]) { const m = new Map<string, any>(); for (const r of [...a, ...b]) m.set(r[key], add(m.get(r[key]) ?? { [key]: r[key] }, r));
  const rows = [...m.values()].map((r) => ({ ...r, [key]: r[key] })); return order ? order.map((k) => m.get(k)).filter(Boolean) : rows.sort((x, y) => String(x[key]).localeCompare(String(y[key]))); }

export function ScopePerformance({ d }: { d: any }) {
  const hasApproved = d.approved.total_location > 0, hasProv = d.provisional.total_location > 0;
  const [mode, setMode] = useState<'approved' | 'all'>(!hasApproved && hasProv ? 'all' : 'approved');
  useEffect(() => { if (!hasApproved && hasProv) setMode('all'); }, [hasApproved, hasProv]);
  const all = mode === 'all'; const tot = all ? add(d.approved, d.provisional) : d.approved;
  const order = d.byPeriod.map((p: any) => p.period);
  const periods = all ? merge(d.byPeriod, d.provisionalByPeriod ?? [], 'period', order) : d.byPeriod;
  const months = all ? merge(d.byMonth, d.provisionalByMonth ?? [], 'month') : d.byMonth;
  // Change: the latest two reporting periods that have figures.
  const withData = periods.filter((p: any) => p.total_location > 0); const cur = withData[withData.length - 1], prev = withData[withData.length - 2];
  const chg = (k: string) => { if (!cur || !prev || !(prev[k] > 0)) return null; return (100 * (cur[k] - prev[k])) / prev[k]; };
  const share = (k: string) => (tot.total_location > 0 ? (100 * tot[k]) / tot.total_location : 0);
  const Change = ({ k }: { k: string }) => { const c = chg(k); if (c === null) return <span className="text-sage">No earlier period to compare</span>;
    return <span className={c > 0 ? 'text-amber' : 'text-emerald-700'}>{c > 0 ? '▲' : c < 0 ? '▼' : '•'} {Math.abs(c).toFixed(1)}% {c > 0 ? 'higher' : c < 0 ? 'lower' : 'same'}, {cur.period} vs {prev.period}</span>; };
  const Tile = ({ label, k, sub, big }: { label: string; k: string; sub?: string; big?: boolean }) => <div className={cx('rounded-3xl p-5', big ? 'bg-forest text-white' : 'bg-white')}>
    <div className={cx('text-sm', big ? 'text-white/85' : 'text-charcoal')}>{label}</div>
    <div className={cx('mt-1 text-[26px] font-semibold leading-tight tracking-tight', big ? 'text-white' : 'text-navy')}>{n(tot[k])} <span className="text-sm font-normal">tCO2e</span></div>
    {sub && <div className={cx('mt-1 text-xs', big ? 'text-white/85' : 'text-sage')}>{sub}</div>}
    {!big && <div className="mt-1 text-xs text-sage">{share(k).toFixed(1)}% of total</div>}
    <div className={cx('mt-2 text-xs', big && '[&_span]:!text-white')}><Change k={k} /></div></div>;
  return <section aria-label="Scope 1 to 3 performance" className="mb-6 rounded-[28px] bg-mist p-6">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-medium text-navy">Overall performance, Scope 1 to 3</h2><p className="text-xs text-sage">All three scopes together for the filters above. Totals use Scope 2 location-based.</p></div>
      <div role="group" aria-label="Figures to show" className="inline-flex rounded-full bg-white p-1 text-sm">{([['approved', 'Approved only'], ['all', 'Approved + provisional']] as const).map(([k, l]) =>
        <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} className={cx('rounded-full px-4 py-1.5 font-medium transition-colors', mode === k ? 'bg-forest text-white' : 'text-charcoal hover:text-forest')}>{l}</button>)}</div></div>
    {all ? <p role="note" className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">Includes <b>provisional</b> figures from draft and pending records ({n(d.provisional.total_location)} tCO2e). These are estimates and are <b>not</b> part of the official inventory until a consultant approves them.</p>
      : !hasApproved && <p className="mb-4 rounded-2xl bg-white px-4 py-2 text-xs text-sage">No records are approved yet, so the official figures are zero.{hasProv ? ' Choose "Approved + provisional" to see the estimated figures.' : ''}</p>}
    <div className="mb-4 grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
      <Tile big label={all ? 'Total, Scope 1 to 3 (incl. provisional)' : 'Total, Scope 1 to 3 (approved)'} k="total_location" sub={`Market-based total: ${n(tot.total_market)} tCO2e`} />
      <Tile label="Scope 1, direct" k="scope1" sub="Fuel, vehicles, refrigerants" />
      <Tile label="Scope 2, purchased energy" k="scope2_location" sub={`Location-based · market-based ${n(tot.scope2_market)}`} />
      <Tile label="Scope 3, value chain" k="scope3" sub="Travel, commuting, waste, water and more" /></div>
    <div className="mb-4 rounded-3xl bg-white p-5"><div className="mb-2 text-sm text-charcoal">Share of total by scope</div>
      {tot.total_location > 0 ? <><div className="flex h-4 w-full overflow-hidden rounded-full bg-mist" aria-hidden="true">{SER.map((s) => <div key={s.key} style={{ width: `${share(s.key)}%`, background: s.color }} />)}</div>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-charcoal">{SER.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.name}: {share(s.key).toFixed(1)}%</li>)}</ul></>
        : <p className="text-xs text-sage">No figures to show.</p>}</div>
    <p className="mb-4 text-xs text-sage">The change compares the latest two reporting periods that have figures. If the latest period is not finished yet, it will look lower than a full year.</p>
    <div className="grid gap-5 [&>section]:mb-0 [&>section]:bg-white" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(340px,1fr))' }}>
      <BarBox title={`By reporting period (${all ? 'approved + provisional' : 'approved'}, tCO2e)`} data={periods.filter((p: any) => p.total_location > 0).map((p: any) => ({ ...r3(p), name: p.period }))} series={SER} stacked empty="No figures yet." />
      <BarBox title={`By month (${all ? 'approved + provisional' : 'approved'}, tCO2e)`} data={months.map((m: any) => ({ ...r3(m), name: mon(m.month) }))} series={SER} stacked tickInterval={months.length > 12 ? 2 : 0} empty="No figures yet." /></div>
  </section>;
}
