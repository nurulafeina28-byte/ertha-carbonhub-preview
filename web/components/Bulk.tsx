'use client';
// Shared pieces for acting on many records at once. Every record is still checked on its own by the server with the same rules as one at a time.
import { cx } from './ui';
export type BulkResult = { done: number; failed: number; results: { id: string; ok: boolean; error?: string }[] };
/** Summary of a bulk action: how many worked, and the reasons for the rest grouped by reason. */
export function BulkSummary({ verb, r }: { verb: string; r: BulkResult }) {
  const why = new Map<string, number>(); for (const x of r.results) if (!x.ok) why.set(x.error ?? 'Unknown reason', (why.get(x.error ?? 'Unknown reason') ?? 0) + 1);
  return <div role="status" className={cx('mb-4 rounded-2xl border px-4 py-3 text-sm', r.failed ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900')}>
    <b>{verb}: {r.done} record(s).</b>{r.failed ? ` ${r.failed} could not be done:` : ''}
    {r.failed > 0 && <ul className="mt-1 list-disc pl-5">{[...why].map(([m, n]) => <li key={m}>{n} × {m}</li>)}</ul>}</div>;
}
/** Sticky bar shown while records are selected. */
export function SelectionBar({ count, onClear, children }: { count: number; onClear: () => void; children: React.ReactNode }) {
  if (!count) return null;
  return <div aria-label="Selected records" role="region" className="sticky top-20 z-20 mb-4 flex flex-wrap items-center gap-3 rounded-3xl border border-forest/30 bg-surface px-5 py-3 shadow-[0_8px_24px_rgba(16,32,64,0.10)]">
    <span className="text-sm font-medium text-navy">{count} selected</span><button type="button" onClick={onClear} className="text-xs text-sage underline">Clear</button><div className="ml-auto flex flex-wrap items-center gap-2">{children}</div></div>;
}
export const toggle = (s: Set<string>, id: string) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; };
