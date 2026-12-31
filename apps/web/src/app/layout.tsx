import { AttributionTag } from '@/components/AttributionTag'
import type { Metadata, Viewport } from 'next'
import { Inter } from 'next/font/google'
import './globals.css'
import { CookieConsent } from '@/components/marketing/cookie-consent'
import { VisitTracker } from '@/components/marketing/visit-tracker'
import { TrackersGate } from '@/components/marketing/trackers-gate'
import { PageCounter } from '@/components/marketing/page-counter'
import { Analytics } from '@/components/marketing/analytics'
import { DemoDialog } from '@/components/marketing/demo-dialog'
import { AltMapProvider } from '@/components/alt-map-provider'
import { getSiteAltMap } from '@/lib/image-alts'
import { JsonLd } from '@/components/json-ld'
import { organizationSchema, webSiteSchema, siteNavigationSchema } from '@/lib/schema'
import { SpeedInsights } from '@vercel/speed-insights/next'
import Script from 'next/script'
import { OptinBox } from '@/components/marketing/OptinBox'
import { LeadAttribution } from '@/components/marketing/lead-attribution'

// `variable` exposes the self-hosted font as a CSS var so Tailwind's `font-sans`
// (and the html-level default) resolve to it — removing any reliance on a
// runtime Google Fonts load for the literal "Inter" family.
const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--font-inter' })

export const metadata: Metadata = {
  metadataBase: new URL('https://www.carestreamai.com'),
  title: {
    default:  'CareStreamAI: AI Policy Access for UK Care Homes',
    template: '%s | CareStreamAI',
  },
  description: 'Give every member of your care team instant access to your policies in any language, 24/7. AI-powered policy access via chat, email and voice, built for UK care providers.',
  keywords:    ['care home policies', 'CQC compliance', 'care AI', 'multilingual care', 'UK care training'],
  authors:     [{ name: 'CareStreamAI', url: 'https://www.carestreamai.com' }],
  openGraph: {
    type:      'website',
    siteName:  'CareStreamAI',
    locale:    'en_GB',
    images:    [{ url: '/og-image.png', width: 1200, height: 630, alt: 'CareStreamAI: AI Policy Access for UK Care Homes' }],
  },
  twitter: {
    card:    'summary_large_image',
    images:  ['/og-image.png'],
  },
  robots: {
    index:  true,
    follow: true,
  },
  // PWA: app/manifest.ts is auto-linked by Next; these add the iOS home-screen
  // icon + standalone launch behaviour so the installed hub looks/acts like an app.
  icons: {
    icon: [
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16.png', sizes: '16x16', type: 'image/png' },
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
  appleWebApp: {
    capable:        true,
    title:          'CareStream',
    statusBarStyle: 'default',
  },
}

export const viewport: Viewport = {
  themeColor: '#9B52B5',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const altMap = await getSiteAltMap()
  return (
    <html lang="en" className={inter.variable}>
      <head>
        {/* Analytics is loaded by <Analytics /> in the body, and only once the visitor
            has accepted cookies. The preconnect stays: it opens no connection on its
            own, it only makes the handshake faster if and when consent is given. */}
        <link rel="preconnect" href="https://www.googletagmanager.com" />
        {/* Funnel Insights keeps one anonymous visit together across a full page load by carrying its
            random visit id in internal links as ?fis= (nothing is stored on the device). Take it out of
            the address bar before anything else runs, so it never reaches Google tags, shared links,
            bookmarks or search engines; the tracker reads it from window.__fis. */}
        <Script id="fi-fis" strategy="beforeInteractive">
          {`try{var u=new URL(location.href),f=u.searchParams.get('fis');if(f){window.__fis=f;u.searchParams.delete('fis');history.replaceState(history.state,'',u.pathname+u.search+u.hash)}}catch(e){}`}
        </Script>
      </head>
      <body className={inter.className}>
        <JsonLd data={[organizationSchema(), webSiteSchema(), siteNavigationSchema()]} />
        <AltMapProvider map={altMap}>
          {children}
        </AltMapProvider>
        <TrackersGate>
          <CookieConsent />
          {/* Never on signed-in pages. The (admin) and (portal) folders add nothing to the address, so each page
              inside them has to be listed here by its own path. Add to this list when you add one. */}
          <OptinBox siteKey="ob_t3a2zejn" consentKey="cookie_consent" off={['/platform', '/portal', '/admin', '/auth', '/login', '/register', '/forgot-password', '/reset-password', '/verify-email', '/check-email', '/start', '/policy-review', '/review', '/validate', '/go', '/lp', '/basket', '/buy', '/account', '/analytics', '/app-console', '/audits', '/billing', '/chat', '/cqc', '/cqc-questions', '/dashboard', '/family', '/gaps', '/group', '/guides', '/holiday', '/holiday-requests', '/incentives', '/knowledge', '/licences', '/my-holidays', '/my-notifications', '/notifications', '/onboarding', '/policies', '/policy-check', '/progress', '/queries', '/releases', '/settings', '/staff', '/stress-testing', '/support', '/tablet', '/training', '/translation-review', '/workforce']} />
          {/* The anonymous head count: every visitor, no cookies, nothing stored (components/marketing/page-counter.tsx). */}
          <PageCounter />
          <VisitTracker />
          <Analytics />
          <LeadAttribution />
        </TrackersGate>
        <DemoDialog />
        <SpeedInsights />
      <AttributionTag /></body>
    </html>
  )
}
