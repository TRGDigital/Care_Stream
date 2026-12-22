// The owner's central console (version 1, see trg-studio/docs/central-feed.md): GET /owner/central, read only.
// Authenticated with OWNER_API_TOKEN (at least 32 characters), separate from every token that can change things.
// Sends marketing leads and client accounts only, from an explicit column list: never resident, staff, training,
// audit or policy data. Kept free of the database client so it can be tested; owner-live.ts wires it up.
import { Router, Request, Response, NextFunction } from 'express'
import rateLimit from 'express-rate-limit'
import { createHash, timingSafeEqual } from 'crypto'

export interface OwnerDeps { prisma: any }

const MAX = 500
const text = (v: unknown, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '')
const iso = (v: unknown) => (v ? new Date(v as string | Date).toISOString() : null)
const newest = <T>(rows: T[], at: (r: T) => string | null) => rows.sort((a, b) => (at(b) ?? '').localeCompare(at(a) ?? ''))
const hash = (v: string) => createHash('sha256').update(v).digest()

async function readLeads(prisma: any) {
  const [marketing, marketingTotal, landing, landingTotal] = await Promise.all([
    prisma.marketingLead.findMany({ select: { id: true, type: true, name: true, email: true, phone: true, message: true, status: true, created_at: true }, orderBy: { created_at: 'desc' }, take: MAX }),
    prisma.marketingLead.count(),
    prisma.lpSubmission.findMany({ select: { id: true, data: true, status: true, created_at: true }, orderBy: { created_at: 'desc' }, take: MAX }),
    prisma.lpSubmission.count(),
  ])
  const leads = [
    ...(marketing as any[]).map(l => ({ id: `lead:${l.id}`, at: iso(l.created_at), type: text(l.type, 60), name: text(l.name), email: text(l.email), phone: text(l.phone, 40), message: text(l.message, 1000), status: text(l.status, 40) })),
    // The landing page answers are free-form JSON: only these known fields leave.
    ...(landing as any[]).map(l => {
      const d = (l.data ?? {}) as Record<string, unknown>
      return { id: `lp:${l.id}`, at: iso(l.created_at), type: 'landing page', name: text(d.fullName ?? d.name), email: text(d.workEmail ?? d.email), phone: text(d.phone, 40), message: text(d.message, 1000), status: text(l.status, 40) }
    }),
  ]
  return { leads: newest(leads, l => l.at).slice(0, MAX), total: marketingTotal + landingTotal }
}

async function readClients(prisma: any) {
  const [tenants, grants] = await Promise.all([
    prisma.tenant.findMany({
      where: { parent_tenant_id: null },
      select: { id: true, name: true, tier: true, subscription_status: true, stripe_subscription_id: true, enterprise_discount: true, closure_requested_at: true, created_at: true, plan: { select: { name: true, price_monthly_pence: true } } },
      orderBy: { created_at: 'desc' },
    }),
    prisma.trainingLicense.findMany({ where: { stripe_payment_id: { startsWith: 'grant:' } }, select: { tenant_id: true }, distinct: ['tenant_id'] }),
  ])
  // A free course granted to a private carer makes a one person training account: not a client.
  const granted = new Set((grants as any[]).map(g => g.tenant_id))
  const all = (tenants as any[]).filter(t => !(t.tier === 'training_only' && granted.has(t.id)))
  const shown = all.slice(0, MAX)
  const admins: any[] = shown.length
    ? await prisma.user.findMany({ where: { tenant_id: { in: shown.map(t => t.id) }, role: 'admin', is_shared: false }, select: { tenant_id: true, name: true, email: true, is_active: true, last_login_at: true, created_at: true }, orderBy: { created_at: 'asc' } })
    : []
  const byTenant = new Map<string, any[]>()
  for (const u of admins) byTenant.set(u.tenant_id, [...(byTenant.get(u.tenant_id) ?? []), u])

  const clients = shown.map(t => {
    const users = byTenant.get(t.id) ?? []
    const contact = users.find(u => u.is_active) ?? users[0]
    const lastActive = users.map(u => iso(u.last_login_at)).filter(Boolean).sort().pop() ?? null
    // List price, and only where Stripe holds a subscription that is being charged; trials and comped accounts are unknown.
    const paying = !!t.stripe_subscription_id && (t.subscription_status === 'active' || t.subscription_status === 'past_due')
    const price = paying && t.plan ? Math.round(t.plan.price_monthly_pence * (t.enterprise_discount ? 0.8 : 1)) : null
    return {
      id: t.id, name: text(contact?.name), email: text(contact?.email), organisation: text(t.name),
      plan: text(t.tier && t.tier !== 'full' ? t.tier : t.plan?.name, 80),
      status: t.closure_requested_at ? 'closing' : text(t.subscription_status, 40),
      createdAt: iso(t.created_at), lastActiveAt: lastActive, monthlyPence: price,
    }
  })
  return { clients, total: all.length }
}

export function createOwnerRouter(d: OwnerDeps): Router {
  const r = Router()
  r.use(rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false, message: { ok: false, error: 'Too many requests' } }))
  r.use((req: Request, res: Response, next: NextFunction) => {
    res.set('Cache-Control', 'no-store')
    const want = process.env.OWNER_API_TOKEN
    if (!want || want.length < 32) { res.status(503).json({ ok: false, error: 'OWNER_API_TOKEN is not set' }); return }
    const got = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1] ?? ''
    // Hashed first, so the comparison takes the same time whatever the length.
    if (!timingSafeEqual(hash(got), hash(want))) { res.status(401).json({ ok: false, error: 'Unauthorised' }); return }
    next()
  })

  r.get('/central', async (_req, res) => {
    try {
      const [l, c] = await Promise.all([readLeads(d.prisma), readClients(d.prisma)])
      res.json({ ok: true, version: 1, totals: { leads: l.total, clients: c.total }, leads: l.leads, clients: c.clients })
    } catch (e: any) {
      console.error('[owner] central feed failed:', e?.name ?? 'error')
      res.status(500).json({ ok: false, error: 'Could not read the feed' })
    }
  })
  return r
}
