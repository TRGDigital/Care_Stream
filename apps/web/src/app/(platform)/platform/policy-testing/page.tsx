'use client'

// Policy testing (redesigned, CS-1001 first). A policy is tested against the DUTIES a policy of its type must state:
//   regulation wording  ->  duties you approve (one list per policy type)  ->  the policy, read once  ->  a report
// Every duty is tied to the exact wording of a regulation record. Nothing reaches a home until you approve it.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { usePlatformAuth } from '@/hooks/use-platform-auth'
import { PlatformShell } from '@/components/platform-shell'
import { Loader2, FlaskConical, Check, Trash2, Sparkles, Play, EyeOff } from 'lucide-react'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

type Duty = { id: string; policy_type: string; regulation_key: string; text: string; source_label: string; source_url: string; source_text: string; status: 'draft' | 'approved' }
type Type = { key: string; label: string; group: string }
type Reg = { reference_key: string; official_name: string; authority_basis: string; has_requirements: boolean }
type Overview = { types: Type[]; duties: Duty[]; regulations: Reg[] }
type PolicyRow = { id: string; name: string; policy_type: string; suggested_types: string[] }
type Res = { id: string; text: string; verdict: 'covered' | 'partly' | 'missing' | 'elsewhere'; quote: string; note: string; suggested_wording: string; source_label: string; source_url: string; source_text: string; elsewhere?: Array<{ policy_name: string; verdict: string; quote: string }> }
type Report = { policy_type: string; total: number; covered: number; partly: number; missing: number; elsewhere: number; closed_elsewhere: number; gaps: number; text_chars: number; text_start: string; prompt_hash: string; results: Res[] }

const VERDICT: Record<string, { label: string; cls: string }> = {
  covered: { label: 'Covered', cls: 'bg-green-50 text-green-700' }, partly: { label: 'Partly', cls: 'bg-amber-50 text-amber-800' },
  missing: { label: 'Missing', cls: 'bg-red-50 text-red-700' }, elsewhere: { label: 'Belongs elsewhere', cls: 'bg-gray-100 text-neutral-mid' },
}
const FOCUS = ['falls', 'safeguarding', 'medication']

export default function PolicyTestingPage() {
  const token = usePlatformAuth()
  const [view, setView] = useState<'duties' | 'test'>('duties')
  const [data, setData] = useState<Overview | null>(null)
  const [type, setType] = useState('falls')
  const [reg, setReg] = useState('')
  const [regQuery, setRegQuery] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState('')
  const [policies, setPolicies] = useState<PolicyRow[] | null>(null)
  const [policyId, setPolicyId] = useState('')
  const [report, setReport] = useState<{ r: Report; name: string } | null>(null)
  const [edit, setEdit] = useState<{ id: string; text: string } | null>(null)
  const [cov, setCov] = useState<Array<{ reference_key: string; official_name: string; has_requirements: boolean; read_at: string | null; duties_made: number }> | null>(null)
  const [progress, setProgress] = useState('')

  const call = useCallback(async (path: string, init: RequestInit = {}) => {
    const r = await fetch(`${API_URL}/admin/policy-testing${path}`, { ...init, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j?.error?.message ?? 'Something went wrong.')
    return j.data
  }, [token])
  const load = useCallback(async () => { if (!token) return; try { setData(await call('/duties')) } catch (e: any) { setMsg(e.message) } }, [token, call])
  useEffect(() => { void load() }, [load])
  const loadCov = useCallback(() => { if (view === 'duties' && token) call(`/duties/coverage?type=${type}`).then(d => setCov(d.regulations)).catch(e => { setCov([]); setMsg(e.message) }) }, [view, type, token, call])
  useEffect(() => { setCov(null); loadCov() }, [loadCov])
  useEffect(() => { if (view === 'test' && token && !policies) call('/duties/policies').then(d => setPolicies(d.policies)).catch(e => setMsg(e.message)) }, [view, token, policies, call])

  async function run(label: string, fn: () => Promise<string | void>) {
    setBusy(label); setMsg('')
    try { const m = await fn(); if (m) setMsg(m); await load() } catch (e: any) { setMsg(e.message) } finally { setBusy('') }
  }

  const types = useMemo(() => {
    const t = data?.types ?? []
    return [...t.filter(x => FOCUS.includes(x.key)).sort((a, b) => FOCUS.indexOf(a.key) - FOCUS.indexOf(b.key)), ...t.filter(x => !FOCUS.includes(x.key))]
  }, [data])
  const duties = (data?.duties ?? []).filter(d => d.policy_type === type)
  const approved = duties.filter(d => d.status === 'approved').length
  const regs = useMemo(() => (data?.regulations ?? []).filter(r => !regQuery || r.official_name.toLowerCase().includes(regQuery.toLowerCase())).slice(0, 60), [data, regQuery])
  const byReg = useMemo(() => duties.reduce<Record<string, Duty[]>>((m, d) => { (m[d.source_label || d.regulation_key] ??= []).push(d); return m }, {}), [duties])
  const count = (k: string) => (data?.duties ?? []).filter(d => d.policy_type === k && d.status === 'approved').length

  const test = (pid: string, pt: string) => run('test', async () => {
    setReport(null)
    const d = await call('/duties/test', { method: 'POST', body: JSON.stringify({ policy_id: pid, policy_type: pt }) })
    setReport({ r: d.report, name: d.policy_name })
  })

  return (
    <PlatformShell>
      <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-neutral-dark"><FlaskConical size={22} />Policy testing</h1>
          <p className="mt-1 text-sm text-neutral-mid">A policy is tested against the duties a policy of its type must state. Each duty rests on the exact wording of a regulation, and nothing is used until you approve it. A policy is read once, and a duty that belongs in a procedure is not counted as a gap.</p>
        </div>
        <div className="flex gap-2">
          {(['duties', 'test'] as const).map(v => <button key={v} onClick={() => setView(v)} className={`rounded-full px-4 py-2 text-sm font-semibold ${view === v ? 'bg-teal text-white' : 'border border-gray-200 text-neutral-dark'}`}>{v === 'duties' ? 'Duties' : 'Test a policy'}</button>)}
        </div>
        {msg && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{msg}</p>}
        {!data && !msg && <div className="flex justify-center p-12"><Loader2 className="animate-spin text-neutral-mid" /></div>}

        {data && view === 'duties' && (
          <div className="space-y-5">
            <section className="rounded-2xl border border-gray-100 bg-white p-5">
              <label htmlFor="pt-type" className="text-sm font-semibold text-neutral-dark">Policy type</label>
              <select id="pt-type" value={type} onChange={e => setType(e.target.value)} className="mt-1 w-full rounded-xl border border-gray-200 p-2 text-sm">
                {types.map(t => <option key={t.key} value={t.key}>{t.label} ({count(t.key)} approved)</option>)}
              </select>
              <p className="mt-2 text-xs text-neutral-mid">Start with Falls, Safeguarding adults and Medication and medicines. {approved} approved for this type.</p>
            </section>

            <section className="rounded-2xl border border-teal bg-teal-light p-5">
              <h2 className="text-lg font-bold text-neutral-dark">Read every regulation for this policy type</h2>
              <p className="mt-1 text-sm text-neutral-dark">Every regulation is read in full for {types.find(t => t.key === type)?.label ?? 'this type'}. Nothing is chosen by its title or by a keyword: the drafter reads each requirement and keeps only the duties a policy of this type must state. A regulation that says nothing relevant gives none, and repeats are skipped. Regulations already read are not read again.</p>
              {cov === null ? <Loader2 className="mt-3 animate-spin text-neutral-mid" /> : (() => {
                const readable = cov.filter(c => c.has_requirements), done = readable.filter(c => c.read_at), todo = readable.filter(c => !c.read_at), none = cov.filter(c => !c.has_requirements)
                return (
                  <>
                    <p className="mt-3 text-sm font-semibold text-neutral-dark">{done.length} of {readable.length} regulations read{done.length ? `, ${done.filter(c => c.duties_made > 0).length} gave duties` : ''}.</p>
                    {none.length > 0 && <p className="mt-1 text-xs text-amber-900">{none.length} regulations have no requirements recorded, so they cannot be read yet: {none.slice(0, 6).map(c => c.official_name).join('; ')}{none.length > 6 ? ` and ${none.length - 6} more` : ''}. Add their requirements in Regulations and they will be read next time.</p>}
                    <button disabled={!!busy || todo.length === 0} onClick={() => run('auto', async () => {
                      let made = 0, skipped = 0, failed = 0, next = 0, finished = 0, firstError = ''
                      const worker = async () => {
                        while (next < todo.length) {
                          const c = todo[next++]
                          try { const d = await call('/duties/draft', { method: 'POST', body: JSON.stringify({ regulation_key: c.reference_key, policy_type: type }) }); made += d.created.length; skipped += d.skipped_duplicates } catch (e: any) { failed++; if (!firstError) firstError = e?.message ?? '' }
                          finished++; setProgress(`Read ${finished} of ${todo.length}: ${c.official_name}`)
                        }
                      }
                      await worker()   // one at a time, so a duty that two regulations both support is only drafted once
                      setProgress(''); loadCov()
                      return `Read ${todo.length - failed} regulations and drafted ${made} duties${skipped ? `, skipped ${skipped} repeats` : ''}${failed ? `. ${failed} could not be read this time: press the button again to retry them. The first problem was: ${firstError}` : ''}. Check each duty and its source before approving.`
                    })} className="mt-3 inline-flex items-center gap-2 rounded-full bg-teal px-5 py-2 text-sm font-semibold text-white disabled:opacity-40">
                      {busy === 'auto' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}{todo.length === 0 ? 'Every regulation has been read' : done.length ? `Read the ${todo.length} not yet read` : `Read all ${todo.length} regulations`}
                    </button>
                    {progress && <p className="mt-2 text-xs font-semibold text-neutral-dark">{progress}</p>}
                  </>
                )
              })()}
            </section>

            <section className="rounded-2xl border border-gray-100 bg-white p-5">
              <h2 className="text-lg font-bold text-neutral-dark">Or draft from one regulation</h2>
              <p className="mt-1 text-xs text-neutral-mid">The drafter writes only the duties this regulation record supports for this type, up to 10. A duty without wording in the record is dropped, and one that repeats a duty already on the list is skipped.</p>
              <input value={regQuery} onChange={e => setRegQuery(e.target.value)} placeholder="Search regulations" aria-label="Search regulations" className="mt-3 w-full rounded-xl border border-gray-200 p-2 text-sm" />
              <select value={reg} onChange={e => setReg(e.target.value)} aria-label="Regulation" className="mt-2 w-full rounded-xl border border-gray-200 p-2 text-sm">
                <option value="">Choose a regulation</option>
                {regs.map(r => <option key={r.reference_key} value={r.reference_key} disabled={!r.has_requirements}>{r.official_name}{r.has_requirements ? '' : ' (no requirements recorded)'}</option>)}
              </select>
              <button disabled={!reg || !!busy} onClick={() => run('draft', async () => { const d = await call('/duties/draft', { method: 'POST', body: JSON.stringify({ regulation_key: reg, policy_type: type }) }); return `Drafted ${d.created.length} duties${d.skipped_duplicates ? `, skipped ${d.skipped_duplicates} that repeat existing ones` : ''}. Check each one and its source before approving.` })} className="mt-3 inline-flex items-center gap-2 rounded-full bg-teal px-5 py-2 text-sm font-semibold text-white disabled:opacity-40">
                {busy === 'draft' ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}Draft duties
              </button>
            </section>

            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold text-neutral-dark">Duties ({duties.length})</h2>
                {duties.some(d => d.status === 'draft') && <button disabled={!!busy} onClick={() => run('all', async () => { for (const d of duties.filter(x => x.status === 'draft')) await call(`/duties/${d.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'approved' }) }) })} className="rounded-full border border-teal px-4 py-1.5 text-sm font-semibold text-teal-dark">Approve all drafts</button>}
              </div>
              {duties.length === 0 && <p className="rounded-2xl border border-gray-100 bg-white p-5 text-sm text-neutral-mid">No duties yet for this policy type. Draft some from a regulation above.</p>}
              {Object.entries(byReg).map(([label, list]) => (
                <div key={label} className="rounded-2xl border border-gray-100 bg-white p-5">
                  <h3 className="text-sm font-bold text-neutral-dark">{label}</h3>
                  <ul className="mt-3 space-y-3">
                    {list.map(d => (
                      <li key={d.id} className="rounded-xl border border-gray-100 p-3">
                        {edit?.id === d.id ? (
                          <div className="space-y-2">
                            <textarea value={edit.text} onChange={e => setEdit({ id: d.id, text: e.target.value })} rows={2} className="w-full rounded-xl border border-gray-200 p-2 text-sm" aria-label="Duty wording" />
                            <div className="flex gap-2">
                              <button onClick={() => run('save', async () => { await call(`/duties/${d.id}`, { method: 'PATCH', body: JSON.stringify({ text: edit.text }) }); setEdit(null) })} className="rounded-full bg-teal px-4 py-1.5 text-sm font-semibold text-white">Save</button>
                              <button onClick={() => setEdit(null)} className="rounded-full border border-gray-200 px-4 py-1.5 text-sm font-semibold">Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <p className="text-sm text-neutral-dark">{d.text}</p>
                            {d.source_text && <p className="mt-1 text-xs italic text-neutral-mid">Source wording: {d.source_text}</p>}
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <span className={`rounded-full px-3 py-0.5 text-xs font-semibold ${d.status === 'approved' ? 'bg-teal-light text-teal-dark' : 'bg-amber-50 text-amber-800'}`}>{d.status === 'approved' ? 'Approved' : 'Draft'}</span>
                              {d.status === 'draft' ? <button disabled={!!busy} onClick={() => run('a', async () => { await call(`/duties/${d.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'approved' }) }) })} className="inline-flex items-center gap-1 rounded-full bg-teal px-3 py-1 text-xs font-semibold text-white"><Check size={13} />Approve</button>
                                : <button disabled={!!busy} onClick={() => run('a', async () => { await call(`/duties/${d.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'draft' }) }) })} className="inline-flex items-center gap-1 rounded-full border border-gray-200 px-3 py-1 text-xs font-semibold"><EyeOff size={13} />Back to draft</button>}
                              <button onClick={() => setEdit({ id: d.id, text: d.text })} className="rounded-full border border-gray-200 px-3 py-1 text-xs font-semibold">Edit</button>
                              <button disabled={!!busy} aria-label="Delete duty" onClick={() => run('d', async () => { await call(`/duties/${d.id}`, { method: 'DELETE' }) })} className="ml-auto inline-flex items-center gap-1 rounded-full border border-gray-200 px-3 py-1 text-xs font-semibold text-red-700"><Trash2 size={13} />Delete</button>
                            </div>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          </div>
        )}

        {data && view === 'test' && (
          <div className="space-y-5">
            <section className="rounded-2xl border border-gray-100 bg-white p-5">
              <h2 className="text-lg font-bold text-neutral-dark">Test one of your policies</h2>
              <p className="mt-1 text-xs text-neutral-mid">Uses the policies in your own account (CS-1001) and the approved duties for the type you choose. Nothing is saved. Use it to check the judge on a policy you know is sound.</p>
              {!policies && <Loader2 className="mt-3 animate-spin text-neutral-mid" />}
              {policies && (<>
                <select value={policyId} onChange={e => { setPolicyId(e.target.value); const p = policies.find(x => x.id === e.target.value); if (p?.suggested_types[0]) setType(p.suggested_types[0]) }} aria-label="Policy" className="mt-3 w-full rounded-xl border border-gray-200 p-2 text-sm">
                  <option value="">Choose a policy</option>
                  {policies.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                </select>
                <select value={type} onChange={e => setType(e.target.value)} aria-label="Policy type" className="mt-2 w-full rounded-xl border border-gray-200 p-2 text-sm">
                  {types.map(t => <option key={t.key} value={t.key}>{t.label} ({count(t.key)} approved duties)</option>)}
                </select>
                <button disabled={!policyId || !!busy || count(type) === 0} onClick={() => test(policyId, type)} className="mt-3 inline-flex items-center gap-2 rounded-full bg-teal px-5 py-2 text-sm font-semibold text-white disabled:opacity-40">
                  {busy === 'test' ? <Loader2 size={15} className="animate-spin" /> : <Play size={15} />}Run the test
                </button>
                {count(type) === 0 && <p className="mt-2 text-xs text-amber-800">This type has no approved duties yet. Approve some on the Duties tab first.</p>}
              </>)}
            </section>

            {report && (
              <section className="space-y-4">
                <div className="rounded-2xl border border-gray-100 bg-white p-5">
                  <h2 className="text-lg font-bold text-neutral-dark">{report.name}</h2>
                  <p className="mt-1 text-sm text-neutral-dark">Covers {report.r.covered} of {report.r.total} duties{report.r.partly ? `, ${report.r.partly} partly` : ''}{report.r.elsewhere ? `, ${report.r.elsewhere} belong in a procedure or another document` : ''}. {report.r.gaps} {report.r.gaps === 1 ? 'is' : 'are'} not covered anywhere in the library{report.r.closed_elsewhere ? ` (${report.r.closed_elsewhere} more covered in other policies)` : ''}.</p>
                  <p className="mt-2 text-xs text-neutral-mid">Check that the text was read properly: {report.r.text_chars.toLocaleString('en-GB')} characters. It starts: &ldquo;{report.r.text_start}&rdquo; · judge version {report.r.prompt_hash}</p>
                </div>
                <ul className="space-y-3">
                  {report.r.results.map(x => (
                    <li key={x.id} className="rounded-2xl border border-gray-100 bg-white p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="min-w-0 flex-1 text-sm font-semibold text-neutral-dark">{x.text}</p>
                        <span className={`rounded-full px-3 py-0.5 text-xs font-semibold ${VERDICT[x.verdict]?.cls}`}>{VERDICT[x.verdict]?.label}</span>
                      </div>
                      {x.note && <p className="mt-1 text-sm text-neutral-mid">{x.note}</p>}
                      {x.quote && <p className="mt-1 text-xs italic text-neutral-dark">In the policy: &ldquo;{x.quote}&rdquo;</p>}
                      {x.elsewhere?.map(e => <p key={e.policy_name} className="mt-1 text-xs text-teal-dark">{e.verdict === 'covered' ? 'Covered' : 'Partly covered'} in {e.policy_name}: &ldquo;{e.quote}&rdquo;</p>)}
                      {x.suggested_wording && <p className="mt-2 rounded-xl bg-gray-50 p-2 text-xs text-neutral-dark">Suggested wording: {x.suggested_wording}</p>}
                      <p className="mt-2 text-[11px] text-neutral-mid">{x.source_label}{x.source_text ? `: ${x.source_text}` : ''}</p>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </div>
    </PlatformShell>
  )
}
