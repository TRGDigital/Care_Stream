'use client'
import { usePathname } from 'next/navigation'
import Script from 'next/script'

// Our own lead attribution (trg-attribution). The script stays silent until the visitor's saved cookie choice
// says yes to analytics. It never runs on signed in or private pages, or on forms our customers host with us.
const OFF = ["/account", "/admin", "/analytics", "/app-console", "/audits", "/auth", "/billing", "/chat", "/check-email", "/cqc", "/cqc-questions", "/dashboard", "/family", "/forgot-password", "/gaps", "/group", "/guides", "/holiday", "/holiday-requests", "/home-blue", "/incentives", "/knowledge", "/licences", "/login", "/my-holidays", "/my-notifications", "/notifications", "/onboarding", "/platform", "/policies", "/policy-check", "/policy-review", "/portal", "/progress", "/queries", "/register", "/releases", "/reset-password", "/settings", "/signup", "/staff", "/start", "/stress-testing", "/support", "/tablet", "/training", "/translation-review", "/validate", "/verify-email", "/workforce"]

export function AttributionTag() {
  const path = usePathname() ?? ''
  if (OFF.some((p) => path === p || path.startsWith(`${p}/`))) return null
  return <Script src="https://trg-attribution.vercel.app/track.js" data-site-id="pk_Gii1pOu0964YxS0kBBcHmcx7" data-consent-key="cookie_consent" data-forms="auto" data-off={OFF.join(',')} strategy="afterInteractive" />
}
