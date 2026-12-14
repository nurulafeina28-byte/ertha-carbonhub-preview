'use client';
import Link from 'next/link'; import { usePathname } from 'next/navigation'; import { useApp } from './Auth'; import { cx, Chip } from './ui';
const W = ['/dashboard', '/scope1', '/scope2', '/scope3', '/records', '/quality', '/factors', '/reports', '/settings', '/users'];
export function Shell({ children }: { children: React.ReactNode }) {
  const { ctx, org, setOrg, role, isConsultant, signOut } = useApp(); const path = usePathname();
  const L = (href: string, label: string, show = true) => show && <Link key={href} href={href} className={cx('block rounded-md px-2 py-1.5 text-sm hover:bg-white/10', (path === href || (href !== '/dashboard' && path.startsWith(href + '/'))) && 'bg-white/20')}>{label}</Link>;
  const edit = ['consultant', 'super_admin', 'client_admin', 'client_data_owner'].includes(role), mgr = ['super_admin', 'consultant', 'client_admin'].includes(role);
  return <div className="flex min-h-screen flex-col md:flex-row">
    <nav aria-label="Main" className="w-full shrink-0 bg-forest p-4 text-white md:w-56"><div className="text-lg font-semibold">Ertha CarbonHub</div><div className="mb-4 text-xs opacity-70">Carbon data management</div>
      {isConsultant && <div className="mb-3"><div className="mb-1 text-[10px] uppercase tracking-wide opacity-60">Ertha workspace</div>{L('/overview', 'Overview')}{L('/clients', 'Client organisations')}{L('/approvals', 'Pending approvals')}</div>}
      <div className="mb-3"><div className="mb-1 text-[10px] uppercase tracking-wide opacity-60">{isConsultant ? 'Client workspace' : 'Workspace'}</div>{L('/dashboard', 'Dashboard')}{L('/scope1', 'Scope 1 emissions')}{L('/scope2', 'Scope 2 emissions')}{L('/scope3', 'Scope 3 emissions')}{L('/records', 'Activity register')}{L('/records/new', 'New record', edit)}{L('/quality', 'Data quality')}{L('/factors', 'Emission factors')}{L('/reports', 'Reports')}{L('/settings', 'Organisation')}{L('/users', 'Users', mgr)}</div>
      <div className="mt-6 border-t border-white/20 pt-3 text-xs"><div className="mb-2 opacity-80">{ctx?.me?.full_name || ctx?.me?.email}</div><button onClick={signOut} className="rounded-md border border-white/40 px-2 py-1 hover:bg-white/10">Sign out</button></div></nav>
    <main className="min-w-0 flex-1 p-5">
      {W.some((w) => path.startsWith(w)) && <div className="mb-4 flex flex-wrap items-center gap-3"><label className="text-xs text-sage">Organisation <select aria-label="Organisation" className="ml-1 rounded-md border border-line bg-white px-2 py-1.5 text-sm text-charcoal" value={org} onChange={(e) => setOrg(e.target.value)}>{ctx?.orgs.map((o: any) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>{role && <Chip s="draft" label={String(role).replace(/_/g, ' ')} />}</div>}
      {children}</main></div>;
}
