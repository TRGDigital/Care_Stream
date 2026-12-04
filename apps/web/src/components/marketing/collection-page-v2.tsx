import { cleanHref } from '@/lib/clean-href'
import Link from 'next/link'
import { CollectionIntro } from './collection-intro'
import { AddToBasket, SavePolicy, BasketPill } from './policy-basket'
import { CPD_CERTIFIED_LOGO } from '@/lib/cpd'
import { freeCpdHref, FREE_CPD_COPY, STANDARD_COURSE_PRICE, FREE_COURSE_PRICE } from '@/lib/free-cpd'
import { TrainingAddButton, TrainingSaveButton, TrainingCartLink } from './training-cart-buttons'
import './collection-page-v2.css'

// The rebuilt /collection/[slug] pages.
//
// Reads the SAME collection record the current page reads, so this is a template change and
// not a content change. Prices and images still come from the catalogue at request time, never
// from the collection record: a price written into the page goes stale the first time one
// changes, and a page quoting a figure the checkout disagrees with costs the sale it exists to
// make.
//
// The theme's cards carry Add to basket and Save for later, which the current cards do not.
// Those are the app's own AddToBasket and SavePolicy, which already render the pcadd and pcsave
// markup the theme expects, so the basket behaviour is the real one rather than a lookalike.

export interface CollectionProduct {
  slug: string
  title: string
  description: string
  price_pence: number
  meta: string
  href: string
  image_url: string | null
  /** A free CPD course (lib/free-cpd.ts): shown at £0.00 with a free sign up button, no basket. */
  cpd_accredited?: boolean
}

export interface CollectionV2 {
  /** Which cart the products go into. A training course must never land in the policy
   *  basket, which checks out somewhere else entirely. */
  kind: 'policies' | 'training' | 'audits'
  title: string
  eyebrow: string
  intro: string
  body: string
  links: { label: string; url: string }[]
  faqs: { question: string; answer: string }[]
  products: CollectionProduct[]
}

export interface Copy { (key: string): string }

// Whole pounds as the theme prints them (£69); pence kept when there are any (£25.99). Rounding
// every price showed a £25.99 course as £26, a figure the checkout then disagreed with.
const money = (p: number) => `£${p % 100 === 0 ? p / 100 : (p / 100).toFixed(2)}`

const Mark = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
       strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 12.5 9.5 18 20 6.5" />
  </svg>
)

export function CollectionPageV2({ c, s, siblings = [], related = null }: {
  c: CollectionV2
  s: Copy
  /** The cluster's guides (max 6 links incl. See all), merged into the browse strip. */
  related?: { label: string; items: { title: string; url: string; draft?: boolean }[]; total: number; hub_url: string | null } | null
  /** The other collections, for the "Browse the rest of the library" chips. */
  siblings?: { label: string; url: string }[]
}) {
  const faqs = (c.faqs ?? []).filter(f => f.question && f.answer)
  const products = c.products ?? []
  const training = c.kind === 'training'
  const audits = c.kind === 'audits'
  const library = training
    ? { label: 'All training modules', url: '/staff-training' }
    : audits ? { label: 'All care audits', url: '/care-audits' }
    : { label: 'All care policies', url: '/care-policies' }
  // The row under the headline. Links set on the collection in the console come first; without
  // them it falls back to what the theme shows there: the first products in the collection, then
  // the whole library (and training pricing on a training collection).
  const consoleLinks = (c.links ?? []).filter(l => l.label && l.url)
  const links = consoleLinks.length > 0 ? consoleLinks : [
    ...products.slice(0, 2).map(p => ({ label: p.title, url: p.href })),
    library,
    ...(training ? [{ label: 'Training pricing', url: '/pricing' }] : []),
  ]
  // "Browse the rest of the library": the other collections, then both whole libraries, as the
  // theme has it. It had been built from the console links, which no collection sets, so the
  // section never appeared.
  // One related section, not two: this topic's guides first (from the cluster), then the other
  // collections that are not already listed, then both whole libraries. Duplicates are dropped.
  const topic = related ? [
    ...related.items.map(i => ({ label: i.title, url: i.url })),
    ...(related.hub_url ? [{ label: `See all ${related.total} ${related.label} guides`, url: related.hub_url }] : []),
  ] : []
  const seen = new Set(topic.map(t => t.url))
  const chips = [
    ...topic,
    ...siblings.filter(x => !seen.has(x.url)).slice(0, related ? 3 : siblings.length),
    { label: 'All care policies', url: '/care-policies' },
    { label: 'All training modules', url: '/staff-training' },
  ]
  const noun = s('meta.noun') || 'in this collection'

  return (
    <div className="clpage-v2">
      <section className="clsec clhero">
        <div className="clwrap">
          <p className="eb">{c.eyebrow}</p>
          <h1>{c.title}</h1>
          {c.intro && <CollectionIntro html={c.intro} variant="theme" />}
          <div className="clmeta">
            <span><Mark />{products.length} {noun}</span>
            <span><Mark />{s('meta.line2')}</span>
            <span><Mark />{s('meta.line3')}</span>
          </div>
          {links.length > 0 && (
            <div className="cllinkrow">
              {links.map(l => <Link href={cleanHref(l.url)} key={l.url}>{l.label}</Link>)}
            </div>
          )}
        </div>
      </section>

      {products.length > 0 && (
        <section className="clsec">
          <div className="clwrap">
            <div className="clgrid">
              {products.map(p => (
                <div className="clcard" key={p.slug}>
                  <Link className="tl" href={p.href}>
                    <span className="clshot">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {p.image_url && <img src={p.image_url} alt="" />}
                    </span>
                  </Link>
                  <div className="in">
                    <Link className="tl" href={p.href}><b>{p.title}</b></Link>
                    <p>{p.description}</p>
                    <div className="foot">
                      <em>{audits ? 'Free' : training && p.cpd_accredited ? <><s style={{ fontWeight: 400, opacity: 0.6, marginRight: 6 }}>{STANDARD_COURSE_PRICE}</s>{FREE_COURSE_PRICE}</> : money(p.price_pence)}</em><i>{training && p.cpd_accredited ? <img className="clcpd" src={CPD_CERTIFIED_LOGO} alt="CPD Certified" /> : p.meta}</i>
                    </div>
                    <div className="clbuy">
                      {audits ? (
                        <>
                          <Link className="clbuy-add clbuy-free" href={`/register?tier=free&source=audit-${p.slug}`}>Run it free</Link>
                          <Link className="clbuy-save" href={p.href}>See this audit</Link>
                        </>
                      ) : training && p.cpd_accredited ? (
                        <>
                          <Link className="clbuy-add clbuy-free" href={freeCpdHref(p.slug)}>{FREE_CPD_COPY.cta}</Link>
                          <TrainingSaveButton className="clbuy-save" slug={p.slug} title={p.title} />
                        </>
                      ) : training ? (
                        <>
                          <TrainingAddButton position="collection_card" className="clbuy-add" slug={p.slug} title={p.title}
                                             unitPence={p.price_pence} />
                          <TrainingSaveButton className="clbuy-save" slug={p.slug} title={p.title} />
                        </>
                      ) : (
                        <>
                          <AddToBasket className="clbuy-add"
                            item={{ slug: p.slug, title: p.title, price_pence: p.price_pence }} />
                          <SavePolicy className="clbuy-save" slug={p.slug} title={p.title} />
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {c.body && (
        <section className="clsec clbody">
          <div className="clwrap" dangerouslySetInnerHTML={{ __html: c.body }} />
        </section>
      )}

      {faqs.length > 0 && (
        <section className="clsec clfaq">
          <div className="clwrap">
            <h2>{c.title} FAQs</h2>
            {faqs.map((f, i) => (
              <details key={f.question} open={i === 0}>
                <summary>{f.question}</summary>
                <p>{f.answer}</p>
              </details>
            ))}
          </div>
        </section>
      )}

      {chips.length > 0 && (
        <section className="clsec cllinks">
          <div className="clwrap">
            <h2>{related ? `More on ${related.label}` : s('links.h2')}</h2>
            <p className="sub">{related ? 'Guides and collections that go with this page, and the full libraries.' : s('links.sub')}</p>
            <div className="clchips">
              {chips.map(l => (
                <Link className="clchip" href={l.url} key={l.url}>{l.label}</Link>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="clsec clcta">
        <div className="clwrap">
          <div className="clcta-in">
            <div>
              <h2>{s('cta.h2')}</h2>
              <p>{s('cta.lede')}</p>
              <div className="btns">
                <Link className="primary" href="/pricing">See pricing</Link>
                {audits
                  ? <Link className="ghost" href="/care-audits">See all free audits</Link>
                  : training
                  ? <Link className="ghost" href="/register?tier=free&source=cpd">Get CPD training free</Link>
                  : <Link className="ghost" href={`/register?tier=free&source=policy-${c.title.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 85)}`}>Check your policies free</Link>}
                <Link className="ghost" href="/demo">Book a demo</Link>
              </div>
            </div>
            <ul>
              {[1, 2, 3, 4].map(n => s(`cta.point${n}`)).filter(Boolean).map(x => (
                <li key={x}><Mark />{x}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {audits ? null : training ? <TrainingCartLink /> : <BasketPill />}
    </div>
  )
}
