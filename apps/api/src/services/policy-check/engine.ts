// The home page policy check: the engine run on ONE policy for a visitor who has no account.
//
// It uses the same pieces as the account side (regulation scoping, the element read, the out of date signals and the clarity read) and
// keeps the findings hidden: the visitor sees counts only, and the full result unlocks when they create a free account.
//
// Work is done in small steps so each request is short and a failed step can be seen and retried:
//   read, scope, one step per regulation the policy is about, out of date, wording.
// The text of the policy is erased the moment the run finishes (or fails). Only the findings stay, and those are deleted after 7 days unless claimed.

import { prisma } from '../../db/client'
import { callClaude } from '../ai/claude'
import { CARE_SETTINGS, SETTING_LABELS, type CareSetting } from '../../lib/care-setting'
import { resolveServiceProfile, regulationAppliesToTenant } from '../../lib/service-triggers'
import { isPolicyDocument } from '../../lib/document-kind'
import { assessElements, candidateScore, tokenSet, type Reg } from '../analytics/regulation-coverage'
import { lintPolicyText, loadActiveSignals } from '../analytics/policy-lint'
import { analyseClarity } from '../policy-testing/clarity'

export const MAX_TEXT_CHARS = 40_000        // the first ~6,000 words: bounds the cost of one check
export const MIN_TEXT_CHARS = 600
export const MAX_REGULATIONS = 2           // the regulations the policy is most clearly about
export const CANDIDATE_FLOOR = 0.6
const HAIKU = 'claude-haiku-4-5-20251001'

export type StepState = 'todo' | 'running' | 'done' | 'skipped'
export interface PlanStep { key: string; label: string; state: StepState; reg?: string }
export interface Counts { words: number; regs_in_scope: number; regs_checked: number; points_checked: number; points_missing: number; out_of_date: number; wording: number; total: number }

const emptyCounts = (words = 0): Counts => ({ words, regs_in_scope: 0, regs_checked: 0, points_checked: 0, points_missing: 0, out_of_date: 0, wording: 0, total: 0 })
const tally = (c: Counts): Counts => ({ ...c, total: c.points_missing + c.out_of_date + c.wording })

export const BASE_PLAN: PlanStep[] = [
  { key: 'read', label: 'Reading your policy', state: 'todo' },
  { key: 'scope', label: 'Finding the regulations that apply to your service', state: 'todo' },
  { key: 'outofdate', label: 'Looking for out of date content', state: 'todo' },
  { key: 'wording', label: 'Checking the wording is clear and specific', state: 'todo' },
]

export function isSetting(v: unknown): v is CareSetting { return typeof v === 'string' && (CARE_SETTINGS as readonly string[]).includes(v) }
export const settingName = (s: string) => (isSetting(s) ? SETTING_LABELS[s] : 'care service')

const wordCount = (t: string) => (t.trim().match(/\S+/g) ?? []).length

/** Is this plainly a policy? Rejects blank files, forms and anything too short to read. */
export function looksLikePolicy(name: string, text: string): { ok: boolean; reason?: string } {
  const t = text.trim()
  if (t.length < MIN_TEXT_CHARS) return { ok: false, reason: 'We could not read enough text in that file. Please upload a policy as a Word or PDF document that has text in it (not a scan or a picture).' }
  if (!isPolicyDocument(name, t.length)) return { ok: false, reason: 'That does not look like a policy. Please upload one of your care policies, for example safeguarding or infection control.' }
  return { ok: true }
}

type Trial = { id: string; setting: string; policy_name: string; text_body: string | null; plan: PlanStep[]; state: any; counts: Counts; result: any }

/** Subject check: is the policy really about this regulation? A cheap yes or no, so a near miss is never read as a policy that is missing things. */
async function isAbout(reg: Reg, policyName: string, opening: string): Promise<boolean> {
  try {
    const out = await callClaude(
      'You decide whether a UK care policy is mainly about a given regulation or topic. Reply only with JSON: {"about": true} or {"about": false}. Say true only when this policy is clearly the one that deals with that subject.',
      `REGULATION OR TOPIC: ${reg.official_name}\n${String(reg.summary ?? '').slice(0, 500)}\n\nPOLICY TITLE: ${policyName}\nOPENING OF THE POLICY:\n${opening}`,
      { model: HAIKU, maxTokens: 40, temperature: 0, feature: 'policy_check' })
    return /"about"\s*:\s*true/i.test(out)
  } catch { return false }
}

async function stepRead(t: Trial): Promise<void> {
  const text = t.text_body ?? ''
  t.counts = emptyCounts(wordCount(text))
}

async function stepScope(t: Trial): Promise<void> {
  const text = t.text_body ?? ''
  const setting = (isSetting(t.setting) ? t.setting : 'residential-care') as CareSetting
  const all: Reg[] = await (prisma as any).externalRegulation.findMany({
    where: { is_active: true },
    select: { reference_key: true, official_name: true, summary: true, care_home_context: true, match_terms: true, distinguish_from: true, expected_policy_titles: true, applies_to_settings: true, required_triggers: true, required_elements: true },
  })
  const profile = resolveServiceProfile(setting, {})
  const inScope = all.filter(r => regulationAppliesToTenant(r, setting, profile))
  t.counts.regs_in_scope = inScope.length
  const pol = { id: t.id, name: t.policy_name, tokens: tokenSet(`${t.policy_name} ${text.slice(0, 1500)}`) }
  const ranked = inScope.filter(r => (r.required_elements ?? []).length > 0)
    .map(r => ({ r, s: candidateScore(r, pol) })).filter(x => x.s >= CANDIDATE_FLOOR).sort((a, b) => b.s - a.s).slice(0, MAX_REGULATIONS + 2)
  const opening = text.slice(0, 1500)
  const chosen: Reg[] = []
  for (const { r } of ranked) { if (chosen.length >= MAX_REGULATIONS) break; if (await isAbout(r, t.policy_name, opening)) chosen.push(r) }
  const regSteps: PlanStep[] = chosen.map(r => ({ key: `cov:${r.reference_key}`, label: `Checking it against ${r.official_name}`, state: 'todo', reg: r.reference_key }))
  const at = t.plan.findIndex(p => p.key === 'outofdate')
  t.plan.splice(at, 0, ...regSteps)
  t.state.regs = Object.fromEntries(chosen.map(r => [r.reference_key, { key: r.reference_key, name: r.official_name }]))
  t.counts.regs_checked = chosen.length
}

async function stepCoverage(t: Trial, key: string): Promise<void> {
  const reg: Reg | null = await (prisma as any).externalRegulation.findFirst({
    where: { reference_key: key, is_active: true },
    select: { reference_key: true, official_name: true, summary: true, care_home_context: true, match_terms: true, distinguish_from: true, expected_policy_titles: true, applies_to_settings: true, required_triggers: true, required_elements: true },
  })
  if (!reg) throw new Error('regulation missing')
  const findings = await assessElements(reg, t.policy_name, t.text_body ?? '', false)
  if (!findings.length) throw new Error('could not read this regulation')   // never a verdict from nothing
  const missing = findings.filter(f => !f.met).map(f => ({ requirement: f.requirement, note: f.note }))
  t.result.regs = [...(t.result.regs ?? []), { key, name: reg.official_name, total: findings.length, missing }]
  t.counts.points_checked += findings.length
  t.counts.points_missing += missing.length
}

async function stepOutOfDate(t: Trial): Promise<void> {
  const signals = await loadActiveSignals()
  const found = lintPolicyText(t.text_body ?? '', { name: t.policy_name }, signals).filter(f => f.kind === 'text' || f.kind === 'structure')
  t.result.out_of_date = found.map(f => ({ label: f.label, detail: f.detail, severity: f.severity, count: f.count, terms: f.terms, kind: f.kind }))
  t.counts.out_of_date = found.length
}

async function stepWording(t: Trial): Promise<void> {
  const r = await analyseClarity({ policyName: t.policy_name, policyText: t.text_body ?? '' })
  if (!r) throw new Error('could not read the wording')
  t.result.wording = { findings: r.findings, summary: r.summary, band: r.band }
  t.counts.wording = r.findings.length
}

/** Runs the next step of a trial in place. Returns the key it ran, or null when everything is done. Throws if the step failed (the caller marks it). */
export async function runNext(t: Trial): Promise<string | null> {
  const next = t.plan.find(p => p.state === 'todo' || p.state === 'running')
  if (!next) return null
  next.state = 'running'
  if (next.key === 'read') await stepRead(t)
  else if (next.key === 'scope') await stepScope(t)
  else if (next.key.startsWith('cov:')) await stepCoverage(t, next.key.slice(4))
  else if (next.key === 'outofdate') await stepOutOfDate(t)
  else if (next.key === 'wording') await stepWording(t)
  next.state = 'done'
  t.counts = tally(t.counts)
  return next.key
}

export const isFinished = (plan: PlanStep[]) => plan.every(p => p.state === 'done' || p.state === 'skipped')
