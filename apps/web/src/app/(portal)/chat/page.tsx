'use client'

// §7 / §14.8 — Staff chat interface.
// WhatsApp-style conversational UI — mobile-responsive, WCAG 2.1 AA.
// Two-panel desktop layout: left (session list) + right (active chat).
// Features: suggested queries, typing indicator, collapsible citations,
//           language chip for non-English responses, localStorage session history.

import { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { AuditsView } from '@/components/hub/audits-view'
import { AnnualTrainingView, TakeModule, CertView } from '@/components/hub/annual-training-view'
import { ProgrammesView } from '@/components/hub/programmes-view'
import { CqcView } from '@/components/hub/cqc-view'
import { AllocationOverlay } from '@/components/hub/allocation-overlay'
import { PoliciesView } from '@/components/hub/policies-view'
import { AuditApprovalsView } from '@/components/hub/audit-approvals-view'
import { MyIncentivesView, incentivesMineKey } from '@/components/hub/my-incentives-view'
import { IncentiveApprovalsView, incentiveQueueKey } from '@/components/hub/incentive-approvals-view'
import { createIncentivesClient } from '@/lib/incentives-api'
import { useCachedQuery } from '@/lib/use-cached-query'
import { F2FAdminView } from '@/components/hub/f2f-admin-view'
import { usePlanFeatures } from '@/lib/use-plan-features'
import { TrainingRatingCard } from '@/components/hub/training-rating-card'
import { ProgressView } from '@/components/hub/progress-view'
import { MyActionsView } from '@/components/hub/my-actions-view'
import { SuggestTranslation } from '@/components/hub/suggest-translation'
import { SupervisionsHubView } from '@/components/hub/supervisions-view'
import { ChatPhotoRow } from '@/components/hub/resident-photos-panel'
import { ChatVideoRow, MessagesFromFamilyButton } from '@/components/hub/resident-videos-panel'
import type { HubVideo } from '@/lib/residents-api'
import { createResidentsClient } from '@/lib/residents-api'
import { DisplaySettings } from '@/components/hub/display-settings'
import { YourPicture } from '@/components/hub/my-photo'
import Link from 'next/link'
import { myNotifications } from '@/lib/notifications-client'
import { MySignature } from '@/components/hub/my-signature'
import { MyNotificationsView } from '@/components/hub/views/my-notifications-view'
import { NotificationDetailView } from '@/components/hub/views/notification-detail-view'
import { MyLettersView } from '@/components/hub/views/my-letters-view'
import { myLetters } from '@/lib/letters-client'
import { MyHolidaysView } from '@/components/hub/views/my-holidays-view'
import { HolidayRequestsView } from '@/components/hub/views/holiday-requests-view'
import { useHolidayMeta } from '@/lib/holiday-client'
import { createApiClient, apiAssetUrl, type Citation } from '@/lib/api-client'
import { persistentCache, hubKey, wasHardReload } from '@/lib/page-cache'

// useLayoutEffect runs before the browser paints; on the server it no-ops (and
// would warn), so fall back to useEffect there. Used to hydrate the sidebar from
// localStorage before first paint so cached values never flash empty.
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect
import { Spinner } from '@/components/ui/spinner'
import { Bell, ArrowLeft, BookOpen, Bookmark, BookmarkCheck, Brain, CalendarDays, ChevronDown, ChevronUp, CheckCircle2, ClipboardCheck, FileText, Globe, GraduationCap, Heart, Lightbulb, LifeBuoy, ListChecks, Menu, MessageSquare, Mic, MicOff, Plus, RefreshCw, Send, ShieldCheck, Sparkles, Square, ThumbsDown, ThumbsUp, Trash2, TrendingUp, Users, Volume2, X, XCircle, Award, AlertTriangle, Circle, Clock } from 'lucide-react'
import { useSpeech } from '@/hooks/useSpeech'
import { bcp47 } from '@/lib/locale'

// ─── Types ────────────────────────────────────────────────────────────────────

interface ChatMessage {
  id:                  string
  role:                'user' | 'assistant'
  content:             string
  timestamp?:          string   // ISO — set on send for user, on response for assistant
  citations?:          Citation[]
  seedSources?:        { name: string }[]           // CareStream platform guidance that grounded the answer
  manualSources?:      { name: string }[]           // the home's own manually-added knowledge that grounded the answer
  referenceSources?:   { name: string; url?: string }[]  // external regulations the policies quote
  language?:           string
  loading?:            boolean
  suggestedQuestions?: string[]
  queryId?:            string | null
  photos?:             Array<{ id: string; caption: string | null; people_note: string | null; url: string }>   // "This is me": approved photos shown under the answer
  videos?:             HubVideo[]   // "This is me": approved video messages shown under the answer
  // Language-switch support: the language this answer was generated in, plus a
  // cache of translated versions keyed by language code, so the toggle can flip
  // the displayed answer between the staff member's first and second language.
  genLang?:            string
  htmlByLang?:         Record<string, string>
}

interface StoredSession {
  id:         string
  title:      string
  category:   DocumentCategory
  messages:   ChatMessage[]
  updatedAt:  string  // ISO
}

type DocumentCategory = 'internal_policy' | 'staff_handbook' | 'training_module' | 'cqc_report' | 'audit_report' | 'business_continuity' | 'resident'

// ─── Constants ────────────────────────────────────────────────────────────────

const LANG_NAMES: Record<string, string> = {
  spa: 'Spanish',    pol: 'Polish',     ron: 'Romanian',
  fra: 'French',     deu: 'German',     por: 'Portuguese',
  hin: 'Hindi',      tgl: 'Tagalog',    yor: 'Yoruba',
  ben: 'Bengali',    urd: 'Urdu',       zho: 'Chinese',
  ara: 'Arabic',     ita: 'Italian',    lit: 'Lithuanian',
  lav: 'Latvian',    bul: 'Bulgarian',  ces: 'Czech',
  slk: 'Slovak',     hun: 'Hungarian',
  mal: 'Malayalam',  sna: 'Shona',
  mfe: 'Mauritian Creole', hat: 'Haitian Creole', crs: 'Seychellois Creole',
  kea: 'Cape Verdean Creole', jam: 'Jamaican Patois', gcf: 'Antillean Creole',
  pcm: 'Nigerian Pidgin',
}

const SUGGESTED: Record<DocumentCategory, string[]> = {
  internal_policy: [
    'What is our falls prevention policy?',
    'How should I report a medication error?',
    'What are our infection control procedures?',
  ],
  staff_handbook: [
    'What are my annual leave entitlements?',
    'What is the process for reporting absence?',
    'What are the disciplinary procedures?',
  ],
  training_module: [
    'Can you explain the key principles of safeguarding adults?',
    'What do I need to know about the Mental Capacity Act?',
    'What are the main infection prevention and control measures?',
  ],
  cqc_report: [
    'What were the key findings from our last CQC inspection?',
    'Do we have any gaps against the CQC Safe key question?',
    'Help me draft a factual accuracy challenge for an incorrect inspector finding.',
  ],
  audit_report: [
    'What actions are outstanding from our most recent audits?',
    'Are there any recurring issues across our monthly audits?',
    'Which areas have the most recommendations and what should we prioritise?',
  ],
  resident: [
    'Who enjoys music, and what kind do they like?',
    'What helps residents who get anxious or upset?',
    'Who likes gardening or being outdoors?',
  ],
  business_continuity: [
    'What should I do if we have a serious staff shortage during a shift?',
    'Who do I contact if we have a power or IT outage?',
    'What is the procedure if we need to evacuate the building?',
  ],
}

function formatMsgTime(iso: string) {
  const d = new Date(iso)
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) +
    ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

function sessionRef(id: string): string {
  return 'REF-' + id.replace(/-/g, '').slice(0, 6).toUpperCase()
}

const RETURN_LABEL: Record<'induction' | 'training' | 'followup' | 'annual' | 'audits', string> = {
  induction: 'My Induction', training: 'My Training', followup: 'Follow-up', annual: 'Annual Training', audits: 'Audits',
}

const CATEGORY_LABELS: Record<DocumentCategory, { title: string; subtitle: string }> = {
  internal_policy: { title: 'Policies & Procedures', subtitle: 'Care, clinical & operational policies' },
  staff_handbook:  { title: 'Staff Handbook',         subtitle: 'HR, employment & staff guidance' },
  training_module: { title: 'Training & Learning',    subtitle: 'Training modules & care sector knowledge' },
  cqc_report:      { title: 'CQC Compliance',         subtitle: 'Inspection readiness & regulatory compliance' },
  audit_report:         { title: 'Auditing',               subtitle: 'Ask about audit findings & AI recommendations' },
  business_continuity:  { title: 'Business Continuity',    subtitle: 'Emergency procedures & contingency plans' },
  resident:             { title: 'This is me',             subtitle: 'Ask about the people you support' },
}

const MAX_SESSIONS = 50
const STORAGE_KEY  = 'cs_chat_sessions'

// ─── Session storage helpers ──────────────────────────────────────────────────

function loadSessions(userId: string): StoredSession[] {
  try {
    const raw = localStorage.getItem(`${STORAGE_KEY}_${userId}`)
    return raw ? (JSON.parse(raw) as StoredSession[]) : []
  } catch {
    return []
  }
}

function saveSessions(userId: string, sessions: StoredSession[]) {
  try {
    localStorage.setItem(`${STORAGE_KEY}_${userId}`, JSON.stringify(sessions))
  } catch {
    // localStorage quota — silently ignore
  }
}

function upsertSession(
  userId:    string,
  sessions:  StoredSession[],
  session:   StoredSession,
): StoredSession[] {
  const filtered = sessions.filter(s => s.id !== session.id)
  const updated  = [session, ...filtered].slice(0, MAX_SESSIONS)
  saveSessions(userId, updated)
  return updated
}

// Group sessions into Today / Yesterday / Previous 7 days / Older
function groupSessions(sessions: StoredSession[]): { label: string; items: StoredSession[] }[] {
  const now      = new Date()
  const today    = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const yesterday = today - 86_400_000
  const week      = today - 6 * 86_400_000

  const groups: Record<string, StoredSession[]> = {
    Today:             [],
    Yesterday:         [],
    'Previous 7 days': [],
    Older:             [],
  }

  for (const s of sessions) {
    const t = new Date(s.updatedAt).getTime()
    if (t >= today)       groups['Today'].push(s)
    else if (t >= yesterday) groups['Yesterday'].push(s)
    else if (t >= week)   groups['Previous 7 days'].push(s)
    else                  groups['Older'].push(s)
  }

  return Object.entries(groups)
    .filter(([, items]) => items.length > 0)
    .map(([label, items]) => ({ label, items }))
}

// ─── Policy reader (induction + saved policies) ───────────────────────────────
// Shows the full policy text (translated into the staff member's first language
// when their comms toggle is on) and tracks how long and how far they read.

function PolicyViewer({ token, policyId, stepId, enrollmentId, onClose, onMarkedRead, onTalk, lang }: {
  token:         string
  policyId:      string
  stepId?:       string
  enrollmentId?: string
  onClose:       () => void
  onMarkedRead?: () => Promise<void> | void
  onTalk?:       (policyId: string, title: string) => void
  lang?:         '2'
}) {
  type PolicyData = { title: string; content: string; lang: string; html?: boolean; processing?: boolean; translation_pending?: boolean }
  const { data: pvSession } = useSession()
  const pvKey = hubKey(`policy-${policyId}-${lang ?? '1'}`, pvSession?.user?.email ?? 'guest')
  const pvCached = persistentCache.get<PolicyData>(pvKey)
  const [data,     setData]     = useState<PolicyData | null>(pvCached ?? null)
  const [loading,  setLoading]  = useState(!pvCached)
  const [saved,    setSaved]    = useState(false)
  const [busy,     setBusy]     = useState(false)
  const [scrollPct, setScrollPct] = useState(0)
  const scrollRef    = useRef<HTMLDivElement>(null)
  const secondsRef   = useRef(0)
  const maxScrollRef = useRef(0)
  const finishedRef  = useRef(false)

  useEffect(() => {
    let active = true
    createApiClient(token).me.policy(policyId, lang)
      .then(d => { if (active) { setData(d); if (!(d as any).processing && !(d as any).translation_pending) persistentCache.set(pvKey, d) } })
      .catch(() => {})
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [policyId, token, lang, pvKey])

  // Accumulate active reading time (paused when the tab is hidden).
  useEffect(() => {
    const iv = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') secondsRef.current += 1
    }, 1000)
    return () => clearInterval(iv)
  }, [])

  function handleScroll() {
    const el = scrollRef.current
    if (!el) return
    const pct = el.scrollHeight <= el.clientHeight ? 100 : Math.min(100, Math.round(((el.scrollTop + el.clientHeight) / el.scrollHeight) * 100))
    if (pct > maxScrollRef.current) { maxScrollRef.current = pct; setScrollPct(pct) }
  }

  // If the whole policy fits on screen without scrolling, count it as fully seen.
  useEffect(() => {
    if (!loading && data) {
      const el = scrollRef.current
      if (el && el.scrollHeight <= el.clientHeight + 4) { maxScrollRef.current = 100; setScrollPct(100) }
    }
  }, [loading, data])

  function record(marked: boolean) {
    if (finishedRef.current) return
    finishedRef.current = true
    createApiClient(token).me.recordRead({
      policy_id: policyId, step_id: stepId, enrollment_id: enrollmentId,
      seconds_spent: secondsRef.current, max_scroll_pct: maxScrollRef.current,
      reached_end: maxScrollRef.current >= 98, marked_read: marked, lang: data?.lang ?? 'eng',
    }).catch(() => {})
  }

  async function markRead() {
    setBusy(true)
    record(true)
    try { if (onMarkedRead) await onMarkedRead() } finally { onClose() }
  }
  function closeViewer() { record(false); onClose() }
  function talkAbout() { record(false); onTalk?.(policyId, data?.title ?? 'this policy') }

  async function toggleSave() {
    if (saved) return
    setSaved(true)
    try { await createApiClient(token).me.savePolicy(policyId) } catch { setSaved(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={closeViewer}>
      <div className="flex h-[85vh] w-full max-w-3xl flex-col rounded-xl bg-white shadow-xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3">
          <div className="min-w-0">
            <p className="truncate font-semibold text-neutral-dark">{data?.title ?? 'Policy'}</p>
            {data && data.lang !== 'eng' && <p className="flex items-center gap-1 text-xs text-teal"><Globe size={11} /> Shown in your language</p>}
            {data?.translation_pending && <p className="text-xs text-amber-600">Still translating — showing English for now</p>}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button onClick={toggleSave} title="Save to read later" className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium ${saved ? 'text-teal' : 'text-neutral-mid hover:bg-neutral-light'}`}>
              {saved ? <BookmarkCheck size={14} /> : <Bookmark size={14} />} {saved ? 'Saved' : 'Save'}
            </button>
            <button onClick={closeViewer} className="rounded p-1 text-neutral-mid hover:bg-neutral-light"><X size={18} /></button>
          </div>
        </div>
        <div ref={scrollRef} onScroll={handleScroll} className="flex-1 overflow-y-auto px-6 py-5">
          {loading
            ? <div className="flex flex-col items-center gap-3 py-10"><Spinner /><p className="text-xs text-neutral-mid">Preparing the policy…</p></div>
            : data?.content
              ? (data.html
                  ? <div className="policy-content" dangerouslySetInnerHTML={{ __html: data.content }} />
                  : <div className="whitespace-pre-wrap text-sm leading-relaxed text-neutral-dark">{data.content}</div>)
              : data?.processing
                ? <p className="text-sm text-neutral-mid">This policy is still being processed — please try again shortly.</p>
                : <p className="text-sm text-neutral-mid">The policy text isn’t available to display.</p>}
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-5 py-3">
          <div className="flex items-center gap-2 text-xs text-neutral-mid">
            <div className="h-1.5 w-24 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-teal transition-all" style={{ width: `${scrollPct}%` }} /></div>
            {scrollPct}% read
          </div>
          <div className="flex items-center gap-2">
            {onTalk && (
              <button onClick={talkAbout} disabled={loading} className="flex items-center gap-1.5 rounded-lg border border-teal px-3 py-2 text-sm font-medium text-teal hover:bg-teal-light/40 disabled:opacity-50">
                <MessageSquare size={14} /> Talk to this Policy
              </button>
            )}
            <button onClick={markRead} disabled={busy || loading} className="rounded-lg bg-teal px-4 py-2 text-sm font-medium text-white hover:bg-teal/90 disabled:opacity-50">
              {busy ? 'Saving…' : (stepId ? 'Mark as read' : 'Done')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

// Sidebar notification badge — colour passed per nav item.
function NavBadge({ count, className }: { count: number; className: string }) {
  return (
    <span className={`ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[10px] font-bold text-white ${className}`}>
      {count > 99 ? '99+' : count}
    </span>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ChatPage() {
  return <Suspense fallback={null}><ChatPageInner /></Suspense>
}

function ChatPageInner() {
  const { data: session }                              = useSession()
  const userId                                         = session?.user?.email ?? 'guest'

  const [library, setLibrary] = useState<null | 'policies' | 'chats'>(null)
  const [view,     setView]                            = useState<'chat' | 'induction' | 'training' | 'followup' | 'audits' | 'annual' | 'diplomas' | 'cqc' | 'progress' | 'f2f' | 'supervisions' | 'policies' | 'audit-approvals' | 'actions' | 'my-incentives' | 'incentive-approvals' | 'notifications' | 'my-holidays' | 'holiday-requests' | 'my-letters'>('chat')
  const [noteId, setNoteId] = useState<string | null>(null)
  const [letterId, setLetterId] = useState<string | null>(null)
  const [lettersMeta, setLettersMeta] = useState<{ enabled: boolean; unread: number }>({ enabled: false, unread: 0 })   // My letters shows only for people who have been sent a letter
  const [policyApprovals, setPolicyApprovals]          = useState<{ is_manager: boolean; count: number }>({ is_manager: false, count: 0 })
  const [dueReviewCount, setDueReviewCount]            = useState(0)   // policies past their review date (admins)
  const [auditApprovals, setAuditApprovals]            = useState<{ is_manager: boolean; count: number }>({ is_manager: false, count: 0 })
  // Remembered from the last load so the Supervisions item shows immediately on
  // reload instead of popping in once /billing/summary resolves. Revalidated below.
  const [superCached, setSuperCached]                  = useState(false)
  const isAdmin                                        = (session?.user as any)?.role === 'admin'
  const { features: planFeatures }                     = usePlanFeatures()
  // F2F is a Professional/Enterprise feature — hide the hub admin tab otherwise.
  const canF2F                                         = isAdmin && (planFeatures == null || planFeatures.has_face_to_face)
  // Supervisions & appraisals is an Enterprise feature — staff see their own.
  // Until the plan loads, fall back to the cached flag so the nav item is stable.
  const canSupervisions                                = planFeatures ? (planFeatures as any).has_supervisions === true || planFeatures.has_workforce_compliance === true : superCached
  // Training-only tenants: Annual Training + Follow-up are their working areas; the
  // rest of the hub stays visible but greyed out (locked) so they can see the full
  // product without being able to open sections that don't apply to their package.
  const trainingOnly                                   = (session?.user as any)?.tier === 'training_only'
  // Free accounts: the hub is for audits (Staff + Audits members); everything else is a paid plan.
  const freeTier                                       = (session?.user as any)?.tier === 'free'
  const hubLocked                                      = (v: string) => (trainingOnly && v !== 'annual' && v !== 'followup') || (freeTier && v !== 'audits' && v !== 'audit-approvals')
  const lockedCls                                      = 'cursor-not-allowed opacity-40'
  const LOCKED_TITLE                                   = freeTier ? 'Part of the paid plans' : 'Not included in your training package'
  // Admins + "Staff + Audits" members can see the hub Audits section.
  const canAudit                                       = isAdmin || (session?.user as any)?.auditAccess === true
  // CPD assessor: locked-down hub showing only Annual Training + Follow-up.
  const isReviewer                                     = (session?.user as any)?.isReviewer === true
  const [category, setCategory]                        = useState<DocumentCategory | null>(null)
  // Reviewers and training-only users land straight on Annual Training.
  useEffect(() => { if (isReviewer || trainingOnly) setView(v => (v === 'chat' ? 'annual' : v)) }, [isReviewer, trainingOnly])
  useEffect(() => { if (freeTier) setView(v => (v === 'chat' ? 'audits' : v)) }, [freeTier])
  const [sessionId, setSessionId]                      = useState<string>(() => crypto.randomUUID())
  const [sessions, setSessions]                        = useState<StoredSession[]>([])
  const [messages, setMessages]                        = useState<ChatMessage[]>([])
  const [input, setInput]                              = useState('')
  const [sending, setSending]                          = useState(false)
  const [navOpen, setNavOpen]                          = useState(false)  // mobile: in-chat sidebar drawer

  const [expandedCitations, setExpandedCitations]      = useState<Set<string>>(new Set())
  const [fullPolicyRequestedIds, setFullPolicyRequestedIds] = useState<Set<string>>(new Set())
  const [confirmDeleteId, setConfirmDeleteId]          = useState<string | null>(null)
  const [msgFeedback,  setMsgFeedback]                  = useState<Record<string, 'positive' | 'negative'>>({})
  const [replyLang,    setReplyLang]                    = useState<string>('')   // '' = auto-detect
  const [firstLang,    setFirstLang]                    = useState<string>('eng') // the staff member's own language (from their profile)
  // If the admin enabled per-set language switching, the name of their second language
  // (else null) — passed to the hub views to offer a "Read in <language>" switch.
  const [secondLang,   setSecondLang]                   = useState<{ name: string; code: string } | null>(null)
  const [localizedStarters, setLocalizedStarters]       = useState<Partial<Record<DocumentCategory, string[]>>>({})
  // Which document categories the tenant actually has live documents in, so the
  // "new chat" topic tiles can grey out ones with nothing uploaded. null = not yet loaded.
  const [availableCats, setAvailableCats]               = useState<string[] | null>(null)
  const [hasResidents,  setHasResidents]                = useState(false)
  // Per-conversation second-language switch: while on, chat answers (and any policy
  // the staff opens from a citation) come back in their 2nd language. Resets to their
  // first language whenever they start a new chat/discussion.
  const [chatSecond,   setChatSecond]                   = useState(false)
  const [switchingLang, setSwitchingLang]               = useState(false)  // re-translating the visible answers
  const startersFetched = useRef<Set<string>>(new Set())
  const [langList,     setLangList]                     = useState<{ code: string; name: string }[]>([])
  // Voice: dictate in the chosen reply language, else the staff member's own language.
  const { supported: speechSupported, state: speechState, start: startSpeech, stop: stopSpeech } =
    useSpeech((text) => setInput(prev => (prev.trim() ? prev + ' ' + text : text)), bcp47(replyLang || firstLang))
  const [unreadNotes, setUnreadNotes] = useState(0)
  const holidayMeta = useHolidayMeta().meta   // holiday tracking pilot (CS-1001 only): the items below appear only when it is on
  const [navCounts,    setNavCounts]                    = useState<{ induction: number; training: number; cqc: number; followup: number; annual: number; audits: number; actions: number; programmes: number }>({ induction: 0, training: 0, cqc: 0, followup: 0, annual: 0, audits: 0, actions: 0, programmes: 0 })
  const [savedPolicies, setSavedPolicies]               = useState<Array<{ policy_id: string; title: string }>>([])
  const [sidebarPolicy, setSidebarPolicy]               = useState<string | null>(null)
  const [pinnedPolicy,  setPinnedPolicy]                = useState<{ id: string; title: string } | null>(null)
  const [returnTo,      setReturnTo]                    = useState<'induction' | 'training' | 'followup' | 'annual' | 'audits' | null>(null)
  const [policyQuestions, setPolicyQuestions]           = useState<string[] | null>(null)
  const bottomRef          = useRef<HTMLDivElement>(null)
  const chatScrollRef      = useRef<HTMLDivElement>(null)
  // Whether the user is currently pinned to the bottom of the chat, tracked on
  // scroll so it reflects their position *before* content changes (e.g. when the
  // language toggle re-renders answers in place). Starts true (empty chat).
  const atBottomRef        = useRef(true)
  const prevMsgCountRef    = useRef(0)
  const inputRef           = useRef<HTMLInputElement>(null)
  const suppressAutoSaveRef = useRef(false)

  // Load sessions from localStorage once userId is known
  useEffect(() => {
    if (userId !== 'guest') {
      setSessions(loadSessions(userId))
      try { const v = localStorage.getItem(`cs_reply_lang_${userId}`); if (v) setReplyLang(v) } catch { /* ignore */ }
    }
  }, [userId])

  // Close the mobile sidebar drawer when the user navigates (picks a chat / view).
  useEffect(() => { setNavOpen(false) }, [sessionId, view])

  // A new chat/discussion always starts in the staff member's first language, and
  // opens pinned to the latest message.
  useEffect(() => { setChatSecond(false); atBottomRef.current = true; prevMsgCountRef.current = 0 }, [sessionId])

  // Honour ?view=induction|training (e.g. links from My Progress)
  // Deep links + top-nav (e.g. /chat?view=cqc) open that section — reactive to the
  // query so it works even when already on /chat (query-only navigation).
  const searchParams = useSearchParams()
  useEffect(() => {
    const v = searchParams.get('view')
    if (v === 'supervisions' || v === 'f2f' || v === 'induction' || v === 'training' || v === 'annual' || v === 'diplomas' || v === 'followup' || v === 'audits' || v === 'cqc' || v === 'progress' || v === 'policies' || v === 'audit-approvals' || v === 'actions' || v === 'my-incentives' || v === 'incentive-approvals') {
      if (!hubLocked(v)) setView(v)
    }
    if (v === 'my-letters') { setView('my-letters'); setLetterId(searchParams.get('id')) }
    if (v === 'notifications' || v === 'my-holidays' || v === 'holiday-requests') { setView(v); setNoteId(v === 'notifications' ? searchParams.get('id') : null) }
  }, [searchParams]) // eslint-disable-line react-hooks/exhaustive-deps

  // Care manager: policies awaiting their approval (drives the Policies sidebar item).
  // Fetched once per session load (not on every view switch) and cached, so the
  // Policies item stays put instead of disappearing and reloading as you navigate.
  // Re-run explicitly (via onChange) after an approval so the badge stays accurate.
  const refreshPolicyApprovals = useCallback(() => {
    if (!session?.accessToken) return
    createApiClient(session.accessToken).me.policyApprovals()
      .then(r => { const v = { is_manager: r.is_manager, count: r.policies.length }; setPolicyApprovals(v); try { localStorage.setItem(`cs_polappr_${userId}`, JSON.stringify(v)) } catch { /* ignore */ } }).catch(() => {})
  }, [session?.accessToken, userId])
  useEffect(() => { refreshPolicyApprovals() }, [refreshPolicyApprovals])
  // Notifications from the administrator: the number not yet read, on the sidebar item.
  useEffect(() => {
    if (!session?.accessToken) return
    let live = true
    myNotifications.unread(session.accessToken).then(r => { if (live) setUnreadNotes(r.count ?? 0) }).catch(() => undefined)
    return () => { live = false }
  }, [session?.accessToken, view, noteId])
  // Letters shared in my hub: whether to show the menu item, and the unread count for its badge (refreshed as I move around, and after reading one).
  const refreshLetters = useCallback(() => {
    if (!session?.accessToken) return
    myLetters.meta(session.accessToken).then(r => setLettersMeta({ enabled: !!r.enabled, unread: r.unread ?? 0 })).catch(() => undefined)
  }, [session?.accessToken])
  useEffect(() => { refreshLetters() }, [refreshLetters, view, letterId])

  // Policies past their review date drive the Policies badge too (admins only; silently 0 otherwise).
  const refreshDueReview = useCallback(() => {
    if (!session?.accessToken) return
    createApiClient(session.accessToken).analytics.policiesDueForReview()
      .then(r => { const c = (r?.policies ?? []).length; setDueReviewCount(c); try { localStorage.setItem(`cs_duereview_${userId}`, String(c)) } catch { /* ignore */ } }).catch(() => {})
  }, [session?.accessToken, userId])
  useEffect(() => { refreshDueReview() }, [refreshDueReview])
  const refreshPolicyStuff = useCallback(() => { refreshPolicyApprovals(); refreshDueReview() }, [refreshPolicyApprovals, refreshDueReview])

  // Admins: family answers, photos and video messages waiting for approval (badge on This is me). Checked on load and every minute
  // while the hub is open, so a new video from a family member shows up without a refresh.
  const [residentWaiting, setResidentWaiting] = useState(0)
  useEffect(() => {
    if (!session?.accessToken || trainingOnly) return
    let live = true
    const client = createResidentsClient(session.accessToken)
    const load = () => client.approvalsBadge().then(r => { if (live) setResidentWaiting(r.count) }).catch(() => {})
    load()
    const t = setInterval(load, 60_000)
    return () => { live = false; clearInterval(t) }
  }, [session?.accessToken, trainingOnly])

  const refreshAuditApprovals = useCallback(() => {
    if (!session?.accessToken || trainingOnly) return
    createApiClient(session.accessToken).me.auditApprovals()
      .then(r => { const v = { is_manager: r.is_manager, count: r.audits.length }; setAuditApprovals(v); try { localStorage.setItem(`cs_audappr_${userId}`, JSON.stringify(v)) } catch { /* ignore */ } }).catch(() => {})
  }, [session?.accessToken, userId, trainingOnly])
  useEffect(() => {
    refreshAuditApprovals()
    // An audit can be sent for sign-off while the hub is open: check again on focus and every few minutes.
    const onFocus = () => refreshAuditApprovals()
    window.addEventListener('focus', onFocus)
    const timer = setInterval(refreshAuditApprovals, 3 * 60_000)
    return () => { window.removeEventListener('focus', onFocus); clearInterval(timer) }
  }, [refreshAuditApprovals])

  // Staff incentives (Professional and Enterprise). Both fetches are deferred and cached (keys include the user), and never
  // run for free or training-only accounts, so first paint is untouched and those accounts never see the items.
  const incentivesEligible = !!session?.accessToken && !trainingOnly && !freeTier
  const incMine = useCachedQuery(incentivesEligible ? incentivesMineKey(userId) : null, () => createIncentivesClient(session!.accessToken as string).mine())
  const incQueue = useCachedQuery(incentivesEligible ? incentiveQueueKey(userId) : null, () => createIncentivesClient(session!.accessToken as string).queue())
  const showMyIncentives = incentivesEligible && incMine.data?.enabled === true && (incMine.data?.campaigns?.length ?? 0) > 0
  const showIncentiveApprovals = incentivesEligible && incQueue.data?.is_manager === true
  const refreshIncentiveQueue = incQueue.reload
  useEffect(() => {
    // A reward can reach a manager while the hub is open: check again on focus and every few minutes.
    if (!incentivesEligible) return
    const onFocus = () => { incMine.reload(); incQueue.reload() }
    window.addEventListener('focus', onFocus)
    const timer = setInterval(() => incQueue.reload(), 3 * 60_000)
    return () => { window.removeEventListener('focus', onFocus); clearInterval(timer) }
  }, [incentivesEligible]) // eslint-disable-line react-hooks/exhaustive-deps

  // Remember the plan's Supervisions entitlement for an instant, stable nav on reload.
  useEffect(() => {
    if (!planFeatures) return
    const sup = (planFeatures as any).has_supervisions === true || planFeatures.has_workforce_compliance === true
    setSuperCached(sup)
    try { localStorage.setItem(`cs_super_${userId}`, JSON.stringify(sup)) } catch { /* ignore */ }
  }, [planFeatures, userId])

  // Hydrate the whole sidebar from localStorage in ONE pre-paint pass, so the
  // badges, saved policies and language picker all appear together on the first
  // visible frame instead of popping in one-by-one as each fetch resolves. Runs
  // before paint (useLayoutEffect) and batches all three setStates → no flash of
  // empty, no staggered stages. The fetches below then silently revalidate.
  useIsoLayoutEffect(() => {
    // These mirror server state, so a hard reload — the user explicitly asking for
    // current numbers — must not paint yesterday's badges over it. But anything that
    // decides whether a sidebar ROW OR SECTION exists must still hydrate: without it,
    // Saved policies, the Policies row and their neighbours pop in one fetch at a
    // time after paint, and the chat history keeps shifting downward under the
    // user's cursor — clicks aimed at a chat land on whatever slid into its place.
    // So only the pure badge numbers (navCounts) stay server-fresh on hard reload.
    const hard = wasHardReload()
    if (!hard) { try { const c = JSON.parse(localStorage.getItem(`cs_counts_${userId}`) || 'null'); if (c) setNavCounts(c) } catch { /* ignore */ } }
    try { const s = JSON.parse(localStorage.getItem(`cs_saved_${userId}`)  || 'null'); if (Array.isArray(s)) setSavedPolicies(s) } catch { /* ignore */ }
    try { const l = JSON.parse(localStorage.getItem(`cs_langs_${userId}`)  || 'null'); if (Array.isArray(l)) setLangList(l) } catch { /* ignore */ }
    try { const p = JSON.parse(localStorage.getItem(`cs_polappr_${userId}`) || 'null'); if (p && typeof p === 'object') setPolicyApprovals(p) } catch { /* ignore */ }
    try { const dr = Number(localStorage.getItem(`cs_duereview_${userId}`) || '0'); if (dr > 0) setDueReviewCount(dr) } catch { /* ignore */ }
    try { const ap = JSON.parse(localStorage.getItem(`cs_audappr_${userId}`) || 'null'); if (ap && typeof ap === 'object') setAuditApprovals(ap) } catch { /* ignore */ }
    try { const w = JSON.parse(localStorage.getItem(`cs_super_${userId}`)   || 'null'); if (typeof w === 'boolean') setSuperCached(w) } catch { /* ignore */ }
    try { const dc = JSON.parse(localStorage.getItem(`cs_doccats_${userId}`) || 'null'); if (Array.isArray(dc)) setAvailableCats(dc) } catch { /* ignore */ }
    try { setHasResidents(localStorage.getItem(`cs_residents_${userId}`) === '1') } catch { /* ignore */ }
  }, [userId])

  // Fetch the tenant's available languages (defaults + admin-added) for the
  // reply-language picker. Settings reads are open to all authenticated staff.
  useEffect(() => {
    if (!session?.accessToken) return
    createApiClient(session.accessToken).settings.get()
      .then(s => { if (Array.isArray((s as any).languages)) { setLangList((s as any).languages); try { localStorage.setItem(`cs_langs_${userId}`, JSON.stringify((s as any).languages)) } catch { /* ignore */ } } })
      .catch(() => { /* picker falls back to Auto-detect only */ })
  }, [session?.accessToken])

  // Which document categories actually have live documents — drives which "new chat"
  // topic tiles are selectable vs greyed. Cached for instant paint, then revalidated.
  useEffect(() => {
    if (!session?.accessToken) return
    createApiClient(session.accessToken).me.documentCategories()
      .then(d => {
        const a = Array.isArray(d.available) ? d.available : []
        setAvailableCats(a)
        const res = d.has_residents === true
        setHasResidents(res)
        try {
          localStorage.setItem(`cs_doccats_${userId}`, JSON.stringify(a))
          localStorage.setItem(`cs_residents_${userId}`, res ? '1' : '0')
        } catch { /* ignore */ }
      })
      .catch(() => {})
  }, [session?.accessToken, userId])

  // Load the staff member's own language so voice dictates in it and the "Reply in"
  // picker defaults to it (parity with WhatsApp, where their language is applied
  // automatically) — unless they've already chosen a language on this device.
  useEffect(() => {
    if (!session?.accessToken) return
    createApiClient(session.accessToken).me.profile()
      .then(p => {
        setFirstLang(p.first_language || 'eng')
        if (p.allow_language_switching && p.second_language_name && p.second_language) setSecondLang({ name: p.second_language_name, code: p.second_language })
        let stored: string | null = null
        try { stored = localStorage.getItem(`cs_reply_lang_${userId}`) } catch { /* ignore */ }
        if (!stored && p.comms_always_first_language && p.first_language && p.first_language !== 'eng') {
          setReplyLang(p.first_language)
        }
      })
      .catch(() => { /* falls back to auto-detect */ })
  }, [session?.accessToken, userId])

  // Role-linked starter questions for the chosen topic: generated from the staff
  // member's job role + what they've recently asked, returned in their language.
  // The server returns a small pool (cached briefly); the client rotates which few
  // are shown per new chat, so they aren't always the same. Falls back to the
  // static defaults if generation is unavailable.
  useEffect(() => {
    if (!category || !session?.accessToken) return
    if (startersFetched.current.has(category)) return
    startersFetched.current.add(category)
    createApiClient(session.accessToken).query.starters(category)
      .then(d => { if (Array.isArray(d.questions) && d.questions.length) setLocalizedStarters(prev => ({ ...prev, [category]: d.questions })) })
      .catch(() => { startersFetched.current.delete(category) })
  }, [category, session?.accessToken])


  // Sidebar badge counts — shown instantly from a localStorage cache, then
  // revalidated. Refreshed on navigation so they stay fresh after completing items.
  useEffect(() => {
    if (!session?.accessToken) return
    createApiClient(session.accessToken).me.counts()
      .then(c => { const v = { induction: c.induction, training: c.training, cqc: c.cqc, followup: c.followup, annual: c.annual, audits: c.audits, actions: c.actions ?? 0, programmes: c.programmes ?? 0 }; setNavCounts(v); try { localStorage.setItem(`cs_counts_${userId}`, JSON.stringify(v)) } catch { /* ignore */ } })
      .catch(() => {})
  }, [session?.accessToken, view]) // eslint-disable-line react-hooks/exhaustive-deps

  // Saved policies — cached for instant display; only refetched when the saved
  // set may have changed (opening/closing the policy sidebar), not on every nav.
  useEffect(() => {
    if (!session?.accessToken) return
    createApiClient(session.accessToken).me.savedPolicies()
      .then(d => { const v = d.saved.map(s => ({ policy_id: s.policy_id, title: s.title })); setSavedPolicies(v); try { localStorage.setItem(`cs_saved_${userId}`, JSON.stringify(v)) } catch { /* ignore */ } })
      .catch(() => {})
  }, [session?.accessToken, sidebarPolicy]) // eslint-disable-line react-hooks/exhaustive-deps

  // Warm the view caches in the background shortly after the hub opens, so the
  // first click of a view paints instantly instead of fetching on click. Gated to
  // views whose persistent cache is still COLD (never loaded on this device) — once
  // warm, this stays silent and the view's own on-click revalidation keeps it
  // fresh, so we don't add background load on every hub open. Deferred so it never
  // competes with the first paint or the counts fetch. (Follow-up is intentionally
  // left to load on click — it can trigger per-question translation.)
  useEffect(() => {
    if (!session?.accessToken) return
    const api = createApiClient(session.accessToken)
    const t = setTimeout(() => {
      const warm = <T,>(name: string, fetch: () => Promise<T>) => {
        if (persistentCache.get(hubKey(name, userId)) !== undefined) return  // already warm
        fetch().then(v => persistentCache.set(hubKey(name, userId), v)).catch(() => {})
      }
      warm('induction',   () => api.onboarding.myEnrollments().then(d => d.enrollments))
      warm('my-training', () => api.training.myEnrollments().then(d => d.enrollments))
      // The CPD area caches CPD-tier items only; the same fetch also warms the
      // pre-built courses cache for My Training, so one request feeds both.
      warm('annual',      () => api.me.annualTraining.list().then(d => {
        persistentCache.set(hubKey('prebuilt-courses', userId), d.items.filter((it: any) => it.tier !== 'cpd'))
        return d.items.filter((it: any) => it.tier === 'cpd')
      }))
      if (canAudit && !trainingOnly) warm('audits', () => Promise.all([api.audits.templates(), api.audits.runs()]).then(([tp, r]) => ({ templates: tp.templates ?? [], runs: r.runs ?? [], rooms: tp.rooms ?? [] })))
    }, 500)
    return () => clearTimeout(t)
  }, [session?.accessToken]) // eslint-disable-line react-hooks/exhaustive-deps

  async function removeSaved(policyId: string) {
    setSavedPolicies(prev => prev.filter(p => p.policy_id !== policyId))
    try { await createApiClient(session?.accessToken ?? '').me.unsavePolicy(policyId) } catch { /* ignore */ }
  }
  function refreshSavedPolicies() {
    if (!session?.accessToken) return
    createApiClient(session.accessToken).me.savedPolicies()
      .then(d => setSavedPolicies(d.saved.map(s => ({ policy_id: s.policy_id, title: s.title }))))
      .catch(() => {})
  }

  // Code → name map for the detected-language chip (static + tenant languages).
  const langNameMap: Record<string, string> = { ...LANG_NAMES, ...Object.fromEntries(langList.map(l => [l.code, l.name])) }

  // Auto-save current session whenever messages settle (skip loading states and restores)
  useEffect(() => {
    if (suppressAutoSaveRef.current) {
      suppressAutoSaveRef.current = false
      return
    }
    const completed = messages.filter(m => !m.loading)
    if (completed.length === 0 || category === null) return

    const title = completed.find(m => m.role === 'user')?.content.slice(0, 60) ?? 'Chat'
    const stored: StoredSession = {
      id:        sessionId,
      title,
      category,
      messages:  completed,
      updatedAt: new Date().toISOString(),
    }
    setSessions(prev => upsertSession(userId, prev, stored))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages])

  // Auto-scroll to the newest content, but only when it's wanted: a brand-new
  // message arrived, or the user was already at the bottom. If they've scrolled up
  // (or flipped the language while reading the top), leave their position alone.
  useEffect(() => {
    const grew = messages.length > prevMsgCountRef.current
    prevMsgCountRef.current = messages.length
    if (grew || atBottomRef.current) bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  // ─── Session management ───────────────────────────────────────────────────────

  function startNewChat() {
    setReturnTo(null)
    setMessages([])
    setExpandedCitations(new Set())
    setFullPolicyRequestedIds(new Set())
    setCategory(null)
    setPinnedPolicy(null)
    setPolicyQuestions(null)
    setSessionId(crypto.randomUUID())
    setInput('')
  }

  // "This is me": a fresh chat in the resident topic, so staff can ask about the people they support.
  function openResidentChat() {
    startNewChat()
    setView('chat')
    setCategory('resident')
  }

  // Open a fresh chat focused on one policy, seeded with questions about it.
  function talkToPolicy(policyId: string, title: string) {
    setReturnTo((['induction', 'training', 'followup', 'annual', 'audits'] as const).includes(view as any) ? (view as any) : null)
    setSidebarPolicy(null)
    setMessages([])
    setExpandedCitations(new Set())
    setFullPolicyRequestedIds(new Set())
    setSessionId(crypto.randomUUID())
    setInput('')
    setView('chat')
    setCategory('internal_policy')
    setPinnedPolicy({ id: policyId, title })
    setPolicyQuestions(null)
    if (session?.accessToken) {
      createApiClient(session.accessToken).me.policyQuestions(policyId)
        .then(d => setPolicyQuestions(d.questions ?? []))
        .catch(() => setPolicyQuestions([]))
    }
  }

  function loadSession(s: StoredSession) {
    // Opening a past chat must also bring the chat view forward: from any other
    // view (Audits, Policies…) the conversation otherwise loads invisibly behind it.
    if (hubLocked('chat')) return
    setView('chat')
    suppressAutoSaveRef.current = true
    // Backfill timestamp for messages saved before this field existed
    const msgs = s.messages.map(m => m.timestamp ? m : { ...m, timestamp: s.updatedAt })
    setMessages(msgs)
    setCategory(s.category)
    setSessionId(s.id)
    setExpandedCitations(new Set())
    setFullPolicyRequestedIds(new Set())
    setInput('')
    setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 50)
  }

  function requestDeleteSession(e: React.MouseEvent, id: string) {
    e.stopPropagation()
    setConfirmDeleteId(id)
  }

  function confirmDelete(e: React.MouseEvent, id: string) {
    e.stopPropagation()
    // Remove from local history only — flags records in DB for admin reporting, never deletes them
    const updated = sessions.filter(s => s.id !== id)
    saveSessions(userId, updated)
    setSessions(updated)
    setConfirmDeleteId(null)
    if (id === sessionId) startNewChat()
    if (session?.accessToken) {
      createApiClient(session.accessToken).query.deleteSession(id).catch(() => {})
    }
  }

  function cancelDelete(e: React.MouseEvent) {
    e.stopPropagation()
    setConfirmDeleteId(null)
  }

  async function submitFeedback(queryId: string, rating: 'positive' | 'negative') {
    if (!session?.accessToken) return
    setMsgFeedback(prev => ({ ...prev, [queryId]: rating }))
    try {
      await createApiClient(session.accessToken).query.feedback(queryId, rating)
    } catch {
      // silently ignore — feedback is best-effort
    }
  }

  // ─── Send ─────────────────────────────────────────────────────────────────────

  async function sendMessage(text: string) {
    const trimmed = text.trim()
    if (!trimmed || sending || !session?.accessToken) return

    const userMsg: ChatMessage = {
      id:        crypto.randomUUID(),
      role:      'user',
      content:   trimmed,
      timestamp: new Date().toISOString(),
    }
    const placeholderId = crypto.randomUUID()
    const placeholder: ChatMessage = {
      id:      placeholderId,
      role:    'assistant',
      content: '',
      loading: true,
    }

    setMessages(prev => [...prev, userMsg, placeholder])
    setInput('')
    setSending(true)
    inputRef.current?.focus()

    // The language this answer will be generated in, captured at send time so the
    // toggle can later flip it back and forth.
    const sentSecond = chatSecond
    const sentLang   = (sentSecond && secondLang?.code) ? secondLang.code : (replyLang || undefined)

    try {
      const api = createApiClient(session.accessToken)

      const history = messages
        .filter(m => !m.loading && m.content)
        .map(m => ({
          role:    m.role as 'user' | 'assistant',
          content: m.role === 'assistant'
            ? m.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 2000)
            : m.content,
        }))
        .slice(-10)

      // Stream the answer in, paragraph by paragraph.
      let streamed = ''
      await api.query.stream(
        {
          query_text:           trimmed,
          staff_name:           session.user?.name ?? undefined,
          document_category:    category ?? undefined,
          policy_id:            pinnedPolicy?.id,
          chat_session_id:      sessionId,
          // Per-conversation 2nd-language toggle overrides the persistent "Reply in" picker.
          language:             sentLang,
          conversation_history: history.length > 0 ? history : undefined,
        },
        {
          onParagraph: (html) => {
            streamed += (streamed ? '\n' : '') + html
            setMessages(prev => prev.map(m =>
              m.id === placeholderId ? { ...m, content: streamed, loading: false } : m,
            ))
          },
          onDone: (d) => {
            const finalHtml = d.html || streamed
            // The language the answer actually came back in (falls back to what we asked for).
            const genLang = d.languageDetected || sentLang || firstLang || 'eng'
            setMessages(prev => prev.map(m =>
              m.id === placeholderId ? {
                ...m,
                content:            finalHtml,
                timestamp:          new Date().toISOString(),
                citations:          d.citations?.length ? d.citations : undefined,
                seedSources:        d.seedSources?.length ? d.seedSources : undefined,
                manualSources:      d.manualSources?.length ? d.manualSources : undefined,
                referenceSources:   d.referenceSources?.length ? d.referenceSources : undefined,
                language:           d.languageDetected && d.languageDetected !== 'eng' ? d.languageDetected : undefined,
                loading:            false,
                suggestedQuestions: d.suggestedQuestions?.length ? d.suggestedQuestions : undefined,
                queryId:            d.queryId ?? null,
                photos:             d.photos?.length ? d.photos : undefined,
                videos:             d.videos?.length ? d.videos : undefined,
                genLang,
                htmlByLang:         { [genLang]: finalHtml },
              } : m,
            ))
          },
          onError: (msg) => {
            setMessages(prev => prev.map(m =>
              m.id === placeholderId ? { ...m, content: `<p>${msg}</p>`, loading: false } : m,
            ))
          },
        },
      )
    } catch {
      setMessages(prev => prev.map(m =>
        m.id === placeholderId ? {
          ...m,
          content: '<p>Sorry, something went wrong. Please try again.</p>',
          loading: false,
        } : m,
      ))
    } finally {
      setSending(false)
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    sendMessage(input)
  }

  // Flip the whole visible conversation between the staff member's first and second
  // language. Answers are re-rendered in the chosen language (translated on demand
  // and cached per message), and the choice sticks for the rest of this chat.
  async function switchChatLang(turnOn: boolean) {
    if (!secondLang) return
    setChatSecond(turnOn)
    const target = turnOn ? secondLang.code : (firstLang || 'eng')
    if (!target) return

    if (turnOn && session?.accessToken) {
      createApiClient(session.accessToken).me.recordLanguageSwitch({
        area: 'chat', set_ref: sessionId, set_name: pinnedPolicy ? pinnedPolicy.title : (category ? CATEGORY_LABELS[category].title : undefined),
      }).catch(() => {})
    }

    // Instantly show any answers we've already got in the target language.
    setMessages(prev => prev.map(m => {
      if (m.role !== 'assistant' || !m.htmlByLang) return m
      const cached = m.htmlByLang[target]
      return cached ? { ...m, content: cached } : m
    }))

    // Translate the rest on demand (each from its originally-generated version).
    const need = messages.filter(m => m.role === 'assistant' && m.genLang && m.htmlByLang && !m.htmlByLang[target] && m.genLang !== target)
    if (!need.length || !session?.accessToken) return
    const api = createApiClient(session.accessToken)
    setSwitchingLang(true)
    try {
      await Promise.all(need.map(async (m) => {
        const base = m.htmlByLang![m.genLang!] ?? m.content
        try {
          const { html } = await api.query.translate(base, target)
          setMessages(prev => prev.map(x =>
            x.id === m.id
              ? { ...x, htmlByLang: { ...(x.htmlByLang ?? {}), [target]: html }, content: html }
              : x,
          ))
        } catch { /* keep whatever is shown */ }
      }))
    } finally {
      setSwitchingLang(false)
    }
  }

  function toggleCitations(id: string) {
    setExpandedCitations(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const userName       = session?.user?.name ?? 'You'
  const userInitial    = userName.charAt(0).toUpperCase()
  const isEmpty        = messages.length === 0
  const grouped        = groupSessions(sessions)
  const firstUserMsgId = messages.find(m => m.role === 'user')?.id

  return (
    <div className="flex h-full overflow-hidden">

      {/* Mobile backdrop for the sidebar drawer */}
      {navOpen && <div className="fixed inset-0 z-40 bg-black/40 md:hidden" onClick={() => setNavOpen(false)} />}

      {/* ── Left panel (static ≥ md, drawer on mobile) ─────────────────────── */}
      <aside className={`w-64 flex-shrink-0 flex-col border-r border-gray-200 bg-white overflow-hidden md:static md:z-auto md:flex md:shadow-none ${navOpen ? 'fixed inset-y-0 left-0 z-50 flex shadow-2xl' : 'hidden'}`}>
        {/* Close (mobile drawer only) */}
        <button onClick={() => setNavOpen(false)} aria-label="Close menu" className="absolute right-2 top-2 z-10 rounded-md p-1.5 text-neutral-mid hover:bg-neutral-light md:hidden">
          <X size={18} />
        </button>
        {/* New chat — pinned (hidden for CPD reviewers) */}
        {!isReviewer && (
        <div className="flex-shrink-0 border-b border-gray-100 p-3">
          <button
            onClick={() => { if (hubLocked('chat')) return; setView('chat'); startNewChat(); setNavOpen(false) }}
            title={hubLocked('chat') ? LOCKED_TITLE : undefined}
            className={`flex w-full items-center justify-center gap-2 rounded-md bg-teal px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-teal/90 ${hubLocked('chat') ? lockedCls : ''}`}
          >
            <Plus size={15} />
            New chat
          </button>
        </div>
        )}
        <div data-hub-links className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-3 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-mid/70">Learning</p>
          {!isReviewer && (
          <button
            data-keep
            onClick={() => !hubLocked('chat') && setView('chat')}
            title={hubLocked('chat') ? LOCKED_TITLE : undefined}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'chat' && category !== 'resident' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'} ${hubLocked('chat') ? lockedCls : ''}`}
          >
            <MessageSquare size={15} />
            Chat
          </button>
          )}
          {!isReviewer && (
          <button
            onClick={() => !hubLocked('induction') && setView('induction')}
            title={hubLocked('induction') ? LOCKED_TITLE : undefined}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'induction' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'} ${hubLocked('induction') ? lockedCls : ''}`}
          >
            <GraduationCap size={15} />
            My Induction
            {navCounts.induction > 0 && !hubLocked('induction') && <NavBadge count={navCounts.induction} className="bg-indigo-500" />}
          </button>
          )}
          {!isReviewer && (
          <button
            onClick={() => !hubLocked('training') && setView('training')}
            title={hubLocked('training') ? LOCKED_TITLE : undefined}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'training' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'} ${hubLocked('training') ? lockedCls : ''}`}
          >
            <Brain size={15} />
            My Training
            {navCounts.training > 0 && !hubLocked('training') && <NavBadge count={navCounts.training} className="bg-amber-500" />}
          </button>
          )}
          <button
            onClick={() => setView('annual')}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'annual' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
          >
            <GraduationCap size={15} />
            Annual Training
            {navCounts.annual > 0 && <NavBadge count={navCounts.annual} className="bg-teal" />}
          </button>
          {navCounts.programmes > 0 && (
            <button
              onClick={() => setView('diplomas')}
              className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'diplomas' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
            >
              <Award size={15} />
              My Diplomas
              <NavBadge count={navCounts.programmes} className="bg-teal-dark" />
            </button>
          )}
          <button
            onClick={() => setView('followup')}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'followup' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
          >
            <RefreshCw size={15} />
            Follow-up
            {navCounts.followup > 0 && <NavBadge count={navCounts.followup} className="bg-red-500" />}
          </button>
          {(canAudit || canF2F || (canSupervisions && !isReviewer) || !isReviewer || policyApprovals.is_manager || auditApprovals.is_manager || showIncentiveApprovals) && (
            <p className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-neutral-mid/70">Compliance</p>
          )}
          {canAudit && (
            <button
              onClick={() => !hubLocked('audits') && setView('audits')}
              title={hubLocked('audits') ? LOCKED_TITLE : undefined}
              className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'audits' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'} ${hubLocked('audits') ? lockedCls : ''}`}
            >
              <ClipboardCheck size={15} />
              Audits
              {navCounts.audits > 0 && !hubLocked('audits') && <NavBadge count={navCounts.audits} className="bg-orange-500" />}
            </button>
          )}
          {canF2F && (
            <button
              onClick={() => !hubLocked('f2f') && setView('f2f')}
              title={hubLocked('f2f') ? LOCKED_TITLE : undefined}
              className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'f2f' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'} ${hubLocked('f2f') ? lockedCls : ''}`}
            >
              <CalendarDays size={15} />
              F2F Training
            </button>
          )}
          {canSupervisions && !isReviewer && (
            <button
              onClick={() => !hubLocked('supervisions') && setView('supervisions')}
              title={hubLocked('supervisions') ? LOCKED_TITLE : undefined}
              className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'supervisions' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'} ${hubLocked('supervisions') ? lockedCls : ''}`}
            >
              <CalendarDays size={15} />
              Supervisions
            </button>
          )}
          {availableCats?.includes('resident') && !isReviewer && !hubLocked('chat') && (
            <button
              data-keep
              onClick={openResidentChat}
              className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'chat' && category === 'resident' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
            >
              <Heart size={15} />
              This is me
              {residentWaiting > 0 && <NavBadge count={residentWaiting} className="bg-rose-500" />}
            </button>
          )}
          {!isReviewer && (
          <button
            onClick={() => !hubLocked('cqc') && setView('cqc')}
            title={hubLocked('cqc') ? LOCKED_TITLE : undefined}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'cqc' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'} ${hubLocked('cqc') ? lockedCls : ''}`}
          >
            <ShieldCheck size={15} />
            CQC Prep
            {navCounts.cqc > 0 && !hubLocked('cqc') && <NavBadge count={navCounts.cqc} className="bg-rose-500" />}
          </button>
          )}
          {(policyApprovals.is_manager || dueReviewCount > 0) && (
          <button
            onClick={() => setView('policies')}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'policies' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
          >
            <FileText size={15} />
            Policies
            {policyApprovals.count + dueReviewCount > 0 && <NavBadge count={policyApprovals.count + dueReviewCount} className="bg-rose-500" />}
          </button>
          )}
          {!trainingOnly && auditApprovals.is_manager && (
          <button
            onClick={() => setView('audit-approvals')}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'audit-approvals' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
          >
            <ClipboardCheck size={15} />
            Audit sign-off
            {auditApprovals.count > 0 && <NavBadge count={auditApprovals.count} className="bg-rose-500" />}
          </button>
          )}
          {showIncentiveApprovals && (
          <button
            onClick={() => setView('incentive-approvals')}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'incentive-approvals' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
          >
            <Award size={15} />
            Incentive approvals
            {(incQueue.data?.count ?? 0) > 0 && <NavBadge count={incQueue.data?.count ?? 0} className="bg-rose-500" />}
          </button>
          )}
          {!isReviewer && (
            <p className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-wider text-neutral-mid/70">For you</p>
          )}
          {!isReviewer && (
          <button
            onClick={() => { setView('notifications'); setNoteId(null); setNavOpen(false) }}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'notifications' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
          >
            <Bell size={15} />
            Notifications
            {unreadNotes > 0 && <NavBadge count={unreadNotes} className="bg-rose-500" />}
          </button>
          )}
          {!isReviewer && lettersMeta.enabled && (
          <button
            onClick={() => { setView('my-letters'); setLetterId(null); setNavOpen(false) }}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'my-letters' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
          >
            <FileText size={15} />
            My letters
            {lettersMeta.unread > 0 && <NavBadge count={lettersMeta.unread} className="bg-rose-500" />}
          </button>
          )}
          {!isReviewer && holidayMeta?.enabled && (
          <button
            onClick={() => { setView('my-holidays'); setNavOpen(false) }}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'my-holidays' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
          >
            <CalendarDays size={15} />
            My holidays
          </button>
          )}
          {!isReviewer && holidayMeta?.enabled && holidayMeta.can_decide && (
          <button
            onClick={() => { setView('holiday-requests'); setNavOpen(false) }}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'holiday-requests' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
          >
            <ClipboardCheck size={15} />
            Holiday requests
            {(holidayMeta.pending_count ?? 0) > 0 && <NavBadge count={holidayMeta.pending_count ?? 0} className="bg-rose-500" />}
          </button>
          )}
          {!isReviewer && (
          <button
            onClick={() => !hubLocked('actions') && setView('actions')}
            title={hubLocked('actions') ? LOCKED_TITLE : undefined}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'actions' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'} ${hubLocked('actions') ? lockedCls : ''}`}
          >
            <ListChecks size={15} />
            My actions
            {navCounts.actions > 0 && !hubLocked('actions') && <NavBadge count={navCounts.actions} className="bg-orange-500" />}
          </button>
          )}
          {!isReviewer && (
          <button
            onClick={() => !hubLocked('progress') && setView('progress')}
            title={hubLocked('progress') ? LOCKED_TITLE : undefined}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'progress' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'} ${hubLocked('progress') ? lockedCls : ''}`}
          >
            <TrendingUp size={15} />
            My Progress
          </button>
          )}
          {!isReviewer && showMyIncentives && (
          <button
            onClick={() => setView('my-incentives')}
            className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors ${view === 'my-incentives' ? 'bg-teal/10 text-teal' : 'text-neutral-mid hover:bg-neutral-light hover:text-neutral-dark'}`}
          >
            <Award size={15} />
            My incentives
          </button>
          )}

          {/* Accessibility: text size + high contrast (available to every hub user, reviewers included) */}
          <div className="mt-1 border-t border-gray-100 pt-2">
            <DisplaySettings />
            <YourPicture name={userName} />
            <MySignature />
          </div>
        </div>

        {/* Saved policies and saved chats live in overlays, so the sidebar stays short */}
        <div className="flex-shrink-0 space-y-2 border-t border-gray-100 px-3 py-3">
          {!isReviewer && (
            <button
              onClick={() => setLibrary('policies')}
              className="flex w-full items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm font-semibold text-neutral-dark shadow-sm transition-colors hover:border-teal hover:bg-teal-light/30 hover:text-teal focus:outline-none focus-visible:ring-2 focus-visible:ring-teal"
            >
              <Bookmark size={15} className="shrink-0 text-teal" />
              Saved policies
              {savedPolicies.length > 0 && <span className="ml-auto rounded-full bg-teal/10 px-2 py-0.5 text-[11px] font-bold text-teal">{savedPolicies.length}</span>}
            </button>
          )}
          <button
            onClick={() => setLibrary('chats')}
            className="flex w-full items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm font-semibold text-neutral-dark shadow-sm transition-colors hover:border-teal hover:bg-teal-light/30 hover:text-teal focus:outline-none focus-visible:ring-2 focus-visible:ring-teal"
          >
            <MessageSquare size={15} className="shrink-0 text-teal" />
            Saved chats
            {grouped.reduce((n, g) => n + g.items.length, 0) > 0 && <span className="ml-auto rounded-full bg-teal/10 px-2 py-0.5 text-[11px] font-bold text-teal">{grouped.reduce((n, g) => n + g.items.length, 0)}</span>}
          </button>
        </div>
      </aside>

      {/* Saved policies / Saved chats overlay */}
      {library && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4" onMouseDown={e => { if (e.target === e.currentTarget) setLibrary(null) }}>
          <div role="dialog" aria-modal="true" aria-label={library === 'policies' ? 'Saved policies' : 'Saved chats'} className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-gray-100 px-5 py-4">
              <h2 className="flex items-center gap-2 text-lg font-bold text-neutral-dark">
                {library === 'policies' ? <><Bookmark size={18} className="text-teal" /> Saved policies</> : <><MessageSquare size={18} className="text-teal" /> Saved chats</>}
              </h2>
              <button onClick={() => setLibrary(null)} aria-label="Close" className="rounded-lg p-1.5 text-neutral-mid hover:bg-neutral-light"><X size={18} /></button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              {library === 'policies' ? (
                savedPolicies.length === 0 ? (
                  <p className="px-1 text-sm text-neutral-mid">No saved policies yet. Save one from a policy answer and it will appear here.</p>
                ) : (
                  <div className="space-y-0.5">
                    {savedPolicies.map(p => (
                      <div key={p.policy_id} className="group flex items-center gap-1 rounded-md hover:bg-neutral-light">
                        <button onClick={() => { setSidebarPolicy(p.policy_id); setLibrary(null); setNavOpen(false) }} className="flex min-w-0 flex-1 items-center gap-2 px-2 py-2.5 text-left text-sm text-neutral-dark">
                          <FileText size={14} className="shrink-0 text-neutral-mid" />
                          <span className="truncate">{p.title}</span>
                        </button>
                        <button onClick={() => removeSaved(p.policy_id)} aria-label="Remove" className="mr-1 shrink-0 rounded p-1.5 text-neutral-mid opacity-60 hover:text-red-500 hover:opacity-100">
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                )
              ) : (
                <div className="px-1">
                  {grouped.length === 0 ? (
                    <p className="px-1 text-sm text-neutral-mid">No saved chats yet. Your conversations will appear here.</p>
                  ) : (
                    grouped.map(group => (
                      <div key={group.label} className="mb-3">
                        <p className="mb-1 px-2 text-xs font-medium uppercase tracking-wide text-neutral-mid">
                          {group.label}
                        </p>
                        <div className="space-y-0.5">
                          {group.items.map(s => (
                            <div
                              key={s.id}
                              className={`group relative flex items-start rounded-md transition-colors hover:bg-neutral-light ${
                                s.id === sessionId ? 'bg-teal-light' : ''
                              }`}
                            >
                              {confirmDeleteId === s.id ? (
                                /* ── Inline confirmation ── */
                                <div className="flex w-full items-center justify-between px-3 py-2" onClick={e => e.stopPropagation()}>
                                  <span className="text-xs text-neutral-dark">Remove from history?</span>
                                  <div className="flex gap-1">
                                    <button
                                      onClick={e => cancelDelete(e)}
                                      className="rounded px-1.5 py-0.5 text-xs text-neutral-mid hover:bg-gray-200"
                                    >
                                      Cancel
                                    </button>
                                    <button
                                      onClick={e => confirmDelete(e, s.id)}
                                      className="rounded bg-red-500 px-1.5 py-0.5 text-xs text-white hover:bg-red-600"
                                    >
                                      Delete
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <button
                                    onClick={() => { loadSession(s); setLibrary(null); setNavOpen(false) }}
                                    className="flex min-w-0 flex-1 flex-col px-3 py-2 text-left"
                                  >
                                    <span className={`truncate text-sm ${s.id === sessionId ? 'font-medium text-teal' : 'text-neutral-dark'}`}>
                                      {s.title}
                                    </span>
                                    <span className="mt-0.5 flex items-center gap-1 text-xs text-neutral-mid">
                                      {s.category === 'internal_policy' ? <BookOpen size={10} />
                                        : s.category === 'training_module' ? <Brain size={10} />
                                        : s.category === 'cqc_report' ? <ShieldCheck size={10} />
                                        : s.category === 'audit_report' ? <ClipboardCheck size={10} />
                                        : s.category === 'business_continuity' ? <LifeBuoy size={10} />
                                        : s.category === 'resident' ? <Heart size={10} />
                                        : <Users size={10} />}
                                      {CATEGORY_LABELS[s.category].title}
                                    </span>
                                  </button>
                                  <button
                                    onClick={e => requestDeleteSession(e, s.id)}
                                    aria-label="Delete chat"
                                    className="mr-1 mt-1.5 flex-shrink-0 rounded p-1 text-neutral-mid opacity-60 transition-opacity hover:text-red-500 hover:opacity-100 focus:opacity-100"
                                  >
                                    <Trash2 size={12} />
                                  </button>
                                </>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* What an admin has just allocated to me: same words as the email. Not for CPD reviewers, locked-down hubs or an admin viewing as someone. */}
      <AllocationOverlay
        token={session?.accessToken}
        enabled={!isReviewer && !trainingOnly && !freeTier && !(session?.user as any)?.impersonation}
        onGo={(v) => { if (v && !hubLocked(v)) setView(v as typeof view); else if (!v && !hubLocked('chat')) setView('chat') }}
      />

      {/* ── Right panel ────────────────────────────────────────────────────── */}
      <div className="flex flex-1 flex-col overflow-hidden">

        {/* Mobile-only bar: open the chat sidebar (conversations / saved policies) */}
        <div className="flex flex-shrink-0 items-center gap-2 border-b border-gray-100 bg-white px-3 py-1.5 md:hidden">
          <button onClick={() => setNavOpen(true)} className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs font-medium text-neutral-mid hover:bg-neutral-light hover:text-teal">
            <Menu size={16} /> Chats &amp; saved
          </button>
        </div>

        {/* Induction view */}
        {view === 'induction' && session?.accessToken && (
          <InductionView token={session.accessToken} userId={userId} secondLang={secondLang} onSavedChange={refreshSavedPolicies} onTalkToPolicy={talkToPolicy} />
        )}

        {/* Training view */}
        {view === 'training' && session?.accessToken && (
          <TrainingView token={session.accessToken} userId={userId} secondLang={secondLang} />
        )}

        {/* Audits view (admin-role staff only) */}
        {view === 'audits' && canAudit && session?.accessToken && (
          <AuditsView token={session.accessToken} userId={userId} isAdmin={isAdmin} />
        )}

        {/* Annual Training view */}
        {view === 'annual' && session?.accessToken && (
          <AnnualTrainingView token={session.accessToken} userId={userId} secondLang={secondLang} reviewer={isReviewer} onTalkToPolicy={talkToPolicy} onChange={() => {
            createApiClient(session.accessToken).me.counts().then(c => setNavCounts({ induction: c.induction, training: c.training, cqc: c.cqc, followup: c.followup, annual: c.annual, audits: c.audits, actions: c.actions ?? 0, programmes: c.programmes ?? 0 })).catch(() => {})
          }} />
        )}

        {/* My Diplomas view — programmes over the same annual-training records */}
        {view === 'diplomas' && session?.accessToken && (
          <ProgrammesView token={session.accessToken} secondLang={secondLang} onTalkToPolicy={talkToPolicy} onChange={() => {
            createApiClient(session.accessToken).me.counts().then(c => setNavCounts({ induction: c.induction, training: c.training, cqc: c.cqc, followup: c.followup, annual: c.annual, audits: c.audits, actions: c.actions ?? 0, programmes: c.programmes ?? 0 })).catch(() => {})
          }} />
        )}

        {/* Follow-up view */}
        {view === 'followup' && session?.accessToken && (
          <FollowUpView token={session.accessToken} userId={userId} secondLang={secondLang} onTalkToPolicy={talkToPolicy} onChange={() => {
            createApiClient(session.accessToken).me.counts().then(c => setNavCounts({ induction: c.induction, training: c.training, cqc: c.cqc, followup: c.followup, annual: c.annual, audits: c.audits, actions: c.actions ?? 0, programmes: c.programmes ?? 0 })).catch(() => {})
          }} />
        )}

        {/* CQC Prep view */}
        {view === 'cqc' && session?.accessToken && (
          <CqcView token={session.accessToken} secondLang={secondLang} onChange={() => {
            createApiClient(session.accessToken).me.counts().then(c => setNavCounts({ induction: c.induction, training: c.training, cqc: c.cqc, followup: c.followup, annual: c.annual, audits: c.audits, actions: c.actions ?? 0, programmes: c.programmes ?? 0 })).catch(() => {})
          }} />
        )}

        {/* Policies to approve (care manager) */}
        {view === 'policies' && session?.accessToken && (
          <PoliciesView token={session.accessToken} userId={userId} onChange={refreshPolicyStuff} />
        )}

        {/* Audits to approve (care manager) */}
        {view === 'audit-approvals' && !trainingOnly && session?.accessToken && (
          <AuditApprovalsView token={session.accessToken} userId={userId} onChange={refreshAuditApprovals} />
        )}

        {/* Incentive approvals (care manager) */}
        {view === 'incentive-approvals' && showIncentiveApprovals && session?.accessToken && (
          <IncentiveApprovalsView token={session.accessToken} userId={userId} onChange={refreshIncentiveQueue} />
        )}

        {/* Notifications and holidays live inside the hub so the sidebar stays in view */}
        {view === 'my-letters' && <MyLettersView key={letterId ?? 'list'} initialId={letterId} onChanged={refreshLetters} />}
        {view === 'notifications' && (noteId
          ? <NotificationDetailView id={noteId} onBack={() => setNoteId(null)} onOpenLetter={id => { setView('my-letters'); setLetterId(id) }} />
          : <MyNotificationsView onOpen={id => setNoteId(id)} />)}
        {view === 'my-holidays' && <MyHolidaysView />}
        {view === 'holiday-requests' && <HolidayRequestsView />}

        {/* My incentives (staff: their own points only) */}
        {view === 'my-incentives' && showMyIncentives && session?.accessToken && (
          <MyIncentivesView token={session.accessToken} userId={userId} onOpenTraining={() => setView('training')} />
        )}

        {/* My Progress view */}
        {view === 'progress' && session?.accessToken && (
          <ProgressView token={session.accessToken} />
        )}

        {/* My actions (audit action-plan items assigned to me) */}
        {view === 'actions' && session?.accessToken && (
          <MyActionsView token={session.accessToken} userId={userId} isAdmin={isAdmin} onChange={() => {
            createApiClient(session.accessToken).me.counts().then(c => setNavCounts({ induction: c.induction, training: c.training, cqc: c.cqc, followup: c.followup, annual: c.annual, audits: c.audits, actions: c.actions ?? 0, programmes: c.programmes ?? 0 })).catch(() => {})
          }} />
        )}

        {/* Supervisions & appraisals (Enterprise) */}
        {view === 'supervisions' && canSupervisions && session?.accessToken && (
          <SupervisionsHubView token={session.accessToken} userId={userId} />
        )}


        {/* F2F Training (admin-only) */}
        {view === 'f2f' && canF2F && session?.accessToken && (
          <F2FAdminView token={session.accessToken} />
        )}

        {/* Active category badge */}
        {view === 'chat' && category !== null && (
          <div className="flex-shrink-0 border-b border-gray-100 bg-white px-4 py-2">
            <div className="mx-auto flex max-w-6xl items-center justify-between gap-1.5 max-sm:flex-wrap">
              <div className="flex min-w-0 items-center gap-1.5">
                {pinnedPolicy ? <FileText size={13} className="shrink-0 text-teal" />
                  : category === 'internal_policy' ? <BookOpen size={13} className="text-teal" />
                  : category === 'training_module' ? <Brain size={13} className="text-teal" />
                  : category === 'cqc_report' ? <ShieldCheck size={13} className="text-teal" />
                  : category === 'audit_report' ? <ClipboardCheck size={13} className="text-teal" />
                  : category === 'business_continuity' ? <LifeBuoy size={13} className="text-teal" />
                  : category === 'resident' ? <Heart size={13} className="text-teal" />
                  : <Users size={13} className="text-teal" />}
                <span className="truncate text-xs font-medium text-teal">
                  {pinnedPolicy ? `Talking about: ${pinnedPolicy.title}` : topicTitleFor(category, CATEGORY_LABELS[category].title, hasResidents)}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1 max-sm:w-full max-sm:flex-wrap max-sm:shrink">
                {category === 'resident' && session?.accessToken && <MessagesFromFamilyButton token={session.accessToken} />}
                {secondLang && (
                  <button
                    onClick={() => switchChatLang(!chatSecond)}
                    disabled={switchingLang}
                    title={chatSecond
                      ? `This chat is in ${secondLang.name}. Tap to switch back to your first language.`
                      : `Show this chat in ${secondLang.name}. Starting a new chat returns to your first language.`}
                    className={`flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors disabled:opacity-60 ${chatSecond ? 'border-teal bg-teal/10 text-teal' : 'border-gray-200 text-neutral-mid hover:border-teal/40 hover:text-teal'}`}
                  >
                    <Globe size={12} /> {switchingLang ? 'Translating…' : chatSecond ? '1st language' : secondLang.name}
                  </button>
                )}
                {returnTo && (
                  <button
                    onClick={() => { const r = returnTo; setReturnTo(null); setPinnedPolicy(null); setView(r) }}
                    className="flex items-center gap-1 rounded-md bg-teal/10 px-2 py-1 text-xs font-semibold text-teal transition-colors hover:bg-teal/20"
                  >
                    <ArrowLeft size={12} /> Back to {RETURN_LABEL[returnTo]}
                  </button>
                )}
                <button
                  onClick={startNewChat}
                  className="flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-neutral-mid transition-colors hover:bg-neutral-light hover:text-teal"
                  title="Choose a different topic"
                >
                  <ArrowLeft size={12} /> Change topic
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Chat messages + input — only shown in chat view */}
        {view === 'chat' && <div
          ref={chatScrollRef}
          onScroll={(e) => { const el = e.currentTarget; atBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120 }}
          className="flex-1 overflow-y-auto px-4 py-6"
        >
          {category === null ? (
            <CategorySelect onSelect={setCategory} available={availableCats} hasResidents={hasResidents} />
          ) : pinnedPolicy && isEmpty ? (
            <PolicyChatIntro title={pinnedPolicy.title} questions={policyQuestions} onSelect={sendMessage} />
          ) : isEmpty ? (
            <EmptyState category={category} onSelect={sendMessage} questions={localizedStarters[category]} rotateKey={sessionId} />
          ) : (
            <div className="mx-auto max-w-6xl space-y-6">
              {messages.map(msg => (
                <MessageBubble
                  key={msg.id}
                  msg={msg}
                  userInitial={userInitial}
                  citationsExpanded={expandedCitations.has(msg.id)}
                  onToggleCitations={() => toggleCitations(msg.id)}
                  onSelectSuggestion={sendMessage}
                  onRequestFullPolicy={() => {
                    setFullPolicyRequestedIds(prev => new Set([...prev, msg.id]))
                    sendMessage('Please send me the full policy')
                  }}
                  fullPolicyRequested={fullPolicyRequestedIds.has(msg.id)}
                  onReadPolicy={(policyId) => setSidebarPolicy(policyId)}
                  langNames={langNameMap}
                  sessionRef={msg.id === firstUserMsgId ? sessionRef(sessionId) : undefined}
                  feedbackState={msg.queryId ? msgFeedback[msg.queryId] : undefined}
                  onSubmitFeedback={submitFeedback}
                  speechLang={bcp47(replyLang || firstLang)}
                />
              ))}
              <div ref={bottomRef} />
            </div>
          )}
        </div>}

        {/* Input bar */}
        {view === 'chat' && <div className="flex-shrink-0 border-t border-gray-200 bg-white px-4 py-4">
          {/* Colour key for the suggested follow-up questions (policy chats only: resident answers have no policy or regulation sources) */}
          {!isEmpty && category !== 'resident' && (
            <div className="mx-auto mb-2.5 flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-mid">
              <span className="font-medium">Suggested questions:</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border border-teal bg-teal-light" />
                Your policies
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border border-blue-400 bg-blue-50" />
                Regulations &amp; legislation
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border border-orange-400 bg-orange-50" />
                Read the full policy
              </span>
            </div>
          )}
          <form
            onSubmit={handleSubmit}
            className="mx-auto flex max-w-6xl items-center gap-3"
          >
            <div className="relative min-w-0 flex-1">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={e => setInput(e.target.value)}
                placeholder={
                  speechState === 'listening'
                    ? 'Listening…'
                    : category === null
                      ? 'Choose a topic above to start chatting…'
                      : category === 'training_module'
                        ? 'Ask about any training topic — safeguarding, medication, MCA…'
                        : category === 'cqc_report'
                          ? 'Ask about CQC findings, compliance gaps, or inspection preparation…'
                          : category === 'audit_report'
                            ? 'Ask about audit findings, AI recommendations, or outstanding actions…'
                            : category === 'business_continuity'
                              ? 'Ask about emergency procedures, contingency plans, or escalation contacts…'
                              : category === 'resident'
                                ? 'Ask about a resident, for example what they like or what helps when they are upset…'
                                : 'Ask about a policy, regulation, or HR matter…'
                }
                maxLength={1000}
                disabled={sending || category === null}
                aria-label="Query input"
                className="w-full rounded-lg border border-gray-300 py-3 pl-4 pr-11 text-sm outline-none transition-colors focus:border-teal focus:ring-2 focus:ring-teal/20 disabled:bg-neutral-light disabled:cursor-not-allowed"
              />
              {speechSupported && (
                <button
                  type="button"
                  onClick={speechState === 'listening' ? stopSpeech : startSpeech}
                  disabled={sending || category === null}
                  aria-label={speechState === 'listening' ? 'Stop listening' : 'Speak your question'}
                  title={speechState === 'listening' ? 'Stop listening' : 'Speak your question'}
                  className={`absolute right-2 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-md transition-colors disabled:opacity-30
                    ${speechState === 'listening'
                      ? 'bg-red-50 text-red-500 animate-pulse'
                      : 'text-neutral-mid hover:bg-gray-100 hover:text-teal'
                    }`}
                >
                  {speechState === 'listening' ? <MicOff size={15} /> : <Mic size={15} />}
                </button>
              )}
            </div>
            <button
              type="submit"
              disabled={sending || !input.trim() || category === null}
              aria-label="Send message"
              className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg bg-teal text-white transition-colors hover:bg-teal-dark disabled:opacity-40"
            >
              <Send size={16} />
            </button>
          </form>

          <p className="mt-2 text-center text-xs text-neutral-mid">
            {input.length > 800
              ? `${input.length}/1000 characters`
              : category === 'training_module'
                ? 'Responses draw on your training module knowledge base'
                : category === 'cqc_report'
                  ? 'Responses cross-reference your CQC report, policies, and the CQC framework'
                  : category === 'audit_report'
                    ? 'Responses draw on your completed audit reports and AI-generated recommendations'
                    : category === 'business_continuity'
                      ? 'Responses draw on your Business Continuity knowledge base entries'
                      : category === 'resident'
                        ? 'Answers come only from the resident profiles your home has written and approved'
                        : 'Responses are generated from your organisation\'s policies'}
          </p>
        </div>}

      </div>

      {/* Saved-policy reader (opened from the sidebar) */}
      {sidebarPolicy && session?.accessToken && (
        <PolicyViewer token={session.accessToken} policyId={sidebarPolicy} onClose={() => setSidebarPolicy(null)} onTalk={talkToPolicy} lang={chatSecond ? '2' : undefined} />
      )}
    </div>
  )
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function PolicyChatIntro({ title, questions, onSelect }: { title: string; questions: string[] | null; onSelect: (q: string) => void }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <div className="text-center">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-teal-light">
          <FileText className="text-teal" size={26} />
        </div>
        <h2 className="text-xl font-semibold text-neutral-dark">Ask about this policy</h2>
        <p className="mt-1 text-sm font-medium text-neutral-dark">{title}</p>
        <p className="mt-2 text-xs text-neutral-mid">Answers come straight from this policy. Tap a question to start, or type your own below.</p>
      </div>
      {questions === null ? (
        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-neutral-mid"><Spinner /> Preparing questions about this policy…</div>
      ) : questions.length > 0 ? (
        <div className="mt-6 flex flex-col gap-2">
          {questions.map((q, i) => (
            <button key={i} onClick={() => onSelect(q)} className="rounded-full border border-teal px-4 py-2.5 text-left text-sm text-teal transition-colors hover:bg-teal-light focus:outline-none focus:ring-2 focus:ring-teal focus:ring-offset-1">
              {q}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

// The topics offered when starting a new chat. Each maps to a document_category;
// a tile is greyed (visible but not selectable) when the tenant has no live
// documents uploaded in that category.
const CHAT_TOPICS: Array<{ key: DocumentCategory; Icon: typeof BookOpen; title: string; subtitle: string }> = [
  { key: 'internal_policy',     Icon: BookOpen,    title: 'Policies & Procedures', subtitle: 'Care, clinical & operational policies' },
  { key: 'staff_handbook',      Icon: Users,       title: 'Staff Handbook',        subtitle: 'HR, employment & staff guidance' },
  { key: 'cqc_report',          Icon: ShieldCheck, title: 'CQC Compliance',        subtitle: 'Inspection readiness & regulatory compliance' },
  { key: 'business_continuity', Icon: LifeBuoy,    title: 'Business Continuity',   subtitle: 'Emergency procedures & contingency plans' },
  { key: 'resident',            Icon: Heart,       title: 'This is me',            subtitle: 'Ask about the people you support' },
]

// Resident knowledge is retrieved under Policies & Procedures, so once a home has
// approved resident entries the topic advertises it. Without this staff have no way
// of knowing they can ask about a named resident at all — which was the whole point
// of adding the entries.
function topicTitleFor(key: DocumentCategory, base: string, hasResidents: boolean): string {
  return key === 'internal_policy' && hasResidents ? 'Policies, Procedures & Residents' : base
}
function topicSubtitleFor(key: DocumentCategory, base: string, hasResidents: boolean): string {
  return key === 'internal_policy' && hasResidents
    ? 'Care policies, procedures and resident information'
    : base
}

function CategorySelect({ onSelect, available, hasResidents }: { onSelect: (c: DocumentCategory) => void; available: string[] | null; hasResidents: boolean }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-8 px-4 py-12">
      <div className="text-center">
        <h2 className="text-2xl font-semibold text-neutral-dark">What would you like to ask about?</h2>
        <p className="mt-2 text-sm text-neutral-mid">Choose a knowledge area to get started</p>
      </div>
      <div className="grid w-full max-w-4xl grid-cols-1 gap-4 sm:grid-cols-2">
        {CHAT_TOPICS.filter(tp => tp.key !== 'resident' || (available !== null && available.includes('resident'))).map(({ key, Icon, title: baseTitle, subtitle: baseSubtitle }) => {
          const title    = topicTitleFor(key, baseTitle, hasResidents)
          const subtitle = topicSubtitleFor(key, baseSubtitle, hasResidents)
          // Until we know what's uploaded (available === null), keep tiles enabled.
          const enabled = available === null || available.includes(key)
          if (!enabled) {
            return (
              <div
                key={key}
                aria-disabled
                title="No documents have been uploaded in this category yet"
                className="flex cursor-not-allowed flex-col items-center gap-4 rounded-2xl border-2 border-gray-100 bg-gray-50 px-6 py-8 opacity-60"
              >
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-gray-100">
                  <Icon className="text-gray-400" size={28} />
                </div>
                <div className="text-center">
                  <p className="text-base font-semibold text-neutral-mid">{title}</p>
                  <p className="mt-1 text-xs text-neutral-mid">No documents uploaded yet</p>
                </div>
              </div>
            )
          }
          // "This is me" is about people rather than documents, so its card spans the full width in a warm colour of its own.
          const person = key === 'resident'
          return (
            <button
              key={key}
              onClick={() => onSelect(key)}
              className={person
                ? 'flex flex-col items-center gap-4 rounded-2xl border-2 border-rose-200 bg-rose-50 px-6 py-8 transition-all hover:border-rose-400 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-rose-400 focus:ring-offset-2 sm:col-span-2'
                : 'flex flex-col items-center gap-4 rounded-2xl border-2 border-gray-200 bg-white px-6 py-8 transition-all hover:border-teal hover:shadow-md focus:outline-none focus:ring-2 focus:ring-teal focus:ring-offset-2'}
            >
              <div className={`flex h-14 w-14 shrink-0 items-center justify-center rounded-full ${person ? 'bg-rose-100' : 'bg-teal-light'}`}>
                <Icon className={person ? 'text-rose-500' : 'text-teal'} size={28} />
              </div>
              <div className="text-center">
                <p className="text-base font-semibold text-neutral-dark">{title}</p>
                <p className="mt-1 text-xs text-neutral-mid">{subtitle}</p>
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function EmptyState({ category, onSelect, questions, rotateKey }: { category: DocumentCategory; onSelect: (q: string) => void; questions?: string[]; rotateKey?: string }) {
  const label = CATEGORY_LABELS[category]
  const pool = questions && questions.length ? questions : SUGGESTED[category]
  // Show up to 3, rotating which ones per new chat (rotateKey changes each time),
  // so a returning staff member isn't shown the same prompts every time.
  const starters = useMemo(() => {
    if (pool.length <= 3) return pool
    const arr = [...pool]
    for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]] }
    return arr.slice(0, 3)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, rotateKey])
  return (
    <div className="flex h-full flex-col items-center justify-center gap-8 text-center">
      <div>
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full bg-teal-light">
          <MessageSquare className="text-teal" size={30} />
        </div>
        <h2 className="text-2xl font-semibold text-neutral-dark">What would you like to know?</h2>
        <p className="mt-2 text-sm text-neutral-mid">{label.subtitle}</p>
      </div>
      <div className="flex flex-wrap justify-center gap-2">
        {starters.map(q => (
          <button
            key={q}
            onClick={() => onSelect(q)}
            className="rounded-full border border-teal px-4 py-2 text-sm text-teal transition-colors hover:bg-teal-light focus:outline-none focus:ring-2 focus:ring-teal focus:ring-offset-2"
          >
            {q}
          </button>
        ))}
      </div>
    </div>
  )
}

function MessageBubble({
  msg,
  userInitial,
  citationsExpanded,
  onToggleCitations,
  onSelectSuggestion,
  onRequestFullPolicy,
  fullPolicyRequested,
  onReadPolicy,
  langNames,
  sessionRef: ref,
  feedbackState,
  onSubmitFeedback,
  speechLang,
}: {
  msg:                 ChatMessage
  userInitial:         string
  citationsExpanded:   boolean
  onToggleCitations:   () => void
  onSelectSuggestion:  (q: string) => void
  onRequestFullPolicy: () => void
  fullPolicyRequested: boolean
  onReadPolicy:        (policyId: string) => void
  langNames:           Record<string, string>
  sessionRef?:         string
  feedbackState?:      'positive' | 'negative'
  onSubmitFeedback:    (queryId: string, rating: 'positive' | 'negative') => void
  speechLang:          string
}) {
  const [speaking, setSpeaking] = useState(false)
  // Read-aloud (TTS) of an answer — in the answer's own language (or the chosen
  // reply language). A real accessibility win for low-literacy staff.
  function speakMsg() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return
    if (speaking) { window.speechSynthesis.cancel(); setSpeaking(false); return }
    const tmp = document.createElement('div'); tmp.innerHTML = msg.content
    const text = (tmp.textContent || '').trim()
    if (!text) return
    window.speechSynthesis.cancel()
    const u = new SpeechSynthesisUtterance(text)
    u.lang = msg.language ? bcp47(msg.language) : speechLang
    u.onend = () => setSpeaking(false)
    u.onerror = () => setSpeaking(false)
    setSpeaking(true)
    window.speechSynthesis.speak(u)
  }

  if (msg.role === 'user') {
    return (
      <div className="flex items-end justify-end gap-3">
        <div className="max-w-[78%]">
          <div className="rounded-2xl rounded-br-sm bg-teal px-4 py-3 text-sm leading-relaxed text-white">
            {msg.content}
          </div>
          {msg.timestamp && (
            <p className="mt-1 text-right text-xs text-neutral-mid">
              {ref && <span className="mr-2 font-medium text-teal">{ref}</span>}
              {formatMsgTime(msg.timestamp)}
            </p>
          )}
        </div>
        <div
          aria-hidden
          className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-teal text-xs font-semibold text-white"
        >
          {userInitial}
        </div>
      </div>
    )
  }

  return (
    <div className="flex items-start gap-3">
      <div
        aria-hidden
        className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-teal-light"
      >
        <MessageSquare className="text-teal" size={15} />
      </div>

      <div className="min-w-0 max-w-[78%]">
        <div className="rounded-2xl rounded-bl-sm border border-gray-200 bg-white px-4 py-3">
          {msg.loading ? (
            <Spinner />
          ) : (
            <div
              className="message-content text-sm leading-relaxed text-neutral-dark"
              dangerouslySetInnerHTML={{ __html: msg.content }}
            />
          )}
        </div>
        {!msg.loading && (msg.timestamp || msg.content) && (
          <div className="mt-1 flex items-center gap-3">
            {msg.timestamp && <span className="text-xs text-neutral-mid">{formatMsgTime(msg.timestamp)}</span>}
            {msg.content && (
              <button onClick={speakMsg} className="flex items-center gap-1 text-xs text-neutral-mid transition-colors hover:text-teal" title={speaking ? 'Stop' : 'Listen'}>
                {speaking ? <Square size={11} /> : <Volume2 size={12} />} {speaking ? 'Stop' : 'Listen'}
              </button>
            )}
          </div>
        )}

        {msg.queryId && !msg.loading && (
          <div className="mt-2 flex items-center gap-2">
            <span className="text-xs text-gray-400">Was this helpful?</span>
            <button
              onClick={() => onSubmitFeedback(msg.queryId!, 'positive')}
              className={`rounded-full p-1 transition-colors ${
                feedbackState === 'positive'
                  ? 'bg-green-100 text-green-600'
                  : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600'
              }`}
              title="Helpful"
            >
              <ThumbsUp size={13} />
            </button>
            <button
              onClick={() => onSubmitFeedback(msg.queryId!, 'negative')}
              className={`rounded-full p-1 transition-colors ${
                feedbackState === 'negative'
                  ? 'bg-red-100 text-red-600'
                  : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600'
              }`}
              title="Could be better"
            >
              <ThumbsDown size={13} />
            </button>
          </div>
        )}

        {msg.language && !msg.loading && (
          <span className="mt-1.5 inline-block rounded-full bg-teal-light px-2.5 py-0.5 text-xs text-teal">
            🌐 {langNames[msg.language] ?? msg.language}
          </span>
        )}

        {((msg.citations?.length ?? 0) + (msg.manualSources?.length ?? 0) + (msg.referenceSources?.length ?? 0) + (msg.seedSources?.length ?? 0)) > 0 && !msg.loading && (() => {
          const total = (msg.citations?.length ?? 0) + (msg.manualSources?.length ?? 0) + (msg.referenceSources?.length ?? 0) + (msg.seedSources?.length ?? 0)
          return (
          <div className="mt-2">
            <button
              onClick={onToggleCitations}
              className="flex items-center gap-1 text-xs text-neutral-mid transition-colors hover:text-teal focus:outline-none"
              aria-expanded={citationsExpanded}
            >
              {citationsExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
              {total} source{total !== 1 ? 's' : ''} referenced
            </button>
            {citationsExpanded && (
              <div className="mt-1.5 space-y-1">
                {/* Company policies — the tenant's own documents, openable in full */}
                {msg.citations?.map(c => (
                  <div
                    key={c.policy_id}
                    className="flex items-center justify-between gap-2 rounded-md bg-teal-light px-3 py-1.5 text-xs text-teal"
                  >
                    <span className="min-w-0 truncate">{c.policy_name} — v{c.version}</span>
                    <button
                      onClick={() => onReadPolicy(c.policy_id)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-teal/30 bg-white px-2 py-1 font-medium text-teal transition-colors hover:bg-teal hover:text-white"
                    >
                      <FileText size={11} /> Read full policy
                    </button>
                  </div>
                ))}
                {/* Home knowledge — the tenant's own manually-added knowledge base entries */}
                {msg.manualSources?.map((m, i) => (
                  <div
                    key={`manual-${i}`}
                    className="flex items-center gap-2 rounded-md border border-yellow-300 bg-yellow-50 px-3 py-1.5 text-xs text-yellow-800"
                  >
                    <BookOpen size={11} className="shrink-0 text-yellow-600" />
                    <span className="min-w-0 truncate">{m.name}</span>
                    <span className="ml-auto shrink-0 rounded-full bg-yellow-100 px-1.5 py-0.5 text-[10px] font-medium text-yellow-700">Home knowledge</span>
                  </div>
                ))}
                {/* External references — regulations the policies quote, labelled as CareStream seeded (no outbound link) */}
                {msg.referenceSources?.map((r, i) => (
                  <div
                    key={`ref-${i}`}
                    className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs text-blue-700"
                  >
                    <BookOpen size={11} className="shrink-0 text-blue-500" />
                    <span className="min-w-0 truncate">{r.name}</span>
                    <span className="ml-auto shrink-0 rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">CareStream Seeded</span>
                  </div>
                ))}
                {/* CareStream pre-loaded guidance — platform-curated reference, no document to open */}
                {msg.seedSources?.map((s, i) => (
                  <div
                    key={`seed-${i}`}
                    className="flex items-center gap-2 rounded-md border border-purple-200 bg-purple-50 px-3 py-1.5 text-xs text-purple-800"
                  >
                    <Sparkles size={11} className="shrink-0 text-purple-500" />
                    <span className="min-w-0 truncate">{s.name}</span>
                    <span className="ml-auto shrink-0 rounded-full bg-purple-100 px-1.5 py-0.5 text-[10px] font-medium text-purple-700">CareStream guidance</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          )
        })()}

        {msg.photos && msg.photos.length > 0 && !msg.loading && <ChatPhotoRow photos={msg.photos} />}
        {msg.videos && msg.videos.length > 0 && !msg.loading && <ChatVideoRow videos={msg.videos} />}

        {msg.suggestedQuestions && msg.suggestedQuestions.length > 0 && !msg.loading && (
          <div className="mt-3">
            <p className="mb-1.5 text-xs font-medium text-neutral-mid">You may also want to ask:</p>
            <div className="flex flex-col gap-1.5">
              {msg.suggestedQuestions.map((q, i) => {
                const isRegulation = /\b(Act|Regulations?|Directive|GDPR|COSHH|RIDDOR|LOLER|PUWER|Code of Practice)\b/i.test(q)
                return (
                  <button
                    key={i}
                    onClick={() => onSelectSuggestion(q)}
                    className={
                      isRegulation
                        ? 'rounded-full border border-blue-400 px-3 py-1.5 text-left text-xs text-blue-600 transition-colors hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-1'
                        : 'rounded-full border border-teal px-3 py-1.5 text-left text-xs text-teal transition-colors hover:bg-teal-light focus:outline-none focus:ring-2 focus:ring-teal focus:ring-offset-1'
                    }
                  >
                    {q}
                  </button>
                )
              })}

              {!fullPolicyRequested && (msg.citations?.length ?? 0) > 0 && (
                <button
                  onClick={onRequestFullPolicy}
                  className="rounded-full border border-orange-400 px-3 py-1.5 text-left text-xs text-orange-600 transition-colors hover:bg-orange-50 focus:outline-none focus:ring-2 focus:ring-orange-400 focus:ring-offset-1"
                >
                  Would you like the full policy?
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// ─── FollowUpView ─────────────────────────────────────────────────────────────
// The specific questions the staff member got wrong (training + induction). Each
// gap can be closed two ways: "Just retry" (re-answer the same question) or
// "Learn & retry" (a short, policy-grounded micro-lesson then a fresh check
// question). Closing a gap either way clears it from here.

function FollowUpView({ token, userId, onChange, onTalkToPolicy, secondLang = null }: { token: string; userId: string; onChange?: () => void; onTalkToPolicy?: (policyId: string, title: string) => void; secondLang?: { name: string } | null }) {
  const api = createApiClient(token)
  const ck = hubKey('followup', userId)
  const cached = persistentCache.get<any[]>(ck)
  const [items,   setItems]   = useState<any[]>(cached ?? [])
  const [loading, setLoading] = useState(!cached)
  // Per-card second-language switch: the list stays in the first language; the
  // translated copy is fetched once, lazily, the first time any card is flipped —
  // so flipping a card never reloads the whole follow-up page.
  const [secondItems,  setSecondItems]  = useState<Record<string, any> | null>(null)
  const [loadingSecond, setLoadingSecond] = useState(false)

  const keyOf = (it: any) => `${it.source}:${it.enrollment_id}:${it.ref}`
  // Grouped by the course they came from (first appearance order), all closed to start with.
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set())
  const groups = (() => {
    const m = new Map<string, { key: string; source: string; topic: string; items: any[] }>()
    for (const it of items) {
      const key = `${it.source}:${it.enrollment_id}`
      if (!m.has(key)) m.set(key, { key, source: it.source, topic: it.topic ?? (it.source === 'training' ? 'Training' : 'Induction'), items: [] })
      m.get(key)!.items.push(it)
    }
    return [...m.values()]
  })()

  function load() {
    api.me.followUp().then(d => { setItems(d.items); persistentCache.set(ck, d.items) }).catch(() => {}).finally(() => setLoading(false))
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function ensureSecond() {
    if (secondItems || loadingSecond) return
    setLoadingSecond(true)
    try {
      const d = await api.me.followUp('2')
      const map: Record<string, any> = {}
      for (const x of d.items) map[keyOf(x)] = x
      setSecondItems(map)
    } catch { /* keep first language */ } finally { setLoadingSecond(false) }
  }

  if (loading) return <div className="flex-1 space-y-4 overflow-y-auto p-6">{[1, 2].map(i => <div key={i} className="h-36 animate-pulse rounded-xl bg-gray-100" />)}</div>

  if (items.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center">
        <CheckCircle2 size={36} className="text-green-300" />
        <p className="font-medium text-neutral-dark">Nothing to revisit</p>
        <p className="text-sm text-neutral-mid">You&apos;ve answered all your training and induction questions correctly. 🎉</p>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6">
      <div className="mx-auto max-w-5xl">
        <h2 className="mb-1 text-xl font-bold text-neutral-dark">Follow-up</h2>
        <p className="mb-5 text-sm text-neutral-mid">A few things to revisit. Learn the point, then answer — or just retry. Either way it clears from here.{secondLang ? ' Use the language button on a card to read just that one in your second language.' : ''}</p>
        {/* One accordion per course, closed until the person opens it. A person can have many questions to revisit, so they are grouped
            under the training they came from instead of listed all at once. */}
        <div className="space-y-3">
          {groups.map(g => {
            const open = openGroups.has(g.key)
            return (
              <div key={g.key} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                <button
                  type="button"
                  onClick={() => setOpenGroups(prev => { const n = new Set(prev); n.has(g.key) ? n.delete(g.key) : n.add(g.key); return n })}
                  aria-expanded={open}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-neutral-light/50"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-neutral-dark">{g.topic}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-xs text-neutral-mid">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${g.source === 'training' ? 'bg-teal/10 text-teal' : 'bg-indigo-50 text-indigo-500'}`}>{g.source === 'training' ? 'Training' : 'Induction'}</span>
                      {g.items.length} {g.items.length === 1 ? 'question' : 'questions'} to revisit
                    </span>
                  </span>
                  <ChevronDown size={18} className={`shrink-0 text-neutral-mid transition-transform ${open ? 'rotate-180' : ''}`} />
                </button>
                {open && (
                  <div className="space-y-4 border-t border-gray-100 bg-neutral-light/30 p-3 sm:p-4">
                    {g.items.map(it => (
                      <GapCard
                        key={keyOf(it)}
                        it={it}
                        token={token}
                        secondLang={secondLang}
                        secondIt={secondItems?.[keyOf(it)] ?? null}
                        onNeedSecond={ensureSecond}
                        loadingSecond={loadingSecond}
                        onTalkToPolicy={onTalkToPolicy}
                        onResolved={() => { setTimeout(() => { load(); onChange?.() }, 2200) }}
                      />
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// One knowledge gap: choose "Learn & retry" or "Just retry".
function GapCard({ it, token, onResolved, onTalkToPolicy, secondLang = null, secondIt = null, onNeedSecond, loadingSecond = false }: { it: any; token: string; onResolved: () => void; onTalkToPolicy?: (policyId: string, title: string) => void; secondLang?: { name: string } | null; secondIt?: any; onNeedSecond?: () => void | Promise<void>; loadingSecond?: boolean }) {
  const api = createApiClient(token)
  const [mode,        setMode]        = useState<'choose' | 'retry' | 'learn'>('choose')
  // Per-card second-language switch (session-only). Flips just this card — its
  // question, options and the lesson — without reloading the whole follow-up page.
  const [showSecond,  setShowSecond]  = useState(false)
  // "Learn & retry" plays as a stepped lesson, like My Training / Annual: an intro
  // screen with the thumbnail, then the lesson, then the check question.
  const [learnStep,   setLearnStep]   = useState<'intro' | 'lesson' | 'check'>('intro')
  const [lesson,      setLesson]      = useState<any>(null)
  const [lessonState, setLessonState] = useState<'idle' | 'loading' | 'error'>('idle')
  const [showAnswer,  setShowAnswer]  = useState(false)
  const [sel,         setSel]         = useState<number | null>(null)
  const [submitting,  setSubmitting]  = useState(false)
  const [result,      setResult]      = useState<'correct' | 'wrong' | null>(null)
  const [correctOpt,  setCorrectOpt]  = useState<number | null>(null)
  const [showRating,  setShowRating]  = useState(false)   // rate the lesson once resolved, before the card clears

  const badge = it.source === 'training'
    ? <span className="rounded-full bg-teal/10 px-2 py-0.5 text-[10px] font-semibold text-teal">Training</span>
    : <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-500">Induction</span>

  async function openLesson(startStep: 'intro' | 'lesson' = 'intro', useSecond = showSecond, force = false) {
    setMode('learn'); setLearnStep(startStep); setShowAnswer(false); setSel(null); setResult(null); setCorrectOpt(null)
    if (!force && (lesson || lessonState === 'loading')) return
    setLessonState('loading')
    try {
      const d = await api.me.followUpLesson({ source: it.source, ref: it.ref, enrollment_id: it.enrollment_id, lang: useSecond ? '2' : undefined })
      setLesson(d.lesson); setLessonState('idle')
    } catch { setLessonState('error') }
  }

  // The item to display — the second-language copy when this card is flipped. The
  // question/options/topic come from here; ids and answers stay language-independent.
  const view = showSecond && secondIt ? secondIt : it

  async function toggleSecond() {
    const next = !showSecond
    setShowSecond(next)
    setLesson(null); setLessonState('idle')   // lesson text is language-specific
    if (next) {
      api.me.recordLanguageSwitch({ area: 'followup', set_ref: it.ref, set_name: it.topic }).catch(() => {})
      if (!secondIt) await onNeedSecond?.()
    }
    if (mode === 'learn') openLesson(learnStep === 'intro' ? 'intro' : 'lesson', next, true)
  }

  const langBtn = secondLang ? (
    <button
      onClick={toggleSecond}
      disabled={loadingSecond}
      title={showSecond ? `Showing in ${secondLang.name}. Tap to read in English.` : `Read this one in ${secondLang.name} instead of English`}
      className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-0.5 text-[11px] font-medium disabled:opacity-50 ${showSecond ? 'border-teal bg-teal/10 text-teal' : 'border-gray-200 text-neutral-mid hover:border-teal/40 hover:text-teal'}`}
    >
      <Globe size={11} /> {showSecond ? '1st language' : secondLang.name}
    </button>
  ) : null

  // Thumbnail: the source training module's cover, or a friendly fallback for
  // induction follow-ups (which have no module image).
  const thumbSrc = it.image_url ? (apiAssetUrl(it.image_url) ?? '') : ''
  const Thumb = ({ className, iconSize }: { className: string; iconSize: number }) => (
    thumbSrc
      ? <img src={thumbSrc} alt="" className={`${className} object-cover`} />
      : <div className={`${className} flex items-center justify-center bg-gradient-to-br from-teal-light/70 to-teal/10`}><GraduationCap size={iconSize} className="text-teal" /></div>
  )

  // "Just retry" — re-answer the original question (existing grading path).
  async function submitRetry() {
    if (sel == null || submitting) return
    setSubmitting(true)
    try {
      let correct = false
      if (it.source === 'training') {
        const r = await api.training.saveAnswer(it.enrollment_id, { question_id: it.ref, answer_text: OPTION_LETTERS[sel] })
        correct = !!r.is_correct
      } else {
        const r: any = await api.onboarding.completeStep(it.enrollment_id, it.ref, { answer_text: String(sel) })
        correct = r?.progress?.answer_correct === true || r?.enrollment_complete === true
      }
      setResult(correct ? 'correct' : 'wrong')
      if (correct) {
        api.me.followUpResolved({ source: it.source, ref: it.ref, method: 'retry', label: it.text }).catch(() => {})
        setShowRating(true)
      }
    } catch { /* ignore */ } finally { setSubmitting(false) }
  }

  // "Learn & retry" — grade the fresh check question server-side.
  async function submitCheck() {
    if (sel == null || submitting) return
    setSubmitting(true)
    try {
      const r = await api.me.followUpLessonAnswer({ source: it.source, ref: it.ref, enrollment_id: it.enrollment_id, selected: sel })
      setCorrectOpt(typeof r.correct_option === 'number' ? r.correct_option : null)
      setResult(r.correct ? 'correct' : 'wrong')
      if (r.correct) {
        api.me.followUpResolved({ source: it.source, ref: it.ref, method: 'learn', label: it.text }).catch(() => {})
        setShowRating(true)
      }
    } catch { /* ignore */ } finally { setSubmitting(false) }
  }

  const optionRow = (opt: string, oi: number, name: string) => {
    const isSel = sel === oi
    const isAnsweredCorrect = result === 'correct'
    const showRight = result === 'wrong' && correctOpt === oi
    return (
      <label key={oi} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition
        ${showRight ? 'border-green-300 bg-green-50 text-green-800'
          : isSel && result === 'wrong' ? 'border-red-300 bg-red-50 text-red-700'
          : isSel ? 'border-teal bg-teal-light/30 text-neutral-dark'
          : 'border-gray-200 text-neutral-dark hover:border-teal/50'}`}>
        <input type="radio" name={name} checked={isSel} disabled={isAnsweredCorrect} onChange={() => { setSel(oi); setResult(null) }} className="accent-teal" />
        {opt}
        {showRight && <CheckCircle2 size={13} className="ml-auto text-green-500" />}
      </label>
    )
  }

  return (
    <div className={`overflow-hidden rounded-xl border bg-white shadow-sm ${result === 'wrong' ? 'border-red-200' : result === 'correct' ? 'border-green-200' : 'border-gray-200'}`}>

      {/* ── Learn & retry: stepped lesson (intro → lesson → check), styled like My Training / Annual ── */}
      {mode === 'learn' ? (
        <>
          {/* Intro: small thumbnail + title + Start (text follows the card's language) */}
          {learnStep === 'intro' && (
            <div className="p-5 text-center">
              <div className="mb-3 flex items-center justify-center gap-2">{badge}{langBtn}</div>
              <Thumb className="mx-auto mb-3 h-24 w-24 rounded-2xl" iconSize={34} />
              <h3 className="text-base font-bold text-neutral-dark">{view.topic}</h3>
              <p className="mx-auto mt-1 max-w-sm text-sm text-neutral-mid">{view.text}</p>
              <div className="mt-4 flex items-center justify-center gap-2">
                <button onClick={() => setLearnStep('lesson')} className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-5 py-2 text-sm font-semibold text-white hover:bg-teal/90"><GraduationCap size={15} /> Start lesson</button>
                <button onClick={() => setMode('choose')} className="rounded-lg border border-gray-200 px-4 py-2 text-sm text-neutral-mid hover:border-teal/40">Back</button>
              </div>
            </div>
          )}

          {/* Lesson */}
          {learnStep === 'lesson' && (
            <div className="p-5">
              <div className="mb-3 flex items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2">{badge}<span className="truncate text-xs text-neutral-mid">{view.topic}</span></div>{langBtn}</div>
              {lessonState === 'loading' && (
                <div className="flex items-center gap-2 py-6 text-sm text-neutral-mid"><Sparkles size={15} className="animate-pulse text-teal" /> Preparing your lesson…</div>
              )}
              {lessonState === 'error' && (
                <div className="py-4 text-sm text-neutral-mid">Couldn&apos;t build a lesson right now. <button onClick={() => { setMode('retry'); setResult(null); setSel(null) }} className="font-medium text-teal hover:underline">Just retry instead</button>.</div>
              )}
              {lesson && lessonState !== 'loading' && (
                <div className="space-y-4">
                  {/* Why */}
                  {lesson.why && (
                    <div className="flex gap-2.5 rounded-lg bg-amber-50 p-3.5">
                      <Lightbulb size={16} className="mt-0.5 shrink-0 text-amber-500" />
                      <div>
                        <p className="mb-0.5 text-xs font-semibold uppercase tracking-wide text-amber-600">Why this matters</p>
                        <p className="text-sm text-neutral-dark">{lesson.why}</p>
                      </div>
                    </div>
                  )}
                  {/* Key points */}
                  {Array.isArray(lesson.key_points) && lesson.key_points.length > 0 && (
                    <div>
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-mid">Remember</p>
                      <ul className="space-y-1.5">
                        {lesson.key_points.map((p: string, i: number) => (
                          <li key={i} className="flex gap-2 text-sm text-neutral-dark"><CheckCircle2 size={14} className="mt-0.5 shrink-0 text-teal" />{p}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {/* Scenario */}
                  {lesson.scenario?.situation && (
                    <div className="rounded-lg border border-gray-200 p-3.5">
                      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-neutral-mid">Picture this</p>
                      <p className="text-sm text-neutral-dark">{lesson.scenario.situation}</p>
                      {lesson.scenario.prompt && <p className="mt-2 text-sm font-medium text-neutral-dark">{lesson.scenario.prompt}</p>}
                      {!showAnswer
                        ? <button onClick={() => setShowAnswer(true)} className="mt-2 flex items-center gap-1 text-xs font-medium text-teal hover:underline"><ChevronDown size={13} /> Show the right approach</button>
                        : lesson.scenario.answer && <p className="mt-2 rounded-md bg-teal-light/30 p-2.5 text-sm text-neutral-dark">{lesson.scenario.answer}</p>}
                    </div>
                  )}
                  {/* Ask about this policy */}
                  {lesson.policy_id && onTalkToPolicy && (
                    <button onClick={() => onTalkToPolicy(lesson.policy_id, lesson.policy_title || 'this policy')} className="flex items-center gap-1.5 text-xs font-medium text-teal hover:underline">
                      <MessageSquare size={13} /> Ask about {lesson.policy_title || 'this policy'}
                    </button>
                  )}
                  {/* Step nav */}
                  <div className="flex items-center justify-between border-t border-gray-100 pt-3">
                    <button onClick={() => setLearnStep('intro')} className="text-xs text-neutral-mid hover:text-teal">Back</button>
                    <button onClick={() => setLearnStep('check')} className="inline-flex items-center gap-1.5 rounded-lg bg-teal px-5 py-2 text-sm font-semibold text-white hover:bg-teal/90">Continue to the question</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Check */}
          {learnStep === 'check' && (
            <div className="p-5">
              <div className="mb-3 flex items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2">{badge}<span className="truncate text-xs text-neutral-mid">{view.topic}</span></div>{langBtn}</div>
              {lesson?.check?.question ? (
                <div className="rounded-lg border border-teal/30 bg-teal-light/10 p-4">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-teal"><Sparkles size={13} /> Check your understanding</p>
                  <p className="mb-3 text-sm font-medium text-neutral-dark">{lesson.check.question}</p>
                  <div className="space-y-1.5">{lesson.check.options.map((opt: string, oi: number) => optionRow(opt, oi, `check-${it.ref}`))}</div>
                  {result !== 'correct' && (
                    <button onClick={submitCheck} disabled={sel == null || submitting} className="mt-3 rounded-lg bg-teal px-4 py-1.5 text-xs font-medium text-white hover:bg-teal/90 disabled:opacity-50">
                      {submitting ? 'Checking…' : result === 'wrong' ? 'Try again' : 'Submit answer'}
                    </button>
                  )}
                  {result === 'correct' && <div className="mt-3 flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2.5 text-sm font-semibold text-green-700"><CheckCircle2 size={16} className="shrink-0" /> Correct — well done! This one&apos;s now cleared.</div>}
                  {result === 'correct' && showRating && <div className="mt-3"><TrainingRatingCard token={token} area="followup" refId={`${it.source}:${it.ref}`} title="Was this helpful?" onDone={onResolved} /></div>}
                  {result === 'wrong'   && <div className="mt-3 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-700"><XCircle size={16} className="shrink-0" /> Not quite — the correct answer is highlighted in green. Have another go.</div>}
                </div>
              ) : (
                <div className="py-4 text-sm text-neutral-mid">No check question available. <button onClick={() => { setMode('retry'); setResult(null); setSel(null) }} className="font-medium text-teal hover:underline">Just retry instead</button>.</div>
              )}
              {result !== 'correct' && lesson?.check?.question && (
                <button onClick={() => setLearnStep('lesson')} className="mt-3 text-xs text-neutral-mid hover:text-teal">Back to the lesson</button>
              )}
            </div>
          )}
        </>
      ) : (
        /* ── Choose / Just-retry (thumbnail beside the question) ── */
        <div className="p-5">
          <div className="flex gap-3">
            <Thumb className="h-14 w-14 shrink-0 rounded-lg" iconSize={22} />
            <div className="min-w-0 flex-1">
              <div className="mb-2 flex items-center justify-between gap-2"><div className="flex min-w-0 items-center gap-2">{badge}<span className="truncate text-xs text-neutral-mid">{view.topic}</span></div>{langBtn}</div>

              {mode === 'choose' && (
                <>
                  <p className="mb-3 text-sm font-medium text-neutral-dark">{view.text}</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => openLesson()} className="flex items-center gap-1.5 rounded-lg bg-teal px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal/90">
                      <GraduationCap size={14} /> Learn &amp; retry
                    </button>
                    <button onClick={() => { setMode('retry'); setResult(null); setSel(null) }} className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-neutral-mid hover:border-teal/40 hover:text-teal">
                      Just retry
                    </button>
                  </div>
                </>
              )}

              {mode === 'retry' && (
                <>
                  <p className="mb-3 text-sm font-medium text-neutral-dark">{view.text}</p>
                  <div className="space-y-1.5">{view.options.map((opt: string, oi: number) => optionRow(opt, oi, `retry-${it.ref}`))}</div>
                  {result !== 'correct' && (
                    <button onClick={submitRetry} disabled={sel == null || submitting} className="mt-3 rounded-lg bg-teal px-4 py-1.5 text-xs font-medium text-white hover:bg-teal/90 disabled:opacity-50">
                      {submitting ? 'Checking…' : result === 'wrong' ? 'Try again' : 'Submit answer'}
                    </button>
                  )}
                  {result === 'correct' && <div className="mt-3 flex items-center gap-2 rounded-lg bg-green-50 px-3 py-2.5 text-sm font-semibold text-green-700"><CheckCircle2 size={16} className="shrink-0" /> Correct — well done! This one&apos;s now cleared.</div>}
                  {result === 'correct' && showRating && <div className="mt-3"><TrainingRatingCard token={token} area="followup" refId={`${it.source}:${it.ref}`} title="Was this helpful?" onDone={onResolved} /></div>}
                  {result === 'wrong'   && <div className="mt-3 flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-700"><XCircle size={16} className="shrink-0" /> Not quite. <button onClick={() => openLesson('lesson')} className="inline-flex items-center gap-1 font-semibold underline"><Lightbulb size={13} /> Learn the point</button></div>}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ─── TrainingView ─────────────────────────────────────────────────────────────

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const

function TrainingView({ token, userId, secondLang = null }: { token: string; userId: string; secondLang?: { name: string } | null }) {
  const api = createApiClient(token)

  const ck = hubKey('my-training', userId)
  const cachedEnr = persistentCache.get<any[]>(ck)
  const [enrollments, setEnrollments] = useState<any[]>(cachedEnr ?? [])
  const [loading,     setLoading]     = useState(!cachedEnr)  // instant from cache, revalidate
  // enrollmentId → questionId → selected letter
  const [selected,   setSelected]    = useState<Record<string, Record<string, string>>>({})
  // questionId → immediate result from server (for showing correct option on wrong answers)
  const [feedback,   setFeedback]    = useState<Record<string, { is_correct: boolean; correct_option: number | null }>>({})
  const [submitting, setSubmitting]  = useState<string | null>(null) // questionId
  const [completing, setCompleting]  = useState<string | null>(null) // enrollmentId
  // questionIds where user clicked "Try again" (hides saved answer, shows MCQ)
  const [retrying,   setRetrying]    = useState<Set<string>>(new Set())
  // enrollmentIds expanded in the module accordion (collapsed by default when >1)
  const [openIds,    setOpenIds]     = useState<Set<string>>(new Set())
  // A statutory module that has a scenario lesson plays through the rich stepped
  // player (same as Annual training), via the annual TakeModule/CertView.
  const [taking,     setTaking]      = useState<{ mode: 'take'; id: string; name: string } | { mode: 'cert'; id: string } | null>(null)
  // Pre-built courses (platform library, rich lesson player) also live under My
  // Training — CPD approved courses have their own hub area. Fetched from the same
  // endpoint as CPD courses and split by tier.
  const [courses, setCourses] = useState<any[]>(persistentCache.get<any[]>(hubKey('prebuilt-courses', userId)) ?? [])
  // Per-question second-language aid: flip an individual question into the 2nd
  // language to understand it; the rest of the module stays in the first language.
  const [langByQ, setLangByQ] = useState<Record<string, boolean>>({})
  // Lazily-fetched second-language copy of the enrollments (by id) so a flipped
  // question can show its translated text/options. Answers use language-independent
  // letters, so submission is unchanged.
  const [secondEnr,  setSecondEnr]   = useState<Record<string, any> | null>(null)
  const [loadingLang, setLoadingLang] = useState(false)
  const [canSuggest,  setCanSuggest]  = useState(false)
  const [langCode,    setLangCode]    = useState('eng')
  const [canSuggest2, setCanSuggest2] = useState(false)
  const [langCode2,   setLangCode2]   = useState('eng')
  function toggleModule(id: string) {
    setOpenIds(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  }
  function ensureSecond() {
    if (secondEnr || loadingLang) return
    setLoadingLang(true)
    api.training.myEnrollments('2')
      .then(d => { const map: Record<string, any> = {}; for (const e of d.enrollments) map[e.id] = e; setSecondEnr(map); setCanSuggest2(!!d.can_suggest); setLangCode2(d.lang_code ?? 'eng') })
      .catch(() => {}).finally(() => setLoadingLang(false))
  }
  function toggleQ(enrollmentId: string, questionId: string, setName?: string) {
    if (!langByQ[questionId]) { ensureSecond(); api.me.recordLanguageSwitch({ area: 'training', set_ref: enrollmentId, set_name: setName }).catch(() => {}) }
    setLangByQ(prev => ({ ...prev, [questionId]: !prev[questionId] }))
  }
  // The 2nd-language copy of a question (matched by id) when the learner flipped it.
  function qView(enrollmentId: string, question: any) {
    if (!langByQ[question.id]) return question
    const q2 = (secondEnr?.[enrollmentId]?.module?.questions ?? []).find((q: any) => q.id === question.id)
    return q2 ?? question
  }

  async function load() {
    try {
      const d = await api.training.myEnrollments()
      setEnrollments(d.enrollments)
      setCanSuggest(!!d.can_suggest); setLangCode(d.lang_code ?? 'eng')
      persistentCache.set(ck, d.enrollments)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  async function submitAnswer(enrollmentId: string, questionId: string) {
    const letter = selected[enrollmentId]?.[questionId]
    if (!letter || submitting) return
    setSubmitting(questionId)
    try {
      const result = await api.training.saveAnswer(enrollmentId, { question_id: questionId, answer_text: letter })
      setFeedback(prev => ({ ...prev, [questionId]: { is_correct: result.is_correct, correct_option: result.correct_option } }))
      setRetrying(prev => { const n = new Set(prev); n.delete(questionId); return n })
      const d = await api.training.myEnrollments()
      setEnrollments(d.enrollments)
    } catch {
      // keep MCQ visible on error
    } finally {
      setSubmitting(null)
    }
  }

  async function completeModule(enrollmentId: string) {
    setCompleting(enrollmentId)
    try {
      await api.training.complete(enrollmentId)
      const d = await api.training.myEnrollments()
      setEnrollments(d.enrollments)
    } finally {
      setCompleting(null)
    }
  }

  function toggleRetry(questionId: string) {
    setRetrying(prev => {
      const n = new Set(prev)
      if (n.has(questionId)) n.delete(questionId); else n.add(questionId)
      return n
    })
  }

  // eslint-disable-next-line react-hooks/rules-of-hooks
  useEffect(() => {
    api.me.annualTraining.list()
      .then(d => { const c = d.items.filter((it: any) => it.tier !== 'cpd'); setCourses(c); persistentCache.set(hubKey('prebuilt-courses', userId), c) })
      .catch(() => {})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  if (taking?.mode === 'take') return <TakeModule token={token} id={taking.id} name={taking.name} backLabel="My Training" secondLang={secondLang} switchArea="training" onExit={(toCert) => { setTaking(toCert ? { mode: 'cert', id: taking.id } : null); load() }} />
  if (taking?.mode === 'cert') return <CertView token={token} id={taking.id} backLabel="My Training" onExit={() => { setTaking(null); load() }} />

  if (loading) {
    return (
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {[1, 2].map(i => <div key={i} className="h-36 animate-pulse rounded-xl bg-gray-100" />)}
      </div>
    )
  }

  if (enrollments.length === 0 && courses.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center">
        <Brain size={36} className="text-gray-200" />
        <p className="font-medium text-neutral-dark">No training assigned</p>
        <p className="text-sm text-neutral-mid">Your manager will enrol you in training modules when they&apos;re ready for you.</p>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6">
      <div className="mx-auto max-w-5xl">
        <h2 className="mb-4 text-xl font-bold text-neutral-dark">My Training</h2>

        {/* Pre-built courses — full lesson-and-assessment courses from the CareStream
            library. Open in the same rich player; passing issues a certificate. */}
        {courses.length > 0 && (
          <div className="mb-6">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-neutral-mid">Courses</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {courses.map((it: any) => {
                const done = it.status === 'complete' && it.state !== 'overdue' && it.state !== 'due_soon'
                return (
                  <div key={it.enrollment_id} className="flex items-center gap-3 rounded-xl border border-gray-200 bg-white p-3.5 shadow-sm">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-neutral-dark">{it.name}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-neutral-mid">
                        {done
                          ? <span className="rounded-full bg-green-50 px-1.5 py-0.5 font-medium text-green-600">Completed</span>
                          : it.state === 'overdue'
                            ? <span className="rounded-full bg-red-50 px-1.5 py-0.5 font-medium text-red-600">Overdue</span>
                            : it.state === 'due_soon'
                              ? <span className="rounded-full bg-amber-50 px-1.5 py-0.5 font-medium text-amber-600">Renewal due</span>
                              : it.status === 'in_progress'
                                ? <span className="rounded-full bg-amber-50 px-1.5 py-0.5 font-medium text-amber-600">In progress</span>
                                : <span className="rounded-full bg-gray-100 px-1.5 py-0.5 font-medium">To do</span>}
                        {it.requires_practical && <span className="rounded-full bg-amber-50 px-1.5 py-0.5 font-medium text-amber-600">+ practical</span>}
                      </p>
                    </div>
                    {done ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button onClick={() => setTaking({ mode: 'cert', id: it.enrollment_id })} className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-neutral-dark hover:bg-neutral-light">Certificate</button>
                        <button onClick={() => setTaking({ mode: 'take', id: it.enrollment_id, name: it.name })} className="rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-neutral-dark hover:bg-neutral-light">Review</button>
                      </div>
                    ) : (
                      <button onClick={() => setTaking({ mode: 'take', id: it.enrollment_id, name: it.name })} className="shrink-0 rounded-lg bg-teal px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal/90">
                        {it.status === 'in_progress' ? 'Continue' : it.state === 'overdue' || it.state === 'due_soon' ? 'Renew' : 'Start'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Snapshot */}
        {(() => {
          const toDo   = enrollments.filter(e => ['not_started', 'expired'].includes(e.status)).length
          const inProg = enrollments.filter(e => e.status === 'in_progress').length
          const done   = enrollments.filter(e => e.status === 'complete').length
          let answered = 0, correct = 0
          for (const e of enrollments) { const a = Array.isArray(e.answers) ? e.answers : []; answered += a.length; correct += a.filter((x: any) => x.is_correct).length }
          const avg = answered > 0 ? Math.round((correct / answered) * 100) : null
          return (
            <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-gray-200 bg-white p-3 text-center">
                <p className={`text-2xl font-bold ${toDo > 0 ? 'text-amber-600' : 'text-gray-300'}`}>{toDo}</p>
                <p className="mt-0.5 text-xs text-neutral-mid">To do</p>
              </div>
              <div className="rounded-xl border border-gray-200 bg-white p-3 text-center">
                <p className="text-2xl font-bold text-blue-600">{inProg}</p>
                <p className="mt-0.5 text-xs text-neutral-mid">In progress</p>
              </div>
              <div className="rounded-xl border border-gray-200 bg-white p-3 text-center">
                <p className="text-2xl font-bold text-green-600">{done}</p>
                <p className="mt-0.5 text-xs text-neutral-mid">Completed</p>
              </div>
              <div className="rounded-xl border border-gray-200 bg-white p-3 text-center">
                <p className={`text-2xl font-bold ${avg !== null ? (avg >= 60 ? 'text-green-600' : 'text-orange-600') : 'text-gray-300'}`}>{avg !== null ? `${avg}%` : '—'}</p>
                <p className="mt-0.5 text-xs text-neutral-mid">Avg score</p>
              </div>
            </div>
          )
        })()}

        <div className="space-y-6">
          {enrollments.map(enrollment => {
            // Base (first-language) question list; individual questions flip to the
            // 2nd language on their own toggle. Progress/answers stay language-independent.
            const questions   = (Array.isArray(enrollment.module?.questions) ? enrollment.module.questions : []) as Array<{ id: string; text: string; options: string[] }>
            const answers     = Array.isArray(enrollment.answers) ? enrollment.answers : []
            const totalQs     = questions.length
            const answeredQs  = answers.length
            const correctQs   = answers.filter((a: any) => a.is_correct).length
            const pct         = totalQs > 0 ? Math.round((answeredQs / totalQs) * 100) : 0
            const answeredIds = new Set(answers.map((a: any) => a.question_id))
            const allAnswered = totalQs > 0 && questions.every(q => answeredIds.has(q.id))
            // Accordion: collapse modules when several are assigned; a lone module stays open.
            const multi      = enrollments.length > 1
            const isExpanded = !multi || openIds.has(enrollment.id)

            const STATUS_STYLES: Record<string, string> = {
              not_started: 'bg-gray-100 text-neutral-mid',
              in_progress:  'bg-amber-100 text-amber-700',
              complete:     'bg-green-100 text-green-700',
              expired:      'bg-red-100 text-red-600',
            }
            const STATUS_LABELS: Record<string, string> = {
              not_started: 'Not started',
              in_progress:  'In progress',
              complete:     'Complete',
              expired:      'Expired',
            }
            const categoryBadge = enrollment.module.category === 'statutory'
              ? 'bg-blue-100 text-blue-700'
              : 'bg-purple-100 text-purple-700'

            // Scenario-based modules play through the rich stepped player (lesson then
            // assessment), the same as Annual training — same card layout (thumbnail +
            // Start/Continue/Review on the right), not the inline question list.
            if (enrollment.has_lesson) {
              const isDone = enrollment.status === 'complete'
              return (
                <div key={enrollment.id} className="rounded-xl border border-gray-200 bg-white">
                <div className="flex flex-wrap items-center gap-3 p-4">
                  {enrollment.module.illustration_url && <img src={apiAssetUrl(enrollment.module.illustration_url) ?? ''} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />}
                  {isDone ? <CheckCircle2 size={18} className="shrink-0 text-green-500" />
                    : enrollment.status === 'expired' ? <AlertTriangle size={18} className="shrink-0 text-red-500" />
                    : enrollment.status === 'in_progress' ? <Clock size={18} className="shrink-0 text-amber-500" />
                    : <Circle size={18} className="shrink-0 text-gray-300" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-neutral-dark">{enrollment.module.name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className={`rounded-full px-1.5 py-0.5 text-xs font-medium capitalize ${categoryBadge}`}>{enrollment.module.category}</span>
                      <span className={`rounded-full px-1.5 py-0.5 text-xs font-medium ${STATUS_STYLES[enrollment.status] ?? STATUS_STYLES.not_started}`}>{STATUS_LABELS[enrollment.status] ?? enrollment.status}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {isDone && <button onClick={() => setTaking({ mode: 'cert', id: enrollment.id })} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-neutral-dark hover:border-teal/40 hover:text-teal"><Award size={12} /> Certificate</button>}
                    <button onClick={() => setTaking({ mode: 'take', id: enrollment.id, name: enrollment.module.name })} className="rounded-lg bg-teal px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal/90">
                      {isDone ? 'Review' : enrollment.status === 'in_progress' ? 'Continue' : 'Start'}
                    </button>
                  </div>
                </div>
                {isDone && !enrollment.rated && (
                  <div className="border-t border-gray-100 p-4">
                    <TrainingRatingCard token={token} area="training" refId={enrollment.id} />
                  </div>
                )}
                </div>
              )
            }

            return (
              <div key={enrollment.id} className="rounded-xl border border-gray-200 bg-white shadow-sm">
                {/* Module header — tap to expand/collapse when several modules are assigned */}
                <div
                  className={`border-b border-gray-100 px-5 py-4 ${multi ? 'cursor-pointer select-none hover:bg-neutral-light/40' : ''}`}
                  onClick={multi ? () => toggleModule(enrollment.id) : undefined}
                  role={multi ? 'button' : undefined}
                  aria-expanded={multi ? isExpanded : undefined}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-neutral-dark">{enrollment.module.name}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${categoryBadge}`}>
                          {enrollment.module.category}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[enrollment.status] ?? STATUS_STYLES.not_started}`}>
                          {STATUS_LABELS[enrollment.status] ?? enrollment.status}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-neutral-mid">{answeredQs}/{totalQs} answered</span>
                      {multi && (isExpanded ? <ChevronUp size={16} className="text-neutral-mid" /> : <ChevronDown size={16} className="text-neutral-mid" />)}
                    </div>
                  </div>
                  {/* Progress bar */}
                  <div className="mt-3 h-1.5 w-full rounded-full bg-gray-100">
                    <div className="h-1.5 rounded-full bg-teal transition-all" style={{ width: `${pct}%` }} />
                  </div>
                  {answeredQs > 0 && (
                    <p className="mt-1 text-xs text-neutral-mid">
                      {correctQs}/{answeredQs} correct ({answeredQs > 0 ? Math.round((correctQs / answeredQs) * 100) : 0}%)
                    </p>
                  )}
                  {enrollment.due_date && enrollment.status !== 'complete' && (
                    <p className="mt-1 text-xs text-neutral-mid">
                      Due: {new Date(enrollment.due_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                    </p>
                  )}
                </div>

                {isExpanded && (<>
                {/* Questions */}
                <div className="divide-y divide-gray-50 px-5">
                  {questions.map((question, qi) => {
                    const existingAnswer = answers.find((a: any) => a.question_id === question.id)
                    const isRetrying     = retrying.has(question.id)
                    const pendingFeedback = feedback[question.id]
                    const currentSel     = selected[enrollment.id]?.[question.id]
                    // Per-question second-language aid: this individual question flips to
                    // the 2nd language only while its own toggle is on.
                    const qv             = qView(enrollment.id, question)
                    const opts: string[] = Array.isArray(qv.options) ? qv.options : []

                    const showAnsweredState = existingAnswer && !isRetrying

                    return (
                      <div key={question.id} className="py-4">
                        <div className="mb-3 flex items-start justify-between gap-2">
                          <p className="text-sm font-medium text-neutral-dark">
                            <span className="mr-1.5 font-bold text-teal">{qi + 1}.</span>
                            {qv.text}
                          </p>
                          {secondLang && (
                            <button
                              onClick={() => toggleQ(enrollment.id, question.id, enrollment.module.name)}
                              disabled={loadingLang && !langByQ[question.id]}
                              title={langByQ[question.id] ? `Showing in ${secondLang.name}. Tap to read in your first language.` : `Read this question in ${secondLang.name}`}
                              className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium disabled:opacity-50 ${langByQ[question.id] ? 'border-teal bg-teal/10 text-teal' : 'border-gray-200 text-neutral-mid hover:border-teal/40 hover:text-teal'}`}
                            >
                              <Globe size={12} /> {langByQ[question.id] ? '1st language' : secondLang.name}
                            </button>
                          )}
                        </div>

                        {opts.length === 0 ? (
                          /* ── No answer options set yet ── */
                          <p className="rounded-lg bg-neutral-light/60 px-3 py-2 text-xs italic text-neutral-mid">Answer options for this question haven&apos;t been added yet — your manager will set them before you&apos;re assessed.</p>
                        ) : showAnsweredState ? (
                          /* ── Answered state ── */
                          <div className="space-y-2">
                            {opts.map((opt, oi) => {
                              const letter      = OPTION_LETTERS[oi]
                              const wasSelected = existingAnswer.answer_text === letter
                              const isCorrect   = existingAnswer.is_correct
                              const correctIdx  = pendingFeedback?.correct_option
                              const isCorrectOpt = correctIdx !== null && correctIdx !== undefined && oi === correctIdx

                              let rowStyle = 'rounded-lg border border-gray-200 bg-gray-50 px-3 py-2'
                              if (wasSelected && isCorrect)  rowStyle = 'rounded-lg border border-green-300 bg-green-50 px-3 py-2'
                              if (wasSelected && !isCorrect) rowStyle = 'rounded-lg border border-red-300 bg-red-50 px-3 py-2'
                              if (!wasSelected && isCorrectOpt) rowStyle = 'rounded-lg border border-green-200 bg-green-50/60 px-3 py-2'

                              return (
                                <div key={letter} className={rowStyle}>
                                  <span className="text-xs font-semibold text-neutral-mid mr-2">{letter}.</span>
                                  <span className="text-sm text-neutral-dark">{opt}</span>
                                  {wasSelected && isCorrect  && <CheckCircle2 size={13} className="ml-2 inline text-green-500" />}
                                  {wasSelected && !isCorrect && <XCircle      size={13} className="ml-2 inline text-red-500" />}
                                  {!wasSelected && isCorrectOpt && <span className="ml-2 text-xs text-green-600 font-medium">← correct</span>}
                                </div>
                              )
                            })}

                            <div className="flex items-center gap-3 pt-1">
                              {existingAnswer.is_correct ? (
                                <span className="flex items-center gap-1 text-xs font-medium text-green-600">
                                  <CheckCircle2 size={13} /> Correct
                                </span>
                              ) : (
                                <span className="flex items-center gap-1 text-xs font-medium text-red-500">
                                  <XCircle size={13} /> Incorrect
                                  {pendingFeedback?.correct_option !== null && pendingFeedback?.correct_option !== undefined
                                    ? ` — correct answer: ${OPTION_LETTERS[pendingFeedback.correct_option]}. ${opts[pendingFeedback.correct_option] ?? ''}`
                                    : ''}
                                </span>
                              )}
                              {!existingAnswer.is_correct && (
                                <button
                                  onClick={() => toggleRetry(question.id)}
                                  className="text-xs text-teal underline hover:no-underline"
                                >
                                  Try again
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          /* ── MCQ input state ── */
                          <div className="space-y-2">
                            {opts.map((opt, oi) => {
                              const letter     = OPTION_LETTERS[oi]
                              const isSelected = currentSel === letter
                              return (
                                <label
                                  key={letter}
                                  className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors
                                    ${isSelected
                                      ? 'border-teal bg-teal-light'
                                      : 'border-gray-200 bg-gray-50 hover:border-teal/50 hover:bg-teal-light/40'
                                    }`}
                                >
                                  <input
                                    type="radio"
                                    name={`${enrollment.id}-${question.id}`}
                                    value={letter}
                                    checked={isSelected}
                                    onChange={() => setSelected(prev => ({
                                      ...prev,
                                      [enrollment.id]: { ...(prev[enrollment.id] ?? {}), [question.id]: letter },
                                    }))}
                                    className="accent-teal"
                                  />
                                  <span className="text-xs font-semibold text-neutral-mid">{letter}.</span>
                                  <span className="text-sm text-neutral-dark">{opt}</span>
                                </label>
                              )
                            })}

                            {pendingFeedback && (
                              <p className={`flex items-center gap-1 text-xs font-medium pt-1
                                ${pendingFeedback.is_correct ? 'text-green-600' : 'text-red-500'}`}>
                                {pendingFeedback.is_correct
                                  ? <><CheckCircle2 size={13} /> Correct — well done!</>
                                  : <><XCircle size={13} /> Incorrect
                                    {pendingFeedback.correct_option !== null && pendingFeedback.correct_option !== undefined
                                      ? ` — correct answer: ${OPTION_LETTERS[pendingFeedback.correct_option]}. ${opts[pendingFeedback.correct_option] ?? ''}`
                                      : ''}
                                  </>
                                }
                              </p>
                            )}

                            <button
                              onClick={() => submitAnswer(enrollment.id, question.id)}
                              disabled={!currentSel || submitting === question.id}
                              className="mt-2 rounded-lg bg-teal px-4 py-1.5 text-xs font-medium text-white hover:bg-teal/90 disabled:opacity-40"
                            >
                              {submitting === question.id ? 'Checking…' : 'Submit answer'}
                            </button>
                          </div>
                        )}
                        {(() => {
                          const flipped = !!langByQ[question.id]
                          const canSug = flipped ? canSuggest2 : canSuggest
                          const lc = flipped ? langCode2 : langCode
                          const src = qv.source_en
                          if (!canSug || !src) return null
                          return (
                            <SuggestTranslation token={token} langCode={lc} contextLabel={enrollment.module.name}
                              fields={[
                                { label: 'Question', source: src.text, current: qv.text, kind: 'question', multiline: true },
                                ...(opts as string[]).map((opt: string, oi: number) => ({ label: `Answer ${oi + 1}`, source: src.options[oi], current: opt, kind: 'option' })),
                              ]} />
                          )
                        })()}
                      </div>
                    )
                  })}
                </div>

                {/* Footer: complete button or completion banner */}
                {enrollment.status === 'complete' ? (
                  <>
                  <div className="flex items-center gap-2 border-t border-green-50 bg-green-50/50 px-5 py-3 rounded-b-xl">
                    <CheckCircle2 size={15} className="text-green-500" />
                    <p className="text-sm font-medium text-green-700">Module complete — well done!</p>
                    {enrollment.completed_at && (
                      <span className="ml-auto text-xs text-neutral-mid">
                        {new Date(enrollment.completed_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </span>
                    )}
                  </div>
                  {!enrollment.rated && (
                    <div className="border-t border-gray-100 px-5 py-4">
                      <TrainingRatingCard token={token} area="training" refId={enrollment.id} />
                    </div>
                  )}
                  </>
                ) : null}
                {enrollment.status !== 'complete' && allAnswered ? (
                  <div className="border-t border-gray-100 px-5 py-4 rounded-b-xl">
                    <p className="mb-2 text-xs text-neutral-mid">You&apos;ve answered all questions — ready to mark this module complete?</p>
                    <button
                      onClick={() => completeModule(enrollment.id)}
                      disabled={completing === enrollment.id}
                      className="rounded-lg bg-teal px-5 py-2 text-sm font-medium text-white hover:bg-teal/90 disabled:opacity-50"
                    >
                      {completing === enrollment.id ? 'Marking complete…' : 'Mark module complete'}
                    </button>
                  </div>
                ) : null}
                </>)}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ─── InductionView ────────────────────────────────────────────────────────────

function InductionView({ token, userId, onSavedChange, onTalkToPolicy, secondLang = null }: { token: string; userId: string; onSavedChange?: () => void; onTalkToPolicy?: (policyId: string, title: string) => void; secondLang?: { name: string } | null }) {
  const api = createApiClient(token)
  const ck = hubKey('induction', userId)
  const cachedInd = persistentCache.get<any[]>(ck)
  const [enrollments, setEnrollments] = useState<any[]>(cachedInd ?? [])
  const [loading,     setLoading]     = useState(!cachedInd)
  const [canSuggest,  setCanSuggest]  = useState(false)
  const [langCode,    setLangCode]    = useState('eng')
  const [canSuggest2, setCanSuggest2] = useState(false)
  const [langCode2,   setLangCode2]   = useState('eng')
  const [completing,  setCompleting]  = useState<string | null>(null)
  const [answers,     setAnswers]     = useState<Record<string, string>>({})
  const [viewer,      setViewer]      = useState<{ policyId: string; stepId: string; enrollmentId: string } | null>(null)
  const [savedSet,    setSavedSet]    = useState<Set<string>>(new Set())
  // Each induction flow is a default-closed accordion, so the list reads like the
  // training cards; click a flow to expand its steps.
  const [openInd, setOpenInd] = useState<Set<string>>(new Set())
  const toggleInd = (id: string) => setOpenInd(prev => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n })
  // Per-step second-language aid: flip an individual induction step into the 2nd
  // language to understand it; the rest of the induction stays in the first language.
  const [langByStep, setLangByStep] = useState<Record<string, boolean>>({})
  const [secondEnr,  setSecondEnr]   = useState<Record<string, any> | null>(null)
  const [loadingLang, setLoadingLang] = useState(false)
  function ensureSecond() {
    if (secondEnr || loadingLang || !secondLang) return
    setLoadingLang(true)
    api.onboarding.myEnrollments('2')
      .then(d => { const map: Record<string, any> = {}; for (const e of d.enrollments) map[e.enrollment_id] = e; setSecondEnr(map); setCanSuggest2(!!d.can_suggest); setLangCode2(d.lang_code ?? 'eng') })
      .catch(() => {}).finally(() => setLoadingLang(false))
  }
  function toggleStep(enrollmentId: string, stepId: string, setName?: string) {
    if (!langByStep[stepId]) { ensureSecond(); api.me.recordLanguageSwitch({ area: 'induction', set_ref: enrollmentId, set_name: setName }).catch(() => {}) }
    setLangByStep(prev => ({ ...prev, [stepId]: !prev[stepId] }))
  }
  // The step to display: the 2nd-language copy (same index in the flow) when the
  // learner has flipped just this step; otherwise the first-language step.
  function stepView(enrollmentId: string, i: number, step: any) {
    return langByStep[step.id] ? (secondEnr?.[enrollmentId]?.steps?.[i] ?? step) : step
  }

  async function savePolicy(policyId: string) {
    setSavedSet(prev => new Set(prev).add(policyId))
    try { await api.me.savePolicy(policyId); onSavedChange?.() } catch { /* ignore */ }
  }

  useEffect(() => {
    api.onboarding.myEnrollments()
      .then(d => { setEnrollments(d.enrollments); setCanSuggest(!!d.can_suggest); setLangCode(d.lang_code ?? 'eng'); persistentCache.set(ck, d.enrollments) })
      .finally(() => setLoading(false))
    // Reflect already-saved policies so the Save button persists across refresh.
    api.me.savedPolicies()
      .then(d => setSavedSet(new Set(d.saved.map(s => s.policy_id))))
      .catch(() => {})
  }, [])

  async function completeStep(enrollmentId: string, stepId: string, answerText?: string) {
    setCompleting(stepId)
    try {
      await api.onboarding.completeStep(enrollmentId, stepId, answerText ? { answer_text: answerText } : undefined)
      // Refresh
      const d = await api.onboarding.myEnrollments()
      setEnrollments(d.enrollments)
      setAnswers(prev => { const n = { ...prev }; delete n[stepId]; return n })
    } finally {
      setCompleting(null)
    }
  }

  if (loading) {
    return (
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {[1,2].map(i => <div key={i} className="h-32 animate-pulse rounded-lg bg-gray-100" />)}
      </div>
    )
  }

  if (enrollments.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-16 text-center">
        <GraduationCap size={36} className="text-gray-200" />
        <p className="font-medium text-neutral-dark">No induction assigned</p>
        <p className="text-sm text-neutral-mid">Your manager will assign an induction flow when you need to complete one.</p>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-6">
      <div className="mx-auto max-w-5xl">
        <h2 className="mb-5 text-xl font-bold text-neutral-dark">My Induction</h2>
        <div className="space-y-6">
          {enrollments.map(e => {
            const done  = e.steps.filter((s: any) => s.progress?.completed_at).length
            const total = e.steps.length
            const pct   = total > 0 ? Math.round((done / total) * 100) : 0
            const isOpen = openInd.has(e.enrollment_id)
            const thumb  = e.illustration_url ? (apiAssetUrl(e.illustration_url) ?? '') : ''
            return (
              <div key={e.enrollment_id} className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
                <button
                  type="button"
                  onClick={() => toggleInd(e.enrollment_id)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-neutral-light/40"
                >
                  {thumb
                    ? <img src={thumb} alt="" className="h-11 w-11 shrink-0 rounded-lg object-cover" />
                    : <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-teal-light/70 to-teal/10"><ClipboardCheck size={20} className="text-teal" /></div>}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate font-semibold text-neutral-dark">{e.flow_name}</p>
                      <div className="flex shrink-0 items-center gap-2">
                        {e.completed_at
                          ? <span className="flex items-center gap-1 text-xs font-medium text-green-600"><CheckCircle2 size={13} /> Complete</span>
                          : <span className="text-xs text-neutral-mid">{done}/{total} steps</span>
                        }
                        {isOpen ? <ChevronUp size={16} className="text-neutral-mid" /> : <ChevronDown size={16} className="text-neutral-mid" />}
                      </div>
                    </div>
                    <div className="mt-2 h-1.5 w-full rounded-full bg-gray-100">
                      <div className="h-1.5 rounded-full bg-teal transition-all" style={{ width: `${pct}%` }} />
                    </div>
                    {e.due_date && !e.completed_at && (
                      <p className="mt-1.5 text-xs text-neutral-mid">
                        Due: {new Date(e.due_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                      </p>
                    )}
                  </div>
                </button>

                {isOpen && (<>
                <div className="divide-y divide-gray-50 border-t border-gray-100 px-5">
                  {e.steps.map((step: any, i: number) => {
                    const isCompleted = !!step.progress?.completed_at
                    const isLocked    = i > 0 && !e.steps[i - 1].progress?.completed_at
                    const vstep       = stepView(e.enrollment_id, i, step)   // 2nd language for just this step when flipped
                    return (
                      <div key={step.id} className={`py-4 ${isLocked ? 'opacity-40' : ''}`}>
                        <div className="flex items-start gap-3">
                          <div className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold
                            ${isCompleted ? 'bg-green-100 text-green-600' : 'bg-gray-100 text-neutral-mid'}`}>
                            {isCompleted ? <CheckCircle2 size={13} /> : i + 1}
                          </div>
                          <div className="flex-1">
                            <p className={`font-medium text-sm ${isCompleted ? 'text-neutral-mid line-through' : 'text-neutral-dark'}`}>
                              {step.type === 'answer_question' && vstep.question ? vstep.question : vstep.title}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2">
                              <p className="text-xs text-neutral-mid">
                                {step.type === 'read_policy' ? 'Read policy' : 'Answer question'}
                              </p>
                              {secondLang && !isCompleted && !isLocked && (
                                <button
                                  type="button"
                                  onClick={() => toggleStep(e.enrollment_id, step.id, e.flow_name)}
                                  disabled={!langByStep[step.id] && loadingLang && !secondEnr}
                                  title={langByStep[step.id] ? 'Back to your first language' : `Show this step in ${secondLang.name}`}
                                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${langByStep[step.id] ? 'border-teal bg-teal/10 text-teal' : 'border-gray-200 text-neutral-mid hover:border-teal/40 hover:text-teal'}`}
                                >
                                  <Globe size={11} /> {(!langByStep[step.id] && loadingLang && !secondEnr) ? 'Loading…' : langByStep[step.id] ? '1st language' : secondLang.name}
                                </button>
                              )}
                            </div>

                            {!isCompleted && !isLocked && step.type === 'read_policy' && (
                              step.policy_id ? (
                                <div className="mt-3 flex items-center gap-2">
                                  <button
                                    onClick={() => setViewer({ policyId: step.policy_id, stepId: step.id, enrollmentId: e.enrollment_id })}
                                    className="flex items-center gap-1.5 rounded-lg bg-teal px-4 py-1.5 text-xs font-medium text-white hover:bg-teal/90"
                                  >
                                    <BookOpen size={13} /> Read policy
                                  </button>
                                  <button
                                    onClick={() => savePolicy(step.policy_id)}
                                    disabled={savedSet.has(step.policy_id)}
                                    className="flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-neutral-mid hover:bg-neutral-light disabled:text-teal disabled:opacity-100"
                                  >
                                    {savedSet.has(step.policy_id) ? <><BookmarkCheck size={13} /> Saved</> : <><Bookmark size={13} /> Save for later</>}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={() => completeStep(e.enrollment_id, step.id)}
                                  disabled={completing === step.id}
                                  className="mt-3 rounded-lg bg-teal px-4 py-1.5 text-xs font-medium text-white hover:bg-teal/90 disabled:opacity-50"
                                >
                                  {completing === step.id ? 'Marking done…' : 'Mark as read'}
                                </button>
                              )
                            )}

                            {!isCompleted && !isLocked && step.type === 'answer_question' && Array.isArray(step.options) && step.options.length > 0 && (
                              <div className="mt-3 space-y-2">
                                <div className="space-y-1.5">
                                  {(vstep.options ?? step.options).map((opt: string, oi: number) => (
                                    <label key={oi} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm
                                      ${String(answers[step.id]) === String(oi) ? 'border-teal bg-teal-light/30 text-neutral-dark' : 'border-gray-200 text-neutral-dark hover:border-teal/50'}`}>
                                      <input
                                        type="radio"
                                        name={`mcq-${step.id}`}
                                        checked={String(answers[step.id]) === String(oi)}
                                        onChange={() => setAnswers(prev => ({ ...prev, [step.id]: String(oi) }))}
                                        className="text-teal"
                                      />
                                      {opt}
                                    </label>
                                  ))}
                                </div>
                                <button
                                  onClick={() => completeStep(e.enrollment_id, step.id, answers[step.id])}
                                  disabled={completing === step.id || answers[step.id] == null || answers[step.id] === ''}
                                  className="rounded-lg bg-teal px-4 py-1.5 text-xs font-medium text-white hover:bg-teal/90 disabled:opacity-50"
                                >
                                  {completing === step.id ? 'Checking…' : 'Submit answer'}
                                </button>
                                {step.progress?.answer_correct === false && (
                                  <p className="text-xs text-amber-600">That&rsquo;s not quite right — review the policy and try again.</p>
                                )}
                                {(() => {
                                  // Suggest against whichever language is on screen for this step.
                                  const flipped = !!langByStep[step.id]
                                  const canSug = flipped ? canSuggest2 : canSuggest
                                  const lc = flipped ? langCode2 : langCode
                                  const src = vstep.source_en
                                  if (!canSug || !src) return null
                                  return (
                                    <SuggestTranslation token={token} langCode={lc} contextLabel={`${e.flow_name} — induction`}
                                      fields={[
                                        { label: 'Question', source: src.question, current: vstep.question, kind: 'question', multiline: true },
                                        ...((vstep.options as string[]) ?? []).map((opt: string, oi: number) => ({ label: `Answer ${oi + 1}`, source: src.options[oi], current: opt, kind: 'option' })),
                                      ]} />
                                  )
                                })()}
                              </div>
                            )}

                            {!isCompleted && !isLocked && step.type === 'answer_question' && (!Array.isArray(step.options) || step.options.length === 0) && (
                              <div className="mt-3 space-y-2">
                                <textarea
                                  value={answers[step.id] ?? ''}
                                  onChange={e => setAnswers(prev => ({ ...prev, [step.id]: e.target.value }))}
                                  placeholder="Type your answer here…"
                                  rows={3}
                                  className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm focus:border-teal focus:outline-none"
                                />
                                <button
                                  onClick={() => completeStep(e.enrollment_id, step.id, answers[step.id])}
                                  disabled={completing === step.id || !answers[step.id]?.trim()}
                                  className="rounded-lg bg-teal px-4 py-1.5 text-xs font-medium text-white hover:bg-teal/90 disabled:opacity-50"
                                >
                                  {completing === step.id ? 'Checking answer…' : 'Submit answer'}
                                </button>
                                {step.progress?.answer_correct === false && (
                                  <p className="text-xs text-amber-600">That answer needs a bit more detail. Try again.</p>
                                )}
                              </div>
                            )}

                            {isCompleted && step.type === 'answer_question' && step.progress?.answer_text && (
                              <p className="mt-1.5 text-xs text-neutral-mid italic">&ldquo;{step.progress.answer_text}&rdquo;</p>
                            )}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>

                {e.completed_at && (
                  <div className="flex items-center gap-2 border-t border-green-50 bg-green-50/50 px-5 py-3">
                    <CheckCircle2 size={15} className="text-green-500" />
                    <p className="text-sm font-medium text-green-700">
                      Induction complete — well done!
                    </p>
                  </div>
                )}
                </>)}
              </div>
            )
          })}
        </div>
      </div>

      {viewer && (
        <PolicyViewer
          token={token}
          policyId={viewer.policyId}
          stepId={viewer.stepId}
          enrollmentId={viewer.enrollmentId}
          lang={langByStep[viewer.stepId] ? '2' : undefined}
          onClose={() => setViewer(null)}
          onMarkedRead={async () => { await completeStep(viewer.enrollmentId, viewer.stepId) }}
          onTalk={onTalkToPolicy ? (id, t) => { setViewer(null); onTalkToPolicy(id, t) } : undefined}
        />
      )}
    </div>
  )
}
