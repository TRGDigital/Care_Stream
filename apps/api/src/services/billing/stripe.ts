// §10.6 — Stripe integration: Checkout, Customer Portal, live summary/invoices,
// and webhook event handling. Card data never touches our servers — all payment
// capture happens on Stripe-hosted Checkout / Portal (PCI SAQ A).
//
// Managed Payments: subscription Checkout runs with `managed_payments.enabled`
// so Stripe acts as merchant of record and handles tax. Plan products carry a
// SaaS tax code. These two operations are pinned to the preview API version
// Managed Payments requires (`2026-02-25.preview`) per-request — the client
// itself is left un-pinned. Toggle off with STRIPE_MANAGED_PAYMENTS=false.

import { visitorMetadata } from '../../middleware/attr-visitor'
import Stripe from 'stripe'
import { prisma } from '../../db/client'
import { downgradeToFree, liftFreeLimits } from '../../lib/free-tier'
import { licenceDeal, policyDeal } from '../offers'
import { offersWithLock } from '../offers/locks'
import { BUNDLES, bundleQuote, type BundleKey } from '../offers/bundle-rules'
import { attributionMeta, type Attribution } from '../analytics/attribution'
import { ADDONS, type AddonKey } from '../shop/addons'
import { tellFirstPayment, tellOptinBoxAdmin } from '../marketing/optinbox'

// API version Managed Payments requires. Applied per-request to product/price
// creation and Checkout Session creation only — NOT to the client globally.
const MANAGED_PAYMENTS_API_VERSION = '2026-02-25.preview'
// Stripe Tax product tax code: "Software as a service (SaaS) — business use".
const PLAN_TAX_CODE = 'txcd_10103100'
// Card-up-front trial: card captured at checkout, £0 due now, auto-charged after this many days.
const TRIAL_DAYS = 14

let _stripe: Stripe | null = null
export function getStripe(): Stripe {
  if (!_stripe) {
    if (!process.env.STRIPE_SECRET_KEY) throw new Error('STRIPE_SECRET_KEY is not configured')
    _stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
  }
  return _stripe
}

function managedPaymentsEnabled(): boolean {
  return (process.env.STRIPE_MANAGED_PAYMENTS ?? 'true').toLowerCase() !== 'false'
}

// Per-request options pinning the preview API version Managed Payments needs.
// Undefined when Managed Payments is off, so calls use the account default.
export function managedPaymentsRequestOptions(): Stripe.RequestOptions | undefined {
  return managedPaymentsEnabled()
    ? ({ apiVersion: MANAGED_PAYMENTS_API_VERSION } as any)
    : undefined
}

// First configured WEB_URL origin (the env may hold a comma-separated CORS allowlist).
function webUrl(): string {
  return (process.env.WEB_URL || 'http://localhost:3000').split(',')[0].trim().replace(/\/$/, '')
}

// Map a Stripe subscription status → our tenant.subscription_status vocabulary.
function mapStatus(s: Stripe.Subscription.Status): string {
  switch (s) {
    case 'active':             return 'active'
    case 'trialing':           return 'trialling'
    case 'past_due':           return 'past_due'
    case 'unpaid':             return 'past_due'
    case 'canceled':           return 'cancelled'
    case 'incomplete_expired': return 'cancelled'
    default:                   return 'trialling' // incomplete / paused
  }
}

// ─── Plan → Stripe price (lazy create) ────────────────────────────────────────
// Returns the recurring price id for a plan + interval ('month'|'year'), creating
// the Stripe Product + Price on first use and persisting the id. Avoids any manual
// dashboard setup. Annual price ids are normally pre-set on the plan in the DB.
export type BillingInterval = 'month' | 'year'

async function ensurePlanPrice(plan: any, interval: BillingInterval = 'month'): Promise<string> {
  const existing = interval === 'year' ? plan.stripe_price_id_annual : plan.stripe_price_id_monthly
  if (existing) return existing

  const amount = interval === 'year' ? plan.price_annual_pence : plan.price_monthly_pence
  if (!amount) throw new Error(`No ${interval === 'year' ? 'annual' : 'monthly'} price configured for the ${plan.name} plan.`)

  const stripe = getStripe()
  const opts = managedPaymentsRequestOptions()
  const product = await stripe.products.create({
    name:     `CareStreamAI — ${plan.name}`,
    tax_code: PLAN_TAX_CODE,
    metadata: { plan_id: plan.id },
  }, opts)
  const price = await stripe.prices.create({
    product:    product.id,
    currency:   'gbp',
    unit_amount: amount,
    recurring:  { interval },
    metadata:   { plan_id: plan.id },
  }, opts)
  await (prisma as any).plan.update({
    where: { id: plan.id },
    data:  interval === 'year' ? { stripe_price_id_annual: price.id } : { stripe_price_id_monthly: price.id },
  })
  return price.id
}

// ─── Checkout ─────────────────────────────────────────────────────────────────
// Creates a hosted Checkout Session for a tenant to subscribe to a plan.
export async function createCheckoutSession(tenantId: string, planId: string, interval: BillingInterval = 'month'): Promise<string> {
  const stripe = getStripe()
  const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { stripe_customer_id: true, name: true, enterprise_discount: true, tier: true } })
  if (!tenant) throw new Error('Tenant not found')
  const plan = await (prisma as any).plan.findUnique({ where: { id: planId } })
  if (!plan || !plan.is_active) throw new Error('Plan not available')

  const priceId = await ensurePlanPrice(plan, interval)

  // Per-tenant Enterprise closing discount: applied only when the platform has flagged this
  // tenant, on the Enterprise plan, monthly billing. It is never self-serve.
  const applyEnterpriseDiscount =
    tenant.enterprise_discount === true &&
    plan.name === 'Enterprise' &&
    interval === 'month' &&
    !!plan.stripe_coupon_id
  const admin = await (prisma as any).user.findFirst({
    where:   { tenant_id: tenantId, role: 'admin', is_active: true },
    orderBy: { created_at: 'asc' }, select: { email: true },
  })

  // `customer_creation` is not valid in subscription mode — Stripe always
  // creates the customer; passing only customer_email is correct.
  const params: Stripe.Checkout.SessionCreateParams = {
    mode:        'subscription',
    line_items:  [{ price: priceId, quantity: 1 }],
    ...(tenant.stripe_customer_id
      ? { customer: tenant.stripe_customer_id }
      : { customer_email: admin?.email }),
    client_reference_id:   tenantId,
    metadata:              { tenant_id: tenantId, plan_id: planId },
    // 14-day free trial with the card captured up front; Stripe auto-charges at trial end.
    // A Free account upgrading (or a cancelled account coming back) has had its free period, so it
    // is charged straight away. A brand new tenant keeps the 14 day card up front trial.
    subscription_data:     { metadata: { tenant_id: tenantId, plan_id: planId }, ...(tenant.tier === 'free' ? {} : { trial_period_days: TRIAL_DAYS }) },
    payment_method_collection: 'always',
    billing_address_collection: 'required',
    // Stripe forbids `discounts` and `allow_promotion_codes` together: pre-apply our coupon
    // for flagged Enterprise tenants, otherwise let customers enter a public promo code.
    ...(applyEnterpriseDiscount
      ? { discounts: [{ coupon: plan.stripe_coupon_id as string }] }
      : { allow_promotion_codes: true }),
    success_url: `${webUrl()}/start?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url:  `${webUrl()}/start?checkout=cancelled`,
  }
  // Managed Payments: Stripe becomes merchant of record and settles tax.
  if (managedPaymentsEnabled()) (params as any).managed_payments = { enabled: true }

  const session = await createSessionWithOfferNote(stripe, params)
  if (!session.url) throw new Error('Stripe did not return a checkout URL')
  return session.url
}

// ─── Training licence checkout (one-off, training-only gateway tier) ───────────
// One row of the cart = one staff seat × one module (£25.99). The price is resolved
// from the configured training Product so there's no separate price-id to manage.
// TRAINING_LICENCE_PENCE env overrides the unit price — used to run a £1-per-licence
// real-money smoke test of the basket checkout before launch. Unset = £25.99.
export const TRAINING_LICENCE_PENCE = Math.max(50, parseInt(process.env.TRAINING_LICENCE_PENCE ?? '', 10) || 2599)

// Resolve the Stripe product for training licences: the configured id when set,
// otherwise find (or lazily create) the well-known product by name — so checkout
// works with zero manual Stripe setup. (STRIPE_TRAINING_PRODUCT_ID was never set
// in production, which silently blocked every training purchase.)
let _trainingProductId: string | null = null
export async function trainingProductId(): Promise<string> {
  const configured = process.env.STRIPE_TRAINING_PRODUCT_ID
  if (configured) return configured
  if (_trainingProductId) return _trainingProductId
  const stripe = getStripe()
  const opts = managedPaymentsRequestOptions()
  const name = 'CareStream Training Licence'
  try {
    const found = await stripe.products.search({ query: `active:'true' AND name:'${name}'`, limit: 1 }, opts)
    if (found.data[0]) { _trainingProductId = found.data[0].id; return _trainingProductId }
  } catch { /* search unavailable on this API version — fall through to create */ }
  const product = await stripe.products.create({ name, tax_code: PLAN_TAX_CODE, metadata: { kind: 'training_licence' } }, opts)
  _trainingProductId = product.id
  return product.id
}

async function trainingPriceId(): Promise<string> {
  const productId = await trainingProductId()
  const stripe = getStripe()
  const prices = await stripe.prices.list({ product: productId, active: true, limit: 20 }, managedPaymentsRequestOptions())
  const price = prices.data.find(p => p.currency === 'gbp' && p.type === 'one_time') ?? prices.data[0]
  if (price) return price.id
  // No stored price yet (e.g. the product was just auto-created) — create the standard one-off.
  const created = await stripe.prices.create({ product: productId, currency: 'gbp', unit_amount: TRAINING_LICENCE_PENCE }, managedPaymentsRequestOptions())
  return created.id
}

// The extras on the Stripe page are niceties: the offer note (custom_text) and each line's
// description and picture. If Stripe refuses any of them (managed payments restricts fields),
// start the session without them rather than fail the sale.
function plainLines(params: Stripe.Checkout.SessionCreateParams): Stripe.Checkout.SessionCreateParams {
  const { custom_text: _note, ...rest } = params
  return {
    ...rest,
    line_items: (params.line_items ?? []).map(l => {
      const pd = l.price_data?.product_data
      if (!pd) return l
      const { description: _d, images: _i, ...name } = pd
      return { ...l, price_data: { ...l.price_data!, product_data: name } }
    }),
  }
}
async function createSessionWithOfferNote(stripe: Stripe, base: Stripe.Checkout.SessionCreateParams) {
  const params: Stripe.Checkout.SessionCreateParams = { ...base, metadata: { ...base.metadata, ...visitorMetadata() } }
  try {
    return await stripe.checkout.sessions.create(params, managedPaymentsRequestOptions())
  } catch (e) {
    const plain = plainLines(params)
    if (JSON.stringify(plain) === JSON.stringify(params)) throw e
    console.warn('[stripe] session extras refused, retrying plain:', (e as Error)?.message)
    return await stripe.checkout.sessions.create(plain, managedPaymentsRequestOptions())
  }
}

// Pictures and words for the lines on the Stripe page (what the buyer is paying for).
const API_PUBLIC = (process.env.API_PUBLIC_URL || 'https://api.carestreamai.com').replace(/\/$/, '')
const SITE_PUBLIC = 'https://www.carestreamai.com'
const slugOf = (s: string) => s.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
async function courseImage(slug: string): Promise<string[]> {
  try {
    const topics = await (prisma as any).trainingTopic.findMany({ where: { tenant_id: null, is_active: true }, select: { id: true, title: true, shop_module_id: true } })
    const t = (topics as any[]).find(x => slugOf(x.title) === slug)
    if (!t) return []
    const m = await (prisma as any).trainingModule.findFirst({
      where: t.shop_module_id ? { id: t.shop_module_id } : { tenant_id: null, tier: 'prebuilt', topic_id: t.id, illustration_key: { not: null } },
      select: { illustration_key: true },
    })
    const file = String(m?.illustration_key ?? '').split('/').pop()
    return file ? [`${API_PUBLIC}/public/training/image/${file}`] : []
  } catch { return [] }
}

/** Stripe line items for paid add-ons (team set-up, priority delivery). */
function addonLines(keys: AddonKey[] | undefined): Stripe.Checkout.SessionCreateParams.LineItem[] {
  return (keys ?? []).map(k => ({
    quantity: 1,
    price_data: { currency: 'gbp', unit_amount: ADDONS[k].pence, product_data: { name: ADDONS[k].name, tax_code: PLAN_TAX_CODE } },
  }))
}

/** A page on our own site to come back to from Stripe's back arrow: the course or policy page (or its
 *  /cart) the buyer was on. Anything else falls back to the default for that checkout. */
export function safeReturnPath(raw: unknown): string | undefined {
  const p = typeof raw === 'string' ? raw.trim() : ''
  return /^\/(staff-training|care-policies|buy|basket)(\/[a-z0-9-]+)*\/?$/.test(p) && p.length <= 200 ? p : undefined
}

export interface TrainingCheckoutInput {
  /** Where Stripe's back arrow returns to (safeReturnPath). */
  returnPath?: string
  addons?: AddonKey[]
  /** An offer held on a personal link (email capture lock-in). */
  lock?: string
  /** A post-purchase offer: this percentage off each licence (any live free-licence offer still applies). */
  forcePct?: number
  attribution?: Attribution | null
  moduleSlug: string
  moduleName: string
  quantity: number
  email: string
  orgName: string
}

// Hosted one-off Checkout for N training licences. Provisioning happens on return and from the
// checkout.session.completed webhook, whichever comes first (reconcileTrainingCheckout).
export async function createTrainingCheckoutSession(input: TrainingCheckoutInput): Promise<string> {
  const stripe = getStripe()
  const qty = Math.max(1, Math.min(500, Math.floor(input.quantity || 1)))
  // A live offer from the calendar: free licences (provisioned on reconcile from `free`) or a
  // percentage off, charged as a one-off price on the same product.
  const deal = licenceDeal(await offersWithLock(input.lock), input.moduleSlug, qty)
  if (input.forcePct) deal.pct = Math.max(deal.pct, Math.min(90, Math.floor(input.forcePct)))
  // The team (volume) discount on the paid licences, as in the basket checkout: an offer's
  // percentage replaces it only when bigger, and an offer's free licences come on top.
  const teamPct = trainingDiscountPct(qty)
  const pct = Math.max(deal.pct, teamPct)
  const unit = pct ? Math.round(TRAINING_LICENCE_PENCE * (1 - pct / 100)) : TRAINING_LICENCE_PENCE
  const team = teamPct > deal.pct ? `Team price: ${teamPct}% off for ${qty} licences. ` : ''
  const total = qty + deal.free
  const line: Stripe.Checkout.SessionCreateParams.LineItem = {
    quantity: qty,
    price_data: {
      currency: 'gbp', unit_amount: unit,
      product_data: {
        name: `${input.moduleName} training licence`.slice(0, 250),
        description: (deal.free
          ? `${total} licences: ${qty} paid + ${deal.free} free with the ${deal.offer?.label ?? 'offer'}. `
          : `${qty} ${qty === 1 ? 'licence' : 'licences'}, one per member of staff. `)
          + team
          + 'Each lasts 12 months, with a certificate on completion. Any licence not started is refunded in full within 14 days.',
        images: await courseImage(input.moduleSlug),
        tax_code: PLAN_TAX_CODE,
      },
    },
  }
  const params: Stripe.Checkout.SessionCreateParams = {
    mode:         'payment',
    line_items:   [line, ...addonLines(input.addons)],
    customer_email: input.email,
    metadata: {
      ...attributionMeta(input.attribution),
      kind:        'training_licence',
      ...(deal.offer || input.forcePct ? { offer: input.forcePct ? 'post-purchase' : deal.offer!.key, unit: String(unit) } : {}),
      ...(input.forcePct ? { post_purchase: '1' } : {}),
      ...(input.addons?.length ? { addons: input.addons.join(',') } : {}),
      ...(deal.free ? { free: String(deal.free) } : {}),
      module_slug: input.moduleSlug,
      module_name: input.moduleName.slice(0, 250),
      quantity:    String(qty),
      org_name:    input.orgName.slice(0, 250),
      email:       input.email,
    },
    billing_address_collection: 'required',
    success_url: `${webUrl()}/buy/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url:  `${webUrl()}${input.returnPath ?? `/staff-training/${input.moduleSlug}`}?buy=cancelled`,
  }
  if (managedPaymentsEnabled()) (params as any).managed_payments = { enabled: true }
  const session = await createSessionWithOfferNote(stripe, params)
  if (!session.url) throw new Error('Stripe did not return a checkout URL')
  return session.url
}

// ─── Basket checkout (multiple modules in one order) ──────────────────────────
// Volume discount is applied to the TOTAL number of licences in the order (mixed
// courses count together), as a computed unit price. Highest qualifying tier wins.
const TRAINING_DISCOUNT_TIERS = [
  { min: 100, pct: 40 }, { min: 50, pct: 30 }, { min: 20, pct: 20 }, { min: 10, pct: 10 },
]
export function trainingDiscountPct(totalQty: number): number {
  for (const t of TRAINING_DISCOUNT_TIERS) if (totalQty >= t.min) return t.pct
  return 0
}

export interface TrainingBasketItem { moduleSlug: string; moduleName: string; quantity: number }
export interface TrainingBasketCheckoutInput {
  addons?: AddonKey[]
  lock?: string
  attribution?: Attribution | null
  items: TrainingBasketItem[]
  /** CPD course bundles (lib bundle-rules): each a line of `learners`, priced best price wins. */
  bundles?: { key: BundleKey; learners: number }[]
  email: string
  orgName: string
  // In-console purchase by an existing, signed-in tenant: licences attach straight to
  // this tenant on reconcile (no account provisioning, no sign-in emails) and Stripe
  // returns the buyer to the console rather than the public success page.
  tenantId?: string
  successPath?: string
  cancelPath?: string
}

// Hosted one-off Checkout for a basket of training licences across several modules.
// One line item at the discounted unit price × total licences; the per-module
// breakdown travels in metadata and is provisioned on return (reconcile).
export async function createTrainingBasketCheckoutSession(input: TrainingBasketCheckoutInput): Promise<string> {
  const productId = await trainingProductId()
  const stripe = getStripe()

  const items = input.items
    .map(i => ({ ...i, quantity: Math.max(1, Math.min(500, Math.floor(i.quantity || 1))) }))
    .filter(i => i.moduleSlug)
    .slice(0, 25)
  const bundleReq = (input.bundles ?? [])
    .filter(b => b && BUNDLES[b.key])
    .map(b => ({ key: b.key, learners: Math.max(1, Math.min(500, Math.floor(b.learners || 1))) }))
    .slice(0, 2)
  if (!items.length && !bundleReq.length) throw new Error('Basket is empty')

  const totalQty = items.reduce((s, i) => s + i.quantity, 0)
  const pct = trainingDiscountPct(totalQty)
  const unit = Math.round(TRAINING_LICENCE_PENCE * (1 - pct / 100))
  // A live offer per course: free licences (not charged, not counted towards the volume tier;
  // provisioned on reconcile from `f`), or a percentage off that replaces the volume discount
  // when it is bigger (its unit price travels as `u`).
  const offers = await offersWithLock(input.lock)
  // Bundles: their own line each, at the best price for that many learners (bundle-rules.ts).
  // Recorded as key:learners:perLearner, so reconcile gives every learner each bundled course.
  const bundleLines = bundleReq.map(b => ({ ...b, q: bundleQuote(offers, b.key, b.learners, TRAINING_LICENCE_PENCE) }))
  const deals = items.map(i => {
    const d = licenceDeal(offers, i.moduleSlug, i.quantity)
    return { ...d, unit: d.pct > pct ? Math.round(TRAINING_LICENCE_PENCE * (1 - d.pct / 100)) : unit }
  })
  const offerKey = deals.find(d => d.offer && (d.free || d.unit !== unit))?.offer?.key
  const byUnit = new Map<number, number>()
  items.forEach((i, n) => byUnit.set(deals[n].unit, (byUnit.get(deals[n].unit) ?? 0) + i.quantity))

  const params: Stripe.Checkout.SessionCreateParams = {
    mode:       'payment',
    line_items: [
      ...[...byUnit].map(([amount, quantity]) => ({ price_data: { currency: 'gbp', product: productId, unit_amount: amount }, quantity })),
      ...bundleLines.map(b => ({
        price_data: { currency: 'gbp', unit_amount: b.q.perLearner,
                      product_data: { name: `${BUNDLES[b.key].name} (${BUNDLES[b.key].slugs.length} CPD courses), per learner`, tax_code: PLAN_TAX_CODE } },
        quantity: b.learners,
      })),
      ...addonLines(input.addons),
    ],
    customer_email: input.email,
    metadata: {
      ...attributionMeta(input.attribution),
      kind:         'training_basket',
      basket:       JSON.stringify(items.map((i, n) => ({
        s: i.moduleSlug, q: i.quantity,
        ...(deals[n].free ? { f: deals[n].free } : {}),
        ...(deals[n].unit !== unit ? { u: deals[n].unit } : {}),
      }))).slice(0, 480),
      ...(bundleLines.length ? { bundles: bundleLines.map(b => `${b.key}:${b.learners}:${b.q.perLearner}`).join(',') } : {}),
      total_qty:    String(totalQty),
      discount_pct: String(pct),
      // The offer behind any free licences or offer price, so Funnel Insights can credit the sale to it.
      ...(offerKey ? { offer: offerKey } : {}),
      ...(input.addons?.length ? { addons: input.addons.join(',') } : {}),
      org_name:     input.orgName.slice(0, 250),
      email:        input.email,
      ...(input.tenantId ? { tenant_id: input.tenantId } : {}),
    },
    billing_address_collection: 'required',
    success_url: `${webUrl()}${input.successPath ?? '/buy/success?session_id={CHECKOUT_SESSION_ID}'}`,
    cancel_url:  `${webUrl()}${input.cancelPath ?? '/basket?buy=cancelled'}`,
  }
  if (managedPaymentsEnabled()) (params as any).managed_payments = { enabled: true }
  const session = await createSessionWithOfferNote(stripe, params)
  if (!session.url) throw new Error('Stripe did not return a checkout URL')
  return session.url
}

export interface TrainingCheckoutResult {
  paid:         boolean
  paymentId:    string | null
  email:        string | null
  customerName: string | null
  metadata:     Record<string, string>
  /** What was actually charged, after any discount. Reported to Google Ads as the conversion value. */
  amountTotalPence: number
}

// Retrieve a training Checkout session to verify payment + read its metadata
// (used by reconcile-on-return provisioning).
export async function retrieveTrainingCheckoutSession(sessionId: string): Promise<TrainingCheckoutResult | null> {
  const stripe = getStripe()
  const session = await stripe.checkout.sessions.retrieve(sessionId, managedPaymentsRequestOptions())
  if (!session) return null
  const paymentId = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : (session.payment_intent?.id ?? session.id)
  return {
    paid:         session.payment_status === 'paid',
    paymentId,
    email:        session.customer_details?.email ?? session.customer_email ?? null,
    customerName: session.customer_details?.name ?? null,
    metadata:     (session.metadata ?? {}) as Record<string, string>,
    amountTotalPence: session.amount_total ?? 0,
  }
}

// Best-effort Stripe receipt URL for a one-off training payment, from the
// PaymentIntent's latest charge. Returns null if unavailable (never throws), so
// the Billing "your purchases" view degrades gracefully.
export async function getTrainingReceiptUrl(paymentIntentId: string | null): Promise<string | null> {
  if (!paymentIntentId || !paymentIntentId.startsWith('pi_')) return null
  try {
    const stripe = getStripe()
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge'] }, managedPaymentsRequestOptions())
    const charge = pi.latest_charge as Stripe.Charge | null
    return charge?.receipt_url ?? null
  } catch {
    return null
  }
}

// ─── Policy purchases ─────────────────────────────────────────────────────────
//
// A client buying a policy we write for them, at the policy shop's price for each. Deliberately the same
// shape as the training licence flow above, which is the one-off path already proven in
// production: hosted Checkout in payment mode, reconciled when the buyer returns, idempotent
// on the Stripe payment id. Nothing new is invented about taking money.
//
// Two differences from training, both on purpose.
//
// invoice_creation is enabled. A training purchase shows a receipt; a care home buying a
// compliance document needs an invoice for their own records, and their /billing page already
// lists invoices straight from Stripe. Turning this on means the invoice appears there with
// no local invoice table and no second source of truth.
//
// Fulfilment does not happen here. A licence exists the moment it is paid for; a policy has
// to be written and read by a person before the client sees it. Reconcile records the
// purchase as paid and the work starts from there.

// Policies are priced from the policy shop catalogue (see routes/policy-purchases.ts), so a
// subscriber on /gaps pays what a shop buyer pays for the same policy. The old flat POLICY_PENCE
// setting is deliberately no longer read: it was left at 100 after a smoke test, and honouring it
// would have kept every policy at £1.


// ── Policy shop checkout ──────────────────────────────────────────────────────
// The standalone shop: someone with no CareStream account buying policies or a pack
// from /care-policies.
//
// DELIBERATELY NOT a Stripe product catalogue. Prices live in policy_products and
// policy_bundles, and are passed per checkout as inline price_data, so the database
// stays the only place a price is defined and changing one is a single update. The
// alternative — 71 mirrored Stripe products — is two sources of truth and silent drift
// the day they disagree.
//
// The browser sends SLUGS ONLY. Every amount is looked up here. A posted price, or a
// quantity chosen to imply one, is ignored: on a live key that distinction is real money.

export type ShopItem = { kind: 'policy' | 'bundle'; key: string }

export interface ShopCheckoutResult {
  paid: boolean
  paymentId: string
  email: string | null
  /** Billing name Stripe collected. Better than guessing from the email prefix. */
  name: string | null
  /** The Stripe customer the invoice was raised against. Without saving this on the
   *  tenant, /billing has nothing to list invoices for and the purchase looks unpaid. */
  customerId: string | null
  amountTotalPence: number
  items: ShopItem[]
  /** Policy slugs that were free under an offer (recorded at £0). */
  freeKeys: string[]
  /** The offer those were free under, for reporting. */
  offerKey: string | null
  metadata: Record<string, string>
  /** What each item cost after an offer, aligned with items; null when no offer applied. */
  prices: number[] | null
}

/** Resolve what the buyer actually gets charged, from the catalogue, never from input. */
async function priceShopItems(items: ShopItem[]): Promise<Array<{
  item: ShopItem; name: string; pence: number
}>> {
  const policySlugs = items.filter(i => i.kind === 'policy').map(i => i.key)
  const bundleKeys  = items.filter(i => i.kind === 'bundle').map(i => i.key)

  const [products, bundles] = await Promise.all([
    policySlugs.length
      ? (prisma as any).policyProduct.findMany({
          where: { slug: { in: policySlugs }, active: true },
          select: { slug: true, title: true, price_pence: true },
        })
      : [],
    bundleKeys.length
      ? (prisma as any).policyBundle.findMany({
          where: { key: { in: bundleKeys }, active: true },
          select: { key: true, title: true, price_pence: true },
        })
      : [],
  ])

  const byPolicy = new Map<string, any>((products as any[]).map(p => [p.slug, p]))
  const byBundle = new Map<string, any>((bundles as any[]).map(b => [b.key, b]))

  const priced: Array<{ item: ShopItem; name: string; pence: number }> = []
  for (const item of items) {
    const row = item.kind === 'policy' ? byPolicy.get(item.key) : byBundle.get(item.key)
    // An unknown or inactive key is refused rather than skipped: quietly dropping it
    // would charge for a basket that is not the one the buyer agreed to.
    if (!row) throw new Error(`Unknown or unavailable item: ${item.kind} ${item.key}`)
    priced.push({ item, name: row.title, pence: row.price_pence })
  }
  return priced
}

export async function createShopCheckoutSession(input: {
  /** Where Stripe's back arrow returns to (safeReturnPath). */
  returnPath?: string
  attribution?: Attribution | null
  lock?: string
  addons?: AddonKey[]
  /** A post-purchase offer: this percentage off each individual policy; no other offer applies. */
  forcePct?: number
  email: string
  items: ShopItem[]
  /** From the checkout page's details form, kept on the session for whoever fulfils it. */
  orgName?: string
  buyerName?: string
}): Promise<{ url: string; totalPence: number }> {
  const items = input.items.slice(0, 30)
  if (!items.length) throw new Error('Nothing to buy')
  const allPriced = await priceShopItems(items)
  // A live offer from the calendar. Free policies get no Stripe line of their own (a £0 line is
  // not guaranteed and managed payments will not show a note); they are named on the first paid
  // line instead, so the buyer sees them on the payment page and the invoice. They travel last
  // in the metadata, counted by `free`, and `pp` carries what each item cost after the offer so
  // reconcile records exactly what was charged.
  const offers = await offersWithLock(input.lock)
  const packMembers: Record<string, string[]> = {}
  for (const o of offers.filter(o => o.kind === 'pack_bonus')) {
    const pack = String(o.params.pack || '')
    if (!allPriced.some(p => p.item.kind === 'bundle' && p.item.key === pack)) continue
    const members = await (prisma as any).policyProduct.findMany({ where: { bundle_keys: { has: pack }, active: true }, select: { slug: true } })
    packMembers[pack] = (members as any[]).map(m => m.slug)
  }
  const pct = input.forcePct ? Math.min(90, Math.floor(input.forcePct)) : 0
  const deal = pct
    ? { offer: null, pence: allPriced.map(p => (p.item.kind === 'policy' ? Math.round(p.pence * (1 - pct / 100)) : p.pence)), free: new Set<number>(), gift: null as string | null }
    : policyDeal(offers, allPriced.map(p => ({ kind: p.item.kind, key: p.item.key, pence: p.pence })), packMembers)
  if (deal.gift) {
    const gift = await priceShopItems([{ kind: 'policy', key: deal.gift }]).catch(() => [])
    if (gift[0]) { allPriced.push(gift[0]); deal.pence.push(0); deal.free.add(allPriced.length - 1) }
  }
  const order = [...allPriced.keys()].filter(n => !deal.free.has(n)).concat([...deal.free].sort((a, b) => a - b))
  const paidCount = allPriced.length - deal.free.size
  const priced = order.map(n => allPriced[n])
  const freeNames = [...deal.free].sort((a, b) => a - b).map(n => allPriced[n].name)
  const lineName = (n: number) => n === order[0] && freeNames.length
    ? `${allPriced[n].name} + ${freeNames.join(' + ')} (free, ${deal.offer?.label ?? 'offer'})`.slice(0, 250)
    : allPriced[n].name
  const totalPence = order.slice(0, paidCount).reduce((t, n) => t + deal.pence[n], 0) + (input.addons ?? []).reduce((t, k) => t + ADDONS[k].pence, 0)
  if (totalPence < 50) throw new Error('Basket total is below the minimum Stripe will charge')

  const stripe = getStripe()
  const opts = managedPaymentsRequestOptions()

  // If this email already has an account with a Stripe customer, bill that customer
  // rather than letting Stripe mint another guest. Otherwise each purchase raises its
  // invoice against a different customer and /billing — which lists invoices for
  // tenant.stripe_customer_id — shows none of them.
  let existingCustomer: string | null = null
  try {
    const user = await (prisma as any).user.findUnique({
      where:  { email: input.email.toLowerCase() },
      select: { tenant: { select: { stripe_customer_id: true } } },
    })
    existingCustomer = user?.tenant?.stripe_customer_id ?? null
  } catch { /* a new buyer simply has none */ }

  const params: Stripe.Checkout.SessionCreateParams = {
    mode: 'payment',
    line_items: [...order.slice(0, paidCount).map(n => ({
      quantity: 1,
      price_data: {
        currency: 'gbp',
        unit_amount: deal.pence[n],
        product_data: {
          name: lineName(n),
          description: allPriced[n].item.kind === 'bundle'
            ? 'Every policy in the pack, written for your service, read by a person and kept up to date.'
            : 'Written for your service and read by a person before it carries your name. Delivered within 2 working days of your answers, first year of updates included.',
          ...(allPriced[n].item.kind === 'policy' ? { images: [`${SITE_PUBLIC}/images/care-policies/${allPriced[n].item.key}/1.webp`] } : {}),
          tax_code: PLAN_TAX_CODE,
        },
      },
    })), ...addonLines(input.addons)],
    ...(existingCustomer ? { customer: existingCustomer } : { customer_email: input.email }),
    metadata: {
      ...attributionMeta(input.attribution),
      kind: 'policy_shop',
      // Keys only. A 65-policy pack would blow Stripe's 500-character metadata limit
      // if expanded, and the expansion belongs to the catalogue anyway — reconcile
      // reads the pack's contents from the database rather than from this string.
      items: JSON.stringify(priced.map(p => `${p.item.kind === 'bundle' ? 'b' : 'p'}:${p.item.key}`)).slice(0, 500),
      ...(deal.offer || pct ? { offer: pct ? 'post-purchase' : deal.offer!.key, pp: JSON.stringify(order.map(n => deal.pence[n])).slice(0, 500) } : {}),
      ...(pct ? { post_purchase: '1' } : {}),
      ...(input.addons?.length ? { addons: input.addons.join(',') } : {}),
      ...(deal.free.size ? { free: String(deal.free.size) } : {}),
      ...(input.orgName ? { org_name: input.orgName.slice(0, 200) } : {}),
      ...(input.buyerName ? { buyer_name: input.buyerName.slice(0, 200) } : {}),
    },
    billing_address_collection: 'required',
    invoice_creation: { enabled: true },
    success_url: `${webUrl()}/care-policies/thank-you?session={CHECKOUT_SESSION_ID}`,
    cancel_url:  `${webUrl()}${input.returnPath ?? '/care-policies'}`,
  }
  if (managedPaymentsEnabled()) (params as any).managed_payments = { enabled: true }

  void opts
  const session = await createSessionWithOfferNote(stripe, params)
  if (!session.url) throw new Error('Stripe did not return a checkout URL')
  return { url: session.url, totalPence }
}

export async function retrieveShopCheckoutSession(sessionId: string): Promise<ShopCheckoutResult | null> {
  const stripe = getStripe()
  const session = await stripe.checkout.sessions.retrieve(sessionId, managedPaymentsRequestOptions())
  if (!session) return null
  const md = (session.metadata ?? {}) as Record<string, string>
  if (md.kind !== 'policy_shop') return null

  let items: ShopItem[] = []
  try {
    items = (JSON.parse(md.items ?? '[]') as string[]).map(raw => {
      const [prefix, ...rest] = raw.split(':')
      return { kind: prefix === 'b' ? 'bundle' : 'policy', key: rest.join(':') } as ShopItem
    })
  } catch { items = [] }
  // The last `free` items were free under an offer (createShopCheckoutSession orders them last).
  const freeCount = Math.max(0, Math.min(items.length, parseInt(md.free || '0', 10) || 0))
  const freeKeys = items.slice(items.length - freeCount).filter(i => i.kind === 'policy').map(i => i.key)

  return {
    freeKeys,
    offerKey: md.offer || null,
    metadata: md,
    prices: (() => { try { const v = JSON.parse(md.pp || 'null'); return Array.isArray(v) && v.length === items.length ? v.map(Number) : null } catch { return null } })(),
    paid: session.payment_status === 'paid',
    paymentId: typeof session.payment_intent === 'string'
      ? session.payment_intent
      : (session.payment_intent?.id ?? session.id),
    email: session.customer_details?.email ?? session.customer_email ?? null,
    name: session.customer_details?.name ?? null,
    customerId: typeof session.customer === 'string' ? session.customer : (session.customer?.id ?? null),
    amountTotalPence: session.amount_total ?? 0,
    items,
  }
}

export interface PolicyCheckoutInput {
  tenantId: string
  email: string
  /** Titles being bought, in the order shown to the buyer. */
  titles: string[]
  /** Regulation keys per title, so the writer knows what each document must answer. */
  referenceKeysByTitle: Record<string, string[]>
  /** What each title costs, in pence: the policy shop's price for that policy. */
  pricesByTitle: Record<string, number>
}

// The tenant's Stripe customer, created and saved if they do not have one yet.
//
// This matters for invoices, not for taking the money. Passing customer_email alone makes
// Stripe create a fresh guest customer per checkout, and the invoice is raised against that
// guest. The billing page lists invoices for tenant.stripe_customer_id, so a real invoice
// existed but was invisible: different customer.
//
// A tenant on a subscription already has one. A comped or internal account like CS-1001 does
// not, which is exactly the case the first live test hit.
export async function ensureTenantCustomer(tenantId: string, email: string): Promise<string | null> {
  const tenant = await (prisma as any).tenant.findUnique({
    where: { id: tenantId },
    select: { stripe_customer_id: true, name: true },
  })
  if (!tenant) return null
  if (tenant.stripe_customer_id) return tenant.stripe_customer_id
  try {
    const customer = await getStripe().customers.create(
      { email, name: tenant.name, metadata: { tenant_id: tenantId } },
      managedPaymentsRequestOptions(),
    )
    await (prisma as any).tenant.update({
      where: { id: tenantId },
      data:  { stripe_customer_id: customer.id },
    })
    return customer.id
  } catch {
    // Never block a sale on this. Worst case the invoice lands on a guest customer, which is
    // what happened before, and the purchase itself is unaffected.
    return null
  }
}

export async function createPolicyCheckoutSession(input: PolicyCheckoutInput): Promise<string> {
  const stripe = getStripe()
  const customerId = await ensureTenantCustomer(input.tenantId, input.email)
  const titles = input.titles.map(t => t.trim()).filter(Boolean).slice(0, 25)
  if (!titles.length) throw new Error('No policies selected')
  // Each policy at its own price, the same as the policy shop charges for it, and named on
  // the invoice. A missing price is refused rather than guessed.
  const prices = titles.map(t => input.pricesByTitle[t])
  if (prices.some(p => !Number.isInteger(p) || p < 50)) throw new Error('A policy has no price')

  const params: Stripe.Checkout.SessionCreateParams = {
    mode:       'payment',
    line_items: titles.map((t, i) => ({
      quantity: 1,
      price_data: { currency: 'gbp', unit_amount: prices[i], product_data: { name: t, tax_code: PLAN_TAX_CODE } },
    })),
    // Stripe rejects customer and customer_email together, so it is one or the other.
    ...(customerId ? { customer: customerId } : { customer_email: input.email }),
    metadata: {
      kind:      'policy',
      tenant_id: input.tenantId,
      // Titles travel on the session so reconcile can record exactly what was bought without
      // trusting anything the browser sends back. Stripe caps a metadata value at 500 chars.
      titles:    JSON.stringify(titles).slice(0, 500),
      refs:      JSON.stringify(input.referenceKeysByTitle).slice(0, 500),
      // Aligned with titles, so reconcile records what was actually charged for each.
      prices:    JSON.stringify(prices).slice(0, 500),
    },
    billing_address_collection: 'required',
    // The client gets a real Stripe invoice, which their /billing page already lists.
    invoice_creation: { enabled: true },
    success_url: `${webUrl()}/gaps?policy_purchase={CHECKOUT_SESSION_ID}`,
    cancel_url:  `${webUrl()}/gaps?policy_purchase=cancelled`,
  }
  if (managedPaymentsEnabled()) (params as any).managed_payments = { enabled: true }
  const session = await createSessionWithOfferNote(stripe, params)
  if (!session.url) throw new Error('Stripe did not return a checkout URL')
  return session.url
}

export interface PolicyCheckoutResult {
  paid: boolean
  paymentId: string
  tenantId: string | null
  titles: string[]
  referenceKeysByTitle: Record<string, string[]>
  /** Pence charged per title; empty for sessions created before per-policy pricing. */
  pricesByTitle: Record<string, number>
}

/** Read back a policy Checkout session to verify payment and recover what was bought. */
export async function retrievePolicyCheckoutSession(sessionId: string): Promise<PolicyCheckoutResult | null> {
  const stripe = getStripe()
  const session = await stripe.checkout.sessions.retrieve(sessionId, managedPaymentsRequestOptions())
  if (!session) return null
  const md = (session.metadata ?? {}) as Record<string, string>
  if (md.kind !== 'policy') return null
  const paymentId = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : (session.payment_intent?.id ?? session.id)
  const parse = <T,>(raw: string | undefined, fallback: T): T => {
    try { return raw ? JSON.parse(raw) as T : fallback } catch { return fallback }
  }
  return {
    paid:      session.payment_status === 'paid',
    paymentId,
    tenantId:  md.tenant_id ?? null,
    titles:    parse<string[]>(md.titles, []),
    referenceKeysByTitle: parse<Record<string, string[]>>(md.refs, {}),
    pricesByTitle: (() => {
      const t = parse<string[]>(md.titles, [])
      const p = parse<number[]>(md.prices, [])
      return Object.fromEntries(t.map((title, i) => [title, p[i]]).filter(([, v]) => Number.isInteger(v)))
    })(),
  }
}

// ─── Cancel ───────────────────────────────────────────────────────────────────
// Cancel a tenant's Stripe subscription immediately and mark the tenant cancelled.
// Used for in-app cancellation and for cleaning up test accounts before deletion.
export async function cancelTenantSubscription(tenantId: string, opts: { downgrade?: boolean } = {}): Promise<boolean> {
  const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { stripe_subscription_id: true } })
  if (!tenant?.stripe_subscription_id) return false
  await getStripe().subscriptions.cancel(String(tenant.stripe_subscription_id)).catch((e: any) => {
    // Already cancelled or gone — fine to proceed.
    console.warn('[stripe] cancel subscription:', e?.message)
  })
  // A cancelled paid tenant falls back to the Free plan (when the free tier is switched on) rather
  // than being locked out. Account closure passes downgrade:false and closes the account itself.
  if (opts.downgrade !== false && (await downgradeToFree(tenantId))) return true
  await (prisma as any).tenant.update({ where: { id: tenantId }, data: { subscription_status: 'cancelled' } })
  return true
}

// ─── Reconcile (source of truth = Stripe) ─────────────────────────────────────
// Pulls a tenant's current subscription straight from Stripe and writes it onto
// the tenant. This is the primary way the billing gate releases after checkout —
// we do NOT rely on the webhook arriving (it can be delayed or misconfigured).
// Finds the customer by stored id, else by the admin's email, matching on the
// subscription's tenant_id metadata. Returns true if a subscription was synced.
export async function reconcileTenantBilling(tenantId: string): Promise<boolean> {
  const stripe = getStripe()
  const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { id: true, stripe_customer_id: true } })
  if (!tenant) return false

  let customerId: string | null = tenant.stripe_customer_id ?? null
  if (!customerId) {
    const admin = await (prisma as any).user.findFirst({
      where: { tenant_id: tenantId, role: 'admin', is_active: true },
      orderBy: { created_at: 'asc' }, select: { email: true },
    })
    if (admin?.email) {
      const customers = await stripe.customers.list({ email: admin.email, limit: 10 })
      for (const c of customers.data) {
        const subs = await stripe.subscriptions.list({ customer: c.id, status: 'all', limit: 10 })
        if (subs.data.some(s => s.metadata?.tenant_id === tenantId)) { customerId = c.id; break }
      }
      if (!customerId && customers.data.length === 1) customerId = customers.data[0].id
    }
  }
  if (!customerId) return false

  const subs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 10 })
  const sub = subs.data.find(s => s.metadata?.tenant_id === tenantId) ?? subs.data[0]
  if (!sub) {
    await (prisma as any).tenant.update({ where: { id: tenantId }, data: { stripe_customer_id: customerId } })
    return false
  }

  await (prisma as any).tenant.update({
    where: { id: tenantId },
    data: {
      stripe_customer_id:     customerId,
      stripe_subscription_id: sub.id,
      subscription_status:    mapStatus(sub.status),
      trial_ends_at:          sub.trial_end ? new Date(sub.trial_end * 1000) : null,
      ...(sub.metadata?.plan_id ? { plan_id: sub.metadata.plan_id } : {}),
    },
  })
  if (['active', 'trialing', 'past_due'].includes(sub.status)) await liftFreeLimits(tenantId)
  console.log(`[stripe] reconciled tenant=${tenantId} customer=${customerId} sub=${sub.id} status=${sub.status}`)
  return true
}

// ─── Customer Portal ──────────────────────────────────────────────────────────
export async function createPortalSession(stripeCustomerId: string): Promise<string> {
  const session = await getStripe().billingPortal.sessions.create({
    customer:   stripeCustomerId,
    return_url: `${webUrl()}/billing`,
  })
  return session.url
}

// ─── Live billing summary (Stripe subscription fields) ────────────────────────
export interface StripeSubInfo {
  next_billing_date:    string | null
  current_period_start: string | null
  current_period_end:   string | null
  billing_interval:     string | null
  cancel_at_period_end: boolean
}

export async function getSubscriptionInfo(tenant: { stripe_customer_id: string | null; stripe_subscription_id: string | null }): Promise<StripeSubInfo | null> {
  if (!tenant.stripe_customer_id) return null
  const stripe = getStripe()
  try {
    let sub: Stripe.Subscription | null = null
    if (tenant.stripe_subscription_id) {
      sub = await stripe.subscriptions.retrieve(tenant.stripe_subscription_id).catch(() => null)
    }
    if (!sub) {
      const list = await stripe.subscriptions.list({ customer: tenant.stripe_customer_id, status: 'all', limit: 1 })
      sub = list.data[0] ?? null
    }
    if (!sub) return null
    const interval = sub.items.data[0]?.price?.recurring?.interval ?? null
    const iso = (n: number | null | undefined) => (n ? new Date(n * 1000).toISOString() : null)
    return {
      // Newer Stripe API versions (every account created since) carry the billing period on the subscription item.
      next_billing_date:    iso((sub as any).current_period_end   ?? (sub as any).items?.data?.[0]?.current_period_end),
      current_period_start: iso((sub as any).current_period_start ?? (sub as any).items?.data?.[0]?.current_period_start),
      current_period_end:   iso((sub as any).current_period_end   ?? (sub as any).items?.data?.[0]?.current_period_end),
      billing_interval:     interval,
      cancel_at_period_end: !!sub.cancel_at_period_end,
    }
  } catch (e: any) {
    console.error('[stripe] getSubscriptionInfo error:', e?.message)
    return null
  }
}

// ─── Invoices ─────────────────────────────────────────────────────────────────
export async function listInvoices(stripeCustomerId: string) {
  const stripe = getStripe()
  const res = await stripe.invoices.list({ customer: stripeCustomerId, limit: 24 })
  return res.data
    .filter(inv => inv.status !== 'draft')
    .map(inv => ({
      id:           inv.id,
      date:         new Date(inv.created * 1000).toISOString(),
      description:  inv.lines.data[0]?.description ?? 'CareStreamAI subscription',
      amount_pence: inv.amount_paid || inv.amount_due,
      status:       inv.status ?? 'open',
      pdf_url:      inv.invoice_pdf ?? null,
      hosted_url:   inv.hosted_invoice_url ?? null,
    }))
}

// ─── Webhook handler ──────────────────────────────────────────────────────────
// Subscribe these events on the live endpoint:
//   checkout.session.completed, customer.subscription.created/updated/deleted,
//   invoice.paid, invoice.payment_failed
export async function handleWebhook(payload: Buffer, signature: string): Promise<void> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secret) throw new Error('STRIPE_WEBHOOK_SECRET is not configured')

  const event = getStripe().webhooks.constructEvent(payload, signature, secret)

  switch (event.type) {
    case 'checkout.session.completed': {
      const session = event.data.object as Stripe.Checkout.Session
      const tenantId = session.metadata?.tenant_id || session.client_reference_id || undefined
      // A shop order paid: close the buyer's saved basket so no recovery email follows, even if
      // they never come back to the thank-you page. Lazy import: the recovery service imports this file.
      const shopKind = session.metadata?.kind
      if (session.payment_status === 'paid' && ['training_licence', 'training_basket', 'policy_shop'].includes(String(shopKind))) {
        const { markBasketPaid } = await import('../shop/basket-recovery')
        await markBasketPaid(session.customer_details?.email ?? session.customer_email, shopKind === 'policy_shop' ? 'policies' : 'training', { products: [], valuePence: session.amount_total ?? 0 })
      }
      // A training purchase is provisioned here too, not only when the buyer's browser reaches the
      // return page: a buyer who closes the tab after paying still gets their account and
      // licences. The same code as the return page, claimed per payment, so it runs once.
      if (session.payment_status === 'paid' && ['training_licence', 'training_basket'].includes(String(shopKind))) {
        const { reconcileTrainingCheckout } = await import('../../routes/training-public')
        const r = await reconcileTrainingCheckout(session.id)
        console.log(`[stripe] training checkout ${session.id}: ${r.status} ${JSON.stringify(r.body?.data ?? r.body).slice(0, 160)}`)
      }
      if (tenantId && session.subscription) {
        // Use the subscription's real status (trialing → trialling) rather than
        // assuming 'active' — a card-up-front trial completes as 'trialing'.
        const sub = await getStripe().subscriptions.retrieve(String(session.subscription)).catch(() => null)
        await (prisma as any).tenant.update({
          where: { id: tenantId },
          data: {
            ...(session.customer ? { stripe_customer_id: String(session.customer) } : {}),
            stripe_subscription_id: String(session.subscription),
            subscription_status:    sub ? mapStatus(sub.status) : 'trialling',
            ...(sub?.trial_end ? { trial_ends_at: new Date(sub.trial_end * 1000) } : {}),
            ...(session.metadata?.plan_id ? { plan_id: session.metadata.plan_id } : {}),
          },
        })
        if (sub && ['active', 'trialing', 'past_due'].includes(sub.status)) await liftFreeLimits(tenantId)
        console.log(`[stripe] checkout.session.completed: tenant=${tenantId} status=${sub?.status}`)
        if (sub?.status === 'trialing') await tellOptinBoxAdmin('trial-started', tenantId)
      } else if (tenantId) {
        await reconcileTenantBilling(tenantId).catch(() => {})
      }
      break
    }

    case 'customer.subscription.created':
    case 'customer.subscription.updated': {
      const sub = event.data.object as Stripe.Subscription
      const tenantId = sub.metadata?.tenant_id
      const baseWhere = tenantId ? { id: tenantId } : { stripe_customer_id: String(sub.customer) }
      // A tenant already moved to Free must not be flipped back to 'cancelled' by a late event.
      const where = mapStatus(sub.status) === 'cancelled' ? { ...baseWhere, tier: { not: 'free' } } : baseWhere
      await (prisma as any).tenant.updateMany({
        where,
        data: {
          stripe_customer_id:     String(sub.customer),
          stripe_subscription_id: sub.id,
          subscription_status:    mapStatus(sub.status),
          trial_ends_at:          sub.trial_end ? new Date(sub.trial_end * 1000) : null,
          ...(sub.metadata?.plan_id ? { plan_id: sub.metadata.plan_id } : {}),
        },
      })
      if (['active', 'trialing', 'past_due'].includes(sub.status)) {
        const hit = await (prisma as any).tenant.findMany({ where, select: { id: true } })
        for (const h of hit) await liftFreeLimits(h.id)
      }
      console.log(`[stripe] ${event.type}: customer=${sub.customer} status=${sub.status}`)
      break
    }

    case 'customer.subscription.deleted': {
      const sub = event.data.object as Stripe.Subscription
      const gone = await (prisma as any).tenant.findMany({
        where: { stripe_customer_id: String(sub.customer) }, select: { id: true, tier: true, closure_requested_at: true },
      })
      for (const t of gone as any[]) {
        if (t.tier === 'free') continue                     // already moved to Free by an in app cancel
        // Not for a closing account. Otherwise a cancelled subscription means Free (when switched on).
        if (!t.closure_requested_at && (await downgradeToFree(t.id))) continue
        await (prisma as any).tenant.update({ where: { id: t.id }, data: { subscription_status: 'cancelled' } })
      }
      console.log(`[stripe] subscription.deleted: customer=${sub.customer}`)
      break
    }

    case 'invoice.paid': {
      const invoice = event.data.object as Stripe.Invoice
      if (invoice.customer) {
        await (prisma as any).tenant.updateMany({
          where: { stripe_customer_id: String(invoice.customer) },
          data:  { subscription_status: 'active' },
        })
      }
      await tellFirstPayment(getStripe(), invoice)
      break
    }

    case 'invoice.payment_failed': {
      const invoice = event.data.object as Stripe.Invoice
      if (invoice.customer) {
        await (prisma as any).tenant.updateMany({
          where: { stripe_customer_id: String(invoice.customer) },
          data:  { subscription_status: 'past_due' },
        })
        console.log(`[stripe] invoice.payment_failed: customer=${invoice.customer}`)
      }
      break
    }

    default:
      break // ignore unhandled event types
  }
}

/** What a paid Checkout session was worth, for Funnel Insights' revenue reporting: the
 *  subtotal after any volume pricing, the discount-code reduction, VAT, the code used, and
 *  each line in the order it was created. Pence throughout. */
export async function retrieveSaleBreakdown(sessionId: string): Promise<{
  subtotal: number
  discount: number
  tax: number
  code: string | null
  lines: { name: string; subtotal: number; quantity: number }[]
} | null> {
  const stripe = getStripe()
  const session = await stripe.checkout.sessions.retrieve(
    sessionId,
    // Stripe expands at most four levels, so the promotion code's text is fetched separately.
    { expand: ['line_items', 'total_details.breakdown'] },
    managedPaymentsRequestOptions(),
  )
  if (!session || session.payment_status !== 'paid') return null
  const d = session.total_details?.breakdown?.discounts?.[0]?.discount as any
  let code: string | null = d ? (d.coupon?.name ?? d.coupon?.id ?? null) : null
  const promo = typeof d?.promotion_code === 'string' ? d.promotion_code : d?.promotion_code?.id
  if (promo) {
    try { code = (await stripe.promotionCodes.retrieve(promo, {}, managedPaymentsRequestOptions())).code ?? code } catch { /* keep the coupon name */ }
  }
  return {
    subtotal: session.amount_subtotal ?? 0,
    discount: session.total_details?.amount_discount ?? 0,
    tax: session.total_details?.amount_tax ?? 0,
    code,
    lines: (session.line_items?.data ?? []).map(l => ({ name: l.description ?? '', subtotal: l.amount_subtotal ?? 0, quantity: l.quantity ?? 1 })),
  }
}
