import Link from 'next/link'
import { topicLinks, type Kind, type Want } from '@/lib/topic-links'

const GROUP: Record<Kind, string> = {
  course: 'Training that goes with this', policy: 'The matching policy', audit: 'Audits to run', scenario: 'See it in a real situation', blog: 'Read next',
}
const ORDER: Kind[] = ['course', 'policy', 'audit', 'scenario', 'blog']

/** "Related on CareStream": links to the pages on the same topic in the other sections, chosen by lib/topic-links.ts. Plain links with the
 *  page's own title as the words, so each linked page gets a normal followed link. Renders nothing when there is nothing relevant. A failed
 *  lookup also renders nothing: this block is an addition to the page, never part of it. */
export async function TopicLinks({ kind, slug, want, heading = 'Related on CareStream' }: { kind: Kind; slug: string; want: Want & { neighbours?: number }; heading?: string }) {
  let links: Awaited<ReturnType<typeof topicLinks>> = []
  try { links = await topicLinks({ kind, slug }, want) } catch { return null }
  if (!links.length) return null
  const same = links.filter(l => l.kind === kind)
  const groups = ORDER.map(k => ({ k, items: links.filter(l => l.kind === k && k !== kind) })).filter(g => g.items.length)
  if (same.length) groups.push({ k: kind, items: same })
  return (
    <section className="bg-white py-12" aria-label={heading}>
      <div className="mx-auto max-w-content px-6">
        <h2 className="mb-6 text-2xl font-extrabold text-neutral-dark">{heading}</h2>
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map(g => (
            <div key={g.k}>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-teal">{g.k === kind ? `More ${kind === 'audit' ? 'audits' : kind === 'scenario' ? 'scenarios' : kind === 'policy' ? 'policies' : kind === 'course' ? 'courses' : 'posts'}` : GROUP[g.k]}</h3>
              <ul className="m-0 list-none space-y-2 p-0">
                {g.items.map(l => (
                  <li key={l.path}><Link href={l.path} className="font-semibold text-neutral-dark underline-offset-2 hover:text-teal hover:underline">{l.title}</Link></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
