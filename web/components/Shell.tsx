'use client';
import { DisplaySettings } from './Display';
import { useEffect, useState } from 'react'; import Link from 'next/link'; import { usePathname } from 'next/navigation'; import { useApp } from './Auth'; import { cx } from './ui';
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
export const Logo = ({ light, mark }: { light?: boolean; mark?: boolean }) => <div className="flex items-center gap-2.5"><svg aria-hidden="true" viewBox="0 0 64 64" className={mark ? 'h-16 w-16 shrink-0' : 'h-11 w-11 shrink-0'}><defs><radialGradient id={light ? 'es-gl' : 'es-g'} cx="35%" cy="30%" r="75%"><stop offset="0" stopColor={light ? '#ffffff' : '#7cc0ff'} /><stop offset="1" stopColor={light ? '#dbeafe' : '#0071e3'} /></radialGradient></defs>
  <g transform="rotate(-22 32 32)"><path d="M2 32A30 10 0 0 1 62 32" fill="none" stroke={light ? '#9fd0ff' : '#5aa9ff'} strokeWidth="3" /></g><circle cx="32" cy="32" r="22" fill={`url(#${light ? 'es-gl' : 'es-g'})`} />
  <g transform="rotate(-22 32 32)"><path d="M2 32A30 10 0 0 0 62 32" fill="none" stroke={light ? '#cfe6ff' : '#0071e3'} strokeWidth="3.4" strokeLinecap="round" /><circle cx="62" cy="32" r="3.6" fill={light ? '#cfe6ff' : '#0071e3'} /></g></svg>{!mark && <span className="leading-tight"><span className={cx('block text-[1rem] font-semibold tracking-tight', light ? 'text-white' : 'text-navy')}>Ertha <span className={light ? 'text-sky-200' : 'text-forest'}>Sphere</span></span><span className={cx('block text-[0.6875rem]', light ? 'text-white/75' : 'text-sage')}>Carbon data management</span></span>}</div>;
const Group = ({ t, children }: { t: string; children: React.ReactNode }) => <div className="mb-6"><div className="mb-2 px-4 text-[0.75rem] font-medium uppercase tracking-[0.06em] text-navy">{t}</div><div className="space-y-1">{children}</div></div>;
export function Shell({ children }: { children: React.ReactNode }) {
  const { ctx, org, setOrg, role, isConsultant, signOut } = useApp(); const path = usePathname(); const [menu, setMenu] = useState(false); useEffect(() => { setMenu(false); }, [path]); // phone only: the menu is folded until it is opened
  const L = (href: string, label: string, show = true) => { if (!show) return null;
    const on = path === href || (href !== '/dashboard' && href !== '/records' && path.startsWith(href + '/')) || (href === '/records' && path.startsWith('/records/') && path !== '/records/new');
    return <Link key={href} href={href} aria-current={on ? 'page' : undefined} className={cx('flex items-center gap-3 rounded-full px-4 py-2.5 text-[0.875rem]', on ? 'bg-forest font-medium text-white' : 'text-sage hover:bg-surface hover:text-navy')}><Icon d={P[href]} />{label}</Link>; };
  const edit = ['consultant', 'super_admin', 'client_admin', 'client_data_owner'].includes(role), mgr = ['super_admin', 'consultant', 'client_admin'].includes(role);
  const who: string = ctx?.me?.full_name || ctx?.me?.email || ''; const initials = who.split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((x) => x[0].toUpperCase()).join('');
  const orgBar = W.some((w) => path.startsWith(w));
  return <div className="flex min-h-screen flex-col md:flex-row">
    <div className="w-full shrink-0 p-3 md:w-[288px] md:p-5 md:pr-0"><nav aria-label="Main" className="relative flex flex-col overflow-hidden rounded-[32px] bg-mist px-4 py-3 md:sticky md:py-7 md:top-5 md:h-[calc(100vh-2.5rem)] md:overflow-y-auto">
      <div aria-hidden="true" className="glow-blue pointer-events-none absolute -bottom-24 -right-24 h-72 w-72" />
      <div className="relative flex items-center justify-between gap-3 px-1 md:mb-9 md:px-3"><Logo /><button type="button" aria-expanded={menu} aria-controls="main-menu" onClick={() => setMenu(!menu)} className="rounded-full bg-surface px-4 py-2 text-sm font-medium text-navy md:hidden">{menu ? 'Close' : 'Menu'}</button></div>
      <div id="main-menu" className={cx('relative flex-1 flex-col pt-6 md:flex md:pt-0', menu ? 'flex' : 'hidden')}>
      {isConsultant && <Group t="Ertha workspace">{L('/overview', 'Overview')}{L('/clients', 'Client organisations')}{L('/approvals', 'Pending approvals')}</Group>}
      <Group t={isConsultant ? 'Client workspace' : 'Workspace'}>{L('/dashboard', 'Dashboard')}{L('/esg', 'ESG data')}{L('/frameworks', 'Frameworks')}{L('/targets', 'Targets')}{L('/records', 'Activity register')}{L('/upload', 'Upload bill', edit)}{L('/records/new', 'New record', edit)}{L('/quality', 'Data quality')}{L('/factors', 'Emission factors')}{L('/reports', 'Reports')}{L('/settings', 'Organisation')}{L('/users', 'Users', mgr)}</Group>
      <div className="relative mt-auto space-y-2 pt-4"><div aria-hidden="true" className="mx-4 mb-4 h-px bg-gradient-to-r from-transparent via-line to-transparent" />
        <Link href="/guide" className="block w-full rounded-full border border-forest bg-surface px-3 py-2 text-center text-xs font-medium text-forest transition hover:bg-tint">Guide: how to use Ertha Sphere</Link><button onClick={signOut} className="w-full rounded-full bg-surface px-3 py-2 text-xs font-medium text-charcoal transition hover:text-forest">Sign out</button></div></div></nav></div>
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="sticky top-0 z-10 flex min-h-16 flex-wrap items-center gap-3 bg-surface/90 px-4 pb-2 pt-3 sm:px-8 sm:pt-5 backdrop-blur">
        {orgBar && <label className="flex min-w-0 max-w-full items-center gap-2 rounded-full bg-mist py-1.5 pl-4 pr-1.5 text-xs text-sage">Organisation <select aria-label="Organisation" className="min-w-0 flex-1 truncate rounded-full bg-surface px-3 py-1.5 text-sm font-medium text-navy outline-none focus:ring-3 focus:ring-forest/20" value={org} onChange={(e) => setOrg(e.target.value)}>{ctx?.orgs.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}
        {orgBar && role && <span className="rounded-full bg-tint px-3 py-1 text-xs font-medium capitalize text-forest">{String(role).replace(/_/g, ' ')}</span>}
        <div className="ml-auto flex items-center gap-4"><DisplaySettings />{edit && orgBar && <Link href="/records/new" title="Add a record" aria-label="Add a record" className="grid h-11 w-11 place-items-center rounded-full bg-forest text-white transition hover:bg-forest-dark"><svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M10 4.5v11M4.5 10h11" /></svg></Link>}
          <div className="flex items-center gap-3"><span aria-hidden="true" className="grid h-11 w-11 place-items-center rounded-full bg-mist text-sm font-semibold text-forest">{initials}</span><div className="leading-tight"><div className="text-xs text-sage">Hello!</div><div className="max-w-[220px] truncate text-sm font-semibold text-navy" title={who}>{who}</div></div></div></div></header>
      <main className="mx-auto w-full max-w-[1400px] min-w-0 flex-1 px-4 pb-10 sm:px-8 pt-4">{children}</main></div></div>;
}
