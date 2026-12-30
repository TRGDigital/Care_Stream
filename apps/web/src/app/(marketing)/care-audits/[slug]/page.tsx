import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { AUDIT_PAGES, AUDIT_PAGE_BY_SLUG } from '@/lib/audit-pages'
import { TopicLinks } from '@/components/marketing/topic-links'
import { AuditProductPage } from '@/components/marketing/audit-product-page'
import { JsonLd } from '@/components/json-ld'
import { webPageSchema, SITE_URL } from '@/lib/schema'
import { pageDates } from '@/lib/page-dates'

// One product page per audit that has a data file in lib/audit-pages. Anything else is a 404.
export const dynamicParams = false
export function generateStaticParams() {
  return AUDIT_PAGES.map(p => ({ slug: p.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = AUDIT_PAGE_BY_SLUG.get((await params).slug)
  if (!p) return {}
  const url = `https://www.carestreamai.com/care-audits/${p.slug}`
  return {
    title: p.seo_title,
    description: p.meta_description,
    alternates: { canonical: url },
    openGraph: { type: 'website', title: p.seo_title, description: p.meta_description, url },
  }
}

export default async function AuditPage({ params }: { params: Promise<{ slug: string }> }) {
  const p = AUDIT_PAGE_BY_SLUG.get((await params).slug)
  if (!p) notFound()
  const dates = pageDates('care-audits', p.slug)      // real dates from git history of the page's data file
  return (
    <>
      <JsonLd data={webPageSchema({ url: `${SITE_URL}/care-audits/${p.slug}`, name: p.seo_title, description: p.meta_description, datePublished: dates.published, dateModified: dates.modified })} />
      <AuditProductPage page={p} />
      <TopicLinks kind="audit" slug={p.slug} want={{ neighbours: 3, course: 1, policy: 1, scenario: 1, blog: 2 }} />
    </>
  )
}
