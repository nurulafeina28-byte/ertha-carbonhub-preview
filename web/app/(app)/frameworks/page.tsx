'use client';
// Step 3: reporting frameworks. Completeness of each disclosure from APPROVED data, written answers, and draft reports. Never a compliance claim.
import Link from 'next/link'; import { Fragment, useState } from 'react';
import { api, download, MANAGER_ROLES } from '@/lib/api'; import { useApp } from '@/components/Auth';
import { Btn, Card, Chip, Empty, ErrorBox, Grid, Spinner, Stat, Table, Td, inp, useAsync, useFlash } from '@/components/ui';
const ST: Record<string, [string, string]> = { complete: ['approved', 'Complete'], partial: ['clarification_required', 'Partial'], missing: ['rejected', 'Missing'] };
const num = (v: number | null) => (v === null ? '–' : (+v).toLocaleString('en-GB', { maximumFractionDigits: 3 }));
export default function Page() {
  const { org, role } = useApp(); const fl = useFlash(); const [period, setPeriod] = useState(''); const [showSet, setShowSet] = useState(false); const [open, setOpen] = useState(''); const [text, setText] = useState(''); const [busy, setBusy] = useState('');
  const fws = useAsync(() => api('GET', `/api/frameworks?org=${org}`), [org]); const d = useAsync(() => api('GET', `/api/frameworks/disclosures?org=${org}${period ? `&period=${period}` : ''}`), [org, period]);
  const canSet = MANAGER_ROLES.includes(role); const data = d.data; const closed = data?.period?.status === 'closed';
  const toggle = (f: any) => fl.run(async () => { await api('PUT', `/api/frameworks?org=${org}`, { framework: f.framework, active: !f.active }); fws.reload(); d.reload(); });
  const edit = (x: any) => { setOpen(open === x.id ? '' : x.id); setText(x.response?.text ?? ''); };
  const save = (x: any, status: string) => fl.run(async () => { await api('PUT', `/api/frameworks/responses?org=${org}`, { period_id: data.period.id, disclosure_id: x.id, response: text, status }); setOpen(''); d.reload(); }, status === 'ready' ? 'Answer saved and marked ready.' : 'Draft answer saved.');
  const get = (fw: string, fmt: string) => fl.run(async () => { setBusy(fw + fmt); try { await download(`/api/frameworks/report?org=${org}&period=${data.period.id}&framework=${fw}&format=${fmt}`, `${fw}_draft_report.${fmt}`); } finally { setBusy(''); } }, `${fmt.toUpperCase()} downloaded.`);
  return <><h1 className="mb-1 text-xl font-semibold">Reporting frameworks</h1>
    <p className="mb-3 text-xs text-sage">See which disclosures of GRI, Bursa Malaysia, IFRS S1/S2 (NSRF) and SEDG your approved data already covers, write the narrative answers, and download a draft report. Only approved data is used. &quot;Complete&quot; means Ertha Sphere has the information a disclosure asks for; it is not a statement that the report complies with the framework.</p>
    <div className="mb-3 flex flex-wrap items-center gap-2"><label className="text-xs font-medium text-sage">Reporting period <select aria-label="Framework period" className={inp + ' !w-auto'} value={period || data?.period?.id || ''} onChange={(e) => setPeriod(e.target.value)}>{(data?.periods ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.label}{p.status === 'closed' ? ' (closed)' : ''}</option>)}</select></label>
      {canSet && <Btn onClick={() => setShowSet(!showSet)}>{showSet ? 'Hide framework settings' : 'Choose frameworks'}</Btn>}</div>
    {(fws.error || d.error) && <ErrorBox>{fws.error || d.error}</ErrorBox>}{fl.node}
    {showSet && canSet && <Card title="Frameworks this organisation reports against">{fws.loading ? <Spinner /> : <Table head={['Report?', 'Framework', 'Edition', 'Disclosures']}>{fws.data.map((f: any) => <tr key={f.framework}><Td><input type="checkbox" aria-label={`Report ${f.framework}`} checked={f.active} onChange={() => toggle(f)} /></Td><Td>{f.name}</Td><Td>{f.edition}</Td><Td>{f.disclosures}</Td></tr>)}</Table>}</Card>}
    {d.loading && !data ? <Spinner /> : data && (!data.period ? <Card><Empty>This organisation has no reporting period yet.</Empty></Card> : !data.frameworks.length ? <Card><Empty>No frameworks chosen yet.{canSet ? ' Use "Choose frameworks" to pick them.' : ' Ask your consultant or administrator to choose them.'}</Empty></Card>
      : data.frameworks.map((f: any) => <Card key={f.framework} title={`${f.name}: ${data.period.label}`}>
        <Grid min={150}><Stat label="Complete" value={`${f.counts.complete} of ${f.total}`} /><Stat label="Partial" value={String(f.counts.partial)} /><Stat label="Missing" value={String(f.counts.missing)} /></Grid>
        <div className="my-3 h-2 w-full rounded bg-mist" aria-hidden="true"><div className="h-2 rounded bg-forest" style={{ width: `${f.total ? Math.round((f.counts.complete / f.total) * 100) : 0}%` }} /></div>
        <div className="mb-3 flex flex-wrap items-center gap-2"><span className="text-xs font-medium text-sage">Draft report:</span>{['pdf', 'xlsx', 'csv'].map((x) => <Btn key={x} onClick={() => get(f.framework, x)} disabled={!!busy}>{busy === f.framework + x ? 'Preparing…' : `Download ${f.framework} ${x === 'xlsx' ? 'Excel' : x.toUpperCase()}`}</Btn>)}</div>
        <Table head={['Code', 'Disclosure', 'Status', 'Figures from approved data', 'What is missing', 'Written answer']}>{f.disclosures.map((x: any) => <Fragment key={x.id}><tr>
          <Td><span className="font-medium">{x.code}</span></Td><Td><div>{x.title}</div><div className="text-xs text-sage">{x.requirement}</div>{x.note && <div className="text-xs text-sage">Note: {x.note}</div>}</Td>
          <Td><Chip s={ST[x.status][0]} label={ST[x.status][1]} /></Td>
          <Td>{x.values.length ? <ul className="text-xs">{x.values.map((v: any, i: number) => <li key={i}>{v.label}: <b>{num(v.value)}</b> {v.unit}</li>)}</ul> : <span className="text-xs text-sage">{x.source === 'narrative' ? 'Written answer' : '–'}</span>}</Td>
          <Td><span className="text-xs">{x.gaps.join(' ') || '–'}</span></Td>
          <Td>{x.response?.text ? <div className="text-xs"><Chip s={x.response.status === 'ready' ? 'approved' : 'draft'} label={x.response.status === 'ready' ? 'Ready' : 'Draft'} /> <span className="line-clamp-2">{x.response.text}</span></div> : <span className="text-xs text-sage">None</span>}
            {canSet && !closed && <div className="mt-1"><Btn onClick={() => edit(x)}>{open === x.id ? 'Close' : x.response?.text ? 'Edit answer' : 'Write answer'}</Btn></div>}</Td></tr>
          {open === x.id && <tr><td colSpan={6} className="bg-mist/40 p-3"><textarea aria-label={`Answer ${x.code}`} className={inp + ' min-h-28'} value={text} onChange={(e) => setText(e.target.value)} maxLength={20000} placeholder="Write the narrative or the extra breakdown this disclosure asks for." />
            <div className="mt-2 flex gap-2"><Btn onClick={() => save(x, 'draft')}>Save draft</Btn><Btn kind="primary" onClick={() => save(x, 'ready')}>Save and mark ready</Btn></div></td></tr>}</Fragment>)}</Table>
        {closed && <p className="mt-2 text-xs text-sage">This period is closed, so answers cannot change. A consultant can reopen it on the Organisation page.</p>}
      </Card>))}
    <p className="text-xs text-sage">Figures come from the <Link className="text-forest underline" href="/dashboard">carbon inventory</Link> and <Link className="text-forest underline" href="/esg">ESG data</Link>. To fill a gap, add and approve the data there, or write an answer here.</p></>;
}
