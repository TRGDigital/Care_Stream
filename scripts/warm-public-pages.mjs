#!/usr/bin/env node
// Warms the public site's page cache after a deploy, gently, so a search engine crawling the long tail of pages
// does not hit cold pages that all need the API (and the database) at once.
// Usage: node scripts/warm-public-pages.mjs [https://www.carestreamai.com] [concurrency=2]
// Reads the sitemap, fetches every page with a low number of requests at a time, retries server errors with a pause,
// and prints any page that still fails. Exit code 1 if any page is still failing.
const base = (process.argv[2] ?? 'https://www.carestreamai.com').replace(/\/$/, '')
const conc = Math.max(1, Number(process.argv[3] ?? 2))
const UA = 'Mozilla/5.0 (compatible; CareStream cache warm-up)'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const sm = await (await fetch(`${base}/sitemap.xml`, { headers: { 'User-Agent': UA } })).text()
const urls = [...sm.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1])
console.log(`${urls.length} pages in the sitemap, warming with ${conc} at a time`)

async function warm(url) {
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'manual' })
      await r.arrayBuffer()
      if (r.status < 500) return r.status
    } catch { /* retry */ }
    await sleep(2000 * (i + 1))
  }
  return 500
}

const bad = []
let next = 0, done = 0
await Promise.all(Array.from({ length: conc }, async () => {
  while (next < urls.length) {
    const url = urls[next++]
    const s = await warm(url)
    if (s >= 400 || (s >= 300 && s < 400)) bad.push([s, url])
    if (++done % 100 === 0) console.log(`${done} done`)
    await sleep(150)
  }
}))
console.log(bad.length ? `${bad.length} pages not returning 200:` : 'All pages returned 200.')
for (const [s, u] of bad) console.log(s, u)
process.exit(bad.length ? 1 : 0)
