// Platform console: how the home page policy check is being used. Owner only. Mounted at /admin/home-policy-test.
//   GET /   totals, a 30 day chart, claims (sign ups), settings, how often a regulation was matched, averages and the latest checks.
// It reads counts, never findings. After 7 days an unclaimed check has no name or findings left, only its counts.
import { Router, Request, Response } from 'express'
import { ok, err } from '../lib/response'
import { prisma } from '../db/client'
import { requirePlatformAdmin } from '../middleware/auth'
import { settingName } from '../services/policy-check/engine'
import { enabled } from './policy-check-public'

export const policyCheckAdminRouter = Router()
policyCheckAdminRouter.use(requirePlatformAdmin)

const DAY = 86_400_000
const dayKey = (d: Date) => d.toISOString().slice(0, 10)

policyCheckAdminRouter.get('/', async (_req: Request, res: Response) => {
  try {
    const since = new Date(Date.now() - 90 * DAY)
    const rows: any[] = await (prisma as any).policyCheckTrial.findMany({
      where: { created_at: { gte: since } }, orderBy: { created_at: 'desc' }, take: 5000,
      select: { token: true, created_at: true, completed_at: true, status: true, setting: true, counts: true, tenant_id: true, policy_name: true },
    })
    const now = Date.now()
    const within = (r: any, ms: number) => now - new Date(r.created_at).getTime() < ms
    const startOfToday = new Date(); startOfToday.setUTCHours(0, 0, 0, 0)
    const done = rows.filter(r => r.status === 'done')
    const claimed = rows.filter(r => r.tenant_id)
    const matched = done.filter(r => (r.counts?.regs_checked ?? 0) > 0).length
    const avg = (k: string) => done.length ? Math.round((done.reduce((n, r) => n + (Number(r.counts?.[k]) || 0), 0) / done.length) * 10) / 10 : 0

    const days: Record<string, { day: string; started: number; done: number; claimed: number }> = {}
    for (let i = 29; i >= 0; i--) { const k = dayKey(new Date(now - i * DAY)); days[k] = { day: k, started: 0, done: 0, claimed: 0 } }
    for (const r of rows) { const d = days[dayKey(new Date(r.created_at))]; if (!d) continue; d.started++; if (r.status === 'done') d.done++; if (r.tenant_id) d.claimed++ }

    const bySetting: Record<string, { setting: string; label: string; count: number; claimed: number }> = {}
    for (const r of rows) { const s = (bySetting[r.setting] ??= { setting: r.setting, label: settingName(r.setting), count: 0, claimed: 0 }); s.count++; if (r.tenant_id) s.claimed++ }

    ok(res, {
      enabled: enabled(),
      cap: { daily: Number(process.env.POLICY_CHECK_DAILY_CAP ?? 100), used_today: rows.filter(r => new Date(r.created_at) >= startOfToday).length },
      totals: {
        all: rows.length, today: rows.filter(r => new Date(r.created_at) >= startOfToday).length, d7: rows.filter(r => within(r, 7 * DAY)).length, d30: rows.filter(r => within(r, 30 * DAY)).length,
        done: done.length, failed: rows.filter(r => r.status === 'failed').length, running: rows.filter(r => r.status === 'running').length,
        claimed: claimed.length, claim_rate: done.length ? Math.round((claimed.length / done.length) * 1000) / 10 : 0,
      },
      matching: { matched, not_matched: done.length - matched, match_rate: done.length ? Math.round((matched / done.length) * 1000) / 10 : 0 },
      averages: { things_to_look_at: avg('total'), points_missing: avg('points_missing'), out_of_date: avg('out_of_date'), wording: avg('wording') },
      by_day: Object.values(days),
      by_setting: Object.values(bySetting).sort((a, b) => b.count - a.count),
      recent: rows.slice(0, 40).map(r => ({
        at: r.created_at, status: r.status, setting: settingName(r.setting), policy_name: r.policy_name || '(cleared after 7 days)', total: r.counts?.total ?? null,
        regs_checked: r.counts?.regs_checked ?? null, reg_names: r.counts?.reg_names ?? [], claimed: !!r.tenant_id,
      })),
      note: 'Counts only. Names and findings are cleared 7 days after a check unless the visitor created an account.',
    })
  } catch (e: any) {
    console.error('[policy-check-admin]', String(e?.message ?? e).slice(0, 200))
    err(res, 'ERROR', 'Could not load the policy check numbers.', 500)
  }
})
