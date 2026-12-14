'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import './policy-check-home.css'

// The home page policy check: a visitor uploads one policy, the engine reads it (the steps shown are the real steps the API is on),
// and the result card shows COUNTS ONLY. The findings unlock when they create a free account, which claims the check.
// Switched off until the API says it is on (POLICY_CHECK_ENABLED), so this renders nothing until then. No dashes in the copy.
// Wording rule: it finds compliance gaps; it never says a service is or is not compliant, and never talks about a rating.

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'
const PUB = `${API_URL}/public/policy-check`

type Counts = { words: number; regs_in_scope: number; regs_checked: number; reg_names?: string[]; points_checked: number; points_missing: number; out_of_date: number; wording: number; wording_checks?: Array<{ key: string; label: string; count: number }>; total: number }

// The seven wording checks, shown while the engine reads the wording and again with their counts on the result.
const WORDING_CHECKS = ['Vague or ambiguous wording', 'Unclear responsibilities', 'Passive language', 'Missing escalation routes', 'Undefined timeframes', 'Generic statements without practical instructions', 'Excessive jargon']
type Snap = { token: string; status: 'running' | 'done' | 'failed'; policy_name: string; setting: string; setting_label: string; steps: Array<{ label: string; state: 'todo' | 'running' | 'done' | 'skipped' }>; progress: { done: number; total: number }; counts: Counts | null; error: string | null }
type Cfg = { enabled: boolean; turnstile_site_key: string | null; settings: Array<{ key: string; label: string }> }

const Tick = () => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17.5 19 7" /></svg>)
const Lock = () => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>)

declare global { interface Window { turnstile?: { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id?: string) => void } } }

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  let body: any = null
  try { body = await res.json() } catch { /* not json */ }
  if (!res.ok || !body?.success) throw Object.assign(new Error(body?.error?.message ?? 'Something went wrong. Please try again.'), { code: body?.error?.code })
  return body.data as T
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

export function PolicyCheckSection({ initial = null }: { initial?: Cfg | null }) {
  // `initial` comes from the server so the heading, steps and service list are in the page HTML; the browser refreshes it below.
  const [cfg, setCfg] = useState<Cfg | null>(initial)
  const [setting, setSetting] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [consent, setConsent] = useState(false)
  const [trap, setTrap] = useState('')
  const [cf, setCf] = useState('')
  const [snap, setSnap] = useState<Snap | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [drag, setDrag] = useState(false)
  const alive = useRef(true)
  const tsEl = useRef<HTMLDivElement>(null)
  const tsId = useRef<string | undefined>(undefined)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => { api<Cfg>(`${PUB}/config`).then(c => alive.current && setCfg(c)).catch(() => undefined) }, [])

  // The bot check, only when its keys are set.
  useEffect(() => {
    const key = cfg?.turnstile_site_key
    if (!cfg?.enabled || !key) return
    const draw = () => { if (tsEl.current && window.turnstile && !tsId.current) tsId.current = window.turnstile.render(tsEl.current, { sitekey: key, callback: (t: string) => setCf(t), 'expired-callback': () => setCf('') }) }
    if (window.turnstile) { draw(); return }
    const s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true; s.onload = draw
    document.head.appendChild(s)
  }, [cfg])

  const pick = (f: File | null | undefined) => { if (f) { setFile(f); setError('') } }

  const run = useCallback(async () => {
    if (!file || !setting || !consent || busy) return
    setBusy(true); setError('')
    try {
      const fd = new FormData()
      fd.append('file', file); fd.append('setting', setting); fd.append('consent', 'yes'); fd.append('company_website', trap); if (cf) fd.append('cf_token', cf)
      let s = await api<Snap>(PUB, { method: 'POST', body: fd })
      if (!alive.current) return
      setSnap(s)
      // The real steps, one at a time, at least a moment apart so each can be seen.
      while (s.status === 'running' && alive.current) {
        const t0 = Date.now()
        s = await api<Snap>(`${PUB}/${s.token}/step`, { method: 'POST' })
        if (!alive.current) return
        await wait(Math.max(0, 900 - (Date.now() - t0)))
        setSnap(s)
      }
    } catch (e: any) {
      setError(e?.message ?? 'Something went wrong. Please try again.')
      setSnap(null)
      if (window.turnstile && tsId.current) { window.turnstile.reset(tsId.current); setCf('') }
    } finally { if (alive.current) setBusy(false) }
  }, [file, setting, consent, busy, trap, cf])

  const reset = () => { setSnap(null); setFile(null); setError(''); if (fileRef.current) fileRef.current.value = '' }

  if (!cfg?.enabled) return null
  const running = snap?.status === 'running'
  const done = snap?.status === 'done' && snap.counts
  const failed = snap?.status === 'failed'
  const ready = !!file && !!setting && consent && (!cfg.turnstile_site_key || !!cf)
  const signup = snap ? `/register?tier=free&source=home-policy-check&setting=${encodeURIComponent(snap.setting)}&check=${snap.token}` : '/register?tier=free&source=home-policy-check'

  return (
    <section className="pck-sec" id="policy-check" aria-labelledby="pck-h">
      <div className="wrap">
        <p className="eyebrow">Try it</p>
        <h2 id="pck-h">Check one of your policies, free</h2>
        <p className="lede">Upload a policy and watch our engine read it. It checks it against the regulations that apply to your service and tells you how many things it found. Create a free account to see exactly what they are.</p>

        <div className="pck-card">
          {!snap && (
            <form className="pck-form" onSubmit={e => { e.preventDefault(); void run() }}>
              <div className="pck-row">
                <div className="pck-field">
                  <label htmlFor="pck-setting">1. What type of service do you run?</label>
                  <select id="pck-setting" value={setting} onChange={e => setSetting(e.target.value)} required>
                    <option value="">Choose one</option>
                    {cfg.settings.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
                  </select>
                </div>
                <div className="pck-field">
                  <span className="pck-label" id="pck-file-l">2. Choose a policy</span>
                  <div className={`pck-drop${drag ? ' on' : ''}${file ? ' has' : ''}`}
                    onDragOver={e => { e.preventDefault(); setDrag(true) }} onDragLeave={() => setDrag(false)}
                    onDrop={e => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]) }}>
                    <input ref={fileRef} id="pck-file" type="file" accept=".pdf,.docx,.odt,.txt,.md" aria-labelledby="pck-file-l" onChange={e => pick(e.target.files?.[0])} />
                    <span>{file ? file.name : 'Drop a Word or PDF policy here, or choose a file'}</span>
                  </div>
                </div>
              </div>
              <input className="pck-trap" type="text" name="company_website" tabIndex={-1} autoComplete="off" aria-hidden="true" value={trap} onChange={e => setTrap(e.target.value)} />
              <label className="pck-consent">
                <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} />
                <span>I am happy for CareStream to read this policy to run the check. It does not contain names or details of residents or staff. The text is erased as soon as the check ends, and the results are deleted after 7 days unless I create an account. <Link href="/privacy">Privacy policy</Link></span>
              </label>
              {cfg.turnstile_site_key && <div ref={tsEl} className="pck-bot" />}
              {error && <p className="pck-err" role="alert">{error}{' '}<Link href="/register?tier=free&source=home-policy-check">Create a free account</Link></p>}
              <div className="pck-actions">
                <button className="pill pill-solid" type="submit" disabled={!ready || busy}>{busy ? 'Starting' : 'Check my policy'}</button>
                <span className="pck-note">Word or PDF, up to 5 MB. One policy, free, no account needed.</span>
              </div>
            </form>
          )}

          {snap && (running || failed) && (
            <div className="pck-run" aria-live="polite">
              <div className="pck-doc" aria-hidden="true">
                <i /><i /><i /><i /><i /><i /><i />
                {running && <span className="pck-scan" />}
              </div>
              <div className="pck-steps">
                <p className="pck-file"><b>{snap.policy_name}</b><span>{snap.setting_label}</span></p>
                <ul>
                  {snap.steps.map((s, i) => (
                    <li key={i} className={s.state}>
                      <span className="pck-dot">{s.state === 'done' ? <Tick /> : s.state === 'skipped' ? '' : s.state === 'running' ? <b className="pck-spin" /> : ''}</span>
                      <span>{s.label}</span>
                      {s.state === 'running' && /wording/i.test(s.label) && (
                        <ul className="pck-sub">{WORDING_CHECKS.map(w => <li key={w}><i />{w}</li>)}</ul>
                      )}
                    </li>
                  ))}
                </ul>
                <div className="pck-bar" role="progressbar" aria-valuemin={0} aria-valuemax={snap.progress.total} aria-valuenow={snap.progress.done}><i style={{ width: `${snap.progress.total ? Math.round((snap.progress.done / snap.progress.total) * 100) : 0}%` }} /></div>
                {failed && (
                  <p className="pck-err" role="alert">{snap.error} <button type="button" className="pck-link" onClick={reset}>Try again</button> or <Link href="/register?tier=free&source=home-policy-check">create a free account</Link>.</p>
                )}
              </div>
            </div>
          )}

          {snap && done && snap.counts && (
            <div className="pck-result">
              <div className="pck-top">
                <p className="pck-file"><b>{snap.policy_name}</b><span>{snap.setting_label} · {snap.counts.words.toLocaleString('en-GB')} words read</span></p>
                <span className="pck-tag"><i />Check complete</span>
              </div>
              <div className="pck-body">
                <div className="pck-big">
                  <b>{snap.counts.total}</b>
                  <span>{snap.counts.total === 1 ? 'thing to look at' : 'things to look at'}</span>
                </div>
                <ul className="pck-rows">
                  <li><span>Points the regulations expect that the policy does not clearly cover</span><b>{snap.counts.points_missing}</b></li>
                  <li><span>Out of date content</span><b>{snap.counts.out_of_date}</b></li>
                  <li><span>Wording that could be clearer or more specific</span><b>{snap.counts.wording}</b></li>
                </ul>
              </div>
              {snap.counts.wording_checks && snap.counts.wording_checks.length > 0 && (
                <div className="pck-checks">
                  <p>Wording checks</p>
                  <ul>{snap.counts.wording_checks.map(c => <li key={c.key}><span>{c.label}</span><b className={c.count ? 'has' : 'none'}>{c.count || 'none'}</b></li>)}</ul>
                </div>
              )}
              <p className="pck-scope">
                {snap.counts.regs_checked > 0
                  ? `Checked against ${snap.counts.regs_checked === 1 ? 'the regulation this policy is about' : `the ${snap.counts.regs_checked} regulations this policy is about`}${snap.counts.reg_names && snap.counts.reg_names.length ? `: ${snap.counts.reg_names.join('; ')}` : ''}, ${snap.counts.points_checked} points in all. ${snap.counts.regs_in_scope} regulations apply to your service.`
                  : `None of the ${snap.counts.regs_in_scope} regulations that apply to your service deals directly with the subject of this policy, so we checked its wording and its dates. A free account checks it alongside all your other policies.`}
              </p>
              <div className="pck-locked" aria-hidden="true">
                <span className="pck-lockic"><Lock /></span>
                <div><i style={{ width: '82%' }} /><i style={{ width: '64%' }} /><i style={{ width: '73%' }} /></div>
              </div>
              <div className="pck-cta">
                <Link className="pill pill-solid" href={signup}>Create your free account to see your results</Link>
                <span className="pck-note">{snap.counts.total === 0 ? 'Nothing was flagged in the parts we checked. A free account runs the full analysis on all your policies.' : 'Free, no card needed. Your results are waiting for you.'}</span>
              </div>
              <p className="pck-fine">This is a screening check that finds possible gaps in your wording. It is evidence to help you improve, not a statement about whether your service is compliant.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
