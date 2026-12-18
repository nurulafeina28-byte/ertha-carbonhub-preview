'use client';
// Display settings: text size and day or night screen. Saved only in this browser (localStorage); nothing is sent to the server.
import { useEffect, useRef, useState } from 'react'; import { cx } from './ui';
type D = { text: 'small' | 'standard' | 'large'; theme: 'light' | 'dark' };
const KEY = 'ertha-display';
const read = (): D => { try { const d = JSON.parse(localStorage.getItem(KEY) || '{}'); return { text: ['small', 'large'].includes(d.text) ? d.text : 'standard', theme: d.theme === 'dark' ? 'dark' : 'light' }; } catch { return { text: 'standard', theme: 'light' }; } };
export function applyDisplay(d: D) { const h = document.documentElement; if (d.text === 'standard') h.removeAttribute('data-text'); else h.setAttribute('data-text', d.text); h.classList.toggle('dark', d.theme === 'dark'); }
function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="mb-3 last:mb-0"><div className="mb-1.5 text-xs font-medium text-sage">{label}</div><div role="group" aria-label={label} className="flex rounded-full bg-mist p-1">{options.map(([k, l]) =>
    <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={cx('flex-1 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-medium transition-colors', value === k ? 'bg-forest text-white' : 'text-charcoal hover:text-forest')}>{l}</button>)}</div></div>;
}
export function DisplaySettings() {
  const [d, setD] = useState<D>({ text: 'standard', theme: 'light' }); const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null);
  useEffect(() => { setD(read()); }, []);
  useEffect(() => { if (!open) return; const off = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); }; const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', off); document.addEventListener('keydown', esc); return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', esc); }; }, [open]);
  const set = (p: Partial<D>) => { const n = { ...d, ...p }; setD(n); applyDisplay(n); try { localStorage.setItem(KEY, JSON.stringify(n)); } catch {} };
  return <div ref={box} className="relative">
    <button type="button" aria-label="Display settings" aria-expanded={open} title="Text size and day or night screen" onClick={() => setOpen((o) => !o)} className="grid h-11 w-11 place-items-center rounded-full bg-mist text-charcoal transition hover:text-forest">
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M4 18 8.5 6 13 18M5.6 14h5.8" /><path d="M15 18l2.8-7.5L20.6 18M15.9 15.8h3.8" /></svg></button>
    {open && <div role="dialog" aria-label="Display settings" className="absolute right-0 top-13 z-30 w-72 rounded-3xl border border-line bg-surface p-4 shadow-[0_12px_32px_rgba(16,32,64,0.16)]">
      <Seg label="Text size" value={d.text} onChange={(v) => set({ text: v })} options={[['small', 'Small'], ['standard', 'Standard'], ['large', 'Large']]} />
      <Seg label="Screen" value={d.theme} onChange={(v) => set({ theme: v })} options={[['light', 'Day'], ['dark', 'Night']]} />
      <p className="mt-3 text-[0.6875rem] text-sage">Saved in this browser only.</p></div>}</div>;
}
