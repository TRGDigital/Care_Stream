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

// 'engaged' is the old "any focus in the form" event (the first field was focused automatically, so it counted nearly everyone): still accepted, no longer counted as starting the form.
const EVENTS = ['shown', 'engaged', 'typed', 'invalid', 'error', 'closed', 'submitted'] as const
const schema = z.object({
  event: z.enum(EVENTS),
  sid: z.string().regex(/^[a-z0-9]{8,40}$/),
  page: z.string().max(200).regex(/^\//),
  topic: z.enum(['gov', 'learn', 'edi', 'cult']).optional(),
  device: z.enum(['desktop', 'phone']).default('desktop'),
  trigger: z.enum(['mouse', 'scroll']).default('mouse'),
  secs: z.number().int().min(0).max(7200).default(0),
  detail: z.string().max(120).regex(/^[a-z0-9:;+_,-]*$/).default(''),      // field names reached or filled and a status word, never what was typed
})

exitPopupPublicRouter.post('/event', async (req: Request, res: Response) => {
  const p = schema.safeParse(req.body ?? {})
  if (p.success) {
    try {
      const data: any = { event: p.data.event, sid: p.data.sid, page: p.data.page.split('?')[0], topic: p.data.topic ?? '', device: p.data.device, trigger: p.data.trigger, secs: p.data.secs, internal: allowedIp(req.ip) , detail: p.data.detail }
      try { await (prisma as any).exitPopupEvent.create({ data }) }
      catch (e1: any) { delete data.detail; await (prisma as any).exitPopupEvent.create({ data }) }     // the detail column not created yet: keep the event, lose only the detail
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
    type V = { sid: string; at: Date; page: string; topic: string; device: string; trigger: string; secs: number; engaged: boolean; closed: boolean; submitted: boolean; invalid: string; error: boolean; filled: string[]; last: string; detail: string }
    const visits = new Map<string, V>()
    for (const r of real) {
      let v = visits.get(r.sid)
      if (!v) { if (r.event !== 'shown') continue; v = { sid: r.sid, at: r.created_at, page: r.page, topic: r.topic, device: r.device, trigger: r.trigger, secs: r.secs, engaged: false, closed: false, submitted: false, invalid: '', error: false, filled: [], last: '', detail: '' }; visits.set(r.sid, v) }
      if (r.event === 'typed') v.engaged = true                   // started the form = a real keystroke
      if (r.event === 'invalid') v.invalid = (/field:([a-z]+)/.exec(r.detail ?? '') ?? [])[1] || 'unknown'
      if (r.event === 'error') v.error = true
      if (r.detail && ['closed', 'submitted', 'error', 'invalid'].includes(r.event)) {       // the latest report of how far they got
        const f = /filled:([a-z+]+)/.exec(r.detail), l = /last:([a-z]+)/.exec(r.detail)
        if (f) v.filled = f[1] === 'none' ? [] : f[1].split('+')
        if (l) v.last = l[1] === 'none' ? '' : l[1]
        v.detail = r.detail
      }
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
    // Where people stop: of the visitors who typed but did not ask for a demo, the field they were last in, and how many had each field filled.
    const FIELDS = ['name', 'email', 'organisation', 'phone']
    const typedNoDemo = list.filter(v => v.engaged && !v.submitted)
    const progress = {
      typed: list.filter(v => v.engaged).length,
      typed_no_demo: typedNoDemo.length,
      with_detail: typedNoDemo.filter(v => v.detail).length,          // visits that told us where they stopped (the page was closed properly)
      stopped_at: FIELDS.map(f => ({ field: f, visitors: typedNoDemo.filter(v => v.last === f).length })),
      filled: FIELDS.map(f => ({ field: f, visitors: list.filter(v => v.filled.includes(f)).length })),
      blocked_by_browser: FIELDS.map(f => ({ field: f, visitors: list.filter(v => v.invalid === f).length })).filter(x => x.visitors),
      blocked_total: list.filter(v => v.invalid).length,
      send_failed: list.filter(v => v.error).length,
      focused_only_old: rows.filter(r => !r.internal && r.event === 'engaged').length,    // old "started the form" events, before 4 Dec 2026: the first field was focused automatically
    }

    ok(res, {
      totals: {
        ...t, today: list.filter(v => v.at >= startToday).length, d7: list.filter(v => within(v, 7 * DAY)).length, d30: list.filter(v => within(v, 30 * DAY)).length,
        engage_rate: pct(t.engaged, t.shown), submit_rate: pct(t.submitted, t.shown), close_rate: pct(t.closed, t.shown),
        avg_secs: list.length ? Math.round(list.reduce((n, v) => n + v.secs, 0) / list.length) : 0,
      },
      demo_requests: { total: leads.length, d30: leads.filter((l: any) => now - new Date(l.created_at).getTime() < 30 * DAY).length },
      internal_events: rows.length - real.length,
      progress,
      by_trigger: group(v => v.trigger), by_device: group(v => v.device), by_topic: group(v => v.topic), by_page: group(v => v.page).slice(0, 12),
      by_day: Object.values(days),
      recent: list.slice(0, 30).map(v => ({ at: v.at, page: v.page, topic: v.topic, device: v.device, trigger: v.trigger, secs: v.secs, outcome: v.error ? 'send failed' : v.submitted ? 'requested a demo' : v.engaged ? `typed, left${v.last ? ' at ' + v.last : ''}` : v.closed ? 'closed' : 'no action' })),
      note: 'Anonymous counts for the Well-led exit popup. Your own addresses are left out. Demo requests are the real leads received with the subject "CQC Well-led popup".',
    })
  } catch (e: any) {
    console.error('[exit-popup] stats failed:', String(e?.message ?? e).slice(0, 200))
    err(res, 'ERROR', 'Could not load the exit popup numbers. Has the exit_popup_events table been created?', 500)
  }
})
