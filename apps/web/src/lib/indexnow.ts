// IndexNow (https://www.indexnow.org): tells Bing, Yandex, Naver, Seznam and Yep (Google does not take part) which pages have changed, been added or removed, so they
// are recrawled soon instead of whenever a crawler next visits. Bing's index also feeds several AI answer tools. The key is public by design: it is served at /<key>.txt
// so the engines can confirm we own the site (see indexnow-key.json and public/<key>.txt).
//
// Nothing is sent from local development or preview deployments. Never throws: a failed ping must never break a page save or a deploy.
import keyFile from './indexnow-key.json'

export const INDEXNOW_KEY: string = keyFile.key
export const INDEXNOW_HOST: string = keyFile.host
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow'
const MAX_PER_REQUEST = 10_000

export function indexNowPayload(urls: string[]) {
  const seen = new Set<string>()
  const list = urls.map(u => u.trim()).filter(u => {
    try {
      const x = new URL(u)
      if (x.protocol !== 'https:' || x.hostname !== INDEXNOW_HOST || seen.has(x.href)) return false     // only our own pages, once each
      seen.add(x.href)
      return true
    } catch { return false }
  }).slice(0, MAX_PER_REQUEST)
  return { host: INDEXNOW_HOST, key: INDEXNOW_KEY, keyLocation: `https://${INDEXNOW_HOST}/${INDEXNOW_KEY}.txt`, urlList: list }
}

export async function submitToIndexNow(urls: string[]): Promise<{ sent: boolean; status?: number; count: number; reason?: string }> {
  const body = indexNowPayload(urls)
  if (!body.urlList.length) return { sent: false, count: 0, reason: 'no pages on this site to submit' }
  if (process.env.VERCEL_ENV !== 'production') return { sent: false, count: body.urlList.length, reason: 'not the production site' }
  try {
    const res = await fetch(INDEXNOW_ENDPOINT, {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    })
    return { sent: true, status: res.status, count: body.urlList.length }       // 200 or 202 means accepted
  } catch (e: any) {
    return { sent: false, count: body.urlList.length, reason: String(e?.message ?? e).slice(0, 120) }
  }
}
