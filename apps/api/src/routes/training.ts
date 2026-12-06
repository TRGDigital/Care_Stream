import { Router, Request, Response } from 'express'
import { sendPushToUsers } from '../lib/push'
import { randomUUID } from 'crypto'
import { prisma } from '../db/client'
import { ok, err } from '../lib/response'
import { imageUploadMiddleware } from '../middleware/upload'
import { uploadBlogImage } from '../services/storage/s3'
import { sendProactiveTrainingQuestions } from '../services/training/proactive'
import { callClaude } from '../services/ai/claude'
import { notifyAdmin, notifyStaffAllocation, notifyFollowUp } from '../lib/notify'
import { sendTrainingUpdateEmail, sendTrainingReminderEmail } from '../services/email/outbound'
import { trainingReminderContent } from '../services/email/person-content'
import { recordNotices } from '../services/staff-notices'
import { getTrainingReceiptUrl, createTrainingBasketCheckoutSession } from '../services/billing/stripe'
import { requireAdmin } from '../middleware/auth'
import { blogImagePublicUrl, siteUrl } from '../lib/urls'
import { facilityTypeToSetting, settingFallbackOrder, settingLabelForPrompt, settingLabel } from '../lib/care-setting'
import { translateQuestionsBatch, translateTextsBatch, withTranslationBudget, hubContentLang } from '../lib/translate'
import { languageNameForCode } from '../data/languages'
import { generateAnnualModuleDraft, balanceAnswerPositions, homePolicyPassages, HOME_LABEL } from '../services/training/moduleGenerator'
import { recordLessonProvenance } from '../services/training/lessonAttribution'
import { generateModuleIllustration, generateSectionImage, illustrationUrl } from '../services/training/moduleImage'
import { pickImageSource, imagedSourceModules, fillModuleCovers } from '../services/training/coverMatch'
import { TRAINING_TOPICS, renewalMonthsFor, TOPIC_GROUP_LABELS } from '../data/training-topics'
import { tierOf } from '../lib/tiers'
import { checkAiCreditLimit, logAiCredit, getAiCreditUsage, getQueryUsage, checkAnnualLicenseLimit, PlanLimitError } from '../lib/plan-limits'

export const trainingRouter = Router()

// ─── Annual training: catalogue, AI generation, review/approve ────────────────

function kebab(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}

export async function ensureTrainingTopicsSeeded(): Promise<void> {
  const existing = await (prisma as any).trainingTopic.findMany({ where: { tenant_id: null }, select: { title: true } })
  const have = new Set((existing as any[]).map(t => t.title))
  const toCreate = TRAINING_TOPICS
    .map((t, i) => ({ ...t, sort_order: i + 1 }))
    .filter(t => !have.has(t.title))
    .map(t => ({
      tenant_id: null, title: t.title, group_key: t.group_key, care_setting: t.care_setting ?? null,
      default_frequency: t.default_frequency, requires_practical: !!t.requires_practical,
      image_key: t.group_key, aliases: t.aliases ?? [], sort_order: t.sort_order,
    }))
  if (toCreate.length) {
    await (prisma as any).trainingTopic.createMany({ data: toCreate }).catch((e: any) => console.error('[training-topics] seed failed:', e?.message ?? e))
  }
  await ensureSettingTrainingSeeds()
}

function seedSlug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}

// Ensure a blank, inactive TrainingSeed placeholder exists for every setting-specific
// topic, so platform admins can fill the reference detail (console → Training Seeds)
// and have it ground that setting's standard-module generation. Idempotent by slug.
export async function ensureSettingTrainingSeeds(): Promise<void> {
  const settingTopics = TRAINING_TOPICS.filter(t => t.care_setting)
  if (!settingTopics.length) return
  const existing = await (prisma as any).trainingSeed.findMany({ select: { slug: true } }).catch(() => [])
  const have = new Set((existing as any[]).map(s => s.slug))
  const toCreate = settingTopics
    .map(t => ({ slug: seedSlug(t.title), training_type: t.title, also_known_as: t.aliases ?? [] }))
    .filter(s => !have.has(s.slug))
    .map(s => ({ ...s, summary: '', care_context: '', care_company_interaction: '', practical_meaning: '', source_urls: [], is_active: false }))
  if (toCreate.length) {
    await (prisma as any).trainingSeed.createMany({ data: toCreate, skipDuplicates: true }).catch((e: any) => console.error('[training-seeds] placeholder seed failed:', e?.message ?? e))
  }
}

// GET /training/catalogue — topics to generate AI modules from + this tenant's modules
trainingRouter.get('/catalogue', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    await ensureTrainingTopicsSeeded()
    // Only show this tenant the universal (cross-over) catalogue + the topics/modules
    // for THEIR care setting — e.g. a dental practice sees universal + dental, not the
    // nursing-home or GP overlays.
    const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { facility_type: true } })
    const setting = facilityTypeToSetting(tenant?.facility_type)
    const settingOr = [{ care_setting: null }, { care_setting: setting }]
    // Which shelf of the platform library this catalogue shows. Default 'prebuilt'
    // (the free standard library); the CPD Approved Courses page passes tier=cpd.
    // A topic can carry one module of each tier, and the two never mix in one list.
    // A Free tenant only has the CPD shelf (free CPD training), whatever the query says.
    const wantTier = (req.query.tier === 'cpd' || (await tierOf(tenantId)) === 'free') ? 'cpd' : 'prebuilt'
    const sel = { id: true, name: true, topic_id: true, approved: true, frequency: true, requires_practical: true, pass_mark: true, group_key: true, image_key: true, illustration_key: true, cpd_accredited: true, questions: true, created_at: true, tier: true }
    const [topics, modules, standard, hidden] = await Promise.all([
      (prisma as any).trainingTopic.findMany({ where: { is_active: true, OR: [{ tenant_id: tenantId }, { AND: [{ tenant_id: null }, { OR: settingOr }] }] }, orderBy: { sort_order: 'asc' } }),
      (prisma as any).trainingModule.findMany({ where: { tenant_id: tenantId, source: 'ai_generated' }, select: sel }),
      // Platform standard library — scoped to this tenant's setting (+ universal). Fetched
      // regardless of approval so unapproved modules can still lend the topic a thumbnail;
      // only APPROVED ones are shared as assignable standard modules below.
      (prisma as any).trainingModule.findMany({ where: { tenant_id: null, source: 'ai_generated', tier: wantTier, OR: settingOr }, select: sel }),
      // This tenant's archived topics — hidden from their Annual list, restorable anytime.
      (prisma as any).trainingTopicHidden.findMany({ where: { tenant_id: tenantId }, select: { topic_id: true } }),
    ])
    const slim = (m: any) => ({ ...m, illustration_url: illustrationUrl(m.illustration_key), question_count: Array.isArray(m.questions) ? m.questions.length : 0, questions: undefined })
    const moduleByTopic = new Map<string, any>()
    for (const m of (modules as any[])) { if (m.topic_id) moduleByTopic.set(m.topic_id, slim(m)) }
    const standardByTopic = new Map<string, any>()
    const thumbByTopic    = new Map<string, string | null>()
    for (const m of (standard as any[])) {
      if (!m.topic_id) continue
      if (m.approved) standardByTopic.set(m.topic_id, slim(m))
      if (m.approved || !thumbByTopic.has(m.topic_id)) thumbByTopic.set(m.topic_id, illustrationUrl(m.illustration_key))
    }
    const hiddenIds = new Set((hidden as any[]).map(h => h.topic_id))
    ok(res, {
      groups: TOPIC_GROUP_LABELS,
      topics: (topics as any[]).map(t => ({ ...t, archived: hiddenIds.has(t.id), module: moduleByTopic.get(t.id) ?? null, standard_module: standardByTopic.get(t.id) ?? null, thumb_url: thumbByTopic.get(t.id) ?? null })),
    })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// GET /training/prebuilt — the pre-built standard library as this tenant sees it:
// published platform modules (tier 'prebuilt'), universal + their care setting,
// read-only, with this tenant's own assignment counts per module. Feeds the
// "Live pre-built training" tab; assignment itself goes through POST /training/enroll.
trainingRouter.get('/prebuilt', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { facility_type: true } })
    const setting = facilityTypeToSetting(tenant?.facility_type)
    const [modules, counts, topicsInScope] = await Promise.all([
      (prisma as any).trainingModule.findMany({
        where:   { tenant_id: null, source: 'ai_generated', tier: 'prebuilt', approved: true, is_active: true, OR: [{ care_setting: null }, { care_setting: setting }] },
        select:  { id: true, name: true, description: true, group_key: true, care_setting: true, frequency: true, requires_practical: true, duration_minutes: true, pass_mark: true, illustration_key: true, questions: true, learning_content: true },
        orderBy: [{ group_key: 'asc' }, { name: 'asc' }],
      }),
      (prisma as any).trainingEnrollment.groupBy({
        by: ['module_id', 'status'], where: { tenant_id: tenantId }, _count: { _all: true },
      }).catch(() => []),
      (prisma as any).trainingTopic.count({ where: { tenant_id: null, is_active: true, OR: [{ care_setting: null }, { care_setting: setting }] } }).catch(() => 0),
    ])
    const byModule = new Map<string, { assigned: number; complete: number }>()
    for (const c of (counts as any[])) {
      const cur = byModule.get(c.module_id) ?? { assigned: 0, complete: 0 }
      cur.assigned += c._count._all
      if (c.status === 'complete') cur.complete += c._count._all
      byModule.set(c.module_id, cur)
    }
    ok(res, {
      groups: TOPIC_GROUP_LABELS,
      modules: (modules as any[]).map(m => ({
        id: m.id, name: m.name, description: m.description, group_key: m.group_key,
        // The care service this course was written for (null = every service), shown as a tag.
        care_setting: m.care_setting ?? null, setting_label: m.care_setting ? settingLabel(m.care_setting) : 'All services',
        frequency: m.frequency, requires_practical: m.requires_practical,
        duration_minutes: m.duration_minutes, pass_mark: m.pass_mark,
        question_count: Array.isArray(m.questions) ? m.questions.length : 0,
        // Observed competency checklist, so the practical sheet can print without
        // a second round-trip for the full module.
        practical_checklist: Array.isArray((m.learning_content as any)?.practical_checklist) ? (m.learning_content as any).practical_checklist : [],
        illustration_url: illustrationUrl(m.illustration_key),
        ...(byModule.get(m.id) ?? { assigned: 0, complete: 0 }),
      })),
      // Why the count may be lower than the topic list: a topic only appears here
      // once its platform module is generated AND published.
      coverage: { published: (modules as any[]).length, topics_in_scope: topicsInScope, awaiting_publish: Math.max(0, topicsInScope - (modules as any[]).length) },
    })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// POST /training/catalogue/topics/:id/archive  body { archived: boolean }
// Per-tenant: hide (archive) or restore an annual-training topic on this tenant's catalogue.
trainingRouter.post('/catalogue/topics/:id/archive', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const topicId  = req.params.id
  const archived = req.body?.archived !== false   // default true (archive)
  try {
    // Confirm the topic is one this tenant can actually see (their own or a universal/setting seed).
    const topic = await (prisma as any).trainingTopic.findFirst({ where: { id: topicId, OR: [{ tenant_id: tenantId }, { tenant_id: null }] }, select: { id: true } })
    if (!topic) { err(res, 'NOT_FOUND', 'Topic not found', 404); return }
    if (archived) {
      await (prisma as any).trainingTopicHidden.upsert({
        where:  { tenant_id_topic_id: { tenant_id: tenantId, topic_id: topicId } },
        create: { tenant_id: tenantId, topic_id: topicId },
        update: {},
      })
    } else {
      await (prisma as any).trainingTopicHidden.deleteMany({ where: { tenant_id: tenantId, topic_id: topicId } })
    }
    ok(res, { topic_id: topicId, archived })
  } catch (e: any) { err(res, 'ARCHIVE_FAILED', e.message, 500) }
})

// GET /training/ai-usage — the tenant's meters for this month.
// `tokens` is the one that governs generation; `queries` covers everyday staff
// Q&A, which is deliberately not gated on the token allowance. `credits` is the
// superseded per-action meter, still returned so nothing that reads it breaks.
trainingRouter.get('/ai-usage', requireAdmin, async (req: Request, res: Response) => {
  try {
    const tenantId = (req as any).user.tenant_id
    const { getAiTokenUsage } = await import('../lib/ai-tokens')
    const [credits, queries, tokenUsage] = await Promise.all([
      getAiCreditUsage(tenantId), getQueryUsage(tenantId), getAiTokenUsage(tenantId),
    ])
    const { cost_usd: _cost, ...tokens } = tokenUsage   // cost is platform-only
    ok(res, { credits, queries, tokens })
  } catch (e: any) { err(res, 'FETCH_FAILED', e.message, 500) }
})

// POST /training/catalogue/generate — generate (or regenerate) a draft module from a topic
trainingRouter.post('/catalogue/generate', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const topicId  = String(req.body?.topic_id ?? '')
  if (!topicId) { err(res, 'VALIDATION_ERROR', 'topic_id is required'); return }
  try {
    const topic = await (prisma as any).trainingTopic.findFirst({ where: { id: topicId, OR: [{ tenant_id: null }, { tenant_id: tenantId }] } })
    if (!topic) { err(res, 'NOT_FOUND', 'Topic not found', 404); return }

    // Standard modules are fixed, quality-reviewed content (the Annual/CPD set goes
    // through external CPD review) — tenants assign the standard module and cannot
    // generate their own version. Tenant self-generation is disabled platform-wide.
    err(res, 'GENERATION_DISABLED', 'Training modules are professionally maintained standard courses. Assign the standard version instead — tailored generation is disabled.', 403); return

    // Tailored generation consumes an AI credit.
    try { await checkAiCreditLimit(tenantId) }
    catch (e: any) { if (e instanceof PlanLimitError) { err(res, e.code, e.message, 402); return } throw e }

    const draft = await generateAnnualModuleDraft(tenantId, { title: topic.title, aliases: topic.aliases, requires_practical: topic.requires_practical })
    if (!draft.questions.length) { err(res, 'GENERATION_FAILED', 'No questions were generated — try again.', 502); return }

    const category = topic.group_key === 'role_specific' ? 'specialist' : 'statutory'
    const data = {
      name: draft.title,
      description: (draft.learning_content.summary || topic.title).slice(0, 500),
      category,
      questions: draft.questions,
      is_annual: !['once', 'adhoc'].includes(topic.default_frequency),
      source: 'ai_generated', approved: false, approved_at: null, approved_by: null,
      learning_content: draft.learning_content,
      requires_practical: !!topic.requires_practical,
      frequency: topic.default_frequency,
      renewal_months: renewalMonthsFor(topic.default_frequency),
      pass_mark: 80,
      duration_minutes: draft.estimated_minutes,
      image_key: topic.image_key ?? topic.group_key,
      // NOTE: illustration_key (the AI cover image) is intentionally NOT set here, so
      // regenerating preserves any existing image. Changing the image is a separate action.
      policy_refs: draft.policy_refs,
      topic_id: topic.id,
      group_key: topic.group_key,
    }
    const slug = `ai-${kebab(topic.title)}`
    const existing = await (prisma as any).trainingModule.findFirst({ where: { tenant_id: tenantId, topic_id: topic.id } })
    const module = existing
      ? await (prisma as any).trainingModule.update({ where: { id: existing.id }, data })
      : await (prisma as any).trainingModule.create({ data: { tenant_id: tenantId, slug, ...data } })

    await logAiCredit(tenantId, 'training', topic.id)
    ok(res, { module })
  } catch (e: any) {
    console.error('[training/generate] failed:', e?.message ?? e)
    err(res, 'GENERATION_FAILED', e.message, 500)
  }
})

// GET /training/modules/:id/full — full module (learning + questions) for review
trainingRouter.get('/modules/:id/full', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const module = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId } })
  if (!module) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
  ok(res, { module: { ...module, illustration_url: illustrationUrl(module.illustration_key) } })
})

// GET /training/standard-modules/:id/full — read-only full content of a standard
// (platform) module, so a tenant admin can preview exactly what staff will see.
// View-only: tenant admins have no edit endpoint for tenant_id=null modules.
trainingRouter.get('/standard-modules/:id/full', requireAdmin, async (req: Request, res: Response) => {
  const module = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: null, source: 'ai_generated' } })
  if (!module) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
  const lc = (module.learning_content ?? {}) as any
  const sections = Array.isArray(lc.sections)
    ? lc.sections.map((s: any) => ({
        heading: String(s?.heading ?? ''), body: String(s?.body ?? ''),
        image_url: s?.image_key ? illustrationUrl(s.image_key) : null,
        scenario: s?.scenario ? { situation: String(s.scenario.situation ?? ''), prompt: String(s.scenario.prompt ?? ''), answer: String(s.scenario.answer ?? '') } : null,
        check: s?.check ? { question: String(s.check.question ?? ''), options: Array.isArray(s.check.options) ? s.check.options.map(String) : [], correct: typeof s.check.correct === 'number' ? s.check.correct : null } : null,
      })).filter((s: any) => s.heading)
    : []
  const questions = Array.isArray(module.questions)
    ? (module.questions as any[]).map(q => ({ text: String(q?.text ?? ''), options: Array.isArray(q?.options) ? q.options.map(String) : [], correct: typeof q?.correct === 'number' ? q.correct : null, explanation: q?.explanation ?? null }))
    : []
  ok(res, { module: {
    name:               module.name,
    frequency:          module.frequency,
    pass_mark:          module.pass_mark,
    requires_practical: module.requires_practical,
    duration_minutes:   module.duration_minutes,
    summary:            typeof lc.summary === 'string' ? lc.summary : null,
    outcomes:           Array.isArray(lc.outcomes) ? lc.outcomes.map(String) : [],
    key_points:         Array.isArray(lc.key_points) ? lc.key_points.map(String) : [],
    sections,
    questions,
    standards:          Array.isArray(module.standards) ? (module.standards as any[]).map(s => s?.label).filter(Boolean) : [],
    illustration_url:   illustrationUrl(module.illustration_key),
    // CPD extras — surfaced so previews and the course-summary / practical
    // checklist printables can render them (empty arrays when not authored).
    references:          Array.isArray(lc.references) ? lc.references : [],
    glossary:            Array.isArray(lc.glossary) ? lc.glossary : [],
    baseline:            Array.isArray(lc.baseline) ? lc.baseline : [],
    practical_checklist: Array.isArray(lc.practical_checklist) ? lc.practical_checklist : [],
  } })
})

// GET /training/modules/:id/preview — normalised read-only content of the TENANT's own
// module (lesson sections + questions with answers), for an admin preview. Same shape as
// the standard-module viewer, so the shared stepped player renders it.
trainingRouter.get('/modules/:id/preview', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const module = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId } })
  if (!module) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
  const lc = (module.learning_content ?? {}) as any
  const sections = Array.isArray(lc.sections)
    ? lc.sections.map((s: any) => ({
        heading: String(s?.heading ?? ''), body: String(s?.body ?? ''),
        image_url: s?.image_key ? illustrationUrl(s.image_key) : null,
        scenario: s?.scenario ? { situation: String(s.scenario.situation ?? ''), prompt: String(s.scenario.prompt ?? ''), answer: String(s.scenario.answer ?? '') } : null,
        check: s?.check ? { question: String(s.check.question ?? ''), options: Array.isArray(s.check.options) ? s.check.options.map(String) : [], correct: typeof s.check.correct === 'number' ? s.check.correct : null } : null,
      })).filter((s: any) => s.heading)
    : []
  const questions = Array.isArray(module.questions)
    ? (module.questions as any[]).map(q => ({ text: String(q?.text ?? ''), options: Array.isArray(q?.options) ? q.options.map(String) : [], correct: typeof q?.correct === 'number' ? q.correct : null, explanation: q?.explanation ?? null }))
    : []
  ok(res, { module: {
    name:               module.name,
    frequency:          module.frequency,
    pass_mark:          module.pass_mark,
    requires_practical: module.requires_practical,
    duration_minutes:   module.duration_minutes,
    summary:            typeof lc.summary === 'string' ? lc.summary : null,
    outcomes:           Array.isArray(lc.outcomes) ? lc.outcomes.map(String) : [],
    key_points:         Array.isArray(lc.key_points) ? lc.key_points.map(String) : [],
    sections,
    questions,
    standards:          Array.isArray(module.standards) ? (module.standards as any[]).map(s => s?.label).filter(Boolean) : [],
    illustration_url:   illustrationUrl(module.illustration_key),
    // CPD extras — surfaced so previews and the course-summary / practical
    // checklist printables can render them (empty arrays when not authored).
    references:          Array.isArray(lc.references) ? lc.references : [],
    glossary:            Array.isArray(lc.glossary) ? lc.glossary : [],
    baseline:            Array.isArray(lc.baseline) ? lc.baseline : [],
    practical_checklist: Array.isArray(lc.practical_checklist) ? lc.practical_checklist : [],
  } })
})

// POST /training/modules/:id/generate-image — generate a cover illustration (uses 1 AI credit)
trainingRouter.post('/modules/:id/generate-image', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const module = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId }, select: { id: true } })
  if (!module) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
  try {
    try { await checkAiCreditLimit(tenantId) }
    catch (e: any) { if (e instanceof PlanLimitError) { err(res, e.code, e.message, 402); return } throw e }
    const key = await generateModuleIllustration(module.id)
    await logAiCredit(tenantId, 'training_image', module.id)
    ok(res, { illustration_url: illustrationUrl(key) })
  } catch (e: any) {
    console.error('[training/generate-image] failed:', e?.message ?? e)
    err(res, 'IMAGE_FAILED', e.message ?? 'Image generation failed', 500)
  }
})

// POST /training/modules/:id/sections/:index/generate-image — section image (uses 1 AI credit)
trainingRouter.post('/modules/:id/sections/:index/generate-image', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const module = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId }, select: { id: true } })
  if (!module) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
  const index = parseInt(String(req.params.index), 10)
  if (!Number.isInteger(index) || index < 0) { err(res, 'VALIDATION_ERROR', 'Invalid section index'); return }
  try {
    try { await checkAiCreditLimit(tenantId) }
    catch (e: any) { if (e instanceof PlanLimitError) { err(res, e.code, e.message, 402); return } throw e }
    const key = await generateSectionImage(module.id, index)
    await logAiCredit(tenantId, 'training_image', module.id)
    ok(res, { image_url: illustrationUrl(key) })
  } catch (e: any) {
    console.error('[training/section-image] failed:', e?.message ?? e)
    err(res, 'IMAGE_FAILED', e.message ?? 'Image generation failed', 500)
  }
})

// PATCH /training/modules/:id — edit a draft (name, learning, questions, settings)
trainingRouter.patch('/modules/:id', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const b = req.body ?? {}
  const module = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId } })
  if (!module) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
  const data: any = {}
  if (typeof b.name === 'string') data.name = b.name.slice(0, 160)
  if (b.learning_content !== undefined) data.learning_content = b.learning_content
  if (Array.isArray(b.questions)) data.questions = b.questions
  if (typeof b.pass_mark === 'number') data.pass_mark = Math.max(0, Math.min(100, Math.round(b.pass_mark)))
  if (b.duration_minutes !== undefined && b.duration_minutes !== null) data.duration_minutes = Math.max(0, Math.min(600, Math.round(Number(b.duration_minutes) || 0)))
  if (typeof b.frequency === 'string') { data.frequency = b.frequency; data.renewal_months = renewalMonthsFor(b.frequency); data.is_annual = !['once', 'adhoc'].includes(b.frequency) }
  if (typeof b.requires_practical === 'boolean') data.requires_practical = b.requires_practical
  const updated = await (prisma as any).trainingModule.update({ where: { id: module.id }, data })
  ok(res, { module: updated })
})

// POST /training/modules/:id/approve — publish a reviewed module
trainingRouter.post('/modules/:id/approve', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const userName = (req as any).user.name ?? (req as any).user.email ?? null
  const module = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId } })
  if (!module) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
  const approve = req.body?.approved !== false
  const updated = await (prisma as any).trainingModule.update({
    where: { id: module.id },
    data:  approve ? { approved: true, approved_at: new Date(), approved_by: userName } : { approved: false, approved_at: null, approved_by: null },
  })
  ok(res, { module: updated })
})

// Per-tenant training catalog: modules with tenant_id = null are shared platform
// templates; each tenant gets its own editable copies (cloned on first read) so
// editing/locking/regenerating questions only ever affects that tenant — never the
// shared seed or another tenant's bank.
async function ensureTenantModules(tenantId: string): Promise<void> {
  const count = await (prisma as any).trainingModule.count({ where: { tenant_id: tenantId } })
  if (count > 0) return
  // Only clone templates for this home's care setting (plus universal ones).
  const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { facility_type: true } })
  const setting = facilityTypeToSetting(tenant?.facility_type)
  const templates = await (prisma as any).trainingModule.findMany({
    // Exclude AI annual modules — those are assigned directly, not cloned as
    // editable per-tenant copies (and they belong in Annual Training, not My Training).
    where: { tenant_id: null, source: { not: 'ai_generated' }, OR: [{ care_setting: setting }, { care_setting: null }] },
  })
  if (templates.length === 0) return
  await (prisma as any).trainingModule.createMany({
    data: templates.map((m: any) => ({
      tenant_id:           tenantId,
      care_setting:        m.care_setting,
      slug:                m.slug,
      name:                m.name,
      description:         m.description,
      category:            m.category,
      questions:           m.questions,
      is_annual:           m.is_annual,
      sort_order:          m.sort_order,
      is_active:           m.is_active,
      questions_locked:    m.questions_locked,
      questions_locked_at: m.questions_locked_at,
      questions_version:   m.questions_version,
    })),
    skipDuplicates: true,
  })
}

function normName(s: string): string {
  return (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

// Backfill: make every annual training TOPIC (the same list the Annual page shows,
// scoped to the tenant's care setting) available in the tenant's Adhoc list as an
// empty, generatable module — so tenants can build their own adhoc version the same
// way as any other adhoc module (per-row "Generate lesson & questions"). Deduped
// against the tenant's existing adhoc modules by normalised name (and topic).
// Idempotent; also picks up newly-added topics.
async function ensureAnnualTopicsAsAdhoc(tenantId: string): Promise<void> {
  const tenant  = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { facility_type: true } })
  const setting = facilityTypeToSetting(tenant?.facility_type)
  const settingOr = [{ care_setting: null }, { care_setting: setting }]
  const [existing, topics, hidden] = await Promise.all([
    (prisma as any).trainingModule.findMany({ where: { tenant_id: tenantId, source: { not: 'ai_generated' } }, select: { name: true, topic_id: true } }),
    (prisma as any).trainingTopic.findMany({ where: { is_active: true, OR: [{ tenant_id: tenantId }, { AND: [{ tenant_id: null }, { OR: settingOr }] }] }, select: { id: true, title: true, group_key: true, image_key: true, requires_practical: true } }),
    // Topics this tenant has archived must NOT be materialised as adhoc modules —
    // otherwise a tenant restricted to a subset (e.g. the CPD assessor account)
    // still sees the whole library resurrected in the modules grid.
    (prisma as any).trainingTopicHidden.findMany({ where: { tenant_id: tenantId }, select: { topic_id: true } }),
  ])
  const hiddenTopicIds = new Set((hidden as any[]).map((h: any) => String(h.topic_id)))
  const haveNames  = new Set((existing as any[]).map(m => normName(m.name)))
  const haveTopics = new Set((existing as any[]).map(m => m.topic_id).filter(Boolean))
  const seen = new Set<string>()
  const rows: any[] = []
  for (const t of (topics as any[])) {
    if (t.id && hiddenTopicIds.has(String(t.id))) continue
    const key = normName(t.title)
    if (!key || seen.has(key) || haveNames.has(key)) continue
    if (t.id && haveTopics.has(t.id)) continue
    seen.add(key)
    rows.push({
      tenant_id:          tenantId,
      slug:               `annual-${kebab(t.title)}`.slice(0, 200),
      name:               t.title,
      description:        String(t.title).slice(0, 500),
      category:           t.group_key === 'role_specific' ? 'specialist' : 'statutory',
      questions:          [],
      is_annual:          false,
      frequency:          'adhoc',
      renewal_months:     null,
      requires_practical: !!t.requires_practical,
      image_key:          t.image_key ?? t.group_key ?? null,
      group_key:          t.group_key ?? null,
      topic_id:           t.id ?? null,
      source:             'manual',
    })
  }
  if (rows.length === 0) return
  await (prisma as any).trainingModule.createMany({ data: rows, skipDuplicates: true })
}

// GET /training/modules — list this tenant's active LEGACY question modules (the
// adhoc question sets for "My Training"). AI annual modules (source='ai_generated')
// are excluded — they belong only to the separate Annual Training system.
trainingRouter.get('/modules', async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    await ensureTenantModules(tenantId)
    // Surface every standard/annual training topic name here too, as an empty
    // generatable adhoc module (deduped), so tenants can build adhoc versions of them.
    await ensureAnnualTopicsAsAdhoc(tenantId)
    // Pre-load each module's hero from the library (backfills existing + any newly
    // created, self-healing). Cheap once filled; never overwrites an existing cover.
    await fillModuleCovers(tenantId)
    const modules = await (prisma as any).trainingModule.findMany({
      where:   { tenant_id: tenantId, is_active: true, source: { not: 'ai_generated' } },
      // Name breaks sort_order ties so the order is stable (ties otherwise come back in
      // storage order, which changes whenever a module is updated).
      orderBy: [{ sort_order: 'asc' }, { name: 'asc' }],
    })
    ok(res, { modules: (modules as any[]).map(m => ({ ...m, illustration_url: illustrationUrl(m.illustration_key) })) })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// GET /training/modules/archived — this tenant's ARCHIVED adhoc modules (is_active=false).
// Archived modules stay out of the compliance grid, assignment and delivery, but a
// tenant can restore them to the live list at any time.
trainingRouter.get('/modules/archived', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    const modules = await (prisma as any).trainingModule.findMany({
      where:   { tenant_id: tenantId, is_active: false, source: { not: 'ai_generated' } },
      orderBy: { name: 'asc' },
    })
    ok(res, { modules: (modules as any[]).map(m => ({ ...m, illustration_url: illustrationUrl(m.illustration_key) })) })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// POST /training/modules/:id/archive  body { archived: boolean }
// Archive (is_active=false) or restore (is_active=true) an adhoc module.
trainingRouter.post('/modules/:id/archive', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const archived = req.body?.archived !== false   // default true (archive)
  const module = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId, source: { not: 'ai_generated' } }, select: { id: true } })
  if (!module) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
  const updated = await (prisma as any).trainingModule.update({ where: { id: module.id }, data: { is_active: !archived } })
  ok(res, { module: { ...updated, illustration_url: illustrationUrl(updated.illustration_key) } })
})

// GET /training/compliance — full grid: all staff × enrolled modules.
//
// Admin only. This returns every active member of staff in the tenant with their name, email,
// job role and shift pattern, plus each of their enrolment records. That is the whole home's
// roster and its training gaps, so it is not something one carer should be able to pull about
// their colleagues. The neighbouring /catalogue and /prebuilt routes were already admin-gated;
// this one was not, which looks like an oversight rather than a decision.
//
// Only the console calls it ((admin) pages and components/admin), so gating it does not affect
// the staff hub.
trainingRouter.get('/compliance', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    const [users, enrollments] = await Promise.all([
      (prisma as any).user.findMany({
        where:   { tenant_id: tenantId, is_active: true },
        orderBy: { name: 'asc' },
        select:  { id: true, name: true, email: true, job_role: true, shift_type: true },
      }),
      (prisma as any).trainingEnrollment.findMany({
        where:   { tenant_id: tenantId },
        include: { module: { select: { id: true, slug: true, name: true, category: true, sort_order: true, source: true, requires_practical: true, tier: true } } },
        orderBy: { created_at: 'asc' },
      }),
    ])

    // Compute current status accounting for expiry
    const now = new Date()
    const enriched = enrollments.map((e: any) => {
      let status = e.status
      if (e.expires_at && new Date(e.expires_at) < now && status === 'complete') status = 'expired'
      const daysUntilExpiry = e.expires_at
        ? Math.ceil((new Date(e.expires_at).getTime() - now.getTime()) / 86400000)
        : null
      return { ...e, status, daysUntilExpiry }
    })

    ok(res, { users, enrollments: enriched })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// POST /training/enrollments/:id/remind — re-send the allocation email for one course, as a
// reminder (admin only). Records when, and how many times, so Staff progress can show it and
// filter by it. A second press within a few minutes is refused so a double click cannot send
// the same person two emails.
const REMIND_COOLDOWN_MS = 5 * 60 * 1000
/** Re-send the allocation email and hub notice for one enrolment as a reminder. Used by the Staff progress screen and by Ask CareStream. The caller has checked the person may do this. */
export async function remindEnrollment(o: { tenantId: string; actorUserId: string; enrollmentId: string }):
  Promise<{ ok: true; emailed: boolean; push_sent: number; last_reminded_at: Date; reminder_count: number } | { ok: false; code: string; message: string; status: number }> {
  const { tenantId } = o
  const enr = await (prisma as any).trainingEnrollment.findFirst({
    where:   { id: o.enrollmentId, tenant_id: tenantId },
    include: { user: { select: { name: true, email: true, is_active: true } }, module: { select: { name: true, source: true } } },
  })
  if (!enr) return { ok: false, code: 'NOT_FOUND', message: 'Allocation not found.', status: 404 }
  if (enr.status === 'complete') return { ok: false, code: 'ALREADY_COMPLETE', message: 'This course is already complete.', status: 400 }
  if (!enr.user?.is_active) return { ok: false, code: 'NO_USER', message: 'This staff member is not active.', status: 400 }
  if (enr.last_reminded_at && Date.now() - new Date(enr.last_reminded_at).getTime() < REMIND_COOLDOWN_MS) return { ok: false, code: 'TOO_SOON', message: 'A reminder was sent in the last few minutes.', status: 429 }
  try {
    const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { name: true } })
    // Two channels: an email, and a hub notification (a push to the devices where they have the hub app and have allowed notifications).
    // Either can be missing (no email on file, or no app installed), so the reply says what actually went where.
    let emailed = false
    {
      const reminderKind = enr.module.source === 'ai_generated' ? 'annual_training' : 'training'
      await recordNotices({ tenantId, userIds: [enr.user_id as string], actorUserId: o.actorUserId, kind: 'training_reminder', build: name => trainingReminderContent(name, { courseName: enr.module.name, dueDate: enr.due_date ? new Date(enr.due_date) : null, kind: reminderKind }) })
    }
    if (enr.user.email) {
      await sendTrainingReminderEmail({
        to: enr.user.email, name: enr.user.name, orgName: tenant?.name ?? '',
        courseName: enr.module.name, dueDate: enr.due_date ? new Date(enr.due_date) : null,
        kind: enr.module.source === 'ai_generated' ? 'annual_training' : 'training', portalUrl: siteUrl(),
        actorUserId: o.actorUserId,
      })
      emailed = true
    }
    const pushSent = await sendPushToUsers([enr.user_id as string], {
      title: 'Training reminder', body: `${enr.module.name}${enr.due_date ? `, due ${new Date(enr.due_date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : ''}. Tap to open it in your hub.`,
      url: '/chat', tag: `remind-${enr.id}`,
    }).catch(() => 0)
    if (!emailed && !pushSent) return { ok: false, code: 'NO_CHANNEL', message: 'There is no email address on file and no device with hub notifications switched on, so there is nowhere to send it.', status: 400 }
    const updated = await (prisma as any).trainingEnrollment.update({
      where:  { id: enr.id },
      data:   { last_reminded_at: new Date(), reminder_count: { increment: 1 } },
      select: { last_reminded_at: true, reminder_count: true },
    })
    return { ok: true, emailed, push_sent: pushSent, last_reminded_at: updated.last_reminded_at, reminder_count: updated.reminder_count }
  } catch (e: any) {
    return { ok: false, code: 'REMIND_FAILED', message: e?.message ?? 'Could not send the reminder.', status: 500 }
  }
}

trainingRouter.post('/enrollments/:id/remind', requireAdmin, async (req: Request, res: Response) => {
  const r = await remindEnrollment({ tenantId: (req as any).user.tenant_id, actorUserId: (req as any).user.sub, enrollmentId: String(req.params.id) })
  if (!r.ok) { err(res, r.code, r.message, r.status); return }
  ok(res, { last_reminded_at: r.last_reminded_at, reminder_count: r.reminder_count, emailed: r.emailed, push_sent: r.push_sent })
})

// POST /training/enroll — assign modules to staff members (admin only)
type EnrollResult =
  | { ok: true; enrolled: number; skipped: number; validUserIds: string[]; validModuleIds: string[]; after: () => void }
  | { ok: false; code: string; message: string; status: number }

/** Assign modules to staff. Used by the Training screens and by Ask CareStream (after an administrator confirms). Returns what was created and a function that sends the
 *  follow up emails (the caller runs it after replying). Existing allocations are skipped, never duplicated. */
export async function enrollStaff(o: { tenantId: string; userId: string; userIds: unknown; moduleIds: unknown; dueDate?: unknown }): Promise<EnrollResult> {
  const tenantId = o.tenantId, userId = o.userId
  const user_ids = o.userIds, module_ids = o.moduleIds, due_date = o.dueDate
  if (!Array.isArray(user_ids) || user_ids.length === 0) return { ok: false, code: 'INVALID', message: 'user_ids required', status: 400 }
  if (!Array.isArray(module_ids) || module_ids.length === 0) return { ok: false, code: 'INVALID', message: 'module_ids required', status: 400 }

  // Training-only tenants assign modules by allocating a purchased licence, not by
  // free bulk-enrol — otherwise they'd bypass the per-module charge.
  const enrollTenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { tier: true } })
  if (enrollTenant?.tier === 'training_only') return { ok: false, code: 'TRAINING_ONLY', message: 'Assign training by allocating a licence on the Licences page.', status: 403 }
  const isFree = enrollTenant?.tier === 'free'

  try {
    // Restrict to user_ids that actually belong to this tenant, and module_ids that
    // exist and are active — prevents injecting foreign/arbitrary UUIDs into this
    // tenant's enrollment table (and emailing strangers).
    await ensureTenantModules(tenantId)
    const [members, modules] = await Promise.all([
      (prisma as any).user.findMany({ where: { id: { in: user_ids }, tenant_id: tenantId }, select: { id: true } }),
      // Only this tenant's own module copies are valid enrollment targets.
      // Valid targets: the tenant's own modules, OR a published platform standard module (tenant_id null).
      // A Free tenant can assign only the published CPD standard courses (free CPD training).
      (prisma as any).trainingModule.findMany({ where: { id: { in: module_ids }, is_active: true, ...(isFree
        ? { tenant_id: null, source: 'ai_generated', approved: true, tier: 'cpd' }
        : { OR: [{ tenant_id: tenantId }, { tenant_id: null, source: 'ai_generated', approved: true }] }) }, select: { id: true, source: true, tier: true } }),
    ])
    const validUserIds:   string[] = members.map((m: any) => m.id)
    const validModuleIds: string[] = modules.map((m: any) => m.id)
    if (validUserIds.length === 0)   return { ok: false, code: 'INVALID', message: 'No valid recipients for this organisation.', status: 400 }
    if (validModuleIds.length === 0) return { ok: false, code: 'INVALID', message: 'No valid modules selected.', status: 400 }

    // Batch: fetch existing (non-expired) enrollments in one query, then createMany
    // the missing (user × module) pairs — avoids an N×M findFirst/create loop.
    const existing = await (prisma as any).trainingEnrollment.findMany({
      where:  { tenant_id: tenantId, user_id: { in: validUserIds }, module_id: { in: validModuleIds }, status: { not: 'expired' } },
      select: { user_id: true, module_id: true },
    })
    const existingKeys = new Set(existing.map((e: any) => `${e.user_id}:${e.module_id}`))

    const toCreate: any[] = []
    for (const uid of validUserIds) {
      for (const mid of validModuleIds) {
        if (existingKeys.has(`${uid}:${mid}`)) continue
        toCreate.push({
          tenant_id:   tenantId,
          user_id:     uid,
          module_id:   mid,
          status:      'not_started',
          due_date:    due_date ? new Date(String(due_date)) : null,
          assigned_by: userId,
        })
      }
    }
    // Enforce the monthly annual-training-module allocation quota. Each new
    // (staff × annual module) pairing consumes one allocation from the pool.
    const annualSet = new Set((modules as any[]).filter(m => m.source === 'ai_generated').map(m => m.id))
    // CPD courses are free and unlimited on every plan: they do not use a monthly allocation.
    const cpdSet = new Set((modules as any[]).filter(m => m.tier === 'cpd').map(m => m.id))
    const newAnnualAllocations = toCreate.filter(t => annualSet.has(t.module_id) && !cpdSet.has(t.module_id)).length
    if (newAnnualAllocations > 0) {
      try { await checkAnnualLicenseLimit(tenantId, newAnnualAllocations) }
      catch (e: any) { if (e instanceof PlanLimitError) return { ok: false, code: e.code, message: e.message, status: 402 }; throw e }
    }
    if (toCreate.length > 0) {
      await (prisma as any).trainingEnrollment.createMany({ data: toCreate, skipDuplicates: true })
    }
    const created = toCreate.length
    const skipped = validUserIds.length * validModuleIds.length - created

    // Notify admin and send proactive questions (both fire-and-forget), run by the caller once it has replied.
    const after = () => {
      void (async () => {
        if (created > 0) {
          const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { name: true } })
          notifyAdmin(tenantId, 'training_updates', (email, name) =>
            sendTrainingUpdateEmail({
              to: email, name, orgName: tenant?.name ?? '',
              subject: `Training assigned — ${validUserIds.length} staff member${validUserIds.length > 1 ? 's' : ''} enrolled`,
              bodyHtml: `<p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px">
            <strong>${created}</strong> training module assignment${created > 1 ? 's' : ''} have been created for
            <strong>${validUserIds.length}</strong> staff member${validUserIds.length > 1 ? 's' : ''} across
            <strong>${validModuleIds.length}</strong> module${validModuleIds.length > 1 ? 's' : ''}.
            Staff will be contacted via their configured channel to complete their training.
          </p>`,
            })
          ).catch(e => console.error('[training/enroll] Notify error:', e))

          // Email each staff member a link to the hub for what was newly assigned —
          // split into My Training vs Annual Training so the link points to the right view.
          const newManualUsers = [...new Set(toCreate.filter(t => !annualSet.has(t.module_id)).map(t => t.user_id))]
          const newAnnualUsers = [...new Set(toCreate.filter(t =>  annualSet.has(t.module_id)).map(t => t.user_id))]
          notifyStaffAllocation(tenantId, newManualUsers, 'training', userId).catch(e => console.error('[training/enroll] staff email error:', e))
          notifyStaffAllocation(tenantId, newAnnualUsers, 'annual_training', userId).catch(e => console.error('[training/enroll] staff email error:', e))
        }
        sendProactiveTrainingQuestions(tenantId, validUserIds, validModuleIds).catch(e =>
          console.error('[training/enroll] Proactive send error:', e)
        )
      })().catch(e => console.error('[training/enroll] follow up error:', e))
    }
    return { ok: true, enrolled: created, skipped, validUserIds, validModuleIds, after }
  } catch (e: any) {
    return { ok: false, code: 'ENROLL_FAILED', message: e.message, status: 500 }
  }
}

// POST /training/enroll — assign modules to staff members (admin only)
trainingRouter.post('/enroll', requireAdmin, async (req: Request, res: Response) => {
  const r = await enrollStaff({ tenantId: (req as any).user.tenant_id, userId: (req as any).user.sub, userIds: req.body?.user_ids, moduleIds: req.body?.module_ids, dueDate: req.body?.due_date })
  if (!r.ok) { err(res, r.code, r.message, r.status); return }
  ok(res, { enrolled: r.enrolled })
  r.after()
})

// ─── Training licences (training-only gateway tier) ───────────────────────────

// The module a licence entitles its holder to. The licence's own module_id — set
// at purchase — is the answer; the topic fallback exists only for legacy licences
// that predate the backfill, and is restricted to tier='prebuilt' (the only tier
// that existed when they were bought), then healed onto the licence so the lookup
// never runs twice.
async function resolveLicenceModule(lic: { id: string; module_id?: string | null; topic_id?: string | null }): Promise<string | null> {
  if (lic.module_id) return lic.module_id
  if (!lic.topic_id) return null
  const module = await (prisma as any).trainingModule.findFirst({
    where:  { tenant_id: null, source: 'ai_generated', tier: 'prebuilt', approved: true, is_active: true, topic_id: lic.topic_id },
    select: { id: true },
  })
  if (!module) return null
  await (prisma as any).trainingLicense.update({ where: { id: lic.id }, data: { module_id: module.id } })
    .catch((e: any) => console.error('[resolveLicenceModule] heal failed:', e?.message ?? e))
  return module.id
}

// GET /training/licences — purchased licences + summary + the staff they can go to.
trainingRouter.get('/licences', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    const [licences, staff, users] = await Promise.all([
      (prisma as any).trainingLicense.findMany({ where: { tenant_id: tenantId }, orderBy: [{ module_name: 'asc' }, { purchased_at: 'asc' }] }),
      // Everyone active in the organisation, managers included: a sole carer who bought a course
      // for themselves (or a manager doing a course too) allocates a licence to their own account.
      (prisma as any).user.findMany({ where: { tenant_id: tenantId, is_active: true }, select: { id: true, name: true, email: true, role: true }, orderBy: [{ role: 'desc' }, { name: 'asc' }] }),
      (prisma as any).user.findMany({ where: { tenant_id: tenantId }, select: { id: true, name: true, email: true } }),
    ])
    const userById = new Map((users as any[]).map(u => [u.id, u]))
    const items = (licences as any[]).map(l => ({
      id: l.id, module_slug: l.module_slug, module_name: l.module_name,
      price_pence: l.price_pence, currency: l.currency,
      purchased_at: l.purchased_at, renewal_due_at: l.renewal_due_at, status: l.status,
      allocated_to: l.user_id ? (userById.get(l.user_id) ?? null) : null,
    }))
    const total = items.length
    const allocated = items.filter(l => l.allocated_to).length
    ok(res, { licences: items, staff, summary: { total, allocated, available: total - allocated, spent_pence: items.reduce((s, l) => s + (l.price_pence || 0), 0) } })
  } catch (e: any) { err(res, 'FETCH_FAILED', e.message, 500) }
})

// GET /training/purchases — one-off training-licence purchases grouped by payment,
// each with its Stripe receipt link. Powers the Billing page for training-only clients.
trainingRouter.get('/purchases', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    const licences = await (prisma as any).trainingLicense.findMany({
      where:   { tenant_id: tenantId },
      orderBy: { purchased_at: 'desc' },
      select:  { module_name: true, module_slug: true, price_pence: true, currency: true, purchased_at: true, renewal_due_at: true, status: true, stripe_payment_id: true },
    })
    // One Checkout (one payment) buys N licences → one receipt row showing the quantity.
    const groups = new Map<string, any>()
    for (const l of licences as any[]) {
      const key = l.stripe_payment_id || `${l.module_slug}-${new Date(l.purchased_at).getTime()}`
      const g = groups.get(key) ?? {
        stripe_payment_id: l.stripe_payment_id ?? null,
        module_name: l.module_name, module_slug: l.module_slug, currency: l.currency,
        unit_pence: l.price_pence, quantity: 0, total_pence: 0,
        purchased_at: l.purchased_at, renewal_due_at: l.renewal_due_at, status: l.status,
      }
      g.quantity    += 1
      g.total_pence += (l.price_pence || 0)
      if (new Date(l.purchased_at) < new Date(g.purchased_at)) g.purchased_at = l.purchased_at
      groups.set(key, g)
    }
    const purchases = Array.from(groups.values())
      .sort((a, b) => new Date(b.purchased_at).getTime() - new Date(a.purchased_at).getTime())
    await Promise.all(purchases.map(async p => { p.receipt_url = await getTrainingReceiptUrl(p.stripe_payment_id) }))
    ok(res, { purchases })
  } catch (e: any) { err(res, 'FETCH_FAILED', e.message, 500) }
})

// POST /training/checkout-basket — in-console purchase of more licences by a signed-in
// tenant admin. The Stripe session carries tenant_id so reconcile attaches the licences
// straight to this tenant (no provisioning, no sign-in emails) and returns the buyer to
// the console /training page.
trainingRouter.post('/checkout-basket', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : []
    if (!items.length) { err(res, 'VALIDATION_ERROR', 'items are required', 400); return }

    const [tenant, admin, topics] = await Promise.all([
      (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
      (prisma as any).user.findFirst({ where: { tenant_id: tenantId, role: 'admin', is_active: true }, orderBy: { created_at: 'asc' }, select: { email: true } }),
      (prisma as any).trainingTopic.findMany({ where: { tenant_id: null, is_active: true }, select: { title: true } }),
    ])
    const slugOf = (t: string) => t.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
    const nameBySlug = new Map((topics as any[]).map((t: any) => [slugOf(t.title), t.title] as const))

    const built: Array<{ moduleSlug: string; moduleName: string; quantity: number }> = []
    for (const it of items) {
      const slug = String(it?.module_slug ?? '').trim()
      const qty  = Math.floor(Number(it?.quantity))
      if (!slug || !Number.isFinite(qty) || qty < 1) continue
      const name = nameBySlug.get(slug)
      if (!name) { err(res, 'UNKNOWN_MODULE', `Unknown training module: ${slug}`, 404); return }
      built.push({ moduleSlug: slug, moduleName: name, quantity: Math.min(500, qty) })
    }
    if (!built.length) { err(res, 'VALIDATION_ERROR', 'No valid items in the basket', 400); return }

    const url = await createTrainingBasketCheckoutSession({
      items:       built,
      email:       admin?.email ?? (req as any).user.email ?? '',
      orgName:     tenant?.name ?? 'Your service',
      tenantId,
      successPath: '/training?purchase_session={CHECKOUT_SESSION_ID}',
      cancelPath:  '/training?purchase=cancelled',
    })
    ok(res, { url })
  } catch (e: any) {
    err(res, 'CHECKOUT_FAILED', e.message ?? 'Could not start checkout.', 500)
  }
})

// POST /training/licences/:id/allocate { user_id } — allocate a pooled licence to a
// staff member + enrol them on that module.
trainingRouter.post('/licences/:id/allocate', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const adminId  = (req as any).user.sub
  const userId   = String(req.body?.user_id ?? '')
  try {
    const lic = await (prisma as any).trainingLicense.findFirst({ where: { id: req.params.id, tenant_id: tenantId } })
    if (!lic) { err(res, 'NOT_FOUND', 'Licence not found', 404); return }
    if (lic.user_id) { err(res, 'INVALID', 'This licence is already allocated.', 400); return }
    const staff = await (prisma as any).user.findFirst({ where: { id: userId, tenant_id: tenantId }, select: { id: true } })
    if (!staff) { err(res, 'INVALID', 'Unknown staff member', 400); return }

    await (prisma as any).trainingLicense.update({ where: { id: lic.id }, data: { user_id: userId } })

    // Enrol them on the EXACT module the licence was bought for. The tenant chose a
    // tier at purchase; a topic lookup here could silently swap it for the other
    // tier once a topic carries both a pre-built module and a CPD copy.
    const moduleId = await resolveLicenceModule(lic)
    if (moduleId) {
      const exists = await (prisma as any).trainingEnrollment.findFirst({ where: { tenant_id: tenantId, user_id: userId, module_id: moduleId, status: { not: 'expired' } }, select: { id: true } })
      if (!exists) {
        await (prisma as any).trainingEnrollment.create({ data: { tenant_id: tenantId, user_id: userId, module_id: moduleId, status: 'not_started', assigned_by: adminId } })
      }
    }
    ok(res, { allocated: true })
    // Tell the staff member their course is ready (the same email the full plan sends on
    // assignment). Not when a manager allocates a licence to themselves.
    if (userId !== adminId) {
      notifyStaffAllocation(tenantId, [userId], 'annual_training', adminId).catch(e => console.error('[training/licences/allocate] staff email error:', e))
    }
  } catch (e: any) { err(res, 'ALLOCATE_FAILED', e.message, 500) }
})

// POST /training/licences/:id/deallocate — return a licence to the pool (unassign).
trainingRouter.post('/licences/:id/deallocate', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    const lic = await (prisma as any).trainingLicense.findFirst({ where: { id: req.params.id, tenant_id: tenantId } })
    if (!lic) { err(res, 'NOT_FOUND', 'Licence not found', 404); return }
    const priorUser = lic.user_id
    await (prisma as any).trainingLicense.update({ where: { id: lic.id }, data: { user_id: null } })
    // Expire the (incomplete) enrolment so it leaves their list, keeping any completed
    // record. Resolves the SAME module the allocation created, via the licence's own
    // module_id — allocate and deallocate can never disagree about which module a
    // licence meant.
    if (priorUser) {
      const moduleId = await resolveLicenceModule(lic)
      if (moduleId) {
        await (prisma as any).trainingEnrollment.updateMany({ where: { tenant_id: tenantId, user_id: priorUser, module_id: moduleId, status: { not: 'complete' } }, data: { status: 'expired' } })
      }
    }
    ok(res, { deallocated: true })
  } catch (e: any) { err(res, 'DEALLOCATE_FAILED', e.message, 500) }
})

// GET /training/enrollments/:id — single enrollment with answers
trainingRouter.get('/enrollments/:id', async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    const enrollment = await (prisma as any).trainingEnrollment.findFirst({
      where:   { id: req.params.id, tenant_id: tenantId },
      include: {
        module:  true,
        answers: { orderBy: { answered_at: 'asc' } },
        user:    { select: { id: true, name: true, job_role: true, email: true } },
      },
    })
    if (!enrollment) { err(res, 'NOT_FOUND', 'Enrollment not found', 404); return }
    ok(res, { enrollment })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// POST /training/enrollments/:id/answer — save an MCQ answer (A/B/C/D)
trainingRouter.post('/enrollments/:id/answer', async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  // answer_text is the selected option letter: 'A', 'B', 'C', or 'D'
  const { question_id, answer_text } = req.body ?? {}
  if (!question_id || !answer_text?.trim()) {
    err(res, 'INVALID', 'question_id and answer_text required', 400); return
  }
  try {
    const enrollment = await (prisma as any).trainingEnrollment.findFirst({
      where:   { id: req.params.id, tenant_id: tenantId },
      include: { module: { select: { questions: true } } },
    })
    if (!enrollment) { err(res, 'NOT_FOUND', 'Enrollment not found', 404); return }

    // Only the enrolled staff member (or an admin) may answer — prevents one user
    // submitting/overwriting another user's assessment.
    if (enrollment.user_id !== (req as any).user.sub && (req as any).user.role !== 'admin') {
      err(res, 'FORBIDDEN', 'You can only answer your own training.', 403); return
    }

    // Determine if the selected option is correct
    const questions = (enrollment.module.questions as any[]) ?? []
    const question  = questions.find((q: any) => q.id === question_id)
    const OPTION_MAP: Record<string, number> = { A: 0, B: 1, C: 2, D: 3 }
    const selectedIndex = OPTION_MAP[answer_text.trim().toUpperCase()] ?? -1
    const is_correct = question?.correct !== undefined && selectedIndex === question.correct

    await (prisma as any).trainingAnswer.upsert({
      where:  { enrollment_id_question_id: { enrollment_id: req.params.id, question_id } },
      update: { answer_text: answer_text.trim().toUpperCase(), is_correct, answered_at: new Date() },
      create: {
        enrollment_id: req.params.id,
        question_id,
        question_text: question?.text ?? null,
        answer_text:   answer_text.trim().toUpperCase(),
        is_correct,
      },
    })

    if (enrollment.status === 'not_started') {
      await (prisma as any).trainingEnrollment.update({
        where: { id: req.params.id },
        data:  { status: 'in_progress', updated_at: new Date() },
      })
    }

    ok(res, { saved: true, is_correct, correct_option: question ? OPTION_MAP[question.correct] : null })

    // A wrong answer creates a follow-up item — nudge the staff member to the hub
    // (debounced to once/24h so a bad session doesn't spam them).
    if (!is_correct) notifyFollowUp(tenantId, enrollment.user_id).catch(() => {})
  } catch (e: any) {
    err(res, 'SAVE_FAILED', e.message, 500)
  }
})

// POST /training/enrollments/:id/complete — mark complete, set expires_at
trainingRouter.post('/enrollments/:id/complete', async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const { certificate_url } = req.body ?? {}
  try {
    const enrollment = await (prisma as any).trainingEnrollment.findFirst({
      where:   { id: req.params.id, tenant_id: tenantId },
      include: { module: { select: { is_annual: true } } },
    })
    if (!enrollment) { err(res, 'NOT_FOUND', 'Enrollment not found', 404); return }

    // Only the enrolled staff member (or an admin) may mark it complete —
    // prevents forging another user's training-completion record.
    if (enrollment.user_id !== (req as any).user.sub && (req as any).user.role !== 'admin') {
      err(res, 'FORBIDDEN', 'You can only complete your own training.', 403); return
    }

    const now = new Date()
    const expiresAt = enrollment.module.is_annual
      ? new Date(now.getFullYear() + 1, now.getMonth(), now.getDate())
      : null

    const updated = await (prisma as any).trainingEnrollment.update({
      where: { id: req.params.id },
      data: {
        status:          'complete',
        completed_at:    now,
        expires_at:      expiresAt,
        certificate_url: certificate_url ?? enrollment.certificate_url ?? null,
        updated_at:      now,
      },
    })
    ok(res, { enrollment: updated })
  } catch (e: any) {
    err(res, 'COMPLETE_FAILED', e.message, 500)
  }
})

// POST /training/enrollments/:id/upload-certificate — upload cert file
trainingRouter.post('/enrollments/:id/upload-certificate', imageUploadMiddleware, async (req: any, res: Response) => {
  const tenantId = req.user.tenant_id
  if (!req.file) { err(res, 'NO_FILE', 'No file provided', 400); return }
  try {
    const enrollment = await (prisma as any).trainingEnrollment.findFirst({
      where: { id: req.params.id, tenant_id: tenantId },
    })
    if (!enrollment) { err(res, 'NOT_FOUND', 'Enrollment not found', 404); return }

    // Only the enrolled staff member (or an admin) may attach a certificate.
    if (enrollment.user_id !== req.user.sub && req.user.role !== 'admin') {
      err(res, 'FORBIDDEN', 'You can only upload a certificate for your own training.', 403); return
    }

    const key  = await uploadBlogImage({
      filename: req.file.originalname,
      buffer:   req.file.buffer,
      mimeType: req.file.mimetype,
    })
    const url  = blogImagePublicUrl(req, key)
    await (prisma as any).trainingEnrollment.update({
      where: { id: req.params.id },
      data:  { certificate_url: url, updated_at: new Date() },
    })
    ok(res, { certificate_url: url })
  } catch (e: any) {
    err(res, 'UPLOAD_FAILED', e.message, 500)
  }
})

// POST /training/enrollments/:id/reset — admin: clear progress so it can be retaken
trainingRouter.post('/enrollments/:id/reset', async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  if ((req as any).user.role !== 'admin') { err(res, 'FORBIDDEN', 'Admins only', 403); return }
  try {
    const enrollment = await (prisma as any).trainingEnrollment.findFirst({ where: { id: req.params.id, tenant_id: tenantId } })
    if (!enrollment) { err(res, 'NOT_FOUND', 'Enrollment not found', 404); return }
    await (prisma as any).trainingAnswer.deleteMany({ where: { enrollment_id: req.params.id } })
    const updated = await (prisma as any).trainingEnrollment.update({
      where: { id: req.params.id },
      data:  { status: 'not_started', completed_at: null, expires_at: null, certificate_url: null, updated_at: new Date() },
    })
    ok(res, { enrollment: updated })
  } catch (e: any) {
    err(res, 'RESET_FAILED', e.message, 500)
  }
})

// DELETE /training/enrollments/:id — remove enrollment
trainingRouter.delete('/enrollments/:id', async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    await (prisma as any).trainingEnrollment.deleteMany({
      where: { id: req.params.id, tenant_id: tenantId },
    })
    ok(res, { deleted: true })
  } catch (e: any) {
    err(res, 'DELETE_FAILED', e.message, 500)
  }
})

// GET /training/my-enrollments — staff portal: current user's enrollments with questions (correct field stripped) + their answers
trainingRouter.get('/my-enrollments', async (req: Request, res: Response) => {
  const userId   = (req as any).user.sub
  const tenantId = (req as any).user.tenant_id
  try {
    const [enrollments, user, tenant, ratings] = await Promise.all([
      (prisma as any).trainingEnrollment.findMany({
        where:   { tenant_id: tenantId, user_id: userId },
        include: {
          module:  { select: { id: true, name: true, category: true, description: true, questions: true, source: true, learning_content: true, illustration_key: true } },
          answers: { orderBy: { answered_at: 'asc' } },
        },
        orderBy: { created_at: 'asc' },
      }),
      (prisma as any).user.findUnique({ where: { id: userId }, select: { first_language: true, second_language: true, comms_always_first_language: true, allow_language_switching: true, can_suggest_translations: true } }),
      (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { custom_languages: true, translation_glossary: true } }),
      (prisma as any).trainingRating.findMany({ where: { tenant_id: tenantId, user_id: userId, area: 'training' }, select: { ref: true } }),
    ])
    const ratedRefs = new Set((ratings as any[]).map(r => r.ref))
    const glossary = tenant?.translation_glossary as any

    // Honour the staff member's language preference: when their comms toggle is
    // on (default) and their first language isn't English, deliver the module
    // name and every question (text + options) translated into it. Option order
    // is preserved, so the A/B/C/D answer mapping stays valid.
    const { code: langCode, name: langName } = hubContentLang(user, req.query, tenant?.custom_languages)
    const translate = langCode !== 'eng'

    // English baseline — always returned, even if translation fails.
    const baseline = (enrollments as any[])
      .filter((e: any) => e.module?.source !== 'ai_generated') // AI annual modules live in Annual Training
      .map((e: any) => ({
        ...e,
        rated: ratedRefs.has(e.id) || e.eval_at != null,   // rated here, or via the in-player feedback
        // A statutory module built with a scenario lesson plays through the rich
        // stepped player in the hub (like Annual training), not the question list.
        has_lesson: Array.isArray(e.module?.learning_content?.sections) && e.module.learning_content.sections.length > 0,
        module: {
          ...e.module,
          learning_content: undefined, // don't ship the full lesson (with answers) in the list
          illustration_url: illustrationUrl(e.module?.illustration_key),
          questions: (Array.isArray(e.module?.questions) ? e.module.questions : []).map(({ correct: _c, ...q }: any) => q),
        },
      }))
    console.log(`[my-enrollments] user=${userId} lang=${langCode} translate=${translate} count=${baseline.length}`)

    let sanitised = baseline
    if (translate) {
      // Flatten every module name and every question across all enrollments into
      // two batches (one cache read + one bulk write each), then redistribute —
      // instead of a per-enrollment, per-question round-trip fan-out.
      const translateAll = (async () => {
        const names = (baseline as any[]).map((e: any) => e.module.name)
        const qFlat: Array<{ text: string; options: string[] }> = []
        const qSpan: Array<[number, number]> = []  // [start, count] per enrollment
        for (const e of baseline as any[]) {
          const qs = (e.module.questions as any[]) ?? []
          qSpan.push([qFlat.length, qs.length])
          for (const q of qs) qFlat.push({ text: q.text ?? '', options: Array.isArray(q.options) ? q.options : [] })
        }
        const [tNames, tQs] = await Promise.all([
          translateTextsBatch(names, langCode, langName, glossary, tenantId),
          translateQuestionsBatch(qFlat, langCode, langName, glossary, tenantId),
        ])
        return (baseline as any[]).map((e: any, i: number) => {
          const [start, count] = qSpan[i]
          const questions = ((e.module.questions as any[]) ?? []).map((q: any, j: number) => {
            const t = tQs[start + j]
            // Keep the English source so permitted staff can suggest a better translation.
            return { ...q, text: t.text, options: t.options, source_en: { text: String(q.text ?? ''), options: Array.isArray(q.options) ? q.options : [] } }
          })
          return { ...e, module: { ...e.module, name: tNames[i], questions } }
        })
      })()
      // Never let translation hang the request — fall back to English after the
      // budget; in-flight work still warms the cache for the next (fast) load.
      sanitised = await withTranslationBudget(translateAll, 18_000, baseline)
    }
    ok(res, { enrollments: sanitised, lang_code: langCode, can_suggest: langCode !== 'eng' && !!(user as any)?.can_suggest_translations })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// GET /training/settings — get notification settings for this tenant
trainingRouter.get('/settings', async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    const tenant = await (prisma as any).tenant.findUnique({
      where:  { id: tenantId },
      select: { training_settings: true },
    })
    ok(res, { settings: tenant?.training_settings ?? {} })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// PATCH /training/modules/:id/questions — replace questions array (admin only)
// Always creates a version snapshot and unlocks the module for review before re-locking.
trainingRouter.patch('/modules/:id/questions', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') {
    err(res, 'FORBIDDEN', 'Admin access required', 403); return
  }
  const { questions } = req.body ?? {}
  if (!Array.isArray(questions)) {
    err(res, 'INVALID', 'questions must be an array', 400); return
  }
  const cleaned = questions
    .filter((q: any) => q.text?.trim())
    .map((q: any) => ({
      id:      q.id || randomUUID(),
      text:    q.text.trim(),
      options: Array.isArray(q.options) ? q.options : [],
      correct: typeof q.correct === 'number' ? q.correct : 0,
    }))
  const tenantId = (req as any).user.tenant_id
  try {
    await ensureTenantModules(tenantId)
    // Scope to this tenant's own copy — never the shared template or another tenant's bank.
    const existing = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId } })
    if (!existing) { err(res, 'NOT_FOUND', 'Module not found', 404); return }

    const nextVersion = (existing.questions_version ?? 0) + 1
    const createdBy   = (req as any).user.name ?? (req as any).user.email ?? 'admin'

    const [module] = await (prisma as any).$transaction([
      (prisma as any).trainingModule.update({
        where: { id: req.params.id },
        data:  {
          questions:        cleaned,
          questions_version: nextVersion,
          questions_locked:  false,      // saving always unlocks; admin must re-lock explicitly
          questions_locked_at: null,
        },
      }),
      (prisma as any).trainingQuestionVersion.create({
        data: {
          id:         randomUUID(),
          module_id:  req.params.id,
          version:    nextVersion,
          questions:  cleaned,
          created_by: createdBy,
        },
      }),
    ])

    ok(res, { module })
  } catch (e: any) {
    err(res, 'UPDATE_FAILED', e.message, 500)
  }
})

// POST /training/modules/:id/lock — lock current questions (admin only)
trainingRouter.post('/modules/:id/lock', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') {
    err(res, 'FORBIDDEN', 'Admin access required', 403); return
  }
  const tenantId = (req as any).user.tenant_id
  try {
    const { count } = await (prisma as any).trainingModule.updateMany({
      where: { id: req.params.id, tenant_id: tenantId },
      data:  { questions_locked: true, questions_locked_at: new Date() },
    })
    if (count === 0) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
    const module = await (prisma as any).trainingModule.findUnique({ where: { id: req.params.id } })
    ok(res, { module })
  } catch (e: any) {
    err(res, 'LOCK_FAILED', e.message, 500)
  }
})

// POST /training/modules/:id/unlock — unlock questions for editing (admin only)
trainingRouter.post('/modules/:id/unlock', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') {
    err(res, 'FORBIDDEN', 'Admin access required', 403); return
  }
  const tenantId = (req as any).user.tenant_id
  try {
    const { count } = await (prisma as any).trainingModule.updateMany({
      where: { id: req.params.id, tenant_id: tenantId },
      data:  { questions_locked: false, questions_locked_at: null },
    })
    if (count === 0) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
    const module = await (prisma as any).trainingModule.findUnique({ where: { id: req.params.id } })
    ok(res, { module })
  } catch (e: any) {
    err(res, 'UNLOCK_FAILED', e.message, 500)
  }
})

// GET /training/modules/:id/versions — full version history (admin only)
trainingRouter.get('/modules/:id/versions', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') {
    err(res, 'FORBIDDEN', 'Admin access required', 403); return
  }
  const tenantId = (req as any).user.tenant_id
  try {
    // Only expose version history for this tenant's own module copy.
    const owned = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId }, select: { id: true } })
    if (!owned) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
    const versions = await (prisma as any).trainingQuestionVersion.findMany({
      where:   { module_id: req.params.id },
      orderBy: { version: 'desc' },
    })
    ok(res, { versions })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// GET /training/versions — ALL version history for this tenant's modules in one call.
// Replaces the per-module fan-out on the Question History tab; browser-cached for a
// minute so re-opening the tab / reloading the page doesn't refetch every time.
trainingRouter.get('/versions', requireAdmin, async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    const mods = await (prisma as any).trainingModule.findMany({ where: { tenant_id: tenantId }, select: { id: true } })
    const ids  = (mods as any[]).map(m => m.id)
    const rows = ids.length
      ? await (prisma as any).trainingQuestionVersion.findMany({ where: { module_id: { in: ids } }, orderBy: [{ module_id: 'asc' }, { version: 'desc' }] })
      : []
    const byModule: Record<string, any[]> = {}
    for (const v of (rows as any[])) { (byModule[v.module_id] ??= []).push(v) }
    res.setHeader('Cache-Control', 'private, max-age=60')
    ok(res, { versions: byModule })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// ─── AI generation helpers ────────────────────────────────────────────────────

const FALLBACK_QUESTION_PROMPT = `You are a training question writer for UK care homes.
Given a training topic and its knowledge context, generate multiple-choice assessment questions.
Each question must have exactly 4 options (A, B, C, D) and one correct answer.
Output ONLY a JSON array — no markdown, no explanation.
Format: [{"text":"Question text","options":["Option A","Option B","Option C","Option D"],"correct":0}]
"correct" is the zero-based index of the correct option.`

// Appended to every generation request so the output shape is guaranteed even when
// the admin-editable system prompt doesn't specify it (the parser is also tolerant).
const QUESTION_JSON_FORMAT = `\n\nReturn ONLY a JSON array — no markdown fences, no commentary — in EXACTLY this shape:\n[{"text":"<question text>","options":["<option A>","<option B>","<option C>","<option D>"],"correct":<0-based index of the correct option>}]\nEach question must have exactly 4 options and "correct" must be the integer index (0–3) of the correct option.`

async function getTrainingPrompt(): Promise<string> {
  try {
    const prompt = await (prisma as any).aiPrompt.findUnique({
      where: { usage: 'training_question_generation' },
    })
    if (prompt?.content) return prompt.content
  } catch { /* fall through */ }
  return FALLBACK_QUESTION_PROMPT
}

function buildSeedContext(seed: any): string {
  return [
    `Training topic: ${seed.training_type}`,
    seed.summary            && `Summary: ${seed.summary}`,
    seed.care_context       && `Care home context: ${seed.care_context}`,
    seed.care_company_interaction && `Organisation responsibilities: ${seed.care_company_interaction}`,
    seed.practical_meaning  && `What staff must know in practice: ${seed.practical_meaning}`,
    seed.also_known_as?.length && `Also known as: ${seed.also_known_as.join(', ')}`,
  ].filter(Boolean).join('\n\n')
}

// Ground training-question generation in the tenant's CARE-SETTING policy seeds.
// Picks the reviewed seeds most relevant to the module topic (keyword match), so a
// care home's training questions reference care-home policies, a nursing home's the
// nursing policies. Returns '' if nothing relevant — generation falls back to the seed.
async function settingSeedContextForModule(tenantId: string, moduleName: string): Promise<string> {
  try {
    const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { facility_type: true } })
    const setting = facilityTypeToSetting(tenant?.facility_type)
    let metas: any[] = []
    for (const s of settingFallbackOrder(setting)) {
      metas = await (prisma as any).policySeed.findMany({ where: { reviewed: true, care_setting: s }, select: { id: true, section: true, title: true } })
      if (metas.length) break
    }
    if (metas.length === 0) return ''
    const words = moduleName.toLowerCase().split(/\s+/).filter(w => w.length > 3)
    const scored = metas
      .map(m => {
        const hay = `${m.section ?? ''} ${m.title ?? ''}`.toLowerCase()
        return { id: m.id as string, score: words.filter(w => hay.includes(w)).length }
      })
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
    if (scored.length === 0) return ''
    const full = await (prisma as any).policySeed.findMany({ where: { id: { in: scored.map(x => x.id) } }, select: { section: true, title: true, content: true } })
    return (full as any[]).map(f => `## ${f.section ?? f.title}\n${String(f.content).slice(0, 800)}`).join('\n\n')
  } catch { return '' }
}

// Everything a tenant question/answer generation needs to be about THIS home: the care
// setting label and the passages from the home's own policies nearest the module topic.
// The placeholders are filled when an edited prompt uses them; the same values are also
// sent, labelled, in the request, so a prompt without placeholders still receives them.
async function homeQuestionContext(tenantId: string, moduleName: string): Promise<{ setting: string; homeBlock: string }> {
  const tenant = await (prisma as any).tenant.findUnique({ where: { id: tenantId }, select: { facility_type: true } }).catch(() => null)
  const setting = settingLabelForPrompt(facilityTypeToSetting(tenant?.facility_type))
  const home = await homePolicyPassages(tenantId, moduleName, { k: 8, maxChars: 5000 })
  const homeBlock = `${HOME_LABEL}\n${home.text || "No passage in this home's policies matched this topic."}`
  return { setting, homeBlock }
}

function fillQuestionPrompt(tpl: string, vars: { topic: string; setting: string; count: number; homeBlock: string }): string {
  return tpl
    .split('{{TRAINING_TOPIC}}').join(vars.topic)
    .split('{{CARE_SETTING}}').join(vars.setting)
    .split('{{NUMBER_OF_QUESTIONS}}').join(String(vars.count))
    .split('{{HOME_POLICY_EXTRACTS}}').join(vars.homeBlock)
}

// Tolerant parser — the generation prompt is admin-editable, so the model's JSON
// shape varies. Accept a bare array or a { questions: [...] } wrapper, options as
// strings or objects, and "correct" as an index, an A–D letter, or matching text.
function parseGeneratedQuestions(raw: string): Array<{ text: string; options: string[]; correct: number }> {
  if (!raw) return []
  const clean = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim()

  let data: any = null
  try { data = JSON.parse(clean) } catch {
    // The JSON may be wrapped in prose — pull out the first array/object literal.
    for (const m of [clean.match(/\[[\s\S]*\]/)?.[0], clean.match(/\{[\s\S]*\}/)?.[0]]) {
      if (!m) continue
      try { data = JSON.parse(m); break } catch { /* try next */ }
    }
  }
  if (!data) return []

  const arr: any[] = Array.isArray(data) ? data
    : Array.isArray(data.questions) ? data.questions
    : Array.isArray(data.items)     ? data.items
    : []

  const toIndex = (v: any): number | null => {
    if (typeof v === 'number' && v >= 0 && v <= 3) return v
    if (typeof v === 'string') {
      const s = v.trim().toUpperCase()
      if (['A', 'B', 'C', 'D'].includes(s)) return s.charCodeAt(0) - 65
      const n = Number(s); if (!Number.isNaN(n) && n >= 0 && n <= 3) return n
    }
    return null
  }

  const out: Array<{ text: string; options: string[]; correct: number }> = []
  for (const q of arr) {
    const text = String(q?.text ?? q?.question ?? q?.q ?? '').trim()
    const rawOpts = q?.options ?? q?.answers ?? q?.choices
    let options: string[] = []
    if (Array.isArray(rawOpts)) {
      options = rawOpts.map((o: any) => String(typeof o === 'string' ? o : (o?.text ?? o?.option ?? o?.label ?? o?.value ?? '')).trim())
    } else if (rawOpts && typeof rawOpts === 'object') {
      options = ['A', 'B', 'C', 'D'].map(k => String(rawOpts[k] ?? rawOpts[k.toLowerCase()] ?? '').trim())
    }
    options = options.filter(Boolean).slice(0, 4)

    let correct = toIndex(q?.correct ?? q?.correctIndex ?? q?.correct_index ?? q?.answer ?? q?.correct_answer)
    if (correct === null) {
      const ans = String(q?.correct_answer ?? q?.answer ?? '').trim().toLowerCase()
      const idx = options.findIndex(o => o.toLowerCase() === ans)
      if (idx >= 0) correct = idx
    }

    if (text && options.length === 4 && correct !== null && correct >= 0 && correct <= 3) {
      out.push({ text, options, correct })
    }
  }
  return out
}

// POST /training/modules/:id/generate-questions — generate question texts from training seed
trainingRouter.post('/modules/:id/generate-questions', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') {
    err(res, 'FORBIDDEN', 'Admin access required', 403); return
  }
  const count = Math.min(parseInt(req.body?.count ?? '8', 10) || 8, 20)
  const tenantId = (req as any).user.tenant_id

  try {
    const module = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId } })
    if (!module) { err(res, 'NOT_FOUND', 'Module not found', 404); return }

    const seed = await (prisma as any).trainingSeed.findUnique({ where: { slug: module.slug } })
    if (!seed) {
      err(res, 'NO_SEED', `No training seed found for slug "${module.slug}". Add a training seed with that slug first.`, 422)
      return
    }

    try { await checkAiCreditLimit(tenantId) }
    catch (e: any) { if (e instanceof PlanLimitError) { err(res, e.code, e.message, 402); return } throw e }

    const { setting, homeBlock } = await homeQuestionContext(tenantId, module.name)
    const systemPrompt = fillQuestionPrompt(await getTrainingPrompt(), { topic: module.name, setting, count, homeBlock })
    const policyContext = await settingSeedContextForModule(tenantId, module.name)
    const userMessage  = [
      `TRAINING TOPIC: ${module.name}`,
      `CARE SETTING: ${setting}`,
      `NUMBER OF QUESTIONS: ${count}`,
      '',
      homeBlock,
      '',
      `REFERENCE: CURATED TRAINING GUIDANCE (not this home's policy; use only to fill gaps):\n${buildSeedContext(seed)}`,
      policyContext ? `\nREFERENCE: EXAMPLE POLICIES FOR THIS CARE SETTING (not this home's policy; use only to fill gaps):\n${policyContext}` : '',
      '',
      `Generate exactly ${count} multiple-choice questions for this training topic. Base them on this home's own policies first; where the home's policy and the reference differ, follow the home's policy.${QUESTION_JSON_FORMAT}`,
    ].join('\n')

    const raw       = await callClaude(systemPrompt, userMessage, { maxTokens: 4096, temperature: 0.6, feature: 'training' })
    const generated = parseGeneratedQuestions(raw)

    if (generated.length === 0) {
      err(res, 'PARSE_FAILED', 'AI returned no valid questions. Check the training_question_generation prompt.', 500)
      return
    }

    // Spread the correct answers across A/B/C/D (LLMs otherwise cluster them on A).
    const questions = balanceAnswerPositions(generated.map(q => ({
      id:      randomUUID(),
      text:    q.text,
      options: q.options,
      correct: q.correct,
    })))

    await logAiCredit(tenantId, 'training_questions')
    ok(res, { questions })
  } catch (e: any) {
    err(res, 'GENERATION_FAILED', e.message, 500)
  }
})

// POST /training/modules/:id/generate-lesson — build a full SCENARIO-BASED lesson
// (teach → real care scenario → quick check) PLUS an assessment question bank for a
// statutory module, grounded in the tenant's policies. Reuses the matching published
// standard module's cover + section images (no image regeneration). Returns the module.
trainingRouter.post('/modules/:id/generate-lesson', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') { err(res, 'FORBIDDEN', 'Admin access required', 403); return }
  const tenantId = (req as any).user.tenant_id
  try {
    const module = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId } })
    if (!module) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
    if (module.questions_locked) { err(res, 'LOCKED', 'Unlock the module before regenerating its content.', 400); return }

    try { await checkAiCreditLimit(tenantId) }
    catch (e: any) { if (e instanceof PlanLimitError) { err(res, e.code, e.message, 402); return } throw e }

    const draft = await generateAnnualModuleDraft(tenantId, { title: module.name, requires_practical: module.requires_practical })
    if (!draft.questions.length || !Array.isArray(draft.learning_content?.sections)) {
      err(res, 'GENERATION_FAILED', 'No lesson content was generated — please try again.', 502); return
    }

    // Reuse images from matching library modules instead of regenerating.
    const sections = draft.learning_content.sections as any[]
    let illustration_key: string | null = module.illustration_key
    // Source pool = any module (tenant or library) that already carries a cover.
    const candidates = await imagedSourceModules(tenantId)
    const hasSecImgs = (c: any) => Array.isArray(c?.learning_content?.sections) && c.learning_content.sections.some((s: any) => s?.image_key)

    // Cover: keep the module's existing cover, else borrow from the best name match.
    let coverMatch = module.illustration_key ? (candidates.find((c: any) => c.illustration_key === module.illustration_key) ?? null) : null
    if (!coverMatch) coverMatch = pickImageSource(module.name, module.topic_id, candidates)
    if (!illustration_key && coverMatch?.illustration_key) illustration_key = coverMatch.illustration_key

    // Section images: borrow from the best source that ACTUALLY carries section
    // images (i.e. the corresponding annual module), not just any cover. This was the
    // gap — anchoring to a cover-only source left the lesson with only a hero image.
    const withSecImgs = (candidates as any[]).filter(hasSecImgs)
    const secMatch = pickImageSource(module.name, module.topic_id, withSecImgs) ?? (hasSecImgs(coverMatch) ? coverMatch : null)
    if (secMatch) {
      const stdSecs = secMatch.learning_content.sections as any[]
      // Copy the section illustrations across by position, as far as they line up.
      sections.forEach((sec: any, i: number) => { if (!sec.image_key && stdSecs[i]?.image_key) sec.image_key = stdSecs[i].image_key })
    }
    const match = coverMatch || secMatch

    const updated = await (prisma as any).trainingModule.update({
      where: { id: module.id },
      data:  {
        learning_content:  draft.learning_content,
        questions:         draft.questions,
        duration_minutes:  draft.estimated_minutes,
        description:       (draft.learning_content.summary || module.name).slice(0, 500),
        illustration_key,
        // Which of the home's policies (and reference seeds) the lesson was grounded in,
        // so staff can open the source policy from the lesson and it can be audited.
        policy_refs:       draft.policy_refs,
        questions_version: (module.questions_version ?? 0) + 1,
        questions_locked:  false,
        questions_locked_at: null,
      },
    })
    await logAiCredit(tenantId, 'training_lesson', module.id)
    // Platform audit: keep the exact passages the lesson was built from and check which one
    // supports each section and question. Runs after the save, never throws, and is not
    // charged to the home (its AI usage is tracked under 'training_attribution').
    await recordLessonProvenance(tenantId, module.id, updated.questions_version ?? 0, draft)
    ok(res, { module: { ...updated, illustration_url: illustrationUrl(updated.illustration_key), reused_images: !!match } })
  } catch (e: any) {
    err(res, 'GENERATION_FAILED', e.message, 500)
  }
})

// POST /training/modules/:id/generate-answers — generate A/B/C/D options for existing question texts
trainingRouter.post('/modules/:id/generate-answers', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') {
    err(res, 'FORBIDDEN', 'Admin access required', 403); return
  }
  const { questions } = req.body ?? {}
  if (!Array.isArray(questions) || questions.length === 0) {
    err(res, 'INVALID', 'questions array required', 400); return
  }
  const tenantId = (req as any).user.tenant_id

  try {
    const module = await (prisma as any).trainingModule.findFirst({ where: { id: req.params.id, tenant_id: tenantId } })
    if (!module) { err(res, 'NOT_FOUND', 'Module not found', 404); return }

    const seed = await (prisma as any).trainingSeed.findUnique({ where: { slug: module.slug } })
    if (!seed) {
      err(res, 'NO_SEED', `No training seed found for slug "${module.slug}". Add a training seed with that slug first.`, 422)
      return
    }

    const { setting, homeBlock } = await homeQuestionContext(tenantId, module.name)
    const systemPrompt = fillQuestionPrompt(await getTrainingPrompt(), { topic: module.name, setting, count: questions.length, homeBlock })
    const questionList = questions.map((q: any, i: number) => `${i + 1}. ${q.text}`).join('\n')
    const userMessage  = [
      `TRAINING TOPIC: ${module.name}`,
      `CARE SETTING: ${setting}`,
      '',
      homeBlock,
      '',
      `REFERENCE: CURATED TRAINING GUIDANCE (not this home's policy; use only to fill gaps):\n${buildSeedContext(seed)}`,
      '',
      `For each of the following questions, generate exactly 4 answer options (A, B, C, D) and identify the correct one. The correct answer must agree with this home's own policies where they cover the point.\nReturn the same number of questions as given, in the same order.\n\nQuestions:\n${questionList}${QUESTION_JSON_FORMAT}`,
    ].join('\n')

    const raw       = await callClaude(systemPrompt, userMessage, { maxTokens: 4096, temperature: 0.4, feature: 'training' })
    const generated = parseGeneratedQuestions(raw)

    if (generated.length === 0) {
      err(res, 'PARSE_FAILED', 'AI returned no valid answers. Check the training_question_generation prompt.', 500)
      return
    }

    // Merge generated options back onto the original question IDs, then spread the
    // correct answers across A/B/C/D (LLMs otherwise cluster them on A).
    const enriched = balanceAnswerPositions(questions.map((q: any, i: number) => ({
      id:      q.id ?? randomUUID(),
      text:    q.text,
      options: generated[i]?.options ?? ['', '', '', ''],
      correct: generated[i]?.correct ?? 0,
    })))

    ok(res, { questions: enriched })
  } catch (e: any) {
    err(res, 'GENERATION_FAILED', e.message, 500)
  }
})

// PATCH /training/settings — update notification settings
trainingRouter.patch('/settings', async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const { notifications_enabled, notify_90d, notify_30d, notify_7d, notify_manager, question_trigger } = req.body ?? {}
  try {
    const tenant = await (prisma as any).tenant.findUnique({
      where:  { id: tenantId },
      select: { training_settings: true },
    })
    const current = (tenant?.training_settings as any) ?? {}
    const updated = {
      ...current,
      ...(notifications_enabled !== undefined && { notifications_enabled }),
      ...(notify_90d !== undefined && { notify_90d }),
      ...(notify_30d !== undefined && { notify_30d }),
      ...(notify_7d !== undefined && { notify_7d }),
      ...(notify_manager    !== undefined && { notify_manager }),
      ...(question_trigger  !== undefined && { question_trigger }),
    }
    await (prisma as any).tenant.update({
      where: { id: tenantId },
      data:  { training_settings: updated },
    })
    ok(res, { settings: updated })
  } catch (e: any) {
    err(res, 'UPDATE_FAILED', e.message, 500)
  }
})

// ─── Delivery Rules ────────────────────────────────────────────────────────────

// GET /training/delivery-rules — list all rules for tenant
trainingRouter.get('/delivery-rules', async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  try {
    const rules = await (prisma as any).trainingDeliveryRule.findMany({
      where:   { tenant_id: tenantId },
      orderBy: { created_at: 'asc' },
    })
    ok(res, { rules })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// POST /training/delivery-rules — create a new rule
trainingRouter.post('/delivery-rules', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') { err(res, 'FORBIDDEN', 'Admin access required', 403); return }
  const tenantId = (req as any).user.tenant_id
  const adminId  = (req as any).user.sub
  const {
    name, module_id, target_audience = 'all', target_user_ids = [],
    days_of_week = [], send_time, questions_per_send = 3,
    frequency_cap_day, frequency_cap_week,
  } = req.body ?? {}
  if (!name?.trim()) { err(res, 'INVALID', 'name required', 400); return }
  try {
    const rule = await (prisma as any).trainingDeliveryRule.create({
      data: {
        id:                 randomUUID(),
        tenant_id:          tenantId,
        module_id:          module_id ?? null,
        name:               name.trim(),
        rule_type:          'scheduled',
        target_audience,
        target_user_ids:    Array.isArray(target_user_ids) ? target_user_ids : [],
        days_of_week:       Array.isArray(days_of_week) ? days_of_week : [],
        send_time:          send_time ?? null,
        questions_per_send: Number(questions_per_send) || 3,
        frequency_cap_day:  frequency_cap_day  ? Number(frequency_cap_day)  : null,
        frequency_cap_week: frequency_cap_week ? Number(frequency_cap_week) : null,
        created_by:         adminId,
      },
    })
    ok(res, { rule }, 201)
  } catch (e: any) {
    err(res, 'CREATE_FAILED', e.message, 500)
  }
})

// PATCH /training/delivery-rules/:id — update rule fields or toggle active
trainingRouter.patch('/delivery-rules/:id', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') { err(res, 'FORBIDDEN', 'Admin access required', 403); return }
  const tenantId = (req as any).user.tenant_id
  const existing = await (prisma as any).trainingDeliveryRule.findFirst({
    where: { id: req.params.id, tenant_id: tenantId },
  })
  if (!existing) { err(res, 'NOT_FOUND', 'Rule not found', 404); return }

  const {
    name, module_id, target_audience, target_user_ids,
    days_of_week, send_time, questions_per_send,
    frequency_cap_day, frequency_cap_week, is_active,
  } = req.body ?? {}

  const data: Record<string, any> = {}
  if (name               !== undefined) data.name               = name.trim()
  if (module_id          !== undefined) data.module_id          = module_id ?? null
  if (target_audience    !== undefined) data.target_audience    = target_audience
  if (target_user_ids    !== undefined) data.target_user_ids    = target_user_ids
  if (days_of_week       !== undefined) data.days_of_week       = days_of_week
  if (send_time          !== undefined) data.send_time          = send_time ?? null
  if (questions_per_send !== undefined) data.questions_per_send = Number(questions_per_send) || 3
  if (frequency_cap_day  !== undefined) data.frequency_cap_day  = frequency_cap_day  ? Number(frequency_cap_day)  : null
  if (frequency_cap_week !== undefined) data.frequency_cap_week = frequency_cap_week ? Number(frequency_cap_week) : null
  if (is_active          !== undefined) data.is_active          = Boolean(is_active)

  try {
    const rule = await (prisma as any).trainingDeliveryRule.update({
      where: { id: req.params.id },
      data,
    })
    ok(res, { rule })
  } catch (e: any) {
    err(res, 'UPDATE_FAILED', e.message, 500)
  }
})

// DELETE /training/delivery-rules/:id
trainingRouter.delete('/delivery-rules/:id', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') { err(res, 'FORBIDDEN', 'Admin access required', 403); return }
  const tenantId = (req as any).user.tenant_id
  try {
    await (prisma as any).trainingDeliveryRule.deleteMany({
      where: { id: req.params.id, tenant_id: tenantId },
    })
    ok(res, { deleted: true })
  } catch (e: any) {
    err(res, 'DELETE_FAILED', e.message, 500)
  }
})

// POST /training/delivery-rules/:id/trigger — manually trigger a scheduled rule now
trainingRouter.post('/delivery-rules/:id/trigger', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') { err(res, 'FORBIDDEN', 'Admin access required', 403); return }
  const tenantId = (req as any).user.tenant_id
  const adminId  = (req as any).user.sub
  try {
    const rule = await (prisma as any).trainingDeliveryRule.findFirst({
      where: { id: req.params.id, tenant_id: tenantId },
    })
    if (!rule) { err(res, 'NOT_FOUND', 'Rule not found', 404); return }

    const staffFilter: Record<string, any> = { tenant_id: tenantId, is_active: true, role: 'staff' }
    if (rule.target_audience === 'day_shift')  staffFilter.shift_type = 'day'
    if (rule.target_audience === 'night_shift') staffFilter.shift_type = 'night'
    if (rule.target_audience === 'specific')   staffFilter.id = { in: rule.target_user_ids }

    const staff = await (prisma as any).user.findMany({
      where: staffFilter, select: { id: true, name: true },
    })

    if (!rule.module_id) { err(res, 'NO_MODULE', 'This rule has no module attached, so there is nothing to send.', 400); return }
    const mod = await (prisma as any).trainingModule.findFirst({ where: { id: rule.module_id, OR: [{ tenant_id: tenantId }, { tenant_id: null, source: 'ai_generated', approved: true }] } })
    const questions = ((mod?.questions as any[]) ?? [])
    if (questions.length === 0) {
      err(res, 'NO_QUESTIONS', `"${mod?.name ?? 'This module'}" has no locked questions yet, so there is nothing to send. Create and lock its questions first.`, 400); return
    }
    const questionIds = questions.slice(0, rule.questions_per_send).map((q: any) => q.id)
    const batchId = randomUUID()

    let delivered = 0
    const skipped: Record<string, number> = {}
    if (staff.length > 0) {
      // An explicit "Send now" bypasses the auto-trigger gate, and the log records the
      // real outcome per person instead of assuming delivery happened.
      const outcomes = await sendProactiveTrainingQuestions(tenantId, staff.map((s: any) => s.id), [rule.module_id], true)
      const byUser = new Map(outcomes.map(o => [o.user_id, o.outcome]))
      const OUTCOME_NOTE: Record<string, string> = {
        sent_whatsapp: 'delivered by WhatsApp', sent_email: 'delivered by email',
        no_contact: 'NOT delivered: no phone or email on file',
        not_enrolled: 'NOT delivered: not enrolled in this module', no_questions: 'NOT delivered: module has no questions',
        gated: 'NOT delivered: auto-send is off', failed: 'NOT delivered: send failed',
      }
      for (const o of outcomes) {
        if (o.outcome === 'sent_whatsapp' || o.outcome === 'sent_email') delivered++
        else skipped[o.outcome] = (skipped[o.outcome] ?? 0) + 1
      }
      await (prisma as any).trainingSendLog.createMany({
        data: staff.map((s: any) => ({
          id: randomUUID(), tenant_id: tenantId, rule_id: rule.id,
          module_id: rule.module_id ?? null, user_id: s.id,
          question_ids: questionIds, trigger_type: 'manual',
          triggered_by: adminId, context: `Manual trigger of rule "${rule.name}" — ${OUTCOME_NOTE[byUser.get(s.id) ?? 'failed'] ?? byUser.get(s.id)}`,
          batch_id: batchId, note: `Sent now from the rule "${rule.name}"`,
        })),
      })
    }

    const skippedNote = Object.entries(skipped).map(([k, n]) => `${n} ${k.replace(/_/g, ' ')}`).join(', ')
    ok(res, {
      sent_to: delivered, staff_names: staff.map((s: any) => s.name),
      skipped,
      message: `Delivered to ${delivered} of ${staff.length} staff${skippedNote ? ` (${skippedNote})` : ''}.`,
    })
  } catch (e: any) {
    err(res, 'TRIGGER_FAILED', e.message, 500)
  }
})

// POST /training/manual-send — one-off manual send to a target audience
trainingRouter.post('/manual-send', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') { err(res, 'FORBIDDEN', 'Admin access required', 403); return }
  const tenantId = (req as any).user.tenant_id
  const adminId  = (req as any).user.sub
  const { module_id, target_audience = 'all', target_user_ids = [], questions_per_send = 3 } = req.body ?? {}
  const note = typeof req.body?.note === 'string' && req.body.note.trim() ? req.body.note.trim().slice(0, 1000) : null
  if (!module_id) { err(res, 'INVALID', 'module_id required', 400); return }
  try {
    const staffFilter: Record<string, any> = { tenant_id: tenantId, is_active: true, role: 'staff' }
    if (target_audience === 'day_shift')  staffFilter.shift_type = 'day'
    if (target_audience === 'night_shift') staffFilter.shift_type = 'night'
    if (target_audience === 'specific')   staffFilter.id = { in: target_user_ids }

    const staff = await (prisma as any).user.findMany({
      where: staffFilter, select: { id: true, name: true },
    })
    const mod = await (prisma as any).trainingModule.findFirst({ where: { id: module_id, OR: [{ tenant_id: tenantId }, { tenant_id: null, source: 'ai_generated', approved: true }] } })
    const questions = ((mod?.questions as any[]) ?? [])
    if (questions.length === 0) {
      err(res, 'NO_QUESTIONS', `"${mod?.name ?? 'This module'}" has no locked questions yet, so there is nothing to send. Create and lock its questions first.`, 400); return
    }
    const questionIds = questions.slice(0, Number(questions_per_send) || 3).map((q: any) => q.id)
    const batchId = randomUUID()

    let delivered = 0
    const skipped: Record<string, number> = {}
    if (staff.length > 0) {
      const outcomes = await sendProactiveTrainingQuestions(tenantId, staff.map((s: any) => s.id), [module_id], true)
      const byUser = new Map(outcomes.map(o => [o.user_id, o.outcome]))
      const OUTCOME_NOTE: Record<string, string> = {
        sent_whatsapp: 'delivered by WhatsApp', sent_email: 'delivered by email',
        no_contact: 'NOT delivered: no phone or email on file',
        not_enrolled: 'NOT delivered: not enrolled in this module', no_questions: 'NOT delivered: module has no questions',
        gated: 'NOT delivered: auto-send is off', failed: 'NOT delivered: send failed',
      }
      for (const o of outcomes) {
        if (o.outcome === 'sent_whatsapp' || o.outcome === 'sent_email') delivered++
        else skipped[o.outcome] = (skipped[o.outcome] ?? 0) + 1
      }
      await (prisma as any).trainingSendLog.createMany({
        data: staff.map((s: any) => ({
          id: randomUUID(), tenant_id: tenantId, rule_id: null,
          module_id, user_id: s.id, question_ids: questionIds,
          trigger_type: 'manual', triggered_by: adminId, context: `Manual send — ${OUTCOME_NOTE[byUser.get(s.id) ?? 'failed'] ?? byUser.get(s.id)}`,
          batch_id: batchId, note,
        })),
      })
    }

    const skippedNote = Object.entries(skipped).map(([k, n]) => `${n} ${k.replace(/_/g, ' ')}`).join(', ')
    ok(res, { sent_to: delivered, staff_names: staff.map((s: any) => s.name), skipped, message: `Delivered to ${delivered} of ${staff.length} staff${skippedNote ? ` (${skippedNote})` : ''}.` })
  } catch (e: any) {
    err(res, 'TRIGGER_FAILED', e.message, 500)
  }
})

// POST /training/return-to-work — send refresher pulse to a staff member returning from absence.
// A refresher is an explicit admin action, so it bypasses the auto-trigger gate, (re-)enrols
// the person so the module appears in their hub, and the send log records what actually
// happened rather than assuming delivery.
trainingRouter.post('/return-to-work', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') { err(res, 'FORBIDDEN', 'Admin access required', 403); return }
  const tenantId = (req as any).user.tenant_id
  const adminId  = (req as any).user.sub
  const { user_id, module_id, notes } = req.body ?? {}
  if (!user_id)   { err(res, 'INVALID', 'user_id required', 400); return }
  if (!module_id) { err(res, 'INVALID', 'Choose a module for the refresher.', 400); return }
  try {
    const user = await (prisma as any).user.findFirst({
      where: { id: user_id, tenant_id: tenantId }, select: { id: true, name: true },
    })
    if (!user) { err(res, 'NOT_FOUND', 'Staff member not found', 404); return }

    const mod = await (prisma as any).trainingModule.findFirst({
      where: { id: module_id, OR: [{ tenant_id: tenantId }, { tenant_id: null, source: 'ai_generated', approved: true }] },
    })
    if (!mod) { err(res, 'NOT_FOUND', 'Module not found', 404); return }
    const questions = (mod.questions as any[]) ?? []
    if (questions.length === 0) {
      err(res, 'NO_QUESTIONS', `"${mod.name}" has no locked questions yet, so there is nothing to send. Create and lock its questions first.`, 400); return
    }
    const questionIds = questions.slice(0, 3).map((q: any) => q.id)

    // (Re-)enrol: an open enrollment is reused; a completed one gets a fresh renewal row,
    // preserving the original completion as evidence. Either way the module shows in their hub.
    const open = await (prisma as any).trainingEnrollment.findFirst({
      where: { tenant_id: tenantId, user_id, module_id, status: { in: ['not_started', 'in_progress'] } },
      select: { id: true },
    })
    if (!open) {
      const last = await (prisma as any).trainingEnrollment.findFirst({
        where: { tenant_id: tenantId, user_id, module_id }, orderBy: { renewal_count: 'desc' }, select: { renewal_count: true },
      })
      await (prisma as any).trainingEnrollment.create({
        data: {
          tenant_id: tenantId, user_id, module_id, status: 'not_started',
          assigned_by: adminId, renewal_count: (last?.renewal_count ?? -1) + 1,
        },
      })
    }

    const outcomes = await sendProactiveTrainingQuestions(tenantId, [user_id], [module_id], true)
    const outcome = outcomes[0]?.outcome ?? 'failed'
    const OUTCOME_NOTE: Record<string, string> = {
      sent_whatsapp: 'delivered by WhatsApp', sent_email: 'delivered by email',
      no_contact: 'NOT delivered: no phone or email on file',
      not_enrolled: 'NOT delivered: no enrollment', no_questions: 'NOT delivered: module has no questions',
      gated: 'NOT delivered: auto-send is off', failed: 'NOT delivered: send failed',
    }
    await (prisma as any).trainingSendLog.create({
      data: {
        id: randomUUID(), tenant_id: tenantId, rule_id: null,
        module_id, user_id,
        question_ids: questionIds, trigger_type: 'return_to_work',
        triggered_by: adminId, context: `${notes ?? 'Return to work refresher'} — ${OUTCOME_NOTE[outcome] ?? outcome}`,
        batch_id: randomUUID(), note: typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 1000) : null,
      },
    })
    const delivered = outcome === 'sent_whatsapp' || outcome === 'sent_email'
    ok(res, { triggered: delivered, staff_name: user.name, outcome, message: `${user.name}: ${OUTCOME_NOTE[outcome] ?? outcome}. The module is in their hub under My Training.` })
  } catch (e: any) {
    err(res, 'TRIGGER_FAILED', e.message, 500)
  }
})

// POST /training/post-incident — push targeted question to staff after an incident
trainingRouter.post('/post-incident', async (req: Request, res: Response) => {
  if ((req as any).user.role !== 'admin') { err(res, 'FORBIDDEN', 'Admin access required', 403); return }
  const tenantId = (req as any).user.tenant_id
  const adminId  = (req as any).user.sub
  const { module_id, target_audience = 'all', target_user_ids = [], incident_description } = req.body ?? {}
  if (!module_id)            { err(res, 'INVALID', 'module_id required', 400); return }
  if (!incident_description) { err(res, 'INVALID', 'incident_description required', 400); return }
  try {
    const staffFilter: Record<string, any> = { tenant_id: tenantId, is_active: true, role: 'staff' }
    if (target_audience === 'day_shift')  staffFilter.shift_type = 'day'
    if (target_audience === 'night_shift') staffFilter.shift_type = 'night'
    if (target_audience === 'specific')   staffFilter.id = { in: target_user_ids }

    const staff = await (prisma as any).user.findMany({
      where: staffFilter, select: { id: true, name: true },
    })
    const mod = await (prisma as any).trainingModule.findFirst({ where: { id: module_id, OR: [{ tenant_id: tenantId }, { tenant_id: null, source: 'ai_generated', approved: true }] } })
    const questions = ((mod?.questions as any[]) ?? [])
    if (questions.length === 0) {
      err(res, 'NO_QUESTIONS', `"${mod?.name ?? 'This module'}" has no locked questions yet, so there is nothing to send. Create and lock its questions first.`, 400); return
    }
    const questionIds = questions.slice(0, 3).map((q: any) => q.id)
    const batchId = randomUUID()

    let delivered = 0
    const skipped: Record<string, number> = {}
    if (staff.length > 0) {
      const outcomes = await sendProactiveTrainingQuestions(tenantId, staff.map((s: any) => s.id), [module_id], true)
      const byUser = new Map(outcomes.map(o => [o.user_id, o.outcome]))
      const OUTCOME_NOTE: Record<string, string> = {
        sent_whatsapp: 'delivered by WhatsApp', sent_email: 'delivered by email',
        no_contact: 'NOT delivered: no phone or email on file',
        not_enrolled: 'NOT delivered: not enrolled in this module', no_questions: 'NOT delivered: module has no questions',
        gated: 'NOT delivered: auto-send is off', failed: 'NOT delivered: send failed',
      }
      for (const o of outcomes) {
        if (o.outcome === 'sent_whatsapp' || o.outcome === 'sent_email') delivered++
        else skipped[o.outcome] = (skipped[o.outcome] ?? 0) + 1
      }
      await (prisma as any).trainingSendLog.createMany({
        data: staff.map((s: any) => ({
          id: randomUUID(), tenant_id: tenantId, rule_id: null,
          module_id, user_id: s.id, question_ids: questionIds,
          trigger_type: 'post_incident', triggered_by: adminId,
          context: `${incident_description} — ${OUTCOME_NOTE[byUser.get(s.id) ?? 'failed'] ?? byUser.get(s.id)}`,
          batch_id: batchId, note: String(incident_description).trim().slice(0, 2000),
        })),
      })
    }
    const skippedNote = Object.entries(skipped).map(([k, n]) => `${n} ${k.replace(/_/g, ' ')}`).join(', ')
    ok(res, { sent_to: delivered, staff_names: staff.map((s: any) => s.name), skipped, message: `Delivered to ${delivered} of ${staff.length} staff${skippedNote ? ` (${skippedNote})` : ''}.` })
  } catch (e: any) {
    err(res, 'TRIGGER_FAILED', e.message, 500)
  }
})

// GET /training/send-events — the sends an admin triggered (manual, return to work, post-incident),
// one entry per send rather than one per staff member, with the note and each person's result.
//
// Rows written before batch_id existed are grouped by trigger, module, sender and timestamp (a
// send's rows share one createMany timestamp), and their note is recovered from context, where
// it sat in front of " — <outcome>".
trainingRouter.get('/send-events', async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const limit = Math.min(parseInt((req.query as any).limit ?? '30', 10) || 30, 100)
  const type = String((req.query as any).type ?? '')
  const TYPES = ['manual', 'return_to_work', 'post_incident']
  try {
    const rows = await (prisma as any).trainingSendLog.findMany({
      where:   { tenant_id: tenantId, trigger_type: { in: TYPES.includes(type) ? [type] : TYPES } },
      orderBy: { sent_at: 'desc' },
      take:    1500,
    })
    const split = (context: string | null) => {
      const c = context ?? ''
      const at = c.lastIndexOf(' — ')
      return at < 0 ? { before: c, outcome: '' } : { before: c.slice(0, at), outcome: c.slice(at + 3) }
    }
    const groups = new Map<string, any>()
    for (const r of rows as any[]) {
      const key = r.batch_id ?? `${r.trigger_type}|${r.module_id}|${r.triggered_by}|${new Date(r.sent_at).toISOString()}`
      let g = groups.get(key)
      if (!g) {
        if (groups.size >= limit) continue
        const { before } = split(r.context)
        const legacyNote = r.trigger_type === 'manual'
          ? (before.startsWith('Manual trigger of rule') ? before.replace('Manual trigger of rule', 'Sent now from the rule') : null)
          : (before && before !== 'Return to work refresher' ? before : null)
        g = {
          id: key, trigger_type: r.trigger_type, module_id: r.module_id, triggered_by: r.triggered_by,
          sent_at: r.sent_at, note: r.note ?? legacyNote, recipients: [] as any[],
        }
        groups.set(key, g)
      }
      // The oldest rows predate outcome recording and were logged as sent.
      const outcome = split(r.context).outcome || 'sent'
      g.recipients.push({ user_id: r.user_id, outcome, delivered: outcome === 'sent' || outcome.startsWith('delivered') })
    }
    const events = [...groups.values()]
    const userIds = [...new Set(events.flatMap(e => [e.triggered_by, ...e.recipients.map((x: any) => x.user_id)]).filter(Boolean))]
    const moduleIds = [...new Set(events.map(e => e.module_id).filter(Boolean))]
    const [users, modules] = await Promise.all([
      (prisma as any).user.findMany({ where: { id: { in: userIds }, tenant_id: tenantId }, select: { id: true, name: true, job_role: true } }),
      (prisma as any).trainingModule.findMany({ where: { id: { in: moduleIds } }, select: { id: true, name: true } }),
    ])
    const userBy = new Map((users as any[]).map(u => [u.id, u]))
    const moduleBy = new Map((modules as any[]).map(m => [m.id, m]))
    ok(res, {
      events: events.map(e => ({
        id: e.id, trigger_type: e.trigger_type, sent_at: e.sent_at, note: e.note,
        module: e.module_id ? (moduleBy.get(e.module_id) ?? null) : null,
        triggered_by: e.triggered_by ? (userBy.get(e.triggered_by)?.name ?? null) : null,
        total: e.recipients.length,
        delivered: e.recipients.filter((x: any) => x.delivered).length,
        recipients: e.recipients.map((x: any) => ({
          name: userBy.get(x.user_id)?.name ?? 'Former staff member', job_role: userBy.get(x.user_id)?.job_role ?? null,
          outcome: x.outcome, delivered: x.delivered,
        })),
      })),
    })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})

// GET /training/send-log — recent send activity, enriched with user/module names
trainingRouter.get('/send-log', async (req: Request, res: Response) => {
  const tenantId = (req as any).user.tenant_id
  const limit    = Math.min(parseInt((req.query as any).limit ?? '50', 10) || 50, 100)
  try {
    const logs = await (prisma as any).trainingSendLog.findMany({
      where: { tenant_id: tenantId }, orderBy: { sent_at: 'desc' }, take: limit,
    })
    const userIds   = [...new Set<string>(logs.map((l: any) => l.user_id))]
    const moduleIds = [...new Set<string>(logs.map((l: any) => l.module_id).filter(Boolean))]
    const [users, modules] = await Promise.all([
      (prisma as any).user.findMany({
        where: { id: { in: userIds } }, select: { id: true, name: true, job_role: true, shift_type: true },
      }),
      (prisma as any).trainingModule.findMany({
        where: { id: { in: moduleIds } }, select: { id: true, name: true },
      }),
    ])
    const userMap   = Object.fromEntries(users.map((u: any) => [u.id, u]))
    const moduleMap = Object.fromEntries(modules.map((m: any) => [m.id, m]))
    ok(res, {
      logs: logs.map((l: any) => ({
        ...l,
        user:   userMap[l.user_id] ?? { id: l.user_id, name: 'Unknown' },
        module: l.module_id ? (moduleMap[l.module_id] ?? null) : null,
      })),
    })
  } catch (e: any) {
    err(res, 'FETCH_FAILED', e.message, 500)
  }
})
