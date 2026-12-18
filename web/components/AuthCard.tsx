'use client';
import { useEffect, useState } from 'react'; import Link from 'next/link'; import { useRouter } from 'next/navigation'; import { getConfig, getSb } from '@/lib/api'; import { useApp } from './Auth'; import { Btn, inp, Field, ErrorBox, OkBox, cx } from './ui'; import { Logo } from './Shell';
// Sign-in layout (2026-12-18, after the client's reference): form on a soft panel on the left, an original blue line drawing on the right.
const inpA = 'w-full rounded-xl border-[1.5px] border-forest/70 bg-surface px-4 py-3 text-[0.9375rem] text-charcoal outline-none transition placeholder:text-sage/60 focus:border-forest focus:ring-3 focus:ring-forest/15';
// Oblique "box": front face and top outlined, right side filled in blue, like isometric data blocks.
function Box({ x, y, w, h, d = 34 }: { x: number; y: number; w: number; h: number; d?: number }) {
  const o = d * 0.85; // depth offset up and to the right
  return <g strokeWidth="1.6" stroke="currentColor" strokeLinejoin="round">
    <path d={`M${x + w} ${y}l${o} ${-o}v${h}l${-o} ${o}Z`} fill="currentColor" />
    <path d={`M${x} ${y}l${o} ${-o}h${w}l${-o} ${o}Z`} fill="var(--color-surface)" />
    <rect x={x} y={y} width={w} height={h} fill="var(--color-surface)" /></g>;
}
const Illustration = () => <svg aria-hidden="true" viewBox="0 0 520 560" className="h-auto w-full max-w-[560px] text-forest">
  <g stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M40 150v120M33 158h14M480 120v410M480 70v24M150 380v40M300 60v40" /></g>
  <path d="M478 58h4v-26h-4Z" fill="currentColor" />
  <Box x={70} y={330} w={260} h={40} d={64} />
  <Box x={120} y={220} w={70} h={110} d={30} />
  <Box x={205} y={150} w={70} h={180} d={30} />
  <Box x={290} y={95} w={70} h={235} d={30} />
  <Box x={380} y={300} w={90} h={70} d={48} />
  <Box x={150} y={440} w={150} h={80} d={48} />
  <g fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M125 200c40-20 80-55 120-80s70-45 105-60" strokeDasharray="5 6" /><circle cx="350" cy="60" r="5" fill="var(--color-surface)" /></g>
</svg>;
const Frame = ({ title, children }: { title: string; children: React.ReactNode }) => <div className="grid min-h-screen lg:grid-cols-2">
  <div className="flex items-center justify-center bg-soft px-6 py-12"><div className="w-full max-w-[440px]">
    <div className="mb-10 flex items-start justify-between gap-4"><div><div className="text-[1.75rem] font-semibold leading-tight tracking-tight text-navy">Ertha <span className="text-forest">Sphere</span></div><div className="mt-1 text-[0.9375rem] text-sage">Carbon data management by Ertha Energy.</div></div><Logo mark /></div>
    <h1 className="mb-6 text-xl font-semibold text-navy">{title}</h1>{children}</div></div>
  <div className="hidden items-center justify-center bg-surface p-12 lg:flex"><Illustration /></div></div>;

const DEMO = [['demo1', 'Ertha super administrator'], ['demo2', 'Ertha carbon consultant'], ['demo3', 'Client administrator'], ['demo4', 'Client data owner'], ['demo5', 'Client management']];
export function Login() { const r = useRouter(); const [demo, setDemo] = useState(false); useEffect(() => { getConfig().then((c) => setDemo(!!c.demo)).catch(() => {}); }, []); const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [show, setShow] = useState(false);
  const go = async () => { setErr(''); setBusy(true); const { error } = await (await getSb()).auth.signInWithPassword({ email: email.trim(), password: pw }); setBusy(false); if (error) setErr(error.message); else r.replace('/'); };
  return <Frame title="Sign in to your workspace">{err && <ErrorBox>{err}</ErrorBox>}<div className="space-y-5"><label className="block text-[0.9375rem] text-navy">Email<input className={cx(inpA, 'mt-2')} type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></label><label className="block text-[0.9375rem] text-navy">Password<span className="relative mt-2 block"><input className={cx(inpA, 'pr-12')} type={show ? 'text' : 'password'} autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && go()} /><button type="button" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute inset-y-0 right-0 grid w-12 place-items-center text-forest"><svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" />{!show && <path d="M4 4l16 16" />}</svg></button></span></label><div className="flex justify-end"><Link className="text-sm font-medium text-forest hover:underline" href="/forgot">Forgot password?</Link></div><Btn kind="primary" className="w-full !rounded-xl py-3 text-[0.9375rem]" onClick={go} disabled={busy || !email || !pw}>{busy ? 'Signing in…' : 'Sign in'}</Btn></div>{demo && <div className="mt-8 space-y-1 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-950" aria-label="Demo accounts"><b className="block">PREVIEW: sign-in accounts for trying each role, mock sign-in service (not real authentication).</b> Password for all: <code>correct-horse</code>{DEMO.map(([u, l]) => <div key={u}><button type="button" className="font-medium text-forest underline" onClick={() => setEmail(`${u}@example.invalid`)}>{u}@example.invalid</button> {l}</div>)}</div>}</Frame>; }
export function Forgot() { const [email, setEmail] = useState(''), [msg, setMsg] = useState(''), [err, setErr] = useState('');
  const send = async () => { setErr(''); setMsg(''); if (!/^\S+@\S+\.\S+$/.test(email)) return setErr('Enter a valid email address.'); const { error } = await (await getSb()).auth.resetPasswordForEmail(email.trim(), { redirectTo: `${location.origin}/reset-password` }); if (error) setErr(error.message); else setMsg('If that email is registered, a reset link has been sent.'); };
  return <Frame title="Reset your password">{err && <ErrorBox>{err}</ErrorBox>}{msg && <OkBox>{msg}</OkBox>}<div className="space-y-4"><Field label="Email"><input className={inp} type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field><Btn kind="primary" onClick={send}>Send reset link</Btn> <Link className="ml-2 text-sm text-forest underline" href="/login">Back to sign in</Link></div></Frame>; }
export function SetPassword({ mode }: { mode: 'invite' | 'recovery' }) { const r = useRouter(); const { session, ready, clearFlow } = useApp(); const [pw, setPw] = useState(''), [pw2, setPw2] = useState(''), [err, setErr] = useState('');
  const save = async () => { setErr(''); if (pw.length < 8) return setErr('Use at least 8 characters.'); if (pw !== pw2) return setErr('Passwords do not match.'); const { error } = await (await getSb()).auth.updateUser({ password: pw }); if (error) return setErr(error.message); history.replaceState(null, '', location.pathname); clearFlow(); r.replace('/'); };
  const t = mode === 'invite' ? 'Accept your invitation: choose a password' : 'Choose a new password';
  if (ready && !session) return <Frame title={t}><ErrorBox>This link is invalid or has expired. Request a new one from your administrator, or use “Forgot password”.</ErrorBox><Link className="text-sm text-forest underline" href="/login">Go to sign in</Link></Frame>;
  return <Frame title={t}>{err && <ErrorBox>{err}</ErrorBox>}<div className="space-y-4"><Field label="New password (min 8 characters)"><input className={inp} type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field><Field label="Confirm password"><input className={inp} type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field><Btn kind="primary" onClick={save}>{mode === 'invite' ? 'Activate account' : 'Save password'}</Btn></div></Frame>; }
