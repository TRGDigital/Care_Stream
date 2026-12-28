// The Content Desk API (version 1, see trg-studio/docs/desk-api.md). The Content Desk reviews drafts from every TRG site and approves them from one place; this is
// CareStream's side of that contract, covering blog posts, scenario pages and collection pages.
//
//   GET  /desk/ping
//   GET  /desk/drafts?kind=blog|scenario|collection|all&status=draft|published|all&limit=100
//   POST /desk/publish     { kind, slug }   the same effects as publishing in /platform/blog (publication date, reindex, indexing queue)
//   POST /desk/unpublish   { kind, slug }   back to draft
//   GET  /desk/page?kind=blog|collection&slug=   the editorial text of a published page
//   POST /desk/replace     { kind, slug, html, title?, meta_title?, meta_description?, faqs? }   replaces that text; answers with "previous" for undo
//   POST /desk/draft       { kind: 'blog', ... }  saves a blog DRAFT through the same importer the nightly routines use (never publishes, never touches a published post)
//
// Authenticated with DESK_TOKEN (at least 32 characters), separate from CONTENT_ROUTINE_TOKEN and from the platform login. Nothing here deletes content.
import { Router, Request, Response, NextFunction, json } from 'express'
import { timingSafeEqual } from 'crypto'

export interface DeskDeps {
  prisma: any
  siteUrl(): string
  logPageEvent(path: string, kind: 'published' | 'refreshed', note?: string): Promise<unknown>
  queueWebsiteReindex(path: string): Promise<unknown>
  submitUrlsForIndexing(urls: string[], opts: Record<string, unknown>): Promise<unknown>
  importBlogDrafts(list: any[], allowRefresh: boolean): Promise<{ created: any[]; updated: any[]; skipped: Array<{ slug: string; reason: string }> }>
}

type Kind = 'blog' | 'scenario' | 'collection'
const KINDS: Kind[] = ['blog', 'scenario', 'collection']
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const strip = (h: string) => String(h ?? '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
/** Removes anything that could run script from HTML the Desk sends. */
const CLOSING = /^(conclusion|final thoughts|(the )?bottom line|in summary|summary|in short|wrapping up|the takeaway|sources|references|frequently asked|common questions|questions( and answers| people ask)?$|faqs?|related|keep reading)/i
/**
 * New sections belong inside the article: before its conclusion or other closing section, and before any
 * product section that leads into it. With no named ending they go before the last section.
 */
export function placeSections(html: string, headings: string[]): string | null {
  const heads = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map(m => ({ at: m.index ?? 0, text: strip(m[1] ?? '') }))
  const i = heads.findIndex(h => h.text === headings[0])
  // Only the exact added block, with nothing else after it, is ever lifted.
  if (i < 0 || heads.length - i !== headings.length || !heads.slice(i).every((h, n) => h.text === headings[n])) return null
  const at = heads[i]!.at
  return appendSections(html.slice(0, at).replace(/\n+$/, ''), html.slice(at).trim())
}
export function appendSections(html: string, add: string): string {
  const heads = [...html.matchAll(/<h([12])\b[^>]*>([\s\S]*?)<\/h\1>/gi)].map(m => ({ at: m.index ?? 0, text: strip(m[2] ?? '') }))
  // A heading such as "In short" at the top of a post is a summary, not the ending.
  let k = heads.findIndex(h => h.at >= html.length * 0.3 && CLOSING.test(h.text))
  if (k < 0 && heads.length >= 2) k = heads.length - 1
  if (k < 0) return `${html}\n${add}`
  while (k > 0 && /carestream/i.test(heads[k - 1]!.text)) k--
  const at = heads[k]!.at
  return `${html.slice(0, at)}${add}\n${html.slice(at)}`
}
export const cleanHtml = (h: string) => String(h ?? '').replace(/<(script|style|iframe|object|embed)[\s\S]*?<\/\1>/gi, '').replace(/<(script|style|iframe|object|embed)[^>]*>/gi, '').replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '').replace(/javascript:/gi, '')
/** Marks where a collection's short intro (above the product grid) ends and its main text (below the grid) begins. */
export const BODY_MARK = '<!-- desk:body -->'
export function splitCollection(html: string): { intro?: string; body: string } {
  const m = html.indexOf(BODY_MARK)
  if (m >= 0) return { intro: html.slice(0, m).replace(/\n$/, ''), body: html.slice(m + BODY_MARK.length).replace(/^\n/, '') }
  const h = html.search(/<h2[\s>]/i)
  if (h <= 0 || !html.slice(0, h).trim()) return { body: html }      // no opening text before the first heading: the intro stays as it is
  return { intro: html.slice(0, h).trim(), body: html.slice(h).trim() }
}
const PICTURE = /<figure\b[\s\S]*?<\/figure>|<p>\s*<img\b[^>]*>\s*<\/p>(?:\s*<p>\s*(?:<em>)?\s*Figure:(?:(?!<\/p>)[\s\S])*<\/p>)?|<img\b[^>]*>/gi
const words = (h: string) => new Set((strip(h) + ' ' + [...h.matchAll(/\balt="([^"]*)"/gi)].map(m => m[1]).join(' ')).toLowerCase().match(/[a-z]{5,}/g) ?? [])
/**
 * Pictures inside the text stay. New text that brings no picture of its own takes the old ones (with their captions), each at the
 * end of the section that shares most words with it, one to a section, never in the closing sections.
 */
export function keepPictures(before: string, after: string): string {
  const pics = before.match(PICTURE) ?? []
  if (!pics.length || /<img\b/i.test(after)) return after
  const parts = after.split(/(?=<h2[\s>])/i)
  const open = parts.map((p, i) => {
    const head = strip(/^<h2\b[^>]*>([\s\S]*?)<\/h2>/i.exec(p)?.[1] ?? '')
    return head && !CLOSING.test(head) && !/carestream/i.test(head) ? i : -1
  }).filter(i => i >= 0)
  const at = new Map<number, string[]>()
  pics.forEach((pic, n) => {
    const free = open.filter(i => !at.has(i))
    const pool = free.length ? free : open.length ? open : [parts.length - 1]
    const want = words(pic), even = ((n + 1) * parts.length) / (pics.length + 1)
    const score = (i: number) => [...words(parts[i]!)].filter(w => want.has(w)).length
    const best = pool.reduce((a, b) => (score(b) > score(a) || (score(b) === score(a) && Math.abs(b - even) < Math.abs(a - even)) ? b : a))
    at.set(best, [...(at.get(best) ?? []), pic])
  })
  return parts.map((p, i) => (at.has(i) ? `${p.replace(/\s+$/, '')}\n${at.get(i)!.join('\n')}\n` : p)).join('')
}
const faqList = (f: any): Array<{ q: string; a: string }> => (Array.isArray(f) ? f : []).map((x: any) => ({ q: String(x?.question ?? x?.q ?? ''), a: String(x?.answer ?? x?.a ?? '') })).filter(x => x.q)

export function tokenOk(header: string | undefined, want: string | undefined): boolean {
  if (!want || want.length < 32) return false
  const got = String(header ?? '').replace(/^Bearer\s+/i, '')
  const a = Buffer.from(got), b = Buffer.from(want)
  return a.length === b.length && timingSafeEqual(a, b)
}

export function createDeskRouter(d: DeskDeps): Router {
  const r = Router()
  r.use(json({ limit: '2mb' }))
  r.use((req: Request, res: Response, next: NextFunction) => {
    const want = process.env.DESK_TOKEN
    if (!want || want.length < 32) { res.status(503).json({ ok: false, error: 'DESK_TOKEN is not set' }); return }
    if (!tokenOk(req.headers.authorization, want)) { res.status(401).json({ ok: false, error: 'Unauthorised' }); return }
    next()
  })

  const live = (path: string) => `${d.siteUrl()}${path}`
  const blogItem = (p: any) => ({
    kind: 'blog', id: p.id, slug: p.slug, title: p.title, status: p.status === 'published' ? 'published' : 'draft',
    primary_keyword: p.primary_keyword ?? null, secondary_keywords: p.secondary_keywords ?? [], meta_title: p.meta_title ?? '', meta_description: p.meta_description ?? '',
    hero: p.feature_image_url ? { url: p.feature_image_url, alt: p.feature_image_alt ?? '' } : null, content_html: p.content ?? '', faqs: faqList(p.faqs),
    created_at: p.created_at, updated_at: p.updated_at, published_at: p.publication_date ?? null, url: p.status === 'published' ? live(`/blog/${p.slug}`) : null,
  })
  const scenarioItem = (s: any) => {
    const x = s.data ?? {}
    const faqs = ((x.faqs?.groups ?? []) as any[]).flatMap(g => (g.items ?? []).map((i: any) => ({ q: String(i.q ?? ''), a: String(i.a ?? '') })))
    return {
      kind: 'scenario', id: s.slug, slug: s.slug, title: strip(x.title), status: s.status === 'published' ? 'published' : 'draft', primary_keyword: x.primary_keyword ?? null, secondary_keywords: x.secondary_keywords ?? [],
      meta_title: x.meta_title ?? '', meta_description: x.meta_description ?? '', hero: x.image ? { url: x.image, alt: x.image_alt ?? '' } : null, content_html: '', faqs, data: x,
      created_at: s.created_at, updated_at: s.updated_at, published_at: s.published_at ?? null, url: s.status === 'published' ? live(`/scenarios/${s.slug}`) : null,
    }
  }
  const collectionItem = (c: any) => ({
    kind: 'collection', id: c.id, slug: c.slug, title: c.title, status: c.status === 'published' ? 'published' : 'draft', primary_keyword: c.primary_keyword ?? null, secondary_keywords: c.secondary_keywords ?? [],
    meta_title: c.meta_title ?? '', meta_description: c.meta_description ?? '', hero: null, content_html: `${c.intro ?? ''}${c.body ?? ''}`, faqs: faqList(c.faqs),
    created_at: c.created_at, updated_at: c.updated_at, published_at: null, url: c.status === 'published' ? live(`/collection/${c.slug}`) : null,
  })

  r.get('/ping', async (_req, res) => {
    try {
      const n = async (m: string, status: string) => d.prisma[m].count({ where: { status } })
      res.json({ ok: true, site: 'carestream', version: 1, kinds: KINDS, counts: { blog: { draft: await n('blogPost', 'draft'), published: await n('blogPost', 'published') }, scenario: { draft: await n('scenarioPage', 'draft'), published: await n('scenarioPage', 'published') }, collection: { draft: await n('collection', 'draft'), published: await n('collection', 'published') } } })
    } catch (e: any) { res.status(500).json({ ok: false, error: String(e?.message ?? e).slice(0, 160) }) }
  })

  r.get('/drafts', async (req, res) => {
    try {
      const kind = String(req.query.kind ?? 'all'), status = String(req.query.status ?? 'draft')
      const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100))
      // ?slug=x answers with that one item, however old it is (the list is capped, newest first).
      const slug = String(req.query.slug ?? '')
      const where = { ...(status === 'all' ? { status: { in: ['draft', 'published'] } } : { status: status === 'published' ? 'published' : 'draft' }), ...(SLUG.test(slug) ? { slug } : {}) }
      const items: any[] = []
      if (kind === 'blog' || kind === 'all') items.push(...(await d.prisma.blogPost.findMany({ where, orderBy: { updated_at: 'desc' }, take: limit })).map(blogItem))
      if (kind === 'scenario' || kind === 'all') items.push(...(await d.prisma.scenarioPage.findMany({ where, orderBy: { updated_at: 'desc' }, take: limit })).map(scenarioItem))
      if (kind === 'collection' || kind === 'all') items.push(...(await d.prisma.collection.findMany({ where, orderBy: { updated_at: 'desc' }, take: limit })).map(collectionItem))
      res.json({ ok: true, items })
    } catch (e: any) { res.status(500).json({ ok: false, error: String(e?.message ?? e).slice(0, 160) }) }
  })

  const parse = (req: Request, res: Response): { kind: Kind; slug: string } | null => {
    const kind = String(req.body?.kind ?? '') as Kind, slug = String(req.body?.slug ?? '')
    if (!KINDS.includes(kind)) { res.status(400).json({ ok: false, error: `kind must be one of ${KINDS.join(', ')}` }); return null }
    if (!SLUG.test(slug)) { res.status(400).json({ ok: false, error: 'slug must be lowercase letters, digits and hyphens' }); return null }
    return { kind, slug }
  }
  const quiet = async (fn: () => Promise<unknown>) => { try { await fn() } catch (e) { console.error('[desk] side effect failed:', String((e as Error)?.message ?? e).slice(0, 120)) } }

  r.post('/publish', async (req, res) => {
    const a = parse(req, res); if (!a) return
    try {
      if (a.kind === 'blog') {
        const p = await d.prisma.blogPost.findUnique({ where: { slug: a.slug } })
        if (!p) { res.status(404).json({ ok: false, error: 'No blog post with that slug.' }); return }
        if (p.status === 'published') { res.json({ ok: true, status: 'published', url: live(`/blog/${p.slug}`), published_at: p.publication_date }); return }
        const missing = [!p.feature_image_url && 'a hero image', !p.meta_title && 'a meta title', !p.meta_description && 'a meta description', !strip(p.content) && 'content'].filter(Boolean)
        if (missing.length) { res.status(409).json({ ok: false, error: `Cannot publish: missing ${missing.join(', ')}.` }); return }
        const post = await d.prisma.blogPost.update({ where: { id: p.id }, data: { status: 'published', publication_date: p.publication_date ?? new Date() } })
        await quiet(() => d.logPageEvent(`/blog/${post.slug}`, 'published'))
        await quiet(() => d.queueWebsiteReindex(`/blog/${post.slug}`))
        await quiet(() => d.submitUrlsForIndexing([live(`/blog/${post.slug}`)], { source: 'blog', blogPostId: post.id }))
        if (post.topic_cluster) await quiet(() => d.submitUrlsForIndexing([live(`/topics/${post.topic_cluster}`)], { source: 'page', refresh: true }))
        res.json({ ok: true, status: 'published', url: live(`/blog/${post.slug}`), published_at: post.publication_date }); return
      }
      if (a.kind === 'scenario') {
        const s = await d.prisma.scenarioPage.findUnique({ where: { slug: a.slug } })
        if (!s) { res.status(404).json({ ok: false, error: 'No scenario with that slug.' }); return }
        if (s.status === 'published') { res.json({ ok: true, status: 'published', url: live(`/scenarios/${s.slug}`), published_at: s.published_at }); return }
        const x = s.data ?? {}
        const missing = [!/^https:\/\//.test(String(x.image ?? '')) && 'a picture', !x.image_alt && 'picture alt text', !x.meta_title && 'a meta title', !x.meta_description && 'a meta description'].filter(Boolean)
        if (missing.length) { res.status(409).json({ ok: false, error: `Cannot publish: missing ${missing.join(', ')}.` }); return }
        const row = await d.prisma.scenarioPage.update({ where: { slug: a.slug }, data: { status: 'published', published_at: s.published_at ?? new Date() } })
        res.json({ ok: true, status: 'published', url: live(`/scenarios/${row.slug}`), published_at: row.published_at }); return
      }
      const c = await d.prisma.collection.findUnique({ where: { slug: a.slug } })
      if (!c) { res.status(404).json({ ok: false, error: 'No collection with that slug.' }); return }
      if (c.status === 'published') { res.json({ ok: true, status: 'published', url: live(`/collection/${c.slug}`), published_at: null }); return }
      const missing = [!c.meta_title && 'a meta title', !c.meta_description && 'a meta description', !strip(`${c.intro}${c.body}`) && 'content'].filter(Boolean)
      if (missing.length) { res.status(409).json({ ok: false, error: `Cannot publish: missing ${missing.join(', ')}.` }); return }
      const row = await d.prisma.collection.update({ where: { id: c.id }, data: { status: 'published' } })
      await quiet(() => d.logPageEvent(`/collection/${row.slug}`, 'published'))
      await quiet(() => d.submitUrlsForIndexing([live(`/collection/${row.slug}`)], { source: 'page' }))
      res.json({ ok: true, status: 'published', url: live(`/collection/${row.slug}`), published_at: null })
    } catch (e: any) { res.status(500).json({ ok: false, error: String(e?.message ?? e).slice(0, 160) }) }
  })

  r.post('/unpublish', async (req, res) => {
    const a = parse(req, res); if (!a) return
    try {
      const model = a.kind === 'blog' ? 'blogPost' : a.kind === 'scenario' ? 'scenarioPage' : 'collection'
      const row = await d.prisma[model].findUnique({ where: { slug: a.slug } })
      if (!row) { res.status(404).json({ ok: false, error: 'Not found.' }); return }
      await d.prisma[model].update({ where: { slug: a.slug }, data: { status: 'draft' } })
      res.json({ ok: true, status: 'draft' })
    } catch (e: any) { res.status(500).json({ ok: false, error: String(e?.message ?? e).slice(0, 160) }) }
  })

  // Adds new sections to a PUBLISHED blog post, after the owner approves them in the Desk. The existing text is never changed:
  // the sections go before the closing section (FAQs, sources, related) or at the end.
  r.post('/append', async (req, res) => {
    const slug = String(req.body?.slug ?? ''), add = cleanHtml(String(req.body?.html ?? '')).trim()
    if (req.body?.kind !== 'blog' || !SLUG.test(slug)) { res.status(400).json({ ok: false, error: 'kind must be blog, with a slug.' }); return }
    if (!/^<h2[\s>]/i.test(add) || add.length > 20000) { res.status(400).json({ ok: false, error: 'html must be new sections starting with an h2.' }); return }
    try {
      const p = await d.prisma.blogPost.findUnique({ where: { slug } })
      if (!p || p.status !== 'published') { res.status(409).json({ ok: false, error: 'No published blog post with that slug.' }); return }
      if (!String(p.content ?? '').includes(add)) {
        await d.prisma.blogPost.update({ where: { id: p.id }, data: { content: appendSections(String(p.content ?? ''), add) } })
        await quiet(() => d.logPageEvent(`/blog/${slug}`, 'refreshed', 'New sections added from the Content Desk'))
        await quiet(() => d.queueWebsiteReindex(`/blog/${slug}`))
        await quiet(() => d.submitUrlsForIndexing([live(`/blog/${slug}`)], { source: 'blog', blogPostId: p.id, refresh: true }))
      }
      res.json({ ok: true, url: live(`/blog/${slug}`) })
    } catch (e: any) { res.status(500).json({ ok: false, error: String(e?.message ?? e).slice(0, 160) }) }
  })

  // Moves sections that were added earlier, and ended up after the conclusion, back inside the article. Nothing is rewritten:
  // the block from the first of those headings to the end is lifted and put where new sections now go.
  r.post('/place', async (req, res) => {
    const slug = String(req.body?.slug ?? ''), wanted = (Array.isArray(req.body?.headings) ? req.body.headings : []).map((h: unknown) => strip(String(h)))
    if (req.body?.kind !== 'blog' || !SLUG.test(slug) || !wanted.length) { res.status(400).json({ ok: false, error: 'kind must be blog, with a slug and headings.' }); return }
    try {
      const p = await d.prisma.blogPost.findUnique({ where: { slug } })
      if (!p || p.status !== 'published') { res.status(409).json({ ok: false, error: 'No published blog post with that slug.' }); return }
      const content = String(p.content ?? ''), next = placeSections(content, wanted)
      if (next === null) { res.status(409).json({ ok: false, error: 'Those sections are not the last thing on the page, so nothing was moved.' }); return }
      if (next !== content) {
        await d.prisma.blogPost.update({ where: { id: p.id }, data: { content: next } })
        await quiet(() => d.logPageEvent(`/blog/${slug}`, 'refreshed', 'Sections moved into the article from the Content Desk'))
      }
      res.json({ ok: true, url: live(`/blog/${slug}`), moved: next !== content })
    } catch (e: any) { res.status(500).json({ ok: false, error: String(e?.message ?? e).slice(0, 160) }) }
  })

  // The editorial text of a PUBLISHED blog post or collection page, and its replacement. The address, hero, product cards,
  // prices, related links and every other part of the page are drawn by the site and are not touched.
  const editable = async (kind: string, slug: string, res: Response): Promise<any | null> => {
    if (kind !== 'blog' && kind !== 'collection') { res.status(404).json({ ok: false, error: 'kind must be blog or collection.' }); return null }
    if (!SLUG.test(slug)) { res.status(400).json({ ok: false, error: 'slug must be lowercase letters, digits and hyphens' }); return null }
    const row = await d.prisma[kind === 'blog' ? 'blogPost' : 'collection'].findUnique({ where: { slug } })
    if (!row || row.status !== 'published') { res.status(404).json({ ok: false, error: 'No published page with that slug.' }); return null }
    return row
  }
  const pageOf = (kind: string, row: any) => ({
    html: kind === 'blog' ? String(row.content ?? '') : `${row.intro ?? ''}\n${BODY_MARK}\n${row.body ?? ''}`,
    title: String(row.title ?? ''), meta_title: row.meta_title ?? '', meta_description: row.meta_description ?? '', faqs: faqList(row.faqs),
  })

  r.get('/page', async (req, res) => {
    try {
      const kind = String(req.query.kind ?? ''), slug = String(req.query.slug ?? '')
      const row = await editable(kind, slug, res); if (!row) return
      res.json({ ok: true, url: live(`/${kind}/${slug}`), page: pageOf(kind, row) })
    } catch (e: any) { res.status(500).json({ ok: false, error: String(e?.message ?? e).slice(0, 160) }) }
  })

  r.post('/replace', async (req, res) => {
    const b = req.body ?? {}, kind = String(b.kind ?? ''), slug = String(b.slug ?? '')
    const bad = (error: string) => { res.status(400).json({ ok: false, error }) }
    try {
      const row = await editable(kind, slug, res); if (!row) return
      // restore: true is sent back with "previous", so that fields which were empty before are emptied again.
      const restore = b.restore === true
      for (const k of ['html', 'title', 'meta_title', 'meta_description']) if (b[k] != null && typeof b[k] !== 'string') return bad(`${k} must be a string.`)
      const faqs = b.faqs ?? null
      if (faqs !== null && (!Array.isArray(faqs) || !faqs.every((f: any) => typeof f?.q === 'string' && f.q.trim() && typeof f?.a === 'string' && f.a.trim()))) return bad('faqs must be a list of {q, a}.')
      const data: Record<string, unknown> = {}
      const html = String(b.html ?? '')
      if (html.trim()) {
        if (html.length > 100_000) return bad('html is longer than 100,000 characters.')
        const clean = cleanHtml(html)
        if (!strip(clean)) return bad('html has no text.')
        if (kind === 'blog') data.content = restore ? clean : keepPictures(String(row.content ?? ''), clean)
        else {
          const part = splitCollection(clean)
          data.body = restore ? part.body : keepPictures(String(row.body ?? ''), part.body)
          if (part.intro !== undefined && (restore || strip(part.intro))) data.intro = part.intro
        }
      }
      for (const k of ['title', 'meta_title', 'meta_description'] as const) if (typeof b[k] === 'string' && (b[k].trim() || (restore && k !== 'title'))) data[k] = b[k]
      if (faqs && (faqs.length || restore)) data.faqs = faqs.map((f: any) => ({ question: f.q, answer: f.a }))
      if (!Object.keys(data).length) return bad('Nothing to replace.')
      const previous = { ...pageOf(kind, row), restore: true }
      await d.prisma[kind === 'blog' ? 'blogPost' : 'collection'].update({ where: { id: row.id }, data })
      const path = `/${kind}/${slug}`
      await quiet(() => d.logPageEvent(path, 'refreshed', 'Page text replaced from the Content Desk'))
      await quiet(() => d.queueWebsiteReindex(path))
      await quiet(() => d.submitUrlsForIndexing([live(path)], kind === 'blog' ? { source: 'blog', blogPostId: row.id, refresh: true } : { source: 'page', refresh: true }))
      res.json({ ok: true, url: live(path), previous })
    } catch (e: any) { res.status(500).json({ ok: false, error: String(e?.message ?? e).slice(0, 160) }) }
  })

  // Sets (or replaces) the hero image of an existing DRAFT blog post. Touches nothing else and never changes a published post.
  r.post('/hero', async (req, res) => {
    const slug = String(req.body?.slug ?? ''), url = String(req.body?.url ?? ''), alt = String(req.body?.alt ?? '').trim()
    if (req.body?.kind !== 'blog') { res.status(400).json({ ok: false, error: 'Heroes can be set on blog drafts only.' }); return }
    if (!SLUG.test(slug)) { res.status(400).json({ ok: false, error: 'slug must be lowercase letters, digits and hyphens' }); return }
    if (!/^https:\/\/[^\s"'<>]+$/.test(url)) { res.status(400).json({ ok: false, error: 'url must be an https address' }); return }
    if (alt.length < 10 || alt.length > 300) { res.status(400).json({ ok: false, error: 'alt text must be 10 to 300 characters' }); return }
    try {
      const p = await d.prisma.blogPost.findUnique({ where: { slug } })
      if (!p) { res.status(404).json({ ok: false, error: 'No blog post with that slug.' }); return }
      if (p.status !== 'draft') { res.status(409).json({ ok: false, error: 'Only drafts can have their hero changed from the Desk.' }); return }
      await d.prisma.blogPost.update({ where: { id: p.id }, data: { feature_image_url: url, feature_image_alt: alt } })
      res.json({ ok: true, slug, hero: { url, alt } })
    } catch (e: any) { res.status(500).json({ ok: false, error: String(e?.message ?? e).slice(0, 160) }) }
  })

  r.post('/draft', async (req, res) => {
    const b = req.body ?? {}
    if (b.kind !== 'blog') { res.status(400).json({ ok: false, error: 'Only blog drafts can be sent from the Desk. Scenario and collection drafts come from the routines.' }); return }
    const slug = String(b.slug ?? ''); if (!SLUG.test(slug)) { res.status(400).json({ ok: false, error: 'slug must be lowercase letters, digits and hyphens' }); return }
    if (!String(b.title ?? '').trim() || !String(b.content_html ?? '').trim()) { res.status(400).json({ ok: false, error: 'title and content_html are required' }); return }
    try {
      const had = await d.prisma.blogPost.findUnique({ where: { slug } })
      if (had && had.status !== 'draft') { res.status(409).json({ ok: false, error: 'That post is already published and is not changed from the Desk.' }); return }
      const out = await d.importBlogDrafts([{
        slug, title: String(b.title), meta_title: b.meta_title, meta_description: b.meta_description, excerpt: b.excerpt, category: b.category ?? 'guides', content: cleanHtml(b.content_html),
        feature_image_url: b.hero?.url, feature_image_alt: b.hero?.alt, primary_keyword: b.primary_keyword, secondary_keywords: Array.isArray(b.secondary_keywords) ? b.secondary_keywords : [],
        faqs: (Array.isArray(b.faqs) ? b.faqs : []).map((f: any) => ({ question: String(f.q ?? ''), answer: String(f.a ?? '') })), sources: Array.isArray(b.sources) ? b.sources : [], topic_cluster: b.topic_cluster,
      }], false)
      const hit = out.created[0] ?? out.updated[0]
      if (!hit) { res.status(422).json({ ok: false, error: out.skipped[0]?.reason ?? 'The draft was not saved.' }); return }
      res.json({ ok: true, id: hit.id, slug: hit.slug, status: 'draft', created: out.created.length > 0 })
    } catch (e: any) { res.status(500).json({ ok: false, error: String(e?.message ?? e).slice(0, 160) }) }
  })
  return r
}
