// Policy testing, redesigned. A policy is tested against the DUTIES a policy of its type must state, not against many overlapping situations.
//
//   regulation record (external_regulations)  ->  duties (policy_duties, approved by the owner)  ->  the policy, read once  ->  a report
//
// Every duty rests on the exact wording of a regulation record: a duty whose source wording cannot be found in the record is never created.
// The AI only judges whether the POLICY TEXT says each duty. It never invents what a good policy contains.
// Verdicts: covered, partly, missing, and "elsewhere" (a duty that belongs in a procedure or another document, not in this policy, which is never counted as a gap).

import { prisma } from '../../db/client'
import { callClaude, callClaudeDetailed } from '../ai/claude'
import { textWindows, inBatches } from '../analytics/in-batches'
import { bestElement, policyTypeLabel, quoteInText, promptHash, findElsewhere, type ExpectedPoint } from './stress'

export const DUTY_JUDGE_USAGE = 'policy_duty_judge'
export const DUTY_DRAFTER_USAGE = 'policy_duty_drafter'

export type DutyVerdict = 'covered' | 'partly' | 'missing' | 'elsewhere'
export type Duty = { id: string; policy_type: string; regulation_key: string; text: string; source_label: string; source_url: string; source_text: string; status: 'draft' | 'approved' }
export type DutyResult = { id: string; text: string; verdict: DutyVerdict; quote: string; note: string; suggested_wording: string; source_label: string; source_url: string; source_text: string; elsewhere?: Array<{ policy_id: string; policy_name: string; verdict: 'covered' | 'partly'; quote: string }> }

export const DEFAULT_DUTY_JUDGE_PROMPT = `You check one written policy of a UK care service against a list of DUTIES. A duty is one thing a policy of this type must tell staff, taken from a regulation or guidance document.

For EVERY duty decide whether the POLICY TEXT says it:
- "covered"    the policy says it clearly enough that a member of staff could act on it. Different words for the same meaning count. The policy does not have to use the duty's wording.
- "partly"     the policy touches on it but leaves out who, when or how
- "missing"    the policy does not say it, and it belongs in a policy of this type
- "elsewhere"  the policy does not say it, but a duty like this would normally sit in a procedure, care plan, form or another policy rather than in this one

Rules:
- Read the whole policy text before you decide. Look at every heading and section. Do not mark a duty "missing" because it is worded differently from the duty, or sits under an unexpected heading.
- Judge only what the policy text says. Never judge the quality of anyone's care. Never say a service is unsafe or not compliant.
- For "covered" and "partly", "quote" must be the policy's own words, copied exactly (up to 300 characters). For "missing" and "elsewhere", leave "quote" empty.
- "note" is one plain sentence naming what is covered or what is absent.
- For "partly" and "missing", "suggested_wording" is a sentence or two in the style of a policy, ready to review. Use role names, never personal names. Do not invent timescales, telephone numbers, thresholds or duties that are not in the duty. British English. No dashes used as punctuation.

Return ONLY valid JSON, no code fences, in exactly this shape:
{ "duties": [ { "id": "d1", "verdict": "covered" | "partly" | "missing" | "elsewhere", "quote": "", "note": "", "suggested_wording": "" } ] }
Include every duty exactly once, using its id.`

export const DEFAULT_DUTY_DRAFTER_PROMPT = `You write the DUTIES a UK care policy of a given type must state, from one regulation record.

You are given a regulation record (its name, whether it is statutory or advisory, its authoritative requirements and its required elements) and a policy type. Read the WHOLE record carefully, every requirement and every required element, and do not judge it by its title: a general regulation can set a duty that a policy of this type must state even when the topic is never named, and a title that sounds relevant may say nothing about it.

Write up to 10 duties. Each duty is ONE thing a policy of this type must tell staff: one action, responsibility or fact. Write in plain words. For each give:
- "text": what the policy must say (for example "Staff must report an unwitnessed fall to the nurse in charge straight away")
- "from": the wording of the requirement or required element it comes from, copied EXACTLY from the record

Rules:
- Every duty MUST be taken from, or directly supported by, the record. Never add a requirement the record does not support. If the record gives too little for a duty, leave it out.
- Only duties that belong in a policy of the given type. Leave out things that belong to a different kind of policy. Many records are general (health and safety, safe care and treatment, governance) and say little about this type: write only what the record really says that a policy of this type must state. If it says nothing relevant, return an empty list.
- No two duties may say the same thing.
- Do not write clinical advice.

Return ONLY valid JSON, no code fences:
{ "duties": [ { "text": "", "from": "" } ] }
British English. No dashes used as punctuation.`

async function promptFor(usage: string, fallback: string): Promise<string> {
  try {
    const row = await (prisma as any).aiPrompt.findUnique({ where: { usage } })
    const stored = typeof row?.content === 'string' ? row.content.trim() : ''
    if (stored) return stored
  } catch { /* fall through */ }
  return fallback
}

const q = (sql: string, ...a: any[]) => (prisma as any).$queryRawUnsafe(sql, ...a) as Promise<any[]>
const norm = (s: string) => s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim()
const words = (t: string) => new Set(norm(t).split(/[^a-z0-9']+/).filter(w => w.length > 3))
const similar = (a: string, b: string): number => { const A = words(a), B = words(b); if (!A.size || !B.size) return 0; let i = 0; for (const w of A) if (B.has(w)) i++; return i / (A.size + B.size - i) }

/** The first complete JSON object in a reply, even when it is wrapped in a code fence or has a sentence before or after it. */
export function parseJsonObject(text: string): any | null {
  const t = String(text ?? '')
  for (let start = t.indexOf('{'); start !== -1; start = t.indexOf('{', start + 1)) {
    let depth = 0, inStr = false, esc = false
    for (let i = start; i < t.length; i++) {
      const c = t[i]
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue }
      if (c === '"') inStr = true
      else if (c === '{') depth++
      else if (c === '}' && --depth === 0) { try { return JSON.parse(t.slice(start, i + 1)) } catch { break } }
    }
  }
  return null
}

export const listDuties = (policyType?: string): Promise<Duty[]> =>
  policyType ? q(`select * from public.policy_duties where policy_type = $1 order by regulation_key, created_at`, policyType)
             : q(`select * from public.policy_duties order by policy_type, regulation_key, created_at`)

/** Draft duties for one regulation and policy type. Always saved as drafts. A duty already on the list for this type (the same thing said again) is skipped, so the list never repeats itself. */
export async function draftDuties(input: { regulationKey: string; policyType: string }): Promise<{ created: Duty[]; skippedDuplicates: number; error?: string }> {
  const reg = await (prisma as any).externalRegulation.findUnique({ where: { reference_key: input.regulationKey } }).catch(() => null)
  if (!reg) return { created: [], skippedDuplicates: 0, error: 'That regulation was not found.' }
  const elements: string[] = (Array.isArray(reg.required_elements) ? reg.required_elements : []).map((x: any) => String(x))
  const requirements = [String(reg.authoritative_requirements ?? '').trim(), ...elements].filter(Boolean).join('\n')
  if (requirements.length < 40) return { created: [], skippedDuplicates: 0, error: 'This regulation has no requirements or required elements recorded yet, so nothing can be drafted from it. Add them in Regulations first.' }
  const sys = await promptFor(DUTY_DRAFTER_USAGE, DEFAULT_DUTY_DRAFTER_PROMPT)
  const user = [
    `REGULATION: ${reg.official_name} (${reg.authority_basis === 'advisory' ? 'advisory good practice' : 'statutory'})`,
    `POLICY TYPE: ${policyTypeLabel(input.policyType)}`,
    '', 'AUTHORITATIVE REQUIREMENTS AND REQUIRED ELEMENTS:', requirements.slice(0, 30_000),
  ].join('\n')
  let j: any
  let why = ''
  try {
    const reply = await callClaudeDetailed(sys, user, { maxTokens: 6000, temperature: 0.2, feature: 'policy_duty_drafter' })
    j = parseJsonObject(reply.text)
    if (!j) why = reply.stopReason === 'max_tokens' ? 'the answer was cut off before it finished' : 'the answer was not in the expected form'
  } catch (e: any) { why = String(e?.message ?? e).slice(0, 160) }
  if (!j) {
    console.error('[policy-duties] drafter failed for', input.regulationKey, '-', why)
    return { created: [], skippedDuplicates: 0, error: `The drafter could not produce duties this time (${why}). Please try again.` }
  }
  const existing = await listDuties(input.policyType)
  const sourceUrl = (reg.source_urls ?? [])[0] ?? ''
  const created: Duty[] = []
  let skipped = 0
  for (const d of (Array.isArray(j?.duties) ? j.duties : []).slice(0, 12)) {
    const text = String(d?.text ?? '').trim().slice(0, 400)
    const from = String(d?.from ?? '').trim()
    if (text.length < 12) continue
    // The wording it rests on must really be in the record; otherwise the closest required element, otherwise the duty is dropped.
    const source = (from && norm(requirements).includes(norm(from))) ? from : bestElement(text, elements)
    if (!source) continue
    if ([...existing, ...created].some(e => similar(e.text, text) >= 0.6)) { skipped++; continue }
    const [row] = await q(`insert into public.policy_duties (policy_type, regulation_key, text, source_label, source_url, source_text, status)
      values ($1, $2, $3, $4, $5, $6, 'draft') returning *`, input.policyType, input.regulationKey, text, reg.official_name, sourceUrl, source.slice(0, 500))
    created.push(row)
  }
  if (!Array.isArray(j?.duties)) return { created: [], skippedDuplicates: 0, error: 'The drafter did not return a usable answer. Please try again.' }
  // Remember that this regulation has been read, in full, for this policy type, even when it gave no duties.
  await q(`insert into public.policy_duty_reads (policy_type, regulation_key, duties_made) values ($1, $2, $3)
           on conflict (policy_type, regulation_key) do update set read_at = now(), duties_made = excluded.duties_made`, input.policyType, input.regulationKey, created.length).catch(() => {})
  return { created, skippedDuplicates: skipped }   // none is a valid answer: this regulation says nothing a policy of this type must state
}

const RANK: Record<DutyVerdict, number> = { missing: 0, elsewhere: 1, partly: 2, covered: 3 }
const POLICY_PART_CHARS = 60_000
const DUTIES_PER_CALL = 12

function parseDutyJudge(raw: string, duties: Duty[], policyText: string): DutyResult[] | null {
  let j: any
  try { j = JSON.parse(raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()) } catch { return null }
  if (!Array.isArray(j?.duties)) return null
  const byId = new Map<string, any>(j.duties.map((p: any) => [String(p?.id), p]))
  const out: DutyResult[] = []
  duties.forEach((d, i) => {
    const p = byId.get(`d${i + 1}`)
    if (!p) { out.push(null as any); return }
    let verdict: DutyVerdict = ['covered', 'partly', 'missing', 'elsewhere'].includes(p.verdict) ? p.verdict : 'missing'
    const quote = String(p.quote ?? '').slice(0, 400)
    const checked = verdict === 'missing' || verdict === 'elsewhere' ? true : quoteInText(quote, policyText)
    if ((verdict === 'covered' || verdict === 'partly') && !checked) verdict = verdict === 'covered' ? 'partly' : verdict   // no verifiable words, so never "covered"
    out.push({
      id: d.id, text: d.text, verdict, quote: verdict === 'missing' || verdict === 'elsewhere' || !checked ? '' : quote,
      note: String(p.note ?? '').slice(0, 400), suggested_wording: verdict === 'covered' || verdict === 'elsewhere' ? '' : String(p.suggested_wording ?? '').slice(0, 700),
      source_label: d.source_label, source_url: d.source_url, source_text: d.source_text,
    })
  })
  return out.every(Boolean) ? out : null
}

/** Read one whole policy against all the duties for its type, once. Each duty counts as met if ANY part of a long policy meets it. Null if any call fails (never a verdict from half a policy). */
export async function readDuties(sys: string, policyName: string, policyText: string, duties: Duty[]): Promise<DutyResult[] | null> {
  const windows = textWindows(policyText, POLICY_PART_CHARS)
  const best = new Map<string, DutyResult>()
  for (let w = 0; w < windows.length; w++) {
    let failed = false
    await inBatches(duties, DUTIES_PER_CALL, async chunk => {
      if (failed) return []
      const user = [
        `POLICY: ${policyName}`,
        windows.length > 1 ? `This is part ${w + 1} of ${windows.length} of a long policy. A duty not in this part is "missing" for this part only; the other parts are read separately.` : '',
        '', 'DUTIES:', ...chunk.map((d, i) => `d${i + 1}. ${d.text}  (source: ${d.source_label})`), '', 'POLICY TEXT:', windows[w],
      ].filter(l => l !== '').join('\n')
      let parsed: DutyResult[] | null = null
      try { parsed = parseDutyJudge(await callClaude(sys, user, { maxTokens: 4000, temperature: 0.1, feature: 'policy_duty_test' }), chunk, windows[w]) } catch (e: any) { console.error('[policy-duties] judge failed:', e?.message ?? e) }
      if (!parsed) { failed = true; return [] }
      for (const r of parsed) { const cur = best.get(r.id); best.set(r.id, !cur || RANK[r.verdict] > RANK[cur.verdict] ? r : cur) }
      return []
    })
    if (failed) return null
  }
  return duties.map(d => best.get(d.id)!).filter(Boolean)
}

export type DutyReport = {
  policy_type: string; total: number; covered: number; partly: number; missing: number; elsewhere: number
  closed_elsewhere: number; gaps: number; text_chars: number; text_start: string; prompt_hash: string; results: DutyResult[]
}

/** Test one policy against the approved duties for a type. Duties not met in the policy are then looked for in the rest of the library (only those, to keep the searches few). */
export async function runDutyTest(input: { tenantId: string; policyId: string; policyName: string; policyText: string; policyType: string }): Promise<DutyReport | { error: string }> {
  const duties: Duty[] = await q(`select * from public.policy_duties where policy_type = $1 and status = 'approved' order by regulation_key, created_at`, input.policyType)
  if (!duties.length) return { error: 'There are no approved duties for this policy type yet.' }
  const sys = await promptFor(DUTY_JUDGE_USAGE, DEFAULT_DUTY_JUDGE_PROMPT)
  const read = await readDuties(sys, input.policyName, input.policyText, duties)
  if (!read) return { error: 'The policy could not be read in full this time, so no result was recorded. Please try again.' }
  const notHere = read.filter(r => r.verdict === 'missing' || r.verdict === 'partly')
  const points: ExpectedPoint[] = duties.filter(d => notHere.some(r => r.id === d.id)).map(d => ({ id: d.id, text: d.text, source_label: d.source_label, source_url: d.source_url, regulation_key: d.regulation_key, source_text: d.source_text }))
  const other = await findElsewhere({ tenantId: input.tenantId, primaryPolicyId: input.policyId, sys: '', scenario: { title: policyTypeLabel(input.policyType), description: '', expected_points: points }, points, readOther: async (otherName, otherText) => {
    const r = await readDuties(sys, otherName, otherText, duties.filter(d => points.some(p => p.id === d.id)))
    return r ? r.map(x => ({ id: x.id, verdict: x.verdict === 'covered' || x.verdict === 'partly' ? x.verdict : 'missing', quote: x.quote, quote_checked: !!x.quote })) : null
  } })
  const results = read.map(r => ({ ...r, ...(other.byPoint.get(r.id)?.length ? { elsewhere: other.byPoint.get(r.id) } : {}) }))
  const count = (v: DutyVerdict) => results.filter(r => r.verdict === v).length
  const closed = notHere.filter(r => (other.byPoint.get(r.id) ?? []).some(e => e.verdict === 'covered')).length
  return {
    policy_type: input.policyType, total: results.length, covered: count('covered'), partly: count('partly'), missing: count('missing'), elsewhere: count('elsewhere'),
    closed_elsewhere: closed, gaps: notHere.length - closed, text_chars: input.policyText.length, text_start: input.policyText.trim().slice(0, 300), prompt_hash: promptHash(sys), results,
  }
}
