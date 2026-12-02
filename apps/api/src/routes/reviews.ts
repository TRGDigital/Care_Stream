// Reviews from the account review sequence (services/reviews/sequence.ts).
//   GET   /admin/reviews          owner only: numbers, every review waiting or decided, and who is in the sequence
//   PATCH /admin/reviews/:id      { approval?: 'approved' | 'hidden' | 'pending', shown_body?, shown_name? }
//   POST  /admin/reviews/preview  { step } sends the owner a copy of the email
//   GET   /public/reviews         approved reviews only (consent given AND approved by the owner), for the site
// Nothing is shown publicly until the person ticked the consent box and the owner approved it here.
import { Router, Request, Response } from 'express'
import { ok, err } from '../lib/response'
import { prisma } from '../db/client'
import { requirePlatformAdmin } from '../middleware/auth'
import { sendReviewSequencePreview } from '../services/reviews/sequence'

export const reviewsAdminRouter = Router()
export const reviewsPublicRouter = Router()
reviewsAdminRouter.use(requirePlatformAdmin)

const q = (sql: string, ...a: any[]) => (prisma as any).$queryRawUnsafe(sql, ...a) as Promise<any[]>
const clean = (v: unknown, n: number) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, n)

reviewsAdminRouter.get('/', async (_req: Request, res: Response) => {
  try {
    const [stats] = await q(`select
        count(*)::int as invited,
        count(*) filter (where step >= 1)::int as asked,
        count(*) filter (where submitted_at is not null)::int as reviewed,
        count(*) filter (where status = 'unsubscribed')::int as unsubscribed,
        count(*) filter (where status = 'active')::int as in_sequence,
        count(*) filter (where approval = 'pending')::int as pending,
        count(*) filter (where approval = 'approved')::int as approved,
        count(*) filter (where approval = 'hidden')::int as hidden,
        round(avg(rating) filter (where submitted_at is not null)::numeric, 2)::float as avg_rating,
        count(*) filter (where step = 1)::int as at_step1, count(*) filter (where step = 2)::int as at_step2, count(*) filter (where step = 3)::int as at_step3
      from public.review_invites`)
    const reviews = await q(`select id, email, name, org, source, rating, body, display_name, setting, consent, approval, shown_body, shown_name, submitted_at, approved_at
      from public.review_invites where submitted_at is not null
      order by case approval when 'pending' then 0 when 'approved' then 1 else 2 end, submitted_at desc limit 200`)
    const sequence = await q(`select id, email, name, org, source, status, step, next_at, last_sent_at, created_at
      from public.review_invites where submitted_at is null order by coalesce(last_sent_at, created_at) desc limit 60`)
    ok(res, { live: process.env.REVIEW_SEQUENCE_LIVE === '1', stats, reviews, sequence })
  } catch (e: any) {
    console.error('[reviews] admin list failed:', String(e?.message ?? e).slice(0, 160))
    err(res, 'ERROR', 'Could not load the reviews. Has the review_invites table been created?', 500)
  }
})

reviewsAdminRouter.patch('/:id', async (req: Request, res: Response) => {
  try {
    const id = String(req.params.id)
    if (!/^[0-9a-f-]{36}$/.test(id)) { err(res, 'VALIDATION_ERROR', 'Not a review id', 400); return }
    const cur = (await q(`select consent, approval from public.review_invites where id = $1::uuid and submitted_at is not null`, id))[0]
    if (!cur) { err(res, 'NOT_FOUND', 'Review not found', 404); return }
    const approval = req.body?.approval
    if (approval !== undefined && !['approved', 'hidden', 'pending'].includes(approval)) { err(res, 'VALIDATION_ERROR', 'approval must be approved, hidden or pending', 400); return }
    if (approval === 'approved' && !cur.consent) { err(res, 'VALIDATION_ERROR', 'This person did not tick the consent box, so the review cannot be shown on the site.', 400); return }
    const body = req.body?.shown_body === undefined ? undefined : clean(req.body.shown_body, 2000)
    const name = req.body?.shown_name === undefined ? undefined : clean(req.body.shown_name, 80)
    await q(`update public.review_invites set
        approval = coalesce($2, approval),
        approved_at = case when $2 = 'approved' then now() when $2 is not null then null else approved_at end,
        shown_body = case when $3::boolean then nullif($4, '') else shown_body end,
        shown_name = case when $5::boolean then nullif($6, '') else shown_name end
      where id = $1::uuid returning id`, id, approval ?? null, body !== undefined, body ?? '', name !== undefined, name ?? '')
    ok(res, { id })
  } catch (e: any) {
    err(res, 'ERROR', 'Could not save', 500)
  }
})

reviewsAdminRouter.post('/preview', async (req: Request, res: Response) => {
  try {
    const step = Math.min(3, Math.max(1, Number(req.body?.step) || 1)) as 1 | 2 | 3
    ok(res, await sendReviewSequencePreview(process.env.PURCHASE_NOTIFY_EMAIL ?? 'lenny@trgdigital.co.uk', step))
  } catch (e: any) {
    err(res, 'ERROR', e?.message ?? 'Could not send the preview', 500)
  }
})

// Public: only what is safe to show. The email, organisation and anything the owner has not approved never leave here.
reviewsPublicRouter.get('/', async (_req: Request, res: Response) => {
  try {
    const rows = await q(`select rating, coalesce(shown_body, body) as body, coalesce(shown_name, display_name) as name, setting, submitted_at
      from public.review_invites where approval = 'approved' and consent order by approved_at desc limit 50`)
    res.set('Cache-Control', 'public, max-age=300, s-maxage=300')
    ok(res, { reviews: rows.map(r => ({ rating: r.rating, body: r.body, name: r.name ?? '', setting: r.setting ?? '', at: r.submitted_at })) })
  } catch {
    ok(res, { reviews: [] })   // the site must never break because reviews could not load
  }
})
