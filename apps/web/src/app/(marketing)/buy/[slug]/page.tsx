import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { ArrowLeft, ArrowRight, GraduationCap, Globe, RefreshCw, CheckCircle2 } from 'lucide-react'
import { BuyForm } from '@/components/marketing/buy-form'
import { BuyPageV2 } from '@/components/marketing/buy-page-v2'
import { pageMetadata } from '@/lib/page-meta'
import { careSetting } from '@/lib/care-setting'
import { fetchModules, relatedModules } from '@/lib/related-modules'
import { isV2 } from '@/lib/v2-rollout'
import { JsonLd } from '@/components/json-ld'
import { productSchema } from '@/lib/schema'
import { isFreeCpd, freeCpdHref } from '@/lib/free-cpd'

export const revalidate = 60

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

// The rebuilt template needs the whole record (summary, sections, duration, group), which the
// endpoint already returns; only this type was narrow.
type ModuleRecord = {
  slug: string
  title: string
  summary?: string | null
  group_label?: string | null
  duration_minutes?: number | null
  cpd_accredited?: boolean | null
  illustration_url?: string | null
  sections?: Array<{ heading: string; body?: string | null; image_url?: string | null }>
  outcomes?: string[]
  key_points?: string[]
  standards?: string[]
  frequency?: string | null
  requires_practical?: boolean | null
  question_count?: number | null
  pass_mark?: number | null
}

// ONLY a 404 from the API means "no such module". Anything else (the public rate limit's 429, a
// 5xx, a network error) retries once and then throws, which Next never caches, so a busy API
// cannot turn a purchase page into a stored 404. Same fix as /staff-training/[slug].
async function getModule(slug: string): Promise<ModuleRecord | null> {
  const url = `${API_URL}/public/training/standard-modules/${encodeURIComponent(slug)}`
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, attempt ? { cache: 'no-store' } : { next: { revalidate: 3600 } })
      .catch(() => null)
    if (res?.status === 404) return null
    if (res?.ok) return ((await res.json())?.data?.module ?? null) as ModuleRecord | null
    if (!attempt) await new Promise(r => setTimeout(r, 1500))
  }
  throw new Error(`Training module ${slug}: the API did not answer; not treating it as missing`)
}

async function getUnitPence(): Promise<number> {
  try {
    const res = await fetch(`${API_URL}/public/training/licence-price`, { next: { revalidate: 300 } })
    if (res.ok) return Number((await res.json())?.data?.unit_pence) || 2599
  } catch { /* fall through */ }
  return 2599
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const m = await getModule(slug)
  if (!m) return { title: 'Buy training | CareStreamAI' }
  // The checkout page for one module. NOT indexed (Len, 2026-10-08): Search Console reported the
  // /buy pages as duplicates of their /staff-training course pages, which are the ones to rank.
  // Followed, so links from it still count. pageMetadata adds the self-canonical and og tags.
  const title = `Buy ${m.title} Training for Your Team | CareStreamAI`
  // Led by this module's own summary, so no two buy pages share a description.
  const lead = careSetting(m.summary?.match(/[^.!?]+[.!?]+/)?.[0]?.trim() ?? '')
  const tail = 'One licence per staff member, no subscription, in over 60 languages.'
  const description = lead && lead.length + tail.length < 170
    ? `${lead} ${tail}`
    : `Buy ${m.title} training licences for just the staff who need them. ${tail}`
  // Use the module's own illustration for the social image; pageMetadata falls back to the CareStream card if absent.
  const image = m.illustration_url ? `${API_URL}${m.illustration_url}` : undefined
  return { ...(await pageMetadata(`/buy/${slug}`, { title, description, image })), robots: { index: false, follow: true } }
}

export default async function BuyPage(
  { params, searchParams }: {
    params: Promise<{ slug: string }>
    searchParams?: Promise<Record<string, string | string[] | undefined>>
  },
) {
  const { slug } = await params
  const [m, unitPence, allModules] = await Promise.all([getModule(slug), getUnitPence(), fetchModules()])
  if (!m) notFound()
  // Free CPD training (lib/free-cpd.ts): nothing to buy, so every old buy link lands on the free sign up.
  // (This is also why no Product price of 0 is built below: a free course never renders this page.)
  if (isFreeCpd(m)) redirect(freeCpdHref(slug))

  // Cross-links to other buy pages so every module's purchase page has several
  // dofollow internal links, not just the single one from its training page.
  const related = relatedModules(allModules, slug, { sameGroup: 3, windowCount: 4 })

  // What this page SELLS, as Product + Offer. The matching /staff-training page already carries
  // Course, which describes what is TAUGHT; without this the price printed on the page is
  // invisible to search. Built before the V2 branch so both templates emit the same markup.
  const productJson = productSchema({
    name:        `${m.title} training licence`,
    description: m.summary || `Buy ${m.title} training licences for your care staff, delivered in the CareStream hub in any language.`,
    path:        `/buy/${slug}`,
    pricePence:  unitPence,
    image:       m.illustration_url ?? null,
    coursePath:  `/staff-training/${slug}`,
    category:    m.group_label ?? undefined,
  })

  // Opt-in with ?v2=1 until it is signed off, the same as the other ported families. It renders
  // this same record, so the flag changes the design and nothing else.
  const sp = await searchParams
  if (await isV2('buy', sp)) {
    return (
      <>
      <JsonLd data={productJson} />
      <BuyPageV2
        module={{ ...m, slug }}
        unitPence={unitPence}
        // Six, as the theme lists: same selection as the current page, one fewer link.
        related={related.slice(0, 6).map(r => ({ slug: r.slug, title: r.title, group_label: r.group_label }))}
        apiUrl={API_URL}
      />
      </>
    )
  }

  return (
    <>
    <JsonLd data={productJson} />
    <section className="bg-neutral-light py-16 md:py-24">
      <div className="mx-auto max-w-content px-6">
        <Link href={`/staff-training/${slug}`} className="mb-8 inline-flex items-center gap-1.5 text-sm font-semibold text-teal hover:text-teal-dark">
          <ArrowLeft size={15} /> Back to {m.title}
        </Link>

        <div className="grid gap-10 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
          {/* Left — what you get */}
          <div>
            <span className="mb-3 inline-block rounded-full bg-blue-100 px-3 py-1 text-xs font-bold uppercase tracking-widest text-blue-700">Buy training</span>
            <h1 className="mb-4 text-4xl font-extrabold leading-tight text-neutral-dark md:text-5xl">
              {m.title} training for your team
            </h1>
            <p className="mb-8 max-w-xl text-lg leading-relaxed text-neutral-mid">
              Buy training licences for just your team, no full CareStream subscription needed. Each licence gives one
              staff member the complete <strong>{m.title}</strong> module, delivered in our hub in any language.
            </p>
            <ul className="space-y-3">
              {[
                { Icon: GraduationCap, text: 'Full teach-then-assess training with a real scenario and an assessment' },
                { Icon: Globe,         text: 'Completed in the hub in over 60 languages' },
                { Icon: RefreshCw,     text: 'Wrong answers trigger a short follow-up lesson, so the gap is closed' },
                { Icon: CheckCircle2,  text: 'A completion record and certificate for your CQC evidence' },
              ].map(({ Icon, text }) => (
                <li key={text} className="flex items-start gap-3 text-neutral-dark">
                  <Icon size={18} className="mt-0.5 flex-shrink-0 text-teal" />
                  <span className="leading-relaxed">{text}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Right — the form */}
          <div>
            <BuyForm slug={slug} moduleName={m.title} unitPence={unitPence} />
          </div>
        </div>
      </div>
    </section>

    {/* Other modules — internal linking with module titles as anchor text. */}
    {related.length > 0 && (
      <section className="bg-white py-16">
        <div className="mx-auto max-w-content px-6">
          <h2 className="mb-2 text-2xl font-extrabold text-neutral-dark md:text-3xl">Buy other training</h2>
          <p className="mb-8 text-neutral-mid">Licence any of these for your team the same way, no full subscription needed.</p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {related.map((r) => (
              <Link
                key={r.slug}
                href={isFreeCpd(r) ? `/staff-training/${r.slug}` : `/buy/${r.slug}`}     // a free CPD course's /buy/ page redirects to sign up, so link to the course page
                className="group flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-5 transition-colors hover:border-teal"
              >
                <span>
                  {r.group_label && <span className="mb-1 block text-xs font-bold uppercase tracking-wide text-teal">{r.group_label}</span>}
                  <span className="font-semibold text-neutral-dark group-hover:text-teal">Buy {r.title} training</span>
                </span>
                <ArrowRight size={16} className="shrink-0 text-neutral-mid group-hover:text-teal" />
              </Link>
            ))}
          </div>
        </div>
      </section>
    )}
    </>
  )
}
