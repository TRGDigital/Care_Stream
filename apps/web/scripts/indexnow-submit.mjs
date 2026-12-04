// Submit page addresses to IndexNow (Bing, Yandex, Naver, Seznam, Yep) so changed pages are recrawled soon. DRY RUN unless --send is given.
//   node apps/web/scripts/indexnow-submit.mjs --sitemap                 every page in the sitemap
//   node apps/web/scripts/indexnow-submit.mjs --sitemap --since 2       only pages whose sitemap last-modified date is in the last 2 days
//   node apps/web/scripts/indexnow-submit.mjs --file urls.txt           one address per line, or an Ahrefs Site Audit export (CSV, any encoding)
//   add --send to actually submit.  The key file must already be live at https://www.carestreamai.com/<key>.txt or the engines refuse the submission.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const { key, host } = JSON.parse(readFileSync(join(here, '../src/lib/indexnow-key.json'), 'utf8'))
const args = process.argv.slice(2)
const flag = n => args.includes(n)
const val = n => { const i = args.indexOf(n); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : null }
const SEND = flag('--send')

async function fromSitemap() {
  const url = val('--sitemap') ?? `https://${host}/sitemap.xml`
  const xml = await (await fetch(url, { headers: { 'User-Agent': 'indexnow-submit' } })).text()
  const since = val('--since') ? Date.now() - Number(val('--since')) * 86400_000 : null
  const out = []
  for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = m[1].match(/<loc>(.*?)<\/loc>/)?.[1]; const mod = m[1].match(/<lastmod>(.*?)<\/lastmod>/)?.[1]
    if (!loc) continue
    if (since && !(mod && Date.parse(mod) >= since)) continue          // with --since, a page needs a real last-modified date inside the window
    out.push(loc.replace(/&amp;/g, '&'))
  }
  return out
}
function fromFile(path) {
  const buf = readFileSync(path)
  const text = (buf[0] === 0xff && buf[1] === 0xfe) ? buf.toString('utf16le') : buf.toString('utf8')       // Ahrefs exports are UTF-16
  return [...text.matchAll(/https?:\/\/[^\s"\t,<>]+/g)].map(m => m[0]).filter((u, i, a) => a.indexOf(u) === i && !u.includes('previous'))
}
function clean(urls) {
  const seen = new Set(); const out = []; let foreign = 0
  for (const u of urls) {
    try { const x = new URL(u.trim()); if (x.protocol !== 'https:' || x.hostname !== host) { foreign++; continue } if (!seen.has(x.href)) { seen.add(x.href); out.push(x.href) } } catch { foreign++ }
  }
  return { out, foreign }
}

const raw = val('--file') ? fromFile(val('--file')) : await fromSitemap()
const { out, foreign } = clean(raw)
console.log(`${out.length} pages on ${host} to submit (${foreign} skipped: other hosts or not https)${val('--since') ? `, changed in the last ${val('--since')} days` : ''}`)
console.log('first few:', out.slice(0, 4).map(u => u.replace(`https://${host}`, '')).join('  '))
if (!SEND) { console.log('\nDRY RUN: nothing was sent. Add --send to submit.'); process.exit(0) }
if (!out.length) process.exit(0)
const keyCheck = await fetch(`https://${host}/${key}.txt`).then(r => r.ok ? r.text() : null).catch(() => null)
if (keyCheck?.trim() !== key) { console.error(`\nSTOPPED: https://${host}/${key}.txt is not live yet (or does not contain the key). Deploy the site first.`); process.exit(1) }
for (let i = 0; i < out.length; i += 10_000) {
  const batch = out.slice(i, i + 10_000)
  const res = await fetch('https://api.indexnow.org/indexnow', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify({ host, key, keyLocation: `https://${host}/${key}.txt`, urlList: batch }) })
  console.log(`submitted ${batch.length} pages: HTTP ${res.status} (200 or 202 means accepted)`)
}
