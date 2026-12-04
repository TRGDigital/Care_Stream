import { NextRequest, NextResponse } from 'next/server'
import { submitToIndexNow } from '@/lib/indexnow'
import { SITE_URL } from '@/lib/schema'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Daily job (vercel.json crons): tells Bing, Yandex, Naver, Seznam and Yep which pages changed since the last run, using the sitemap's own last-modified dates.
// Stateless on purpose: it submits pages whose last-modified time is within the window (25 hours by default, one daily run plus an hour of overlap), so it needs no storage.
// Pages defined in code (no last-modified date) are not covered; submit those by hand after a deploy with scripts/indexnow-submit.mjs.
// Vercel calls it with `Authorization: Bearer $CRON_SECRET`. For a manual catch-up add ?hours=72 (still needs the secret).
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (!secret) return NextResponse.json({ ok: false, error: 'CRON_SECRET is not set' }, { status: 500 })
  if (req.headers.get('authorization') !== `Bearer ${secret}`) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })

  const hours = Math.min(24 * 30, Math.max(1, Number(req.nextUrl.searchParams.get('hours')) || 25))
  const since = Date.now() - hours * 3600_000
  let xml = ''
  try {
    const res = await fetch(`${SITE_URL}/sitemap.xml`, { headers: { 'User-Agent': 'indexnow-cron' }, cache: 'no-store', signal: AbortSignal.timeout(30_000) })
    if (!res.ok) return NextResponse.json({ ok: false, error: `sitemap answered ${res.status}` }, { status: 502 })
    xml = await res.text()
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: `could not read the sitemap: ${String(e?.message ?? e).slice(0, 120)}` }, { status: 502 })
  }

  const entries = [...xml.matchAll(/<url>([\s\S]*?)<\/url>/g)].map(m => ({
    loc: (m[1].match(/<loc>(.*?)<\/loc>/)?.[1] ?? '').replace(/&amp;/g, '&'),
    mod: m[1].match(/<lastmod>(.*?)<\/lastmod>/)?.[1] ?? '',
  })).filter(e => e.loc)
  const due = entries.filter(e => e.mod && Date.parse(e.mod) >= since).map(e => e.loc)

  if (!due.length) return NextResponse.json({ ok: true, sitemapPages: entries.length, windowHours: hours, due: 0, submitted: 0 })
  const r = await submitToIndexNow(due)
  const accepted = r.sent && (r.status === 200 || r.status === 202)
  return NextResponse.json({ ok: accepted || !r.sent, sitemapPages: entries.length, windowHours: hours, due: due.length, submitted: accepted ? r.count : 0, indexnow: r.sent ? r.status : r.reason, sample: due.slice(0, 5).map(u => u.replace(SITE_URL, '')) },
                           { status: r.sent && !accepted ? 502 : 200 })      // 403 (key not valid) or any other refusal shows up as a failed cron run in Vercel
}
