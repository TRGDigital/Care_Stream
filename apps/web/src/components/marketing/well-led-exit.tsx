'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { X } from 'lucide-react'
import { watchTopExit } from '@/lib/exit-intent'
import { HUB_PATH, showsWellLedBanner, statementFor, topicForPath } from '@/lib/well-led'

// The CQC Well-led exit popup: a visitor reading a Well-led page who is about to leave is offered a short demo request.
// Once a visit, never twice in 14 days, never again for 90 days once they have asked. It owns the exit for these pages, so the email
// capture overlay's exit question stays away (see window.__csWlExit and the shared session flags). Light and white; the copy says
// evidence FOR Well-led, never a rating. Same lead as the /demo form, so it lands wherever demo requests land.

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'
const SEEN_KEY = 'cs_wl_exit_seen'       // localStorage: { at, done }
const SHOWN_SESSION = 'cs-wl-exit'        // sessionStorage: shown this visit
const MIN_MS = 8000                       // not before they have had a proper look
const REPEAT_DAYS = 14
const DONE_DAYS = 90

/** Anonymous tracking so the platform console can show how the popup performs: what happened, on which page, a random id for this visit. Never the visitor's details. */
let visitId = ''
function sid(): string {
  if (visitId) return visitId
  try { visitId = sessionStorage.getItem('cs-wl-sid') || '' } catch { /* blocked */ }
  if (!visitId) { visitId = Array.from(crypto.getRandomValues(new Uint8Array(10))).map(b => (b % 36).toString(36)).join(''); try { sessionStorage.setItem('cs-wl-sid', visitId) } catch { /* blocked */ } }
  return visitId
}
// 'engaged' (any focus in the form) is no longer sent: the first field is focused automatically, so it counted nearly everyone. 'typed' is the first real keystroke; 'invalid' is the browser blocking a submit; 'error' is the send failing.
// detail is only ever field NAMES (name, email, organisation, phone) and a status word, never what was typed.
function track(event: 'shown' | 'typed' | 'invalid' | 'error' | 'closed' | 'submitted', o: { page: string; topic: string; trigger: 'mouse' | 'scroll'; secs: number }, detail = '') {
  try {
    fetch(`${API_URL}/public/exit-popup/event`, {
      method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, sid: sid(), page: o.page, topic: o.topic, device: isMobile() ? 'phone' : 'desktop', trigger: o.trigger, secs: o.secs, ...(detail ? { detail } : {}) }),
    }).catch(() => undefined)
  } catch { /* tracking is never in the way */ }
}

const store = {
  get(): { at: number; done: boolean } | null { try { return JSON.parse(localStorage.getItem(SEEN_KEY) || 'null') } catch { return null } },
  set(done: boolean) { try { localStorage.setItem(SEEN_KEY, JSON.stringify({ at: Date.now(), done })) } catch { /* blocked */ } },
}
const sess = (k: string, set = false) => { try { if (set) sessionStorage.setItem(k, '1'); return sessionStorage.getItem(k) === '1' } catch { return false } }
const isMobile = () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

// Switched off on request (16 Dec 2026). Set to true to bring the popup back; nothing else needs to change.
const EXIT_POPUP_ENABLED = false

/** Pages that get it: where the Well-led banner shows, and the overview. Never the demo page itself. */
export function showsWellLedExit(pathname: string): boolean {
  if (!EXIT_POPUP_ENABLED) return false
  const p = pathname.replace(/\/+$/, '')
  if (p === HUB_PATH) return true
  return showsWellLedBanner(p)
}

/** Another modal is on screen right now (the email offer, the demo dialog): never stack one on top of it. */
function otherModalOpen(): boolean {
  // The Book a demo window is always in the page and only hidden with CSS (visibility), so "in the page" is not "open": it must be visible and not inside an aria-hidden wrapper.
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')).some(d => {
    if (d.getAttribute('aria-labelledby') === 'wlx-h' || d.closest('[aria-hidden="true"]')) return false
    const cs = getComputedStyle(d)
    return cs.visibility === 'visible' && cs.display !== 'none' && Number(cs.opacity) > 0
  })
}

// Only our own flags count. The email capture sets cs-exitq and cs-cap-exit whenever IT opens (on a timer or a scroll), which is exactly when a reader is
// most likely to leave, so they must not switch this popup off: on these pages the exit is ours.
function suppressed(): boolean {
  if (sess(SHOWN_SESSION)) return true
  const s = store.get()
  if (!s) return false
  return Date.now() - s.at < (s.done ? DONE_DAYS : REPEAT_DAYS) * 86400000
}

type Values = { name: string; email: string; organisation: string; phone: string }

export function WellLedExit() {
  const pathname = usePathname() || ''
  const eligible = showsWellLedExit(pathname)
  const [open, setOpen] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [v, setV] = useState<Values>({ name: '', email: '', organisation: '', phone: '' })
  const [dbg, setDbg] = useState<string[] | null>(null)   // ?exitdebug=1 only: what the browser really reports
  const panelRef = useRef<HTMLDivElement>(null)
  const firstRef = useRef<HTMLInputElement>(null)
  const topic = topicForPath(pathname)
  const st = statementFor(topic)
  const trig = useRef<'mouse' | 'scroll'>('mouse')       // what opened it, for the numbers
  const mounted = useRef(Date.now())
  const real = useRef(false)                              // opened by a real exit (not the ?exitpopup=1 preview): only those are counted
  const engagedSent = useRef(false)                       // first real keystroke already reported for this opening
  const invalidSent = useRef(false)
  const lastField = useRef('')                            // the field the visitor was last in
  const vRef = useRef<Values>({ name: '', email: '', organisation: '', phone: '' })
  vRef.current = v
  const latest = useRef({ page: pathname, topic })
  latest.current = { page: pathname, topic }
  const doneRef = useRef(false)                            // a demo was requested: closing afterwards is not a dismissal
  const progress = () => `filled:${(['name', 'email', 'organisation', 'phone'] as const).filter(k => vRef.current[k].trim()).join('+') || 'none'};last:${lastField.current || 'none'}`
  const ctx = () => ({ ...latest.current, trigger: trig.current, secs: Math.round((Date.now() - mounted.current) / 1000) })

  const show = useCallback((how: 'mouse' | 'scroll') => {
    if (suppressed() || otherModalOpen()) return
    sess(SHOWN_SESSION, true)
    sess('cs-cap-exit', true)     // the email capture exit stays away for this visit
    sess('cs-exitq', true)
    store.set(false)
    trig.current = how; real.current = true; engagedSent.current = false; invalidSent.current = false; lastField.current = ''; doneRef.current = false
    setOpen(true)
    track('shown', ctx())
  }, [])


  // Tell the email capture overlay this page's exit is ours (it checks the flag on mouse leave).
  useEffect(() => {
    if (!eligible) return
    ;(window as any).__csWlExit = true
    return () => { (window as any).__csWlExit = false }
  }, [eligible])

  // Desktop: the mouse leaves through the top of the window. Phones: after reading most of the page, a firm scroll back up.
  useEffect(() => {
    if (!eligible) return
    const start = Date.now()
    const ready = () => Date.now() - start >= MIN_MS
    // The shared rule (lib/exit-intent.ts): leaving the window through the top, allowing for where a fast real mouse stops reporting.
    const stopWatch = watchTopExit(() => { if (!ready() || isMobile()) return; show('mouse') })
    let maxY = 0, lastY = window.scrollY, upRun = 0
    const onScroll = () => {
      if (!isMobile() || !ready()) return
      const y = window.scrollY, h = document.documentElement.scrollHeight - window.innerHeight
      maxY = Math.max(maxY, y)
      upRun = y < lastY ? upRun + (lastY - y) : 0
      lastY = y
      if (h > 0 && maxY / h > 0.6 && upRun > 350) show('scroll')
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { stopWatch(); window.removeEventListener('scroll', onScroll) }
  }, [eligible, show])

  // Preview, only with ?exitpopup=1 in the address: opens it after a moment whatever has happened this visit, and records nothing, so the owner can always see it.
  useEffect(() => {
    if (!eligible) return
    let on = false
    try { on = new URLSearchParams(window.location.search).get('exitpopup') === '1' } catch { /* ignore */ }
    if (!on) return
    const t = setTimeout(() => setOpen(true), 1200)
    return () => clearTimeout(t)
  }, [eligible, pathname])

  // Diagnostic, only with ?exitdebug=1 in the address: logs every real mouse leave and why the popup did or did not open.
  useEffect(() => {
    if (!eligible) return
    let on = false
    try { on = new URLSearchParams(window.location.search).get('exitdebug') === '1' } catch { /* ignore */ }
    if (!on) return
    const t0 = Date.now()
    const push = (m: string) => setDbg(d => [`${((Date.now() - t0) / 1000).toFixed(1)}s ${m}`, ...(d ?? [])].slice(0, 12))
    setDbg([`listening on ${pathname}; coarse pointer: ${isMobile()}; suppressed: ${suppressed()}; flags wl=${sess(SHOWN_SESSION)} (email capture flags cap=${sess('cs-cap-exit')} q=${sess('cs-exitq')} are ignored); another modal open: ${otherModalOpen()}`])
    const log = (kind: string) => (e: MouseEvent) => push(`${kind} y=${e.clientY} x=${e.clientX} relatedTarget=${e.relatedTarget ? 'element' : 'null'} ready=${Date.now() - t0 >= MIN_MS}`)
    const a = log('mouseout'), b = log('mouseleave(html)'), c = () => push('window blur'), d = () => push(`visibility ${document.visibilityState}`)
    document.addEventListener('mouseout', a); document.documentElement.addEventListener('mouseleave', b)
    window.addEventListener('blur', c); document.addEventListener('visibilitychange', d)
    return () => { document.removeEventListener('mouseout', a); document.documentElement.removeEventListener('mouseleave', b); window.removeEventListener('blur', c); document.removeEventListener('visibilitychange', d) }
  }, [eligible, pathname])

  const close = useCallback(() => {
    if (real.current && !doneRef.current) { track('closed', ctx(), progress()); real.current = false }   // once per opening
    setOpen(false)
  }, [])

  useEffect(() => {
    if (!open) return
    const prev = document.activeElement as HTMLElement | null
    setTimeout(() => firstRef.current?.focus(), 60)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key === 'Tab' && panelRef.current) {
        const f = Array.from(panelRef.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input,textarea')).filter(x => x.offsetParent !== null)
        if (!f.length) return
        const a = f[0], z = f[f.length - 1]
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus() }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('keydown', onKey); if (prev && prev.isConnected) prev.focus() }
  }, [open, close])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      const res = await fetch(`${API_URL}/public/marketing/leads`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'demo', source: 'web', name: v.name, email: v.email, organisation: v.organisation, phone: v.phone || undefined,
          subject: 'CQC Well-led popup',
          message: `Asked for a demo from the CQC Well-led exit popup on ${pathname} (${st.cqcName}).`,
        }),
      })
      if (!res.ok) { if (real.current) track('error', ctx(), `${progress()};status:${res.status}`); throw new Error('failed') }
      store.set(true)
      doneRef.current = true
      if (real.current) track('submitted', ctx(), progress())
      setDone(true)
    } catch {
      setError('Something went wrong. Please try again, or email hello@carestreamai.com.')
    } finally { setBusy(false) }
  }

  if (eligible && dbg && !open) return (
    <div className="fixed bottom-3 left-3 z-[95] max-w-md rounded-xl border border-gray-300 bg-white p-3 font-mono text-[11px] leading-snug text-neutral-dark shadow-xl" aria-live="off">
      <b>exit debug</b>
      {dbg.map((l, i) => <div key={i}>{l}</div>)}
    </div>
  )
  if (!eligible || !open) return null
  const input = 'w-full rounded-xl border border-gray-200 px-4 py-2.5 text-sm text-neutral-dark placeholder:text-gray-400 focus:border-teal focus:outline-none focus:ring-2 focus:ring-teal/20'
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-neutral-dark/50 p-4" onMouseDown={e => { if (e.target === e.currentTarget) close() }}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="wlx-h" className="relative max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-gray-100 bg-gradient-to-b from-white to-teal-light p-6 shadow-2xl md:p-8">
        <button type="button" onClick={close} aria-label="Close" className="absolute right-4 top-4 flex h-9 w-9 items-center justify-center rounded-full text-neutral-mid hover:bg-white"><X size={18} /></button>
        {done ? (
          <div role="status" className="py-6 text-center">
            <span className="inline-flex items-center gap-2 rounded-full border border-teal bg-white px-3 py-1 text-xs font-semibold text-teal-dark">
              <span className="relative flex h-2 w-2" aria-hidden="true"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-75 motion-reduce:animate-none" /><span className="relative inline-flex h-2 w-2 rounded-full bg-green-600" /></span>
              CQC Well-led
            </span>
            <h2 id="wlx-h" className="mt-3 text-2xl font-extrabold text-neutral-dark">Thank you, request received</h2>
            <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-neutral-mid">We will email you within one business day to agree a time for your walkthrough.</p>
            <button type="button" onClick={close} className="mt-6 rounded-full bg-teal px-6 py-3 text-sm font-semibold text-white hover:bg-teal-dark">Back to the page</button>
          </div>
        ) : (
          <>
            <span className="inline-flex items-center gap-2 rounded-full border border-teal bg-white px-3 py-1 text-xs font-semibold text-teal-dark">
              <span className="relative flex h-2 w-2" aria-hidden="true"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-green-500 opacity-75 motion-reduce:animate-none" /><span className="relative inline-flex h-2 w-2 rounded-full bg-green-600" /></span>
              CQC Well-led · {st.cqcName}
            </span>
            <h2 id="wlx-h" className="mt-3 pr-8 text-2xl font-extrabold leading-tight text-neutral-dark">Before you go: can you show CQC you are well led?</h2>
            <p className="mt-2 text-sm leading-relaxed text-neutral-mid">See how CareStream builds your Well-led evidence in a 30 minute walkthrough, using your own policies. No pressure, just the product.</p>
            <form onSubmit={submit} onFocus={e => { lastField.current = (e.target as unknown as HTMLInputElement).name || lastField.current }} onInput={e => { lastField.current = (e.target as unknown as HTMLInputElement).name || lastField.current; if (real.current && !engagedSent.current) { engagedSent.current = true; track('typed', ctx(), `first:${lastField.current}`) } }} onInvalidCapture={e => { if (real.current && !invalidSent.current) { invalidSent.current = true; track('invalid', ctx(), `field:${(e.target as unknown as HTMLInputElement).name || 'unknown'};${progress()}`) } }} className="mt-5 space-y-3">
              <input ref={firstRef} className={input} name="name" type="text" required autoComplete="name" placeholder="Full name" aria-label="Full name" value={v.name} onChange={e => setV({ ...v, name: e.target.value })} />
              <input className={input} name="email" type="email" required autoComplete="email" placeholder="Work email" aria-label="Work email" value={v.email} onChange={e => setV({ ...v, email: e.target.value })} />
              <input className={input} name="organisation" type="text" required autoComplete="organization" placeholder="Your care service" aria-label="Your care service" value={v.organisation} onChange={e => setV({ ...v, organisation: e.target.value })} />
              <input className={input} name="phone" type="tel" autoComplete="tel" placeholder="Phone number (optional)" aria-label="Phone number, optional" value={v.phone} onChange={e => setV({ ...v, phone: e.target.value })} />
              {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
              <button type="submit" disabled={busy} className="w-full rounded-full bg-teal px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-dark disabled:opacity-60">{busy ? 'Sending' : 'Book my demo'}</button>
            </form>
            <p className="mt-3 text-xs leading-relaxed text-neutral-mid">We reply within one business day. This is evidence for Well-led, not a rating: only CQC rates a service.</p>
            <button type="button" onClick={close} className="mt-2 text-xs font-semibold text-neutral-mid underline underline-offset-2 hover:text-neutral-dark">No thanks</button>
          </>
        )}
      </div>
    </div>
  )
}
