import { MarketingNav } from '@/components/marketing/nav'
import { MarketingFooter } from '@/components/marketing/footer'
import { BreadcrumbsJsonLd, BreadcrumbsNav } from '@/components/breadcrumbs-json-ld'
import { MarketingAgentTools } from '@/components/agent/marketing-agent-tools'
import { PopEmbed } from '@/components/marketing/pop-embed'
// The earlier chat (components/marketing/website-chat) is kept but switched off: HubYardz has taken its place.
// To bring it back, import { WebsiteChat } from there and render it where <HubYardzChat /> is.
import { HubYardzChat } from '@/components/hubyardz'
import { FunnelInsightsTracker } from '@/components/marketing/funnel-insights-tracker'
import { FunnelInsightsVisitor } from '@/components/marketing/funnel-insights-visitor'
import { SiteTracker } from '@/components/marketing/site-tracker'
import { OffersProvider } from '@/lib/offers'
import { getActiveOffers } from '@/lib/offers-server'
import { ShipNowRoot } from '@/components/marketing/ship-now'
import { SHIP_NOW } from '@/lib/ship-now'
import { WellLedBanner } from '@/components/marketing/well-led-banner'
import { WellLedExit } from '@/components/marketing/well-led-exit'

// Runs while the page is still being parsed, before the header is painted, so a Google Ads visitor
// never sees the full navigation flash before ShipNowRoot strips it after hydration. Same rules as
// isPaidLanding and STRIP in ship-now; ShipNowRoot keeps it in step on client side page changes.
const PPC_STRIP_EARLY = `(function(){try{var q=new URLSearchParams(location.search),w=window;if(q.get('gclid')||q.get('gbraid')||q.get('wbraid')||((q.get('utm_source')||'').toLowerCase()==='google'&&['cpc','ppc','paid'].indexOf((q.get('utm_medium')||'').toLowerCase())>-1))w.__csPpc=true;if(w.__csPpc&&/^\\/(staff-training\\/(?!team-pricing)[a-z0-9-]+(\\/cart)?|basket)\\/?$/.test(location.pathname))document.documentElement.classList.add('ppc-strip')}catch(e){}})()`

export default async function MarketingLayout({ children }: { children: React.ReactNode }) {
  // The image alt-text map is provided once, by the root layout (app/layout.tsx). A second provider here sent the same 360 KB map in every page's HTML twice.
  const offers = await getActiveOffers()
  return (
    <OffersProvider offers={offers}>
    <>
      <BreadcrumbsJsonLd />
      {SHIP_NOW && <script dangerouslySetInnerHTML={{ __html: PPC_STRIP_EARLY }} />}
      <ShipNowRoot />
      <MarketingAgentTools />
      <PopEmbed />
      <div className="flex min-h-screen flex-col">
        <MarketingNav />
        <main className="flex-1"><BreadcrumbsNav />{children}</main>
        <WellLedBanner />
        <WellLedExit />
        <FunnelInsightsTracker />
        <FunnelInsightsVisitor />
        <SiteTracker />
        <MarketingFooter />
      </div>
      <HubYardzChat siteKey="fr_pk_kdEeWoKX6LQDOTj2WVcQPtF3" off={['/basket', '/care-policies/checkout', '/register']} />
    </>
    </OffersProvider>
  )
}
