'use client';
// The "simple story" dashboard (design chosen 2026-12-24): one total and where it comes from, then month by month, then the sources, largest first.
// Everything shown is built from the company's own records, so it works for any mix of scopes and categories, including a scope with no data.
// d   = the inventory for the dashboard filters (normally one reporting year).
// all = the same filters without the reporting period, used for the year-on-year comparison and the trend by year.
// Official figures are approved records only; the person can choose to include provisional (draft and pending) figures, and the section then says so.
// Scope 2 location-based is used in the totals; market-based is shown beside it and the two are never added together.
// Year-on-year changes compare the SAME months in both years, so a year with missing or not-yet-reported months never looks like a reduction.
import { useEffect, type ReactNode } from 'react'; import { StackedMonths } from './Charts'; import { cx } from './ui'; import { categoryLabel, plainCategory } from '@/lib/labels';
const KEYS = ['scope1', 'scope2_location', 'scope2_market', 'scope3', 'total_location', 'total_market'] as const;
export const SCOPES = [{ key: 'scope1', scope: 1, name: 'Scope 1', color: 'var(--color-s1)' }, { key: 'scope2_location', scope: 2, name: 'Scope 2', color: 'var(--color-s2)' }, { key: 'scope3', scope: 3, name: 'Scope 3', color: 'var(--color-s3)' }];
const FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; const mon = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(2, 4)}`;
// One decimal is enough to read at a glance; small totals keep two. Anything under 0.1 t is written in kg so it never shows as 0.0.
const fmt = (v: number, digits: number) => { const x = Number(v) || 0; if (x > 0 && x < 0.1) return `${(x * 1000).toLocaleString('en-GB', { maximumFractionDigits: x < 0.001 ? 3 : 1 })} kg`; return x.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits }); };
const add = (a: any, b: any) => { const o: any = { ...a }; for (const k of KEYS) o[k] = (Number(a?.[k]) || 0) + (Number(b?.[k]) || 0); return o; };
const withTotal = (o: any) => ({ ...o, total_location: (o.scope1 || 0) + (o.scope2_location || 0) + (o.scope3 || 0) });
function merge(a: any[], b: any[], key: string, order?: string[]) { const m = new Map<string, any>(); for (const r of [...a, ...b]) m.set(r[key], add(m.get(r[key]) ?? { ...r, ...Object.fromEntries(KEYS.map((k) => [k, 0])) }, r));
  return order ? order.map((k) => m.get(k)).filter(Boolean) : [...m.values()].sort((x, y) => String(x[key]).localeCompare(String(y[key]))); }
const mIndex = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1;
const ymOf = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
const range = (s: number[]) => { if (!s.length) return ''; const a = [...s].sort((x, y) => x - y); const parts: string[] = []; let i = 0;
  while (i < a.length) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; parts.push(j > i ? `${MON[a[i] % 12]}–${MON[a[j] % 12]}` : MON[a[i] % 12]); i = j + 1; } return parts.join(', '); };

export type Mode = 'approved' | 'all';
export function ScopePerformance({ d, all, periodId, mode, setMode }: { d: any; all: any; periodId: string; mode: Mode; setMode: (m: Mode) => void }) {
  const hasApproved = d.approved.total_location > 0, hasProv = d.provisional.total_location > 0;
  // Nothing approved yet: open on the provisional figures, clearly labelled, instead of a page of zeros.
  useEffect(() => { if (!hasApproved && hasProv) setMode('all'); }, [hasApproved, hasProv]); // eslint-disable-line react-hooks/exhaustive-deps
  const both = mode === 'all'; const tot = both ? add(d.approved, d.provisional) : d.approved;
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
  // Months left out of the comparison: said once when every scope misses the same months, otherwise scope by scope.
  const gapNote = (gaps: any[], of: number) => { const list = gaps.map((x) => ({ name: x.name, m: x.r.missing.map((i: number) => mon(ymOf(i))).join(', ') })); return !list.length ? '' : list.length === of && list.every((x) => x.m === list[0].m) ? list[0].m : list.map((x) => `${x.name} ${x.m}`).join('; '); };
  // The total compares each scope over its own matching months, so a scope's missing months are left out of both years.
  const cmpTotal = () => { const parts = SCOPES.map((x) => ({ name: x.name, r: cmp(x.key) })).filter((x) => x.r && x.r.pct !== null); if (!cur || !prev || !parts.length) return cmp('total_location');
    const a = parts.reduce((t, x) => t + (x.r as any).a, 0), b = parts.reduce((t, x) => t + (x.r as any).b, 0); const gaps = parts.filter((x) => x.r!.missing.length);
    return { pct: b > 0 ? (100 * (a - b)) / b : null, months: 'each scope over its own matching months', missing: [] as number[], note: gapNote(gaps, parts.length) }; };
  const total = tot.total_location as number; const digits = total >= 10 ? 1 : 2; const share = (k: string) => (total > 0 ? (100 * tot[k]) / total : 0);
  const cats = d.byCategory.map((c: any) => ({ scope: Number(c.scope), code: c.category, value: Number(c.approved_tCO2e) + (both ? Number(c.provisional_tCO2e) : 0) })).filter((c: any) => c.value > 0 && [1, 2, 3].includes(c.scope)).sort((x: any, y: any) => y.value - x.value);
  // The words under each scope name the company's own largest categories, never a fixed list.
  const made = (s: number) => { const c = cats.filter((x: any) => x.scope === s).map((x: any) => plainCategory(s, x.code)); const t = c.slice(0, 3).join(', ') + (c.length > 3 ? ' and more' : ''); return t.charAt(0) + t.slice(1).toLowerCase(); };
  const TOP = 7, shown = cats.length > TOP ? cats.slice(0, TOP - 1) : cats, rest = cats.slice(shown.length); const rows: { key: string; label: string; title: string; value: number }[] = shown.map((c: any) => ({ key: `${c.scope}:${c.code}`, label: plainCategory(c.scope, c.code), title: `Scope ${c.scope}: ${categoryLabel(c.scope, c.code)}`, value: c.value }));
  if (rest.length) rows.push({ key: 'other', label: `${rest.length} smaller sources`, title: rest.map((c: any) => categoryLabel(c.scope, c.code)).join(', '), value: rest.reduce((t: number, c: any) => t + c.value, 0) });
  const mrows = months.map((m: any) => ({ ...m, total: SCOPES.reduce((t, x) => t + (Number(m[x.key]) || 0), 0) })).filter((m: any) => m.total > 0);
  const peak = mrows.reduce((a: any, m: any) => (!a || m.total > a.total ? m : a), null); const manyYears = new Set(mrows.map((m: any) => m.month.slice(0, 4))).size > 1;
  const long = (ym: string, year = true) => `${FULL[Number(ym.slice(5, 7)) - 1]}${year ? ` ${ym.slice(0, 4)}` : ''}`; const first = mrows[0]?.month, last = mrows[mrows.length - 1]?.month;
  const span = !first ? '' : first === last ? long(first) : `${long(first, first.slice(0, 4) !== last.slice(0, 4))} to ${long(last)}`;
  const label = periodId ? cur?.period ?? 'selected period' : 'all periods added together'; const change: any = periodId ? cmpTotal() : null; const missing = change?.note || (change?.missing?.length ? change.missing.map((i: number) => mon(ymOf(i))).join(', ') : '');
  const panel = 'min-w-0 rounded-[28px] border border-line bg-surface p-6';
  const Title = ({ children, sub }: { children: ReactNode; sub: string }) => <div><h2 className="text-base font-semibold text-navy">{children}</h2><p className="text-xs text-sage">{sub}</p></div>;
  return <section aria-label="Scope 1 to 3 performance" className="mb-5 space-y-5">
    <div className="grid items-center gap-x-12 gap-y-7 rounded-[32px] bg-tint px-8 py-7 lg:grid-cols-[2fr_3fr]">
      <div className="min-w-0"><h2 className="text-[0.9375rem] font-medium text-charcoal">Your total emissions · {label}</h2>
        <div className="flex flex-wrap items-baseline gap-x-2.5 text-charcoal"><span className="text-[3.5rem] font-semibold leading-[1.15] tracking-tight xl:text-[4.75rem]" style={{ color: 'var(--color-total)' }}>{fmt(total, digits)}</span><span className="text-lg">{total > 0 && total < 0.1 ? 'CO2e' : 'tCO2e'}</span></div>
        {change && change.pct !== null && <div className={cx('mt-1.5 inline-flex items-center gap-2 rounded-full bg-surface px-4 py-1.5 text-sm font-medium', change.pct > 0 ? 'text-amber' : 'text-emerald-700')}><span aria-hidden="true">{change.pct > 0 ? '↑' : change.pct < 0 ? '↓' : '•'}</span>{change.pct === 0 ? `Same as the same months in ${prev!.period}` : `${Math.abs(change.pct).toFixed(1)}% ${change.pct > 0 ? 'higher' : 'lower'} than the same months in ${prev!.period}`}</div>}
        <p className="mt-2 text-xs text-charcoal">{both ? 'Approved and provisional records' : 'Approved records only'}{span && `, ${span}`}.{missing && ` Not compared: ${missing} (no ${both ? '' : 'approved '}figures yet).`}</p>
        <p className="text-xs text-charcoal">Uses Scope 2 location-based. Market-based total: {fmt(tot.total_market, digits)}{tot.total_market >= 0.1 || !tot.total_market ? ' tCO2e' : ' CO2e'}.</p></div>
      <div className="min-w-0"><h2 className="mb-4 text-[0.9375rem] font-medium text-charcoal">Where it comes from</h2>
        {total > 0 ? <div role="img" aria-label={SCOPES.map((x) => `${x.name} ${share(x.key).toFixed(0)}%`).join(', ')} className="mb-4 flex h-7 gap-[3px]">{SCOPES.filter((x) => tot[x.key] > 0).map((x) => <div key={x.key} title={`${x.name}: ${fmt(tot[x.key], digits)} tCO2e`} className="min-w-[4px] rounded-md" style={{ flex: `${share(x.key)} 1 0`, background: x.color }} />)}</div> : <div className="mb-4 h-7 rounded-md bg-surface" />}
        <div className="grid grid-cols-3 gap-5">{SCOPES.map((x) => { const none = !(tot[x.key] > 0), empty = (d.completeness?.[x.scope]?.total ?? 0) === 0, pc = share(x.key); return <div key={x.key} className="min-w-0">
          <div className="flex items-center gap-2 text-sm font-medium text-navy"><span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: x.color }} />{x.name}</div>
          {none ? <><div className="mt-1 text-lg font-semibold text-navy">{empty ? 'No data yet' : 'Nothing to show'}</div><div className="text-xs text-charcoal">{!empty ? 'No figures in this view' : x.scope === 1 ? 'Check company cars, generator fuel and air-conditioner gas' : 'No records for this scope'}</div></>
            : <><div className="text-[1.75rem] font-semibold leading-tight text-navy">{pc < 1 ? '<1' : pc > 99 && pc < 100 ? '>99' : pc.toFixed(0)}%</div><div className="text-xs text-charcoal">{fmt(tot[x.key], digits)}{tot[x.key] >= 0.1 && ' tCO2e'}</div><div className="text-xs text-charcoal">{made(x.scope)}</div></>}</div>; })}</div></div></div>
    {both ? <p role="note" className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-900">Includes <b>provisional</b> figures from draft and pending records ({fmt(d.provisional.total_location, digits)}{d.provisional.total_location >= 0.1 || !d.provisional.total_location ? ' tCO2e' : ''}). They are estimates and are <b>not</b> part of the official inventory until a consultant approves them.</p>
      : !hasApproved && <p className="rounded-2xl bg-mist px-5 py-2.5 text-xs text-charcoal">No records are approved yet for {label}, so the official total is zero.{hasProv ? ' Choose "Approved + provisional" to see the estimated figures.' : ''}</p>}
    {total > 0 && <div className="grid gap-5 xl:grid-cols-[1.7fr_1fr]">
      <div className={cx(panel, 'flex flex-col gap-4')}><div className="flex flex-wrap items-start justify-between gap-3"><Title sub="Emissions each month, tCO2e">{mrows.length > 2 ? `${long(peak.month, manyYears)} was your highest month` : 'Emissions month by month'}</Title>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 pt-0.5 text-xs text-charcoal">{SCOPES.filter((x) => tot[x.key] > 0).map((x) => <li key={x.key} className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: x.color }} />{x.name}</li>)}</ul></div>
        <StackedMonths rows={mrows.map((m: any) => ({ ...m, name: manyYears ? mon(m.month) : MON[Number(m.month.slice(5, 7)) - 1] }))} series={SCOPES} peak={peak?.month} format={(v) => fmt(v, peak.total >= 10 ? 1 : 2)} /></div>
      <div className={cx(panel, 'flex flex-col gap-4')}><Title sub="All sources, largest first, tCO2e">{rows.length > 1 ? `${rows[0].label} is your biggest source` : 'Where your emissions come from'}</Title>
        <ul aria-label="Emissions by source" className={cx('flex flex-1 flex-col gap-3.5', rows.length > 4 && 'justify-between')}>{rows.map((c) => <li key={c.key} title={c.title}><div className="mb-1 flex justify-between gap-3 text-sm"><span>{c.label}</span><span className="font-semibold text-navy">{fmt(c.value, digits)}</span></div>
          <div aria-hidden="true" className="h-2.5 rounded-full bg-mist"><div className="h-2.5 rounded-full bg-forest" style={{ width: `max(4px, ${(100 * c.value) / Math.max(...rows.map((x) => x.value))}%)` }} /></div></li>)}</ul></div></div>}
  </section>;
}
