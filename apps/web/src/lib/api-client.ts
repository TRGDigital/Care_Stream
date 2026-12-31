
import { attrVisitor } from './attr-visitor'
/** One policy's published history, from GET /policies/history. */
export type PolicyHistoryEntry = {
  policy_id: string
  policy_name: string
  carestream_written: boolean
  versions: Array<{
    version_id: string
    version: string
    published_at: string
    published_by: string | null
    change_count: number
    is_current: boolean
    is_original: boolean
    changes: Array<{
      requirement: string
      section_title: string | null
      new_text: string
      old_text: string
      reference_key: string | null
      regulation: string | null
      reverted: boolean
    }>
    approvals: Array<{
      stage: string
      decision: string
      approver_name: string | null
      comment: string | null
      at: string
    }>
  }>
}

/** A regulation in scope with no policy behind it, from GET /analytics/gaps/missing-policies. */
export type AuditRepeatFailure = { template_id: string; audit_name: string; subject: string | null; question: string; section: string; streak: number; last_failed: string; run_id: string }
export type AuditInsights = {
  months: number; overall: number | null; completed_runs: number
  audits: Array<{ template_id: string; name: string; frequency: string; subject_scope: string; runs: number; latest_pct: number | null; previous_pct: number | null; change: number | null; series: Array<{ month: string; pct: number; runs: number }> }>
  repeat_failures: AuditRepeatFailure[]
}
export type AuditTemplateInsights = {
  template: { id: string; name: string; subject_scope: string }
  runs: Array<{ run_id: string; completed_at: string; month: string; subject: string | null; pct: number | null; pass: number; total: number }>
  sections: Array<{ title: string; series: Array<number | null> }>
  questions: Array<{ text: string; section: string; outcomes: Array<'pass' | 'fail' | 'na' | 'unanswered' | 'info' | null>; fails: number; pass_rate: number | null; streak: number }>
}
export type AuditGroupInsights = {
  months?: number
  sites: Array<{ tenant_id: string; name: string; is_current: boolean; completed_runs: number; score: number | null; repeat_failures: number; open_actions: number; overdue_actions: number; overdue_scheduled: number }>
  audits: Array<{ name: string; scores: Record<string, number> }>
}

export type AuditActionCloseout = {
  completion_note?: string | null
  evidence?: Array<{ id: string; file_name: string }>
  extension_status?: 'pending' | 'approved' | 'declined' | null
  extension_requested_to?: string | null
  extension_reason?: string | null
  extension_decided_by?: string | null
  verified_result?: 'fixed' | 'not_fixed' | null
  verified_at?: string | null
  verified_by?: string | null
  verify_note?: string | null
}
export type PreviousAuditAction = {
  id: string; description: string; priority: string; status: string; assigned_to: string | null; external_name: string | null
  due_date: string | null; done_at: string | null; completion_note: string | null; evidence: Array<{ id: string; file_name: string }>
  verified_result: 'fixed' | 'not_fixed' | null; verified_by: string | null; verify_note: string | null
}

export type AuditAssignment = {
  id: string; template_id: string; template_name: string; subject_scope: string
  assigned_user_id: string; assigned_name: string; assigned_role: string | null
  subject: string | null; subject_room: string | null; due_date: string; repeat: string
  status: 'open' | 'completed' | 'missed' | 'cancelled'; overdue: boolean; days_overdue: number
  run_id: string | null; run_status: string | null; completed_at: string | null; escalated_at: string | null
  notes: string | null; created_at: string
}

export type AuditEditorQuestion = {
  id: string | null; key: string; text: string; type: string; settings: any
  show_if: { key: string; equals: string[] } | null; quality_statement_id: string | null
}
export type AuditEditorTemplate = {
  id: string; tenant_id: string | null; name: string; description: string | null; frequency: string
  subject_scope: string; requires_shift: boolean; version: number; module_ids: string[]; is_seed: boolean
  sections: Array<{ id: string | null; title: string; questions: AuditEditorQuestion[] }>
}

export type TrainingMatrixStatus =
  | 'in_date' | 'due_soon' | 'expired' | 'overdue' | 'practical_due'
  | 'in_progress' | 'not_started' | 'missing' | 'none' | 'agency'
export type TrainingMatrixCell = {
  status: TrainingMatrixStatus; required: boolean; enrollment_id?: string | null
  completed_at?: string | null; due_date?: string | null; valid_until?: string | null; detail?: string | null
}
export type TrainingMatrix = {
  columns: Array<{ key: string; kind: 'digital' | 'face_to_face' | 'safe_to_work'; label: string; module_id: string | null }>
  rows: Array<{
    user_id: string; name: string; job_role: string | null; is_agency: boolean
    required: number; met: number; gaps: number; compliance_pct: number | null; safe_to_work_ok: boolean | null
    cells: Record<string, TrainingMatrixCell>
  }>
  summary: { staff: number; fully_compliant: number; missing: number; expired_or_overdue: number; due_soon: number; no_requirements: number }
  features: { face_to_face: boolean; workforce: boolean }
  has_requirements: boolean
}
export type TrainingRequirementsConfig = {
  items: Array<{ job_role: string; module_id: string; module_name: string }>
  face_to_face: Array<{ job_role: string; module_id: string; module_name: string }>
  roles: Array<{ name: string; staff: number }>
  unassigned_staff: number
  modules: Array<{ id: string; name: string; category: string; group: 'adhoc' | 'prebuilt' | 'cpd' }>
}

export type MissingPolicyReport = {
  analysed: boolean
  analysed_at: string | null
  /** Out of date in some way; `stale_reason` says how. NOT the same as wrong. */
  stale: boolean
  stale_reason: string | null
  /** False only when the verdict itself cannot be believed, and the list must be hidden. */
  usable: boolean
  regulations_in_scope: number
  regulations_analysed: number
  counts: { covered: number; partial: number; gap: number }
  missing: Array<{ title: string; regulations: Array<{ reference_key: string; official_name: string }> }>
}

/** A policy the home has paid us to write. */
export type PolicyIntakeField = { key: string; label: string; help?: string; shared?: boolean; supplied: boolean; value: string | null }
export type PolicyPurchase = {
  id: string
  policy_title: string
  product_slug?: string | null
  reference_keys: string[]
  price_pence: number
  currency: string
  status: 'paid' | 'awaiting_details' | 'drafting' | 'drafted' | 'approved' | 'refunded'
  policy_id: string | null
  purchased_at: string
  approved_at: string | null
  intake?: { fields: PolicyIntakeField[]; missing: number; complete: boolean }
}

/** Which named roles a home's own policies ask for, from GET /settings/role-mentions. */
export type RoleMentionScan = {
  scanned_at: string
  policies_scanned: number
  policies_unreadable: number
  mentions: Array<{ key: string; label: string; policies: number; example: string | null; policy_list?: Array<{ policy_id: string; policy_name: string }> }>
  /** The people named in Organisation details when this was checked, and where their NAME is written into policies. */
  name_usage?: Array<{ name: string; roles: string[]; former?: boolean; total_occurrences: number; policies: Array<{ policy_id: string; policy_name: string; occurrences: number; writable: boolean }> }>
}
// Typed fetch client for the CareStreamAI API.
// All requests attach the NextAuth access token as Bearer.
// Response envelope: { success, data } | { success: false, error: { code, message } }

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

// Turn a relative API asset path (e.g. /public/training/image/uuid.webp) into a
// fully-qualified URL the browser can load. Passes through absolute URLs.
export function apiAssetUrl(path?: string | null): string | null {
  if (!path) return null
  return /^https?:\/\//.test(path) ? path : `${API_URL}${path}`
}

export interface StaffContact {
  login_url:       string
  inbound_email:   string | null
}

// Monthly annual-training-module allocation usage (the per-plan licence pool).
export interface LicenseUsage {
  used:      number
  limit:     number | null   // null = unlimited (Enterprise)
  remaining: number | null
  resets_at: string
}

// Plan feature flags + licence usage, used to grey out / unlock features.
export type TrainingCourseDetail = {
  enrollment_id: string; module_id: string; module_name: string; kind: 'Annual' | 'Training'; cpd: boolean
  status: 'not_started' | 'started' | 'complete' | 'expired'
  allocated_at: string | null; due_date: string | null; overdue: boolean; started_at: string | null; completed_at: string | null
  answered: number; total_questions: number; correct: number; score_pct: number | null
  attempts: number; learn_minutes: number; relearn_required: boolean
  baseline: { score: number; total: number } | null; reflection: string | null
  incorrect: Array<{ question: string; their_answer: { letter: string; text: string | null } | null; correct_answer: { letter: string; text: string | null } | null }>
}
export type TrainingSuggestion = { id: string; tone: 'concern' | 'check' | 'praise'; course: string | null; enrollment_id: string | null; title: string; evidence: string[]; suggestion: string; action_text: string; low_confidence: boolean }
export type TrainingOutstandingItem = { key: string; type: 'cpd' | 'annual' | 'adhoc' | 'f2f'; title: string; state: 'missed' | 'not_started' | 'partial' | 'not_recorded'; note: string; allocated_at: string | null; due_date: string | null; overdue: boolean; cpd: boolean }
export type TrainingDetail = {
  person: { id: string; name: string; job_role: string | null }
  supervision: { id: string; type: string; held_on: string; status: string } | null
  linked: Array<{ action_id: string; description: string; action_status: string; added_on: string | null; course: TrainingCourseDetail | null }>
  others: TrainingCourseDetail[]
  follow_up: Array<{ method: 'learn' | 'retry'; label: string | null; when: string }>
  suggestions: TrainingSuggestion[]
  outstanding: TrainingOutstandingItem[]
  since: string | null; generated_at: string
}

export type TrainingBriefItem = { module_name: string; kind: 'Annual' | 'Training'; due_date: string | null; completed_at: string | null; score_pct: number | null; cpd: boolean }
export type TrainingBrief = {
  person: { id: string; name: string; job_role: string | null }; generated_at: string; previous: { type: string; held_on: string } | null; since: string | null
  totals: { assigned: number; completed: number; overdue: number; avg_score: number | null; cpd_hours: number; cpd_completed: number }
  training: { overdue: TrainingBriefItem[]; due_soon: TrainingBriefItem[]; in_progress: TrainingBriefItem[]; expired: TrainingBriefItem[]; low_scores: TrainingBriefItem[]; completed_since: TrainingBriefItem[] }
  cqc: { assigned: number; answered: number; pending: number; avg_score: number | null; weak: Array<{ domain: string; score: number }> }
  knowledge_gaps: number
  actions: Array<{ id: string; description: string; status: string; module_name: string | null; set_on: string | null }>
  topics: string[]
}

export type SearchRecord = { id: string; title: string; sub: string | null; annual?: boolean; cpd?: boolean }

export interface PlanFeatures {
  plan_name:              string | null
  price_monthly_pence:    number | null
  price_annual_pence:     number | null
  has_advanced_analytics: boolean
  has_cqc_report:         boolean
  has_gap_detection:      boolean
  has_gap_fixing?:        boolean   // adopt a fix, approvals, publish: Professional and Enterprise
  has_face_to_face:       boolean
  has_custom_audits:      boolean
  has_effectiveness:      boolean
  has_training_impact:    boolean
  has_workforce_compliance: boolean
  has_supervisions?: boolean       // supervisions and appraisals: Starter, Professional and Enterprise
  supervision_training?: boolean   // training linked to supervisions is on for this account
  view_as?: 'off' | 'view' | 'act' // an admin can look at a staff member's hub (view), and on test accounts act as them (act)
  has_audit_recommendations?: boolean
  tier?: string
  annual_license:         LicenseUsage
}

// A workforce compliance credential (DBS / right to work / registration / reference).
export interface Credential {
  present:    boolean
  reference:  string | null
  issued_at:  string | null
  expires_at: string | null
  notes:      string | null
  registration_body?:   string | null
  sponsorship_ends_at?: string | null
  status:     string
  document:   { name: string; type: string; size: number; uploaded_at: string } | null
}

// Personal details, contract and holiday entitlement (admins only).
export interface StaffDetails {
  date_of_birth: string | null
  emergency:   { name: string | null; relationship: string | null; phone: string | null; phone_alt: string | null }
  next_of_kin: { name: string | null; relationship: string | null; phone: string | null; address: string | null }
  contract:    { type: string | null; hours_per_week: number | null; probation_ends_on: string | null }
  holiday:     { entitlement: number | null; unit: 'days' | 'hours'; year_start: string | null }
}

// Supervision / appraisal: the derived latest+next cell, and a full record.
export interface SupCell { last_on: string | null; conducted_by: string | null; next_on: string | null; next_due: string | null; status: string }
export interface SupRecord { id: string; type: string; status?: string; held_on: string; conducted_by: string | null; next_due: string | null; notes: string | null }

export interface TranslationSuggestion {
  id: string
  lang_code: string
  lang_name: string
  source_text: string
  machine_text: string
  suggested_text: string
  content_kind: string
  context_label: string
  status: 'pending' | 'approved' | 'rejected'
  suggested_by_name: string
  reviewed_by: string
  reviewed_at: string | null
  created_at: string
  updated_at: string
}

export interface Citation {
  policy_id:         string
  policy_name:       string
  version:           number
  document_category: string
}

// A CareStream-provided reference (platform Knowledge Base guidance) that helped
// ground an answer — surfaced as a labelled source, with no policy to open.
export interface SeedSource {
  name: string
}

// An external regulation/reference (from /platform/regulations) that the grounding
// policies quote — surfaced as a labelled source linking to the official text.
export interface ReferenceSource {
  name: string
  url?: string
}

// A manually-added home knowledge entry that grounded an answer — surfaced as
// its own labelled source, distinct from CareStream platform guidance.
export interface ManualSource {
  name: string
}

export interface KnowledgeEntry {
  id:                 string
  tenant_id:          string
  question:           string
  answer:             string
  source_type:        string
  source_id:          string | null
  source_name:        string
  knowledge_category: string
  vector_id:          string | null
  approved:           boolean
  approved_at:        string | null
  approved_by:        string | null
  created_at:         string
  updated_at:         string
}

export interface QueryResponse {
  queryId:            string | null
  responseHtml:       string
  intentType:         string
  citations:          Citation[]
  seedSources?:       SeedSource[]
  manualSources?:     ManualSource[]
  referenceSources?:  ReferenceSource[]
  noMatch:            boolean
  languageDetected:   string
  responseTimeMs:     number
  suggestedQuestions?: string[]
}

// The login token lasts an hour. A long run on a page (the /gaps analyses work for much longer) keeps the token it started with, so
// when a request comes back 401 we first ask for a fresh one (the long lived refresh behind the session) and try the SAME request once more.
// Only if there is no fresh token do we send the person to sign in. One refresh is shared by every request that fails at the same moment (the
// refresh token rotates, so two at once would reject each other), and a refreshed token is remembered so later calls made with the old one use it straight away.
const refreshedTokens = new Map<string, string>()
let refreshInFlight: Promise<string | null> | null = null
async function freshTokenFor(stale: string): Promise<string | null> {
  if (typeof window === 'undefined') return null
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const { getSession } = await import('next-auth/react')   // loaded only here, so marketing and platform bundles stay free of it
        const sess: any = await getSession()
        return sess && !sess.error && typeof sess.accessToken === 'string' ? sess.accessToken : null
      } catch { return null }
    })().finally(() => { setTimeout(() => { refreshInFlight = null }, 2000) })
  }
  const fresh = await refreshInFlight
  if (fresh && fresh !== stale) { refreshedTokens.set(stale, fresh); return fresh }
  return null
}
const currentToken = (t: string) => { let n = t, i = 0; while (refreshedTokens.has(n) && i++ < 5) n = refreshedTokens.get(n)!; return n }

async function apiFetch<T>(
  path:    string,
  token:   string,
  options: RequestInit = {},
  retried = false,
): Promise<T> {
  token = currentToken(token)
  const isFormData = options.body instanceof FormData
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      Authorization: `Bearer ${token}`,
      ...(options.headers as Record<string, string> | undefined ?? {}),
    },
  })
  const body = await res.json()
  if (res.status === 401) {
    // Carry the current location so signing back in returns the user to exactly
    // where they were working, instead of dumping them on the dashboard.
    // During a "view hub as" the way back is a one time token held in this tab: use it, so the admin is not stranded on a password page.
    if (typeof window !== 'undefined' && (() => { try { return !!sessionStorage.getItem('cs-view-as-return') } catch { return false } })()) { import('@/lib/view-as-client').then(m => m.endViewAs(undefined)); throw new Error('This view has ended.') }
    if (!retried) { const fresh = await freshTokenFor(token); if (fresh) return apiFetch<T>(path, fresh, options, true) }
    if (typeof window !== 'undefined') window.location.href = `/login?callbackUrl=${encodeURIComponent(window.location.pathname + window.location.search)}`
    throw new Error('Session expired. Please sign in again.')
  }
  if (!res.ok || !body.success) {
    // Carry the error code and status, so callers can tell a plan limit (FREE_POLICY_LIMIT_REACHED,
    // UPGRADE_REQUIRED...) from a failure without parsing the message.
    const e: any = new Error(body.error?.message ?? `API error ${res.status}`)
    e.code = body.error?.code
    e.status = res.status
    throw e
  }
  return body.data as T
}

/** The API error code carried on an error thrown by apiFetch, if any. */
export const errorCode = (e: unknown): string | undefined => (e as any)?.code

/** Codes that mean "this needs a paid plan" (or a free allowance is used up). */
export const isUpgradeCode = (c?: string) =>
  !!c && ['UPGRADE_REQUIRED', 'FREE_POLICY_LIMIT_REACHED', 'FREE_AI_BUDGET_REACHED', 'FREE_DAILY_PAUSE', 'FREE_DETAIL_LOCKED', 'FEATURE_NOT_AVAILABLE'].includes(c)

export function createApiClient(token: string) {
  return {
    query: {
      send: (data: { query_text: string; policy_id?: string; staff_name?: string; document_category?: 'internal_policy' | 'staff_handbook' | 'training_module' | 'cqc_report' | 'audit_report' | 'business_continuity' | 'resident'; chat_session_id?: string; language?: string; conversation_history?: Array<{ role: 'user' | 'assistant'; content: string }> }) =>
        apiFetch<QueryResponse>('/query', token, {
          method: 'POST',
          body:   JSON.stringify(data),
        }),
      list: (params?: Record<string, string>) => {
        const qs = params ? '?' + new URLSearchParams(params) : ''
        return apiFetch<any>(`/query${qs}`, token)
      },
      session: (sessionId: string) =>
        apiFetch<{ messages: any[] }>(`/query/session/${sessionId}`, token),
      deleteSession: (sessionId: string) =>
        apiFetch<{ deleted: boolean }>(`/query/session/${sessionId}/delete`, token, { method: 'PATCH' }),
      feedback: (queryId: string, rating: 'positive' | 'negative') =>
        apiFetch<{ saved: boolean }>(`/query/${queryId}/feedback`, token, { method: 'POST', body: JSON.stringify({ rating }) }),
      // Translate the starter questions into the staff member's first language.
      suggested: (questions: string[]) =>
        apiFetch<{ questions: string[] }>('/query/suggested', token, { method: 'POST', body: JSON.stringify({ questions }) }),
      // Role-linked, rotating starter questions for a new chat in the given topic.
      starters: (category: string) =>
        apiFetch<{ questions: string[] }>(`/query/starters?category=${encodeURIComponent(category)}`, token),
      // Re-render an already-generated answer in another language (for the chat
      // language toggle) — works both directions, including back to English.
      translate: (html: string, language: string) =>
        apiFetch<{ html: string }>('/query/translate', token, { method: 'POST', body: JSON.stringify({ html, language }) }),
      // Stream the answer paragraph by paragraph (SSE). Calls onParagraph as each block
      // arrives, then onDone with the final payload (citations, suggestions, etc.).
      stream: async (
        data: { query_text: string; policy_id?: string; staff_name?: string; document_category?: 'internal_policy' | 'staff_handbook' | 'training_module' | 'cqc_report' | 'audit_report' | 'business_continuity' | 'resident'; chat_session_id?: string; language?: string; conversation_history?: Array<{ role: 'user' | 'assistant'; content: string }> },
        handlers: { onParagraph: (html: string) => void; onDone: (d: { html: string; photos?: Array<{ id: string; caption: string | null; people_note: string | null; url: string }>; videos?: import('./residents-api').HubVideo[]; citations?: Citation[]; seedSources?: SeedSource[]; manualSources?: ManualSource[]; referenceSources?: ReferenceSource[]; suggestedQuestions?: string[]; queryId?: string; languageDetected?: string; noMatch?: boolean }) => void; onError: (msg: string) => void },
      ): Promise<void> => {
        const res = await fetch(`${API_URL}/query/stream`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify(data),
        })
        if (res.status === 401) { if (typeof window !== 'undefined') window.location.href = `/login?callbackUrl=${encodeURIComponent(window.location.pathname + window.location.search)}`; throw new Error('Session expired.') }
        if (!res.ok || !res.body) { handlers.onError('Could not start the answer.'); return }
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let buf = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buf += decoder.decode(value, { stream: true })
          let i: number
          while ((i = buf.indexOf('\n\n')) !== -1) {
            const raw = buf.slice(0, i); buf = buf.slice(i + 2)
            const line = raw.startsWith('data: ') ? raw.slice(6) : raw.trim()
            if (!line) continue
            let ev: { type?: string; html?: string; error?: string; [k: string]: unknown }
            try { ev = JSON.parse(line) } catch { continue }
            if (ev.type === 'paragraph' && ev.html) handlers.onParagraph(ev.html)
            else if (ev.type === 'done') handlers.onDone(ev as never)
            else if (ev.type === 'error') handlers.onError(String(ev.error ?? 'Something went wrong.'))
          }
        }
      },
    },

    policies: {
      // Lifetime policy allowance for the "X of 5 policies used" strip. limited:false on paid tenants.
      allowance: () => apiFetch<{ limited: boolean; used: number; limit: number | null; remaining: number | null }>('/policies/allowance', token),
      // The companion document: the legislation this policy was written against. Returns
      // false when there is nothing to show (an uploaded policy has no provenance), so the
      // caller can hide the button rather than offer a download that errors.
      downloadLegislation: async (id: string, filename: string): Promise<boolean> => {
        const res = await fetch(`${API_URL}/policies/${id}/legislation-pdf`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) return false
        const blob = await res.blob()
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        document.body.appendChild(a)
        a.click()
        a.remove()
        URL.revokeObjectURL(url)
        return true
      },
      // What we still need to know about this service before its policies stop guessing.
      intake: () => apiFetch<{ intake: TenantIntake }>('/policies/intake', token),
      saveIntake: (answers: Record<string, string>) =>
        apiFetch<{ saved: number; cleared: number; intake: TenantIntake }>('/policies/intake', token, {
          method: 'POST', body: JSON.stringify({ answers }),
        }),
      // The original uploaded file, streamed as a real download. apiFetch is not used:
      // it parses every response as JSON, and this one is a PDF or a Word document.
      // Returns null when the policy has no uploaded original (CareStream-written
      // policies are markdown), so the caller can fall back to the print view.
      downloadOriginal: async (id: string, filename: string): Promise<boolean> => {
        // The uploaded original first. If there is none -- a CareStream-written policy
        // is markdown -- fall through to the generated PDF, so the button downloads a
        // real document either way.
        let res = await fetch(`${API_URL}/policies/${encodeURIComponent(id)}/file`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (!res.ok) {
          res = await fetch(`${API_URL}/policies/${encodeURIComponent(id)}/pdf`, {
            headers: { Authorization: `Bearer ${token}` },
          })
          if (!res.ok) return false
          if (!/\.pdf$/i.test(filename)) filename = `${filename.replace(/\.[^.]+$/, '')}.pdf`
        }
        const blob = await res.blob()
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        document.body.appendChild(a)
        a.click()
        a.remove()
        // Revoked on the next tick: revoking immediately can cancel the download in
        // some browsers before it has started reading the blob.
        setTimeout(() => URL.revokeObjectURL(url), 10_000)
        return true
      },

      // What changed, when, why and who signed it off. The version call returns the policy's
      // full text as published on that date.
      history: () =>
        apiFetch<{ history: PolicyHistoryEntry[] }>('/policies/history', token),
      versionContent: (versionId: string) =>
        apiFetch<{ policy_name: string; version: string; published_at: string; published_by: string | null; content: string; html: string }>(`/policies/history/${versionId}`, token),

      list: (params?: Record<string, string>) => {
        const qs = params ? '?' + new URLSearchParams(params) : ''
        return apiFetch<any>(`/policies${qs}`, token)
      },
      upload: (formData: FormData) =>
        fetch(`${API_URL}/policies`, {
          method:  'POST',
          headers: { Authorization: `Bearer ${token}` },
          body:    formData,
        }).then(r => r.json()),
      archive: (id: string) =>
        apiFetch<any>(`/policies/${id}`, token, { method: 'DELETE' }),
      update: (id: string, data: { generic_onboarding?: boolean; name?: string }) =>
        apiFetch<{ policy: any }>(`/policies/${id}`, token, { method: 'PATCH', body: JSON.stringify(data) }),
      version: (id: string, formData: FormData) =>
        fetch(`${API_URL}/policies/${id}/version`, {
          method:  'POST',
          headers: { Authorization: `Bearer ${token}` },
          body:    formData,
        }).then(r => r.json()),
      bulkUpload: (formData: FormData) =>
        fetch(`${API_URL}/policies/bulk`, {
          method:  'POST',
          headers: { Authorization: `Bearer ${token}` },
          body:    formData,
        }).then(r => r.json()).then((b: any) => b?.data ?? null),  // unwrap { results, errors, skipped, total }
      check: (files: Array<{ filename: string; name: string; hash: string }>) =>
        apiFetch<{ checks: Array<{ filename: string; classification: 'new' | 'exact_duplicate' | 'name_match'; existing?: { id: string; name: string; version: number } }> }>(
          '/policies/check', token, { method: 'POST', body: JSON.stringify({ files }) }
        ),
      retry: (id: string) =>
        apiFetch<any>(`/policies/${id}/retry`, token, { method: 'POST' }),
      permanentDelete: (id: string) =>
        apiFetch<any>(`/policies/${id}/delete`, token, { method: 'POST' }),
      duplicates: () =>
        apiFetch<{ duplicates: Array<{ id: string; name: string; document_category: string; version: number; created_at: string; score: number; match: { id: string; name: string; version: number; created_at: string; status: string } }> }>(
          '/policies/duplicates', token
        ),
      resolveDuplicate: (id: string, action: 'keep_both' | 'replace' | 'cancel') =>
        apiFetch<{ resolved: boolean; action: string }>(`/policies/${id}/duplicate/resolve`, token, { method: 'POST', body: JSON.stringify({ action }) }),
      similarNamed: () =>
        apiFetch<{ notes: Array<{ id: string; name: string; matched_name: string; content_pct: number | null }> }>('/policies/similar-named', token),
      suggested: () =>
        apiFetch<{ items: Array<{ slug: string; title: string; description: string; price_pence: number }>; pushed_at: string | null }>('/policies/suggested', token),
      dismissSuggested: (slug: string) =>
        apiFetch<{ dismissed: boolean }>(`/policies/suggested/${encodeURIComponent(slug)}/dismiss`, token, { method: 'POST' }),
      dismissSimilarNamed: (id: string) =>
        apiFetch<{ dismissed: boolean }>(`/policies/${id}/similar-named/dismiss`, token, { method: 'POST' }),
      backfillSignatures: (limit = 40) =>
        apiFetch<{ done: number; remaining: number }>('/policies/backfill-signatures', token, { method: 'POST', body: JSON.stringify({ limit }) }),
      minorEdit: (id: string, body: { old_text: string; new_text: string }) =>
        apiFetch<{ version: string; propagated: boolean }>(`/policies/${id}/minor-edit`, token, { method: 'POST', body: JSON.stringify(body) }),
      preview: (id: string, opts?: { base?: boolean }) =>
        apiFetch<{ policy_id: string; name: string; status: string; cached: boolean; html: string; raw: string; has_raw: boolean }>(`/policies/${id}/preview${opts?.base ? '?base=1' : ''}`, token),
      setReview: (id: string, body: { last_reviewed_at?: string; review_interval_days?: number }) =>
        apiFetch<{ last_reviewed_at: string | null; review_interval_days: number | null }>(`/policies/${id}/review`, token, { method: 'PATCH', body: JSON.stringify(body) }),
    },

    users: {
      list: () => apiFetch<any>('/users', token),
      get: (id: string) =>
        apiFetch<{
          user: any
          training: Array<{ id: string; status: string; completed_at: string | null; due_date: string | null; expires_at: string | null; module_id: string; module_name: string; category: string }>
          onboarding: Array<{ id: string; completed_at: string | null; due_date: string | null; enrolled_at: string | null; flow_id: string; flow_name: string; flow_kind: string; care_setting: string | null; total_steps: number; completed_steps: number }>
        }>(`/users/${id}`, token),
      record: (id: string) => apiFetch<any>(`/users/${id}/record`, token),
      setPhoto: (id: string, file: File) => { const f = new FormData(); f.append('photo', file); return apiFetch<{ photo_url: string | null }>(`/users/${id}/photo`, token, { method: 'POST', body: f }) },
      removePhoto: (id: string) => apiFetch<{ photo_url: null }>(`/users/${id}/photo`, token, { method: 'DELETE' }),
      actions: (id: string) => apiFetch<{ actions: Array<{ id: string; description: string; priority: string; due_date: string | null; status: string; done_at: string | null; run_id: string; audit_name: string }> }>(`/users/${id}/actions`, token),
      remind: (id: string) => apiFetch<{ reminded: boolean; modules: number }>(`/users/${id}/remind`, token, { method: 'POST' }),
      markFollowedUp: (id: string, note?: string) => apiFetch<{ reviewed: boolean; at: string; by: string | null }>(`/users/${id}/follow-up/review`, token, { method: 'POST', body: JSON.stringify({ note }) }),
      markPractical: (id: string, enrollmentId: string, data: { signed: boolean; note?: string }) =>
        apiFetch<{ practical: { practical_signed: boolean; practical_signed_by: string | null; practical_signed_at: string | null; practical_note: string | null } }>(`/users/${id}/annual-training/${enrollmentId}/practical`, token, { method: 'POST', body: JSON.stringify(data) }),
      /** Extend or end an agency booking. Extending keeps one record for a returning worker,
       *  rather than a second one holding half their history. */
      updateAgency: (id: string, data: { agency_end?: string; agency_name?: string; agency_day_rate_pence?: number | null; reactivate?: boolean }) =>
        apiFetch<{ user: any }>(`/users/${id}/agency`, token, { method: 'PATCH', body: JSON.stringify(data) }),
      agencySpend: (since?: string) =>
        apiFetch<{
          bookings: number; people: number; days: number; cost_pence: number | null; active_now: number
          by_agency: Array<{ agency: string; bookings: number; days: number; cost_pence: number | null }>
        }>(`/users/agency/spend${since ? `?since=${encodeURIComponent(since)}` : ''}`, token),
      superUserSummary: () =>
        apiFetch<{ super_user: null | { person: { id: string; name: string; job_role: string | null }; tagged_at: string; consent_at: string | null; window: { days: number; elapsed: number; left: number; ends_on: string }; status: 'active' | 'awaiting_consent'; measures: any; colleagues: any } }>('/super-user/summary', token),
      superUserMe: () =>
        apiFetch<{ is_super_user: boolean; consented: boolean; tagged_at: string | null; window_days: number }>('/super-user/me', token),
      superUserConsent: (accept: boolean) =>
        apiFetch<{ result: 'accepted' | 'declined' }>('/super-user/consent', token, { method: 'POST', body: JSON.stringify({ accept }) }),
      superUserActiveTime: (seconds: number) =>
        apiFetch<{ recorded: boolean }>('/super-user/active-time', token, { method: 'POST', body: JSON.stringify({ seconds }) }),
      invite: (data: { super_user?: boolean; send_login_link?: boolean; email: string; name: string; role: string; job_role?: string; specialisms?: string[]; audit_template_ids?: string[]; phone_number?: string; shift_type?: 'any' | 'day' | 'night'; training_hourly_rate?: number | null; first_language?: string; second_language?: string; comms_always_first_language?: boolean; allow_language_switching?: boolean; new_starter?: boolean; is_agency?: boolean; agency_name?: string; agency_start?: string; agency_end?: string; agency_day_rate_pence?: number | null }) =>
        apiFetch<{ user: any; super_user?: { ok: boolean; message?: string; existing?: { id: string; name: string } } | null; temp_password: string; contact: StaffContact; onboarding_enrolled?: number; new_starter?: boolean; login_link_emailed?: boolean; login_link_error?: string | null }>('/users/invite', token, {
          method: 'POST',
          body:   JSON.stringify(data),
        }),
      update: (id: string, data: { super_user?: boolean; replace_super_user?: boolean; name?: string; job_role?: string | null; specialisms?: string[]; role?: string; audit_template_ids?: string[]; phone_number?: string | null; shift_type?: 'any' | 'day' | 'night'; training_hourly_rate?: number | null; first_language?: string; second_language?: string | null; comms_always_first_language?: boolean; allow_language_switching?: boolean; can_suggest_translations?: boolean }) =>
        apiFetch<{ user: any }>(`/users/${id}`, token, { method: 'PATCH', body: JSON.stringify(data) }),
      deactivate: (id: string) =>
        apiFetch<{ deactivated: boolean }>(`/users/${id}/deactivate`, token, { method: 'POST' }),
      reactivate: (id: string) =>
        apiFetch<{ reactivated: boolean }>(`/users/${id}/reactivate`, token, { method: 'POST' }),
      resetPassword: (id: string) =>
        apiFetch<{ user: { id: string; name: string; email: string }; temp_password: string; contact: StaffContact }>(
          `/users/${id}/reset-password`, token, { method: 'POST' }
        ),
      viewAs: (id: string, mode: 'view' | 'act') =>
        apiFetch<{ access_token: string; return_token: string; mode: 'view' | 'act'; minutes: number; user: { id: string; name: string; email: string }; tenant_name: string; tier: string }>(`/users/${id}/view-as`, token, { method: 'POST', body: JSON.stringify({ mode }) }),
      loginLink: (id: string, sendEmail: boolean) =>
        apiFetch<{ url: string; expires_at: string; emailed: boolean }>(`/users/${id}/login-link`, token, {
          method: 'POST', body: JSON.stringify({ send_email: sendEmail }),
        }),
      sendCredentials: (id: string, tempPassword: string) =>
        apiFetch<{ sent: boolean }>(`/users/${id}/send-credentials`, token, {
          method: 'POST',
          body:   JSON.stringify({ temp_password: tempPassword }),
        }),
    },

    // CareStream Suggestions: live, rules-based guidance computed from the
    // tenant's current account state. Dismiss snoozes a rule for 30 days.
    suggestions: {
      list: () => apiFetch<{
        suggestions: Array<{ key: string; category: 'setup' | 'compliance' | 'training' | 'engagement' | 'onboarding' | 'features'; priority: number; title: string; body: string; cta_label: string; href: string }>
        total: number
      }>('/suggestions', token),
      dismiss: (key: string) => apiFetch<{ dismissed: boolean }>(`/suggestions/${encodeURIComponent(key)}/dismiss`, token, { method: 'POST' }),
    },

    freeTour: {
      get: () => apiFetch<FreeTourState>('/free-tour', token),
      event: (event: 'started' | 'finished' | 'auto_opened', tour?: string) =>
        apiFetch<unknown>('/free-tour/event', token, { method: 'POST', body: JSON.stringify({ event, tour }) }),
    },
    billing: {
      // Free accounts: report an Upgrade click for the funnel (never blocks the checkout).
      freeEvent: (source: string) => apiFetch<{ recorded: boolean }>('/billing/free-event', token, { method: 'POST', body: JSON.stringify({ source }) }),
      portal: () => apiFetch<{ url: string }>('/billing/portal', token),
      summary: () => apiFetch<{
        plan_name:            string | null
        subscription_status:  string
        price_monthly_pence:  number | null
        price_annual_pence:   number | null
        monthly_query_limit:  number | null
        has_stripe:           boolean
        next_billing_date:    string | null
        current_period_start: string | null
        current_period_end:   string | null
        billing_interval:     string | null
        cancel_at_period_end?: boolean
        features:             PlanFeatures
      }>('/billing/summary', token),
      invoices: () => apiFetch<{ invoices: Array<{
        id:           string
        date:         string
        description:  string
        amount_pence: number
        status:       string
        pdf_url:      string | null
        hosted_url:   string | null
      }> }>('/billing/invoices', token),
      plans: () => apiFetch<{ plans: Array<{
        id: string; name: string; price_monthly_pence: number; price_annual_pence: number | null; monthly_query_limit: number
        max_policies: number | null; max_staff_users: number | null; max_handbooks: number | null
        max_manual_knowledge_entries: number | null; monthly_ai_credit_limit: number | null; monthly_annual_license_limit: number | null
        has_advanced_analytics: boolean; has_cqc_report: boolean; has_gap_detection: boolean
        has_face_to_face: boolean; has_custom_audits: boolean; has_effectiveness: boolean; has_training_impact: boolean
      }> }>('/billing/plans', token),
      checkout: (plan_id: string, interval: 'month' | 'year' = 'month') =>
        apiFetch<{ url: string }>('/billing/checkout', token, { method: 'POST', body: JSON.stringify({ plan_id, interval, attr_vid: attrVisitor() }) }),
      sync: () =>
        apiFetch<{ needs_billing: boolean; subscription_status: string | null }>('/billing/sync', token, { method: 'POST' }),
      closeAccount: () =>
        apiFetch<{ closed: boolean; deactivated_users: number }>('/billing/close-account', token, { method: 'POST' }),
    },

    // Regulations with no policy at all, and buying the policies that fill them.
    gaps: {
      missingPolicies: () =>
        apiFetch<MissingPolicyReport>('/analytics/gaps/missing-policies', token),
    },
    policyPurchases: {
      list: () =>
        apiFetch<{
          purchases: PolicyPurchase[]
          /** The price of a missing policy with no page in the policy shop. */
          price_pence: number
          /** The policy shop's price for each policy, by title. */
          prices?: Record<string, number>
          ignored?: Array<{ policy_title: string; ignored_at: string; ignored_by_name: string | null }>
        }>('/policy-purchases', token),
      ignore: (title: string) =>
        apiFetch<{ ignored: { policy_title: string; ignored_at: string; ignored_by_name: string | null } }>(
          '/policy-purchases/ignore', token, { method: 'POST', body: JSON.stringify({ title }) }),
      unignore: (title: string) =>
        apiFetch<{ unignored: boolean }>('/policy-purchases/unignore', token, { method: 'POST', body: JSON.stringify({ title }) }),
      submitIntake: (id: string, values: Record<string, string>) =>
        apiFetch<{ purchase: PolicyPurchase; intake: { fields: PolicyIntakeField[]; missing: number; complete: boolean } }>(
          '/policy-purchases/' + encodeURIComponent(id) + '/intake', token, { method: 'POST', body: JSON.stringify({ values }) }),
      checkout: (titles: string[]) =>
        apiFetch<{ url: string; titles: string[]; total_pence: number }>('/policy-purchases/checkout', token, {
          method: 'POST', body: JSON.stringify({ titles }),
        }),
      reconcile: (session_id: string) =>
        apiFetch<{ created: number; purchases: PolicyPurchase[] }>('/policy-purchases/reconcile', token, {
          method: 'POST', body: JSON.stringify({ session_id }),
        }),
    },
    adminSearch: {
      records: (q: string) =>
        apiFetch<{ topics?: string[]; policies: SearchRecord[]; staff: SearchRecord[]; knowledge: SearchRecord[]; audits: SearchRecord[]; training: SearchRecord[]; residents: SearchRecord[]; onboarding: SearchRecord[] }>(`/admin-search?q=${encodeURIComponent(q)}`, token),
      miss: (q: string) => apiFetch<{ logged: boolean }>('/admin-search/miss', token, { method: 'POST', body: JSON.stringify({ q }) }),
    },
    settings: {
      get: () => apiFetch<{ inbound_email: string; account_number: string; policy_sections: string[]; policy_categories: string[]; email_allowlist: string[]; phone_allowlist: string[]; facility_type: string; service_profile: Record<string, boolean>; service_triggers: Array<{ key: string; label: string; desc: string }>; logo_url: string | null; email_preferences: Record<string, boolean>; staff_roles: string[]; specialist_roles: string[]; response_style: 'standard' | 'concise'; branding_signoff: string; languages?: Array<{ code: string; name: string }>; default_language_codes?: string[]; language_catalog?: Array<{ code: string; name: string }>; translation_glossary?: Array<{ term: string; keep: boolean; note: string }>; glossary_excludes?: string[]; platform_glossary?: Array<{ term: string; keep: boolean; note: string }>; translation_suggestions_auto_approve?: boolean; room_count?: number; feature_flags?: Record<string, boolean> }>('/settings', token),
      update: (data: { email_allowlist?: string[]; phone_allowlist?: string[]; facility_type?: string; service_profile?: Record<string, boolean>; email_preferences?: Record<string, boolean>; staff_roles?: string[]; specialist_roles?: string[]; policy_sections?: string[]; policy_categories?: string[]; response_style?: 'standard' | 'concise'; branding_signoff?: string; add_language?: string; remove_language?: string; translation_glossary?: Array<{ term: string; keep?: boolean; note?: string; exclude?: boolean }>; translation_suggestions_auto_approve?: boolean; room_count?: number }) =>
        apiFetch<{ email_allowlist: string[]; phone_allowlist: string[]; facility_type: string; email_preferences: Record<string, boolean>; staff_roles: string[]; specialist_roles: string[]; policy_sections: string[]; policy_categories: string[]; response_style: 'standard' | 'concise'; languages?: Array<{ code: string; name: string }>; added_language?: { code: string; name: string; resolved: boolean } | null; translation_glossary?: Array<{ term: string; keep: boolean; note: string }>; glossary_excludes?: string[]; room_count?: number }>('/settings', token, {
          method: 'PATCH',
          body:   JSON.stringify(data),
        }),
      sendKnowledgeGapDigest: () =>
        apiFetch<{ digest_sent: boolean; refreshers: number }>('/settings/knowledge-gap-digest/send', token, { method: 'POST' }),
      // Which named roles this home's own policies mention. Reading is instant; scanning
      // reads every policy's text, so it is a deliberate action.
      roleMentions: () =>
        apiFetch<{ scan: RoleMentionScan | null }>('/settings/role-mentions', token),
      scanRoleMentions: () =>
        apiFetch<{ scan: RoleMentionScan }>('/settings/role-mentions/scan', token, { method: 'POST' }),

      /** Which policies have this person's name written into their text. */
      roleNameImpact: (key: string, old_name: string) =>
        apiFetch<{
          policies: Array<{ policy_id: string; policy_name: string; occurrences: number; snippet: string }>
          others:   Array<{ policy_id: string; policy_name: string; occurrences: number; snippet: string }>
          total_occurrences: number
          policies_scanned: number
          policies_unreadable: number
          role_mentions: number | null
        }>('/settings/role-name/impact', token, { method: 'POST', body: JSON.stringify({ key, old_name }) }),

      roleNameApply: (input: { role_label: string; old_name: string; new_name: string; policy_ids: string[] }) =>
        apiFetch<{
          updated: Array<{ policy_id: string; version: string; occurrences: number; propagated: boolean; pending?: boolean }>
          failed:  Array<{ policy_id: string; reason: string }>
          /** The account requires a name change to be approved like any other change: it is waiting in each policy's draft. */
          needs_approval?: boolean
        }>('/settings/role-name/apply', token, { method: 'POST', body: JSON.stringify(input) }),
      translationSuggestions: (status?: string) =>
        apiFetch<{ suggestions: TranslationSuggestion[]; pending_count: number }>(`/translation-suggestions${status ? `?status=${status}` : ''}`, token),
      reviewTranslationSuggestion: (id: string, data: { action?: 'approve' | 'reject' | 'pending'; suggested_text?: string }) =>
        apiFetch<{ suggestion: TranslationSuggestion }>(`/translation-suggestions/${id}`, token, { method: 'PATCH', body: JSON.stringify(data) }),
      deleteTranslationSuggestion: (id: string) =>
        apiFetch<{ deleted: boolean }>(`/translation-suggestions/${id}`, token, { method: 'DELETE' }),
      sendComplianceExpiryAlerts: () =>
        apiFetch<{ sent: boolean; expiring: number; expired: number; recipients: number; passport_staff: number }>('/settings/compliance-expiry/send', token, { method: 'POST' }),
      uploadLogo: (file: File) => {
        const form = new FormData()
        form.append('logo', file)
        return apiFetch<{ logo_url: string }>('/settings/logo', token, {
          method:  'POST',
          body:    form,
          headers: {},  // let browser set Content-Type with boundary
        })
      },
      deleteLogo: () =>
        apiFetch<{ logo_url: null }>('/settings/logo', token, { method: 'DELETE' }),
    },

    knowledge: {
      list: (params?: Record<string, string>) => {
        const qs = params ? '?' + new URLSearchParams(params) : ''
        return apiFetch<{ entries: KnowledgeEntry[]; total: number; page: number; limit: number }>(`/knowledge${qs}`, token)
      },
      create: (data: { question: string; answer: string; source_name?: string; knowledge_category?: string }) =>
        apiFetch<KnowledgeEntry>('/knowledge', token, {
          method: 'POST',
          body:   JSON.stringify(data),
        }),
      update: (id: string, data: { question?: string; answer?: string; source_name?: string; knowledge_category?: string }) =>
        apiFetch<KnowledgeEntry>(`/knowledge/${id}`, token, {
          method: 'PATCH',
          body:   JSON.stringify(data),
        }),
      delete: (id: string) =>
        apiFetch<{ deleted: boolean }>(`/knowledge/${id}`, token, { method: 'DELETE' }),
      generate: (policyId: string) =>
        apiFetch<{ policy_id: string; entries_generated: number }>(`/knowledge/generate/${policyId}`, token, { method: 'POST' }),
      generateAll: () =>
        apiFetch<{ generated: number; policies: number }>('/knowledge/generate-all', token, { method: 'POST' }),
      deleteForPolicy: (policyId: string) =>
        apiFetch<{ deleted: boolean }>(`/knowledge/policy/${policyId}`, token, { method: 'DELETE' }),
      approve: (id: string) =>
        apiFetch<KnowledgeEntry>(`/knowledge/${id}/approve`, token, { method: 'PATCH' }),
      dedup: () =>
        apiFetch<{ removed: number; remaining: number }>('/knowledge/dedup', token, { method: 'POST' }),
    },

    sites: {
      list: () =>
        apiFetch<{
          sites: Array<{
            id: string; name: string; slug: string
            subscription_status: string; is_current: boolean; is_root: boolean
          }>
          group_root_id: string
        }>('/sites', token),

      create: (data: { name: string }) =>
        apiFetch<{ tenant: { id: string; name: string; slug: string }; access_token: string; refresh_token: string }>(
          '/sites', token, { method: 'POST', body: JSON.stringify(data) }
        ),

      switch: (tenantId: string) =>
        apiFetch<{ access_token: string; refresh_token: string; tenant: { id: string; name: string }; user: { id: string; name: string; email: string } }>(
          '/auth/switch-site', token, { method: 'POST', body: JSON.stringify({ tenant_id: tenantId }) }
        ),

      overview: () =>
        apiFetch<{
          group_root_id: string
          current_tenant_id: string
          is_group: boolean
          summary: { sites: number; staff: number; training_pct: number | null; onboarding_pct: number | null; audit_pct: number | null; overall_pct: number | null; questions_30d: number; wau_pct: number | null }
          sites: Array<{
            id: string; name: string; account_number: string; subscription_status: string
            is_current: boolean; is_root: boolean; staff: number
            training:   { complete: number; total: number; pct: number | null }
            onboarding: { complete: number; total: number; overdue: number; pct: number | null }
            audits:     { completed: number; total: number; pct: number | null }
            training_overdue: number
            hub: { questions_30d: number; per_staff_30d: number | null; active_askers_7d: number; wau_pct: number | null }
            trend: { questions_weekly: number[]; completions_weekly: number[] }
            overdue: number; overall_pct: number | null
          }>
        }>('/sites/overview', token),
    },

    tablets: {
      list: () => apiFetch<{ tablets: Array<{ id: string; name: string; location: string | null; connected: boolean; revoked: boolean; paired_at: string | null; paired_by: string | null; last_seen_at: string | null }>; poster: { exists: boolean; rotated_at: string | null; days_old: number | null; due: boolean; has_logo: boolean; reminder_months: number }; pins: { staff_total: number; with_pin: number }; max_tablets: number }>('/tablets', token),
      create: (name: string, location?: string) => apiFetch<{ tablet: { id: string; name: string } }>('/tablets', token, { method: 'POST', body: JSON.stringify({ name, location }) }),
      update: (id: string, data: { name?: string; location?: string }) => apiFetch<{ updated: boolean }>(`/tablets/${id}`, token, { method: 'PATCH', body: JSON.stringify(data) }),
      revoke: (id: string) => apiFetch<{ revoked: boolean }>(`/tablets/${id}/revoke`, token, { method: 'POST' }),
      revokeAll: () => apiFetch<{ revoked: number }>('/tablets/revoke-all', token, { method: 'POST' }),
      posterKey: () => apiFetch<{ key: string; home_name: string; rotated_at: string; logo_url: string | null; reminder_months: number }>('/tablets/poster/key', token),
      saveReminder: (reminder_months: number) => apiFetch<{ reminder_months: number }>('/tablets/settings', token, { method: 'PUT', body: JSON.stringify({ reminder_months }) }),
      rotatePoster: () => apiFetch<{ key: string; rotated_at: string }>('/tablets/poster/rotate', token, { method: 'POST' }),
      pin: (userId: string, action: 'resend' | 'regenerate' | 'show') => apiFetch<{ sent?: boolean; to?: string; name: string; pin?: string }>(`/tablets/staff/${userId}/pin/${action}`, token, { method: 'POST' }),
      sendAllPins: () => apiFetch<{ sent: number; skipped: number }>('/tablets/pins/send-all', token, { method: 'POST', body: JSON.stringify({ confirm: true }) }),
      roster: () => apiFetch<{ people: Array<{ id: string; name: string; photo_url: string | null; has_pin: boolean }> }>('/tablet/roster', token),
      startPersonal: (user_id: string, pin: string) => apiFetch<{ access_token: string; return_token: string; expires_in: number; user: { id: string; name: string } }>('/tablet/personal/start', token, { method: 'POST', body: JSON.stringify({ user_id, pin }) }),
      endPersonal: () => apiFetch<{ ended: boolean }>('/tablet/personal/end', token, { method: 'POST' }),
    },
    workforce: {
      // Training and supervisions, linked (feature flag supervision_training on the account, Enterprise). Whether it is on comes from billing.summary().features.supervision_training.
      trainingDetail: (userId: string, supervisionId?: string) =>
        apiFetch<{ detail: TrainingDetail }>(`/workforce/staff/${encodeURIComponent(userId)}/training-detail${supervisionId ? `?supervision_id=${encodeURIComponent(supervisionId)}` : ''}`, token),
      addSuggestionAction: (userId: string, supervisionId: string, suggestionId: string) =>
        apiFetch<{ result: 'added' | 'already' }>(`/workforce/staff/${encodeURIComponent(userId)}/suggestions/action`, token, { method: 'POST', body: JSON.stringify({ supervision_id: supervisionId, suggestion_id: suggestionId }) }),
      trainingDetailPrint: (userId: string, supervisionId?: string) =>
        apiFetch<{ html: string }>(`/workforce/staff/${encodeURIComponent(userId)}/training-detail/print${supervisionId ? `?supervision_id=${encodeURIComponent(supervisionId)}` : ''}`, token),
      trainingDetailEmail: (userId: string, supervisionId: string | undefined, toUserId?: string) =>
        apiFetch<{ sent_to: string }>(`/workforce/staff/${encodeURIComponent(userId)}/training-detail/email`, token, { method: 'POST', body: JSON.stringify({ supervision_id: supervisionId, to_user_id: toUserId }) }),
      trainingBrief: (userId: string, type: 'supervision' | 'appraisal' = 'supervision') =>
        apiFetch<{ brief: TrainingBrief }>(`/workforce/staff/${encodeURIComponent(userId)}/training-brief?type=${type}`, token),
      linkTraining: (user_ids: string[], module_id: string) =>
        apiFetch<{ linked: number; results: Array<{ user_id: string; name: string; result: 'linked' | 'already' | 'no_supervision' | 'not_enrolled'; supervision_on?: string }> }>('/workforce/training-link', token, { method: 'POST', body: JSON.stringify({ user_ids, module_id }) }),
      register: () =>
        apiFetch<{
          types: string[]
          core_types?: string[]
          total_staff: number
          summary: { valid: number; expiring: number; expired: number; missing: number; documents: number }
          staff: Array<{ id: string; name: string; job_role: string | null; photo_url?: string | null; credentials: Record<string, Credential>; details?: { dob: boolean; emergency: boolean; next_of_kin: boolean; contract: boolean; holiday: boolean } }>
        }>('/workforce/register', token),
      staffDetails: (userId: string) =>
        apiFetch<{ details: StaffDetails; account_year_start: { month: number; day: number }; current_year: { from: string; to: string } }>(`/workforce/staff/${userId}/details`, token),
      saveStaffDetails: (userId: string, data: Partial<StaffDetails>) =>
        apiFetch<{ details: StaffDetails }>(`/workforce/staff/${userId}/details`, token, { method: 'PUT', body: JSON.stringify(data) }),
      workforceSettings: () =>
        apiFetch<{ holiday_year_start: { month: number; day: number } }>('/workforce/settings', token),
      saveWorkforceSettings: (holiday_year_start: { month: number; day: number }) =>
        apiFetch<{ holiday_year_start: { month: number; day: number } }>('/workforce/settings', token, { method: 'PUT', body: JSON.stringify({ holiday_year_start }) }),
      birthdays: () =>
        apiFetch<{ birthdays: Array<{ user_id: string; name: string; on: string; in_days: number; turning: number }> }>('/workforce/birthdays', token),
      staff: (userId: string) =>
        apiFetch<{ user: { id: string; name: string; job_role: string | null }; types: string[]; credentials: Record<string, Credential> }>(`/workforce/staff/${userId}`, token),
      saveCredential: (userId: string, type: string, data: { reference?: string; issued_at?: string | null; expires_at?: string | null; notes?: string; registration_body?: string | null; sponsorship_ends_at?: string | null }) =>
        apiFetch<{ credential: Credential }>(`/workforce/staff/${userId}/credentials/${type}`, token, { method: 'PUT', body: JSON.stringify(data) }),
      deleteCredential: (userId: string, type: string) =>
        apiFetch<{ deleted: boolean }>(`/workforce/staff/${userId}/credentials/${type}`, token, { method: 'DELETE' }),
      uploadDocument: (userId: string, type: string, file: File) => {
        const fd = new FormData(); fd.append('file', file)
        return apiFetch<{ credential: Credential }>(`/workforce/staff/${userId}/credentials/${type}/document`, token, { method: 'POST', body: fd })
      },
      documentUrl: (userId: string, type: string) => `${API_URL}/workforce/staff/${userId}/credentials/${type}/document`,
      downloadDocument: async (userId: string, type: string): Promise<Blob> => {
        const r = await fetch(`${API_URL}/workforce/staff/${userId}/credentials/${type}/document`, { headers: { Authorization: `Bearer ${token}` } })
        if (!r.ok) throw new Error('Could not fetch the document.')
        return r.blob()
      },
      deleteDocument: (userId: string, type: string) =>
        apiFetch<{ deleted: boolean }>(`/workforce/staff/${userId}/credentials/${type}/document`, token, { method: 'DELETE' }),
      supervisions: () =>
        apiFetch<{
          types: string[]; total_staff: number
          summary: { supervisions_overdue: number; appraisals_overdue: number; no_supervision: number; no_appraisal: number }
          staff: Array<{ id: string; name: string; job_role: string | null; supervision: SupCell; appraisal: SupCell }>
        }>('/workforce/supervisions', token),
      staffSupervisions: (userId: string) =>
        apiFetch<{ user: { id: string; name: string; job_role: string | null }; records: SupRecord[] }>(`/workforce/staff/${userId}/supervisions`, token),
      addSupervision: (userId: string, data: { type: string; held_on: string; conducted_by?: string; conducted_by_user_id?: string | null; next_due?: string | null; notes?: string }) =>
        apiFetch<{ record: SupRecord }>(`/workforce/staff/${userId}/supervisions`, token, { method: 'POST', body: JSON.stringify(data) }),
      deleteSupervision: (id: string) =>
        apiFetch<{ deleted: boolean }>(`/workforce/supervisions/${id}`, token, { method: 'DELETE' }),
    },

    onboarding: {
      listFlows: () =>
        apiFetch<{ flows: any[] }>('/onboarding/flows', token),
      listTemplates: () =>
        apiFetch<{ templates: Array<{ id: string; name: string; description: string | null; flow_kind: string; job_roles: string[]; step_count: number; read_count: number; question_count: number; already_adopted: boolean }> }>('/onboarding/templates', token),
      adoptTemplate: (id: string) =>
        apiFetch<{ flow: any; unmapped: number }>(`/onboarding/templates/${id}/adopt`, token, { method: 'POST' }),
      // Generic onboarding policies → allocatable one-step read-policy flows.
      listGenericPolicies: () =>
        apiFetch<{ policies: Array<{ id: string; name: string; document_category: string; already_adopted: boolean }> }>('/onboarding/generic-policies', token),
      adoptGenericPolicy: (policyId: string) =>
        apiFetch<{ flow: any; already: boolean }>(`/onboarding/generic-policies/${policyId}/adopt`, token, { method: 'POST' }),
      createFlow: (data: { name: string; description?: string; job_roles?: string[]; steps?: Array<{ title: string; type: string; policy_id?: string; policy_section?: string | null; question?: string; options?: string[]; correct_option?: number | null }> }) =>
        apiFetch<{ flow: any }>('/onboarding/flows', token, { method: 'POST', body: JSON.stringify(data) }),
      questionFeedback: (data: { flow_id?: string; step_id?: string; question: string; rating: 'good' | 'not_relevant' | 'not_good'; comment?: string }) =>
        apiFetch<{ recorded: boolean }>('/onboarding/question-feedback', token, { method: 'POST', body: JSON.stringify(data) }),
      updateFlow: (id: string, data: { name?: string; description?: string; job_roles?: string[]; is_active?: boolean; steps?: Array<{ title: string; type: string; policy_id?: string; policy_section?: string | null; question?: string; options?: string[]; correct_option?: number | null }> }) =>
        apiFetch<{ flow: any }>(`/onboarding/flows/${id}`, token, { method: 'PATCH', body: JSON.stringify(data) }),
      deleteFlow: (id: string) =>
        apiFetch<{ deleted: boolean }>(`/onboarding/flows/${id}`, token, { method: 'DELETE' }),
      generateQuestions: (policy_id: string, count = 3) =>
        apiFetch<{ questions: Array<{ question: string; options: string[]; correct_option: number }> }>(
          '/onboarding/generate-questions', token, { method: 'POST', body: JSON.stringify({ policy_id, count }) }
        ),
      enroll: (flowId: string, data: { user_ids: string[]; due_date?: string }) =>
        apiFetch<{ enrolled: number }>(`/onboarding/flows/${flowId}/enroll`, token, { method: 'POST', body: JSON.stringify(data) }),
      flowProgress: (flowId: string) =>
        apiFetch<{ flow: any; enrollments: any[] }>(`/onboarding/flows/${flowId}/progress`, token),
      matrix: () =>
        apiFetch<{
          flows: Array<{ id: string; name: string; flow_kind: string }>
          staff: Array<{ user_id: string; name: string; job_role: string | null; cells: Record<string, { status: 'complete' | 'in_progress' | 'not_started' | 'overdue'; steps_done: number; steps_total: number }> }>
        }>('/onboarding/matrix', token),
      myEnrollments: (lang?: '2') =>
        apiFetch<{ enrollments: any[]; lang_code?: string; can_suggest?: boolean }>(`/onboarding/my${lang ? `?lang=${lang}` : ''}`, token),
      completeStep: (enrollmentId: string, stepId: string, data?: { answer_text?: string }) =>
        apiFetch<{ progress: any; enrollment_complete: boolean }>(
          `/onboarding/enrollments/${enrollmentId}/steps/${stepId}/complete`,
          token, { method: 'POST', body: JSON.stringify(data ?? {}) }
        ),
    },

    training: {
      modules: () =>
        apiFetch<{ modules: Array<{ id: string; slug: string; name: string; description: string; category: string; sort_order: number; illustration_url: string | null; questions: Array<{ id: string; text: string }> }> }>('/training/modules', token),
      archivedModules: () =>
        apiFetch<{ modules: any[] }>('/training/modules/archived', token),
      setModuleArchived: (id: string, archived: boolean) =>
        apiFetch<{ module: any }>(`/training/modules/${id}/archive`, token, { method: 'POST', body: JSON.stringify({ archived }) }),

      compliance: () =>
        apiFetch<{
          users: Array<{ id: string; name: string; email: string; job_role: string | null }>
          enrollments: Array<{
            id: string; user_id: string; module_id: string; status: string
            completed_at: string | null; expires_at: string | null
            certificate_url: string | null; due_date: string | null
            daysUntilExpiry: number | null
            created_at?: string; last_reminded_at?: string | null; reminder_count?: number
            module: { id: string; slug: string; name: string; category: string; sort_order: number; source?: string; requires_practical?: boolean }
          }>
        }>('/training/compliance', token),

      remindEnrollment: (id: string) =>
        apiFetch<{ last_reminded_at: string; reminder_count: number; emailed?: boolean; push_sent?: number }>(`/training/enrollments/${id}/remind`, token, { method: 'POST' }),

      enroll: (data: { user_ids: string[]; module_ids: string[]; due_date?: string }) =>
        apiFetch<{ enrolled: number }>('/training/enroll', token, { method: 'POST', body: JSON.stringify(data) }),

      // ── Training licences (training-only tier) ──
      licences: () => apiFetch<{
        licences: Array<{ id: string; module_slug: string; module_name: string; price_pence: number; currency: string; purchased_at: string; renewal_due_at: string; status: string; allocated_to: { id: string; name: string; email: string } | null }>
        staff: Array<{ id: string; name: string; email: string }>
        summary: { total: number; allocated: number; available: number; spent_pence: number }
      }>('/training/licences', token),
      checkoutBasket: (items: Array<{ module_slug: string; quantity: number }>) =>
        apiFetch<{ url: string }>('/training/checkout-basket', token, { method: 'POST', body: JSON.stringify({ items }) }),
      purchases: () => apiFetch<{
        purchases: Array<{ stripe_payment_id: string | null; module_slug: string; module_name: string; currency: string; unit_pence: number; quantity: number; total_pence: number; purchased_at: string; renewal_due_at: string; status: string; receipt_url: string | null }>
      }>('/training/purchases', token),
      allocateLicence: (id: string, userId: string) =>
        apiFetch<{ allocated: boolean }>(`/training/licences/${id}/allocate`, token, { method: 'POST', body: JSON.stringify({ user_id: userId }) }),
      deallocateLicence: (id: string) =>
        apiFetch<{ deallocated: boolean }>(`/training/licences/${id}/deallocate`, token, { method: 'POST' }),

      // ── AI catalogue (standard-module shelf; tier 'prebuilt' by default, 'cpd' for the CPD Approved Courses page) ──
      catalogue: (tier?: 'prebuilt' | 'cpd') => apiFetch<{
        groups: Record<string, string>
        topics: Array<{ id: string; title: string; group_key: string; default_frequency: string; requires_practical: boolean; image_key: string | null; aliases: string[]; archived?: boolean; module: null | { id: string; name: string; approved: boolean; frequency: string; requires_practical: boolean; pass_mark: number; question_count: number; illustration_url: string | null }; standard_module: null | { id: string; name: string; approved: boolean; frequency: string; requires_practical: boolean; pass_mark: number; question_count: number; illustration_url: string | null } }>
      }>(`/training/catalogue${tier ? `?tier=${tier}` : ''}`, token),
      // The pre-built standard library as this tenant sees it (read-only, assignable).
      prebuilt: () => apiFetch<{
        groups: Record<string, string>
        modules: Array<{ id: string; name: string; description: string; group_key: string | null; care_setting?: string | null; setting_label?: string; frequency: string; requires_practical: boolean; duration_minutes: number | null; pass_mark: number; question_count: number; practical_checklist: string[]; illustration_url: string | null; assigned: number; complete: number }>
        coverage: { published: number; topics_in_scope: number; awaiting_publish: number }
      }>('/training/prebuilt', token),
      generateModule: (topicId: string) =>
        apiFetch<{ module: any }>('/training/catalogue/generate', token, { method: 'POST', body: JSON.stringify({ topic_id: topicId }) }),
      setTopicArchived: (id: string, archived: boolean) =>
        apiFetch<{ topic_id: string; archived: boolean }>(`/training/catalogue/topics/${id}/archive`, token, { method: 'POST', body: JSON.stringify({ archived }) }),
      aiUsage: () => apiFetch<{ credits: { used: number; limit: number | null; remaining: number | null; resets_at: string }; queries: { used: number; limit: number | null; remaining: number | null; resets_at: string }; tokens: { used: number; limit: number | null; remaining: number | null; resets_at: string } }>('/training/ai-usage', token),
      moduleFull: (id: string) => apiFetch<{ module: any }>(`/training/modules/${id}/full`, token),
      standardModuleFull: (id: string) => apiFetch<{ module: {
        name: string; frequency: string | null; pass_mark: number | null; requires_practical: boolean; duration_minutes: number | null
        summary: string | null; outcomes: string[]; key_points: string[]
        sections: Array<{ heading: string; body: string; image_url: string | null }>
        questions: Array<{ text: string; options: string[]; correct: number | null; explanation: string | null }>
        standards: string[]; illustration_url: string | null
      } }>(`/training/standard-modules/${id}/full`, token),
      updateModule: (id: string, data: any) =>
        apiFetch<{ module: any }>(`/training/modules/${id}`, token, { method: 'PATCH', body: JSON.stringify(data) }),
      approveModule: (id: string, approved = true) =>
        apiFetch<{ module: any }>(`/training/modules/${id}/approve`, token, { method: 'POST', body: JSON.stringify({ approved }) }),
      generateModuleImage: (id: string) =>
        apiFetch<{ illustration_url: string | null }>(`/training/modules/${id}/generate-image`, token, { method: 'POST' }),
      generateSectionImage: (id: string, index: number) =>
        apiFetch<{ image_url: string | null }>(`/training/modules/${id}/sections/${index}/generate-image`, token, { method: 'POST' }),

      getEnrollment: (id: string) =>
        apiFetch<{ enrollment: any }>(`/training/enrollments/${id}`, token),

      saveAnswer: (enrollmentId: string, data: { question_id: string; answer_text: string }) =>
        apiFetch<{ saved: boolean; is_correct: boolean; correct_option: number | null }>(
          `/training/enrollments/${enrollmentId}/answer`, token, { method: 'POST', body: JSON.stringify(data) }
        ),

      complete: (enrollmentId: string, data?: { certificate_url?: string }) =>
        apiFetch<{ enrollment: any }>(`/training/enrollments/${enrollmentId}/complete`, token, { method: 'POST', body: JSON.stringify(data ?? {}) }),

      myEnrollments: (lang?: '2') =>
        apiFetch<{ enrollments: any[]; lang_code?: string; can_suggest?: boolean }>(`/training/my-enrollments${lang ? `?lang=${lang}` : ''}`, token),

      removeEnrollment: (id: string) =>
        apiFetch<{ deleted: boolean }>(`/training/enrollments/${id}`, token, { method: 'DELETE' }),
      reset: (enrollmentId: string) =>
        apiFetch<{ enrollment: any }>(`/training/enrollments/${enrollmentId}/reset`, token, { method: 'POST' }),

      getSettings: () =>
        apiFetch<{ settings: { notifications_enabled?: boolean; notify_90d?: boolean; notify_30d?: boolean; notify_7d?: boolean; notify_manager?: boolean; question_trigger?: 'auto' | 'on_contact' } }>('/training/settings', token),

      updateSettings: (data: { notifications_enabled?: boolean; notify_90d?: boolean; notify_30d?: boolean; notify_7d?: boolean; notify_manager?: boolean; question_trigger?: 'auto' | 'on_contact' }) =>
        apiFetch<{ settings: any }>('/training/settings', token, { method: 'PATCH', body: JSON.stringify(data) }),

      updateModuleQuestions: (moduleId: string, questions: Array<{ id: string; text: string; options?: string[]; correct?: number }>) =>
        apiFetch<{ module: any }>(`/training/modules/${moduleId}/questions`, token, { method: 'PATCH', body: JSON.stringify({ questions }) }),

      lockModule: (moduleId: string) =>
        apiFetch<{ module: any }>(`/training/modules/${moduleId}/lock`, token, { method: 'POST' }),

      unlockModule: (moduleId: string) =>
        apiFetch<{ module: any }>(`/training/modules/${moduleId}/unlock`, token, { method: 'POST' }),

      moduleVersions: (moduleId: string) =>
        apiFetch<{ versions: Array<{ id: string; module_id: string; version: number; questions: any[]; created_at: string; created_by: string | null }> }>(
          `/training/modules/${moduleId}/versions`, token
        ),
      // All version history for the tenant's modules in one browser-cached call (keyed by module id).
      allModuleVersions: () =>
        apiFetch<{ versions: Record<string, Array<{ id: string; module_id: string; version: number; questions: any[]; created_at: string; created_by: string | null }>> }>(
          '/training/versions', token
        ),

      generateQuestions: (moduleId: string, count = 8) =>
        apiFetch<{ questions: Array<{ id: string; text: string; options: string[]; correct: number }> }>(
          `/training/modules/${moduleId}/generate-questions`, token, { method: 'POST', body: JSON.stringify({ count }) }
        ),

      generateLesson: (moduleId: string) =>
        apiFetch<{ module: any; reused_images: boolean }>(
          `/training/modules/${moduleId}/generate-lesson`, token, { method: 'POST' }
        ),

      modulePreview: (id: string) => apiFetch<{ module: {
        name: string; frequency: string | null; pass_mark: number | null; requires_practical: boolean; duration_minutes: number | null
        summary: string | null; outcomes: string[]; key_points: string[]
        sections: Array<{ heading: string; body: string; image_url: string | null }>
        questions: Array<{ text: string; options: string[]; correct: number | null; explanation: string | null }>
        standards: string[]; illustration_url: string | null
      } }>(`/training/modules/${id}/preview`, token),

      generateAnswers: (moduleId: string, questions: Array<{ id: string; text: string }>) =>
        apiFetch<{ questions: Array<{ id: string; text: string; options: string[]; correct: number }> }>(
          `/training/modules/${moduleId}/generate-answers`, token, { method: 'POST', body: JSON.stringify({ questions }) }
        ),

      deliveryRules: () =>
        apiFetch<{ rules: any[] }>('/training/delivery-rules', token),

      createDeliveryRule: (data: {
        name: string; module_id?: string; target_audience?: string; target_user_ids?: string[]
        days_of_week?: number[]; send_time?: string; questions_per_send?: number
        frequency_cap_day?: number | null; frequency_cap_week?: number | null
      }) =>
        apiFetch<{ rule: any }>('/training/delivery-rules', token, { method: 'POST', body: JSON.stringify(data) }),

      updateDeliveryRule: (id: string, data: Partial<{
        name: string; module_id: string | null; target_audience: string; target_user_ids: string[]
        days_of_week: number[]; send_time: string | null; questions_per_send: number
        frequency_cap_day: number | null; frequency_cap_week: number | null; is_active: boolean
      }>) =>
        apiFetch<{ rule: any }>(`/training/delivery-rules/${id}`, token, { method: 'PATCH', body: JSON.stringify(data) }),

      deleteDeliveryRule: (id: string) =>
        apiFetch<{ deleted: boolean }>(`/training/delivery-rules/${id}`, token, { method: 'DELETE' }),

      triggerRule: (id: string) =>
        apiFetch<{ sent_to: number; staff_names: string[] }>(`/training/delivery-rules/${id}/trigger`, token, { method: 'POST' }),

      manualSend: (data: { module_id: string; target_audience: string; target_user_ids?: string[]; questions_per_send?: number; note?: string }) =>
        apiFetch<{ sent_to: number; staff_names: string[] }>('/training/manual-send', token, { method: 'POST', body: JSON.stringify(data) }),

      returnToWork: (data: { user_id: string; module_id?: string; notes?: string }) =>
        apiFetch<{ triggered: boolean; staff_name: string }>('/training/return-to-work', token, { method: 'POST', body: JSON.stringify(data) }),

      postIncident: (data: { module_id: string; target_audience: string; target_user_ids?: string[]; incident_description: string }) =>
        apiFetch<{ sent_to: number; staff_names: string[] }>('/training/post-incident', token, { method: 'POST', body: JSON.stringify(data) }),

      sendLog: (limit = 50) =>
        apiFetch<{ logs: any[] }>(`/training/send-log?limit=${limit}`, token),

      // One entry per manual send, return to work or post-incident send, with its note and results.
      sendEvents: (params: { type?: string; limit?: number } = {}) =>
        apiFetch<{ events: Array<{
          id: string; trigger_type: 'manual' | 'return_to_work' | 'post_incident'; sent_at: string; note: string | null
          module: { id: string; name: string } | null; triggered_by: string | null; total: number; delivered: number
          recipients: Array<{ name: string; job_role: string | null; outcome: string; delivered: boolean }>
        }> }>(`/training/send-events?limit=${params.limit ?? 30}${params.type ? `&type=${params.type}` : ''}`, token),
    },

    cqcQuestions: {
      list: () =>
        apiFetch<{ questions: any[] }>('/cqc-questions', token),
      create: (data: { domain: string; question: string; model_answer: string }) =>
        apiFetch<{ question: any }>('/cqc-questions', token, { method: 'POST', body: JSON.stringify(data) }),
      generate: (data: { domain: string; topic: string }) =>
        apiFetch<{ question: string; model_answer: string; domain: string }>('/cqc-questions/generate', token, { method: 'POST', body: JSON.stringify(data) }),
      generateBatch: (data: { domain?: string; count: number; topic?: string; job_role?: string }) =>
        apiFetch<{ questions: any[]; credits_used: number }>('/cqc-questions/generate-batch', token, { method: 'POST', body: JSON.stringify(data) }),
      generateForStaff: (data: { user_ids: string[]; per_role?: number; core?: number; standard?: number; domains?: string[] }) =>
        apiFetch<{ delivered: number; roles: Array<{ role: string; recipients: number; questions: number }>; core_questions: number; standard_questions: number; credits_used: number }>('/cqc-questions/generate-for-staff', token, { method: 'POST', body: JSON.stringify(data) }),
      deactivate: (id: string) =>
        apiFetch<{ success: boolean }>(`/cqc-questions/${id}`, token, { method: 'DELETE' }),
      deliver: (id: string, data: { user_ids: string[]; channel?: string }) =>
        apiFetch<{ delivered: number; skipped: number }>(`/cqc-questions/${id}/deliver`, token, { method: 'POST', body: JSON.stringify(data) }),
      retry: (deliveryId: string) =>
        apiFetch<{ delivery: any }>(`/cqc-questions/deliveries/${deliveryId}/retry`, token, { method: 'POST' }),
      deliveries: () =>
        apiFetch<{ deliveries: any[] }>('/cqc-questions/deliveries', token),
      myDeliveries: (lang?: '2') =>
        apiFetch<{ deliveries: any[]; lang_code?: string; can_suggest?: boolean }>(`/cqc-questions/my-deliveries${lang ? `?lang=${lang}` : ''}`, token),
      submitAnswer: (deliveryId: string, answer_text: string, lang?: '2') =>
        apiFetch<{ delivery: any; score: number; feedback: string; model_answer: string | null }>(`/cqc-questions/deliveries/${deliveryId}/answer`, token, { method: 'POST', body: JSON.stringify({ answer_text, ...(lang ? { lang } : {}) }) }),
    },

    featureRequests: {
      create: (title: string, details: string, extra?: { kind?: 'feature' | 'bug'; page_url?: string }) =>
        apiFetch<{ id: string | null }>('/feature-requests', token, { method: 'POST', body: JSON.stringify({ title, details, ...(extra ?? {}) }) }),
    },

    supportRequests: {
      // Raise a support ticket; optionally attach one image (multipart).
      create: (message: string, image?: File | null) => {
        const form = new FormData()
        form.append('message', message)
        if (image) form.append('image', image)
        return apiFetch<{ id: string }>('/support-requests', token, { method: 'POST', body: form, headers: {} })
      },
    },

    // Diplomas / pathways the home can put staff on. Enrolling creates the ordinary
    // unit training records, so a programme never sits outside the training matrix.
    programmes: {
      list: () => apiFetch<{ programmes: Array<{
        id: string; slug: string; name: string; description: string; kind: string
        group_key: string | null; care_setting: string | null; job_roles: string[]
        unit_count: number; required_count: number
        synoptic_count: number; synoptic_pass_mark: number
        sequential: boolean; require_practical: boolean; require_reflection: boolean
        duration_minutes: number | null; cpd_hours: number | null
        outcomes: string[]; standards: Array<{ framework: string; code: string; label: string }>
        cpd_accredited: boolean; independently_reviewed: boolean
        attested_by_name: string | null; attested_by_role: string | null
        renewal_months: number | null; illustration_url: string | null
        enrolled: number; complete: number; in_progress: number
      }> }>('/programmes', token),
      staff: (id: string) => apiFetch<{
        programme: { id: string; name: string; kind: string }
        staff: Array<{ enrollment_id: string; user_id: string; name: string; job_role: string | null; status: string; due_date: string | null; completed_at: string | null; expires_at: string | null; synoptic_score: number | null; has_reflection: boolean; units_complete: number; units_total: number; percent: number; cpd_minutes_done: number; average_score: number | null; practical_outstanding: number; blocking: string[] }>
      }>(`/programmes/${id}/staff`, token),
      enrol: (id: string, data: { user_ids: string[]; due_date?: string | null }) =>
        apiFetch<{ enrolled: number; units_created: number }>(`/programmes/${id}/enrol`, token, { method: 'POST', body: JSON.stringify(data) }),
      removeEnrolment: (enrollmentId: string) =>
        apiFetch<{ removed: boolean; note: string }>(`/programmes/enrolments/${enrollmentId}`, token, { method: 'DELETE' }),
    },

    audits: {
      favourites: () => apiFetch<{ ids: string[] }>('/audits/favourites', token),
      trainingLinks: () => apiFetch<{ links: Record<string, string[]>; options: { cpd: Array<{ ref: string; slug: string; title: string }>; own: Array<{ ref: string; title: string }> } }>('/audits/training-links', token),
      setTrainingLinks: (templateId: string, refs: string[]) => apiFetch<{ refs: string[] }>(`/audits/templates/${templateId}/training-links`, token, { method: 'PUT', body: JSON.stringify({ refs }) }),
      suggested: () => apiFetch<{ setting: string; setting_label: string; ids: string[] }>('/audits/suggested', token),
      setFavourite: (templateId: string, favourite: boolean) => apiFetch<{ favourite: boolean }>(`/audits/favourites/${templateId}`, token, { method: 'POST', body: JSON.stringify({ favourite }) }),
      replaceFavourites: (ids: string[]) => apiFetch<{ ids: string[] }>('/audits/favourites', token, { method: 'PUT', body: JSON.stringify({ ids }) }),
      templates: (opts: { includeHidden?: boolean } = {}) => apiFetch<{ templates: any[]; rooms: string[]; staff: string[]; recent_subjects: Record<string, string[]>; me: { name: string | null; job_role: string | null } }>(`/audits/templates${opts.includeHidden ? '?include_hidden=1' : ''}`, token),
      // The builder: an audit's structure, saving an edit, copying and hiding, and its version history.
      importTemplate: (file: File) => {
        const form = new FormData(); form.append('file', file)
        return apiFetch<{ draft: any; notes: string | null; question_count: number }>('/audits/templates/import', token, { method: 'POST', body: form, headers: {} })
      },
      templateStructure: (id: string) => apiFetch<{ template: AuditEditorTemplate }>(`/audits/templates/${id}/structure`, token),
      updateTemplate: (id: string, data: any) => apiFetch<{ version: number; template: AuditEditorTemplate }>(`/audits/templates/${id}`, token, { method: 'PUT', body: JSON.stringify(data) }),
      copyTemplate: (id: string, data: { name?: string; hide_original?: boolean }) => apiFetch<{ template: AuditEditorTemplate }>(`/audits/templates/${id}/copy`, token, { method: 'POST', body: JSON.stringify(data) }),
      // Read-only preview of any audit, with what this home may change in it (small edits on every plan).
      previewTemplate: (id: string) => apiFetch<{ template: AuditEditorTemplate; editor: { can_edit: boolean; unlimited: boolean; max_added: number | null; added_so_far: number | null; built_in: boolean; is_own_version: boolean; ready: boolean } }>(`/audits/templates/${id}/preview`, token),
      customiseTemplate: (id: string, data: { edits: Array<{ id: string; text?: string; type?: string; settings?: any }>; added: Array<{ section_id: string; text: string; type?: string; settings?: any }> }) => apiFetch<{ version?: number; template: AuditEditorTemplate; own_version_id?: string; unchanged?: boolean }>(`/audits/templates/${id}/customise`, token, { method: 'POST', body: JSON.stringify(data) }),
      restoreOriginal: (id: string) => apiFetch<{ restored: string }>(`/audits/templates/${id}/restore-original`, token, { method: 'POST', body: JSON.stringify({}) }),
      setTemplateHidden: (id: string, hidden: boolean) => apiFetch<{ hidden: boolean }>(`/audits/templates/${id}/hidden`, token, { method: 'POST', body: JSON.stringify({ hidden }) }),
      templateVersions: (id: string) => apiFetch<{ versions: Array<{ version: number; changed_by: string | null; change_note: string | null; created_at: string; runs: number; question_count: number; snapshot: any }> }>(`/audits/templates/${id}/versions`, token),
      // Trends: scores over time, repeat failures, one audit in detail, and the group comparison.
      insights: (months = 12) => apiFetch<AuditInsights>(`/audits/insights?months=${months}`, token),
      templateInsights: (id: string, months = 12) => apiFetch<AuditTemplateInsights>(`/audits/insights/templates/${id}?months=${months}`, token),
      groupInsights: (months = 3) => apiFetch<AuditGroupInsights>(`/audits/insights/group?months=${months}`, token),
      // Scheduled audits: a named person, a due date and an optional repeat.
      board: (month?: string) => apiFetch<AuditBoardData>(`/audits/board${month ? `?month=${month}` : ''}`, token),
      addToBoard: (template_id: string) => apiFetch<{ added: string }>(`/audits/board`, token, { method: 'POST', body: JSON.stringify({ template_id }) }),
      removeFromBoard: (template_id: string) => apiFetch<{ removed: string }>(`/audits/board/${template_id}`, token, { method: 'DELETE' }),
      assignments: (params: { view?: 'open' | 'overdue' | 'week' | 'completed' | 'all'; user_id?: string; mine?: boolean } = {}) =>
        apiFetch<{ assignments: AuditAssignment[]; counts: { open: number; overdue: number; due_this_week: number } }>(`/audits/assignments?view=${params.view ?? 'open'}${params.user_id ? `&user_id=${params.user_id}` : ''}${params.mine ? '&mine=1' : ''}`, token),
      createAssignment: (data: { template_id: string; assigned_user_id: string; due_date: string; repeat?: string; subject?: string; subject_room?: string; notes?: string }) =>
        apiFetch<{ assignment: AuditAssignment }>('/audits/assignments', token, { method: 'POST', body: JSON.stringify(data) }),
      updateAssignment: (id: string, data: { due_date?: string; assigned_user_id?: string; repeat?: string; notes?: string | null; status?: 'cancelled' | 'open' }) =>
        apiFetch<{ assignment: AuditAssignment }>(`/audits/assignments/${id}`, token, { method: 'PATCH', body: JSON.stringify(data) }),
      qualityStatements: () => apiFetch<{ statements: Array<{ id: string; name: string; key_question: string; number: number }> }>('/audits/quality-statements', token),
      actionPlans: () => apiFetch<{ plans: Array<{ run_id: string; audit_name: string; subject: string | null; status: 'draft' | 'approved'; total: number; open: number }> }>('/audits/action-plans', token),
      previewActionPlanEmails: () => apiFetch<{ sent_to: string }>('/audits/action-plan/preview-emails', token, { method: 'POST' }),
      actionsSummary: () => apiFetch<{
        totals: { assigned: number; open: number; in_progress: number; done: number; overdue: number }
        by_staff: Array<{ name: string; assigned: number; open: number; in_progress: number; done: number; overdue: number }>
        actions: Array<{ id: string; description: string; assigned_to: string; status: string; priority: string; due_date: string | null; done_at: string | null; audit_name: string; overdue: boolean }>
      }>('/audits/actions/summary', token),
      createTemplate: (data: any) => apiFetch<{ template: any }>('/audits/templates', token, { method: 'POST', body: JSON.stringify(data) }),
      updateTemplateModules: (id: string, module_ids: string[]) => apiFetch<{ updated: boolean }>(`/audits/templates/${id}`, token, { method: 'PATCH', body: JSON.stringify({ module_ids }) }),
      deleteTemplate: (id: string) => apiFetch<{ deleted: boolean }>(`/audits/templates/${id}`, token, { method: 'DELETE' }),
      addRoom: (room: string) => apiFetch<{ rooms: string[] }>('/audits/rooms', token, { method: 'POST', body: JSON.stringify({ room }) }),
      runs: (params?: { status?: string; template_id?: string }) => {
        const qs = new URLSearchParams()
        if (params?.status)      qs.set('status',      params.status)
        if (params?.template_id) qs.set('template_id', params.template_id)
        return apiFetch<{ runs: any[] }>(`/audits/runs${qs.toString() ? '?' + qs : ''}`, token)
      },
      createRun: (data: { template_id: string; audit_month: string; audit_date?: string; auditor_name?: string; auditor_role?: string; room_number?: string; subject?: string; subject_room?: string; assignment_id?: string }) =>
        apiFetch<{ run: any }>('/audits/runs', token, { method: 'POST', body: JSON.stringify(data) }),
      getRun: (id: string) => apiFetch<{ run: any; approval_required?: boolean; quality_statements?: Record<string, { name: string; key_question: string }> }>(`/audits/runs/${id}`, token),
      updateRun: (id: string, data: any) => apiFetch<{ run: any }>(`/audits/runs/${id}`, token, { method: 'PUT', body: JSON.stringify(data) }),
      saveAnswers: (id: string, answers: Array<{ question_id: string; answer_yn?: boolean | null; answer_na?: boolean; no_compliant?: boolean | null; answer_value?: string | string[] | null; outcome_text?: string | null; actions_text?: string | null }>) =>
        apiFetch<{ saved: number }>(`/audits/runs/${id}/answers`, token, { method: 'POST', body: JSON.stringify({ answers }) }),
      complete: (id: string) => apiFetch<{ run: any; recommendations: string | null; approval_required?: boolean; recommendations_locked?: boolean; findings_summary?: Array<{ section: string; failing: number; total: number }> }>(`/audits/runs/${id}/complete`, token, { method: 'POST' }),
      actionPlan: (id: string) => apiFetch<{ status: string; actions: Array<{ id: string; description: string; priority: string; due_date: string | null; assigned_to: string | null; is_external: boolean; external_name: string | null; status: string; source: string; done_at: string | null }> }>(`/audits/runs/${id}/action-plan`, token),
      addAuditAction: (id: string, description: string, priority: string) => apiFetch<{ status: string; actions: any[] }>(`/audits/runs/${id}/actions`, token, { method: 'POST', body: JSON.stringify({ description, priority }) }),
      updateAuditAction: (actionId: string, patch: { description?: string; priority?: string; due_date?: string | null; assigned_to?: string | null; assigned_user_id?: string | null; is_external?: boolean; external_name?: string | null; status?: string }) => apiFetch<{ updated: boolean }>(`/audits/actions/${encodeURIComponent(actionId)}`, token, { method: 'PATCH', body: JSON.stringify(patch) }),
      deleteAuditAction: (actionId: string) => apiFetch<{ deleted: boolean }>(`/audits/actions/${encodeURIComponent(actionId)}`, token, { method: 'DELETE' }),
      approveActionPlan: (id: string) => apiFetch<{ status: string; actions: any[] }>(`/audits/runs/${id}/action-plan/approve`, token, { method: 'POST' }),
      generateActionPlan: (id: string) => apiFetch<{ status: string; actions: any[] }>(`/audits/runs/${id}/action-plan/generate`, token, { method: 'POST' }),
      report: (id: string) => apiFetch<{ report: any }>(`/audits/runs/${id}/report`, token),
      // Per-question evidence photos (optional). Image is compressed client-side first.
      uploadEvidence: (runId: string, questionId: string, image: File) => {
        const form = new FormData(); form.append('image', image)
        return apiFetch<{ evidence: { id: string; question_id: string; file_name: string; file_type: string; size_bytes: number; created_at: string } }>(`/audits/runs/${runId}/questions/${questionId}/evidence`, token, { method: 'POST', body: form, headers: {} })
      },
      deleteEvidence: (evidenceId: string) => apiFetch<{ deleted: boolean }>(`/audits/evidence/${evidenceId}`, token, { method: 'DELETE' }),
      // Signatures: the auditor signs before completing; the manager signs when approving.
      reportPdfBlob: async (runId: string, stored = false): Promise<Blob> => {
        const res = await fetch(`${API_URL}/audits/runs/${runId}/report.pdf${stored ? '?stored=1' : ''}`, { headers: { Authorization: `Bearer ${token}` } })
        if (!res.ok) throw new Error('Could not build the PDF report')
        return res.blob()
      },
      signRun: (runId: string, image: string, name: string) => apiFetch<{ signed: boolean; signed_at: string }>(`/audits/runs/${runId}/signature`, token, { method: 'POST', body: JSON.stringify({ image, name }) }),
      signatureBlob: async (runId: string, role: 'auditor' | 'manager'): Promise<Blob> => {
        const res = await fetch(`${API_URL}/audits/runs/${runId}/signature/${role}`, { headers: { Authorization: `Bearer ${token}` } })
        if (!res.ok) throw new Error('Could not load signature')
        return res.blob()
      },
      // Closing actions: the last audit's actions to re-check, extension decisions, and photos of the fix.
      previousActions: (runId: string) => apiFetch<{ previous_run: { id: string; audit_month: string; completed_at: string } | null; actions: PreviousAuditAction[] }>(`/audits/runs/${runId}/previous-actions`, token),
      verifyAction: (actionId: string, runId: string, result: 'fixed' | 'not_fixed', note?: string) => apiFetch<{ previous_run: any; actions: PreviousAuditAction[] }>(`/audits/actions/${encodeURIComponent(actionId)}/verify`, token, { method: 'POST', body: JSON.stringify({ run_id: runId, result, note }) }),
      decideActionExtension: (actionId: string, approve: boolean) => apiFetch<{ decided: boolean }>(`/audits/actions/${encodeURIComponent(actionId)}/extension-decision`, token, { method: 'POST', body: JSON.stringify({ approve }) }),
      uploadActionEvidence: (actionId: string, image: File) => {
        const form = new FormData(); form.append('image', image)
        return apiFetch<{ evidence: { id: string; file_name: string } }>(`/audits/actions/${encodeURIComponent(actionId)}/evidence`, token, { method: 'POST', body: form, headers: {} })
      },
      deleteActionEvidence: (evidenceId: string) => apiFetch<{ deleted: boolean }>(`/audits/action-evidence/${evidenceId}`, token, { method: 'DELETE' }),
      actionEvidenceBlob: async (evidenceId: string): Promise<Blob> => {
        const res = await fetch(`${API_URL}/audits/action-evidence/${evidenceId}`, { headers: { Authorization: `Bearer ${token}` } })
        if (!res.ok) throw new Error('Could not load image')
        return res.blob()
      },
      // Fetch the image bytes with auth (can't be a plain <img src>) → object URL.
      evidenceBlob: async (evidenceId: string): Promise<Blob> => {
        const res = await fetch(`${API_URL}/audits/evidence/${evidenceId}`, { headers: { Authorization: `Bearer ${token}` } })
        if (!res.ok) throw new Error('Could not load image')
        return res.blob()
      },
      stats: () => apiFetch<{
        total: number; completed: number; in_progress: number
        due: number; due_list: Array<{ id: string; name: string; frequency: string }>; completed_this_month: number
        by_frequency: Record<string, { completed: number; in_progress: number; last_completed: string | null }>
      }>('/audits/stats', token),
    },

    // Audit log for confirmed, agent-initiated mutations (WebMCP Phase 3).
    agentActions: {
      log: (data: { tool_name: string; summary: string; confirmed: boolean; status?: 'ok' | 'error' | 'declined'; path?: string }) =>
        apiFetch<{ logged: boolean }>('/agent-actions', token, { method: 'POST', body: JSON.stringify(data) }),
    },

    me: {
      notices: () => apiFetch<{ notices: Array<{ id: string; kind: string; headline: string; intro: string | null; details: Array<{ label: string; value: string }>; button_label: string | null; href: string | null; created_at: string; actor: { name: string; job_role: string; home_name: string | null; photo_url: string | null } | null }> }>('/me/notices', token),
      markNoticeSeen: (id: string) => apiFetch<{ seen: boolean }>(`/me/notices/${encodeURIComponent(id)}/seen`, token, { method: 'POST' }),
      endViewAs: () => apiFetch<{ ended: boolean }>('/me/view-as/end', token, { method: 'POST' }),
      moduleReviews: () => apiFetch<{ reviews: Array<{ module_id: string; notes: string | null; status: string }> }>('/me/module-reviews', token),
      saveModuleReview: (module_id: string, data: { notes?: string; status?: string }) =>
        apiFetch<{ saved: boolean }>('/me/module-reviews', token, { method: 'POST', body: JSON.stringify({ module_id, ...data }) }),
      progress: () => apiFetch<any>('/me/progress', token),
      setPhoto: (file: File) => { const f = new FormData(); f.append('photo', file); return apiFetch<{ photo_url: string | null }>('/me/photo', token, { method: 'POST', body: f }) },
      removePhoto: () => apiFetch<{ photo_url: null }>('/me/photo', token, { method: 'DELETE' }),
      profile: () => apiFetch<{ photo_url?: string | null; first_language: string; second_language: string | null; second_language_name: string | null; comms_always_first_language: boolean; allow_language_switching: boolean; can_suggest_translations: boolean }>('/me/profile', token),
      suggestTranslation: (data: { source_text: string; suggested_text: string; lang_code: string; machine_text?: string; content_kind?: string; context_label?: string }) =>
        apiFetch<{ status: 'pending' | 'approved' }>('/me/translation-suggestion', token, { method: 'POST', body: JSON.stringify(data) }),
      counts: () => apiFetch<{ training: number; induction: number; cqc: number; followup: number; annual: number; audits: number; actions: number; programmes: number }>('/me/counts', token),
      actions: () => apiFetch<{ actions: Array<{ id: string; description: string; priority: string; due_date: string | null; status: string; done_at: string | null; run_id: string; audit_name: string }> }>('/me/actions', token),
      setActionStatus: (id: string, status: 'open' | 'in_progress' | 'done', note?: string) => apiFetch<{ actions: Array<{ id: string; description: string; priority: string; due_date: string | null; status: string; done_at: string | null; run_id: string; audit_name: string } & AuditActionCloseout> }>(`/me/actions/${encodeURIComponent(id)}`, token, { method: 'PATCH', body: JSON.stringify({ status, ...(note ? { note } : {}) }) }),
      requestActionExtension: (id: string, until: string, reason: string) => apiFetch<{ actions: any[] }>(`/me/actions/${encodeURIComponent(id)}/extension`, token, { method: 'POST', body: JSON.stringify({ until, reason }) }),
      externalActions: () => apiFetch<{ actions: Array<{ id: string; description: string; priority: string; due_date: string | null; status: string; done_at: string | null; run_id: string; audit_name: string; external_name: string | null }> }>('/me/external-actions', token),
      setExternalActionStatus: (id: string, status: 'open' | 'in_progress' | 'done') => apiFetch<{ actions: Array<{ id: string; description: string; priority: string; due_date: string | null; status: string; done_at: string | null; run_id: string; audit_name: string; external_name: string | null }> }>(`/me/external-actions/${encodeURIComponent(id)}`, token, { method: 'PATCH', body: JSON.stringify({ status }) }),
      policyApprovals: () => apiFetch<{ is_manager: boolean; policies: Array<{ policy_id: string; name: string; version: string; changes: number; submitted_at: string }>; published: Array<{ policy_id: string; name: string; version: string; published_at: string; published_by: string }>; returned: Array<{ policy_id: string; name: string; version: string; returned_at: string; returned_by: string }>; awaiting_external: Array<{ policy_id: string; name: string; version: string; sent: boolean; reviewer_name: string }> }>('/me/policy-approvals', token),
      policyApprovalDetail: (policyId: string) => apiFetch<{ policy_name: string; version: string; html: string; changes: Array<{ id: string; reference_key: string; requirement: string; placement: string; old_text: string; new_text: string; section_title: string; applied_by: string; applied_at: string; published: boolean; manager_feedback: string }>; show_role_names: boolean; role_names: Record<string, string[]> }>(`/me/policy-approvals/${encodeURIComponent(policyId)}`, token),
      policyExternalSendContext: (policyId: string) => apiFetch<{ policy_name: string; org_name: string; changes: number; reviewer_name: string; reviewer_email: string; sent: boolean; sent_at: string | null; link_expired: boolean; link_ttl_days: number; subject: string; message: string }>(`/me/policy-approvals/${encodeURIComponent(policyId)}/external`, token),
      sendPolicyExternal: (policyId: string, name: string, email: string) => apiFetch<{ sent: boolean }>(`/me/policy-approvals/${encodeURIComponent(policyId)}/send-external`, token, { method: 'POST', body: JSON.stringify({ name, email }) }),
      approvePolicyAsManager: (policyId: string) => apiFetch<{ status: string; version?: string }>(`/me/policy-approvals/${encodeURIComponent(policyId)}/approve`, token, { method: 'POST' }),
      rejectPolicyAsManager: (policyId: string, comment: string, feedback: Array<{ change_id: string; note: string }> = []) => apiFetch<{ status: string }>(`/me/policy-approvals/${encodeURIComponent(policyId)}/reject`, token, { method: 'POST', body: JSON.stringify({ comment, feedback }) }),
      auditApprovals: () => apiFetch<{ is_manager: boolean; audits: Array<{ run_id: string; template_name: string; subject: string | null; subject_room: string | null; subject_scope: string; auditor_name: string; audit_month: string; submitted_at: string | null }>; recent: Array<{ run_id: string; template_name: string; approved_by: string; approved_at: string | null; audit_month: string }> }>('/me/audit-approvals', token),
      auditApprovalDetail: (runId: string) => apiFetch<{ report: { audit_name: string; subject: string | null; subject_room: string | null; subject_scope: string; auditor_name: string | null; auditor_role: string | null; audit_month: string; submitted_by: string | null; submitted_at: string | null; strengths: string | null; improvements: string | null; actions_deadline: string | null; ai_recommendations: string | null; sections: Array<{ title: string; questions: Array<{ id: string; question: string; question_type: string; answer_yn: boolean | null; answer_na: boolean; answer_text?: string; outcome?: string; outcome_text: string | null; actions_text: string | null }> }> } }>(`/me/audit-approvals/${encodeURIComponent(runId)}`, token),
      approveAuditAsManager: (runId: string, signature?: string) => apiFetch<{ status: string }>(`/me/audit-approvals/${encodeURIComponent(runId)}/approve`, token, { method: 'POST', body: JSON.stringify(signature ? { signature } : {}) }),
      rejectAuditAsManager: (runId: string, comment: string) => apiFetch<{ status: string }>(`/me/audit-approvals/${encodeURIComponent(runId)}/reject`, token, { method: 'POST', body: JSON.stringify({ comment }) }),
      documentCategories: () => apiFetch<{ available: string[]; has_residents?: boolean }>('/me/document-categories', token),
      pushSubscribe: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
        apiFetch<{ subscribed: boolean }>('/me/push/subscribe', token, { method: 'POST', body: JSON.stringify(sub) }),
      pushUnsubscribe: (endpoint: string) =>
        apiFetch<{ subscribed: boolean }>('/me/push/unsubscribe', token, { method: 'POST', body: JSON.stringify({ endpoint }) }),
      // Text-to-speech for the "Listen" option. Returns MP3 audio as a Blob
      // (cached server-side, so repeat plays of the same text are free).
      tts: async (text: string): Promise<Blob> => {
        const res = await fetch(`${API_URL}/me/tts`, {
          method:  'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body:    JSON.stringify({ text }),
        })
        if (!res.ok) throw new Error(res.status === 503 ? 'TTS_NOT_CONFIGURED' : `TTS_${res.status}`)
        return res.blob()
      },
      annualTraining: {
        list: (lang?: '2') => apiFetch<{ items: Array<{ enrollment_id: string; module_id: string; name: string; tier: 'prebuilt' | 'cpd'; frequency: string; requires_practical: boolean; group_key: string | null; image_key: string | null; status: string; completed_at: string | null; expires_at: string | null; due_date: string | null; state: string }> }>(`/me/annual-training${lang ? `?lang=${lang}` : ''}`, token),
        get: (id: string, lang?: '2') => apiFetch<{ name: string; pass_mark: number; requires_practical: boolean; frequency: string; duration_minutes: number | null; illustration_url: string | null; learning: { summary: string; outcomes: string[]; key_points: string[]; sections: Array<{ id: string; heading: string; body: string; scenario: { situation: string; prompt: string; answer: string }; check: { question: string; options: string[]; correct: number } }> }; references?: Array<{ title: string; source: string; url?: string }>; glossary?: Array<{ term: string; definition: string }>; baseline?: { questions: Array<{ id: string; text: string; options: string[] }>; done: boolean; score: number | null; total: number | null }; reflection?: string | null; questions: Array<{ id: string; text: string; options: string[] }>; policies: Array<{ policy_id: string; title: string }>; answers: Array<{ question_id: string; answer_text: string; is_correct: boolean }>; status: string; lang_code?: string; can_suggest?: boolean; source_questions?: Array<{ text: string; options: string[] }>; source_sections?: Array<{ heading: string; body: string; situation: string; prompt: string; answer: string; check_question: string; check_options: string[] }>; source_overview?: { summary: string; outcomes: string[]; key_points: string[] } }>(`/me/annual-training/${id}${lang ? `?lang=${lang}` : ''}`, token),
        submit: (id: string) => apiFetch<{ passed: boolean; score: number; correct: number; total: number; pass_mark: number }>(`/me/annual-training/${id}/submit`, token, { method: 'POST' }),
        certificate: (id: string) => apiFetch<{ staff_name: string; module_name: string; org_name: string; logo_url: string | null; tier?: 'prebuilt' | 'cpd'; completed_at: string; expires_at: string | null; frequency: string; requires_practical: boolean; score: number; independently_reviewed: boolean; cpd: { accredited: boolean; hours: number | null; provider_number: string | null }; baseline?: { score: number | null; total: number | null } | null; reflection?: string | null }>(`/me/annual-training/${id}/certificate`, token),
        recordLearnTime: (id: string, seconds: number) => apiFetch<{ recorded: number }>(`/me/annual-training/${id}/learn-time`, token, { method: 'POST', body: JSON.stringify({ seconds }) }),
        submitBaseline: (id: string, answers: Record<string, number>) => apiFetch<{ score: number; total: number; already_done: boolean }>(`/me/annual-training/${id}/baseline`, token, { method: 'POST', body: JSON.stringify({ answers }) }),
        saveReflection: (id: string, text: string) => apiFetch<{ saved: boolean }>(`/me/annual-training/${id}/reflection`, token, { method: 'POST', body: JSON.stringify({ text }) }),
        evaluate: (id: string, data: { confidence: number | null; usefulness: number | null; comment?: string; content?: number | null; navigation?: number | null; accessibility?: number | null; interactivity?: number | null }) => apiFetch<{ saved: boolean }>(`/me/annual-training/${id}/evaluate`, token, { method: 'POST', body: JSON.stringify(data) }),
      },
      // Programmes = diplomas / pathways. Unit progress is derived from the learner's
      // ordinary annual-training records, so units are taken in the normal player.
      programmes: {
        list: (lang?: '2') => apiFetch<{ lang_code: string; items: Array<{ enrollment_id: string; programme_id: string; name: string; description: string; kind: string; status: string; due_date: string | null; completed_at: string | null; expires_at: string | null; units_total: number; units_complete: number; percent: number; cpd_minutes_done: number; can_take_synoptic: boolean; synoptic_count: number; synoptic_score: number | null; has_reflection: boolean; complete: boolean; blocking: string[]; illustration_url: string | null }> }>(`/me/programmes${lang ? `?lang=${lang}` : ''}`, token),
        get: (id: string, lang?: '2') => apiFetch<{
          enrollment_id: string; name: string; description: string; kind: string
          sequential: boolean; require_practical: boolean; require_reflection: boolean
          synoptic_pass_mark: number; synoptic_count: number; synoptic_score: number | null; synoptic_at: string | null
          reflection: string | null
          outcomes: string[]; standards: Array<{ framework: string; code: string; label: string }>
          cpd_accredited: boolean; independently_reviewed: boolean
          status: string; completed_at: string | null; expires_at: string | null; due_date: string | null
          illustration_url: string | null; lang_code?: string
          progress: { units_total: number; units_complete: number; percent: number; cpd_minutes_done: number; average_score: number | null; gain_before: number | null; gain_before_total: number | null; practical_outstanding: number; units_ready: boolean; can_take_synoptic: boolean; complete: boolean; blocking: string[] }
          units: Array<{ module_id: string; order: number; is_optional: boolean; name: string; duration_minutes: number | null; requires_practical: boolean; enrollment_id: string | null; status: string; score: number | null; completed_at: string | null; expires_at: string | null; practical_signed: boolean; locked: boolean }>
          synoptic: Array<{ id: string; text: string; options: string[] }>
        }>(`/me/programmes/${id}${lang ? `?lang=${lang}` : ''}`, token),
        submitSynoptic: (id: string, answers: Record<string, number>) =>
          apiFetch<{ passed: boolean; score: number; correct: number; total: number; pass_mark: number; programme_complete: boolean; blocking: string[] }>(`/me/programmes/${id}/synoptic`, token, { method: 'POST', body: JSON.stringify({ answers }) }),
        saveReflection: (id: string, text: string) =>
          apiFetch<{ saved: boolean; programme_complete: boolean; blocking: string[] }>(`/me/programmes/${id}/reflection`, token, { method: 'POST', body: JSON.stringify({ text }) }),
        certificate: (id: string) => apiFetch<{
          staff_name: string; staff_role: string | null; programme_name: string; kind: string
          org_name: string; logo_url: string | null; completed_at: string; expires_at: string | null
          cpd: { accredited: boolean; hours: number | null; provider_number: string | null; verified_hours: number | null }
          independently_reviewed: boolean; attested_by_name: string | null; attested_by_role: string | null
          synoptic: { score: number | null; total: number | null; pass_mark: number }
          average_unit_score: number | null
          learning_gain: { before: number; before_total: number; after: number | null } | null
          reflection: string | null; practical_signed_count: number
          outcomes: string[]; standards: Array<{ framework: string; code: string; label: string }>
          units: Array<{ name: string; score: number | null; completed_at: string | null; duration_minutes: number | null; practical_signed: boolean }>
        }>(`/me/programmes/${id}/certificate`, token),
      },
      followUp: (lang?: '2') => apiFetch<{ items: Array<{ source: 'training' | 'induction'; enrollment_id: string; ref: string; topic: string; text: string; options: string[]; image_url: string | null }> }>(`/me/follow-up${lang ? `?lang=${lang}` : ''}`, token),
      followUpLesson: (p: { source: string; ref: string; enrollment_id: string; lang?: '2' }) =>
        apiFetch<{ lesson: { why: string; key_points: string[]; scenario: { situation: string; prompt: string; answer: string }; check: { question: string; options: string[] }; policy_id?: string | null; policy_title?: string | null }; lang: string }>(`/me/follow-up/lesson?source=${encodeURIComponent(p.source)}&ref=${encodeURIComponent(p.ref)}&enrollment_id=${encodeURIComponent(p.enrollment_id)}${p.lang ? `&lang=${p.lang}` : ''}`, token),
      followUpLessonAnswer: (data: { source: string; ref: string; enrollment_id: string; selected: number }) =>
        apiFetch<{ correct: boolean; resolved?: boolean; correct_option: number }>('/me/follow-up/lesson/answer', token, { method: 'POST', body: JSON.stringify(data) }),
      followUpResolved: (data: { source: string; ref: string; method: 'learn' | 'retry'; label?: string }) =>
        apiFetch<{ logged: boolean }>('/me/follow-up/resolved', token, { method: 'POST', body: JSON.stringify(data) }),
      recordLanguageSwitch: (data: { area: 'training' | 'annual' | 'induction' | 'followup' | 'cqc' | 'chat'; set_ref?: string; set_name?: string }) =>
        apiFetch<{ logged: boolean }>('/me/language-switch', token, { method: 'POST', body: JSON.stringify(data) }),
      rateTraining: (data: { area: 'training' | 'annual' | 'followup' | 'cqc'; ref?: string; confidence?: number; usefulness?: number; comment?: string }) =>
        apiFetch<{ saved: boolean }>('/me/training-rating', token, { method: 'POST', body: JSON.stringify(data) }),
      policy: (policyId: string, lang?: '2') => apiFetch<{ policy_id: string; title: string; content: string; lang: string; html?: boolean; processing?: boolean; translation_pending?: boolean }>(`/me/policy/${policyId}${lang ? `?lang=${lang}` : ''}`, token),
      policyQuestions: (policyId: string) => apiFetch<{ questions: string[] }>(`/me/policy/${policyId}/questions`, token),
      recordRead: (data: { policy_id: string; step_id?: string; enrollment_id?: string; seconds_spent: number; max_scroll_pct: number; reached_end: boolean; marked_read: boolean; lang: string }) =>
        apiFetch<{ recorded: boolean }>('/me/policy/read', token, { method: 'POST', body: JSON.stringify(data) }),
      savedPolicies: () => apiFetch<{ saved: Array<{ policy_id: string; title: string; saved_at: string }> }>('/me/saved-policies', token),
      savePolicy: (policyId: string) => apiFetch<{ saved: boolean }>('/me/saved-policies', token, { method: 'POST', body: JSON.stringify({ policy_id: policyId }) }),
      unsavePolicy: (policyId: string) => apiFetch<{ removed: boolean }>(`/me/saved-policies/${policyId}`, token, { method: 'DELETE' }),
      supervisions: () => apiFetch<{ enabled: boolean; records: SupRecord[] }>('/me/supervisions', token),
      conducting: () => apiFetch<{ records: Array<{ id: string; type: string; held_on: string; status: string; next_due: string | null; completed_at: string | null; supervisee_id: string; supervisee: string; supervisee_role: string | null }> }>('/me/conducting', token),
      conductingTrainingDetail: (id: string) => apiFetch<{ enabled: boolean; detail: TrainingDetail | null }>(`/me/conducting/${encodeURIComponent(id)}/training-detail`, token),
      addConductingSuggestion: (id: string, suggestionId: string) => apiFetch<{ result: 'added' | 'already' }>(`/me/conducting/${encodeURIComponent(id)}/suggestions/action`, token, { method: 'POST', body: JSON.stringify({ suggestion_id: suggestionId }) }),
      conductingTrainingDetailPrint: (id: string) => apiFetch<{ html: string }>(`/me/conducting/${encodeURIComponent(id)}/training-detail/print`, token),
      conductingTrainingDetailEmail: (id: string, toUserId?: string) => apiFetch<{ sent_to: string }>(`/me/conducting/${encodeURIComponent(id)}/training-detail/email`, token, { method: 'POST', body: JSON.stringify({ to_user_id: toUserId }) }),
      conductingBrief: (id: string) => apiFetch<{ enabled: boolean; brief: TrainingBrief | null }>(`/me/conducting/${encodeURIComponent(id)}/brief`, token),
      conductingDetail: (id: string) => apiFetch<{ training_linked?: boolean; linked_actions?: Array<{ id: string; description: string; module_id: string | null }>; record: { id: string; type: string; held_on: string; next_due: string | null; status: string; completed_at: string | null; form: any; conducted_by: string | null; supervisee_id: string; supervisee: string; supervisee_role: string | null }; libraries: { training: Array<{ id: string; name: string }>; induction: Array<{ id: string; name: string }>; cqc: Array<{ id: string; name: string; domain: string }> } }>(`/me/conducting/${encodeURIComponent(id)}`, token),
      completeConducting: (id: string, body: { form: any; next_date?: string | null; linked_supported?: boolean }) => apiFetch<{ ok: boolean }>(`/me/conducting/${encodeURIComponent(id)}/complete`, token, { method: 'POST', body: JSON.stringify(body) }),
    },

    // Training > Training Matrix: staff against the training their role requires.
    trainingMatrix: {
      get: () => apiFetch<TrainingMatrix>('/training-matrix', token),
      requirements: () => apiFetch<TrainingRequirementsConfig>('/training-matrix/requirements', token),
      saveRequirements: (items: Array<{ job_role: string; module_id: string }>) =>
        apiFetch<{ count: number }>('/training-matrix/requirements', token, { method: 'PUT', body: JSON.stringify({ items }) }),
    },

    faceToFace: {
      modules: () => apiFetch<{ modules: Array<{ id: string; name: string; category: string; ready: boolean }> }>('/face-to-face/modules', token),
      sessions: (from?: string, to?: string) => {
        const qs = new URLSearchParams()
        if (from) qs.set('from', from)
        if (to)   qs.set('to', to)
        return apiFetch<{ sessions: Array<{ id: string; module_id: string | null; title: string; session_date: string; delivered_by_user_id: string | null; delivered_by_name: string | null; duration_hours: number; start_time: string | null; end_time: string | null; location: string | null; capacity: number | null; series_id: string | null; renews_after_months: number | null; notes: string | null; allocated: number; attended: number; absent: number; unmarked: number }> }>(`/face-to-face/sessions${qs.toString() ? '?' + qs : ''}`, token)
      },
      session: (id: string) => apiFetch<{ session: any }>(`/face-to-face/sessions/${id}`, token),
      createSession: (data: { module_id?: string; title?: string; session_date: string; delivered_by_user_id?: string; delivered_by_name?: string; duration_hours?: number; start_time?: string | null; end_time?: string | null; location?: string | null; capacity?: number | null; renews_after_months?: number | null; repeat_monthly?: number; notes?: string; attendee_ids?: string[]; owed_pay_ids?: string[] }) =>
        apiFetch<{ session: { id: string }; series_count?: number }>('/face-to-face/sessions', token, { method: 'POST', body: JSON.stringify(data) }),
      updateSession: (id: string, data: { module_id?: string | null; title?: string; session_date?: string; delivered_by_user_id?: string | null; delivered_by_name?: string | null; duration_hours?: number; start_time?: string | null; end_time?: string | null; location?: string | null; capacity?: number | null; renews_after_months?: number | null; notes?: string | null; attendee_ids?: string[]; owed_pay_ids?: string[] }) =>
        apiFetch<{ updated: boolean }>(`/face-to-face/sessions/${id}`, token, { method: 'PATCH', body: JSON.stringify(data) }),
      trainingMonth: (month: string) => apiFetch<{
        month: string
        f2f:    Array<{ session_id: string; date: string; title: string; duration_hours: number; start_time: string | null; end_time: string | null; location: string | null; attendees: Array<{ user_id: string; name: string; status: string; owed_pay: boolean; hourly_rate: number | null }> }>
        adhoc:    Array<{ user_id: string; name: string; title: string; allocated_at: string; completed_at: string | null; status: string }>
        prebuilt: Array<{ user_id: string; name: string; title: string; allocated_at: string; completed_at: string | null; status: string }>
        cpd:      Array<{ user_id: string; name: string; title: string; allocated_at: string; completed_at: string | null; status: string }>
        annual:   Array<{ user_id: string; name: string; title: string; allocated_at: string; completed_at: string | null; status: string }>
      }>(`/face-to-face/training-month?month=${encodeURIComponent(month)}`, token),
      // Same shape as trainingMonth, but over an explicit inclusive date range (weekly payroll).
      trainingRange: (from: string, to: string) => apiFetch<{
        month: string; period: string
        f2f:    Array<{ session_id: string; date: string; title: string; duration_hours: number; start_time: string | null; end_time: string | null; location: string | null; attendees: Array<{ user_id: string; name: string; status: string; owed_pay: boolean; hourly_rate: number | null }> }>
        adhoc:    Array<{ user_id: string; name: string; title: string; allocated_at: string; completed_at: string | null; status: string }>
        prebuilt: Array<{ user_id: string; name: string; title: string; allocated_at: string; completed_at: string | null; status: string }>
        cpd:      Array<{ user_id: string; name: string; title: string; allocated_at: string; completed_at: string | null; status: string }>
        annual:   Array<{ user_id: string; name: string; title: string; allocated_at: string; completed_at: string | null; status: string }>
      }>(`/face-to-face/training-month?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, token),
      payrollEmail: (to: string, month_label: string, pdf_base64: string) =>
        apiFetch<{ sent: string }>('/face-to-face/payroll/email', token, { method: 'POST', body: JSON.stringify({ to, month_label, pdf_base64 }) }),
      matrix: () => apiFetch<{
        topics: Array<{ key: string; label: string; module_id: string | null }>
        staff:  Array<{ user_id: string; name: string; job_role: string | null; cells: Array<{ topic_key: string; status: 'in_date' | 'due_soon' | 'overdue' | 'missing' | 'none'; last_date: string | null; valid_until: string | null }> }>
        mandatory: Array<{ id: string; job_role: string; module_id: string; module_name: string }>
        summary: { overdue: number; due_soon: number; missing: number }
      }>('/face-to-face/matrix', token),
      mandatory: () => apiFetch<{ items: Array<{ id: string; job_role: string; module_id: string; module_name: string }> }>('/face-to-face/mandatory', token),
      setMandatory: (items: Array<{ job_role: string; module_id: string }>) =>
        apiFetch<{ count: number }>('/face-to-face/mandatory', token, { method: 'PUT', body: JSON.stringify({ items }) }),
      deleteSession: (id: string) =>
        apiFetch<{ deleted: boolean }>(`/face-to-face/sessions/${id}`, token, { method: 'DELETE' }),
      markAttendance: (id: string, marks: Array<{ user_id: string; status?: 'allocated' | 'attended' | 'absent'; competency?: 'not_assessed' | 'competent' | 'not_yet_competent' }>) =>
        apiFetch<{ updated: boolean }>(`/face-to-face/sessions/${id}/attendance`, token, { method: 'POST', body: JSON.stringify({ marks }) }),
      uploadEvidence: (id: string, file: File) => {
        const fd = new FormData(); fd.append('file', file)
        return apiFetch<{ evidence: { id: string; file_name: string; file_type: string; size_bytes: number; created_at: string } }>(`/face-to-face/sessions/${id}/evidence`, token, { method: 'POST', body: fd })
      },
      downloadEvidence: async (evidenceId: string): Promise<Blob> => {
        const r = await fetch(`${API_URL}/face-to-face/evidence/${evidenceId}`, { headers: { Authorization: `Bearer ${token}` } })
        if (!r.ok) throw new Error('Could not fetch the file.')
        return r.blob()
      },
      deleteEvidence: (evidenceId: string) =>
        apiFetch<{ deleted: boolean }>(`/face-to-face/evidence/${evidenceId}`, token, { method: 'DELETE' }),
      // Every evidence file across all sessions, each tagged with its session.
      listEvidence: () =>
        apiFetch<{ evidence: Array<{ id: string; file_name: string; file_type: string; size_bytes: number; scan_status: string; created_at: string; session_id: string; session_title: string; session_date: string | null }> }>(`/face-to-face/evidence`, token),
      // Stored completion certificates (issued only for attended staff).
      issueCertificate: (sessionId: string, user_id: string, pdf_base64: string) =>
        apiFetch<{ certificate: { id: string; user_id: string; title: string } }>(`/face-to-face/sessions/${sessionId}/certificate`, token, { method: 'POST', body: JSON.stringify({ user_id, pdf_base64 }) }),
      certificates: (user_id?: string) =>
        apiFetch<{ certificates: Array<{ id: string; user_id: string; user_name: string; title: string; session_date: string; competency: string; file_name: string; created_at: string }> }>(`/face-to-face/certificates${user_id ? `?user_id=${encodeURIComponent(user_id)}` : ''}`, token),
      downloadCertificate: async (certificateId: string): Promise<Blob> => {
        const r = await fetch(`${API_URL}/face-to-face/certificate/${certificateId}`, { headers: { Authorization: `Bearer ${token}` } })
        if (!r.ok) throw new Error('Could not fetch the certificate.')
        return r.blob()
      },
      deleteCertificate: (certificateId: string) =>
        apiFetch<{ deleted: boolean }>(`/face-to-face/certificate/${certificateId}`, token, { method: 'DELETE' }),
      assignModule: (id: string, user_ids: string[]) =>
        apiFetch<{ assigned: number; newly_enrolled: number }>(`/face-to-face/sessions/${id}/assign-module`, token, { method: 'POST', body: JSON.stringify({ user_ids }) }),
      remind: (id: string, user_ids?: string[]) =>
        apiFetch<{ sent: number; reminder_sent_at: string }>(`/face-to-face/sessions/${id}/remind`, token, { method: 'POST', body: JSON.stringify(user_ids ? { user_ids } : {}) }),
      unmarked: () => apiFetch<{ sessions: Array<{ id: string; title: string; session_date: string; people: Array<{ user_id: string; name: string; job_role: string | null }> }> }>('/face-to-face/unmarked', token),
      analytics: () => apiFetch<{
        summary: { sessions: number; allocations: number; attended: number; missed: number; modules_assigned: number; assigned_incomplete: number; certificates: number }
        by_staff: Array<{ user_id: string; name: string; job_role: string | null; allocated: number; attended: number; missed: number; assigned: number; assigned_incomplete: number; certificates: number; missed_sessions: Array<{ session_id: string; title: string; date: string; module_assigned: boolean; completion: string | null }> }>
        certificates: Array<{ id: string; user_id: string; user_name: string; title: string; session_date: string; competency: string; created_at: string }>
      }>('/face-to-face/analytics', token),
    },

    analytics: {
      get: () => apiFetch<any>('/analytics', token),
      training: () => apiFetch<any>('/analytics/training', token),
      staffRisk: () => apiFetch<{ staff: Array<{ id: string; name: string; job_role: string | null; flags: Array<{ level: 'high' | 'medium'; kind: string; label: string }>; severity: number }>; summary: { total_flagged: number; high: number } }>('/analytics/staff-risk', token),
      policyReading: () => apiFetch<{
        summary: { total_sessions: number; staff_count: number; avg_seconds: number | null; avg_scroll_pct: number | null; pct_reached_end: number | null }
        by_policy: Array<{ policy_id: string; title: string; sessions: number; avg_seconds: number; avg_scroll_pct: number; pct_reached_end: number }>
      }>('/analytics/policy-reading', token),
      inductionPerformance: () => apiFetch<{
        summary: { total_answered: number; correct: number; pct_correct: number | null; staff_answered: number }
        weak_questions: Array<{ question: string; answered: number; incorrect: number; incorrect_rate: number }>
      }>('/analytics/induction-performance', token),
      followUp: () => apiFetch<{
        staff: Array<{ id: string; name: string; job_role: string | null; training_gaps: number; induction_gaps: number; total_gaps: number; unreviewed: number }>
        summary: { total: number; total_gaps: number }
      }>('/analytics/follow-up', token),
      annualTraining: () => apiFetch<{
        summary: { modules_published: number; staff: number; assigned: number; completed: number; renewal_due: number; practical_due: number; completion_pct: number | null }
        by_module: Array<{ id: string; name: string; requires_practical: boolean; assigned: number; completed: number; avg_score: number | null; completion_pct: number }>
      }>('/analytics/annual-training', token),
      knowledgeGaps: () => apiFetch<{
        summary: { open_gaps: number; open_training: number; open_induction: number; staff_with_gaps: number; resolved_30d: number; resolved_7d: number; learn: number; retry: number; engaged_pct: number | null }
        top_missed: Array<{ source: 'training' | 'induction'; topic: string; question: string; miss_count: number; staff_count: number }>
        weak_topics: Array<{ source: 'training' | 'induction'; topic: string; gaps: number; staff: number }>
        recent_resolutions: Array<{ user: string; source: 'training' | 'induction'; method: 'learn' | 'retry'; label: string | null; when: string }>
        trend: Array<{ date: string; open_gaps: number; open_training: number; open_induction: number; resolved_7d: number }>
      }>('/analytics/knowledge-gaps', token),
      dailyActivity: (days = 30) =>
        apiFetch<{ series: Array<{ date: string; chat: number; email: number; whatsapp: number }>; days: number }>(
          `/analytics/daily-activity?days=${days}`, token
        ),
      cqcReport: (dateFrom?: string, dateTo?: string) => {
        const qs = new URLSearchParams()
        if (dateFrom) qs.set('date_from', dateFrom)
        if (dateTo)   qs.set('date_to',   dateTo)
        return apiFetch<any>(`/analytics/cqc-report${qs.toString() ? '?' + qs : ''}`, token)
      },
      cqcPrep: () => apiFetch<{
        summary: { total_sent: number; total_answered: number; pending: number; avg_score: number | null; pct_80_plus: number | null }
        by_domain: Array<{ domain: string; total_sent: number; total_answered: number; avg_score: number | null }>
        staff_performance: Array<{ user_id: string; name: string; job_role: string | null; total_answered: number; avg_score: number; by_domain: Record<string, number | null> }>
      }>('/analytics/cqc-prep', token),
      trainingGaps: () => apiFetch<{
        question_gaps:  Array<{ question_id: string; question_text: string; module_id: string; module_name: string; total: number; incorrect: number; incorrect_rate: number }>
        staff_gaps:     Array<{ user_id: string; user_name: string; job_role: string | null; module_id: string; module_name: string; module_category: string; status: string; total_answers: number; incorrect: number; incorrect_rate: number; weak_questions: string[] }>
        module_summary: Array<{ module_id: string; module_name: string; category: string; total_answers: number; incorrect: number; incorrect_rate: number; gap_count: number }>
      }>('/analytics/training-gaps', token),

      gaps: () => apiFetch<{
        coverage_score:    number | null
        analysed:          boolean
        analysed_at:       string | null
        unanswered_themes: Array<{ theme: string; count: number; sample_questions: string[] }>
        regulation_gaps:   Array<{ reference_key: string; official_name: string; summary: string; care_home_context: string; status: 'covered' | 'partial' | 'gap' | 'unknown'; covered: boolean; confidence: number | null; evidence_policy_id: string | null; evidence_policy_name: string | null; reason: string | null; target_policies?: Array<{ id: string | null; name: string; count: number }>; target_policy?: { id: string | null; name: string } | null }>
        regulation_alerts: Array<{ id: string; reference_key: string; official_name: string; changed_fields: string[]; created_at: string }>
        remediation_acknowledged: boolean
        analysis_acknowledged: boolean
        remediation_disclaimer: string
        completed_keys: string[]
        completed_gaps: Array<{ reference_key: string; official_name: string; completed_at: string; completed_by_name: string | null; status: 'covered' | 'partial' | 'gap' | 'unknown' }>
        meta: { no_match_total: number; days_analysed: number; regulations_total: number; regulations_covered: number; regulations_partial: number; regulations_gap: number }
      }>('/analytics/gaps', token),
      dismissGapAlert: (id: string) => apiFetch<{ dismissed: boolean }>(`/analytics/gaps/alerts/${encodeURIComponent(id)}/dismiss`, token, { method: 'POST' }),
      acknowledgeRemediation: () => apiFetch<{ acknowledged: boolean }>('/analytics/gaps/acknowledge-remediation', token, { method: 'POST' }),
      completeGap: (referenceKey: string) => apiFetch<{ completed: boolean }>(`/analytics/gaps/${encodeURIComponent(referenceKey)}/complete`, token, { method: 'POST' }),
      reopenGap: (referenceKey: string) => apiFetch<{ reopened: boolean }>(`/analytics/gaps/${encodeURIComponent(referenceKey)}/reopen`, token, { method: 'POST' }),
      gapsPipeline: () => apiFetch<{ sections: Array<{ section: 'coverage' | 'out_of_date' | 'wording' | 'consistency'; ran_at: string | null; stale_policy_count: number; stale: boolean }>; pending_changes: number; pending_policies: number; last_publish_at: string | null }>('/analytics/gaps/pipeline', token),
      gapsRunState: () => apiFetch<{ sections: Array<{ section: 'coverage' | 'consistency' | 'wording'; total: number; analysed: number; remaining: number; comparing_done?: number; comparing_total?: number }> }>('/analytics/gaps/run-state', token),
      analyseGaps: () => apiFetch<{ analysed_at: string; regulations_total: number; regulations_covered: number; regulations_partial: number; regulations_gap: number }>('/analytics/gaps/analyse', token, { method: 'POST' }),
      analyseGapsStart: () => apiFetch<{ total: number }>('/analytics/gaps/analyse/start', token, { method: 'POST' }),
      analyseGapsBatch: () => apiFetch<{ done: number; analysed: number; total: number; remaining: number }>('/analytics/gaps/analyse/batch', token, { method: 'POST' }),
      pregenerateGaps: () => apiFetch<{ generated: number; remaining: number }>('/analytics/gaps/pregenerate', token, { method: 'POST' }),
      // Policy lint (out-of-date content) — deterministic, zero-AI.
      policyLint: () => apiFetch<{
        scanned: boolean
        scanned_at: string | null
        policies_scanned: number
        policies_with_issues: number
        high_findings: number
        medium_findings: number
        policies: Array<{
          policy_id: string; policy_name: string; score: number; scanned_at: string
          findings: Array<{ signal_key: string; category: string; severity: 'high' | 'medium' | 'low'; label: string; detail: string; superseded_by: string | null; source_urls?: string[]; kind: 'text' | 'structure' | 'review_currency'; count: number; terms: string[]; samples: Array<{ match: string; index: number }>; ignored?: boolean; ignored_scope?: 'policy' | 'tenant' }>
        }>
        // Review dates are reported apart from content problems: one blank field per policy,
        // fixed in one action, so they no longer flag a policy as out of date.
        review_currency?: {
          never_set: number
          overdue: number
          policies: Array<{ policy_id: string; policy_name: string; state: 'never_set' | 'overdue' }>
        }
        // Documents that are not policies (forms, letters, exam papers, charts), and so are
        // exempt from the structure rules.
        non_policy_documents?: Array<{ policy_id: string; policy_name: string; kind: string; kind_label: string }>
      }>('/analytics/policy-lint', token),
      policyLintScan: () => apiFetch<{ scanned: number; with_issues: number }>('/analytics/policy-lint/scan', token, { method: 'POST' }),
      // Cross-policy consistency (Phase 4).
      consistency: () => apiFetch<{
        analysed: boolean
        analysed_at: string | null
        sets: number
        high: number
        conflicts: Array<{
          id: string; key: string; set_type: 'duplicate' | 'topic'; set_label: string
          topic: string; summary: string; severity: 'high' | 'medium' | 'low'; resolution: string
          positions: Array<{ policy_id: string; policy_name: string; statement: string; quote: string }>
          // From the verification pass: whether the correct value is fixed by law (and what
          // it is), or is the service's to choose, plus why this survived verification.
          kind?: 'legal' | 'organisational'
          legal_value?: string
          why?: string
        }>
      }>('/analytics/consistency', token),
      consistencyResolve: (key: string) => apiFetch<{ resolution: string }>('/analytics/consistency/resolve', token, { method: 'POST', body: JSON.stringify({ key }) }),
      readiness: () => apiFetch<{ visible: boolean; overall: number | null; rag: string; band: string; updated_at: string; has_audit: boolean; has_policy: boolean; domains: Array<{ key: string; label: string; score: number | null; rag: string; band: string; audit: number | null; policy: number | null }>; trend: Array<{ period: string; overall: number }> }>('/analytics/readiness', token),
      consistencyStart: () => apiFetch<{ sets: number; duplicate_sets: number; topic_sets: number; to_extract: number }>('/analytics/consistency/scan/start', token, { method: 'POST' }),
      consistencyBatch: (retrySince?: string) => apiFetch<{ extracted: number; remaining: number }>('/analytics/consistency/scan/batch', token, { method: 'POST', ...(retrySince ? { body: JSON.stringify({ retry_since: retrySince }) } : {}) }),
      // The comparison in small saved steps (`fresh` only on the first call of a new run). `mode: 'single'` means the steps table does not exist yet: use consistencyDetect.
      consistencyDetectStep: (fresh: boolean) => apiFetch<{ mode: 'steps'; step: number; total: number; done: boolean; conflicts?: number; sets?: number } | { mode: 'single' }>('/analytics/consistency/detect-step', token, { method: 'POST', body: JSON.stringify({ fresh }) }),
      consistencyDetect: () => apiFetch<{ conflicts: number; sets: number }>('/analytics/consistency/detect', token, { method: 'POST' }),
      consistencyDismiss: (key: string) => apiFetch<{ dismissed: boolean }>('/analytics/consistency/dismiss', token, { method: 'POST', body: JSON.stringify({ key }) }),
      // Policy review matrix (deduped across the four gap sections).
      policyMatrix: () => apiFetch<{ policies: Array<{ policy_id: string; name: string; version: string; status: 'published' | 'draft' | 'pending_manager' | 'pending_external' | 'active'; updated_at: string | null; sources: Array<'coverage' | 'out_of_date' | 'consistency' | 'wording' | 'clarity' | 'testing'>; last_reviewed_at: string | null; next_review_due: string | null; review_overdue: boolean }> }>('/analytics/gaps/matrix', token),
      // "Mark as updated" — hide a policy from a section list until the next scan re-flags it.
      lintResolve: (policyId: string) => apiFetch<{ resolved: boolean }>(`/analytics/policy-lint/${encodeURIComponent(policyId)}/resolve`, token, { method: 'POST' }),
      reviewResolutions: () =>
        apiFetch<{ resolutions: Array<{ policy_id: string; policy_name: string; section: 'out_of_date' | 'wording'; resolved_by: string | null; resolved_at: string }> }>('/analytics/review-resolutions', token),
      lintReopen: (policyId: string) => apiFetch<{ reopened: boolean }>(`/analytics/policy-lint/${encodeURIComponent(policyId)}/reopen`, token, { method: 'POST' }),
      // Ignore a finding the tenant judges wrong. scope 'policy' silences it for this policy,
      // 'tenant' silences the check account-wide. Durable — it never lapses on its own.
      lintIgnore: (policyId: string, signalKey: string, scope: 'policy' | 'tenant' = 'policy', note?: string) =>
        apiFetch<{ ignored: boolean; scope: 'policy' | 'tenant' }>(
          `/analytics/policy-lint/${encodeURIComponent(policyId)}/ignore`, token,
          { method: 'POST', body: JSON.stringify({ signal_key: signalKey, scope, note }) }),
      // still_hidden reports whether a broader ignore is keeping the finding hidden anyway.
      lintUnignore: (policyId: string, signalKey: string, scope: 'policy' | 'tenant' = 'policy') =>
        apiFetch<{ unignored: boolean; scope: 'policy' | 'tenant'; still_hidden: boolean }>(
          `/analytics/policy-lint/${encodeURIComponent(policyId)}/unignore`, token,
          { method: 'POST', body: JSON.stringify({ signal_key: signalKey, scope }) }),
      lintIgnores: () => apiFetch<{ ignores: Array<{ policy_id: string; signal_key: string; note: string | null; ignored_by: string | null; ignored_at: string }> }>(
        '/analytics/policy-lint/ignores', token),
      wordingResolve: (policyId: string) => apiFetch<{ resolved: boolean }>(`/analytics/wording-alignment/${encodeURIComponent(policyId)}/resolve`, token, { method: 'POST' }),
      wordingReopen: (policyId: string) => apiFetch<{ reopened: boolean }>(`/analytics/wording-alignment/${encodeURIComponent(policyId)}/reopen`, token, { method: 'POST' }),
      // Policies due for review + the dashboard "re-review these policies" action.
      policiesDueForReview: () => apiFetch<{ policies: Array<{ policy_id: string; name: string; last_reviewed_at: string; next_review_due: string; days_overdue: number }> }>('/analytics/policies/due-for-review', token),
      reReviewPolicies: (policyIds: string[]) => apiFetch<{ rescanned: number }>('/analytics/policies/re-review', token, { method: 'POST', body: JSON.stringify({ policy_ids: policyIds }) }),
      acknowledgeAnalysis: () => apiFetch<{ acknowledged: boolean }>('/analytics/gaps/acknowledge-analysis', token, { method: 'POST' }),
      detectPolicySection: (policyId: string, anchor: string, opts?: { context?: string; granularity?: 'section' | 'sentence' }) => apiFetch<{ section_text: string; found: boolean; reason?: string | null }>('/analytics/gaps/detect-section', token, { method: 'POST', body: JSON.stringify({ policy_id: policyId, anchor, ...opts }) }),
      /** `view` is the policy this row is for (its id, or 'new:<name>'), and `viewName` its name: the detail comes back for THAT policy only. */
      gapDetail: (referenceKey: string, force = false, view?: { key?: string | null; name?: string | null }) => apiFetch<{
        reference_key:    string
        official_name:    string
        original_status:  'partial' | 'gap'
        effective_status: 'partial' | 'gap' | 'covered'
        authority_basis:  'statutory' | 'advisory'
        source_urls:      string[]
        summary?:         string
        care_home_context?: string
        practical_meaning?: string
        evidence_policy:  { id: string; name: string } | null
        target_policy:    { id: string; name: string } | null
        target_policies?: Array<{ id: string | null; name: string; count: number }>
        suggested_new_policy_title: string | null
        highlight_quotes: string[]
        highlight_placements?: Array<'amend' | 'add_under_heading' | 'new_section'>
        highlight_labels?: string[]
        requirements:     Array<{ requirement: string; status: 'missing' | 'already_covered'; already_covered_in?: string | null; suggested_addition?: string | null; location_quote?: string | null; match_index?: number | null; placement?: 'amend' | 'add_under_heading' | 'new_section' | null; section_title?: string | null; target_policy_id?: string | null; target_policy_name?: string | null }>
        disclaimer:       string
        generated_at:     string
      }>(`/analytics/gaps/${encodeURIComponent(referenceKey)}/detail${(() => { const q = new URLSearchParams(); if (force) q.set('force', '1'); if (view?.key) q.set('view', view.key); if (view?.name) q.set('view_name', view.name); const t = q.toString(); return t ? `?${t}` : '' })()}`, token, { method: 'POST' }),
      gapTrainingModule: (referenceKey: string) => apiFetch<{ module: { id: string; name: string; slug: string } }>(`/analytics/gaps/${encodeURIComponent(referenceKey)}/training-module`, token, { method: 'POST' }),
      gapOnboarding: (referenceKey: string) => apiFetch<{ flow: { id: string; name: string }; already: boolean }>(`/analytics/gaps/${encodeURIComponent(referenceKey)}/onboarding`, token, { method: 'POST' }),
      safAlignment: (referenceKey: string, policyId: string, force = false) => apiFetch<{ statements: Array<{ reference_key: string; name: string; we_statement: string }>; target_policy: { id: string; name: string } | null; alignments: Array<{ focus: string; placement: 'amend' | 'add_under_heading' | 'new_section'; anchor: string; section_title: string; wording: string }>; message: string }>(`/analytics/gaps/${encodeURIComponent(referenceKey)}/saf-alignment`, token, { method: 'POST', body: JSON.stringify({ policy_id: policyId, force }) }),
      // CQC wording alignment as its own analysis (per policy, re-run over the whole library).
      wordingAlignmentStart: () => apiFetch<{ total: number }>('/analytics/wording-alignment/start', token, { method: 'POST' }),
      wordingAlignmentBatch: (retrySince?: string) => apiFetch<{ done: number; analysed: number; total: number; remaining: number; failed?: number }>('/analytics/wording-alignment/batch', token, { method: 'POST', ...(retrySince ? { body: JSON.stringify({ retry_since: retrySince }) } : {}) }),
      wordingAlignment: () => apiFetch<{ policies: Array<{ policy_id: string; policy_name: string; statements: Array<{ reference_key: string; name: string; we_statement: string }>; alignments: Array<{ focus: string; placement: 'amend' | 'add_under_heading' | 'new_section'; anchor: string; section_title: string; wording: string }>; message: string; has_suggestions: boolean }>; analysed: number; total_suggestions: number; analysed_at: string | null }>('/analytics/wording-alignment', token),
      adoptionContext: () => apiFetch<{ enabled: boolean; variables: Array<{ key: string; label: string; value: string }>; role_holders: Array<{ key: string; role: string; candidates: string[] }>; role_names: Record<string, string[]>; show_role_names: boolean; logo_url: string | null; home_name: string; address: string; registered_manager: string; default_approver: string; review_cycle_months: string; version_scheme: string; require_manager_approval: boolean; require_external_approval: boolean; names_v2?: boolean; name_change_needs_approval?: boolean }>('/analytics/gaps/adoption-context', token),
      // Other people named in wording about to be adopted (archived staff always; people never in CareStream too when ai is true, which is one small AI call).
      otherNames: (body: { text: string; ai?: boolean }) => apiFetch<{ found: Array<{ name: string; kind: 'archived' | 'unknown'; job_role: string | null; occurrences: number }>; ai_ran: boolean }>('/analytics/gaps/other-names', token, { method: 'POST', body: JSON.stringify(body) }),
      // Rewrite wording about to be adopted so a named person sits in it naturally. One short AI call; the wording is untouched on any failure.
      weaveName: (body: { text: string; name: string; role: string; policy_name?: string | null; replace_name?: string | null }) => apiFetch<{ text: string }>('/analytics/gaps/weave-name', token, { method: 'POST', body: JSON.stringify(body) }),
      // Coverage suggestion decisions: 'ignored' or 'new_section', so a later
      // analysis stops proposing something already dealt with.
      setCoverageDecision: (referenceKey: string, body: { requirement: string; decision: 'ignored' | 'new_section'; policy_id?: string | null; section_title?: string | null }) =>
        apiFetch<{ decisions: Array<{ requirement: string; decision: string; section_title: string | null; policy_id: string | null; decided_at: string }> }>(`/analytics/gaps/${encodeURIComponent(referenceKey)}/decision`, token, { method: 'POST', body: JSON.stringify(body) }),
      clearCoverageDecision: (referenceKey: string, requirement: string, policyId?: string | null) =>
        apiFetch<{ decisions: Array<{ requirement: string; decision: string; section_title: string | null; policy_id: string | null; decided_at: string }> }>(`/analytics/gaps/${encodeURIComponent(referenceKey)}/decision?requirement=${encodeURIComponent(requirement)}${policyId ? `&policy_id=${encodeURIComponent(policyId)}` : ''}`, token, { method: 'DELETE' }),
      adoptSuggestion: (body: { policy_id: string; reference_key: string; requirement: string; placement: string; old_text: string; new_text: string; section_title?: string }) =>
        apiFetch<{ applied: boolean; pending: number; document_id: string; change_id: string; placed_at_end?: boolean }>('/analytics/gaps/adopt', token, { method: 'POST', body: JSON.stringify(body) }),
      policyDocument: (policyId: string) => apiFetch<{ document: { id: string; policy_id: string; draft_content: string; original_content: string; published_content: string; version: string; published_at: string | null; published_by: string } | null; changes: Array<{ id: string; reference_key: string; requirement: string; placement: string; old_text: string; new_text: string; section_title: string; applied_by: string; applied_at: string; published: boolean; manager_feedback: string; feedback_resolved: boolean }> }>(`/analytics/gaps/policy-document/${encodeURIComponent(policyId)}`, token),
      policyDocumentsSummary: () => apiFetch<{ documents: Array<{ policy_id: string; pending: number; version: string; published_at: string | null; approval_status: string; external_name: string; external_sent_at: string | null }> }>('/analytics/gaps/policy-documents-summary', token),
      policyApprovalsOverview: () => apiFetch<{ documents: Array<{ policy_id: string; name: string; version: string; approval_status: string; published_at: string | null; updated_at: string | null; pending: number; external_name: string; content_propagated: boolean; trail: Array<{ stage: string; decision: string; approver_name: string; created_at: string; comment: string }> }>; summary: { total: number; published: number; in_progress: number }; health: { policies_total: number; coverage_score: number | null; regs_total: number; regs_covered: number; regs_partial: number; regs_gap: number; review_tracked: number; review_due: number } }>('/analytics/gaps/approvals-overview', token),
      safCoverage: () => apiFetch<{ key_questions: Array<{ q: string; label: string; score: number | null; covered: number; partial: number; gap: number; statements: Array<{ number: number; reference_key: string; name: string; we_statement: string; status: 'covered' | 'partial' | 'gap' | 'not_assessed'; covered: number; partial: number; gap: number; not_assessed: number; assessed: number; score: number | null; expectation_cues: string[]; expected_policies: string[]; regulations: Array<{ reference_key: string; official_name: string; status: string }> }> }>; summary: { statements: number; covered: number; partial: number; gap: number; score: number | null } }>('/analytics/gaps/saf-coverage', token),
      revertPolicyChange: (changeId: string) => apiFetch<{ pending: number }>(`/analytics/gaps/policy-change/${encodeURIComponent(changeId)}/revert`, token, { method: 'POST' }),
      removePolicyChangeWording: (changeId: string) => apiFetch<{ pending: number }>(`/analytics/gaps/policy-change/${encodeURIComponent(changeId)}`, token, { method: 'PATCH', body: JSON.stringify({ remove: true }) }),
      editPolicyChange: (changeId: string, newText: string, sectionTitle?: string) => apiFetch<{ pending: number }>(`/analytics/gaps/policy-change/${encodeURIComponent(changeId)}`, token, { method: 'PATCH', body: JSON.stringify({ new_text: newText, section_title: sectionTitle }) }),
      publishPolicyDocument: (policyId: string) => apiFetch<{ version: string; published: number; reindexed: boolean }>(`/analytics/gaps/policy-document/${encodeURIComponent(policyId)}/publish`, token, { method: 'POST' }),
      repropagatePolicyDocument: (policyId: string) => apiFetch<{ ok: boolean }>(`/analytics/gaps/policy-document/${encodeURIComponent(policyId)}/repropagate`, token, { method: 'POST' }),
      policyApprovals: (policyId: string) => apiFetch<{ status: string; external_name: string; external_email: string; external_token: string | null; external_sent_at: string | null; stage_since: string | null; link_expired: boolean; default_external_name: string; default_external_email: string; approvals: Array<{ id: string; stage: string; decision: string; approver_name: string; approver_email: string; comment: string; created_at: string }> }>(`/analytics/gaps/policy-approvals/${encodeURIComponent(policyId)}`, token),
      remindApproval: (policyId: string) => apiFetch<{ reminded: boolean }>(`/analytics/gaps/policy-document/${encodeURIComponent(policyId)}/remind`, token, { method: 'POST' }),
      policyVersions: (policyId: string) => apiFetch<{ versions: Array<{ id: string; version: string; change_count: number; published_by: string; published_at: string }> }>(`/analytics/gaps/policy-document/${encodeURIComponent(policyId)}/versions`, token),
      policyVersion: (versionId: string) => apiFetch<{ version: string; content: string; published_by: string; published_at: string }>(`/analytics/gaps/policy-version/${encodeURIComponent(versionId)}`, token),
      submitPolicyForApproval: (policyId: string) => apiFetch<{ status: string; version?: string; token?: string }>(`/analytics/gaps/policy-document/${encodeURIComponent(policyId)}/submit`, token, { method: 'POST' }),
      managerApprovePolicy: (policyId: string) => apiFetch<{ status: string; version?: string; token?: string }>(`/analytics/gaps/policy-document/${encodeURIComponent(policyId)}/manager-approve`, token, { method: 'POST' }),
      rejectPolicy: (policyId: string, comment: string) => apiFetch<{ status: string }>(`/analytics/gaps/policy-document/${encodeURIComponent(policyId)}/reject`, token, { method: 'POST', body: JSON.stringify({ comment }) }),
      setExternalReviewer: (policyId: string, name: string, email: string) => apiFetch<{ token: string }>(`/analytics/gaps/policy-document/${encodeURIComponent(policyId)}/external-recipient`, token, { method: 'POST', body: JSON.stringify({ name, email }) }),
      revokeExternalLink: (policyId: string) => apiFetch<{ revoked: boolean }>(`/analytics/gaps/policy-document/${encodeURIComponent(policyId)}/external-revoke`, token, { method: 'POST' }),
      reissueExternalLink: (policyId: string) => apiFetch<{ token: string }>(`/analytics/gaps/policy-document/${encodeURIComponent(policyId)}/external-reissue`, token, { method: 'POST' }),
      engagement: () => apiFetch<{
        wau: { active: number; total_staff: number; pct: number | null }
        logged_in_7d: number
        trend: Array<{ week_start: string; active: number; pct: number; channels: { chat: number; whatsapp: number; email: number; voice: number } }>
        channels: { chat: number; whatsapp: number; email: number; voice: number; total: number; hub_pct: number | null }
      }>('/analytics/engagement', token),
      effectiveness: () => apiFetch<{
        headline: { gaps_put_right: number; open_gaps: number; resolution_rate: number | null; engaged_pct: number | null; resolved_30d: number }
        loop: { learn: number; retry: number; resolved_7d: number; resolved_30d: number; trend: Array<{ week_start: string; resolved: number }> }
        mastery: { assigned: number; completed: number; completion_pct: number | null; avg_assessment_score: number | null; answers: number }
        reaction: { responses: number; avg_confidence_pct: number | null; avg_usefulness_pct: number | null }
        cqc: { evaluated: number; retried: number; avg_first_score: number | null; avg_latest_score: number | null; avg_improvement: number | null }
        language: { second_lang_users: number; with: { staff: number; completion_pct: number | null; avg_score: number | null }; without: { staff: number; completion_pct: number | null; avg_score: number | null } }
      }>('/analytics/effectiveness', token),
      trainingImpact: () => apiFetch<{
        audits: Array<{
          template_id: string; name: string; runs: number
          modules: Array<{ id: string; name: string }>
          timeline: Array<{ month: string; audit_score: number | null; completion_pct: number | null }>
          first_score: number | null; latest_score: number | null; score_change: number | null; current_completion_pct: number | null
        }>
      }>('/analytics/training-impact', token),
      languageSwitches: () => apiFetch<{
        summary: { total_switches: number; staff_count: number; set_count: number; days: number }
        by_area: Array<{ area: string; label: string; count: number }>
        by_language: Array<{ lang: string; lang_name: string; count: number; staff_count: number }>
        by_set: Array<{ area: string; area_label: string; set_name: string; switch_count: number; staff_count: number; last_at: string }>
        by_staff: Array<{ user_id: string; name: string; job_role: string | null; total: number; languages: string[]; sets: Array<{ area: string; set_name: string; count: number; last_at: string }> }>
      }>('/analytics/language-switches', token),
    },
  }
}

/** A question we must ask so a bought policy stops assuming. */
export interface IntakeQuestion {
  key: string
  label: string
  type: 'text' | 'yesno' | 'longtext'
  help?: string
  prevents: string
}

/** What this service has told us, and what it has not. */
export interface TenantIntake {
  questions: IntakeQuestion[]
  answers: Record<string, string>
  answered: number
  missing: number
  outstanding: IntakeQuestion[]
  regulations_not_yet_derived: string[]
}

export type FreeTourState = { track: 'audits' | 'training' | 'policies' | null; tours: Record<string, { started_at?: string; finished_at?: string }>; auto_opened: boolean; is_new: boolean }
export type AuditBoardState = 'done' | 'in_progress' | 'overdue' | 'due' | 'missed' | 'not_done' | 'none'
export type AuditBoardData = {
  month: string; months: string[]
  rows: Array<{ template_id: string; name: string; frequency: string; source: 'scheduled' | 'added' | 'both'; cells: Record<string, { state: AuditBoardState; done: number; open: number }> }>
  entries: Array<{ date: string; template_id: string; name: string; status: 'done' | 'overdue' | 'due' | 'in_progress' | 'missed'; assignee: string | null; assignment_id: string | null; run_id: string | null }>
  counts: { overdue: number; due_this_month: number; done_this_month: number }
}
