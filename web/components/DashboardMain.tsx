'use client';
// Main dashboard charts (the headline cards above come from ScopePerformance, compact): monthly and yearly emissions by scope,
// emissions by category, and a breakdown by activity for each category the organisation actually records (one box, with tabs).
// Nothing is specific to one company: categories and activities come from the organisation's own records.
// Official figures are approved records; with "Approved + provisional" the draft and pending records are added and the page says so.
import { useState } from 'react'; import { BarBox, HBarBox } from './Charts'; import { Card, cx } from './ui'; import { activityLabel, categoryLabel } from '@/lib/labels';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
type Mode = 'approved' | 'all';
const SER = [{ key: 'scope1', name: 'Scope 1', color: 'var(--color-s1)' }, { key: 'scope2_location', name: 'Scope 2', color: 'var(--color-s2)' }, { key: 'scope3', name: 'Scope 3', color: 'var(--color-s3)' }];
const val = (o: any, k: string, mode: Mode) => (Number(o?.[`approved_${k}`]) || 0) + (mode === 'all' ? Number(o?.[`provisional_${k}`]) || 0 : 0);
const r3 = (v: number) => +(+v || 0).toFixed(3);
const sum = (a: any, b: any) => ({ scope1: r3((a?.scope1 || 0) + (b?.scope1 || 0)), scope2_location: r3((a?.scope2_location || 0) + (b?.scope2_location || 0)), scope3: r3((a?.scope3 || 0) + (b?.scope3 || 0)) });
const catName = (s: number, c: string) => (Number(s) === 3 ? `${categoryLabel(3, c)} (Cat ${c.replace('cat', '')})` : `${categoryLabel(Number(s), c)} (S${s})`);

export function DashboardMain({ d, all, mode, periodLabel }: { d: any; all: any; mode: Mode; periodLabel: string }) {
  const both = mode === 'all'; const act: any[] = d.byActivity ?? []; const tag = both ? 'approved + provisional' : 'approved';
  const find = (list: any[] | undefined, key: string, v: string) => (list ?? []).find((x: any) => x[key] === v);
  // By reporting year and by month, split by scope (Scope 2 location-based).
  const yearly = (all.byPeriod as any[]).map((p) => ({ name: p.period, ...sum(p, both ? find(all.provisionalByPeriod, 'period_id', p.period_id) : null) })).filter((p) => p.scope1 + p.scope2_location + p.scope3 > 0);
  const monthKeys = [...new Set([...(d.byMonth ?? []).map((m: any) => m.month), ...(both ? (d.provisionalByMonth ?? []).map((m: any) => m.month) : [])])].sort() as string[];
  const multiYear = monthKeys.some((x) => x.slice(0, 4) !== monthKeys[0]?.slice(0, 4));
  const monthly = monthKeys.map((k) => ({ name: `${MON[Number(k.slice(5, 7)) - 1]}${multiYear ? ' ' + k.slice(2, 4) : ''}`, ...sum(find(d.byMonth, 'month', k), both ? find(d.provisionalByMonth, 'month', k) : null) }));
  // By category (all scopes), largest first.
  const cats = new Map<string, number>(); for (const a of act) { const k = `${a.scope}|${a.category}`; cats.set(k, (cats.get(k) ?? 0) + val(a, 'tCO2e', mode)); }
  const byCat = [...cats].map(([k, v]) => { const [s, c] = k.split('|'); return { name: catName(Number(s), c), value: +v.toFixed(3) }; }).filter((x) => x.value > 0).sort((a, b) => b.value - a.value);
  // One breakdown per category with two or more kinds of activity, largest category first; kgCO2e when the category is under 0.1 t.
  const groups = new Map<string, any[]>(); for (const a of act) { const k = `${a.scope}|${a.category}`; groups.set(k, [...(groups.get(k) ?? []), a]); }
  const breakdowns = [...groups].map(([k, list]) => { const [sc, c] = k.split('|'); const tot = list.reduce((x, a) => x + val(a, 'tCO2e', mode), 0); const kg = tot > 0 && tot < 0.1;
    return { key: k, tot, tab: categoryLabel(Number(sc), c), title: catName(Number(sc), c), unit: kg ? 'kgCO2e' : 'tCO2e',
      data: list.map((a) => ({ name: activityLabel(a.activity), code: a.activity, value: +(val(a, 'tCO2e', mode) * (kg ? 1000 : 1)).toFixed(kg ? 2 : 3) })).sort((a, b) => b.value - a.value) }; })
    .filter((b) => b.tot > 0 && b.data.length > 1).sort((a, b) => b.tot - a.tot);
  const [tab, setTab] = useState(''); const cur = breakdowns.find((b) => b.key === tab) ?? breakdowns[0];
  // The two boxes in the second row share one height so they line up.
  const rowH = Math.max(byCat.length, ...breakdowns.map((b) => b.data.length), 4) * 40 + 30;
  return <section aria-label="Carbon emission dashboard" className="mb-6">
    <div className="grid gap-5 lg:grid-cols-3 [&>div>section]:mb-0 [&>div>section]:h-full">
      <div className="lg:col-span-2"><BarBox title={`Monthly emissions by scope, ${periodLabel} (tCO2e, ${tag})`} data={monthly} series={SER} stacked height={280} empty="No figures for these filters." /></div>
      <div><BarBox title={`Emissions by year (tCO2e, ${tag})`} data={yearly} series={SER} stacked height={280} empty="No figures yet." /></div></div>
    <div className="mt-5 grid gap-5 lg:grid-cols-2 [&>div>section]:mb-0 [&>div>section]:h-full">
      <div><HBarBox title={`Emissions by category (${tag})`} unit="tCO2e" labelWidth={250} minHeight={rowH} data={byCat} empty="No figures for these filters." /></div>
      <div><Card title="Breakdown by activity" className="h-full">{cur ? <>
        <div role="tablist" aria-label="Category" className="-mt-1 mb-3 flex flex-wrap gap-2">{breakdowns.map((b) => <button key={b.key} role="tab" type="button" aria-selected={b.key === cur.key} onClick={() => setTab(b.key)}
          className={cx('rounded-full px-3 py-1 text-xs font-medium transition-colors', b.key === cur.key ? 'bg-forest text-white' : 'bg-surface text-charcoal hover:text-forest')}>{b.tab}</button>)}</div>
        <div className="[&>section]:m-0 [&>section]:bg-transparent [&>section]:p-0 [&>section>div:first-child]:hidden"><HBarBox title={`${cur.title}, by activity`} unit={cur.unit} labelWidth={170} minHeight={rowH - 44} data={cur.data} /></div></>
        : <p className="text-xs text-sage">A breakdown appears here for each category with two or more kinds of activity recorded.</p>}</Card></div></div>
    <p className="mt-3 text-xs text-sage">Totals use Scope 2 location-based; market-based is shown separately and never added. {both ? 'Provisional figures (draft and pending) are estimates until a consultant approves them.' : 'Only approved records are counted.'}</p>
  </section>;
}
