import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { JsonLd } from '@/components/json-ld'
import { TopicLinks } from '@/components/marketing/topic-links'
import { PageBreadcrumbJsonLd } from '@/components/page-breadcrumb-json-ld'
import { KeywordHighlighter } from '@/components/marketing/keyword-highlighter'
import { ScenarioPageView } from '@/components/marketing/scenario-page'
import { articleSchema, faqPageSchema, SITE_URL } from '@/lib/schema'
import { pageDates } from '@/lib/page-dates'
import { DEFAULT_OG_IMAGE, absoluteImage } from '@/lib/page-meta'
import { plainText } from '@/lib/scenarios'
import { getScenarioReadNext } from '@/lib/scenario-readnext'
import { publishedScenarios } from '@/data/scenarios'
import { getPublishedScenarioAsync } from '@/lib/scenarios-db'

export const revalidate = 300
// Pages published from the platform after the last deploy are rendered on first visit and cached for five minutes.
export const dynamicParams = true

export function generateStaticParams() {
  return publishedScenarios().map(s => ({ slug: s.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const s = await getPublishedScenarioAsync(slug)
  if (!s) return { title: 'Not found' }
  const image = absoluteImage(s.image) || DEFAULT_OG_IMAGE
  return {
    title: { absolute: s.meta_title },
    description: s.meta_description,
    alternates: { canonical: `${SITE_URL}/scenarios/${slug}` },
    openGraph: { type: 'website', title: s.meta_title, description: s.meta_description, url: `${SITE_URL}/scenarios/${slug}`, images: [image] },
    twitter: { card: 'summary_large_image', title: s.meta_title, description: s.meta_description, images: [image] },
  }
}

export default async function ScenarioRoute({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const s = await getPublishedScenarioAsync(slug)
  if (!s) notFound()
  const readNext = await getScenarioReadNext(s.read_next)
  const faqs = s.faqs.groups.flatMap(g => g.items).map(f => ({ question: f.q, answer: plainText(f.a) }))
  // Real dates only: the platform's own publish and edit dates for a database page (it wins over a repository page with the same slug), otherwise git history for a repository page.
  const dates = (s.published_at || s.updated_at)
    ? { published: (s.published_at ?? s.updated_at ?? undefined)?.slice(0, 10), modified: (s.updated_at ?? s.published_at ?? undefined)?.slice(0, 10) }
    : pageDates('scenarios', slug)
  return (
    <>
      <JsonLd data={articleSchema({ type: 'Article', title: plainText(s.title), description: s.meta_description, section: 'Scenarios', url: `${SITE_URL}/scenarios/${slug}`,
                                    image: absoluteImage(s.image) || DEFAULT_OG_IMAGE, datePublished: dates.published, dateModified: dates.modified })} />
      <PageBreadcrumbJsonLd trail={[{ name: 'Scenarios', path: '/scenarios' }, { name: plainText(s.title), path: `/scenarios/${slug}` }]} />
      {faqs.length > 0 && <JsonLd data={faqPageSchema(faqs)} />}
      <ScenarioPageView s={s} readNext={readNext} dates={dates} />
      <TopicLinks kind="scenario" slug={slug} want={{ neighbours: 3, audit: 2, policy: 1, course: 1 }} />
      <KeywordHighlighter slug={s.slug} keywords={{ primary: s.primary_keyword, secondary: s.secondary_keywords }} />
    </>
  )
}
