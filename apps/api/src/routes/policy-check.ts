// A visitor's policy check, once they have an account. Mounted at /policy-check after sign in.
//   GET  /:token         the FULL result, only for the account that claimed it
//   POST /:token/claim   claim an unclaimed finished check for this account (first account wins)
import { Router, Request, Response } from 'express'
import { ok, err } from '../lib/response'
import { prisma } from '../db/client'
import { settingName } from '../services/policy-check/engine'

export const policyCheckRouter = Router()
const tenantOf = (req: Request): string => (req as any).user.tenant_id
const tokenOk = (t: unknown): t is string => typeof t === 'string' && /^[a-f0-9]{48}$/.test(t)

policyCheckRouter.get('/:token', async (req: Request, res: Response) => {
  if (!tokenOk(req.params.token)) { err(res, 'NOT_FOUND', 'Not found.', 404); return }
  const t = await (prisma as any).policyCheckTrial.findUnique({ where: { token: req.params.token } })
  if (!t || t.tenant_id !== tenantOf(req)) { err(res, 'NOT_FOUND', 'That policy check was not found. It may have expired.', 404); return }
  ok(res, { token: t.token, status: t.status, policy_name: t.policy_name, setting_label: settingName(t.setting), counts: t.counts, result: t.result, checked_at: t.completed_at })
})

policyCheckRouter.post('/:token/claim', async (req: Request, res: Response) => {
  if (!tokenOk(req.params.token)) { err(res, 'NOT_FOUND', 'Not found.', 404); return }
  const r = await (prisma as any).policyCheckTrial.updateMany({ where: { token: req.params.token, tenant_id: null, status: 'done' }, data: { tenant_id: tenantOf(req), claimed_at: new Date() } })
  const t = await (prisma as any).policyCheckTrial.findUnique({ where: { token: req.params.token }, select: { tenant_id: true } })
  if (!t || t.tenant_id !== tenantOf(req)) { err(res, 'NOT_FOUND', 'That policy check was not found. It may have expired.', 404); return }
  ok(res, { claimed: r.count > 0 || true })
})
