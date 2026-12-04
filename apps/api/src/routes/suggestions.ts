// CareStream Suggestions — a deterministic rules engine that reads the tenant's
// live account state and returns prioritised guidance for the console.
//
// GET  /suggestions             → { suggestions: [...], total } (priority 1 = most important)
// POST /suggestions/:key/dismiss → { dismissed: true } (tenant-wide, hides the rule for 30 days)
//
// Ordering: category priority compliance < training < engagement < onboarding
// < features < setup; within a category the fixed rule order below. Everything
// is computed from cheap count/group queries in one Promise.all — no AI calls.

import { Router, Request, Response } from 'express'
import { missingPolicies } from '../services/analytics/missing-policies'
import { prisma } from '../db/client'
import { getTenantId } from '../db/tenant-context'
import { requireAdmin } from '../middleware/auth'
import { ok, err } from '../lib/response'
import { getAnnualLicenseUsage, getAiCreditUsage } from '../lib/plan-limits'
import { policiesDueForReview } from '../services/analytics/policy-adoption'

export const suggestionsRouter = Router()

type Category = 'setup' | 'compliance' | 'training' | 'engagement' | 'onboarding' | 'features'

interface SuggestionDetail {
  label: string
  href?: string | null
}

interface Suggestion {
  key:       string
  category:  Category
  priority:  number
  title:     string
  body:      string
  cta_label: string
  href:      string
  details?:  SuggestionDetail[]   // up to 5 named items the tenant can act on
  more?:     number               // how many further items exist beyond the 5 shown
}

const DAY = 86_400_000
const DISMISS_DAYS = 30

// Every rule key the engine can emit (also validates the dismiss endpoint).
const RULE_KEYS = new Set([
  'setup_incomplete', 'publish_pending', 'gaps_stale', 'policies_due_review',
  'pipeline_unfinished', 'supervisions_overdue', 'appraisals_overdue', 'workforce_records',
  'training_not_started', 'training_expired', 'staff_no_training', 'allocation_unused',
  'staff_not_in_hub', 'hub_quiet', 'staff_no_role',
  'roles_without_onboarding', 'onboarding_stalled',
  'cqc_prep_unused', 'no_audit_this_month', 'f2f_unused', 'credits_low',
  'audit_actions_overdue', 'audit_actions_unassigned', 'audits_ongoing', 'audits_required', 'audits_missed',
])

// Rules the training-only gateway tier still gets (everything else needs full CareStream).
const TRAINING_ONLY_KEYS = new Set([
  'training_not_started', 'training_expired', 'allocation_unused', 'staff_not_in_hub', 'staff_no_role',
])

const SECTION_LABELS: Record<string, string> = {
  coverage:    'regulation coverage',
  out_of_date: 'out of date',
  wording:     'CQC wording',
  consistency: 'consistency',
}

const PIPELINE_CHECK_LABELS: Record<string, string> = {
  out_of_date: 'the out of date check',
  consistency: 'the consistency check',
  wording:     'the CQC wording check',
}

// "a", "a or b", "a, b or c"
function joinOr(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} or ${items[items.length - 1]}`
}

// Workforce credential types + status derivation — mirrors routes/workforce.ts.
const CREDENTIAL_TYPES = ['dbs', 'right_to_work', 'passport', 'professional_registration', 'reference'] as const

// Readable credential names for detail labels.
const CREDENTIAL_LABELS: Record<string, string> = {
  dbs:                       'DBS check',
  right_to_work:             'Right to work',
  passport:                  'Passport',
  professional_registration: 'Professional registration',
  reference:                 'Reference',
}

// UK short date for detail labels, e.g. "12 Aug" (fixed month names — locale-proof).
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function ukDate(d: Date | string): string {
  const dt = new Date(d)
  return `${dt.getDate()} ${MONTHS[dt.getMonth()]}`
}

// Start of the current schedule period for an audit template's frequency
// (null = 'periodic'/unknown, which has no schedule to be due or missed).
function periodStart(freq: string, d: Date): Date | null {
  const y = d.getFullYear(), m = d.getMonth()
  if (freq === 'daily')     return new Date(y, m, d.getDate())
  if (freq === 'weekly')    { const dow = (d.getDay() + 6) % 7; return new Date(y, m, d.getDate() - dow) }
  if (freq === 'monthly')   return new Date(y, m, 1)
  if (freq === 'quarterly') return new Date(y, Math.floor(m / 3) * 3, 1)
  return null
}
function prevPeriodStart(freq: string, cur: Date): Date | null {
  if (freq === 'daily')     return new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() - 1)
  if (freq === 'weekly')    return new Date(cur.getFullYear(), cur.getMonth(), cur.getDate() - 7)
  if (freq === 'monthly')   return new Date(cur.getFullYear(), cur.getMonth() - 1, 1)
  if (freq === 'quarterly') return new Date(cur.getFullYear(), cur.getMonth() - 3, 1)
  return null
}

function credentialStatus(type: string, present: boolean, expiresAt: Date | null, now: number): string {
  if (!present) return 'missing' // reference "outstanding" also counts as missing in the register summary
  if (type === 'reference') return 'valid'
  if (!expiresAt) return 'valid'
  const ms = new Date(expiresAt).getTime()
  if (ms < now) return 'expired'
  return (ms - now) / DAY <= 30 ? 'expiring' : 'valid'
}

// Supervision/appraisal cell status — mirrors buildCell in routes/workforce.ts
// (we only need overdue vs none here).
function supervisionStatus(records: Array<{ held_on: Date; next_due: Date | null }>, now: number): string {
  if (!records.length) return 'none'
  const sorted = records.slice().sort((a, b) => new Date(b.held_on).getTime() - new Date(a.held_on).getTime())
  const past     = sorted.find(r => new Date(r.held_on).getTime() <= now) ?? null
  const upcoming = sorted.some(r => new Date(r.held_on).getTime() > now)
  const nextDue  = past?.next_due ?? sorted[0]?.next_due ?? null
  if (upcoming) return 'booked'
  if (nextDue) {
    const ms = new Date(nextDue).getTime() - now
    return ms < 0 ? 'overdue' : (ms <= 30 * DAY ? 'due_soon' : 'ok')
  }
  return past ? 'ok' : 'none'
}

// ─── GET /suggestions ─────────────────────────────────────────────────────────

suggestionsRouter.get('/', requireAdmin, async (_req: Request, res: Response) => {
  const tenantId = getTenantId()
  try {
    const tenant = await (prisma as any).tenant.findUnique({
      where:  { id: tenantId },
      select: {
        tier: true,
        plan: {
          select: {
            has_face_to_face:             true,
            has_workforce_compliance:     true,
            has_supervisions:             true,
            monthly_annual_license_limit: true,
            monthly_ai_credit_limit:      true,
          },
        },
      },
    })
    if (!tenant) { err(res, 'NOT_FOUND', 'Tenant not found.', 404); return }

    const trainingOnly = tenant.tier === 'training_only'
    const plan         = tenant.plan ?? null
    const hasWorkforce = !trainingOnly && !!plan?.has_workforce_compliance
    // Supervisions and appraisals are on Starter, Professional and Enterprise; the credentials register (DBS and so on) is Enterprise only.
    const hasSupervisions = !trainingOnly && (!!plan?.has_supervisions || !!plan?.has_workforce_compliance)
    const hasF2F       = !trainingOnly && !!plan?.has_face_to_face
    const hasAllocation = plan?.monthly_annual_license_limit != null
    const hasCreditLimit = !trainingOnly && plan?.monthly_ai_credit_limit != null

    const nowMs      = Date.now()
    const now        = new Date(nowMs)
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
    const cut14      = new Date(nowMs - 14 * DAY)
    const cut21      = new Date(nowMs - 21 * DAY)
    const cut30      = new Date(nowMs - DISMISS_DAYS * DAY)

    const [
      dismissedRows,
      // shared staff counts (both tiers)
      staffActive, staffNeverLoggedIn, staffNoRole,
      // training (both tiers)
      trainingNotStarted, trainingExpiredGroups,
      annualUsage,
      // full tier only from here down (null on training_only)
      staffNoTraining,
      policyCount, gapsRuns, coverageCount, enrollmentTotal, flowCount, activeUserCount, queryTotal,
      queryRecent,
      pendingChangeGroups, publishedDocs, activePolicyDates,
      dueReview,
      roleGroups, activeFlows, incompleteOnboarding,
      cqcDeliveryCount, auditsThisMonth,
      openActionRows, ongoingRunRows, auditLastCompletedGroups,
      f2fSessionCount,
      creditUsage,
      workforceUsers, supervisionRows, credentialRows,
      // take-5 detail rows for the named-specifics drawer
      trainingNotStartedRows, trainingExpiredRows, staffNoTrainingRows,
      staffNotInHubRows, staffNoRoleRows, pendingDocRows,
    ] = await Promise.all([
      (prisma as any).suggestionDismissal.findMany({
        where:  { tenant_id: tenantId, dismissed_at: { gte: cut30 } },
        select: { rule_key: true },
      }),
      (prisma as any).user.count({ where: { tenant_id: tenantId, is_active: true, role: 'staff' } }),
      (prisma as any).user.count({ where: { tenant_id: tenantId, is_active: true, role: 'staff', first_login_at: null } }),
      (prisma as any).user.count({ where: { tenant_id: tenantId, is_active: true, role: 'staff', OR: [{ job_role: null }, { job_role: '' }] } }),
      (prisma as any).trainingEnrollment.count({
        where: { tenant_id: tenantId, status: { in: ['not_started', 'pending'] }, created_at: { lt: cut21 } },
      }),
      // Distinct staff with an expired enrollment. NB a renewed enrollment leaves the old
      // expired row behind, so this can slightly overcount mid-renewal — acceptable for a nudge.
      (prisma as any).trainingEnrollment.groupBy({
        by:    ['user_id'],
        where: { tenant_id: tenantId, OR: [{ status: 'expired' }, { expires_at: { lt: now } }] },
      }),
      hasAllocation ? getAnnualLicenseUsage(tenantId) : null,
      trainingOnly ? null : (prisma as any).user.count({
        where: { tenant_id: tenantId, is_active: true, role: 'staff', training_enrollments: { none: {} } },
      }),
      trainingOnly ? null : (prisma as any).policy.count({ where: { tenant_id: tenantId, status: { not: 'archived' } } }),
      trainingOnly ? null : (prisma as any).gapsSectionRun.findMany({ where: { tenant_id: tenantId } }),
      trainingOnly ? null : (prisma as any).regulationCoverage.count({ where: { tenant_id: tenantId } }),
      trainingOnly ? null : (prisma as any).trainingEnrollment.count({ where: { tenant_id: tenantId } }),
      trainingOnly ? null : (prisma as any).onboardingFlow.count({ where: { tenant_id: tenantId } }),
      trainingOnly ? null : (prisma as any).user.count({ where: { tenant_id: tenantId, is_active: true } }),
      trainingOnly ? null : (prisma as any).queryRecord.count({ where: { tenant_id: tenantId } }),
      trainingOnly ? null : (prisma as any).queryRecord.count({ where: { tenant_id: tenantId, created_at: { gte: cut14 } } }),
      trainingOnly ? null : (prisma as any).policyDocumentChange.groupBy({
        by:     ['document_id'],
        where:  { tenant_id: tenantId, published: false, reverted: false },
        _count: { _all: true },
      }),
      trainingOnly ? null : (prisma as any).policyDocument.findMany({
        where:  { tenant_id: tenantId, published_at: { not: null } },
        select: { policy_id: true, published_at: true },
      }),
      trainingOnly ? null : (prisma as any).policy.findMany({
        where:  { tenant_id: tenantId, status: 'active' },
        select: { name: true, created_at: true },
      }),
      trainingOnly ? null : policiesDueForReview(tenantId),
      trainingOnly ? null : (prisma as any).user.groupBy({
        by:     ['job_role'],
        where:  { tenant_id: tenantId, is_active: true, role: 'staff', NOT: [{ job_role: null }, { job_role: '' }] },
        _count: { _all: true },
      }),
      trainingOnly ? null : (prisma as any).onboardingFlow.findMany({
        where:  { tenant_id: tenantId, is_active: true },
        select: { job_roles: true },
      }),
      trainingOnly ? null : (prisma as any).onboardingEnrollment.findMany({
        where:  { tenant_id: tenantId, completed_at: null },
        select: {
          id: true, user_id: true, enrolled_at: true,
          user: { select: { name: true } }, flow: { select: { name: true } },
        },
      }),
      trainingOnly ? null : (prisma as any).cqcStaffDelivery.count({ where: { tenant_id: tenantId } }),
      trainingOnly ? null : (prisma as any).auditRun.count({ where: { tenant_id: tenantId, created_at: { gte: monthStart } } }),
      // Open audit-plan actions (who owns them, are they done) — modest volume.
      trainingOnly ? null : (prisma as any).auditAction.findMany({
        where:  { tenant_id: tenantId, status: { not: 'done' } },
        select: {
          id: true, run_id: true, description: true, due_date: true,
          assigned_to: true, is_external: true, external_name: true,
          run: { select: { action_plan_status: true, template: { select: { name: true } } } },
        },
      }),
      // Audits started more than 2 days ago and never completed.
      trainingOnly ? null : (prisma as any).auditRun.findMany({
        where:   { tenant_id: tenantId, status: 'in_progress', created_at: { lt: new Date(nowMs - 2 * DAY) } },
        orderBy: { created_at: 'asc' },
        select:  { id: true, created_at: true, auditor_name: true, template: { select: { name: true } } },
      }),
      // Last completed run per template — drives required (due this period) and missed (skipped last period).
      trainingOnly ? null : (prisma as any).auditRun.groupBy({
        by:    ['template_id'],
        where: { tenant_id: tenantId, status: 'completed' },
        _max:  { completed_at: true },
      }),
      hasF2F ? (prisma as any).faceToFaceSession.count({ where: { tenant_id: tenantId } }) : null,
      hasCreditLimit ? getAiCreditUsage(tenantId) : null,
      hasSupervisions ? (prisma as any).user.findMany({
        where: { tenant_id: tenantId, is_active: true }, orderBy: { name: 'asc' }, select: { id: true, name: true },
      }) : null,
      hasSupervisions ? (prisma as any).staffSupervision.findMany({
        where:  { tenant_id: tenantId },
        select: { user_id: true, type: true, held_on: true, next_due: true },
      }) : null,
      hasWorkforce ? (prisma as any).staffCredential.findMany({
        where:  { tenant_id: tenantId },
        select: { user_id: true, type: true, expires_at: true, reference: true, issued_at: true, notes: true, evidence_key: true },
      }) : null,
      // Detail rows — same filters as the counts above, capped at 5 each.
      (prisma as any).trainingEnrollment.findMany({
        where:   { tenant_id: tenantId, status: { in: ['not_started', 'pending'] }, created_at: { lt: cut21 } },
        orderBy: { created_at: 'asc' },
        take:    5,
        select:  { user_id: true, user: { select: { name: true } }, module: { select: { name: true } } },
      }),
      (prisma as any).trainingEnrollment.findMany({
        where:   { tenant_id: tenantId, OR: [{ status: 'expired' }, { expires_at: { lt: now } }] },
        orderBy: { expires_at: 'asc' },
        take:    5,
        select:  { user_id: true, expires_at: true, user: { select: { name: true } }, module: { select: { name: true } } },
      }),
      trainingOnly ? null : (prisma as any).user.findMany({
        where:   { tenant_id: tenantId, is_active: true, role: 'staff', training_enrollments: { none: {} } },
        orderBy: { name: 'asc' }, take: 5, select: { id: true, name: true },
      }),
      (prisma as any).user.findMany({
        where:   { tenant_id: tenantId, is_active: true, role: 'staff', first_login_at: null },
        orderBy: { name: 'asc' }, take: 5, select: { id: true, name: true },
      }),
      (prisma as any).user.findMany({
        where:   { tenant_id: tenantId, is_active: true, role: 'staff', OR: [{ job_role: null }, { job_role: '' }] },
        orderBy: { name: 'asc' }, take: 5, select: { id: true, name: true },
      }),
      // Docs with unpublished adopted changes (id → policy_id, for names in rule 2)
      trainingOnly ? null : (prisma as any).policyDocument.findMany({
        where:  { tenant_id: tenantId, changes: { some: { published: false, reverted: false } } },
        select: { id: true, policy_id: true },
      }),
    ])

    // ── Shared prep (in-memory, over rows already loaded) ─────────────────────

    // Rule 2 — docs with unpublished adopted changes, most changes first
    const changeGroups = (pendingChangeGroups as any[]) ?? []
    const pendingByDoc = new Map<string, number>(changeGroups.map(g => [g.document_id, g._count?._all ?? 0]))
    const pendingTopDocs = ((pendingDocRows as any[]) ?? [])
      .map(d => ({ policy_id: d.policy_id as string, count: pendingByDoc.get(d.id) ?? 0 }))
      .filter(d => d.count > 0)
      .sort((a, b) => b.count - a.count)
      .slice(0, 5)

    // Rule 3 — staleness per section (mirrors GET /analytics/gaps/pipeline)
    const runs   = (gapsRuns as any[]) ?? []
    const ranAt  = new Map<string, Date>(runs.map(r => [r.section, r.ran_at]))
    const docs   = (publishedDocs as any[]) ?? []
    const added  = (activePolicyDates as any[]) ?? []
    const staleSections: Array<{ section: string; count: number }> = []
    for (const section of ['coverage', 'out_of_date', 'wording', 'consistency']) {
      const ran = ranAt.get(section)
      if (!ran) continue
      const count = docs.filter(d => d.published_at > ran).length + added.filter(p => p.created_at > ran).length
      if (count > 0) staleSections.push({ section, count })
    }
    const worstStale = staleSections.length > 0
      ? staleSections.reduce((a, b) => (b.count > a.count ? b : a))
      : null
    let staleItems: Array<{ policy_id?: string; name?: string; date: Date }> = []
    if (worstStale) {
      const ran = ranAt.get(worstStale.section)!
      staleItems = [
        ...docs.filter(d => d.published_at > ran).map(d => ({ policy_id: d.policy_id as string, date: d.published_at as Date })),
        ...added.filter(p => p.created_at > ran).map(p => ({ name: p.name as string, date: p.created_at as Date })),
      ]
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .slice(0, 5)
    }

    // Rule 13 — held job roles with no active onboarding flow, largest first
    const flows = (activeFlows as any[]) ?? []
    const coversAll = flows.some(f => (f.job_roles ?? []).length === 0)
    const coveredRoles = new Set<string>(flows.flatMap(f => (f.job_roles ?? []) as string[]))
    const uncoveredRoles = coversAll ? [] : (((roleGroups as any[]) ?? [])
      .filter(g => g.job_role && !coveredRoles.has(g.job_role))
      .sort((a, b) => (b._count?._all ?? 0) - (a._count?._all ?? 0)))
    const topUncovered = uncoveredRoles[0] ?? null

    // ── Dependent lookups (batched, only when their rule can fire) ────────────
    // Latest progress per open onboarding enrollment (rule 14), policy names for
    // the pending/stale detail items (rules 2-3), members of the top uncovered
    // role (rule 13). No per-item round trips.
    const openOnboarding = (!trainingOnly && incompleteOnboarding) ? (incompleteOnboarding as any[]) : []
    const detailPolicyIds = Array.from(new Set([
      ...pendingTopDocs.map(d => d.policy_id),
      ...staleItems.map(i => i.policy_id),
    ].filter(Boolean))) as string[]
    const auditTemplateIds = ((auditLastCompletedGroups as any[]) ?? []).map(g => g.template_id)
    const [progressGroups, namedPolicyRows, roleMemberRows, auditTemplateRows] = await Promise.all([
      openOnboarding.length > 0 ? (prisma as any).onboardingProgress.groupBy({
        by:    ['enrollment_id'],
        where: { enrollment_id: { in: openOnboarding.map(r => r.id) } },
        _max:  { completed_at: true },
      }) : null,
      detailPolicyIds.length > 0 ? (prisma as any).policy.findMany({
        where:  { id: { in: detailPolicyIds }, tenant_id: tenantId },
        select: { id: true, name: true },
      }) : null,
      (!trainingOnly && topUncovered) ? (prisma as any).user.findMany({
        where:   { tenant_id: tenantId, is_active: true, role: 'staff', job_role: topUncovered.job_role },
        orderBy: { name: 'asc' }, take: 5, select: { id: true, name: true },
      }) : null,
      auditTemplateIds.length > 0 ? (prisma as any).auditTemplate.findMany({
        where:  { id: { in: auditTemplateIds } },
        select: { id: true, name: true, frequency: true, is_active: true },
      }) : null,
    ])
    const policyNameById = new Map<string, string>(((namedPolicyRows as any[]) ?? []).map(p => [p.id, p.name]))

    // Rule 14 — open onboarding enrollments with no progress in 14+ days
    let onboardingStalled = 0
    const stalledItems: Array<{ user_id: string; name: string; flow: string; anchor: number }> = []
    if (openOnboarding.length > 0) {
      const lastByEnrollment = new Map<string, Date | null>(
        ((progressGroups as any[]) ?? []).map(p => [p.enrollment_id, p._max?.completed_at ?? null]),
      )
      const stalledUsers = new Set<string>()
      for (const e of openOnboarding) {
        const last = lastByEnrollment.get(e.id) ?? null
        const anchor = last ?? e.enrolled_at
        const anchorMs = new Date(anchor).getTime()
        if (anchorMs < cut14.getTime()) {
          if (!stalledUsers.has(e.user_id)) {
            stalledItems.push({
              user_id: e.user_id,
              name:    e.user?.name ?? 'Staff member',
              flow:    e.flow?.name ?? 'Onboarding',
              anchor:  anchorMs,
            })
          }
          stalledUsers.add(e.user_id)
        }
      }
      onboardingStalled = stalledUsers.size
      stalledItems.sort((a, b) => a.anchor - b.anchor) // longest stalled first
    }

    const suggestions: Suggestion[] = []
    // Set when the per-template schedule rules fire, so the generic
    // no-audit-this-month nudge does not double up on them.
    let auditScheduleFired = false
    // details: up to 5 named items; total: the rule's full count (drives `more`).
    const push = (key: string, category: Category, title: string, body: string, cta_label: string, href: string,
                  details?: SuggestionDetail[], total?: number) => {
      const s: Suggestion = { key, category, priority: 0, title, body, cta_label, href }
      if (details && details.length > 0) {
        s.details = details.slice(0, 5)
        const more = Math.max(0, (total ?? s.details.length) - s.details.length)
        if (more > 0) s.more = more
      }
      suggestions.push(s)
    }

    // ── COMPLIANCE ────────────────────────────────────────────────────────────

    if (!trainingOnly) {
      // Rule 2 — adopted but unpublished changes
      const pendingChanges = changeGroups.reduce((sum, g) => sum + (g._count?._all ?? 0), 0)
      const pendingDocs    = changeGroups.length
      if (pendingChanges > 0) {
        push('publish_pending', 'compliance', 'Publish your adopted changes',
          `${pendingChanges} adopted ${pendingChanges === 1 ? 'change' : 'changes'} across ` +
          `${pendingDocs} ${pendingDocs === 1 ? 'policy' : 'policies'} ` +
          `${pendingChanges === 1 ? 'is' : 'are'} waiting to be approved and published. ` +
          'Analyses cannot see them until you publish.',
          'Review and publish', '/policies',
          pendingTopDocs.map(d => ({
            label: `${policyNameById.get(d.policy_id) ?? 'Policy'}: ${d.count} ${d.count === 1 ? 'change' : 'changes'}`,
            href:  null,
          })), pendingDocs)
      }

      // Rule 3 — a gaps section is stale (mirrors GET /analytics/gaps/pipeline staleness)
      if (worstStale) {
        push('gaps_stale', 'compliance', 'Your Gap Analysis is out of date',
          `${worstStale.count} ${worstStale.count === 1 ? 'policy has' : 'policies have'} changed since your ` +
          `${SECTION_LABELS[worstStale.section]} analysis last ran. Re-run it to see your improvement.`,
          'Re-run in Gaps', '/gaps',
          staleItems.map(i => ({
            label: `${i.name ?? (i.policy_id ? policyNameById.get(i.policy_id) : null) ?? 'Policy'}: updated ${ukDate(i.date)}`,
            href:  null,
          })), worstStale.count)
      }

      // Rule 3b — regulations in scope with no policy behind them at all.
      //
      // Ranked above the review reminders on purpose. Everything else in this list is work on
      // a document the home already has; this is a document that does not exist, which is the
      // one thing they cannot fix by editing.
      //
      // Silent when the analysis has never run or is stale, exactly as the /gaps banner is. A
      // suggestion is a claim about their compliance, and a claim we have already decided not
      // to trust has no business being made twice.
      try {
        const missing = await missingPolicies(tenantId)
        if (missing.analysed && !missing.stale && missing.missing.length > 0) {
          const n = missing.missing.length
          push('policies_missing', 'compliance',
            n === 1 ? 'A policy the law requires is missing' : `${n} policies the law requires are missing`,
            `Your policies were read against the regulations that apply to your service. ` +
            `${n === 1 ? 'One regulation has' : `${n} regulations have`} no policy behind ` +
            `${n === 1 ? 'it' : 'them'} at all. This is not wording to improve, it is a document you do not have.`,
            'See what is missing', '/gaps',
            missing.missing.slice(0, 5).map(m => ({
              label: `${m.title}: required by ${m.regulations[0]?.official_name ?? 'a regulation in scope'}`,
              href:  null,
            })), n)
        }
      } catch { /* a suggestion is never worth failing the whole list for */ }

      // Rule 4 — policies due their scheduled review
      const duePolicies = ((dueReview as any)?.policies ?? []) as any[]
      const due = duePolicies.length
      if (due > 0) {
        push('policies_due_review', 'compliance', 'Policies due for review',
          `${due} ${due === 1 ? 'policy is due its' : 'policies are due their'} scheduled review.`,
          'Open Policies', '/policies',
          duePolicies.slice(0, 5).map(p => ({ label: `${p.name}: due ${ukDate(p.next_review_due)}`, href: null })), due)
      }

      // Rule 5 — coverage ran but the other pipeline checks never have
      if (ranAt.has('coverage')) {
        const missing = ['out_of_date', 'consistency', 'wording'].filter(s => !ranAt.has(s))
        if (missing.length > 0) {
          push('pipeline_unfinished', 'compliance', 'Finish the guided pipeline',
            `You have run regulation coverage but not ${joinOr(missing.map(s => PIPELINE_CHECK_LABELS[s]))}. ` +
            'Each check catches different problems.',
            'Open Gaps', '/gaps')
        }
      }

      // Rules 19-20 — supervisions and appraisals (Starter and above); rule 21: the credentials register (Enterprise only)
      if (hasSupervisions && workforceUsers) {
        const users = workforceUsers as any[]
        const byUserType = new Map<string, any[]>()
        for (const r of (supervisionRows as any[]) ?? []) {
          const k = `${r.user_id}|${r.type}`
          const arr = byUserType.get(k) ?? []
          if (arr.length === 0) byUserType.set(k, arr)
          arr.push(r)
        }
        let supervisionsOverdue = 0, appraisalsOverdue = 0, noSupervision = 0, noAppraisal = 0
        const supOverdueItems: SuggestionDetail[] = [], supNeverItems: SuggestionDetail[] = []
        const appOverdueItems: SuggestionDetail[] = [], appNeverItems: SuggestionDetail[] = []
        for (const u of users) {
          const s = supervisionStatus(byUserType.get(`${u.id}|supervision`) ?? [], nowMs)
          const a = supervisionStatus(byUserType.get(`${u.id}|appraisal`) ?? [], nowMs)
          if (s === 'overdue') { supervisionsOverdue++; supOverdueItems.push({ label: `${u.name}: overdue`, href: `/staff/${u.id}` }) }
          if (s === 'none')    { noSupervision++;       supNeverItems.push({ label: `${u.name}: never recorded`, href: `/staff/${u.id}` }) }
          if (a === 'overdue') { appraisalsOverdue++;   appOverdueItems.push({ label: `${u.name}: overdue`, href: `/staff/${u.id}` }) }
          if (a === 'none')    { noAppraisal++;         appNeverItems.push({ label: `${u.name}: never recorded`, href: `/staff/${u.id}` }) }
        }

        // Rule 19 — supervisions overdue / never recorded
        if (supervisionsOverdue > 0 || noSupervision > 0) {
          let body: string
          if (supervisionsOverdue > 0 && noSupervision > 0) {
            body = `${supervisionsOverdue} staff ${supervisionsOverdue === 1 ? 'member is' : 'are'} overdue a supervision ` +
              `and ${noSupervision} ${noSupervision === 1 ? 'has' : 'have'} never had one recorded.`
          } else if (supervisionsOverdue > 0) {
            body = `${supervisionsOverdue} staff ${supervisionsOverdue === 1 ? 'member is' : 'are'} overdue a supervision.`
          } else {
            body = `${noSupervision} staff ${noSupervision === 1 ? 'member has' : 'have'} never had a supervision recorded.`
          }
          push('supervisions_overdue', 'compliance', 'Supervisions overdue',
            `${body} CQC expects regular, documented supervisions.`,
            'Open Supervisions', '/workforce?tab=supervisions',
            [...supOverdueItems, ...supNeverItems], supervisionsOverdue + noSupervision)
        }

        // Rule 20 — appraisals overdue / never recorded
        if (appraisalsOverdue > 0 || noAppraisal > 0) {
          let body: string
          if (appraisalsOverdue > 0 && noAppraisal > 0) {
            body = `${appraisalsOverdue} staff ${appraisalsOverdue === 1 ? 'member is' : 'are'} overdue their annual appraisal ` +
              `and ${noAppraisal} ${noAppraisal === 1 ? 'has' : 'have'} never had one recorded.`
          } else if (appraisalsOverdue > 0) {
            body = `${appraisalsOverdue} staff ${appraisalsOverdue === 1 ? 'member is' : 'are'} overdue their annual appraisal.`
          } else {
            body = `${noAppraisal} staff ${noAppraisal === 1 ? 'member has' : 'have'} never had an appraisal recorded.`
          }
          push('appraisals_overdue', 'compliance', 'Appraisals overdue', body, 'Open Supervisions', '/workforce?tab=supervisions',
            [...appOverdueItems, ...appNeverItems], appraisalsOverdue + noAppraisal)
        }

        // Rule 21 — workforce register: expired / expiring / missing documents
        if (hasWorkforce) {
        const credByUser = new Map<string, Map<string, any>>()
        for (const c of (credentialRows as any[]) ?? []) {
          if (!(c.reference || c.issued_at || c.expires_at || c.notes || c.evidence_key)) continue   // an empty record is missing, not valid
          if (!credByUser.has(c.user_id)) credByUser.set(c.user_id, new Map())
          credByUser.get(c.user_id)!.set(c.type, c)
        }
        let expired = 0, expiring = 0, missing = 0
        // rank: expired first, then missing, then expiring; dated items soonest first
        const credItems: Array<{ rank: number; time: number; label: string; href: string }> = []
        for (const u of users) {
          for (const type of CREDENTIAL_TYPES) {
            const row = credByUser.get(u.id)?.get(type) ?? null
            const status = credentialStatus(type, !!row, row?.expires_at ?? null, nowMs)
            if (status === 'expired') {
              expired++
              credItems.push({
                rank: 0, time: new Date(row.expires_at).getTime(),
                label: `${u.name}: ${CREDENTIAL_LABELS[type]} expired ${ukDate(row.expires_at)}`, href: `/staff/${u.id}`,
              })
            } else if (status === 'expiring') {
              expiring++
              credItems.push({
                rank: 2, time: new Date(row.expires_at).getTime(),
                label: `${u.name}: ${CREDENTIAL_LABELS[type]} expires ${ukDate(row.expires_at)}`, href: `/staff/${u.id}`,
              })
            } else if (status === 'missing') {
              missing++
              credItems.push({ rank: 1, time: 0, label: `${u.name}: ${CREDENTIAL_LABELS[type]} missing`, href: `/staff/${u.id}` })
            }
          }
        }
        if (expired > 0 || expiring > 0 || missing > 0) {
          const parts: string[] = []
          if (expired > 0)  parts.push(`${expired} ${parts.length === 0 ? (expired === 1 ? 'document has' : 'documents have') : (expired === 1 ? 'has' : 'have')} expired`)
          if (expiring > 0) parts.push(`${expiring} ${parts.length === 0 ? (expiring === 1 ? 'document expires' : 'documents expire') : (expiring === 1 ? 'expires' : 'expire')} within a month`)
          if (missing > 0)  parts.push(`${missing} ${parts.length === 0 ? (missing === 1 ? 'document is' : 'documents are') : (missing === 1 ? 'is' : 'are')} missing`)
          const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`
          const tail = missing > 0 ? 'from your workforce register' : 'in your workforce register'
          credItems.sort((a, b) => a.rank - b.rank || a.time - b.time)
          push('workforce_records', 'compliance', 'Workforce records need attention',
            `${list} ${tail}.`, 'Open Workforce Compliance', '/workforce',
            credItems.slice(0, 5).map(i => ({ label: i.label, href: i.href })), expired + expiring + missing)
        }
        }
      }

      // ── Audits: action plans, ongoing runs, and the schedule ────────────────

      const actions = (openActionRows as any[]) ?? []
      const actionOwner = (a: any) =>
        a.is_external ? (a.external_name || 'external contractor') : (a.assigned_to || 'unassigned')
      const actionLabel = (a: any) =>
        a.description.length > 60 ? `${a.description.slice(0, 57)}...` : a.description

      // Rule: overdue action-plan items. Approved plans only, matching what
      // staff see in the hub; a draft plan is not yet operative.
      const overdueActions = actions
        .filter(a => a.run?.action_plan_status === 'approved' && a.due_date && new Date(a.due_date).getTime() < nowMs)
        .sort((a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime())
      if (overdueActions.length > 0) {
        const n = overdueActions.length
        const unowned = overdueActions.filter(a => !a.assigned_to && !a.is_external).length
        push('audit_actions_overdue', 'compliance', 'Audit actions overdue',
          `${n} ${n === 1 ? 'action' : 'actions'} from your audit action plans ${n === 1 ? 'is' : 'are'} past ${n === 1 ? 'its' : 'their'} due date.` +
          (unowned > 0 ? ` ${unowned} of them ${unowned === 1 ? 'has' : 'have'} no one assigned.` : ''),
          'Open Monthly Audits', '/audits',
          overdueActions.slice(0, 5).map(a => ({ label: `${actionLabel(a)}: due ${ukDate(a.due_date)}, ${actionOwner(a)}`, href: `/audits/${a.run_id}` })), n)
      }

      // Rule: open actions nobody owns (any plan stage — assigning owners is
      // exactly what a draft plan is waiting for).
      const unassignedActions = actions.filter(a => !a.assigned_to && !a.is_external)
      if (unassignedActions.length > 0) {
        const n = unassignedActions.length
        push('audit_actions_unassigned', 'compliance', 'Audit actions with no owner',
          `${n} open audit ${n === 1 ? 'action has' : 'actions have'} no one assigned to complete ${n === 1 ? 'it' : 'them'}.`,
          'Open Monthly Audits', '/audits',
          unassignedActions.slice(0, 5).map(a => ({ label: `${actionLabel(a)}: ${a.run?.template?.name ?? 'audit'}`, href: `/audits/${a.run_id}` })), n)
      }

      // Rule: audits started but never completed (older than 2 days).
      const ongoing = (ongoingRunRows as any[]) ?? []
      if (ongoing.length > 0) {
        const n = ongoing.length
        push('audits_ongoing', 'compliance', 'Audits still in progress',
          `${n} ${n === 1 ? 'audit was' : 'audits were'} started but ${n === 1 ? 'has' : 'have'} not been completed.`,
          'Open Monthly Audits', '/audits',
          ongoing.slice(0, 5).map(r => ({
            label: `${r.template?.name ?? 'Audit'}: started ${ukDate(r.created_at)}${r.auditor_name ? `, ${r.auditor_name}` : ''}`,
            href:  `/audits/${r.id}`,
          })), n)
      }

      // Rules: required (due this period, not yet completed) and missed (no
      // completed run last period) — computed per template the tenant actually
      // uses (has completed at least once), from its frequency.
      const templateById = new Map(((auditTemplateRows as any[]) ?? []).map(t => [t.id, t]))
      const requiredItems: Array<{ label: string; last: number }> = []
      const missedItems:   Array<{ label: string; last: number }> = []
      for (const g of ((auditLastCompletedGroups as any[]) ?? [])) {
        const t = templateById.get(g.template_id)
        const last = g._max?.completed_at ? new Date(g._max.completed_at) : null
        if (!t || !t.is_active || !last) continue
        const curStart = periodStart(t.frequency, now)
        if (!curStart) continue
        const prevStart = prevPeriodStart(t.frequency, curStart)
        const item = { label: `${t.name}: ${t.frequency} audit, last completed ${ukDate(last)}`, last: last.getTime() }
        if (prevStart && last.getTime() < prevStart.getTime()) missedItems.push(item)
        else if (last.getTime() < curStart.getTime()) requiredItems.push(item)
      }
      requiredItems.sort((a, b) => a.last - b.last)
      missedItems.sort((a, b) => a.last - b.last)
      if (requiredItems.length > 0) {
        const n = requiredItems.length
        push('audits_required', 'compliance', 'Audits due',
          `${n} of your regular audits ${n === 1 ? 'is' : 'are'} due and ${n === 1 ? 'has' : 'have'} not been completed this period.`,
          'Open Monthly Audits', '/audits',
          requiredItems.slice(0, 5).map(i => ({ label: i.label })), n)
      }
      if (missedItems.length > 0) {
        const n = missedItems.length
        push('audits_missed', 'compliance', 'Audits missed',
          `${n} regular ${n === 1 ? 'audit was' : 'audits were'} missed last period.`,
          'Open Monthly Audits', '/audits',
          missedItems.slice(0, 5).map(i => ({ label: i.label })), n)
      }
      auditScheduleFired = requiredItems.length > 0 || missedItems.length > 0
    }

    // ── TRAINING ──────────────────────────────────────────────────────────────

    // Rule 6 — assigned but not started after 3 weeks
    if ((trainingNotStarted as number) > 0) {
      const n = trainingNotStarted as number
      push('training_not_started', 'training', 'Training not started',
        `${n} assigned ${n === 1 ? 'module has' : 'modules have'} not been started after 3 weeks. ` +
        'Send a reminder in one click.',
        'Open Training', '/training',
        ((trainingNotStartedRows as any[]) ?? []).map(r => ({
          label: `${r.user?.name ?? 'Staff member'}: ${r.module?.name ?? 'Module'}`,
          href:  `/staff/${r.user_id}`,
        })), n)
    }

    // Rule 7 — expired or overdue training
    const expiredStaff = ((trainingExpiredGroups as any[]) ?? []).length
    if (expiredStaff > 0) {
      push('training_expired', 'training', 'Expired or overdue training',
        `${expiredStaff} staff ${expiredStaff === 1 ? 'member has' : 'have'} expired statutory training.`,
        'Open Training', '/training',
        ((trainingExpiredRows as any[]) ?? []).map(r => ({
          label: `${r.user?.name ?? 'Staff member'}: ${r.module?.name ?? 'Module'}` +
                 (r.expires_at ? `, expired ${ukDate(r.expires_at)}` : ''),
          href:  `/staff/${r.user_id}`,
        })), expiredStaff)
    }

    // Rule 8 — active staff with no training at all (full tier)
    if (!trainingOnly && (staffNoTraining as number) > 0) {
      const n = staffNoTraining as number
      push('staff_no_training', 'training', 'Staff with no training',
        `${n} active staff ${n === 1 ? 'member has' : 'have'} no training assigned at all.`,
        'Assign training', '/training',
        ((staffNoTrainingRows as any[]) ?? []).map(u => ({ label: u.name, href: `/staff/${u.id}` })), n)
    }

    // Rule 9 — unused monthly annual-training allocation (skipped on unlimited plans)
    if (annualUsage && annualUsage.limit != null && (annualUsage.remaining ?? 0) > 0) {
      const unused = annualUsage.remaining as number
      push('allocation_unused', 'training', 'Unused monthly allocation',
        `Your plan includes ${annualUsage.limit} annual training allocations this month ` +
        `and ${unused} ${unused === 1 ? 'is' : 'are'} unused.`,
        'Open Training', '/training/annual')
    }

    // ── ENGAGEMENT ────────────────────────────────────────────────────────────

    // Rule 10 — staff who have never signed in (≥3 or ≥25% of staff)
    const neverIn = staffNeverLoggedIn as number
    const staffTotal = staffActive as number
    if (neverIn > 0 && staffTotal > 0 && (neverIn >= 3 || neverIn / staffTotal >= 0.25)) {
      push('staff_not_in_hub', 'engagement', 'Staff not in the hub',
        `${neverIn} of your ${staffTotal} staff ${neverIn === 1 ? 'has' : 'have'} never signed in. ` +
        'Email them passwordless links or print a QR sheet in one click.',
        'Open Staff', '/staff',
        ((staffNotInHubRows as any[]) ?? []).map(u => ({ label: u.name, href: `/staff/${u.id}` })), neverIn)
    }

    // Rule 11 — the hub has gone quiet (full tier)
    if (!trainingOnly && (queryRecent as number) === 0 && staffTotal >= 2 && (queryTotal as number) > 0) {
      push('hub_quiet', 'engagement', 'The hub has gone quiet',
        'Nobody has asked the assistant a question in two weeks. ' +
        'Staff who use it daily stay compliant without chasing.',
        'Hub adoption tips', '/guides')
    }

    // Rule 12 — active staff with no job role
    if ((staffNoRole as number) > 0) {
      const n = staffNoRole as number
      push('staff_no_role', 'engagement', 'Staff missing job roles',
        `${n} staff ${n === 1 ? 'member has' : 'have'} no job role set. ` +
        'Roles drive their training, onboarding and CQC practice questions.',
        'Open Staff', '/staff',
        ((staffNoRoleRows as any[]) ?? []).map(u => ({ label: u.name, href: `/staff/${u.id}` })), n)
    }

    // ── ONBOARDING ────────────────────────────────────────────────────────────

    if (!trainingOnly) {
      // Rule 13 — a held job role with no active onboarding flow covering it
      if (topUncovered) {
        const n = topUncovered._count?._all ?? 0
        push('roles_without_onboarding', 'onboarding', 'Roles without onboarding',
          `You have ${n} ${topUncovered.job_role} but no onboarding flow for that role. ` +
          'Adopt a ready-made flow in two clicks.',
          'Open Onboarding', '/onboarding',
          ((roleMemberRows as any[]) ?? []).map(u => ({ label: u.name, href: `/staff/${u.id}` })), n)
      }

      // Rule 14 — onboarding enrollments with no progress in 14+ days
      if (onboardingStalled > 0) {
        push('onboarding_stalled', 'onboarding', 'Onboarding stalled',
          `${onboardingStalled} staff ${onboardingStalled === 1 ? 'member has' : 'have'} made no onboarding progress in two weeks.`,
          'Open Onboarding', '/onboarding',
          stalledItems.slice(0, 5).map(i => ({ label: `${i.name}: ${i.flow}`, href: `/staff/${i.user_id}` })), onboardingStalled)
      }
    }

    // ── FEATURES ──────────────────────────────────────────────────────────────

    if (!trainingOnly) {
      // Rule 15 — CQC staff prep never used (any full tenant)
      if ((cqcDeliveryCount as number) === 0) {
        push('cqc_prep_unused', 'features', 'CQC Staff Prep unused',
          'Your plan includes CQC inspector practice questions and none have been sent yet. ' +
          'Staff who have practised interview answers show far better in inspections.',
          'Open CQC Staff Prep', '/cqc-questions')
      }

      // Rule 16 — no audit run this calendar month. Suppressed when the
      // per-template required/missed rules already cover the schedule.
      if ((auditsThisMonth as number) === 0 && !auditScheduleFired) {
        push('no_audit_this_month', 'features', 'No audit this month',
          'You have not run a monthly audit yet this month.',
          'Open Monthly Audits', '/audits')
      }

      // Rule 17 — face-to-face included in the plan but never used
      if (hasF2F && (f2fSessionCount as number) === 0) {
        push('f2f_unused', 'features', 'Face-to-face training unused',
          'Plan face-to-face sessions and CareStream chases non-attenders with the digital catch-up module automatically.',
          'Open Face-to-face', '/training?tab=face_to_face')
      }

      // Rule 18 — AI credits running low (limited plans only)
      if (creditUsage && creditUsage.remaining != null && creditUsage.remaining < 5) {
        const n = creditUsage.remaining
        push('credits_low', 'features', 'AI credits running low',
          `You have ${n} AI ${n === 1 ? 'credit' : 'credits'} left this month.`,
          'Open Billing', '/billing')
      }
    }

    // ── SETUP (lowest category priority) ──────────────────────────────────────

    // Rule 1 — the 6-step setup checklist (full tier only)
    if (!trainingOnly) {
      const steps = [
        (policyCount as number) > 0,
        ((gapsRuns as any[]) ?? []).length > 0 || (coverageCount as number) > 0,
        (enrollmentTotal as number) > 0,
        (flowCount as number) > 0,
        (activeUserCount as number) > 1,
        (queryTotal as number) > 0,
      ]
      const done = steps.filter(Boolean).length
      if (done < steps.length) {
        push('setup_incomplete', 'setup', 'Finish setting up CareStream',
          `You have completed ${done} of 6 setup steps. Finish the rest to get the full value from your account.`,
          'Open the dashboard', '/dashboard')
      }
    }

    // ── Dismissals + final ordering ───────────────────────────────────────────

    const dismissed = new Set<string>(((dismissedRows as any[]) ?? []).map(d => d.rule_key))
    const visible = suggestions
      .filter(s => !dismissed.has(s.key))
      .filter(s => !trainingOnly || TRAINING_ONLY_KEYS.has(s.key))
      .map((s, i) => ({ ...s, priority: i + 1 }))

    ok(res, { suggestions: visible, total: visible.length })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// ─── POST /suggestions/:key/dismiss ──────────────────────────────────────────
// Tenant-wide dismissal: the rule stays hidden for 30 days, then returns if
// still true. Re-dismissing refreshes the timestamp.

suggestionsRouter.post('/:key/dismiss', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = getTenantId()
  const key = String(req.params.key)
  if (!RULE_KEYS.has(key)) { err(res, 'UNKNOWN_RULE', 'Unknown suggestion key.', 404); return }
  try {
    await (prisma as any).suggestionDismissal.upsert({
      where:  { tenant_id_rule_key: { tenant_id: tenantId, rule_key: key } },
      update: { dismissed_at: new Date() },
      create: { tenant_id: tenantId, rule_key: key },
    })
    ok(res, { dismissed: true })
  } catch (e: any) {
    err(res, 'DISMISS_FAILED', e.message, 500)
  }
})
