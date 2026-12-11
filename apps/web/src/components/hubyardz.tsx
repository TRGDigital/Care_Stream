'use client'
import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'

// HubYardz: live chat on the public pages, and the Help form for signed in people.
// Both keep working if hubyardz.com cannot be reached: the page simply shows neither.
const SITE = 'https://hubyardz.com'

let wanted = true
let lifted = 0
let watching = false
function apply() {
  const el = document.getElementById('hubyardz-chat')
  if (!el) return
  if (wanted) el.style.removeProperty('display')
  else el.style.setProperty('display', 'none', 'important')
  const root = el.shadowRoot
  if (lifted && root && !root.querySelector('style[data-lift]')) {
    const s = document.createElement('style')
    s.setAttribute('data-lift', '')
    s.textContent = `@media (max-width:720px){.launch{bottom:${lifted}px}}`
    root.appendChild(s)
  }
}

function add(src: string, data: Record<string, string>) {
  if (document.querySelector(`script[src="${src}"]`)) return
  const s = document.createElement('script')
  s.src = src
  s.async = true
  for (const [k, v] of Object.entries(data)) s.setAttribute(`data-${k}`, v)
  document.body.appendChild(s)
}

/** The chat bubble. `off` lists the signed in and private areas where it is not shown; `lift` raises it above a phone's bottom bar. */
export function HubYardzChat({ siteKey, off = [], lift = 0 }: { siteKey: string; off?: string[]; lift?: number }) {
  const path = usePathname() ?? '/'
  const show = !off.some((p) => path === p || path.startsWith(`${p}/`))
  useEffect(() => {
    wanted = show
    lifted = lift
    if (show) add(`${SITE}/chat.js`, { key: siteKey })
    if (!watching) { watching = true; new MutationObserver(apply).observe(document.body, { childList: true }) }
    apply()
    return () => { wanted = false; apply() }
  }, [show, siteKey, lift])
  return null
}

/** True once our server has given a pass for the signed in person; only then is a Help item worth showing. */
export function useHubYardzHelp(colour: string): boolean {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let live = true
    fetch('/api/help-pass', { cache: 'no-store' })
      .then((r) => {
        if (!r.ok || !live) return
        add(`${SITE}/widget.js`, { 'pass-url': '/api/help-pass', button: 'none', label: 'Help', colour })
        setReady(true)
      })
      .catch(() => {})
    return () => { live = false }
  }, [colour])
  return ready
}

/** A menu item that opens the Help form. It draws nothing until help is available. */
export function HubYardzHelp({ colour, className, style, children = 'Help' }: { colour: string; className?: string; style?: React.CSSProperties; children?: React.ReactNode }) {
  const ready = useHubYardzHelp(colour)
  return ready ? <button type="button" data-hubyardz-open="" className={className} style={style}>{children}</button> : null
}
