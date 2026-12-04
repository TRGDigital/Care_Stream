// Cross-section internal links, chosen by topic. Care audits, scenarios, policies, courses and blog posts each link mainly to their own kind, so
// audits and scenarios (one link each from an index page) were starved of links. This builds ONE catalogue of every page that has a detail page,
// scores topic overlap with words weighted by how rare they are (so "care" and "policy" count for little, "pressure" and "ulcer" count for a lot),
// and only offers a link when the match is strong. The same-kind "neighbours" use a fixed rotating window over the page order, so every page
// receives exactly `n` links from its siblings (the pattern lib/related-modules.ts uses for courses).
import { AUDIT_PAGES } from '@/lib/audit-pages'
import { allPublishedScenarios } from '@/lib/scenarios-db'
import { plainText } from '@/lib/scenarios'
import { fetchModules } from '@/lib/related-modules'

export type Kind = 'audit' | 'scenario' | 'policy' | 'course' | 'blog'
export interface TopicItem { kind: Kind; slug: string; title: string; path: string; words: string[] }
export interface TopicLink { kind: Kind; title: string; path: string }
export type Want = Partial<Record<Kind, number>>

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'
const PATH: Record<Kind, (s: string) => string> = {
  audit: s => `/care-audits/${s}`, scenario: s => `/scenarios/${s}`, policy: s => `/care-policies/${s}`, course: s => `/staff-training/${s}`, blog: s => `/blog/${s}`,
}

// Words that say nothing about the topic here (every page is a care page).
const STOP = new Set(('a an and are as at be by can do does for from how in is it its of on or our should that the their this to under what when where which who why with without you your ' +
  'care caring cares home homes service services staff team teams training train course courses policy policies audit audits checklist guide guides scenario CQC cqc regulation regulations ' +
  'manager managers provider providers good outstanding best practice practices need needs make makes using use used get gets act time times support supported change changed changes new level levels review reviews record records monthly weekly daily month week year one two three four five six what why').split(/\s+/))
const stem = (w: string) => (w.length > 5 ? w.replace(/(ing|ed|es|s)$/, '') : w.length > 3 ? w.replace(/s$/, '') : w)
export const wordsOf = (text: string): string[] =>
  Array.from(new Set(plainText(text).toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/-/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w)).map(stem)))

async function json<T>(url: string, pick: (d: any) => T, fallback: T): Promise<T> {
  try { const r = await fetch(url, { next: { revalidate: 3600 } }); if (!r.ok) return fallback; return pick((await r.json())?.data) } catch { return fallback }
}

/** Every page that can be linked to. Cached by fetch for an hour; a failed source just contributes nothing. */
export async function loadCatalogue(): Promise<TopicItem[]> {
  const [scenarios, policies, courses, posts] = await Promise.all([
    allPublishedScenarios().catch(() => []),
    json<any[]>(`${API_URL}/public/policy-shop/catalogue`, d => d?.products ?? [], []),
    fetchModules().catch(() => []),
    json<any[]>(`${API_URL}/public/blog/posts`, d => d?.posts ?? [], []),
  ])
  const out: TopicItem[] = []
  const add = (kind: Kind, slug: string, title: string, extra = '') => { if (slug && title) out.push({ kind, slug, title, path: PATH[kind](slug), words: wordsOf(`${title} ${slug} ${extra}`) }) }
  for (const a of AUDIT_PAGES) add('audit', a.slug, a.name, a.h1)
  for (const s of scenarios) add('scenario', s.slug, plainText(s.card_title || s.title), `${s.primary_keyword ?? ''} ${(s.secondary_keywords ?? []).join(' ')}`)
  for (const p of policies) if (p.slug && p.active !== false) add('policy', p.slug, p.title)
  for (const m of courses) add('course', m.slug, m.title)
  for (const b of posts) add('blog', b.slug, b.title)
  return out
}

/** Pure scoring, so it can be tested without the network. Cosine similarity on rarity weights (idf). */
export function rank(all: TopicItem[], self: TopicItem, kind: Kind, minScore: number): Array<{ item: TopicItem; score: number }> {
  const df = new Map<string, number>()
  for (const it of all) for (const w of it.words) df.set(w, (df.get(w) ?? 0) + 1)
  const idf = (w: string) => Math.log(1 + all.length / (df.get(w) ?? 1))
  const norm = (ws: string[]) => Math.sqrt(ws.reduce((n, w) => n + idf(w) ** 2, 0)) || 1
  const sn = norm(self.words), selfSet = new Set(self.words)
  return all.filter(it => it.kind === kind && it.path !== self.path)
    .map(it => {
      const shared = it.words.filter(w => selfSet.has(w))
      const dot = shared.reduce((n, w) => n + idf(w) ** 2, 0)
      const strongest = shared.reduce((m, w) => Math.max(m, idf(w)), 0)
      // coverage: how much of the SHORTER title's meaning the shared words account for (1 = it is all shared). One shared word such as "act" or "out" in a long title scores low.
      const tn = norm(it.words)
      return { item: it, score: shared.length ? Math.min(1, dot / (Math.min(sn, tn) ** 2)) : 0, strongest }
    })
    .filter(x => x.score >= minScore && x.strongest >= Math.log(1 + all.length / 12))      // must share at least one distinctive word (in under ~12 pages)
    .sort((a, b) => b.score - a.score)
}

/** Same-kind neighbours: the next `n` pages after this one in the fixed order, wrapping round. */
export function neighbours(all: TopicItem[], self: TopicItem, n: number): TopicItem[] {
  const same = all.filter(it => it.kind === self.kind)
  const i = same.findIndex(it => it.path === self.path)
  if (i < 0 || same.length < 2) return []
  return Array.from({ length: Math.min(n, same.length - 1) }, (_, k) => same[(i + 1 + k) % same.length])
}

export const MIN_SCORE = 0.62
const MIN_BY_KIND: Partial<Record<Kind, number>> = { blog: 0.7 }      // blog titles are long and share filler words, so they need a closer match

export function pick(all: TopicItem[], self: { kind: Kind; slug: string }, want: Want & { neighbours?: number }, minScore = MIN_SCORE): TopicLink[] {
  const me = all.find(it => it.kind === self.kind && it.slug === self.slug)
  if (!me) return []
  const links: TopicLink[] = []
  const seen = new Set([me.path])
  const take = (it: TopicItem) => { if (!seen.has(it.path)) { seen.add(it.path); links.push({ kind: it.kind, title: it.title, path: it.path }) } }
  if (want.neighbours) neighbours(all, me, want.neighbours).forEach(take)
  for (const k of ['course', 'policy', 'audit', 'scenario', 'blog'] as Kind[]) {
    const n = want[k] ?? 0
    if (n) rank(all, me, k, Math.max(minScore, MIN_BY_KIND[k] ?? 0)).slice(0, n).forEach(r => take(r.item))
  }
  return links
}

export async function topicLinks(self: { kind: Kind; slug: string }, want: Want & { neighbours?: number }): Promise<TopicLink[]> {
  return pick(await loadCatalogue(), self, want)
}
