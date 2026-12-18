'use client'
import { useEffect } from 'react'

/** Keeps the address typed into the home page trial form, so someone who does not finish registering can be followed up.
 *  The form still works exactly as before: this only listens. text/plain avoids a preflight, so the send outlives the page. */
export function HomeEmailCapture() {
  useEffect(() => {
    const send = (e: Event) => {
      const form = e.target as HTMLFormElement
      if (!form.matches?.('form.signup')) return
      const email = String(new FormData(form).get('email') ?? '').trim()
      if (!email) return
      try {
        void fetch('https://optinbox.cloud/api/embed/subscribe', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'text/plain' },
          body: JSON.stringify({ site: 'ob_t3a2zejn', campaign: 'trial-form', email, tags: ['trial-email'], url: location.origin + location.pathname }) }).catch(() => {})
      } catch { /* registering matters more than our list */ }
    }
    document.addEventListener('submit', send, true)
    return () => document.removeEventListener('submit', send, true)
  }, [])
  return null
}
