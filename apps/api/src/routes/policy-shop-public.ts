// Public, unauthenticated data for the policy shop's marketing pages.
//
// Serves a product with the two things the page demonstrates: the intake fields we
// collect to write the buyer's copy (labels only — this is a demo, not a form), and
// the legislation the policy is analysed against, resolved live from the regulation
// library via expected_policy_titles so the page can never drift from what the
// verification gate actually checks.

import { POLICY_PRODUCT_SERVICES } from '../data/policy-product-services'
import { Router, Request, Response } from 'express'
import { prisma } from '../db/client'
import { ok, err } from '../lib/response'
import { downloadFile } from '../services/storage/s3'
import { shopImageUrl } from '../services/policy-shop/shopImage'
import { questionsForReferenceKeys } from '../data/policy-intake-questions'
import { safeReturnPath, createShopCheckoutSession, retrieveShopCheckoutSession, type ShopItem } from '../services/billing/stripe'
import { createLoginLink } from '../lib/login-tokens'
import { siteUrl } from '../lib/urls'
import { hashPassword } from '../services/auth/password'
import {
  sendPolicyPurchaseConfirmation, sendPolicyPurchaseNotification, sendPasswordSetupEmail,
} from '../services/email/outbound'
import crypto from 'crypto'
import { intakeStateFor } from '../services/policy-writer/intake'
import { enrolInCampaign } from '../services/onboarding/dispatch'
import { reportPolicySale, cleanAttribution, attributionFromMeta } from '../services/analytics/funnel-insights'
import { markBasketPaid } from '../services/shop/basket-recovery'
import { ADDONS, cleanAddons, addonsFromMeta } from '../services/shop/addons'

export const policyShopPublicRouter = Router()

export { humaniseElement } from '../services/policies/humanise-element'
import { humaniseElement } from '../services/policies/humanise-element'


// Title variants a home might use for the same document, so the regulation lookup
// matches the library's expected titles.
export function titleVariants(title: string): string[] {
  const t = title.trim()
  const variants = new Set<string>([t])
  variants.add(t.replace(/ and /g, ' & '))
  variants.add(t.replace(/ & /g, ' and '))
  // "Safeguarding Adults Policy" → also try "Safeguarding Policy"
  const words = t.replace(/ Policy$/i, '').split(' ')
  if (words.length > 1) variants.add(`${words[0]} Policy`)
  return [...variants]
}

// GET /catalogue — every policy on sale, and every bundle, as slugs and titles.
//
// Exists so the marketing site can build a page per policy from what is actually for sale,
// rather than from a list hand-copied into the front end that drifts the first time a
// product is added or withdrawn.
policyShopPublicRouter.get('/catalogue', async (_req: Request, res: Response) => {
  try {
    // Bundles come back alongside the products because the rebuilt /care-policies page lists
    // both, and a second request for six rows is a second thing that can fail on the page that
    // sells them. Existing callers read `products` and are unaffected.
    //
    // Description, image and regulation count are there for the /care-policies cards, which
    // match the collection pages' cards and are built the same way as collections-public.ts.
    const [rows, bundles] = await Promise.all([
      (prisma as any).policyProduct.findMany({
        where:   { active: true },
        select:  { slug: true, title: true, price_pence: true, taster: true,
                   description: true, image_key: true, reference_keys: true, updated_at: true },
        orderBy: [{ sort_order: 'asc' }, { title: 'asc' }],
      }),
      (prisma as any).policyBundle.findMany({
        where:   { active: true },
        select:  { key: true, title: true, description: true, price_pence: true },
        orderBy: [{ price_pence: 'asc' }],
      }),
    ])
    const products = rows.map(({ image_key, reference_keys, ...p }: any) => {
      const regs = (reference_keys ?? []).length
      return {
        ...p,
        description: p.description ?? '',
        meta: regs ? `${regs} regulation${regs === 1 ? '' : 's'}` : '',
        services: POLICY_PRODUCT_SERVICES[p.slug] ?? [],
        image_url: shopImageUrl(image_key),
      }
    })
    ok(res, { products, bundles })
  } catch (e: any) {
    err(res, 'CATALOGUE_FAILED', e?.message ?? 'could not read the catalogue', 500)
  }
})

// GET /bundles/:key: one pack with the policies in it, for the pack page. `individual_total_pence` is what the
// members cost bought one by one, so the page can state the real saving.
policyShopPublicRouter.get('/bundles/:key', async (req: Request, res: Response) => {
  try {
    const key = String(req.params.key)
    const bundle = await (prisma as any).policyBundle.findFirst({
      where: { key, active: true }, select: { key: true, title: true, description: true, price_pence: true },
    })
    if (!bundle) return err(res, 'NOT_FOUND', 'That pack was not found', 404)
    const rows = await (prisma as any).policyProduct.findMany({
      where: { active: true, bundle_keys: { has: key } },
      select: { slug: true, title: true, price_pence: true, taster: true, description: true, image_key: true, reference_keys: true },
      orderBy: [{ sort_order: 'asc' }, { title: 'asc' }],
    })
    // The law and guidance behind the pack: the regulation records its policies are written against, most used first.
    const keyCount = new Map<string, number>()
    for (const r of rows as any[]) for (const k of (r.reference_keys ?? []) as string[]) keyCount.set(k, (keyCount.get(k) ?? 0) + 1)
    const topKeys = [...keyCount.entries()].sort((a, b) => b[1] - a[1]).slice(0, 18)
    const regRows = topKeys.length ? await (prisma as any).externalRegulation.findMany({
      where: { reference_key: { in: topKeys.map(([k]) => k) } }, select: { reference_key: true, official_name: true },
    }) : []
    const nameOf = new Map<string, string>((regRows as any[]).map(r => [r.reference_key, r.official_name]))
    const laws = topKeys.filter(([k]) => nameOf.has(k)).map(([k, n]) => ({ key: k, name: nameOf.get(k) as string, policies: n }))
    const products = rows.map(({ image_key, reference_keys, ...p }: any) => {
      const regs = (reference_keys ?? []).length
      return { ...p, description: p.description ?? '', meta: regs ? `${regs} regulation${regs === 1 ? '' : 's'}` : '',
        image_url: shopImageUrl(image_key), services: POLICY_PRODUCT_SERVICES[p.slug] ?? [] }
    })
    const individual_total_pence = rows.reduce((n: number, p: any) => n + (p.price_pence ?? 0), 0)
    const others = await (prisma as any).policyBundle.findMany({
      where: { active: true, key: { notIn: [key, 'complete-library'] } }, select: { key: true, title: true, price_pence: true, description: true },
      orderBy: [{ price_pence: 'asc' }],
    })
    ok(res, { bundle, products, individual_total_pence, other_packs: others, laws })
  } catch (e: any) {
    err(res, 'BUNDLE_FAILED', e?.message ?? 'could not read the pack', 500)
  }
})

// GET /products/:slug — one product, its intake demo and the regulations analysed.
policyShopPublicRouter.get('/products/:slug', async (req: Request, res: Response) => {
  try {
    const product = await (prisma as any).policyProduct.findFirst({
      where: { slug: String(req.params.slug), active: true },
    })
    if (!product) return err(res, 'NOT_FOUND', 'That policy was not found', 404)

    const [bundles, regs] = await Promise.all([
      (prisma as any).policyBundle.findMany({
        where: { key: { in: product.bundle_keys ?? [] }, active: true },
        select: { key: true, title: true, price_pence: true },
      }),
      // The regulations this policy is ACTUALLY written against.
      //
      // This used to match on expected_policy_titles, which gave the shop a different answer
      // from the one the writer and the coverage judge use. For safeguarding-adults the page
      // advertised Prevent, which the policy is not written against, and omitted the Care Act
      // 2014, which it is. Selling one set of law and writing against another is the kind of
      // difference nobody notices until a buyer checks.
      //
      // reference_keys is the curated mapping, and it is what grounds the document. Title
      // matching stays only as a fallback for a product with nothing mapped, which should no
      // longer happen.
      (product.reference_keys ?? []).length
        ? (prisma as any).externalRegulation.findMany({
            where: { reference_key: { in: product.reference_keys } },
            select: { reference_key: true, official_name: true, summary: true, required_elements: true, image_key: true },
            orderBy: { official_name: 'asc' },
          }).catch(() => [] as any[])
        : (prisma as any).externalRegulation.findMany({
            where: { expected_policy_titles: { hasSome: titleVariants(product.title) } },
            select: { reference_key: true, official_name: true, summary: true, required_elements: true, image_key: true },
            orderBy: { official_name: 'asc' },
          }).catch(() => [] as any[]),
    ])

    // Related policies: siblings from the same bundles (the natural next purchases),
    // Complete Library membership excluded since everything shares it.
    const meaningfulBundles = (product.bundle_keys ?? []).filter((k: string) => k !== 'complete-library')
    const related = meaningfulBundles.length
      ? await (prisma as any).policyProduct.findMany({
          where: { active: true, slug: { not: product.slug }, bundle_keys: { hasSome: meaningfulBundles } },
          select: { slug: true, title: true, description: true, price_pence: true, taster: true, image_key: true },
          orderBy: { sort_order: 'asc' },
          take: 6,
        }).catch(() => [] as any[])
      : []

    // Complements: the policies most likely bought with this one, for the basket's "add your free
    // policy" picker. Ranked by the laws they share (Data Protection and GDPR shares UK GDPR, the
    // DPA and Caldicott with Confidentiality, Caldicott, Information Governance and Records
    // Management), then by a specialist pack in common (not the starter pack or the library).
    const mine = new Set<string>(product.reference_keys ?? [])
    const myPacks = new Set<string>((product.bundle_keys ?? []).filter((k: string) => !['complete-library', 'statutory-starter'].includes(k)))
    const everyone = await (prisma as any).policyProduct.findMany({
      where: { active: true, slug: { not: product.slug } },
      select: { slug: true, title: true, description: true, price_pence: true, taster: true, image_key: true, reference_keys: true, bundle_keys: true, sort_order: true },
    }).catch(() => [] as any[])
    const ranked = (everyone as any[])
      .map(p => ({
        p,
        laws: (p.reference_keys ?? []).filter((k: string) => mine.has(k)).length,
        packs: (p.bundle_keys ?? []).filter((k: string) => myPacks.has(k)).length,
      }))
      .filter(x => x.laws > 0 || x.packs > 0)
      .sort((a, b) => b.laws - a.laws || b.packs - a.packs || (a.p.sort_order ?? 0) - (b.p.sort_order ?? 0))
      .slice(0, 6)
      .map(x => x.p)
    const complements = ranked.map(p => ({ slug: p.slug as string, title: p.title as string }))
    // The page's "Related policies" use the same companions; the old pack siblings fill in only
    // when a policy shares no law or specialist pack with any other.
    const relatedList = ranked.length ? ranked : (related as any[])

    ok(res, {
      product: {
        slug: product.slug, title: product.title, description: product.description,
        price_pence: product.price_pence, taster: product.taster,
        image_url: shopImageUrl(product.image_key),
        // Labels and help only — the page shows WHAT we ask, never anyone's answers.
        intake_fields: ((product.intake_fields as any[]) ?? []).map(f => ({
          key: f.key, label: f.label, help: f.help ?? null, shared: f.shared === true,
        })),
        // What we will ask about their service AFTER they buy, so the policy is written
        // from their answers rather than around them.
        //
        // Exposed publicly on purpose, and it is the opposite of putting them at checkout.
        // The buying page still asks its nine identity questions and nothing more; this is
        // the page SAYING what it will ask later, which is the reassurance that the document
        // is built for them. `prevents` is deliberately not sent: it is written for a
        // reviewer deciding whether a draft overclaims, not for a buyer deciding to buy.
        personalisation_questions: questionsForReferenceKeys(product.reference_keys ?? [])
          .map(q => ({ key: q.key, label: q.label, help: q.help ?? null })),
      },
      bundles,
      regulations: (regs as any[]).map(r => ({
        reference_key: r.reference_key,
        official_name: r.official_name,
        summary: r.summary ?? '',
        image_url: shopImageUrl(r.image_key),
        required_elements_count: Array.isArray(r.required_elements) ? r.required_elements.length : 0,
        // The curated elements are the page's bullet-point key facts, rephrased for a
        // reader rather than for the writer.
        key_facts: (Array.isArray(r.required_elements) ? r.required_elements : []).slice(0, 6).map(humaniseElement),
      })),
      complements,
      related: (relatedList as any[]).map(r => ({
        slug: r.slug, title: r.title, description: r.description,
        price_pence: r.price_pence, taster: r.taster, image_url: shopImageUrl(r.image_key),
      })),
    })
  } catch (e: any) {
    err(res, 'PRODUCT_FAILED', e?.message ?? 'could not load that policy', 500)
  }
})


// Serves a stored shop illustration. The filename is a UUID written by our own
// uploader and the pattern is strict, so it cannot be used for path traversal.
// These are generic topic illustrations with no tenant data in them.
const IMAGE_CONTENT_TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
}

policyShopPublicRouter.get('/image/:file', async (req: Request, res: Response) => {
  const file = String(req.params.file ?? '')
  if (!/^[a-f0-9-]+\.(png|jpe?g|webp|gif)$/i.test(file)) { res.status(400).end(); return }
  const ext = file.split('.').pop()!.toLowerCase()
  try {
    const buffer = await downloadFile(`shop/images/${file}`)
    res.setHeader('Content-Type', IMAGE_CONTENT_TYPES[ext] ?? 'application/octet-stream')
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    // helmet sets CORP same-origin globally; the marketing site is another origin.
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin')
    res.send(buffer)
  } catch {
    res.status(404).end()
  }
})


// POST /checkout — start a hosted Stripe Checkout for a shop basket.
//
// Unauthenticated on purpose: the whole point of the standalone shop is buying without
// an account first. The account is provisioned on the way back, once Stripe confirms
// the money actually arrived.
//
// The body carries an email and a list of keys. It does NOT carry prices, and any it
// did carry would be ignored: every amount is resolved from the catalogue server-side.
policyShopPublicRouter.post('/checkout', async (req: Request, res: Response) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase()
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return err(res, 'INVALID_EMAIL', 'A valid email address is required', 400)
  }

  const raw = Array.isArray(req.body?.items) ? req.body.items : []
  const items: ShopItem[] = []
  for (const entry of raw.slice(0, 30)) {
    const kind = entry?.kind === 'bundle' ? 'bundle' : 'policy'
    const key = String(entry?.key ?? '').trim()
    // Slugs and bundle keys are lowercase kebab in the catalogue; anything else is not
    // a key we issued.
    if (!/^[a-z0-9-]{2,80}$/.test(key)) {
      return err(res, 'INVALID_ITEM', 'That basket contains an item we do not recognise', 400)
    }
    items.push({ kind, key })
  }
  if (!items.length) return err(res, 'EMPTY_BASKET', 'There is nothing in the basket', 400)

  try {
    // Optional, from the checkout page's details form. Free text, so trimmed and capped.
    const orgName = String(req.body?.org_name ?? '').trim().slice(0, 200)
    const buyerName = String(req.body?.name ?? '').trim().slice(0, 200)
    const { url, totalPence } = await createShopCheckoutSession({ email, items, orgName, buyerName, attribution: cleanAttribution(req.body?.attribution), addons: cleanAddons(req.body?.addons, 'policies'), lock: typeof req.body?.lock === 'string' ? req.body.lock : undefined, returnPath: safeReturnPath(req.body?.return_path) })
    ok(res, { url, total_pence: totalPence })
  } catch (e: any) {
    // Price lookup failures are the buyer's problem to see (a policy went inactive
    // while they browsed); everything else is ours.
    const msg = e?.message ?? 'could not start checkout'
    const known = /Unknown or unavailable item|Nothing to buy|below the minimum/.test(msg)
    err(res, known ? 'BASKET_INVALID' : 'CHECKOUT_FAILED', msg, known ? 400 : 500)
  }
})


/** Expand a basket into the policies actually bought, priced so the parts sum to the
 *  amount charged. A pack's price is apportioned across its contents rather than each
 *  policy carrying its full list price: otherwise 20 rows at list would claim £1,360
 *  against a £495 payment, and every revenue figure downstream would be wrong. */
async function expandBasket(items: ShopItem[], freeKeys: string[] = [], prices: number[] | null = null): Promise<Array<{
  slug: string; title: string; pence: number; reference_keys: string[]
}>> {
  const out: Array<{ slug: string; title: string; pence: number; reference_keys: string[] }> = []

  for (const [idx, item] of items.entries()) {
    // What this item actually cost after an offer, when the session recorded it.
    const paid = prices ? Math.max(0, Math.floor(prices[idx] ?? 0)) : null
    if (item.kind === 'policy') {
      const p = await (prisma as any).policyProduct.findUnique({
        where: { slug: item.key },
        select: { slug: true, title: true, price_pence: true, reference_keys: true },
      })
      // A policy free under an offer (the Halloween 2 for 1) is recorded at £0, so the rows
      // still sum to what Stripe took.
      const free = freeKeys.indexOf(item.key)
      if (free >= 0) freeKeys = freeKeys.filter((_, n) => n !== free)
      if (p) out.push({ slug: p.slug, title: p.title, pence: paid ?? (free >= 0 ? 0 : p.price_pence), reference_keys: p.reference_keys ?? [] })
      continue
    }

    const bundle = await (prisma as any).policyBundle.findUnique({
      where: { key: item.key }, select: { price_pence: true },
    })
    const members = await (prisma as any).policyProduct.findMany({
      where:   { bundle_keys: { has: item.key }, active: true },
      select:  { slug: true, title: true, price_pence: true, reference_keys: true },
      orderBy: { sort_order: 'asc' },
    })
    if (!bundle || !members.length) continue

    // Integer apportionment: an even split, with the remainder pence given to the
    // first rows, so the total is exactly what Stripe took. No rounding leak.
    const packPence = paid ?? bundle.price_pence
    const base = Math.floor(packPence / members.length)
    let remainder = packPence - base * members.length
    for (const m of members as any[]) {
      const extra = remainder > 0 ? 1 : 0
      remainder -= extra
      out.push({ slug: m.slug, title: m.title, pence: base + extra, reference_keys: m.reference_keys ?? [] })
    }
  }

  // Buying a policy AND a pack containing it should create one order, not two — the
  // unique index on (stripe_payment_id, policy_title) would reject the second anyway.
  //
  // The prices are SUMMED rather than the larger one kept. They did pay twice, and
  // dropping a row would leave the recorded total short of the payment: standalone
  // Fire Safety plus the Health & Safety pack is £364 charged but would record
  // £341.31, and every revenue figure reading these rows would inherit the gap.
  const seen = new Map<string, typeof out[number]>()
  for (const row of out) {
    const prior = seen.get(row.slug)
    if (prior) prior.pence += row.pence
    else seen.set(row.slug, { ...row })
  }
  return [...seen.values()]
}

// POST /reconcile — called when the buyer returns from Stripe.
//
// Unauthenticated, because a shop buyer has no account until this runs. That is safe
// because the session id is only a lookup key: payment is verified with Stripe, and
// every fact recorded (what was bought, what it cost) is read from the catalogue, not
// from the caller.
//
// Idempotent on (stripe_payment_id, policy_title), so refreshing the thank-you page
// cannot double-order or send a second email.
policyShopPublicRouter.post('/reconcile', async (req: Request, res: Response) => {
  const sessionId = String(req.body?.session_id ?? '').trim()
  if (!sessionId) return err(res, 'INVALID_INPUT', 'session_id is required', 400)

  try {
    const result = await retrieveShopCheckoutSession(sessionId)
    if (!result) return err(res, 'NOT_FOUND', 'That checkout session was not found', 404)
    if (!result.paid) return err(res, 'NOT_PAID', 'That payment has not completed', 409)
    const email = (result.email ?? '').toLowerCase()
    if (!email) return err(res, 'NO_EMAIL', 'That payment carries no email address', 400)

    // Revenue to Funnel Insights, one line per policy or pack (idempotent there).
    await reportPolicySale(sessionId, result.paymentId, result.items, result.freeKeys, result.offerKey, attributionFromMeta(result.metadata), addonsFromMeta(result.metadata))
    await markBasketPaid(email, 'policies', { products: result.items.map((i: any) => (i.kind === 'bundle' ? `bundle:${i.key}` : i.key)), valuePence: result.amountTotalPence ?? 0 })
    const lines = await expandBasket(result.items, result.freeKeys, result.prices)
    if (!lines.length) return err(res, 'NOTHING_TO_DO', 'That payment had nothing we could fulfil', 400)

    // ── the account ──────────────────────────────────────────────────────────
    // An email that already bought joins the SAME account, so a second purchase next
    // month sits beside the first rather than starting a parallel one.
    // Case insensitive: an account whose email was stored with capitals must still be found, or a
    // signed in buyer would get a second, separate account instead of the policy joining theirs.
    let user = await (prisma as any).user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true, tenant_id: true, name: true },
    })
    let isNewAccount = false
    let tenantId = user?.tenant_id ?? ''

    if (!tenantId) {
      isNewAccount = true
      const orgName = 'Policy customer'
      const base = `policies-${crypto.randomBytes(4).toString('hex')}`
      const tenant = await (prisma as any).tenant.create({
        data: {
          name: orgName, slug: base, email_domain: base,
          tier: 'policies_only', subscription_status: 'active',
          branding_signoff: 'The CareStream Team',
        },
      })
      // Passwordless: the random hash satisfies the non-null column. They arrive via
      // the sign-in link in the confirmation email and can set a password after.
      const tempHash = await hashPassword(crypto.randomBytes(12).toString('base64url'))
      user = await (prisma as any).user.create({
        data: {
          tenant_id: tenant.id, email,
          // Stripe's billing name if we have it; the email prefix only as a last resort
          name: (result.name ?? '').trim() || email.split('@')[0],
          role: 'admin',
          email_verified: true, password_hash: tempHash,
        },
      })
      tenantId = tenant.id

      // A one-time link can be consumed by an email security scanner, so give them a
      // second way in that survives that.
      const setupToken = crypto.randomBytes(24).toString('base64url')
      await (prisma as any).user.update({
        where: { id: user.id },
        data: {
          password_reset_token: setupToken,
          password_reset_token_expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
        },
      }).catch(() => {})
      await sendPasswordSetupEmail(email, user.name, `${siteUrl()}/reset-password?token=${setupToken}`)
        .catch((e: any) => console.error('[policy-shop] password setup email failed:', e?.message ?? e))
    }

    // Save the Stripe customer the invoice was raised against. /billing lists invoices
    // for tenant.stripe_customer_id, so without this the buyer sees no invoice at all
    // for something they have just paid for. Only set when absent: never repoint a
    // tenant that already has one.
    if (result.customerId) {
      await (prisma as any).tenant.updateMany({
        where: { id: tenantId, stripe_customer_id: null },
        data:  { stripe_customer_id: result.customerId },
      }).catch(() => {})
    }

    // ── the orders ───────────────────────────────────────────────────────────
    const tenant = await (prisma as any).tenant.findUnique({
      where: { id: tenantId }, select: { name: true, account_number: true, organisation_details: true },
    })
    const od = (tenant?.organisation_details ?? {}) as Record<string, unknown>
    const created: string[] = []
    for (const line of lines) {
      try {
        const product = await (prisma as any).policyProduct.findUnique({
          where: { slug: line.slug }, select: { intake_fields: true },
        })
        const intake = intakeStateFor((product?.intake_fields as any) ?? null, od, {})
        await (prisma as any).policyPurchase.create({
          data: {
            tenant_id:           tenantId,
            policy_title:        line.title,
            reference_keys:      line.reference_keys,
            price_pence:         line.pence,
            currency:            'gbp',
            stripe_payment_id:   result.paymentId,
            status:              intake.complete ? 'paid' : 'awaiting_details',
            product_slug:        line.slug,
            intake_completed_at: intake.complete ? new Date() : null,
          },
        })
        created.push(line.title)
      } catch {
        // Unique on (stripe_payment_id, policy_title): already recorded. That is what a
        // refresh looks like, not a failure.
      }
    }

    // ── the emails, only for work actually created ───────────────────────────
    if (created.length && user) {
      const ttlMs = 14 * 24 * 60 * 60 * 1000
      const link = await createLoginLink(user.id, tenantId, ttlMs)
      await sendPolicyPurchaseConfirmation({
        to: email, name: user.name, titles: created,
        totalPence: result.amountTotalPence, link,
        expiresMins: ttlMs / 60000, isNewAccount,
      }).catch((e: any) => console.error('[policy-shop] confirmation email failed:', e?.message ?? e))

      // Start the policy-buyer campaign; idempotent, and every email is a draft
      // until published.
      enrolInCampaign(tenantId, 'policy_shop')
        .catch((e: any) => console.error('[policy-shop] campaign enrolment failed:', e?.message ?? e))

      sendPolicyPurchaseNotification({
        tenantName: tenant?.name ?? 'Policy customer',
        accountNumber: tenant?.account_number ?? null,
        // Priority delivery is a promise with a clock on it: it leads the notification.
        titles: [...addonsFromMeta(result.metadata).map(k => `ADD-ON PAID: ${ADDONS[k].name}`), ...created],
        totalPence: result.amountTotalPence,
      }).catch((e: any) => console.error('[policy-shop] platform notify failed:', e?.message ?? e))
    }

    // value_pence + transaction_id let the thank-you page report the sale to Google Ads.
    ok(res, { created: created.length, new_account: isNewAccount, email, value_pence: result.amountTotalPence, transaction_id: result.paymentId,
      post_purchase: result.metadata.post_purchase === '1', bought: result.items.filter((i: { kind: string }) => i.kind === 'policy').map((i: { key: string }) => i.key),
      // Each policy or pack bought, for Funnel Insights' per-product funnels.
      products: result.items.map((i: { kind: string; key: string }) => ({ slug: i.kind === 'bundle' ? `bundle:${i.key}` : i.key, qty: 1 })) })
  } catch (e: any) {
    err(res, 'RECONCILE_FAILED', e?.message ?? 'could not confirm that purchase', 500)
  }
})
