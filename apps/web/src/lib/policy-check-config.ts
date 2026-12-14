// The home page policy check's on/off switch and service list, read on the server so the section is written into the page HTML
// (the browser still refreshes it). Cached for 5 minutes. Returns null when the check is off or the API does not answer, so the section stays hidden.
const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

export type PolicyCheckConfig = { enabled: boolean; turnstile_site_key: string | null; settings: Array<{ key: string; label: string }> }

export async function policyCheckConfig(): Promise<PolicyCheckConfig | null> {
  try {
    const res = await fetch(`${API_URL}/public/policy-check/config`, { next: { revalidate: 300 } })
    if (!res.ok) return null
    const body = await res.json()
    const cfg = body?.data as PolicyCheckConfig | undefined
    return cfg?.enabled ? cfg : null
  } catch { return null }
}
