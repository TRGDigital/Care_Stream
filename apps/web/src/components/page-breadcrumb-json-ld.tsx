import { JsonLd } from './json-ld'
import { BreadcrumbNav } from './breadcrumb-nav'
import { breadcrumbSchema } from '@/lib/schema'

/** A breadcrumb trail (schema AND the visible line) for a detail page whose section has no index page of its own, or whose
 *  parent is a different page from the one the URL path implies. Home is always the first
 *  crumb. `trail` lists the real, resolvable ancestors then the page itself, with the page's
 *  own title as the last name (the same words as its H1 or title, never the URL slug).
 *  Place it at the top of the page: the visible line renders where it is put. The layout's generic trail
 *  (components/breadcrumbs-json-ld.tsx) skips these sections so a page never has two lists. */
export function PageBreadcrumbJsonLd({ trail }: { trail: Array<{ name: string; path: string }> }) {
  const items = [{ name: 'Home', path: '/' }, ...trail]
  return (
    <>
      <JsonLd data={breadcrumbSchema(items)} />
      <BreadcrumbNav items={items} />
    </>
  )
}
