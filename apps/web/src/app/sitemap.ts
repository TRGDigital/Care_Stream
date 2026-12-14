import { MetadataRoute } from 'next'
import { templateDate } from '@/lib/page-dates'
import { SETTINGS_LIST } from '@/lib/settings/list'
import { ROLE_PAGES } from '@/lib/role-pages'
import { AUDIT_PAGES } from '@/lib/audit-pages'
import { allPublishedScenarios } from '@/lib/scenarios-db'

// Canonical host is www (the apex 308-redirects to it). The sitemap MUST use www
// or Google reports every entry as "Page with redirect".
const BASE = 'https://www.carestreamai.com'

type Entry = { url: string; lastModified?: Date; changeFrequency?: MetadataRoute.Sitemap[number]['changeFrequency']; priority?: number }

// The "who we serve" index plus every per-setting page.
const SETTINGS: Entry[] = [
  { url: '/who-we-serve', changeFrequency: 'monthly', priority: 0.7 },
  ...SETTINGS_LIST.map((s) => ({ url: `/${s.slug}`, changeFrequency: 'monthly' as const, priority: 0.8 })),
]

const MARKETING: Entry[] = [
  { url: '/',                                      changeFrequency: 'weekly',  priority: 1.0 },
  { url: '/how-it-works',                          changeFrequency: 'monthly', priority: 0.9 },
  { url: '/care-policies',                         changeFrequency: 'monthly', priority: 0.9 },
  { url: '/policy-gap-detection',                  changeFrequency: 'monthly', priority: 0.9 },
  { url: '/pricing',                               changeFrequency: 'weekly',  priority: 0.9 },
  { url: '/features/web-chat-interface',           changeFrequency: 'monthly', priority: 0.7 },
  { url: '/who-its-for',                           changeFrequency: 'monthly', priority: 0.8 },
  ...ROLE_PAGES.map(r => ({ url: `/who-its-for/${r.role}`, changeFrequency: 'monthly' as const, priority: 0.7 })),
  { url: '/staff-training',                        changeFrequency: 'monthly', priority: 0.9 },
  { url: '/training-platform',                     changeFrequency: 'monthly', priority: 0.9 },
  { url: '/hr-policies',                           changeFrequency: 'monthly', priority: 0.9 },
  { url: '/care-audits',                           changeFrequency: 'monthly', priority: 0.9 },
  ...AUDIT_PAGES.map(a => ({ url: `/care-audits/${a.slug}`, changeFrequency: 'monthly' as const, priority: 0.7 })),
  { url: '/cqc-compliance',                        changeFrequency: 'monthly', priority: 0.9 },
  { url: '/cqc-well-led',                          changeFrequency: 'monthly', priority: 0.9 },
  ...['governance', 'learning', 'inclusion', 'direction'].map(x => ({ url: `/cqc-well-led/${x}`, changeFrequency: 'monthly' as const, priority: 0.8 })),
  { url: '/cqc-staff-questions',                   changeFrequency: 'monthly', priority: 0.8 },
  { url: '/business-continuity',                   changeFrequency: 'monthly', priority: 0.8 },
  { url: '/cqc-report-chat',                       changeFrequency: 'monthly', priority: 0.8 },
  { url: '/regulatory-knowledge',                  changeFrequency: 'monthly', priority: 0.7 },
  { url: '/rag',                                   changeFrequency: 'monthly', priority: 0.7 },
  { url: '/residential-care',                      changeFrequency: 'monthly', priority: 0.8 },
  { url: '/nursing-homes',                         changeFrequency: 'monthly', priority: 0.8 },
  { url: '/domiciliary-care',                      changeFrequency: 'monthly', priority: 0.8 },
  { url: '/about',                                 changeFrequency: 'monthly', priority: 0.7 },
  { url: '/trust',                                 changeFrequency: 'monthly', priority: 0.7 },
  { url: '/offers',                                changeFrequency: 'weekly',  priority: 0.7 },
  { url: '/staff-training/team-pricing',           changeFrequency: 'monthly', priority: 0.7 },
  { url: '/refunds',                               changeFrequency: 'monthly', priority: 0.6 },
  { url: '/cpd-certified',                         changeFrequency: 'monthly', priority: 0.7 },
  { url: '/case-studies',                          changeFrequency: 'monthly', priority: 0.7 },
  { url: '/blog',                                  changeFrequency: 'weekly',  priority: 0.8 },
  { url: '/faq',                                   changeFrequency: 'monthly', priority: 0.6 },
  { url: '/demo',                                  changeFrequency: 'monthly', priority: 0.8 },
  { url: '/contact',                               changeFrequency: 'monthly', priority: 0.6 },
  { url: '/languages',                             changeFrequency: 'monthly', priority: 0.6 },
  // Legal pages (static routes) — indexable, so they belong in the sitemap.
  { url: '/privacy',                               changeFrequency: 'yearly',  priority: 0.3 },
  { url: '/terms',                                 changeFrequency: 'yearly',  priority: 0.3 },
  { url: '/cookies',                               changeFrequency: 'yearly',  priority: 0.3 },
  { url: '/dpa',                                   changeFrequency: 'yearly',  priority: 0.3 },
]

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

// A real last modified date, or undefined. lastmod is only worth sending when it is true: Google
// learns to ignore it on a sitemap that stamps every URL with the time of the request. So a URL
// whose source has no date (the hand-listed marketing pages, settings pages, training and policy
// pages, which the API does not date) carries no lastmod at all.
function realDate(v: unknown): Date | undefined {
  if (typeof v !== 'string' && !(v instanceof Date)) return undefined
  const d = new Date(v)
  return Number.isNaN(d.getTime()) ? undefined : d
}

const latestOf = (a?: Date, b?: Date) => (a && b ? (a > b ? a : b) : a ?? b)

// The per-module staff-training guide pages are data-driven, so pull their paths
// from the API rather than hard-coding them. Falls back to none on error.
async function trainingPages(): Promise<Entry[]> {
  try {
    const res = await fetch(`${API_URL}/public/training/seo-index`, { next: { revalidate: 900 } })
    if (res.ok) {
      const pages = (await res.json())?.data?.pages ?? []
      const tpl = realDate(templateDate('course'))
      return (pages as Array<{ path?: string; updated_at?: string | null }>)
        .filter((p) => p.path)
        // lastmod = the later of the module's own date and the day the course page template last changed; both are real, neither is invented.
        .map((p) => ({ url: p.path as string, lastModified: latestOf(realDate(p.updated_at), tpl), changeFrequency: 'monthly' as const, priority: 0.7 }))
    }
  } catch {
    // fall through
  }
  return []
}

// The per-module purchase pages mirror the staff-training slugs, so derive their
// /buy/<slug> paths from the same seo-index feed. Falls back to none on error.
// No longer listed (2026-10-08): the /buy pages are noindex, checkout pages that duplicated the
// course pages. Kept so the list can come back if they are ever made indexable again.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function buyPages(): Promise<Entry[]> {
  try {
    const res = await fetch(`${API_URL}/public/training/seo-index`, { next: { revalidate: 900 } })
    if (res.ok) {
      const pages = (await res.json())?.data?.pages ?? []
      return (pages as Array<{ path?: string }>)
        .map((p) => p.path?.match(/^\/staff-training\/(.+)$/)?.[1])
        .filter((slug): slug is string => !!slug)
        .map((slug) => ({ url: `/buy/${slug}`, changeFrequency: 'monthly' as const, priority: 0.6 }))
    }
  } catch {
    // fall through
  }
  return []
}

// The policy shop's product pages (/care-policies/<slug>), from the same catalogue the
// pages themselves render from, so a policy taken off sale drops out of the sitemap too.
async function policyPages(): Promise<Entry[]> {
  try {
    const res = await fetch(`${API_URL}/public/policy-shop/catalogue`, { next: { revalidate: 3600 } })
    if (res.ok) {
      const data = (await res.json())?.data ?? {}
      const products = (data.products ?? []) as Array<{ slug?: string; updated_at?: string }>
      const tpl = realDate(templateDate('policy'))
      const bundles = (data.bundles ?? []) as Array<{ key?: string }>
      return [
        ...products
          .filter((p): p is { slug: string; updated_at?: string } => !!p.slug)
          .map((p) => ({ url: `/care-policies/${p.slug}`, lastModified: latestOf(realDate(p.updated_at), tpl), changeFrequency: 'monthly' as const, priority: 0.7 })),
        // The policy packs have a page each (/care-policies/packs/<key>); the Complete Library has none.
        ...bundles
          .filter((b): b is { key: string } => !!b.key && b.key !== 'complete-library')
          .map((b) => ({ url: `/care-policies/packs/${b.key}`, changeFrequency: 'monthly' as const, priority: 0.7 })),
      ]
    }
  } catch {
    // fall through
  }
  return []
}

// Blog posts are DB-driven (published in the platform admin), so pull their slugs
// from the public API rather than hard-coding them. Falls back to none on error.
async function blogPages(): Promise<Entry[]> {
  try {
    const res = await fetch(`${API_URL}/public/blog/posts`, { next: { revalidate: 900 } })
    if (res.ok) {
      const posts = (await res.json())?.data?.posts ?? []
      return (posts as Array<{ slug?: string; updated_at?: string; publication_date?: string }>)
        .filter((p) => p.slug)
        .map((p) => ({
          url: `/blog/${p.slug}`,
          // updated_at once the API sends it; the publication date is the true floor until then.
          lastModified: realDate(p.updated_at) ?? realDate(p.publication_date),
          changeFrequency: 'monthly' as const, priority: 0.7,
        }))
    }
  } catch {
    // fall through
  }
  return []
}

// Collections are DB-driven (published in the platform admin), so pull their slugs
// from the public API rather than hard-coding them. Falls back to none on error.
// Collections that redirect to another collection, so the sitemap must not list them (a sitemap lists final addresses only).
const REDIRECTED_COLLECTIONS = new Set(['medicine-policies']) // redirects to medicines-policies

async function collectionPages(): Promise<Entry[]> {
  try {
    const res = await fetch(`${API_URL}/public/collections`, { next: { revalidate: 900 } })
    if (res.ok) {
      const collections = (await res.json())?.data?.collections ?? []
      const items = (collections as Array<{ slug?: string; updated_at?: string }>)
        .filter((c) => c.slug && !REDIRECTED_COLLECTIONS.has(c.slug))
        .map((c) => ({ url: `/collection/${c.slug}`, lastModified: realDate(c.updated_at), changeFrequency: 'monthly' as const, priority: 0.7 }))
      // Include the index when there is at least one collection. It lists them all, so it changes
      // when the most recently changed collection does.
      const newest = items.reduce<Date | undefined>((m, i) => (i.lastModified && (!m || i.lastModified > m) ? i.lastModified : m), undefined)
      return items.length > 0 ? [{ url: '/collections', lastModified: newest, changeFrequency: 'weekly', priority: 0.7 }, ...items] : []
    }
  } catch {
    // fall through
  }
  return []
}

// Feature pages are DB-driven (published in the platform admin), so pull their
// slugs from the public API rather than hard-coding them. Falls back to none.
async function featurePages(): Promise<Entry[]> {
  try {
    const res = await fetch(`${API_URL}/public/feature-pages`, { next: { revalidate: 900 } })
    if (res.ok) {
      const items = (await res.json())?.data?.featurePages ?? []
      return (items as Array<{ slug?: string; updated_at?: string }>)
        .filter((f) => f.slug)
        .map((f) => ({ url: `/features/${f.slug}`, lastModified: realDate(f.updated_at), changeFrequency: 'monthly' as const, priority: 0.7 }))
    }
  } catch {
    // fall through
  }
  return []
}

// CMS content pages are DB-driven (managed in the platform Pages tab) and rendered
// by the [...slug] catch-all — e.g. /client-services-agreement. Pull the published
// ones from the API so they appear in the sitemap without a per-page code change.
async function cmsPages(): Promise<Entry[]> {
  try {
    const res = await fetch(`${API_URL}/public/site-pages/index`, { next: { revalidate: 900 } })
    if (res.ok) {
      const pages = (await res.json())?.data?.pages ?? []
      return (pages as Array<{ path?: string; updated_at?: string }>)
        .filter((p) => p.path && p.path.startsWith('/'))
        .map((p) => ({ url: p.path as string, lastModified: realDate(p.updated_at), changeFrequency: 'monthly' as const, priority: 0.4 }))
    }
  } catch {
    // fall through
  }
  return []
}

// The /uses/<slug> user case pages are DB-driven (published in the platform admin) and linked
// from the navigation of every page, so they belong here. Same feed the pages render from, so an
// unpublished page drops out. Falls back to none on error.
async function usePages(): Promise<Entry[]> {
  try {
    const res = await fetch(`${API_URL}/public/user-cases`, { next: { revalidate: 900 } })
    if (res.ok) {
      const pages = (await res.json())?.data?.pages ?? []
      return (pages as Array<{ slug?: string; updated_at?: string }>)
        .filter((p) => p.slug)
        .map((p) => ({ url: `/uses/${p.slug}`, lastModified: realDate(p.updated_at), changeFrequency: 'monthly' as const, priority: 0.7 }))
    }
  } catch {
    // fall through
  }
  return []
}

// Scenario pages come from the repository (src/data/scenarios), published ones only, plus their hub.
async function scenarioPages(): Promise<Entry[]> {
  const list = await allPublishedScenarios()
  if (list.length === 0) return []
  return [
    { url: '/scenarios', changeFrequency: 'weekly' as const, priority: 0.7 },
    ...list.map((p) => ({ url: `/scenarios/${p.slug}`, changeFrequency: 'monthly' as const, priority: 0.7 })),
  ]
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Dedupe by path (some settings also appear in MARKETING), first entry wins.
  const seen = new Set<string>()
  const [training, policies, blog, collections, features, uses, cms, scenarios] = await Promise.all([trainingPages(), policyPages(), blogPages(), collectionPages(), featurePages(), usePages(), cmsPages(), scenarioPages()])
  const entries = [...MARKETING, ...SETTINGS, ...training, ...policies, ...blog, ...collections, ...features, ...uses, ...scenarios, ...cms].filter((e) => {
    if (seen.has(e.url)) return false
    seen.add(e.url)
    return true
  })
  return entries.map(({ url, lastModified, changeFrequency, priority }) => ({
    url:             `${BASE}${url}`,
    ...(lastModified ? { lastModified } : {}),
    changeFrequency,
    priority,
  }))
}
