'use client'

// The full result of the policy check a visitor ran on the home page, now unlocked for the account that claimed it.
// The policy text itself was erased when the check ended, so this shows the findings only; upload the policy here to work on it.

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useSession } from 'next-auth/react'
import { Loader2, AlertTriangle, CheckCircle2 } from 'lucide-react'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

type Missing = { requirement: string; note: string }
type Reg = { key: string; name: string; total: number; missing: Missing[] }
type Old = { label: string; detail: string; severity: string; count: number; terms: string[] }
type Word = { quote: string; type_label?: string; type?: string; issue: string; suggestion: string }
type Data = {
  token: string; status: string; policy_name: string; setting_label: string; checked_at: string | null
  counts: { words: number; regs_in_scope: number; regs_checked: number; points_checked: number; points_missing: number; out_of_date: number; wording: number; total: number }
  result: { regs?: Reg[]; out_of_date?: Old[]; wording?: { findings: Word[]; summary: string } }
}

export default function PolicyCheckResultPage() {
  const { token: tok } = useParams<{ token: string }>()
  const { data: session } = useSession()
  const token = (session as any)?.accessToken as string | undefined
  const [data, setData] = useState<Data | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!token || !tok) return
    let live = true
    fetch(`${API_URL}/policy-check/${tok}`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async r => { const b = await r.json().catch(() => null); if (!r.ok || !b?.success) throw new Error(b?.error?.message ?? 'That policy check was not found. It may have expired.'); return b.data as Data })
      .then(d => { if (live) setData(d) })
      .catch(e => { if (live) setError(e.message) })
    return () => { live = false }
  }, [token, tok])

  if (error) return (
    <div className="mx-auto max-w-2xl p-6"><div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900"><AlertTriangle size={16} className="mr-2 inline" />{error} <Link href="/policies" className="font-semibold underline">Go to your policies</Link></div></div>
  )
  if (!data) return <div className="flex justify-center p-16 text-neutral-mid"><Loader2 className="animate-spin" /></div>

  const c = data.counts
  const regs = data.result.regs ?? [], old = data.result.out_of_date ?? [], words = data.result.wording?.findings ?? []
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 md:p-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-teal-dark">Your policy check</p>
        <h1 className="mt-1 text-2xl font-extrabold text-neutral-dark">{data.policy_name}</h1>
        <p className="mt-1 text-sm text-neutral-mid">{data.setting_label} · {c.words.toLocaleString('en-GB')} words read{data.checked_at ? ` · checked ${new Date(data.checked_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-4">
        {[['Things to look at', c.total], ['Points not clearly covered', c.points_missing], ['Out of date content', c.out_of_date], ['Wording to improve', c.wording]].map(([l, n], i) => (
          <div key={l as string} className={`rounded-2xl border p-4 ${i === 0 ? 'border-teal bg-teal-light' : 'border-gray-100 bg-white'}`}>
            <p className="text-3xl font-extrabold text-neutral-dark">{n as number}</p><p className="text-xs text-neutral-mid">{l as string}</p>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border border-gray-100 bg-white p-5">
        <h2 className="text-lg font-bold text-neutral-dark">Regulations</h2>
        {regs.length === 0 ? <p className="mt-2 text-sm text-neutral-mid">We could not match this policy to one regulation, so only its wording and dates were checked.</p> : regs.map(r => (
          <div key={r.key} className="mt-4">
            <p className="font-semibold text-neutral-dark">{r.name} <span className="text-sm font-normal text-neutral-mid">· {r.total - r.missing.length} of {r.total} points covered</span></p>
            {r.missing.length === 0 ? <p className="mt-1 flex items-center gap-2 text-sm text-green-700"><CheckCircle2 size={15} />Every point we checked is covered.</p> : (
              <ul className="mt-2 space-y-2">
                {r.missing.map((m, i) => (<li key={i} className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm"><p className="font-semibold text-amber-900">{m.requirement}</p>{m.note && <p className="mt-1 text-amber-900/80">{m.note}</p>}</li>))}
              </ul>
            )}
          </div>
        ))}
      </section>

      <section className="rounded-2xl border border-gray-100 bg-white p-5">
        <h2 className="text-lg font-bold text-neutral-dark">Out of date content</h2>
        {old.length === 0 ? <p className="mt-2 text-sm text-neutral-mid">Nothing out of date was found.</p> : (
          <ul className="mt-3 space-y-2">{old.map((o, i) => (<li key={i} className="rounded-xl border border-gray-100 p-3 text-sm"><p className="font-semibold text-neutral-dark">{o.label}{o.count > 1 ? ` (${o.count} times)` : ''}</p><p className="mt-1 text-neutral-mid">{o.detail}</p>{o.terms?.length > 0 && <p className="mt-1 text-xs text-neutral-mid">Found: {o.terms.slice(0, 5).join(', ')}</p>}</li>))}</ul>
        )}
      </section>

      <section className="rounded-2xl border border-gray-100 bg-white p-5">
        <h2 className="text-lg font-bold text-neutral-dark">Wording that could be clearer</h2>
        {words.length === 0 ? <p className="mt-2 text-sm text-neutral-mid">No passages were flagged.</p> : (
          <ul className="mt-3 space-y-3">{words.map((w, i) => (
            <li key={i} className="rounded-xl border border-gray-100 p-3 text-sm">
              <p className="italic text-neutral-dark">&ldquo;{w.quote}&rdquo;</p>
              <p className="mt-1 text-neutral-mid">{w.type_label ? `${w.type_label}: ` : ''}{w.issue}</p>
              {w.suggestion && <p className="mt-2 rounded-lg bg-teal-light p-2 text-neutral-dark"><b>Clearer:</b> {w.suggestion}</p>}
            </li>))}</ul>
        )}
      </section>

      <div className="rounded-2xl border border-teal bg-teal-light p-5 text-sm">
        <p className="font-semibold text-neutral-dark">Want to fix these in your policy?</p>
        <p className="mt-1 text-neutral-mid">For your privacy we erased the policy text as soon as the check finished. Upload it to your account and CareStream will run the full analysis, show each gap in place and help you adopt fixes. Your first 5 policies are free.</p>
        <Link href="/policies" className="mt-3 inline-block rounded-full bg-teal px-5 py-2.5 font-semibold text-white hover:bg-teal-dark">Upload this policy</Link>
      </div>
      <p className="text-xs text-neutral-mid">This is a screening check that finds possible gaps in your wording. It is evidence to help you improve, not a statement about whether your service is compliant.</p>
    </div>
  )
}
