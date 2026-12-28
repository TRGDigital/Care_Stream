import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import express from 'express'
import { createDeskRouter, cleanHtml, tokenOk, type DeskDeps , appendSections, placeSections, keepPictures, splitCollection, BODY_MARK } from './desk'

const TOKEN = 'x'.repeat(40)
const calls: string[] = []
function fakeDeps(rows: { blog: any[]; scn: any[]; col: any[] }, imported: any[] = []): DeskDeps {
  const model = (list: any[]) => ({
    findMany: async ({ where }: any) => list.filter(r => (where.status.in ? where.status.in.includes(r.status) : r.status === where.status)),
    findUnique: async ({ where }: any) => list.find(r => r.slug === where.slug) ?? null,
    count: async ({ where }: any) => list.filter(r => r.status === where.status).length,
    update: async ({ where, data }: any) => { const r = list.find(x => (where.id ? x.id === where.id : x.slug === where.slug))!; Object.assign(r, data); return r },
  })
  return {
    prisma: { blogPost: model(rows.blog), scenarioPage: model(rows.scn), collection: model(rows.col) },
    siteUrl: () => 'https://www.example.test',
    logPageEvent: async (p: string, k: string) => { calls.push(`log ${k} ${p}`) },
    queueWebsiteReindex: async (p: string) => { calls.push(`reindex ${p}`) },
    submitUrlsForIndexing: async (u: string[]) => { calls.push(`index ${u.join(',')}`) },
    importBlogDrafts: async (list: any[]) => { imported.push(...list); return { created: [{ id: 'new1', slug: list[0].slug, title: list[0].title }], updated: [], skipped: [] } },
  }
}
async function withServer(deps: DeskDeps, run: (base: string) => Promise<void>) {
  process.env.DESK_TOKEN = TOKEN
  const app = express(); app.use('/desk', createDeskRouter(deps))
  const server = http.createServer(app); await new Promise<void>(r => server.listen(0, r))
  const port = (server.address() as any).port
  try { await run(`http://127.0.0.1:${port}/desk`) } finally { server.close() }
}
const H = { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' }
const blog = (o: any = {}) => ({ id: 'b1', slug: 'a-post', title: 'A post', status: 'draft', content: '<p>Hello there</p>', meta_title: 'M', meta_description: 'D', feature_image_url: 'https://x/y.webp', feature_image_alt: 'alt', publication_date: null, topic_cluster: 'c1', faqs: [{ question: 'Q?', answer: 'A.' }], primary_keyword: 'kw', secondary_keywords: ['s'], ...o })

test('the token is required, compared safely, and at least 32 characters', () => {
  assert.equal(tokenOk(`Bearer ${TOKEN}`, TOKEN), true); assert.equal(tokenOk('Bearer nope', TOKEN), false); assert.equal(tokenOk(undefined, TOKEN), false); assert.equal(tokenOk(`Bearer short`, 'short'), false)
})
test('503 when DESK_TOKEN is unset, 401 without or with a wrong token', async () => {
  const deps = fakeDeps({ blog: [], scn: [], col: [] })
  const app = express(); app.use('/desk', createDeskRouter(deps)); const server = http.createServer(app); await new Promise<void>(r => server.listen(0, r)); const base = `http://127.0.0.1:${(server.address() as any).port}/desk`
  try {
    delete process.env.DESK_TOKEN; assert.equal((await fetch(`${base}/ping`, { headers: H })).status, 503)
    process.env.DESK_TOKEN = TOKEN; assert.equal((await fetch(`${base}/ping`)).status, 401); assert.equal((await fetch(`${base}/ping`, { headers: { Authorization: 'Bearer wrong' } })).status, 401); assert.equal((await fetch(`${base}/ping`, { headers: H })).status, 200)
  } finally { server.close() }
})
test('ping counts and drafts list all three kinds with the contract shape', async () => {
  await withServer(fakeDeps({ blog: [blog()], scn: [{ slug: 's-1', status: 'draft', data: { title: 'T <em>x</em>', image: 'https://x/i.webp', image_alt: 'a', meta_title: 'm', meta_description: 'd', faqs: { groups: [{ items: [{ q: 'Q', a: 'A' }] }] } } }], col: [{ id: 'c', slug: 'c-1', title: 'C', status: 'draft', intro: '<p>i</p>', body: '<p>b</p>', meta_title: 'm', meta_description: 'd', faqs: [] }] }), async base => {
    const ping = await (await fetch(`${base}/ping`, { headers: H })).json() as any; assert.equal(ping.site, 'carestream'); assert.equal(ping.counts.blog.draft, 1)
    const j = await (await fetch(`${base}/drafts?kind=all`, { headers: H })).json() as any; assert.equal(j.items.length, 3)
    const b = j.items.find((i: any) => i.kind === 'blog'); assert.deepEqual([b.slug, b.status, b.hero.url, b.faqs[0].q, b.url], ['a-post', 'draft', 'https://x/y.webp', 'Q?', null])
    assert.equal(j.items.find((i: any) => i.kind === 'scenario').title, 'T x')
  })
})
test('publishing a blog sets the date, runs the admin side effects and returns the live url; again is idempotent', async () => {
  calls.length = 0; const rows = { blog: [blog()], scn: [], col: [] }
  await withServer(fakeDeps(rows), async base => {
    const r = await (await fetch(`${base}/publish`, { method: 'POST', headers: H, body: JSON.stringify({ kind: 'blog', slug: 'a-post' }) })).json() as any
    assert.deepEqual([r.ok, r.status, r.url], [true, 'published', 'https://www.example.test/blog/a-post']); assert.ok(rows.blog[0].publication_date instanceof Date)
    assert.ok(calls.includes('log published /blog/a-post') && calls.includes('reindex /blog/a-post') && calls.some(c => c.startsWith('index https://www.example.test/blog/a-post')) && calls.some(c => c.includes('/topics/c1')))
    const n = calls.length; const again = await (await fetch(`${base}/publish`, { method: 'POST', headers: H, body: JSON.stringify({ kind: 'blog', slug: 'a-post' }) })).json() as any; assert.equal(again.ok, true); assert.equal(calls.length, n)
  })
})
test('publish refuses a post with no hero or meta, an unknown slug and a bad slug', async () => {
  await withServer(fakeDeps({ blog: [blog({ feature_image_url: null }), blog({ id: 'b2', slug: 'no-meta', meta_title: '' })], scn: [], col: [] }), async base => {
    const post = (b: any) => fetch(`${base}/publish`, { method: 'POST', headers: H, body: JSON.stringify(b) })
    const r1 = await post({ kind: 'blog', slug: 'a-post' }); assert.equal(r1.status, 409); assert.match((await r1.json() as any).error, /hero image/)
    assert.equal((await post({ kind: 'blog', slug: 'no-meta' })).status, 409); assert.equal((await post({ kind: 'blog', slug: 'nope' })).status, 404); assert.equal((await post({ kind: 'blog', slug: 'Bad Slug' })).status, 400); assert.equal((await post({ kind: 'video', slug: 'x' })).status, 400)
  })
})
test('scenarios and collections publish with their own checks, and unpublish returns them to draft', async () => {
  const rows = { blog: [], scn: [{ slug: 's-1', status: 'draft', published_at: null, data: { image: 'https://x/i.webp', image_alt: 'a', meta_title: 'm', meta_description: 'd' } }, { slug: 's-2', status: 'draft', data: { image: '[to generate]' } }], col: [{ id: 'c', slug: 'c-1', title: 'C', status: 'draft', intro: '<p>i</p>', body: '', meta_title: 'm', meta_description: 'd' }] }
  await withServer(fakeDeps(rows), async base => {
    const post = (p: string, b: any) => fetch(`${base}/${p}`, { method: 'POST', headers: H, body: JSON.stringify(b) })
    assert.equal((await (await post('publish', { kind: 'scenario', slug: 's-1' })).json() as any).url, 'https://www.example.test/scenarios/s-1'); assert.equal((await post('publish', { kind: 'scenario', slug: 's-2' })).status, 409)
    assert.equal((await (await post('publish', { kind: 'collection', slug: 'c-1' })).json() as any).url, 'https://www.example.test/collection/c-1')
    assert.equal((await (await post('unpublish', { kind: 'collection', slug: 'c-1' })).json() as any).status, 'draft'); assert.equal(rows.col[0].status, 'draft')
  })
})
test('saving a draft uses the importer with cleaned html, refuses published posts and other kinds', async () => {
  const imported: any[] = []
  await withServer(fakeDeps({ blog: [blog({ slug: 'live-one', status: 'published' })], scn: [], col: [] }, imported), async base => {
    const post = (b: any) => fetch(`${base}/draft`, { method: 'POST', headers: H, body: JSON.stringify(b) })
    const ok = await (await post({ kind: 'blog', slug: 'new-one', title: 'New', content_html: '<p onclick="x()">Hi</p><script>alert(1)</script>', faqs: [{ q: 'Q?', a: 'A' }], hero: { url: 'https://x/h.webp', alt: 'h' } })).json() as any
    assert.deepEqual([ok.ok, ok.status, ok.created], [true, 'draft', true]); assert.equal(imported[0].content, '<p>Hi</p>'); assert.equal(imported[0].faqs[0].question, 'Q?'); assert.equal(imported[0].feature_image_url, 'https://x/h.webp')
    assert.equal((await post({ kind: 'blog', slug: 'live-one', title: 'T', content_html: '<p>x</p>' })).status, 409); assert.equal((await post({ kind: 'scenario', slug: 'x' })).status, 400); assert.equal((await post({ kind: 'blog', slug: 'bad slug', title: 'T', content_html: '<p>x</p>' })).status, 400)
  })
})
test('cleanHtml removes script and event handlers', () => assert.equal(cleanHtml('<p onclick="a()">x</p><iframe src="y"></iframe><a href="javascript:z">l</a>'), '<p>x</p><a href="z">l</a>'))
test('setting a hero works on a draft only, validates the address and alt text, and touches nothing else', async () => {
  const rows = { blog: [blog({ feature_image_url: null }), blog({ id: 'b9', slug: 'live-one', status: 'published' })], scn: [], col: [] }
  await withServer(fakeDeps(rows), async base => {
    const post = (b: any) => fetch(`${base}/hero`, { method: 'POST', headers: H, body: JSON.stringify(b) })
    const ok = await (await post({ kind: 'blog', slug: 'a-post', url: 'https://blob.example/h.jpg', alt: 'A warm scene at a kitchen table' })).json() as any
    assert.equal(ok.ok, true); assert.equal(rows.blog[0].feature_image_url, 'https://blob.example/h.jpg'); assert.equal(rows.blog[0].title, 'A post')
    assert.equal((await post({ kind: 'blog', slug: 'live-one', url: 'https://blob.example/h.jpg', alt: 'A warm scene at a kitchen table' })).status, 409)
    assert.equal((await post({ kind: 'blog', slug: 'a-post', url: 'http://insecure/h.jpg', alt: 'A warm scene at a kitchen table' })).status, 400)
    assert.equal((await post({ kind: 'blog', slug: 'a-post', url: 'https://blob.example/h.jpg', alt: 'short' })).status, 400)
    assert.equal((await post({ kind: 'scenario', slug: 'a-post', url: 'https://blob.example/h.jpg', alt: 'A warm scene at a kitchen table' })).status, 400)
  })
})

test('append adds sections before the closing section of a published post, once, and never to a draft', async () => {
  const rows = { blog: [blog({ status: 'published', content: '<p>Old body text of the article.</p><h2>Common questions</h2><p>q</p>' }), blog({ id: 'b2', slug: 'draft-post' })], scn: [], col: [] }
  await withServer(fakeDeps(rows), async base => {
    const send = (slug: string) => fetch(`${base}/append`, { method: 'POST', headers: H, body: JSON.stringify({ kind: 'blog', slug, html: '<h2>New</h2><p>n</p>' }) })
    assert.equal((await send('a-post')).status, 200); assert.equal((await send('a-post')).status, 200)
    assert.equal(rows.blog[0].content, '<p>Old body text of the article.</p><h2>New</h2><p>n</p>\n<h2>Common questions</h2><p>q</p>')
    assert.equal((await send('draft-post')).status, 409)
  })
})

test('new sections go inside the article, not after its ending', () => {
  const body = `<h2>One</h2><p>${'a'.repeat(200)}</p>`
  const add = '<h2>New</h2><p>n</p>'
  // before the conclusion, whatever level it was typed as, and before the product section leading into it
  assert.equal(appendSections(`${body}<h2>How does CareStreamAI help?</h2><p>p</p><h1>Conclusion</h1><p>c</p>`, add), `${body}${add}\n<h2>How does CareStreamAI help?</h2><p>p</p><h1>Conclusion</h1><p>c</p>`)
  // no named ending: before the last section
  assert.equal(appendSections(`${body}<h2>Agree the wording</h2><p>x</p>`, add), `${body}${add}\n<h2>Agree the wording</h2><p>x</p>`)
  // a summary box at the top is not the ending
  assert.equal(appendSections(`<h2>In short</h2>${body}<h2>Sources</h2><ul></ul>`, add), `<h2>In short</h2>${body}${add}\n<h2>Sources</h2><ul></ul>`)
  assert.equal(appendSections('<p>x</p>', add), `<p>x</p>\n${add}`)
})

test('sections left after the conclusion are moved inside, and nothing else is touched', () => {
  const body = `<h2>One</h2><p>${'a'.repeat(200)}</p>`
  const page = `${body}<h1>Conclusion</h1><p>c</p>\n<h2>Q one?</h2><p>1</p><h2>Q two?</h2><p>2</p>`
  assert.equal(placeSections(page, ['Q one?', 'Q two?']), `${body}<h2>Q one?</h2><p>1</p><h2>Q two?</h2><p>2</p>\n<h1>Conclusion</h1><p>c</p>`)
  assert.equal(placeSections(page, ['Q one?']), null)
  assert.equal(placeSections(page, ['Missing?']), null)
})

const PIC = '<p><img src="https://x/a.jpg" alt="Training matrix screen" loading="lazy" /></p>\n<p>Figure: the training matrix.</p>'
const col = (o: any = {}) => ({ id: 'c', slug: 'c-1', title: 'Old title', status: 'published', intro: '<p>Old intro</p>', body: `<h2>Old</h2>\n<p>Old body</p>\n${PIC}`, meta_title: 'm', meta_description: 'd', faqs: [{ question: 'Q?', answer: 'A.' }], ...o })
const NEW = '<p>New opening</p>\n<h2>Booking</h2>\n<p>About booking.</p>\n<h2>The training matrix</h2>\n<table><thead><tr><th>A</th></tr></thead><tbody><tr><td>matrix</td></tr></tbody></table>\n<h2>Conclusion</h2>\n<p>End.</p>'

test('a collection splits at the first heading, and pictures move to the section that matches them', () => {
  assert.deepEqual(splitCollection('<p>i</p>\n<h2>x</h2>'), { intro: '<p>i</p>', body: '<h2>x</h2>' })
  assert.deepEqual(splitCollection('<h2>x</h2>'), { body: '<h2>x</h2>' })
  assert.deepEqual(splitCollection(`<p>a</p>\n${BODY_MARK}\n<p>b</p>`), { intro: '<p>a</p>', body: '<p>b</p>' })
  const out = keepPictures(`<h2>Old</h2>${PIC}`, NEW)
  assert.ok(out.indexOf(PIC) > out.indexOf('</table>') && out.indexOf(PIC) < out.indexOf('<h2>Conclusion'))
  assert.equal(keepPictures(`<h2>Old</h2>${PIC}`, '<h2>n</h2><img src="y">'), '<h2>n</h2><img src="y">')
  assert.equal(keepPictures('<p>none</p>', NEW), NEW)
  assert.ok(keepPictures(PIC, '<p>no headings</p>').includes(PIC))
})
test('page then replace then posting previous back restores a collection and a blog exactly', async () => {
  const rows = { blog: [blog({ status: 'published', content: `<h2>Old</h2>\n<p>Old</p>\n${PIC}`, faqs: null })], scn: [], col: [col()] }
  const before = structuredClone(rows)
  await withServer(fakeDeps(rows), async base => {
    const send = async (b: any) => (await fetch(`${base}/replace`, { method: 'POST', headers: H, body: JSON.stringify(b) })).json() as any
    for (const [kind, slug] of [['collection', 'c-1'], ['blog', 'a-post']] as const) {
      calls.length = 0
      const got = await (await fetch(`${base}/page?kind=${kind}&slug=${slug}`, { headers: H })).json() as any
      const r = await send({ kind, slug, html: NEW, title: 'New title', meta_title: '', faqs: [{ q: 'New?', a: 'Yes.' }] })
      assert.equal(r.ok, true); assert.deepEqual(r.previous, { ...got.page, restore: true }); assert.equal(r.url, `https://www.example.test/${kind}/${slug}`)
      assert.ok(calls.includes(`log refreshed /${kind}/${slug}`) && calls.includes(`reindex /${kind}/${slug}`) && calls.includes(`index https://www.example.test/${kind}/${slug}`))
      const now: any = kind === 'blog' ? rows.blog[0] : rows.col[0]
      assert.equal(now.title, 'New title'); assert.equal(now.status, 'published'); assert.equal(now.meta_description, kind === 'blog' ? 'D' : 'd')
      assert.ok((kind === 'blog' ? now.content : now.body).includes(PIC))
      if (kind === 'collection') assert.equal(now.intro, '<p>New opening</p>')
      assert.equal((await send({ kind, slug, ...r.previous })).ok, true)
    }
  })
  assert.deepEqual(rows.col[0], before.col[0])
  assert.deepEqual(rows.blog[0], { ...before.blog[0], faqs: [] })
})
test('page and replace refuse drafts, unknown kinds and bad input, and write nothing', async () => {
  const rows = { blog: [blog()], scn: [], col: [col()] }, before = structuredClone(rows)
  await withServer(fakeDeps(rows), async base => {
    const post = async (b: any) => (await fetch(`${base}/replace`, { method: 'POST', headers: H, body: JSON.stringify(b) })).status
    const get = async (q: string) => (await fetch(`${base}/page?${q}`, { headers: H })).status
    assert.equal(await get('kind=blog&slug=a-post'), 404); assert.equal(await get('kind=scenario&slug=c-1'), 404); assert.equal(await get('kind=collection&slug=nope'), 404); assert.equal(await get('kind=collection&slug=Bad%20Slug'), 400)
    assert.equal(await post({ kind: 'blog', slug: 'a-post', html: NEW }), 404)
    const c = { kind: 'collection', slug: 'c-1' }
    for (const bad of [{}, { html: 5 }, { html: 'x'.repeat(100_001) }, { html: '<script>a()</script>' }, { faqs: [{ q: 'x' }] }, { faqs: 'no' }, { title: '' }]) assert.equal(await post({ ...c, ...bad }), 400)
    assert.equal((await fetch(`${base}/page?kind=collection&slug=c-1`)).status, 401)
  })
  assert.deepEqual(rows, before)
})
