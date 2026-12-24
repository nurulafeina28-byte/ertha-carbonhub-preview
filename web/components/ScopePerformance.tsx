'use client';
// Overall Scope 1 to 3 performance on the dashboard.
// d   = the inventory for the dashboard filters (normally one reporting year).
// all = the same filters without the reporting period, used for the year-on-year comparison and the trend by year.
// Official figures are approved records only; the person can choose to include provisional (draft and pending) figures, and the section then says so.
// Scope 2 location-based is used in the totals; market-based is shown beside it and the two are never added together.
// Year-on-year changes compare the SAME months in both years, so a year with missing or not-yet-reported months never looks like a reduction.
import { useEffect, useState } from 'react'; import { BarBox } from './Charts'; import { cx } from './ui';
const KEYS = ['scope1', 'scope2_location', 'scope2_market', 'scope3', 'total_location', 'total_market'] as const;
const COL = { scope1: 'var(--color-s1)', scope2_location: 'var(--color-s2)', scope3: 'var(--color-s3)' } as const;
const SER = [{ key: 'scope1', name: 'Scope 1', color: COL.scope1 }, { key: 'scope2_location', name: 'Scope 2 (location)', color: COL.scope2_location }, { key: 'scope3', name: 'Scope 3', color: COL.scope3 }];
const r3 = (o: any) => ({ ...o, scope1: +(+o.scope1).toFixed(3), scope2_location: +(+o.scope2_location).toFixed(3), scope3: +(+o.scope3).toFixed(3) });
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; const mon = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
const n = (v: number) => (+v).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const add = (a: any, b: any) => { const o: any = { ...a }; for (const k of KEYS) o[k] = (Number(a?.[k]) || 0) + (Number(b?.[k]) || 0); return o; };
const withTotal = (o: any) => ({ ...o, total_location: (o.scope1 || 0) + (o.scope2_location || 0) + (o.scope3 || 0) });
function merge(a: any[], b: any[], key: string, order?: string[]) { const m = new Map<string, any>(); for (const r of [...a, ...b]) m.set(r[key], add(m.get(r[key]) ?? { ...r, ...Object.fromEntries(KEYS.map((k) => [k, 0])) }, r));
  return order ? order.map((k) => m.get(k)).filter(Boolean) : [...m.values()].sort((x, y) => String(x[key]).localeCompare(String(y[key]))); }
const mIndex = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
const ymOf = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const range = (s: number[]) => { if (!s.length) return ''; const a = [...s].sort((x, y) => x - y); const parts: string[] = []; let i = 0;
  while (i < a.length) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; parts.push(j > i ? `${MON[a[i] % 12]}–${MON[a[j] % 12]}` : MON[a[i] % 12]); i = j + 1; } return parts.join(', '); };

export function ScopePerformance({ d, all, periodId, mode: mode0, compact }: { d: any; all: any; periodId: string; mode?: 'approved' | 'all'; compact?: boolean }) {
  const hasApproved = d.approved.total_location > 0, hasProv = d.provisional.total_location > 0;
  const [mode, setMode] = useState<'approved' | 'all'>(!hasApproved && hasProv ? 'all' : 'approved');
  useEffect(() => { if (!hasApproved && hasProv) setMode('all'); }, [hasApproved, hasProv]);
  const both = (mode0 ?? mode) === 'all'; const tot = both ? add(d.approved, d.provisional) : d.approved;
  const order = all.byPeriod.map((p: any) => p.period);
  const periodsAll = both ? merge(all.byPeriod, all.provisionalByPeriod ?? [], 'period', order) : all.byPeriod;
  const monthsAll = (both ? merge(all.byMonth, all.provisionalByMonth ?? [], 'month') : all.byMonth).map(withTotal);
  const months = (both ? merge(d.byMonth, d.provisionalByMonth ?? [], 'month') : d.byMonth);
  // The period being shown, and the period before it that has figures.
  const withData = periodsAll.filter((p: any) => p.total_location > 0);
  const cur = periodId ? periodsAll.find((p: any) => p.period_id === periodId) : withData[withData.length - 1];
  const prev = cur ? withData.filter((p: any) => String(p.start_date) < String(cur.start_date)).pop() : undefined;
  const inP = (p: any, m: string) => p && m >= String(p.start_date).slice(0, 7) && m <= String(p.end_date).slice(0, 7);
  // Like-for-like: months (by position in the year) that have figures for this scope in BOTH years.
  const cmp = (k: string) => { if (!cur || !prev) return null; const off = (p: any, m: string) => mIndex(m) - mIndex(String(p.start_date).slice(0, 7));
    const c = new Map<number, number>(), q = new Map<number, number>(); for (const m of monthsAll) { const v = Number(m[k]) || 0; if (v <= 0) continue; if (inP(cur, m.month)) c.set(off(cur, m.month), v); else if (inP(prev, m.month)) q.set(off(prev, m.month), v); }
    const common = [...c.keys()].filter((o) => q.has(o)); const base = mIndex(String(cur.start_date).slice(0, 7));
    const missing = [...q.keys()].filter((o) => !c.has(o)).sort((x, y) => x - y).map((o) => base + o); if (!common.length) return { pct: null as number | null, months: '', missing };
    const a = common.reduce((t, o) => t + c.get(o)!, 0), b = common.reduce((t, o) => t + q.get(o)!, 0);
    return { pct: b > 0 ? (100 * (a - b)) / b : null, months: range(common.map((o) => base + o)), missing, a, b }; };
  // The total compares each scope over its own matching months, so a scope's missing months are left out of both years.
  const cmpTotal = () => { const parts = SER.map((x) => ({ name: x.name.replace(' (location)', ''), r: cmp(x.key) })).filter((x) => x.r && x.r.pct !== null); if (!cur || !prev || !parts.length) return cmp('total_location');
    const a = parts.reduce((t, x) => t + (x.r as any).a, 0), b = parts.reduce((t, x) => t + (x.r as any).b, 0); const gaps = parts.filter((x) => x.r!.missing.length);
    return { pct: b > 0 ? (100 * (a - b)) / b : null, months: 'each scope over its own matching months', missing: [] as number[], note: gaps.map((x) => `${x.name}: ${x.r!.missing.map((i) => mon(ymOf(i))).join(', ')} left out`).join('; ') }; };
  const share = (k: string) => (tot.total_location > 0 ? (100 * tot[k]) / tot.total_location : 0);
  const s1None = (d.completeness?.[1]?.total ?? 0) === 0;
  const Change = ({ k, light }: { k: string; light?: boolean }) => { const r: any = k === 'total_location' ? cmpTotal() : cmp(k); const sub = light ? 'text-white/85' : 'text-sage';
    if (!r) return <span className={sub}>{cur ? 'No earlier year to compare' : ''}</span>;
    const miss = r.missing.length ? <div className={cx('mt-1', light ? 'text-white' : 'text-amber')}>{r.missing.map((i: number) => mon(ymOf(i))).join(', ')}: no data in {cur.period} yet, left out of the comparison</div> : null;
    if (r.pct === null) return <><span className={sub}>No matching months in {prev!.period} to compare</span>{miss}</>;
    return <><span className={light ? 'text-white' : r.pct > 0 ? 'text-amber' : 'text-emerald-700'}>{r.pct > 0 ? '▲' : r.pct < 0 ? '▼' : '•'} {Math.abs(r.pct).toFixed(1)}% {r.pct > 0 ? 'higher' : r.pct < 0 ? 'lower' : 'same'} than {prev!.period}</span><div className={sub}>Same months compared: {r.months}</div>{r.note && <div className={sub}>{r.note}</div>}{miss}</>; };
  const Tile = ({ label, k, sub, big, none }: { label: string; k: string; sub?: string; big?: boolean; none?: string }) => <div className={cx('rounded-3xl p-5', big ? 'bg-forest text-white' : 'bg-surface')}>
    <div className={cx('text-sm', big ? 'text-white/85' : 'text-charcoal')}>{label}</div>
    {none ? <><div className="mt-1 text-[1.5rem] font-semibold leading-tight tracking-tight text-sage">No data yet</div><div className="mt-1 text-xs text-sage">{none}</div></>
      : <><div className={cx('mt-1 text-[1.5rem] font-semibold leading-tight tracking-tight', big ? 'text-white' : 'text-navy')}>{n(tot[k])} <span className="text-sm font-normal">tCO2e</span></div>
        {sub && <div className={cx('mt-1 text-xs', big ? 'text-white/85' : 'text-sage')}>{sub}</div>}
        {!big && <div className="mt-1 text-xs text-sage">{share(k).toFixed(1)}% of total</div>}
        <div className="mt-2 text-xs"><Change k={k} light={big} /></div></>}</div>;
  const yearLabel = periodId ? cur?.period ?? 'selected period' : 'all periods added together';
  if (compact) {
    // Headline cards: the total and each scope, with its share and a like-for-like change. Months not reported yet are named once, below the cards.
    const C = ({ k }: { k: string }) => { const r: any = k === 'total_location' ? cmpTotal() : cmp(k); if (!r || r.pct === null) return <span>{cur && prev ? `No matching months in ${prev.period}` : 'No earlier year to compare'}</span>;
      return <span title={r.note || undefined}><b className={cx('font-semibold', k === 'total_location' ? '' : r.pct > 0 ? 'text-amber' : 'text-emerald-700')}>{r.pct > 0 ? '▲' : r.pct < 0 ? '▼' : '•'} {Math.abs(r.pct).toFixed(1)}%</b> vs {prev!.period}{k !== 'total_location' && r.months ? ` (${r.months})` : ''}</span>; };
    const gaps = SER.map((x) => ({ name: x.name.replace(' (location)', ''), r: cmp(x.key) })).filter((x) => x.r && x.r.missing.length);
    const gapText = gaps.length ? [...new Set(gaps.flatMap((x) => x.r!.missing))].sort((a, b) => a - b).map((i) => mon(ymOf(i))).join(', ') : '';
    const Sc = ({ label, k, color, sub, none }: { label: string; k: string; color: string; sub: string; none?: boolean }) => <div className="rounded-3xl bg-mist p-5">
      <div className="flex items-center gap-2 text-sm text-charcoal"><span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />{label}</div>
      {none ? <><div className="mt-2 text-[1.625rem] font-semibold leading-tight tracking-tight text-sage">No data yet</div><div className="mt-1 text-xs text-sage">{sub}</div></>
        : <><div className="mt-2 text-[1.625rem] font-semibold leading-tight tracking-tight text-navy">{n(tot[k])} <span className="text-sm font-normal text-sage">tCO2e</span></div>
          <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-surface" aria-hidden="true"><div className="h-full rounded-full" style={{ width: `${share(k)}%`, background: color }} /></div>
          <div className="mt-2 flex flex-wrap justify-between gap-x-2 text-xs text-sage"><span>{share(k).toFixed(1)}% of total</span><C k={k} /></div><div className="mt-1 text-xs text-sage">{sub}</div></>}</div>;
    return <section aria-label="Scope 1 to 3 performance" className="mb-6">
      <h2 className="sr-only">Overall performance, Scope 1 to 3 · {yearLabel}</h2>
      <div className="grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(230px,1fr))' }}>
        <div className="rounded-3xl bg-forest p-5 text-white"><div className="text-sm text-white/85">Total, Scope 1 to 3 ({both ? 'incl. provisional' : 'approved'})</div>
          <div className="mt-2 text-[2rem] font-semibold leading-tight tracking-tight">{n(tot.total_location)} <span className="text-sm font-normal text-white/85">tCO2e</span></div>
          <div className="mt-3 text-xs text-white/90"><C k="total_location" /></div><div className="mt-1 text-xs text-white/75">{yearLabel} · market-based {n(tot.total_market)} tCO2e</div></div>
        <Sc label="Scope 1, direct" k="scope1" color={COL.scope1} sub="Fuel, vehicles, refrigerants" none={s1None} />
        <Sc label="Scope 2, purchased energy" k="scope2_location" color={COL.scope2_location} sub={`Location-based · market-based ${n(tot.scope2_market)}`} />
        <Sc label="Scope 3, value chain" k="scope3" color={COL.scope3} sub="Travel, commuting, waste and more" /></div>
      <p className="mt-2 text-xs text-sage">Changes compare the same months in both years{gapText ? `; ${gapText} have no data yet and are left out` : ''}, so missing data never looks like a reduction. Share of total by scope is shown by each bar.</p>
    </section>;
  }
  return <section aria-label="Scope 1 to 3 performance" className="mb-6 rounded-[28px] bg-mist p-6">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-base font-medium text-navy">Overall performance, Scope 1 to 3 · {yearLabel}</h2><p className="text-xs text-sage">All three scopes together for the filters above. Totals use Scope 2 location-based.{!periodId && ' Choose a reporting period above to see one year.'}</p></div>
      {!mode0 && <div role="group" aria-label="Figures to show" className="inline-flex rounded-full bg-surface p-1 text-sm">{([['approved', 'Approved only'], ['all', 'Approved + provisional']] as const).map(([k, l]) =>
        <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} className={cx('rounded-full px-4 py-1.5 font-medium transition-colors', mode === k ? 'bg-forest text-white' : 'text-charcoal hover:text-forest')}>{l}</button>)}</div>}</div>
    {both && !compact ? <p role="note" className="mb-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">Includes <b>provisional</b> figures from draft and pending records ({n(d.provisional.total_location)} tCO2e). These are estimates and are <b>not</b> part of the official inventory until a consultant approves them.</p>
      : !hasApproved && <p className="mb-4 rounded-2xl bg-surface px-4 py-2 text-xs text-sage">No records are approved yet for {yearLabel}, so the official figures are zero.{hasProv ? ' Choose "Approved + provisional" to see the estimated figures.' : ''}</p>}
    <div className="mb-4 grid gap-4" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
      <Tile big label={`Total, Scope 1 to 3 (${both ? 'incl. provisional' : 'approved'})`} k="total_location" sub={`Market-based total: ${n(tot.total_market)} tCO2e`} />
      <Tile label="Scope 1, direct" k="scope1" sub="Fuel, vehicles, refrigerants" none={s1None ? 'No Scope 1 records yet. Check company cars, generator diesel and air-conditioner gas top-ups.' : undefined} />
      <Tile label="Scope 2, purchased energy" k="scope2_location" sub={`Location-based · market-based ${n(tot.scope2_market)}`} />
      <Tile label="Scope 3, value chain" k="scope3" sub="Travel, commuting, waste, water and more" /></div>
    <div className="mb-4 rounded-3xl bg-surface p-5"><div className="mb-2 text-sm text-charcoal">Share of total by scope</div>
      {tot.total_location > 0 ? <><div className="flex h-4 w-full overflow-hidden rounded-full bg-mist" aria-hidden="true">{SER.map((s) => <div key={s.key} style={{ width: `${share(s.key)}%`, background: s.color }} />)}</div>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-charcoal">{SER.map((s) => <li key={s.key} className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.name}: {s.key === 'scope1' && s1None ? 'no data yet' : `${share(s.key).toFixed(1)}%`}</li>)}</ul></>
        : <p className="text-xs text-sage">No figures to show.</p>}</div>
    <p className="mb-4 text-xs text-sage">Changes compare the same months in both years. Months with no data in the latest year are named and left out, so missing data never looks like a reduction.</p>
    <div className="grid gap-5 [&>section]:mb-0 [&>section]:bg-surface" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(340px,1fr))' }}>
      <BarBox title={`By reporting year (${both ? 'approved + provisional' : 'approved'}, tCO2e)`} data={periodsAll.filter((p: any) => p.total_location > 0).map((p: any) => ({ ...r3(p), name: p.period }))} series={SER} stacked empty="No figures yet." />
      <BarBox title={`By month, ${yearLabel} (${both ? 'approved + provisional' : 'approved'}, tCO2e)`} data={months.map((m: any) => ({ ...r3(m), name: mon(m.month) }))} series={SER} stacked empty="No figures yet." /></div>
  </section>;
}
