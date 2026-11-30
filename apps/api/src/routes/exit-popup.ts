// The CQC Well-led exit popup: anonymous event tracking and the owner's numbers.
//   POST /public/exit-popup/event   { event, page, topic, device, trigger, secs, sid }  (no sign in, rate limited, always 204)
//   GET  /admin/exit-popup          owner only: shown, engaged, closed, demo requests, by trigger, device, page, day
// Events are anonymous: a random id for one browser visit, the page path and the popup's own behaviour. Events from the owner's addresses
// (POLICY_CHECK_ALLOW_IPS) are marked internal and left out of the numbers.
import { Router, Request, Response } from 'express'
import { z } from 'zod'
import { ok, err } from '../lib/response'
import { prisma } from '../db/client'
import { requirePlatformAdmin } from '../middleware/auth'
import { allowedIp } from './policy-check-public'

export const exitPopupPublicRouter = Router()
export const exitPopupAdminRouter = Router()
exitPopupAdminRouter.use(requirePlatformAdmin)

const EVENTS = ['shown', 'engaged', 'closed', 'submitted'] as const
const schema = z.object({
  event: z.enum(EVENTS),
  sid: z.string().regex(/^[a-z0-9]{8,40}$/),
  page: z.string().max(200).regex(/^\//),
  topic: z.enum(['gov', 'learn', 'edi', 'cult']).optional(),
  device: z.enum(['desktop', 'phone']).default('desktop'),
  trigger: z.enum(['mouse', 'scroll']).default('mouse'),
  secs: z.number().int().min(0).max(7200).default(0),
})

exitPopupPublicRouter.post('/event', async (req: Request, res: Response) => {
  const p = schema.safeParse(req.body ?? {})
  if (p.success) {
    try {
      await (prisma as any).exitPopupEvent.create({ data: { event: p.data.event, sid: p.data.sid, page: p.data.page.split('?')[0], topic: p.data.topic ?? '', device: p.data.device, trigger: p.data.trigger, secs: p.data.secs, internal: allowedIp(req.ip) } })
    } catch (e: any) { console.error('[exit-popup] event failed:', String(e?.message ?? e).slice(0, 120)) }
  }
  res.status(204).end()   // tracking never errors back to the page
})

const DAY = 86_400_000
const day = (d: Date) => d.toISOString().slice(0, 10)

exitPopupAdminRouter.get('/', async (_req: Request, res: Response) => {
  try {
    const since = new Date(Date.now() - 90 * DAY)
    const rows: any[] = await (prisma as any).exitPopupEvent.findMany({ where: { created_at: { gte: since } }, orderBy: { created_at: 'asc' }, take: 20000 })
    const leads = await (prisma as any).marketingLead.findMany({ where: { subject: 'CQC Well-led popup', created_at: { gte: since } }, select: { created_at: true } })
    const real = rows.filter(r => !r.internal)

    // One row per visit that saw the popup: when, where, how, and what happened.
    type V = { sid: string; at: Date; page: string; topic: string; device: string; trigger: string; secs: number; engaged: boolean; closed: boolean; submitted: boolean }
    const visits = new Map<string, V>()
    for (const r of real) {
      let v = visits.get(r.sid)
      if (!v) { if (r.event !== 'shown') continue; v = { sid: r.sid, at: r.created_at, page: r.page, topic: r.topic, device: r.device, trigger: r.trigger, secs: r.secs, engaged: false, closed: false, submitted: false }; visits.set(r.sid, v) }
      if (r.event === 'engaged') v.engaged = true
      if (r.event === 'closed') v.closed = true
      if (r.event === 'submitted') v.submitted = true
    }
    const list = [...visits.values()].sort((a, b) => b.at.getTime() - a.at.getTime())
    const now = Date.now(), within = (v: V, ms: number) => now - v.at.getTime() < ms
    const startToday = new Date(); startToday.setUTCHours(0, 0, 0, 0)
    const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0)
    const sum = (arr: V[]) => ({ shown: arr.length, engaged: arr.filter(v => v.engaged).length, submitted: arr.filter(v => v.submitted).length, closed: arr.filter(v => v.closed && !v.submitted).length })
    const group = (key: (v: V) => string) => { const m: Record<string, V[]> = {}; for (const v of list) (m[key(v) || '(none)'] ??= []).push(v); return Object.entries(m).map(([k, a]) => ({ key: k, ...sum(a), rate: pct(a.filter(v => v.submitted).length, a.length) })).sort((a, b) => b.shown - a.shown) }

    const days: Record<string, { day: string; shown: number; submitted: number }> = {}
    for (let i = 29; i >= 0; i--) { const k = day(new Date(now - i * DAY)); days[k] = { day: k, shown: 0, submitted: 0 } }
    for (const v of list) { const d = days[day(v.at)]; if (d) { d.shown++; if (v.submitted) d.submitted++ } }
    const t = sum(list)

    ok(res, {
      totals: {
        ...t, today: list.filter(v => v.at >= startToday).length, d7: list.filter(v => within(v, 7 * DAY)).length, d30: list.filter(v => within(v, 30 * DAY)).length,
        engage_rate: pct(t.engaged, t.shown), submit_rate: pct(t.submitted, t.shown), close_rate: pct(t.closed, t.shown),
        avg_secs: list.length ? Math.round(list.reduce((n, v) => n + v.secs, 0) / list.length) : 0,
      },
      demo_requests: { total: leads.length, d30: leads.filter((l: any) => now - new Date(l.created_at).getTime() < 30 * DAY).length },
      internal_events: rows.length - real.length,
      by_trigger: group(v => v.trigger), by_device: group(v => v.device), by_topic: group(v => v.topic), by_page: group(v => v.page).slice(0, 12),
      by_day: Object.values(days),
      recent: list.slice(0, 30).map(v => ({ at: v.at, page: v.page, topic: v.topic, device: v.device, trigger: v.trigger, secs: v.secs, outcome: v.submitted ? 'requested a demo' : v.engaged ? 'started the form, left' : v.closed ? 'closed' : 'no action' })),
      note: 'Anonymous counts for the Well-led exit popup. Your own addresses are left out. Demo requests are the real leads received with the subject "CQC Well-led popup".',
    })
  } catch (e: any) {
    console.error('[exit-popup] stats failed:', String(e?.message ?? e).slice(0, 200))
    err(res, 'ERROR', 'Could not load the exit popup numbers. Has the exit_popup_events table been created?', 500)
  }
})
