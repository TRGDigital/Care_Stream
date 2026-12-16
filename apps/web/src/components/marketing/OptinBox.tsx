'use client'
import { useEffect } from 'react'
import { usePathname } from 'next/navigation'

// OptinBox popups and email sign ups. The site key is public. It loads for every visitor on public pages (anywhere
// listed in `off` it is not loaded, and is hidden if already there). It is told the cookie choice, and saves no visit history until they accept.
const SRC = 'https://optinbox-alpha.vercel.app/embed.js'

function accepted(key: string) {
  try {
    const v = localStorage.getItem(key)
    return v === 'accepted' || v === 'granted' || !!(v && v.startsWith('{') && JSON.parse(v).analytics)
  } catch { return false }
}

export function OptinBox({ siteKey, consentKey, off }: { siteKey: string; consentKey: string; off: string[] }) {
  const path = usePathname() ?? '/'
  const allowed = !off.some((p) => path === p || path.startsWith(p + '/'))
  useEffect(() => {
    // A signed in person can be greeted by first name, and is tagged so trial offers can leave existing customers out.
    const identify = async () => {
      try {
        const r = await fetch('/api/auth/session'); if (!r.ok) return
        const name = String((await r.json())?.user?.name ?? '').trim().split(/\s+/)[0]
        if (name) (window as unknown as { OptinBox?: { identify: (p: { name?: string; tags?: string[] }) => void } }).OptinBox?.identify({ name, tags: ['customer'] })
      } catch { /* signed out */ }
    }
    let told: boolean | undefined
    const tick = () => {
      const ob = (window as unknown as { OptinBox?: { consent: (yes: boolean) => void } }).OptinBox, yes = accepted(consentKey)
      if (ob && told !== yes) { told = yes; ob.consent(yes) }
      const on = allowed
      document.documentElement.classList.toggle('ob-off', !on)
      if (!on || document.querySelector(`script[src="${SRC}"]`)) return
      const css = document.createElement('style')
      css.textContent = 'html.ob-off iframe[src^="https://optinbox-alpha.vercel.app/"]{display:none!important}'
      const s = document.createElement('script')
      s.src = SRC; s.async = true; s.dataset.site = siteKey
      s.onload = () => { void identify() }
      document.head.append(css, s)
    }
    tick()
    const t = window.setInterval(tick, 1000) // picks up the choice made on the cookie banner
    return () => window.clearInterval(t)
  }, [allowed, consentKey, siteKey])
  return null
}
