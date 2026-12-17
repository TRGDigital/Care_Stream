// Tells OptinBox when someone reaches an outcome, so the follow up emails chasing them stop.
// Does nothing until OPTINBOX_SECRET_KEY is set, and never fails or slows a sign up or a payment for long.
import type Stripe from 'stripe'
import { prisma } from '../../db/client'

const URL = 'https://optinbox.cloud/api/v1/events'

export type Outcome = 'account-opened' | 'trial-started' | 'upgraded'

export async function tellOptinBox(event: Outcome, tenantId: string, email: string, name?: string | null): Promise<void> {
  const key = process.env.OPTINBOX_SECRET_KEY
  if (!key || !email) return
  try {
    // Our own test sign ups are never sent.
    const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { feature_flags: true } })
    if ((tenant?.feature_flags as { is_test?: boolean } | null)?.is_test) return
    const res = await fetch(URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, event, name: name?.trim().split(/\s+/)[0] || undefined }),
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) console.error(`[optinbox] ${event} refused: ${res.status}`)
  } catch (e) {
    console.error(`[optinbox] ${event} not sent:`, (e as Error)?.message)
  }
}

/** To the account's first admin, for events that start from the billing side. */
export async function tellOptinBoxAdmin(event: Outcome, tenantId: string): Promise<void> {
  if (!process.env.OPTINBOX_SECRET_KEY) return
  try {
    const admin = await (prisma as any).user.findFirst({ where: { tenant_id: tenantId, role: 'admin' }, orderBy: { created_at: 'asc' }, select: { email: true, name: true } })
    if (admin) await tellOptinBox(event, tenantId, admin.email, admin.name)
  } catch (e) {
    console.error(`[optinbox] ${event} not sent:`, (e as Error)?.message)
  }
}

/** The first time money is actually taken for a subscription. Trials (£0) and renewals are not an upgrade. */
export async function tellFirstPayment(stripe: Stripe, invoice: Stripe.Invoice): Promise<void> {
  if (!process.env.OPTINBOX_SECRET_KEY || !invoice.customer || !(invoice.amount_paid > 0)) return
  try {
    const paid = await stripe.invoices.list({ customer: String(invoice.customer), status: 'paid', limit: 20 })
    if (paid.data.filter((i) => i.amount_paid > 0 && i.id !== invoice.id).some((i) => i.created < invoice.created)) return
    const tenant = await (prisma as any).tenant.findFirst({ where: { stripe_customer_id: String(invoice.customer) }, select: { id: true } })
    if (!tenant) return
    const admin = await (prisma as any).user.findFirst({ where: { tenant_id: tenant.id, role: 'admin' }, orderBy: { created_at: 'asc' }, select: { email: true, name: true } })
    await tellOptinBox('upgraded', tenant.id, admin?.email ?? invoice.customer_email ?? '', admin?.name)
  } catch (e) {
    console.error('[optinbox] first payment check failed:', (e as Error)?.message)
  }
}
