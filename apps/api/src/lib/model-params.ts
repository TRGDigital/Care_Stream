// Settings that differ between Claude models.

/** The `temperature` setting for a call, or nothing. The newer models (the 5.x family, e.g. claude-sonnet-5-5) reject it with a 400 ("`temperature` is deprecated for this model"),
 *  so it is left out for them; older ones (Haiku 4.5) still take it. Every call that sets a temperature goes through here. */
export function samplingFor(model: string, temperature: number | undefined): { temperature?: number } {
  if (temperature === undefined) return {}
  return /claude-(sonnet|opus|haiku)-5/.test(model) ? {} : { temperature }
}
