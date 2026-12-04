'use client'

import { usePathname } from 'next/navigation'
import { JsonLd } from './json-ld'
import { BreadcrumbNav } from './breadcrumb-nav'
import { breadcrumbSchema } from '@/lib/schema'

// Words that are acronyms in the care sector, shown in capitals rather than title case
// ("data-protection-gdpr" reads "Data Protection GDPR", not "Data Protection Gdpr").
const ACRONYMS = new Set(['gdpr', 'cqc', 'coshh', 'riddor', 'dbs', 'dols', 'mca', 'ppe', 'ipc', 'uk', 'nhs', 'dse', 'cpd', 'peg', 'vte', 'who', 'ico', 'dspt', 'lpa', 'nvq', 'hca', 'ai', 'faq', 'dpa', 'hr', 'eol', 'loler'])
const titleCase = (s: string) =>
  s.split('-').map(w => (ACRONYMS.has(w) ? w.toUpperCase() : w.replace(/^\w/, c => c.toUpperCase()))).join(' ')

// Sections that emit their OWN trail (components/page-breadcrumb-json-ld.tsx), using the page's real title and a parent that
// exists. The layout skips them so a page never carries two BreadcrumbLists:
//  - features, uses, collection: no index page at their own path (/features, /uses and /collection are 404), so a trail built
//    from path segments would point at a URL that does not exist (detail pages only);
//  - scenarios, cqc-well-led: the index and every detail page emit their own;
//  - care-audits detail pages and care-policies/packs/*: their templates emit their own.
const OWN_TRAIL_DETAIL = new Set(['features', 'uses', 'collection', 'care-audits'])
const OWN_TRAIL_ALL = new Set(['scenarios', 'cqc-well-led'])
const ownTrail = (segments: string[]) =>
  OWN_TRAIL_ALL.has(segments[0]) ||
  (segments.length > 1 && OWN_TRAIL_DETAIL.has(segments[0])) ||
  (segments[0] === 'care-policies' && segments[1] === 'packs')

// The visible trail is shown on the sections whose detail pages are content a visitor arrives on from search, and whose parent
// index exists. Course pages (/staff-training/<course>) and blog posts are the main ones.
const VISIBLE_ROOTS = new Set(['blog', 'staff-training', 'care-policies'])

function trailFor(pathname: string | null) {
  if (!pathname || pathname === '/') return null
  const segments = pathname.split('/').filter(Boolean)
  if (ownTrail(segments)) return null
  const items = [{ name: 'Home', path: '/' }]
  let acc = ''
  for (const seg of segments) {
    acc += `/${seg}`
    items.push({ name: titleCase(seg), path: acc })
  }
  return { segments, items }
}

// Emits a BreadcrumbList for the current path (Home › … › Page). Applied site-wide
// in the marketing layout. Skipped on the homepage (no breadcrumb needed) and on the
// sections above.
export function BreadcrumbsJsonLd() {
  const t = trailFor(usePathname())
  return t ? <JsonLd data={breadcrumbSchema(t.items)} /> : null
}

// The same trail as a visible line, at the top of the page content (the layout places it inside <main>). Two segments deep
// (Home › Section › Page) in the sections above only; deeper paths such as /cart are left alone.
export function BreadcrumbsNav() {
  const t = trailFor(usePathname())
  if (!t || t.segments.length !== 2 || !VISIBLE_ROOTS.has(t.segments[0])) return null
  return <BreadcrumbNav items={t.items} />
}
