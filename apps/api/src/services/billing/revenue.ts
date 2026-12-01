// Platform revenue from Stripe, for the Platform > Revenue tab.
//
// Two questions, answered from what customers were really charged rather than from plan prices in our own
// database (which counts comped and test accounts as if they paid):
//   1. What recurring revenue do live Stripe subscriptions bring in each month (MRR)?
//   2. What money actually came in: every successful charge, less refunds, by day and by month, split into
//      subscription charges and one-off purchases (training licences, policies)?
//
// Amounts are what Stripe took, so VAT is included where Stripe charged it. Subscription MRR uses the price
// on the subscription (after any percent discount), which is the figure before tax.
// Results are held for five minutes so opening the tab does not walk every Stripe page each time.

import type Stripe from 'stripe'
import { getStripe } from './stripe'

export type SubMonthly = { id: string; customer: string; status: string; monthly_pence: number; interval: string }

export interface StripeRevenue {
  fetched_at: string
  subscriptions: SubMonthly[]
  mrr_pence: number
  counts: { active: number; trialing: number; past_due: number; canceled: number; other: number }
  paid_last_30d_pence: number
  paid_this_month_pence: number
  paid_12m_pence: number
  paid_last_30d_by_kind: { subscription: number; one_off: number }
  refunded_12m_pence: number
  monthly_series: Array<{ month: string; revenue_pence: number; subscription_pence: number; one_off_pence: number }>
  daily_series: Array<{ date: string; revenue_pence: number }>
  recent: Array<{ at: string; net_pence: number; refunded_pence: number; kind: 'subscription' | 'one_off'; description: string }>
  truncated: boolean
}

const TTL_MS = 5 * 60 * 1000
const MAX_SUBS = 3000
const MAX_CHARGES = 6000
let cache: { at: number; data: StripeRevenue } | null = null

/** One subscription's price per month, in pence, before tax and after any percent discount. */
export function subscriptionMonthlyPence(s: Stripe.Subscription): number {
  let monthly = 0
  for (const item of s.items.data) {
    const price = item.price
    const unit = price.unit_amount ?? 0
    const qty = item.quantity ?? 1
    const rec = price.recurring
    if (!rec) continue
    const count = rec.interval_count || 1
    const months = rec.interval === 'year' ? 12 * count : rec.interval === 'month' ? count : rec.interval === 'week' ? (count * 7) / 30.44 : (count) / 30.44
    monthly += (unit * qty) / months
  }
  const d: any = (s as any).discount ?? (Array.isArray((s as any).discounts) ? (s as any).discounts.find((x: any) => x && typeof x === 'object') : null)
  const coupon = d?.coupon
  if (coupon?.percent_off) monthly *= (100 - coupon.percent_off) / 100
  else if (coupon?.amount_off && coupon.duration !== 'once') monthly = Math.max(0, monthly - coupon.amount_off)
  return Math.round(monthly)
}

const ymd = (ms: number) => new Date(ms).toISOString().slice(0, 10)

export async function stripeRevenue(force = false): Promise<StripeRevenue> {
  if (!force && cache && Date.now() - cache.at < TTL_MS) return cache.data
  const stripe = getStripe()
  let truncated = false

  // Subscriptions: every status, so we can count trials and cancellations too.
  const subscriptions: SubMonthly[] = []
  const counts = { active: 0, trialing: 0, past_due: 0, canceled: 0, other: 0 }
  let n = 0
  for await (const s of stripe.subscriptions.list({ status: 'all', limit: 100 })) {
    if (++n > MAX_SUBS) { truncated = true; break }
    const key = s.status === 'active' ? 'active' : s.status === 'trialing' ? 'trialing' : s.status === 'past_due' ? 'past_due' : s.status === 'canceled' ? 'canceled' : 'other'
    counts[key]++
    subscriptions.push({
      id: s.id,
      customer: typeof s.customer === 'string' ? s.customer : s.customer.id,
      status: s.status,
      monthly_pence: subscriptionMonthlyPence(s),
      interval: s.items.data[0]?.price.recurring?.interval ?? '',
    })
  }
  // Paying now: active, and past due (still owed). Trials are not revenue yet.
  const mrr_pence = subscriptions.filter(s => s.status === 'active' || s.status === 'past_due').reduce((a, s) => a + s.monthly_pence, 0)

  // Charges over the last 12 months, net of refunds.
  const now = Date.now()
  const since = Math.floor((now - 365 * 86400_000) / 1000)
  const dayMap = new Map<string, number>()
  const monthMap = new Map<string, { sub: number; one: number }>()
  let last30 = 0, thisMonth = 0, total12 = 0, refunded = 0, last30Sub = 0, last30One = 0
  const thirtyAgo = now - 30 * 86400_000
  const monthKey = new Date(now).toISOString().slice(0, 7)
  const recent: StripeRevenue['recent'] = []
  let c = 0
  // The invoice is expanded so a charge can be told apart: one that belongs to a subscription, or a one-off purchase
  // (a training licence or a policy), which Stripe also wraps in an invoice.
  for await (const ch of stripe.charges.list({ created: { gte: since }, limit: 100, expand: ['data.invoice'] })) {
    if (++c > MAX_CHARGES) { truncated = true; break }
    if (ch.status !== 'succeeded') continue
    const ms = ch.created * 1000
    refunded += ch.amount_refunded || 0
    const net = (ch.amount_captured ?? ch.amount) - (ch.amount_refunded || 0)
    if (net <= 0) continue
    const inv: any = (ch as any).invoice
    const isSub = !!(inv && typeof inv === 'object' && (inv.subscription || inv.parent?.subscription_details?.subscription))
    if (recent.length < 12) recent.push({ at: new Date(ms).toISOString(), net_pence: net, refunded_pence: ch.amount_refunded || 0, kind: isSub ? 'subscription' : 'one_off', description: String(ch.description || inv?.lines?.data?.[0]?.description || 'Payment').slice(0, 120) })
    total12 += net
    const mk = new Date(ms).toISOString().slice(0, 7)
    const m = monthMap.get(mk) ?? { sub: 0, one: 0 }
    if (isSub) m.sub += net; else m.one += net
    monthMap.set(mk, m)
    if (mk === monthKey) thisMonth += net
    if (ms >= thirtyAgo) {
      last30 += net
      if (isSub) last30Sub += net; else last30One += net
      dayMap.set(ymd(ms), (dayMap.get(ymd(ms)) ?? 0) + net)
    }
  }

  // Full spines, so a quiet day or month still shows as zero.
  const daily_series: StripeRevenue['daily_series'] = []
  for (let i = 29; i >= 0; i--) { const d = ymd(now - i * 86400_000); daily_series.push({ date: d, revenue_pence: dayMap.get(d) ?? 0 }) }
  const monthly_series: StripeRevenue['monthly_series'] = []
  const base = new Date(now); base.setUTCDate(1)
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - i, 1))
    const k = d.toISOString().slice(0, 7)
    const m = monthMap.get(k) ?? { sub: 0, one: 0 }
    monthly_series.push({ month: k, revenue_pence: m.sub + m.one, subscription_pence: m.sub, one_off_pence: m.one })
  }

  const data: StripeRevenue = {
    fetched_at: new Date().toISOString(),
    subscriptions, mrr_pence, counts,
    paid_last_30d_pence: last30, paid_this_month_pence: thisMonth, paid_12m_pence: total12,
    paid_last_30d_by_kind: { subscription: last30Sub, one_off: last30One },
    refunded_12m_pence: refunded,
    monthly_series, daily_series, recent, truncated,
  }
  cache = { at: Date.now(), data }
  return data
}
