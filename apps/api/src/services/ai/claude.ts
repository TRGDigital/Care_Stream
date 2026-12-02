import { samplingFor } from '../../lib/model-params'
import Anthropic from '@anthropic-ai/sdk'
import { recordUsage, withAiFeature } from '../../lib/token-usage'

// §4.3 — Claude API client.
// Model: claude-sonnet-5-5 (configurable via CLAUDE_MODEL env var). claude-sonnet-4-5 was retired on 2026-11-30, after which every call that used it failed.
// Temperature 0 for full-policy Prompt B (deterministic formatting).
// Temperature 0.3 for Prompt A (allows natural phrasing variation).

const client = new Anthropic()

const MODEL = process.env.CLAUDE_MODEL ?? 'claude-sonnet-5-5'

// Applied to every system prompt: this is a UK care product, so all generated content must
// use British English. Translations use a separate client and are unaffected.
const BRITISH_ENGLISH = 'Always write in British English. Use British spelling and terminology throughout (e.g. authorise, organise, recognise, prioritise, minimise, colour, behaviour, centre, licence, enrolment, fulfil, programme, practising, whilst). Never use American spellings such as authorize, organize, color, behavior, center, license, enrollment.'
const withBritishEnglish = (systemPrompt: string) => `${BRITISH_ENGLISH}\n\n${systemPrompt}`

/** The first text block of a reply. The newer models can put a reasoning block before the answer, so the answer is not always content[0]. */
function firstTextBlock(content: Array<{ type: string }>): any {
  return content.find(b => b.type === 'text') ?? content[0]
}

/** Why a reply had no answer text: what it did contain and why it stopped. */
function noTextMessage(r: { content: Array<{ type: string }>; stop_reason?: string | null }): string {
  return `Claude returned no text content (blocks: ${r.content.map(b => b.type).join(', ') || 'none'}; stopped: ${r.stop_reason ?? 'unknown'})`
}

export interface ClaudeOptions {
  maxTokens?:  number
  temperature?: number
  model?:      string
  feature?:    string   // cost attribution, e.g. 'audit_recs' (defaults to any outer context / 'other')
}

/** A reply plus WHY the model stopped.
 *
 *  stop_reason is the only reliable way to know a reply was cut off at max_tokens rather
 *  than finished. callClaude throws it away, which is fine for a short answer and not fine
 *  for a document: a truncated policy looks like a policy right up to the point it stops
 *  mid-word, and every check we run on it passes. */
export interface ClaudeReply { text: string; stopReason: string | null }

export async function callClaudeDetailed(
  systemPrompt: string,
  userMessage:  string,
  options?:     ClaudeOptions,
): Promise<ClaudeReply> {
  const model = options?.model ?? MODEL
  const exec = async (): Promise<ClaudeReply> => {
    const response = await client.messages.create({
      model,
      max_tokens: options?.maxTokens  ?? 4096,
      ...samplingFor(model, options?.temperature),
      system:     withBritishEnglish(systemPrompt),
      messages:   [{ role: 'user', content: userMessage }],
    })

    recordUsage(model, response.usage)

    const block = firstTextBlock(response.content)
    if (!block || block.type !== 'text') {
      throw new Error(noTextMessage(response))
    }

    return { text: block.text, stopReason: response.stop_reason ?? null }
  }
  return options?.feature ? withAiFeature(options.feature, exec) : exec()
}

export async function callClaude(
  systemPrompt: string,
  userMessage:  string,
  options?:     ClaudeOptions,
): Promise<string> {
  const model = options?.model ?? MODEL
  const exec = async () => {
    const response = await client.messages.create({
      model,
      max_tokens: options?.maxTokens  ?? 4096,
      ...samplingFor(model, options?.temperature),
      system:     withBritishEnglish(systemPrompt),
      messages:   [{ role: 'user', content: userMessage }],
    })

    recordUsage(model, response.usage)

    const block = firstTextBlock(response.content)
    if (!block || block.type !== 'text') {
      throw new Error(noTextMessage(response))
    }

    return block.text
  }
  return options?.feature ? withAiFeature(options.feature, exec) : exec()
}

// Streaming variant — emits text deltas via onText as they arrive, and resolves with the
// full text once complete. Used by the chat to stream the answer paragraph by paragraph.
/** One short reply about an image (alt text and similar). The image is sent as base64 (png, jpeg or webp). */
export async function callClaudeWithImage(
  systemPrompt: string,
  userMessage:  string,
  imageBase64:  string,
  mediaType:    'image/png' | 'image/jpeg' | 'image/webp' = 'image/jpeg',
  options?:     ClaudeOptions,
): Promise<string> {
  const model = options?.model ?? MODEL
  const response = await client.messages.create({
    model,
    max_tokens: options?.maxTokens ?? 300,
    ...samplingFor(model, options?.temperature),
    system:     withBritishEnglish(systemPrompt),
    messages:   [{ role: 'user', content: [
      { type: 'image', source: { type: 'base64', media_type: mediaType, data: imageBase64 } },
      { type: 'text', text: userMessage },
    ] }],
  })
  recordUsage(model, response.usage)
  const block = firstTextBlock(response.content)
  if (!block || block.type !== 'text') throw new Error(noTextMessage(response))
  return block.text
}

export async function callClaudeStream(
  systemPrompt: string,
  messages:     Anthropic.Messages.MessageParam[],
  options:      ClaudeOptions | undefined,
  onText:       (delta: string) => void,
): Promise<string> {
  const model = options?.model ?? MODEL
  const exec = async () => {
    const stream = client.messages.stream({
      model,
      max_tokens: options?.maxTokens ?? 4096,
      ...samplingFor(model, options?.temperature),
      system:   withBritishEnglish(systemPrompt),
      messages,
    })
    stream.on('text', (delta) => onText(delta))
    const final = await stream.finalMessage()
    recordUsage(model, final.usage)
    const block = firstTextBlock(final.content)
    if (!block || block.type !== 'text') throw new Error(noTextMessage(final))
    return block.text
  }
  return options?.feature ? withAiFeature(options.feature, exec) : exec()
}

// §8.2 — Multi-turn variant for email conversation threads.
// Accepts a full messages array so prior turns are visible to Claude.
export async function callClaudeWithHistory(
  systemPrompt: string,
  messages:     Anthropic.Messages.MessageParam[],
  options?:     ClaudeOptions,
): Promise<string> {
  const exec = async () => {
    const response = await client.messages.create({
      model:      MODEL,
      max_tokens: options?.maxTokens  ?? 4096,
      ...samplingFor(MODEL, options?.temperature),
      system:     withBritishEnglish(systemPrompt),
      messages,
    })

    recordUsage(MODEL, response.usage)

    const block = firstTextBlock(response.content)
    if (!block || block.type !== 'text') {
      throw new Error(noTextMessage(response))
    }

    return block.text
  }
  return options?.feature ? withAiFeature(options.feature, exec) : exec()
}
