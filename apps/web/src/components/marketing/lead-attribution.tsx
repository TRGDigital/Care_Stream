'use client'

import { useEffect } from 'react'
import { CONSENT_EVENT, hasAnalyticsConsent } from './cookie-consent'

// TRG lead attribution: records where a visitor came from. The site id is public. Like the other
// analytics it loads ONLY once cookies are accepted, and the script is then told so: without that
// call it records nothing. Declining removes what it kept on the device.
const SRC = 'https://trg-attribution.vercel.app/track.js'
const SITE_ID = 'pk_2bDVorQO1Gxpd4vlvt1USMZG'

type Tracker = { consent: (yes: boolean) => void }
const tracker = () => (window as unknown as { AttrTracker?: Tracker }).AttrTracker

function forget() {
  try { for (const k of ['_attr_vid', '_attr_touch', '_attr_q']) localStorage.removeItem(k) } catch {}
  document.cookie = '_attr_vid=; path=/; max-age=0'
}

export function LeadAttribution() {
  useEffect(() => {
    const apply = () => {
      if (!hasAnalyticsConsent()) { tracker()?.consent(false); forget(); return }
      if (tracker()) { tracker()!.consent(true); return }
      // Never start on a link that carries a secret, such as a password reset: the address is recorded.
      if (/[?&](token|code|key)=/i.test(window.location.search) || document.querySelector(`script[src="${SRC}"]`)) return
      const s = document.createElement('script')
      s.src = SRC
      s.async = true
      s.setAttribute('data-site-id', SITE_ID)
      s.onload = () => tracker()?.consent(true)
      document.head.appendChild(s)
    }
    apply()
    window.addEventListener(CONSENT_EVENT, apply)
    return () => window.removeEventListener(CONSENT_EVENT, apply)
  }, [])
  return null
}
