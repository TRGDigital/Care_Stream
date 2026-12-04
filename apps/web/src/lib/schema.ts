import { planFacts } from '@/lib/pricing-source'

// Centralised schema.org (JSON-LD) builders. Rendered via <JsonLd>. All entities
// describe CareStreamAI accurately as a B2B SaaS (Organization + SoftwareApplication),
// not a care facility.

export const SITE_URL  = 'https://www.carestreamai.com'
export const SITE_NAME = 'CareStreamAI'
export const ORG_ID    = `${SITE_URL}/#organization`
export const SITE_ID   = `${SITE_URL}/#website`

// Top-level navigation used for SiteNavigationElement.
export const PRIMARY_NAV: Array<{ name: string; path: string }> = [
  { name: 'How It Works',        path: '/how-it-works' },
  { name: 'Features',            path: '/care-policies' },
  { name: 'CQC & Compliance',    path: '/cqc-compliance' },
  { name: 'Staff Training',      path: '/staff-training' },
  { name: 'Regulatory Knowledge',path: '/regulatory-knowledge' },
  { name: 'Who It’s For',        path: '/who-its-for' },
  { name: 'Pricing',             path: '/pricing' },
  { name: 'Blog',                path: '/blog' },
  { name: 'About',               path: '/about' },
  { name: 'Contact',             path: '/contact' },
]

export function organizationSchema() {
  return {
    '@context':   'https://schema.org',
    '@type':      'Organization',
    '@id':        ORG_ID,
    name:         SITE_NAME,
    // CareStreamAI is the brand/product; the operating company is TRG Digital Ltd.
    legalName:    'TRG Digital Ltd',
    url:          SITE_URL,
    logo:         `${SITE_URL}/logo-color.png`,
    email:        'hello@carestreamai.com',
    description:  'AI-powered policy access and compliance platform for UK care providers: instant, multilingual access to your own policies and training, in the hub or by email.',
    address: {
      '@type':         'PostalAddress',
      streetAddress:   'Suite Ra01, 195-197 Wood Street',
      addressLocality: 'London',
      addressRegion:   'England',
      postalCode:      'E17 3NU',
      addressCountry:  'GB',
    },
    identifier: [
      { '@type': 'PropertyValue', propertyID: 'Companies House', value: '11731704' },
      // CPD provider membership (https://www.cpduk.co.uk/providers/carestream).
      { '@type': 'PropertyValue', propertyID: 'CPD Provider No.', value: '50224' },
    ],
    memberOf: {
      '@type':  'Organization',
      name:     'The CPD Certification Service',
      url:      'https://www.cpduk.co.uk/',
    },
    sameAs:       ['https://www.linkedin.com/company/carestreamai/', 'https://www.cpduk.co.uk/providers/carestream'],
    contactPoint: {
      '@type':       'ContactPoint',
      contactType:   'customer support',
      email:         'support@carestreamai.com',
      url:           `${SITE_URL}/contact`,
      areaServed:    'GB',
      availableLanguage: ['en'],
    },
  }
}

export function webSiteSchema() {
  return {
    '@context':  'https://schema.org',
    '@type':     'WebSite',
    '@id':       SITE_ID,
    name:        SITE_NAME,
    url:         SITE_URL,
    inLanguage:  'en-GB',
    publisher:   { '@id': ORG_ID },
  }
}

export function siteNavigationSchema() {
  return {
    '@context': 'https://schema.org',
    '@type':    'SiteNavigationElement',
    name:       PRIMARY_NAV.map(i => i.name),
    url:        PRIMARY_NAV.map(i => `${SITE_URL}${i.path}`),
  }
}

export function webApplicationSchema() {
  return {
    '@context':           'https://schema.org',
    '@type':              ['WebApplication', 'SoftwareApplication'],
    name:                 SITE_NAME,
    url:                  SITE_URL,
    applicationCategory:  'HealthApplication',
    operatingSystem:      'Web and mobile hub (also accessible by email)',
    description:          'Gives care teams 24/7 access to their organisation’s own policies and training, in 60+ languages, in the hub or by email, grounded in approved documents (RAG), with audits and CQC readiness reporting.',
    provider:             { '@id': ORG_ID },
    // Read from the one price source, so the home page can never disagree with /pricing.
    offers: planFacts().map(f => ({
      '@type': 'Offer', name: f.name, price: (f.monthlyPence / 100).toFixed(2), priceCurrency: 'GBP',
      category: 'subscription', url: `${SITE_URL}/pricing`,
      priceSpecification: { '@type': 'UnitPriceSpecification', price: (f.monthlyPence / 100).toFixed(2), priceCurrency: 'GBP', unitText: 'month', billingIncrement: 1 },
    })),
  }
}

export function breadcrumbSchema(items: Array<{ name: string; path: string }>) {
  return {
    '@context':        'https://schema.org',
    '@type':           'BreadcrumbList',
    itemListElement:   items.map((it, i) => ({
      '@type':   'ListItem',
      position:  i + 1,
      name:      it.name,
      item:      `${SITE_URL}${it.path}`,
    })),
  }
}

// Build a Person entity from a blog author, including credentials the schema
// can vouch for: job title, photo, bio and a verifiable LinkedIn sameAs.
export function authorPersonSchema(author: {
  name: string; title?: string | null; photo_url?: string | null
  bio?: string | null; linkedin_url?: string | null
}) {
  return {
    '@type':        'Person',
    name:           author.name,
    ...(author.title      ? { jobTitle:    author.title } : {}),
    ...(author.photo_url  ? { image:       author.photo_url } : {}),
    ...(author.bio        ? { description: author.bio } : {}),
    ...(author.linkedin_url ? { sameAs: [author.linkedin_url] } : {}),
    worksFor:       { '@id': ORG_ID },
  }
}

export function blogPostingSchema(post: {
  slug: string; title: string; excerpt: string | null; meta_description?: string | null
  feature_image_url: string | null; publication_date: string | null; updated_at?: string | null
  sources?: Array<{ label: string; url: string }> | null
  author?: { name: string; title?: string | null; photo_url?: string | null; bio?: string | null; linkedin_url?: string | null } | null
}, hasToc = false) {
  const citations = (post.sources ?? []).filter(s => s?.url)
  return {
    '@context':          'https://schema.org',
    '@type':             'BlogPosting',
    '@id':               `${SITE_URL}/blog/${post.slug}#article`,
    headline:            post.title,
    description:         post.excerpt || post.meta_description || '',
    ...(post.feature_image_url ? { image: [post.feature_image_url] } : {}),
    ...(post.publication_date ? { datePublished: post.publication_date } : {}),
    ...(post.updated_at ? { dateModified: post.updated_at } : {}),
    ...(citations.length ? { citation: citations.map(s => ({ '@type': 'CreativeWork', name: s.label || s.url, url: s.url })) } : {}),
    author:              post.author?.name
      ? authorPersonSchema(post.author)
      : { '@type': 'Organization', name: SITE_NAME, '@id': ORG_ID },
    publisher:           { '@id': ORG_ID },
    mainEntityOfPage:    `${SITE_URL}/blog/${post.slug}`,
    ...(hasToc ? { hasPart: { '@id': `${SITE_URL}/blog/${post.slug}#toc` } } : {}),
    inLanguage:          'en-GB',
  }
}

/**
 * HyperToc (schema.org/HyperToc) for a blog post's table of contents. Each
 * heading becomes a HyperTocEntry with an absolute anchor url and a
 * tocContinuation pointing to the next entry. The ids must match the anchor
 * ids injected into the body by lib/blog-toc.ts.
 */
export function hyperTocSchema(slug: string, headings: Array<{ id: string; text: string }>) {
  const postUrl = `${SITE_URL}/blog/${slug}`
  const tocId    = `${postUrl}#toc`
  const entryId  = (i: number) => `${tocId}-entry-${i + 1}`
  return {
    '@context': 'https://schema.org',
    '@type':    'HyperToc',
    '@id':      tocId,
    name:       'Table of contents',
    isPartOf:   { '@id': `${postUrl}#article` },
    tocEntry:   headings.map((h, i) => ({
      '@type':   'HyperTocEntry',
      '@id':     entryId(i),
      position:  i + 1,
      name:      h.text,
      url:       `${postUrl}#${h.id}`,
      ...(i < headings.length - 1 ? { tocContinuation: { '@id': entryId(i + 1) } } : {}),
    })),
  }
}

// A platform capability (policies, training, audits, CQC readiness…) as a Service provided by the org.
export function serviceSchema(opts: { name: string; description: string; path: string; serviceType?: string }) {
  return {
    '@context':    'https://schema.org',
    '@type':       'Service',
    '@id':         `${SITE_URL}${opts.path}#service`,
    name:          opts.name,
    description:   opts.description,
    serviceType:   opts.serviceType ?? 'Care compliance software',
    provider:      { '@id': ORG_ID },
    areaServed:    { '@type': 'Country', name: 'United Kingdom' },
    url:           `${SITE_URL}${opts.path}`,
    audience:      { '@type': 'BusinessAudience', name: 'UK care providers' },
  }
}

// A step-by-step process (e.g. the how-it-works flow) as HowTo, for featured-snippet / AIO eligibility.
export function howToSchema(opts: { name: string; description: string; path: string; steps: Array<{ name: string; text: string }> }) {
  return {
    '@context':  'https://schema.org',
    '@type':     'HowTo',
    '@id':       `${SITE_URL}${opts.path}#howto`,
    name:        opts.name,
    description: opts.description,
    inLanguage:  'en-GB',
    step:        opts.steps.map((s, i) => ({
      '@type':   'HowToStep',
      position:  i + 1,
      name:      s.name,
      text:      s.text,
    })),
  }
}

// A help / guide article. url is optional (the shared HelpArticle component doesn't know its route);
// headline + section + publisher are enough to be a valid, useful Article.
// A typed WebPage with machine-readable dates, for pages that are not articles (feature, collection and audit pages). It describes the page itself and
// links it to the site and publisher; the page's real subject (Service, ItemList, HowTo) stays in its own entity. Dates are only ever real ones, and a
// date that is not known is left out rather than guessed.
export function webPageSchema(opts: { url: string; name: string; description?: string | null; datePublished?: string | null; dateModified?: string | null; type?: 'WebPage' | 'CollectionPage' }) {
  return {
    '@context':   'https://schema.org',
    '@type':      opts.type ?? 'WebPage',
    '@id':        `${opts.url}#webpage`,
    url:          opts.url,
    name:         opts.name,
    ...(opts.description ? { description: opts.description } : {}),
    ...(opts.datePublished ? { datePublished: opts.datePublished.slice(0, 10) } : {}),
    ...(opts.dateModified ? { dateModified: opts.dateModified.slice(0, 10) } : {}),
    isPartOf:     { '@id': SITE_ID },
    publisher:    { '@id': ORG_ID },
    inLanguage:   'en-GB',
  }
}

export function articleSchema(opts: {
  title: string; description: string; section?: string; url?: string
  type?: 'Article' | 'TechArticle'; datePublished?: string; dateModified?: string; image?: string
}) {
  return {
    '@context':   'https://schema.org',
    '@type':      opts.type ?? 'TechArticle',
    ...(opts.url ? { '@id': `${opts.url}#article` } : {}),
    headline:     opts.title.length > 110 ? opts.title.slice(0, 107).replace(/\s+\S*$/, '') + '...' : opts.title,
    description:  opts.description,
    ...(opts.section ? { articleSection: opts.section } : {}),
    ...(opts.image ? { image: [opts.image] } : {}),
    // Dates are only ever real ones (git history, or the platform's own publish date): the field is left out when none is known.
    ...(opts.datePublished ? { datePublished: opts.datePublished } : {}),
    ...(opts.dateModified ? { dateModified: opts.dateModified } : {}),
    ...(opts.url ? { mainEntityOfPage: opts.url, url: opts.url } : {}),
    author:       { '@id': ORG_ID },
    publisher:    { '@id': ORG_ID },
    inLanguage:   'en-GB',
  }
}

// About / Contact pages as typed WebPages about the publisher entity — helps raters and LLMs resolve
// "who runs this site" and reconcile the Organization.
export function aboutPageSchema() {
  return {
    '@context':  'https://schema.org',
    '@type':     'AboutPage',
    '@id':       `${SITE_URL}/about#webpage`,
    url:         `${SITE_URL}/about`,
    name:        `About ${SITE_NAME}`,
    inLanguage:  'en-GB',
    isPartOf:    { '@id': SITE_ID },
    about:       { '@id': ORG_ID },
    mainEntity:  { '@id': ORG_ID },
  }
}

export function contactPageSchema() {
  return {
    '@context':  'https://schema.org',
    '@type':     'ContactPage',
    '@id':       `${SITE_URL}/contact#webpage`,
    url:         `${SITE_URL}/contact`,
    name:        `Contact ${SITE_NAME}`,
    inLanguage:  'en-GB',
    isPartOf:    { '@id': SITE_ID },
    about:       { '@id': ORG_ID },
  }
}

export function faqPageSchema(faqs: Array<{ question: string; answer: string }>) {
  return {
    '@context':  'https://schema.org',
    '@type':     'FAQPage',
    mainEntity:  faqs.map(f => ({
      '@type':         'Question',
      name:            f.question,
      acceptedAnswer:  { '@type': 'Answer', text: f.answer },
    })),
  }
}

// A purchasable, self-paced online training module as schema.org/Course, with a
// nested CourseInstance + Offer so it's eligible for Google's Course rich results
// (and read accurately by LLM/AI search). Populate from the module's own data.
// A purchasable training licence, for the /buy/[slug] pages. Course (on the matching
// /staff-training page) describes what is taught; Product describes what is sold, which is
// what lets Google show a price and availability. The two are linked with isSimilarTo so the
// pair reads as one thing rather than two unrelated entities.
export function productSchema(opts: {
  name: string
  description: string
  path: string          // e.g. /buy/care-certificate
  pricePence: number
  image?: string | null
  coursePath?: string   // e.g. /staff-training/care-certificate
  category?: string
}) {
  const price = (opts.pricePence / 100).toFixed(2)
  // Priced per learner and sold continuously, so the offer is open-ended rather than carrying
  // a priceValidUntil that would silently expire and start throwing Search Console warnings.
  return {
    '@context':   'https://schema.org',
    '@type':      'Product',
    '@id':        `${SITE_URL}${opts.path}#product`,
    name:         opts.name,
    description:  opts.description,
    url:          `${SITE_URL}${opts.path}`,
    ...(opts.image ? { image: opts.image } : {}),
    ...(opts.category ? { category: opts.category } : {}),
    brand:        { '@type': 'Brand', name: SITE_NAME },
    ...(opts.coursePath ? { isSimilarTo: { '@id': `${SITE_URL}${opts.coursePath}#course` } } : {}),
    offers: {
      '@type':          'Offer',
      price,
      priceCurrency:    'GBP',
      availability:     'https://schema.org/InStock',
      url:              `${SITE_URL}${opts.path}`,
      seller:           { '@id': ORG_ID },
      // One licence covers one member of staff.
      eligibleQuantity: { '@type': 'QuantitativeValue', unitText: 'learner', minValue: 1 },
    },
  }
}

// A curated list of pages (a /collection hub). ItemList tells Google the page IS a list and
// what is on it, rather than leaving it as an unclassified page of links.
export function itemListSchema(opts: {
  name: string
  path: string
  items: Array<{ name: string; path: string }>
}) {
  return {
    '@context':       'https://schema.org',
    '@type':          'ItemList',
    '@id':            `${SITE_URL}${opts.path}#itemlist`,
    name:             opts.name,
    url:              `${SITE_URL}${opts.path}`,
    numberOfItems:    opts.items.length,
    itemListOrder:    'https://schema.org/ItemListUnordered',
    itemListElement:  opts.items.map((it, i) => ({
      '@type':    'ListItem',
      position:   i + 1,
      name:       it.name,
      url:        `${SITE_URL}${it.path}`,
    })),
  }
}

// The subscription plans on /pricing, as one Product carrying an Offer per tier. A single
// Product with several offers is the shape Google expects for "one thing, several price
// points", rather than three unrelated Products competing for the same page.
export function pricingProductSchema(opts: {
  tiers: Array<{ name: string; pricePence: number; annualPence?: number | null; description?: string }>
}) {
  return {
    '@context':   'https://schema.org',
    '@type':      'Product',
    '@id':        `${SITE_URL}/pricing#product`,
    name:         `${SITE_NAME} subscription`,
    description:  'Policy access, staff training and CQC evidence for UK care services, priced per service per month.',
    url:          `${SITE_URL}/pricing`,
    brand:        { '@type': 'Brand', name: SITE_NAME },
    offers: opts.tiers.map(t => ({
      '@type':          'Offer',
      name:             t.name,
      ...(t.description ? { description: t.description } : {}),
      price:            (t.pricePence / 100).toFixed(2),
      priceCurrency:    'GBP',
      availability:     'https://schema.org/InStock',
      url:              `${SITE_URL}/pricing`,
      seller:           { '@id': ORG_ID },
      // Monthly, and the annual figure the page also prints (two months free).
      priceSpecification: [
        { '@type': 'UnitPriceSpecification', price: (t.pricePence / 100).toFixed(2), priceCurrency: 'GBP', unitText: 'month', billingIncrement: 1 },
        ...(t.annualPence ? [{ '@type': 'UnitPriceSpecification', price: (t.annualPence / 100).toFixed(2), priceCurrency: 'GBP', unitText: 'year', billingIncrement: 1 }] : []),
      ],
    })),
  }
}

export function courseSchema(opts: {
  name: string
  description: string
  path: string          // e.g. /staff-training/care-certificate
  buyPath: string       // e.g. /buy/care-certificate
  teaches: string[]
  languages: string[]   // BCP-47 codes
  pricePence: number
  workloadMinutes?: number
  /** Set for courses certified by The CPD Certification Service: the certificate is recognised
   *  by them and worth this many CPD hours. */
  cpd?: { hours: number }
  /** The course's lessons, in order (Google's Course "syllabusSections"). */
  syllabus?: string[]
  image?: string
}) {
  const price = (opts.pricePence / 100).toFixed(2)
  const minutes = Math.max(15, Math.round(opts.workloadMinutes ?? 60))
  const CPD_SERVICE = { '@type': 'Organization', name: 'The CPD Certification Service', url: 'https://www.cpduk.co.uk/' }
  return {
    '@context':                   'https://schema.org',
    '@type':                      'Course',
    '@id':                        `${SITE_URL}${opts.path}#course`,
    name:                         opts.name,
    description:                  opts.description,
    url:                          `${SITE_URL}${opts.path}`,
    provider:                     { '@type': 'Organization', name: SITE_NAME, url: SITE_URL, '@id': ORG_ID },
    ...(opts.image ? { image: opts.image } : {}),
    educationalCredentialAwarded: opts.cpd
      ? {
          '@type':            'EducationalOccupationalCredential',
          name:               'CPD Certified Course certificate',
          credentialCategory: 'Certificate',
          description:        'A named, dated certificate with the CPD mark for each learner who passes the knowledge assessment. It evidences completion of CPD Certified training; it is not a qualification.',
          recognizedBy:       CPD_SERVICE,
        }
      : 'Certificate of completion',
    ...(opts.cpd ? {
      // schema.org's StructuredValue has no 'value' property, so the CPD hours are its name.
      numberOfCredits:  { '@type': 'StructuredValue', name: `${opts.cpd.hours} ${opts.cpd.hours === 1 ? 'CPD hour' : 'CPD hours'}` },
    } : {}),
    coursePrerequisites:          'None. Open to all care staff.',
    isAccessibleForFree:          false,
    ...(opts.syllabus?.length ? {
      syllabusSections: opts.syllabus.map((name, i) => ({ '@type': 'Syllabus', name, position: i + 1 })),
    } : {}),
    ...(opts.teaches.length ? { teaches: opts.teaches } : {}),
    inLanguage:                   opts.languages,
    audience:                     { '@type': 'EducationalAudience', educationalRole: 'UK care staff' },
    offers: {
      '@type':        'Offer',
      category:       'Paid',
      price,
      priceCurrency:  'GBP',
      availability:   'https://schema.org/InStock',
      url:            `${SITE_URL}${opts.buyPath}`,
    },
    hasCourseInstance: {
      '@type':         'CourseInstance',
      courseMode:      'online',
      courseWorkload:  `PT${minutes}M`,
      // No 'instructor': schema.org only accepts a Person there, and the course is self-paced
      // online with no named tutor. The provider already names CareStream.
    },
  }
}

/** A care policy as a Product: written to order for the buyer's service, delivered as a digital
 *  document within 2 working days, with the 14 day refund guarantee and what it is checked against.
 *  `review` is emitted only when it carries a real numeric `rating` from the reviewer; a quote
 *  with no score produces no Review markup (never a default rating). */
export function policyProductSchema(opts: {
  slug: string
  title: string
  description: string
  pricePence: number
  image?: string
  laws: string[]
  elements: number
  review?: { body: string; author: string; setting: string; rating?: number }
}) {
  const url = `${SITE_URL}/care-policies/${opts.slug}`
  const prop = (name: string, value: string | number) => ({ '@type': 'PropertyValue', name, value })
  return {
    '@context':   'https://schema.org',
    '@type':      'Product',
    '@id':        `${url}#product`,
    name:         opts.title,
    description:  opts.description,
    url,
    sku:          `policy-${opts.slug}`,
    category:     'Care policies and procedures',
    ...(opts.image ? { image: opts.image } : {}),
    brand:        { '@type': 'Brand', name: SITE_NAME },
    audience:     { '@type': 'BusinessAudience', audienceType: 'CQC registered care providers in England' },
    additionalProperty: [
      ...opts.laws.map(l => prop('Checked against', l)),
      ...(opts.elements ? [prop('Required elements checked', opts.elements)] : []),
      prop('Written for', 'Your service, not a template'),
      prop('Reviewed', 'Read and approved by a person'),
      prop('Updates', 'First year of updates included'),
      prop('Format', 'Print-ready PDF on your letterhead, and in your dashboard'),
    ],
    offers: {
      '@type':         'Offer',
      url,
      price:           (opts.pricePence / 100).toFixed(2),
      priceCurrency:   'GBP',
      // Written to order and delivered within 2 working days: available to buy now.
      availability:    'https://schema.org/InStock',
      itemCondition:   'https://schema.org/NewCondition',
      seller:          { '@id': ORG_ID },
      shippingDetails: {
        '@type': 'OfferShippingDetails',
        shippingRate: { '@type': 'MonetaryAmount', value: '0', currency: 'GBP' },
        shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'GB' },
        deliveryTime: {
          '@type': 'ShippingDeliveryTime',
          handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 2, unitCode: 'DAY' },
          transitTime:  { '@type': 'QuantitativeValue', minValue: 0, maxValue: 0, unitCode: 'DAY' },
        },
      },
      hasMerchantReturnPolicy: {
        '@type': 'MerchantReturnPolicy',
        applicableCountry: 'GB',
        returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
        merchantReturnDays: 14,
        // A digital document: nothing is sent back. The refund is in full (refunds page).
        returnFees: 'https://schema.org/FreeReturn',
        merchantReturnLink: `${SITE_URL}/refunds`,
      },
    },
    // A Review in Product markup needs a reviewRating, and the rating must be the reviewer's own.
    // The quotes on the site are verbatim words with no score, so none is invented (this used to
    // default to 5): without a real score there is no Review markup, and the quote stays visible
    // on the page as ordinary content. aggregateRating is not used anywhere.
    ...(opts.review && typeof opts.review.rating === 'number' ? {
      review: {
        '@type': 'Review',
        reviewBody: opts.review.body,
        reviewRating: { '@type': 'Rating', ratingValue: opts.review.rating, bestRating: 5 },
        author: { '@type': 'Person', name: opts.review.author },
      },
    } : {}),
  }
}
