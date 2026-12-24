'use client';
// "What to do next" on the dashboard: at most three things that hold up the inventory, worded for the person's role. Read-only counts and links.
import Link from 'next/link'; import { api, EDIT_ROLES } from '@/lib/api'; import { useAsync } from './ui';
const many = (n: number, one: string, more: string) => `${n.toLocaleString('en-GB')} ${n === 1 ? one : more}`;
export function NextSteps({ org, period, role, isConsultant }: { org: string; period: string; role: string; isConsultant: boolean }) {
  const q = `org=${org}${period ? `&period=${period}` : ''}`; const ov = useAsync(() => api('GET', `/api/at-a-glance?${q}`), [q]); const ins = useAsync(() => api('GET', `/api/insights?${q}`), [q]);
  const w = ov.data?.workload; if (!w) return null; const list = (status: string) => `/records?status=${status}${period ? `&period=${period}` : ''}`; const edit = EDIT_ROLES.includes(role); const items: { text: string; link: string; href: string }[] = [];
  if (w.clarification) items.push({ text: isConsultant ? `${many(w.clarification, 'record is', 'records are')} waiting for the client's answer` : `${many(w.clarification, 'record needs', 'records need')} an answer to the consultant's question`, link: isConsultant || !edit ? 'See records' : 'Answer now', href: list('clarification_required') });
  if (w.submitted) items.push({ text: `${many(w.submitted, 'record is', 'records are')} waiting for ${isConsultant ? 'your approval' : "a consultant's approval"}`, link: isConsultant ? 'Review records' : 'See records', href: isConsultant ? '/approvals' : list('waiting') });
  if (w.draft) items.push({ text: many(w.draft, 'record is still a draft', 'records are still drafts'), link: edit ? 'Finish drafts' : 'See records', href: list('draft') });
  const miss = ins.data?.insights?.find((x: any) => x.kind === 'missing_months'); if (miss) items.push({ text: 'Some months have no data yet', link: 'See which months', href: '/quality' });
  return <section aria-label="What to do next" className="mb-5 flex flex-wrap items-center gap-x-8 gap-y-4 rounded-[28px] bg-mist px-6 py-5"><h2 className="text-base font-semibold text-navy">What to do next</h2>
    {!items.length ? <p className="text-sm">Nothing is waiting for {ov.data.period.label}.</p> : <ul className="flex w-full min-w-0 flex-wrap gap-x-8 gap-y-3 sm:w-auto sm:flex-1">{items.slice(0, 3).map((x) => <li key={x.text} className="min-w-[220px] flex-1 text-sm"><div>{x.text}</div><Link href={x.href} className="font-medium text-forest underline">{x.link}</Link></li>)}</ul>}</section>;
}
