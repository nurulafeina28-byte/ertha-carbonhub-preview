'use client';
// Main dashboard, laid out after the client's own Excel "Carbon Emission Dashboard": four headline cards, then yearly, monthly,
// by category, by scope, and a breakdown by activity for each category the organisation actually records. Nothing is specific to one
// company: the cards are by scope (every company has them) and the breakdowns appear only for categories with data.
// Official figures are approved records; with "Approved + provisional" the draft and pending records are added and the page says so.
import { BarBox, DonutBox, HBarBox, LineBox } from './Charts'; import { cx } from './ui'; import { activityLabel, categoryLabel } from '@/lib/labels';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const n = (v: number, d = 2) => (+v).toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
const whole = (v: number) => Math.round(+v).toLocaleString('en-GB');
type Mode = 'approved' | 'all';
const val = (o: any, k: string, mode: Mode) => (Number(o?.[`approved_${k}`]) || 0) + (mode === 'all' ? Number(o?.[`provisional_${k}`]) || 0 : 0);
const pick = (o: any, mode: Mode) => (Number(o?.approved) || 0) + (mode === 'all' ? Number(o?.provisional) || 0 : 0);

function Card4({ icon, label, value, unit, sub }: { icon: string; label: string; value: string; unit: string; sub?: React.ReactNode }) {
  return <div className="flex items-center gap-4 rounded-[28px] bg-mist p-5">
    <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-forest text-white"><svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={icon} /></svg></span>
    <div className="min-w-0"><div className="text-sm text-charcoal">{label}</div><div className="text-[1.5rem] font-semibold leading-tight tracking-tight text-navy">{value} <span className="text-sm font-normal text-sage">{unit}</span></div>{sub && <div className="mt-0.5 text-xs text-sage">{sub}</div>}</div></div>;
}
const ICON = { leaf: 'M5 19c8 0 14-6 14-14C11 5 5 11 5 19Zm0 0 7-7', bolt: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z', s1: 'M12 3c3 4 5 6.5 5 9.5a5 5 0 0 1-10 0C7 9.5 9 7 12 3Z', chain: 'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01' };

export function DashboardMain({ d, all, mode, periodLabel }: { d: any; all: any; mode: Mode; periodLabel: string }) {
  const both = mode === 'all'; const act: any[] = d.byActivity ?? [];
  const total = d.approved.total_location + (both ? d.provisional.total_location : 0);
  const totalMkt = d.approved.total_market + (both ? d.provisional.total_market : 0);
  const recs = both ? d.recordCounts?.total ?? 0 : d.recordCounts?.approved ?? 0;
  // Yearly and monthly totals (Scope 2 location-based).
  const prov = (list: any[], key: string, id: string) => list?.find((x: any) => x[key] === id);
  const yearly = (all.byPeriod as any[]).map((p) => ({ name: p.period, value: +(p.total_location + (both ? prov(all.provisionalByPeriod, 'period_id', p.period_id)?.total_location ?? 0 : 0)).toFixed(2) })).filter((p) => p.value > 0);
  const monthKeys = [...new Set([...(d.byMonth ?? []).map((m: any) => m.month), ...(both ? (d.provisionalByMonth ?? []).map((m: any) => m.month) : [])])].sort();
  const mt = (m: any) => (m ? (m.scope1 || 0) + (m.scope2_location || 0) + (m.scope3 || 0) : 0);
  const monthly = monthKeys.map((k) => ({ name: `${MON[Number(k.slice(5, 7)) - 1]}${monthKeys.some((x) => x.slice(0, 4) !== k.slice(0, 4)) ? ' ' + k.slice(2, 4) : ''}`, value: +(mt(d.byMonth.find((m: any) => m.month === k)) + (both ? mt((d.provisionalByMonth ?? []).find((m: any) => m.month === k)) : 0)).toFixed(2) }));
  // By category (all scopes; Scope 2 location-based), largest first.
  const cats = new Map<string, number>(); for (const a of act) { const k = `${a.scope}|${a.category}`; cats.set(k, (cats.get(k) ?? 0) + val(a, 'tCO2e', mode)); }
  const byCat = [...cats].map(([k, v]) => { const [s, c] = k.split('|'); return { name: Number(s) === 3 ? `${categoryLabel(3, c)} (Cat ${c.replace('cat', '')})` : `${categoryLabel(Number(s), c)} (Scope ${s})`, value: +v.toFixed(3) }; }).filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
  const scopeT = (s: 1 | 2 | 3) => (s === 1 ? d.approved.scope1 + (both ? d.provisional.scope1 : 0) : s === 2 ? d.approved.scope2_location + (both ? d.provisional.scope2_location : 0) : d.approved.scope3 + (both ? d.provisional.scope3 : 0));
  const s1None = (d.completeness?.[1]?.total ?? 0) === 0;
  // One breakdown per category with records, largest category first; kgCO2e when the category is under 0.1 t so small values stay readable.
  const groups = new Map<string, any[]>(); for (const a of act) { const k = `${a.scope}|${a.category}`; groups.set(k, [...(groups.get(k) ?? []), a]); }
  const COLORS = ['#0071e3', '#5aa9ff', '#7cc0ff'];
  const breakdowns = [...groups].map(([k, list]) => { const [sc, c] = k.split('|'); const tot = list.reduce((x, a) => x + val(a, 'tCO2e', mode), 0); const kg = tot > 0 && tot < 0.1;
    return { key: k, tot, title: `${Number(sc) === 3 ? `${categoryLabel(3, c)} (Cat ${c.replace('cat', '')})` : `${categoryLabel(Number(sc), c)} (Scope ${sc})`}, by activity`, unit: kg ? 'kgCO2e' : 'tCO2e', decimals: kg ? 2 : 2,
      data: list.map((a) => ({ name: activityLabel(a.activity), code: a.activity, value: +(val(a, 'tCO2e', mode) * (kg ? 1000 : 1)).toFixed(kg ? 2 : 3) })).sort((a, b) => b.value - a.value) }; })
    .filter((b) => b.tot > 0 && b.data.length > 1).sort((a, b) => b.tot - a.tot);
  // Columns chosen so the last row is always full (the last chart widens to fill any space left over).
  const bN = breakdowns.length, bCols = bN % 3 === 0 ? 3 : bN % 2 === 0 ? 2 : 3, bRem = bN % bCols, bSpan = bRem ? bCols - bRem + 1 : 1;
  const tag = both ? 'approved + provisional' : 'approved';
  return <section aria-label="Carbon emission dashboard" className="mb-6">
    <div className="mb-5 grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }}>
      <Card4 icon={ICON.leaf} label="Total emissions" value={n(total)} unit="tCO2e" sub={<>{periodLabel} · {whole(recs)} {both ? 'records' : 'approved records'}{both ? ` (${d.recordCounts?.approved ?? 0} approved)` : ''} · market-based {n(totalMkt)}</>} />
      <Card4 icon={ICON.s1} label="Scope 1, direct" value={s1None ? 'No data yet' : n(scopeT(1))} unit={s1None ? '' : 'tCO2e'} sub="Fuel, vehicles, refrigerants" />
      <Card4 icon={ICON.bolt} label="Scope 2, purchased energy" value={n(scopeT(2))} unit="tCO2e" sub={`Location-based · market-based ${n(d.approved.scope2_market + (both ? d.provisional.scope2_market : 0))}`} />
      <Card4 icon={ICON.chain} label="Scope 3, value chain" value={n(scopeT(3))} unit="tCO2e" sub="Travel, commuting, waste, purchases and more" /></div>
    <div className="grid gap-5 [&>section]:mb-0 [&>div>section]:mb-0 [&>div>section]:h-full" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
      <BarBox title={`Yearly emissions (tCO2e, ${tag})`} data={yearly} labels="t" empty="No figures yet." />
      <div className="lg:col-span-2"><LineBox title={`Monthly emissions, ${periodLabel} (tCO2e)`} data={monthly} series={[{ key: 'value', name: 'tCO2e', color: '#0071e3' }]} labels="t" empty="No figures for these filters." /></div></div>
    <div className="mt-5 grid gap-5 [&>section]:mb-0 [&>div>section]:mb-0 [&>div>section]:h-full" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
      <div className="lg:col-span-2"><HBarBox title={`Emissions by category (${tag})`} unit="tCO2e" labelWidth={230} minHeight={370} data={byCat} empty="No figures for these filters." /></div>
      <DonutBox title="Emissions by scope (tCO2e)" unit="tCO2e" data={[{ name: 'Scope 1, direct', value: +scopeT(1).toFixed(3), color: '#0071e3', note: s1None ? 'No data yet' : '0' }, { name: 'Scope 2, electricity (location)', value: +scopeT(2).toFixed(3), color: '#5aa9ff' }, { name: 'Scope 3, value chain', value: +scopeT(3).toFixed(3), color: '#a9d2ff' }]} /></div>
    <div className={cx('mt-5 grid gap-5 [&>div>section]:mb-0 [&>div>section]:h-full', bCols === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2')}>
      {breakdowns.map((b, i) => <div key={b.key} className={cx(i === breakdowns.length - 1 && bSpan === 2 && 'lg:col-span-2', i === breakdowns.length - 1 && bSpan === 3 && 'lg:col-span-3')}><HBarBox minHeight={Math.max(...breakdowns.map((x) => x.data.length)) * 38 + 30} title={b.title} unit={b.unit} decimals={b.decimals} color={COLORS[i % 3]} data={b.data} /></div>)}</div>
    {breakdowns.length === 0 && <p className="mt-3 text-xs text-sage">Breakdowns by activity appear here for each category that has two or more kinds of activity recorded.</p>}
    <p className={cx('mt-3 text-xs text-sage')}>Totals use Scope 2 location-based; market-based is shown separately and never added. {both ? 'Provisional figures (draft and pending) are estimates until a consultant approves them.' : 'Only approved records are counted.'}</p>
  </section>;
}
