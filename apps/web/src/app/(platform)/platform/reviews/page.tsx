'use client'

// Reviews: the email sequence that asks account holders for a review, and the reviews they send back.
// A review only reaches the site when the person ticked the consent box AND you approve it here.

import { useCallback, useEffect, useState } from 'react'
import { usePlatformAuth } from '@/hooks/use-platform-auth'
import { PlatformShell } from '@/components/platform-shell'
import { Loader2, Star, Check, EyeOff, Pencil, Mail } from 'lucide-react'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

type Review = { id: string; email: string; name: string | null; org: string | null; source: string; rating: number; body: string; display_name: string | null; setting: string | null; consent: boolean; approval: 'pending' | 'approved' | 'hidden'; shown_body: string | null; shown_name: string | null; submitted_at: string; approved_at: string | null }
type Invite = { id: string; email: string; name: string | null; org: string | null; source: string; status: string; step: number; next_at: string | null; last_sent_at: string | null; created_at: string }
type Data = {
  live: boolean
  stats: { invited: number; asked: number; reviewed: number; unsubscribed: number; in_sequence: number; pending: number; approved: number; hidden: number; avg_rating: number | null; at_step1: number; at_step2: number; at_step3: number }
  reviews: Review[]; sequence: Invite[]
}

const Card = ({ label, value, sub }: { label: string; value: string | number; sub?: string }) => (
  <div className="rounded-2xl border border-gray-100 bg-white p-4"><p className="text-3xl font-extrabold text-neutral-dark">{value}</p><p className="text-sm font-semibold text-neutral-dark">{label}</p>{sub && <p className="text-xs text-neutral-mid">{sub}</p>}</div>
)
const Stars = ({ n }: { n: number }) => <span aria-label={`${n} out of 5`} className="text-lg tracking-tight text-amber-500">{'★'.repeat(n)}<span className="text-gray-300">{'★'.repeat(5 - n)}</span></span>
const when = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
const STATUS: Record<string, string> = { active: 'In the sequence', reviewed: 'Reviewed', unsubscribed: 'Unsubscribed', stopped: 'Stopped', finished: 'All 3 sent, no review' }

export default function ReviewsPage() {
  const token = usePlatformAuth()
  const [d, setD] = useState<Data | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draftBody, setDraftBody] = useState('')
  const [draftName, setDraftName] = useState('')

  const headers = useCallback(() => ({ Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }), [token])
  const load = useCallback(() => {
    if (!token) return
    fetch(`${API_URL}/admin/reviews`, { headers: headers() })
      .then(async r => { const b = await r.json().catch(() => null); if (!r.ok || !b?.success) throw new Error(b?.error?.message ?? 'Could not load.'); return b.data as Data })
      .then(x => { setD(x); setError('') }).catch(e => setError(e.message))
  }, [token, headers])
  useEffect(load, [load])

  const patch = async (id: string, body: Record<string, unknown>) => {
    setBusy(id); setNote('')
    try {
      const r = await fetch(`${API_URL}/admin/reviews/${id}`, { method: 'PATCH', headers: headers(), body: JSON.stringify(body) })
      const b = await r.json().catch(() => null)
      if (!r.ok || !b?.success) throw new Error(b?.error?.message ?? 'Could not save.')
      setEditing(null); load()
    } catch (e: any) { setNote(e.message) } finally { setBusy('') }
  }
  const preview = async (step: number) => {
    setBusy(`p${step}`); setNote('')
    try {
      const r = await fetch(`${API_URL}/admin/reviews/preview`, { method: 'POST', headers: headers(), body: JSON.stringify({ step }) })
      const b = await r.json().catch(() => null)
      if (!r.ok || !b?.success) throw new Error(b?.error?.message ?? 'Could not send.')
      setNote(`Email ${step} sent to ${b.data.sent}.`)
    } catch (e: any) { setNote(e.message) } finally { setBusy('') }
  }

  const pending = d?.reviews.filter(r => r.approval === 'pending') ?? []
  const decided = d?.reviews.filter(r => r.approval !== 'pending') ?? []

  const Row = ({ r }: { r: Review }) => {
    const isEdit = editing === r.id
    const name = r.shown_name ?? r.display_name ?? ''
    return (
      <li className="rounded-2xl border border-gray-100 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3"><Stars n={r.rating} /><span className="text-sm font-semibold text-neutral-dark">{name || 'No name given'}{r.setting ? `, ${r.setting}` : ''}</span></div>
          <span className="text-xs text-neutral-mid">{when(r.submitted_at)} · {r.source === 'purchase' ? 'bought training' : 'account'}</span>
        </div>
        {isEdit ? (
          <div className="mt-3 space-y-2">
            <textarea value={draftBody} onChange={e => setDraftBody(e.target.value)} rows={4} maxLength={2000} className="w-full rounded-xl border border-gray-200 p-3 text-sm" aria-label="Review wording shown on the site" />
            <input value={draftName} onChange={e => setDraftName(e.target.value)} maxLength={80} className="w-full rounded-xl border border-gray-200 p-2 text-sm" aria-label="Name shown on the site" placeholder="Name shown, for example S. Taylor" />
            <p className="text-xs text-neutral-mid">Fix spelling or trim only. The original stays saved. Never change what they meant.</p>
            <div className="flex gap-2">
              <button disabled={busy === r.id} onClick={() => patch(r.id, { shown_body: draftBody, shown_name: draftName })} className="rounded-full bg-teal px-4 py-2 text-sm font-semibold text-white">Save wording</button>
              <button onClick={() => setEditing(null)} className="rounded-full border border-gray-200 px-4 py-2 text-sm font-semibold text-neutral-dark">Cancel</button>
            </div>
          </div>
        ) : (
          <>
            <p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-neutral-dark">{r.shown_body ?? r.body}</p>
            {r.shown_body && <p className="mt-1 text-xs text-neutral-mid">Edited. Original: {r.body}</p>}
            <p className="mt-2 text-xs text-neutral-mid">{r.org ? `${r.org} · ` : ''}{r.email} · {r.consent ? <span className="font-semibold text-teal-dark">Agreed to show on the site</span> : <span className="font-semibold text-red-700">Did not agree to show on the site</span>}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {r.approval !== 'approved' && <button disabled={busy === r.id || !r.consent} onClick={() => patch(r.id, { approval: 'approved' })} className="inline-flex items-center gap-1.5 rounded-full bg-teal px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"><Check size={15} />Approve for the site</button>}
              {r.approval !== 'hidden' && <button disabled={busy === r.id} onClick={() => patch(r.id, { approval: 'hidden' })} className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 px-4 py-2 text-sm font-semibold text-neutral-dark"><EyeOff size={15} />Keep off the site</button>}
              {r.approval === 'approved' && <button disabled={busy === r.id} onClick={() => patch(r.id, { approval: 'pending' })} className="rounded-full border border-gray-200 px-4 py-2 text-sm font-semibold text-neutral-dark">Take down</button>}
              <button onClick={() => { setEditing(r.id); setDraftBody(r.shown_body ?? r.body); setDraftName(name) }} className="inline-flex items-center gap-1.5 rounded-full border border-gray-200 px-4 py-2 text-sm font-semibold text-neutral-dark"><Pencil size={15} />Edit wording</button>
              <span className={`ml-auto rounded-full px-3 py-1 text-xs font-semibold ${r.approval === 'approved' ? 'bg-teal-light text-teal-dark' : r.approval === 'hidden' ? 'bg-gray-100 text-neutral-mid' : 'bg-amber-50 text-amber-800'}`}>{r.approval === 'approved' ? 'Live on the site' : r.approval === 'hidden' ? 'Off the site' : 'Waiting for you'}</span>
            </div>
          </>
        )}
      </li>
    )
  }

  return (
    <PlatformShell>
      <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-neutral-dark"><Star size={22} />Reviews</h1>
          <p className="mt-1 text-sm text-neutral-mid">Each organisation&rsquo;s first admin, free accounts included, is asked for a review up to three times (about a week after joining, a week later, then two weeks later). It stops the moment they send a review or unsubscribe. A review only goes on the site if they tick the consent box and you approve it here.</p>
        </div>
        {error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {!d && !error && <div className="flex justify-center p-12"><Loader2 className="animate-spin text-neutral-mid" /></div>}
        {d && (<>
          <div className={`rounded-2xl border p-4 text-sm ${d.live ? 'border-teal bg-teal-light text-teal-dark' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
            <p className="font-semibold">{d.live ? 'The email sequence is switched on.' : 'The email sequence is switched off, so nobody is being emailed yet.'}</p>
            <p className="mt-1">Send yourself each email to check the wording before it goes live.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {[1, 2, 3].map(n => <button key={n} disabled={!!busy} onClick={() => preview(n)} className="inline-flex items-center gap-1.5 rounded-full border border-current px-4 py-2 text-sm font-semibold">{busy === `p${n}` ? <Loader2 size={14} className="animate-spin" /> : <Mail size={14} />}Send me email {n}</button>)}
            </div>
            {note && <p className="mt-2 font-semibold">{note}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card label="Waiting for you" value={d.stats.pending} sub="reviews to approve or keep off" />
            <Card label="Live on the site" value={d.stats.approved} />
            <Card label="Reviews received" value={d.stats.reviewed} sub={d.stats.avg_rating ? `average ${d.stats.avg_rating} stars` : 'none yet'} />
            <Card label="Asked so far" value={d.stats.asked} sub={`${d.stats.reviewed && d.stats.asked ? Math.round((d.stats.reviewed / d.stats.asked) * 100) : 0}% sent a review`} />
            <Card label="In the sequence" value={d.stats.in_sequence} sub={`after email 1: ${d.stats.at_step1}, 2: ${d.stats.at_step2}, 3: ${d.stats.at_step3}`} />
            <Card label="Unsubscribed" value={d.stats.unsubscribed} />
            <Card label="Kept off the site" value={d.stats.hidden} />
            <Card label="People lined up" value={d.stats.invited} sub="everyone enrolled" />
          </div>

          <section className="space-y-3">
            <h2 className="text-lg font-bold text-neutral-dark">Waiting for you ({pending.length})</h2>
            {pending.length === 0 ? <p className="rounded-2xl border border-gray-100 bg-white p-5 text-sm text-neutral-mid">No reviews waiting.</p> : <ul className="space-y-3">{pending.map(r => <Row key={r.id} r={r} />)}</ul>}
          </section>

          {decided.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-bold text-neutral-dark">Decided ({decided.length})</h2>
              <ul className="space-y-3">{decided.map(r => <Row key={r.id} r={r} />)}</ul>
            </section>
          )}

          <section className="rounded-2xl border border-gray-100 bg-white p-5">
            <h2 className="text-lg font-bold text-neutral-dark">Who has been asked</h2>
            <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-xs text-neutral-mid"><th className="py-1">Person</th><th>Status</th><th>Emails sent</th><th>Last sent</th><th>Next due</th></tr></thead>
              <tbody>{d.sequence.map(i => <tr key={i.id} className="border-t border-gray-100"><td className="max-w-[18rem] truncate py-1.5 pr-2">{i.name || i.email}{i.org ? <span className="text-neutral-mid"> · {i.org}</span> : null}</td><td>{STATUS[i.status] ?? i.status}</td><td>{i.step} of 3</td><td>{when(i.last_sent_at) || 'not yet'}</td><td>{i.status === 'active' ? when(i.next_at) : ''}</td></tr>)}
                {d.sequence.length === 0 && <tr><td className="py-3 text-neutral-mid" colSpan={5}>Nobody has been enrolled yet. The first run adds everyone eligible.</td></tr>}</tbody></table>
          </section>
        </>)}
      </div>
    </PlatformShell>
  )
}
