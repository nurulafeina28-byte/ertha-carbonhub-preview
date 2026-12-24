'use client';
// Main dashboard, laid out after the client's own Excel "Carbon Emission Dashboard": four headline cards, then yearly, monthly,
// by category, by scope, and breakdowns for employee commuting, business travel and waste. Everything follows the filters above.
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
const ICON = { leaf: 'M5 19c8 0 14-6 14-14C11 5 5 11 5 19Zm0 0 7-7', bolt: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z', bin: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01' };

export function DashboardMain({ d, all, mode, periodLabel }: { d: any; all: any; mode: Mode; periodLabel: string }) {
  const both = mode === 'all'; const act: any[] = d.byActivity ?? [];
  const total = d.approved.total_location + (both ? d.provisional.total_location : 0);
  const totalMkt = d.approved.total_market + (both ? d.provisional.total_market : 0);
  const kWh = pick(d.electricity_kWh, mode), wasteKg = pick(d.waste_kg, mode);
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
  const breakdown = (cat: string, scale = 1) => act.filter((a) => a.scope === 3 && a.category === cat).map((a) => ({ name: activityLabel(a.activity), code: a.activity, value: +(val(a, 'tCO2e', mode) * scale).toFixed(scale > 1 ? 2 : 3) })).sort((a, b) => b.value - a.value);
  const tag = both ? 'approved + provisional' : 'approved';
  return <section aria-label="Carbon emission dashboard" className="mb-6">
    <div className="mb-5 grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(220px,1fr))' }}>
      <Card4 icon={ICON.leaf} label="Total emissions" value={n(total)} unit="tCO2e" sub={<>{periodLabel} · {tag} · market-based {n(totalMkt)}</>} />
      <Card4 icon={ICON.bolt} label="Electricity used" value={whole(kWh)} unit="kWh" sub="Purchased electricity (Scope 2)" />
      <Card4 icon={ICON.bin} label="Waste generated" value={whole(wasteKg)} unit="kg" sub="Waste records (Scope 3, Category 5)" />
      <Card4 icon={ICON.list} label="Total records" value={whole(recs)} unit="" sub={both ? `${d.recordCounts?.approved ?? 0} approved, ${d.recordCounts?.provisional ?? 0} not yet approved` : 'Approved records'} /></div>
    <div className="grid gap-5 [&>section]:mb-0" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
      <BarBox title={`Yearly emissions (tCO2e, ${tag})`} data={yearly} labels="t" empty="No figures yet." />
      <div className="lg:col-span-2"><LineBox title={`Monthly emissions, ${periodLabel} (tCO2e)`} data={monthly} series={[{ key: 'value', name: 'tCO2e', color: '#0071e3' }]} labels="t" empty="No figures for these filters." /></div></div>
    <div className="mt-5 grid gap-5 [&>section]:mb-0" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
      <div className="lg:col-span-2"><HBarBox title={`Emissions by category (${tag})`} unit="tCO2e" labelWidth={230} data={byCat} empty="No figures for these filters." /></div>
      <DonutBox title="Emissions by scope (tCO2e)" unit="tCO2e" data={[{ name: 'Scope 1, direct', value: +scopeT(1).toFixed(3), color: '#0071e3', note: s1None ? 'No data yet' : '0' }, { name: 'Scope 2, electricity (location)', value: +scopeT(2).toFixed(3), color: '#5aa9ff' }, { name: 'Scope 3, value chain', value: +scopeT(3).toFixed(3), color: '#a9d2ff' }]} /></div>
    <div className="mt-5 grid gap-5 [&>section]:mb-0" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(320px,1fr))' }}>
      <HBarBox title="Employee commuting, by mode" unit="tCO2e" data={breakdown('cat7')} empty="No commuting records for these filters." />
      <HBarBox title="Business travel, by mode" unit="tCO2e" color="#5aa9ff" data={breakdown('cat6')} empty="No business travel records for these filters." />
      <HBarBox title="Waste, by type" unit="kgCO2e" color="#7cc0ff" decimals={2} data={breakdown('cat5', 1000)} empty="No waste records for these filters." /></div>
    <p className={cx('mt-3 text-xs text-sage')}>Totals use Scope 2 location-based; market-based is shown separately and never added. {both ? 'Provisional figures (draft and pending) are estimates until a consultant approves them.' : 'Only approved records are counted.'}</p>
  </section>;
}
