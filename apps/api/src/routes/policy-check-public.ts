// The home page policy check, for visitors with no account. Mounted at /public/policy-check (rate limited, before sign in).
//   GET  /config        { enabled, turnstile_site_key, settings }
//   POST /              multipart: file, setting, consent, company_website (honeypot), cf_token -> { token }
//   POST /:token/step   runs the next step -> the snapshot
//   GET  /:token        the snapshot: step names and, when finished, COUNTS ONLY. Findings are never returned here.
// Dark launch: nothing works until POLICY_CHECK_ENABLED=true. Cost is bounded by: a bot check (Turnstile when its keys are set), a
// honeypot, two checks a day per visitor, a daily cap for everyone, 5 MB and 40,000 characters per policy, and a mandatory virus scan.
import { Router, Request, Response } from 'express'
import multer from 'multer'
import crypto from 'crypto'
import { ok, err } from '../lib/response'
import { prisma } from '../db/client'
import { scanBuffer } from '../services/security/malware-scan'
import { extractText, isSupportedMimeType, type SupportedMimeType } from '../services/rag/extractor'
import { CARE_SETTINGS, SETTING_LABELS } from '../lib/care-setting'
import { BASE_PLAN, MAX_TEXT_CHARS, isFinished, isSetting, looksLikePolicy, runNext, settingName, type PlanStep } from '../services/policy-check/engine'

export const policyCheckPublicRouter = Router()

export const enabled = () => (process.env.POLICY_CHECK_ENABLED ?? 'false').toLowerCase() === 'true'
const DAILY_CAP = () => Number(process.env.POLICY_CHECK_DAILY_CAP ?? 100)
const PER_VISITOR_PER_DAY = 2
const RETENTION_DAYS = 7
const DAY = 86_400_000

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 6, fieldSize: 2000 } })

/** The file's type from its name and its real first bytes. Anything that disagrees is refused. */
export function sniff(name: string, buf: Buffer): SupportedMimeType | null {
  const ext = (name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]) ?? ''
  const zip = buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04
  if (ext === 'pdf' && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf'
  if (ext === 'docx' && zip) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  if (ext === 'odt' && zip) return 'application/vnd.oasis.opendocument.text'
  if ((ext === 'txt' || ext === 'md') && !buf.subarray(0, 2000).includes(0)) return 'text/plain'
  return null
}

/** IP addresses (POLICY_CHECK_ALLOW_IPS, comma separated) that skip the two a day limit, for the owner's own testing. The daily cap, the virus scan and the bot check still apply. The addresses live in the setting, never in the code. */
export function allowedIp(ip: string | undefined, list = process.env.POLICY_CHECK_ALLOW_IPS ?? ''): boolean {
  const clean = (s: string) => s.trim().replace(/^::ffff:/i, '')
  const me = clean(ip ?? '')
  return !!me && list.split(',').map(clean).filter(Boolean).includes(me)
}

const ipHash = (req: Request) => crypto.createHash('sha256').update(`${req.ip ?? ''}|${process.env.JWT_SECRET ?? 'policy-check'}`).digest('hex').slice(0, 40)

async function botOk(token: string | undefined, ip: string | undefined): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY
  if (!secret) return true   // not set up yet: the other protections still apply
  if (!token) return false
  try {
    const body = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) })
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body })
    return !!((await r.json()) as any)?.success
  } catch { return false }   // fail closed
}

/** What a visitor may see: where the check is up to and, once finished, counts. Never a finding. */
function snapshot(t: any) {
  const plan: PlanStep[] = Array.isArray(t.plan) ? t.plan : []
  const done = plan.filter(p => p.state === 'done' || p.state === 'skipped').length
  const finished = t.status === 'done'
  return {
    token: t.token, status: t.status, policy_name: t.policy_name, setting: t.setting, setting_label: settingName(t.setting),
    steps: plan.map(p => ({ label: p.label, state: p.state })), progress: { done, total: plan.length },
    counts: finished ? t.counts : null,
    error: t.status === 'failed' ? 'We could not finish checking that policy. Please try again, or create a free account and upload it there.' : null,
  }
}

async function sweep(): Promise<void> {
  const week = new Date(Date.now() - RETENTION_DAYS * DAY), day = new Date(Date.now() - DAY)
  // After 7 days an unclaimed check keeps only its counts, so the platform can still see usage: the name, findings and steps are scrubbed. Never deleted outright.
  await (prisma as any).policyCheckTrial.updateMany({ where: { created_at: { lt: week }, tenant_id: null, policy_name: { not: '' } }, data: { policy_name: '', result: {}, plan: [], state: {} } }).catch(() => undefined)
  await (prisma as any).policyCheckTrial.updateMany({ where: { created_at: { lt: day }, text_body: { not: null } }, data: { text_body: null } }).catch(() => undefined)
}

policyCheckPublicRouter.get('/config', (_req, res) => {
  ok(res, { enabled: enabled(), turnstile_site_key: process.env.TURNSTILE_SITE_KEY ?? null, settings: CARE_SETTINGS.map(k => ({ key: k, label: SETTING_LABELS[k] })) })
})

policyCheckPublicRouter.post('/', (req, res, next) => { if (!enabled()) { err(res, 'NOT_FOUND', 'Not found.', 404); return } next() }, upload.single('file'), async (req: Request, res: Response) => {
  try {
    const file = req.file
    const setting = String(req.body?.setting ?? '')
    if (String(req.body?.company_website ?? '').trim()) { err(res, 'INVALID', 'Something went wrong. Please try again.', 400); return }   // the honeypot
    if (req.body?.consent !== 'yes') { err(res, 'CONSENT', 'Please tick the box to confirm you are happy for us to check this policy.', 400); return }
    if (!isSetting(setting)) { err(res, 'SETTING', 'Please choose the type of service you run.', 400); return }
    if (!file) { err(res, 'NO_FILE', 'Please choose a policy to upload.', 400); return }
    if (!(await botOk(String(req.body?.cf_token ?? '') || undefined, req.ip))) { err(res, 'BOT_CHECK', 'We could not confirm you are a person. Please refresh and try again.', 400); return }

    void sweep()
    const since = new Date(Date.now() - DAY)
    if ((await (prisma as any).policyCheckTrial.count({ where: { created_at: { gte: since } } })) >= DAILY_CAP()) { err(res, 'BUSY', 'The policy check is very busy today. Please try again tomorrow, or create a free account and upload your policy there.', 503); return }
    if (!allowedIp(req.ip) && (await (prisma as any).policyCheckTrial.count({ where: { ip_hash: ipHash(req), created_at: { gte: since } } })) >= PER_VISITOR_PER_DAY) { err(res, 'LIMIT', 'You have used today\'s free policy checks. Create a free account to check more.', 429); return }

    const mime = sniff(file.originalname, file.buffer)
    if (!mime || !isSupportedMimeType(mime)) { err(res, 'FILE_TYPE', 'Please upload a Word (.docx), PDF, or text file.', 400); return }
    const scan = await scanBuffer(file.buffer, file.originalname)
    if (scan.status === 'infected') { err(res, 'MALWARE_DETECTED', 'That file was flagged by the virus scanner and was not used.', 400); return }
    if (scan.status !== 'clean' && process.env.POLICY_CHECK_ALLOW_UNSCANNED !== 'true') { err(res, 'SCAN_FAILED', 'The file could not be virus scanned just now, so it was not used. Please try again in a moment.', 503); return }

    let text = ''
    try { text = (await extractText(file.buffer, mime)).replace(/\u0000/g, '').trim() } catch { text = '' }
    const name = file.originalname.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Your policy'
    const verdict = looksLikePolicy(name, text)
    if (!verdict.ok) { err(res, 'NOT_A_POLICY', verdict.reason!, 400); return }

    const token = crypto.randomBytes(24).toString('hex')
    const body = text.slice(0, MAX_TEXT_CHARS)
    const row = await (prisma as any).policyCheckTrial.create({ data: {
      token, setting, policy_name: name, text_body: body, status: 'running', plan: BASE_PLAN.map(p => ({ ...p })), state: {}, counts: {}, result: {}, ip_hash: ipHash(req),
    } })
    ok(res, snapshot(row), 201)
  } catch (e: any) {
    console.error('[policy-check] upload failed:', String(e?.message ?? e).slice(0, 200))
    err(res, 'ERROR', 'Something went wrong with that file. Please try again.', 500)
  }
})

const tokenOk = (t: unknown): t is string => typeof t === 'string' && /^[a-f0-9]{48}$/.test(t)

policyCheckPublicRouter.get('/:token', async (req, res) => {
  if (!enabled() || !tokenOk(req.params.token)) { err(res, 'NOT_FOUND', 'Not found.', 404); return }
  const t = await (prisma as any).policyCheckTrial.findUnique({ where: { token: req.params.token } })
  if (!t) { err(res, 'NOT_FOUND', 'Not found.', 404); return }
  ok(res, snapshot(t))
})

policyCheckPublicRouter.post('/:token/step', async (req, res) => {
  if (!enabled() || !tokenOk(req.params.token)) { err(res, 'NOT_FOUND', 'Not found.', 404); return }
  const db = (prisma as any).policyCheckTrial
  const found = await db.findUnique({ where: { token: req.params.token } })
  if (!found) { err(res, 'NOT_FOUND', 'Not found.', 404); return }
  if (found.status !== 'running') { ok(res, snapshot(found)); return }
  // One step at a time per check: a lock that clears itself after 5 minutes if a run dies.
  const locked = await db.updateMany({ where: { id: found.id, OR: [{ locked_at: null }, { locked_at: { lt: new Date(Date.now() - 5 * 60_000) } }] }, data: { locked_at: new Date() } })
  if (!locked.count) { ok(res, snapshot(found)); return }
  const t = { id: found.id, setting: found.setting, policy_name: found.policy_name, text_body: found.text_body as string | null, plan: found.plan as PlanStep[], state: found.state ?? {}, counts: found.counts ?? {}, result: found.result ?? {} }
  try {
    await runNext(t as any)
  } catch (e: any) {
    const stuck = t.plan.find(p => p.state === 'running')
    const attempts = (t.state.attempts ??= {}); const k = stuck?.key ?? '?'; attempts[k] = (attempts[k] ?? 0) + 1
    if (stuck) stuck.state = attempts[k] >= 2 ? 'skipped' : 'todo'   // one retry, then carry on without that part rather than invent a result
    console.error('[policy-check] step failed:', k, String(e?.message ?? e).slice(0, 160))
  }
  const finished = isFinished(t.plan)
  const engineRan = t.plan.some(p => (p.key.startsWith('cov:') || p.key === 'outofdate' || p.key === 'wording') && p.state === 'done')
  const status = finished ? (engineRan ? 'done' : 'failed') : 'running'
  const row = await db.update({ where: { id: found.id }, data: {
    plan: t.plan, state: t.state, counts: t.counts, result: t.result, status, locked_at: null,
    ...(finished ? { completed_at: new Date(), text_body: null } : {}),   // the policy text is erased the moment the check ends
  } })
  ok(res, snapshot(row))
})
