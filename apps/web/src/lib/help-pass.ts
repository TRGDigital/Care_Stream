/** Asks HubYardz for a 30 minute pass for one signed in person. The secret key stays on this server. */
export async function helpPass(user: { id: string; name: string; email: string; plan?: string } | null): Promise<Response> {
  const no = (status: number) => Response.json({ ok: false }, { status, headers: { 'cache-control': 'no-store' } })
  const secret = process.env.FIRSTREPLY_SECRET
  if (!secret) return no(503)
  if (!user?.id || !user.email) return no(401)
  try {
    const r = await fetch('https://hubyardz.com/api/in/widget-token', {
      method: 'POST',
      headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
      body: JSON.stringify({ user }),
      cache: 'no-store',
    })
    const j = (await r.json().catch(() => null)) as { token?: string } | null
    return j?.token ? Response.json({ token: j.token }, { headers: { 'cache-control': 'no-store' } }) : no(502)
  } catch { return no(502) }
}
