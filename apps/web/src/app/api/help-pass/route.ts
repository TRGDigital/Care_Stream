import { getServerSession } from 'next-auth/next'
import { authOptions } from '@/lib/auth'
import { helpPass } from '@/lib/help-pass'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** A pass for the support ticket form, for a signed in manager only. Never for a hub being viewed as someone else, or a shared tablet. */
export async function GET() {
  const u = (await getServerSession(authOptions))?.user
  if (!u || u.role !== 'admin' || u.impersonation || u.device || !u.email) return helpPass(null)
  return helpPass({ id: u.id, name: u.name || u.tenantName || u.email.split('@')[0], email: u.email, plan: u.tier ?? '' })
}
