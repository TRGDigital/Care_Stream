import { prisma } from '../../db/client'
import { sendReviewSequenceEmail } from '../email/outbound'
import { siteUrl } from '../../lib/urls'

// The review sequence. Each organisation's first admin is asked for a review up to three times:
// about a week after they joined (or now, for accounts that already exist), then a week later, then two weeks
// after that. It stops the moment they send a review or unsubscribe. Free accounts are included.
// Nothing reaches the site without the person's consent tick and Len's approval (Platform > Reviews).
//
// Sending is off unless REVIEW_SEQUENCE_LIVE=1. The preview emails go to the platform owner first.
// All three emails approved by Len on 2 Dec 2026 (wording is fixed; change it only with his say so).

const DAY = 86_400_000
const BATCH = 25                                  // emails per run, so a first run never floods
const SKIP_DOMAINS = ['trgdigital.co.uk', 'crosswayscarehome.co.uk', 'trogoncricket.com', 'carestreamai.com', 'example.com', 'orreryintelligence.com']
// Our own domains and any addresses in REVIEW_REQUEST_SKIP are never asked (kept out in the query itself).
const skipPattern = () => `@(${SKIP_DOMAINS.map(d => d.replace(/\./g, '\\.')).join('|')})$`
const skipEmails = () => (process.env.REVIEW_REQUEST_SKIP ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)

const q = (sql: string, ...args: any[]) => (prisma as any).$queryRawUnsafe(sql, ...args) as Promise<any[]>
const x = (sql: string, ...args: any[]) => (prisma as any).$executeRawUnsafe(sql, ...args) as Promise<number>

export const reviewLink = (token: string) => `${siteUrl()}/review?t=${encodeURIComponent(token)}`
export const unsubLink = (token: string) => `${siteUrl()}/review?t=${encodeURIComponent(token)}&unsub=1`

// First admin of each organisation: a real, verified, active person, not a shared tablet or an assessor.
// Anyone already asked, or who already reviewed through a training order, is left out.
const ENROL = `
  insert into public.review_invites (email, name, org, tenant_id, source, next_at)
  select e.email, e.name, e.org, e.tenant_id, e.source, greatest(e.created_at + interval '7 days', now())
  from (
    select distinct on (u.tenant_id::text) u.email, u.name, t.name as org, u.tenant_id::text as tenant_id, u.created_at,
      case when exists (select 1 from public.training_licenses l where l.tenant_id::text = u.tenant_id::text and l.stripe_payment_id is not null)
           then 'purchase' else 'account' end as source
    from public.users u
    join public.tenants t on t.id::text = u.tenant_id::text
    where u.role = 'admin' and u.is_active and u.email_verified
      and not coalesce(u.is_shared, false) and not coalesce(u.is_reviewer, false)
      and t.closure_requested_at is null
    order by u.tenant_id::text, u.created_at
  ) e
  where lower(e.email) !~ $1 and lower(e.email) <> all($2::text[])
    and not exists (select 1 from public.review_invites i where lower(i.email) = lower(e.email))
    and not exists (select 1 from public.shop_review_requests r where lower(r.email) = lower(e.email) and r.submitted_at is not null)
  order by e.created_at
  limit 200
  on conflict do nothing
  returning email`

export async function enrolReviewInvites(): Promise<number> {
  const rows = await q(ENROL, skipPattern(), skipEmails())
  return rows.length
}

export async function runReviewSequence(): Promise<Record<string, unknown>> {
  if (process.env.REVIEW_SEQUENCE_LIVE !== '1') return { disabled: true }
  const enrolled = await enrolReviewInvites()
  const due = await q(`select id, token, email, name, step from public.review_invites
                       where status = 'active' and next_at <= now() and step < 3 order by next_at limit ${BATCH}`)
  const out = { enrolled, due: due.length, sent: 0, stopped: 0, errors: 0 }
  for (const d of due) {
    try {
      // Someone who has since reviewed a training order is done.
      const done = await q(`select 1 from public.shop_review_requests where lower(email) = lower($1) and submitted_at is not null limit 1`, d.email)
      if (done.length) { await x(`update public.review_invites set status = 'reviewed' where id = $1::uuid`, d.id); out.stopped++; continue }
      const step = d.step + 1
      // Claim the send first (only if still active at the same step), so two runs can never both send.
      const nextGap = step === 1 ? 7 : step === 2 ? 14 : 0
      const got = await x(
        `update public.review_invites set step = $2, last_sent_at = now(),
           next_at = ${nextGap > 0 ? `now() + interval '${nextGap} days'` : 'null'},
           status = ${nextGap > 0 ? 'status' : `'finished'`}
         where id = $1::uuid and status = 'active' and step = $3`, d.id, step, d.step)
      if (!got) continue
      try {
        await sendReviewSequenceEmail({ to: d.email, name: d.name ?? '', step: step as 1 | 2 | 3, link: reviewLink(d.token), unsub: unsubLink(d.token) })
        out.sent++
      } catch (e) {
        await x(`update public.review_invites set step = $2, next_at = now(), status = 'active' where id = $1::uuid`, d.id, d.step)   // try again next run
        throw e
      }
    } catch (e) {
      out.errors++
      console.error('[review-sequence]', d.id, (e as Error)?.message)
    }
  }
  return out
}

/** The email as a person would get it, to the platform owner for approval. Its link opens the form in preview (nothing saved). */
export async function sendReviewSequencePreview(to: string, step: 1 | 2 | 3 = 1): Promise<Record<string, unknown>> {
  await sendReviewSequenceEmail({ to, name: 'Sam Taylor', step, link: reviewLink('preview'), unsub: unsubLink('preview'), subjectPrefix: '[Preview] ' })
  return { sent: to, step }
}

// ─── The person's side: the form and the unsubscribe link ───────────────────────

export async function inviteByToken(token: string) {
  if (!/^[a-f0-9]{32}$/.test(token)) return null
  const r = (await q(`select name, org, submitted_at, status from public.review_invites where token = $1`, token))[0]
  return r ? { productName: 'CareStream', productSlug: 'carestream', name: r.name ?? '', org: r.org ?? '', done: !!r.submitted_at, unsubscribed: r.status === 'unsubscribed' } : null
}

/** Saves a review from the sequence. A second submission replaces the first and puts it back to pending. */
export async function submitInviteReview(token: string, r: { rating: number; body: string; displayName: string; setting: string; consent: boolean }): Promise<'ok' | 'unknown'> {
  if (!/^[a-f0-9]{32}$/.test(token)) return 'unknown'
  const rows = await q(
    `update public.review_invites set submitted_at = now(), rating = $2, body = $3, display_name = nullif($4, ''), setting = nullif($5, ''),
       consent = $6, approval = 'pending', shown_body = null, shown_name = null, approved_at = null, status = 'reviewed', next_at = null
     where token = $1 returning id`, token, r.rating, r.body, r.displayName, r.setting, r.consent)
  return rows.length ? 'ok' : 'unknown'
}

export async function unsubscribeInvite(token: string): Promise<'ok' | 'unknown'> {
  if (!/^[a-f0-9]{32}$/.test(token)) return 'unknown'
  const n = await x(`update public.review_invites set status = case when status = 'reviewed' then status else 'unsubscribed' end, next_at = null where token = $1`, token)
  return n ? 'ok' : 'unknown'
}
