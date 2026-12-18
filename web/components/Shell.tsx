'use client';
import Link from 'next/link'; import { usePathname } from 'next/navigation'; import { useApp } from './Auth'; import { cx } from './ui';
const W = ['/dashboard', '/scope1', '/scope2', '/scope3', '/esg', '/frameworks', '/targets', '/upload', '/records', '/quality', '/factors', '/reports', '/settings', '/users'];
// Simple 20px line icons (decorative and hidden from assistive tech, so each link's name stays exactly its label).
const P: Record<string, string> = {
  '/overview': 'M3 10.5 10 4l7 6.5M5 9v7h4v-4h2v4h4V9',
  '/clients': 'M3 17V5h7v12M10 8h7v9M5.5 8h2M5.5 11h2M5.5 14h2M12.5 11h2M12.5 14h2M2 17h16',
  '/approvals': 'M4 10.5l3.5 3.5L16 5.5',
  '/dashboard': 'M3 3h6v8H3zM11 3h6v5h-6zM11 10h6v7h-6zM3 13h6v4H3z',
  '/scope1': 'M10 2.5c2.5 3 4.5 5.3 4.5 8.3a4.5 4.5 0 0 1-9 0c0-1.6.7-3 1.8-4.2.3 1.4 1 2.2 1.9 2.6C9 7 9.3 4.6 10 2.5Z',
  '/scope2': 'M11 2 4 11h5l-1 7 7-9h-5l1-7Z',
  '/scope3': 'M2 6h10v8H2zM12 9h3.5L18 11.5V14h-6M6.5 16a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0ZM15.5 16a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z',
  '/esg': 'M10 17c-4 0-6-3-6-6 0-4 4-7 11-8-1 7-4 11-8 11M6 14c2-3 4-5 7-7',
  '/frameworks': 'M4 3h12v14H4zM7 7h6M7 10h6M7 13h3',
  '/targets': 'M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM10 13.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM10 10.5a.5.5 0 1 0 0-1 .5.5 0 0 0 0 1Z',
  '/upload': 'M10 13V3M6 7l4-4 4 4M4 13v4h12v-4',
  '/guide': 'M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16ZM8 7.5a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.2V11M10 14h.01',
  '/records': 'M5 3h7l3 3v11H5zM12 3v3h3M7.5 10h5M7.5 13h5',
  '/records/new': 'M10 4v12M4 10h12',
  '/quality': 'M10 2.5 16 5v4.5c0 3.8-2.6 6.6-6 8-3.4-1.4-6-4.2-6-8V5l6-2.5ZM7.3 10l2 2 3.6-3.8',
  '/factors': 'M4 4.5C4 3.7 6.7 3 10 3s6 .7 6 1.5S13.3 6 10 6 4 5.3 4 4.5ZM4 4.5v11c0 .8 2.7 1.5 6 1.5s6-.7 6-1.5v-11M4 10c0 .8 2.7 1.5 6 1.5s6-.7 6-1.5',
  '/reports': 'M4 17V9M8 17V5M12 17v-6M16 17V3',
  '/settings': 'M3 17V7l5-3v13M8 8l9 3v6M2 17h16M11 13h1M14 13h1',
  '/users': 'M7.5 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM2 17c0-3 2.5-5 5.5-5s5.5 2 5.5 5M13.5 3.2a3 3 0 0 1 0 5.6M15 12.3c1.8.6 3 2.4 3 4.7',
};
const Icon = ({ d }: { d?: string }) => <svg aria-hidden="true" viewBox="0 0 20 20" className="h-[18px] w-[18px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;
export const Logo = ({ light }: { light?: boolean }) => <div className="flex items-center gap-2.5"><span aria-hidden="true" className={cx('grid h-9 w-9 place-items-center rounded-lg text-white shadow-sm', light ? 'bg-white/15 ring-1 ring-white/25' : 'bg-gradient-to-br from-forest to-navy')}><svg viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M10 17.5V9.5M10 12c-4 0-6-2.5-6-6.5 4 0 6 2.5 6 6.5ZM10 10c0-3.5 2-5.5 6-5.5 0 3.5-2 5.5-6 5.5Z" /></svg></span><span className="leading-tight"><span className={cx('block text-[15px] font-bold tracking-tight', light ? 'text-white' : 'text-navy')}>Ertha <span className={light ? 'text-sky-300' : 'text-forest'}>CarbonHub</span></span><span className={cx('block text-[11px]', light ? 'text-white/70' : 'text-sage')}>Carbon data management</span></span></div>;
const Group = ({ t, children }: { t: string; children: React.ReactNode }) => <div className="mb-5"><div className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-sage/80">{t}</div><div className="space-y-0.5">{children}</div></div>;
export function Shell({ children }: { children: React.ReactNode }) {
  const { ctx, org, setOrg, role, isConsultant, signOut } = useApp(); const path = usePathname();
  const L = (href: string, label: string, show = true) => { if (!show) return null;
    const on = path === href || (href !== '/dashboard' && href !== '/records' && path.startsWith(href + '/')) || (href === '/records' && path.startsWith('/records/') && path !== '/records/new');
    return <Link key={href} href={href} aria-current={on ? 'page' : undefined} className={cx('relative flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition', on ? 'bg-tint text-forest before:absolute before:inset-y-1.5 before:-left-3 before:w-[3px] before:rounded-r before:bg-forest' : 'text-charcoal/80 hover:bg-mist hover:text-navy')}><Icon d={P[href]} />{label}</Link>; };
  const edit = ['consultant', 'super_admin', 'client_admin', 'client_data_owner'].includes(role), mgr = ['super_admin', 'consultant', 'client_admin'].includes(role);
  const who: string = ctx?.me?.full_name || ctx?.me?.email || ''; const initials = who.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');
  return <div className="flex min-h-screen flex-col md:flex-row">
    <div className="w-full shrink-0 border-b border-line bg-white md:w-64 md:border-b-0 md:border-r"><nav aria-label="Main" className="flex flex-col px-3 py-5 md:sticky md:top-0 md:h-screen md:overflow-y-auto">
      <div className="mb-7 px-3"><Logo /></div>
      {isConsultant && <Group t="Ertha workspace">{L('/overview', 'Overview')}{L('/clients', 'Client organisations')}{L('/approvals', 'Pending approvals')}</Group>}
      <Group t={isConsultant ? 'Client workspace' : 'Workspace'}>{L('/dashboard', 'Dashboard')}{L('/esg', 'ESG data')}{L('/frameworks', 'Frameworks')}{L('/targets', 'Targets')}{L('/records', 'Activity register')}{L('/upload', 'Upload bill', edit)}{L('/records/new', 'New record', edit)}{L('/quality', 'Data quality')}{L('/factors', 'Emission factors')}{L('/reports', 'Reports')}{L('/settings', 'Organisation')}{L('/users', 'Users', mgr)}</Group>
      <div className="mt-auto rounded-xl border border-line bg-mist/70 p-3"><div className="flex items-center gap-2.5"><span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-navy text-xs font-semibold text-white">{initials}</span><div className="min-w-0 truncate text-xs font-medium text-charcoal" title={who}>{who}</div></div>
        <Link href="/guide" className="mt-2.5 block w-full rounded-lg border border-forest bg-white px-2 py-1.5 text-center text-xs font-semibold text-forest transition hover:bg-tint">Guide: how to use CarbonHub</Link><button onClick={signOut} className="mt-2.5 w-full rounded-lg border border-line bg-white px-2 py-1.5 text-xs font-semibold text-charcoal transition hover:border-forest/40 hover:text-forest">Sign out</button></div></nav></div>
    <div className="flex min-w-0 flex-1 flex-col">
      {W.some((w) => path.startsWith(w)) && <header className="sticky top-0 z-10 flex min-h-14 flex-wrap items-center gap-3 border-b border-line bg-white/90 px-6 py-2.5 backdrop-blur"><label className="flex items-center gap-2 text-xs font-medium text-sage">Organisation <select aria-label="Organisation" className="rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-medium text-navy outline-none focus:border-forest focus:ring-3 focus:ring-forest/15" value={org} onChange={(e) => setOrg(e.target.value)}>{ctx?.orgs.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>{role && <span className="rounded-full bg-tint px-2.5 py-0.5 text-xs font-medium text-forest">{String(role).replace(/_/g, ' ')}</span>}</header>}
      <main className="mx-auto w-full max-w-[1400px] min-w-0 flex-1 px-6 py-6">{children}</main></div></div>;
}
