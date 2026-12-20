import { PpcFooterLinks } from './ship-now'
import Link from 'next/link'
import { CookieSettingsButton } from './cookie-consent'
import { SETTINGS_LIST } from '@/lib/settings/list'
import { SHOP_INFO_LINKS } from '@/lib/shop-info-links'
import './site-chrome.css'
import './site-chrome-extra.css'

// The site footer, in the theme's markup (.site-foot, .fbrand, .fcols, .fbase), styled by the
// ported chrome stylesheet.
//
// Kept from the footer this replaces, because each does a job the theme's footer does not:
// - links added in the console (Pages tab, "Show in footer navigation") still join their column;
// - Cookie settings, so a visitor can change their consent from any page;
// - the line that CareStream is not a legal or compliance adviser and that a readiness report is
//   no guarantee of a rating.
// The ICO registration the theme adds is checked: ZC221613 is TRG Digital Ltd on the public
// register, valid to 12 August 2027.

// Accreditations shown above the footer base. Each links to the body that issued it, so a
// visitor can check the claim rather than take a logo on trust. Only add a badge we actually
// hold: an accreditation mark is a claim about the business, not decoration.
type Badge = {
  src: string; alt: string; href: string; label: string
  /** Natural size of the asset, so Next can reserve the space and nothing shifts on load. */
  w: number; h: number
  /** Landscape lockup with fine print, so it needs a slightly larger cap to stay legible. */
  wide?: boolean
  /** Our own statement rather than a third party's mark: stays internal, no new tab. */
  selfDeclared?: boolean
}

const BADGES: Badge[] = [
  {
    src: '/badges/gbc-accredited.png', w: 112, h: 120,
    alt: 'Good Business Charter accredited',
    href: 'https://www.goodbusinesscharter.com/',
    label: 'Good Business Charter',
  },
  {
    src: '/badges/cpd-certified.png', w: 132, h: 120,
    // The CPD Certified trademark (lib/cpd.ts). Its guidelines restrict it to certified material;
    // Len chose, knowing that, to show it site-wide (29 Sept 2026), so it is labelled as certified
    // TRAINING, never as an accreditation of the company.
    alt: 'CPD Certified training, The CPD Certification Service',
    href: 'https://www.cpduk.co.uk/providers/carestream',
    label: 'CPD Certified training',
  },
  {
    src: '/badges/ico-registered.png', w: 119, h: 120,
    alt: "Registered with the Information Commissioner's Office",
    // The same register entry the base row links to: ZC221613, TRG Digital Ltd.
    href: 'https://ico.org.uk/ESDWebPages/Entry/ZC221613',
    label: 'ICO registered',
  },
  {
    // Level 1, Committed — the file DWP issued with the accreditation. The mark is Crown
    // Copyright: do not rebuild, recolour, stretch or substitute a redrawn copy, and do not
    // swap in another level's badge. Valid for 3 years from sign-up, so it comes down (or
    // moves up a level) when the accreditation is renewed.
    src: '/badges/disability-confident-committed.png', w: 249, h: 120,
    alt: 'Disability Confident Committed',
    href: 'https://www.gov.uk/government/collections/disability-confident-campaign',
    label: 'Disability Confident Committed',
  },
  {
    // Unlike the four above, this is NOT issued or checked by anyone: there is no general
    // "GDPR compliant" certification, and this graphic carries no issuer. It is our own
    // statement about how we handle data, so it links to /trust where that statement is
    // actually made and can be read, rather than standing as a bare claim. Keep it last,
    // after the marks a third party did issue.
    src: '/badges/gdpr-compliant.png', w: 286, h: 120,
    alt: 'GDPR compliant',
    href: '/trust',
    label: 'GDPR compliant',
    selfDeclared: true,
  },
]

type LinkItem = { href: string; label: string }

const USER_CASES: LinkItem[] = [
  { href: '/uses/multilingual-staff-hub', label: 'Staff Hub in 60+ languages' },
  { href: '/uses/resident-knowledge', label: 'Resident Knowledge' },
  { href: '/uses/policy-gaps', label: 'Policy Gaps' },
  { href: '/uses/policy-inconsistencies', label: 'Policy Inconsistencies' },
  { href: '/uses/cqc-wording-alignment', label: 'CQC Wording Alignment' },
  { href: '/uses/out-of-date-policies', label: 'Policies Out of Date' },
  { href: '/uses/staff-compliance', label: 'Staff Compliance' },
  { href: '/uses/annual-training', label: 'Annual Training' },
  { href: '/uses/adhoc-training', label: 'Adhoc Training' },
  { href: '/uses/face-to-face-training', label: 'Face to Face Training' },
  { href: '/uses/training-matrix', label: 'Training Matrix' },
  { href: '/uses/training-calendar', label: 'Training Calendar' },
  { href: '/uses/cqc-prep-questions', label: 'CQC Prep Questions' },
  { href: '/uses/staff-onboarding', label: 'Staff Onboarding' },
]
const PRODUCT: LinkItem[] = [
  { href: '/how-it-works', label: 'How It Works' },
  { href: '/care-policies', label: 'Features' },
  { href: '/pricing', label: 'Pricing' },
  { href: '/who-its-for', label: 'Who It\'s For' },
  { href: '/cqc-compliance', label: 'CQC & Compliance' },
  { href: '/training-platform', label: 'Training' },
  { href: '/staff-training', label: 'Annual Training' },
  { href: '/languages', label: 'Languages' },
  { href: '/features/web-chat-interface', label: 'Web Chat Interface' },
  { href: '/regulatory-knowledge', label: 'Regulatory Knowledge' },
  { href: '/demo', label: 'Book a Demo' },
]
const WHO_WE_SERVE: LinkItem[] = [
  { href: '/who-we-serve', label: 'All settings' },
  ...SETTINGS_LIST.map(s => ({ href: `/${s.slug}`, label: s.label })),
]
const TRUST: LinkItem[] = [
  { href: '/trust', label: 'Trust & Security' },
  { href: '/rag', label: 'RAG' },
  { href: '/privacy', label: 'Privacy Policy' },
  { href: '/terms', label: 'Terms of Service' },
  { href: '/dpa', label: 'Data Processing Agreement' },
  { href: '/cookies', label: 'Cookie Policy' },
]
const COMPANY: LinkItem[] = [
  { href: '/about', label: 'About' },
  { href: '/case-studies', label: 'Case Studies' },
  { href: '/blog', label: 'Blog' },
  { href: '/collections', label: 'Collections' },      // the index of every topic collection: it had no link from anywhere on the site (Ahrefs orphan page)
  { href: '/faq', label: 'FAQ' },
  { href: '/contact', label: 'Contact' },
]
const GET_STARTED: LinkItem[] = [
  { href: '/register', label: 'Start Free Trial' },
  { href: '/demo', label: 'Book a Demo' },
  { href: '/login', label: 'Sign In' },
]

// The console's footer groups, matched to the theme's columns.
// `then`: a second list under its own heading in the same column (Get started sits under
// Buying training).
type Group = { heading: string; consoleGroup: string | null; links: LinkItem[]; wide?: boolean }
const GROUPS: (Group & { then?: Group })[] = [
  { heading: 'User cases', consoleGroup: null, links: USER_CASES, wide: true },
  { heading: 'Product', consoleGroup: 'Product', links: PRODUCT },
  { heading: 'Who we serve', consoleGroup: 'Who We Serve', links: WHO_WE_SERVE },
  // What a buyer checks when they come back after an ad (the offer, team prices, refunds, CPD).
  { heading: 'Buying training', consoleGroup: null, links: SHOP_INFO_LINKS,
    then: { heading: 'Get started', consoleGroup: 'Get Started', links: GET_STARTED } },
  { heading: 'Trust & legal', consoleGroup: 'Trust & Legal', links: TRUST },
  { heading: 'Company', consoleGroup: 'Company', links: COMPANY },
]

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

interface FooterPage { path: string; title: string; footer_group: string | null; footer_label: string | null; footer_sort: number }

async function getFooterPages(): Promise<FooterPage[]> {
  try {
    const res = await fetch(`${API_URL}/public/site-pages/footer`, { next: { revalidate: 60 } })
    if (res.ok) return (await res.json())?.data?.pages ?? []
  } catch {
    // fall back to the static links only
  }
  return []
}

const stripBrand = (t: string) => t.replace(/\s*\|\s*CareStream\s*$/i, '').trim()

export async function MarketingFooter() {
  const dbPages = await getFooterPages()
  const withConsole = (g: Group): Group => {
    const extra = dbPages
      .filter(p => g.consoleGroup && p.footer_group === g.consoleGroup && !g.links.some(l => l.href === p.path))
      .sort((a, b) => (a.footer_sort || 0) - (b.footer_sort || 0))
      .map(p => ({ href: p.path, label: p.footer_label || stripBrand(p.title || p.path) }))
    return { ...g, links: [...g.links, ...extra] }
  }
  const groups = GROUPS.map(g => ({ ...withConsole(g), then: g.then && withConsole(g.then) }))

  return (
    <div className="cschrome">
      {/* Accreditation strip. Deliberately OUTSIDE <footer>: these are claims about the
          business, not footer navigation, and sitting above the footer they read as a
          closing statement rather than small print. Rendered by MarketingFooter, so it
          appears on the home page and every page in the (marketing) group. */}
      <section className="faccred" aria-label="Accreditations and registrations">
        <div className="wrap">
          <p className="faccred-lead">Accreditations and compliance</p>
          <ul className="faccred-row">
            {BADGES.map(b => (
              <li key={b.label}>
                <a
                  href={b.href}
                  title={b.label}
                  {...(b.selfDeclared ? {} : { rel: 'noopener noreferrer', target: '_blank' })}
                >
                  <img className={b.wide ? 'wide' : undefined} src={b.src} alt={b.alt} width={b.w} height={b.h} loading="lazy" />
                </a>
              </li>
            ))}
          </ul>
          <p className="faccred-note">
            {/* The CPD Certification Service's own generic logo is theirs alone (members may never
                use it), so provider membership is stated in text. */}
            CPD Provider No. 50224 · ICO registration ZC221613
          </p>
        </div>
      </section>

      <footer className="site-foot">
        <div className="wrap">
          <div className="fcols">
            {groups.map(g => (
              <div className={`fcol${g.wide ? ' wide' : ''}`} key={g.heading}>
                <h4>{g.heading}</h4>
                {g.links.map(l => <Link href={l.href} key={l.href}>{l.label}</Link>)}
                {g.then && (
                  <>
                    <h4 className="fcol-then">{g.then.heading}</h4>
                    {g.then.links.map(l => <Link href={l.href} key={l.href}>{l.label}</Link>)}
                  </>
                )}
              </div>
            ))}
          </div>

          <div className="fbrand">
            <span className="brand">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="cslogo" src="/logo-color.svg" alt="CareStream" width={187} height={56} />
            </span>
            <p>Policy, training and CQC evidence for care services in England. Built by people who have sat through an inspection.</p>
            <div className="faddrrow">
              {/* Google Preferred Sources. Our own pill so it sits in the footer's type and
                  scale, using the G lifted from Google's official badge artwork rather than a
                  redrawn mark. Points at the documented deeplink: Google's button script would
                  pull news.google.com/swg/js/v1/publisher.js onto every page, and this needs
                  nothing loaded to do the same job. */}
              <a
                className="fpreferred"
                href="https://www.google.com/preferences/source?q=carestreamai.com"
                rel="noopener noreferrer"
                target="_blank"
              >
                <img src="/badges/google-g.png" alt="" width={112} height={112} aria-hidden="true" />
                <span>Add to Preferred Sources</span>
              </a>
            </div>
            <Link className="fcontact" href="/contact">
              Contact us
              <svg viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M3 7h8M7.5 3.5 11 7l-3.5 3.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </Link>
          </div>

<div style={{ margin: '28px 0' }}>
<div className="gyrewell-by">
  <style>{'.gyrewell-by{container-type:inline-size;width:100%;text-align:left}.gyrewell-by .gw-row{display:flex;align-items:center;gap:16px}.gyrewell-by .gw-logo{display:block!important;flex:none;margin:0!important;padding:0!important;line-height:0}.gyrewell-by .gw-logo img{display:block;width:112px;height:30px;margin:0}.gyrewell-by .gw-text{min-width:0;border-left:1px solid rgba(128,128,128,.4);padding:2px 0 2px 16px}.gyrewell-by .gw-text p{margin:0!important;padding:0!important;max-width:none!important;font-size:13px!important;line-height:1.5!important;letter-spacing:normal;text-transform:none;color:inherit!important}.gyrewell-by .gw-text a{display:inline!important;margin:0!important;padding:0!important;font:inherit!important;color:inherit!important;text-decoration:underline}@container (max-width:500px){.gyrewell-by .gw-row{flex-direction:column;align-items:flex-start;gap:8px}.gyrewell-by .gw-text{border-left:0;padding-left:0}}'}</style>
  <div className="gw-row">
    <a className="gw-logo" href="https://gyrewell.com/" target="_blank" rel="noopener">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/gyrewell-logo.svg" alt="Gyrewell" width={112} height={30} loading="lazy" />
    </a>
    <div className="gw-text">
      <p>CareStream is a website built and managed by <a href="https://gyrewell.com/" target="_blank" rel="noopener">Gyrewell</a></p>
      <p>Gyrewell is a trading name of TRG Digital Ltd</p>
      <p>Suite Ra01, 195-197 Wood Street, London, E17 3NU</p>
    </div>
  </div>
</div>
</div>
          {/* Google Ads visitors only (ship-now.tsx): contact, terms and privacy in place of the columns. */}
          <PpcFooterLinks />

          <div className="fbase">
            <span>© 2026 TRG Digital Ltd · Company 11731704 · Registered in England</span>
            <a className="fico" href="https://ico.org.uk/ESDWebPages/Entry/ZC221613" rel="noopener noreferrer" target="_blank">
              <span>ICO registered: ZC221613</span>
            </a>
            <span className="fsocial">
              <CookieSettingsButton className="fcookie" />
              <a href="https://www.linkedin.com/company/carestreamai/" rel="noopener noreferrer" target="_blank">LinkedIn</a>
              <a href="mailto:hello@carestreamai.com">hello@carestreamai.com</a>
            </span>
          </div>
          <p className="fdisclaim">
            CareStreamAI is a product of TRG Digital Ltd. It is not a registered legal or compliance
            advisor, and CQC Readiness Reports provide factual audit data, not a guarantee of any
            inspection rating or regulatory outcome.
          </p>
        </div>
      </footer>
    </div>
  )
}
