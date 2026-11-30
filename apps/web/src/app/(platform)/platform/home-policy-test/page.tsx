'use client'

// How the home page policy check is used: starts, finished checks, sign ups, which services, whether a regulation was matched.
// Counts only. Names and findings are cleared 7 days after a check unless the visitor created an account.

import { useEffect, useState } from 'react'
import { usePlatformAuth } from '@/hooks/use-platform-auth'
import { PlatformShell } from '@/components/platform-shell'
import { Loader2, FileCheck2 } from 'lucide-react'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

type Stats = {
  enabled: boolean; cap: { daily: number; used_today: number }
  totals: { all: number; today: number; d7: number; d30: number; done: number; failed: number; running: number; claimed: number; claim_rate: number }
  matching: { matched: number; not_matched: number; match_rate: number }
  averages: { things_to_look_at: number; points_missing: number; out_of_date: number; wording: number }
  by_day: Array<{ day: string; started: number; done: number; claimed: number }>
  by_setting: Array<{ setting: string; label: string; count: number; claimed: number }>
  recent: Array<{ at: string; status: string; setting: string; policy_name: string; total: number | null; regs_checked: number | null; reg_names: string[]; claimed: boolean }>
  note: string
}

const Card = ({ label, value, sub }: { label: string; value: string | number; sub?: string }) => (
  <div className="rounded-2xl border border-gray-100 bg-white p-4"><p className="text-3xl font-extrabold text-neutral-dark">{value}</p><p className="text-sm font-semibold text-neutral-dark">{label}</p>{sub && <p className="text-xs text-neutral-mid">{sub}</p>}</div>
)

export default function HomePolicyTestPage() {
  const token = usePlatformAuth()
  const [d, setD] = useState<Stats | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!token) return
    fetch(`${API_URL}/admin/home-policy-test`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async r => { const b = await r.json().catch(() => null); if (!r.ok || !b?.success) throw new Error(b?.error?.message ?? 'Could not load.'); return b.data as Stats })
      .then(setD).catch(e => setError(e.message))
  }, [token])

  const max = Math.max(1, ...(d?.by_day ?? []).map(x => x.started))
  return (
    <PlatformShell>
      <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-neutral-dark"><FileCheck2 size={22} />Home page policy test</h1>
          <p className="mt-1 text-sm text-neutral-mid">The &ldquo;Check one of your policies, free&rdquo; section on the home page. {d && <>Status: <b className={d.enabled ? 'text-green-700' : 'text-red-700'}>{d.enabled ? 'switched on' : 'switched off'}</b>.</>}</p>
        </div>
        {error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {!d && !error && <div className="flex justify-center p-12"><Loader2 className="animate-spin text-neutral-mid" /></div>}
        {d && (<>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card label="Started today" value={d.totals.today} sub={`daily cap ${d.cap.used_today} of ${d.cap.daily}`} />
            <Card label="Started, last 7 days" value={d.totals.d7} />
            <Card label="Started, last 30 days" value={d.totals.d30} />
            <Card label="Started, last 90 days" value={d.totals.all} />
            <Card label="Finished" value={d.totals.done} sub={`${d.totals.failed} failed, ${d.totals.running} running`} />
            <Card label="Created an account" value={d.totals.claimed} sub={`${d.totals.claim_rate}% of finished checks`} />
            <Card label="Matched a regulation" value={`${d.matching.match_rate}%`} sub={`${d.matching.matched} matched, ${d.matching.not_matched} not`} />
            <Card label="Average things found" value={d.averages.things_to_look_at} sub={`${d.averages.points_missing} missing, ${d.averages.out_of_date} out of date, ${d.averages.wording} wording`} />
          </div>

          <section className="rounded-2xl border border-gray-100 bg-white p-5">
            <h2 className="text-lg font-bold text-neutral-dark">Last 30 days</h2>
            <div className="mt-4 flex h-32 items-end gap-1" role="img" aria-label="Checks started per day">
              {d.by_day.map(x => (
                <div key={x.day} className="group relative flex-1">
                  <div className="w-full rounded-t bg-teal/30" style={{ height: `${(x.started / max) * 100}%`, minHeight: x.started ? 3 : 0 }}>
                    <div className="w-full rounded-t bg-teal" style={{ height: x.started ? `${(x.claimed / x.started) * 100}%` : 0 }} />
                  </div>
                  <span className="pointer-events-none absolute -top-8 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-neutral-dark px-2 py-1 text-[11px] text-white group-hover:block">{x.day.slice(5)}: {x.started} started, {x.claimed} signed up</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-neutral-mid">Light bars: checks started. Dark part: those that went on to create an account.</p>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-gray-100 bg-white p-5">
              <h2 className="text-lg font-bold text-neutral-dark">By type of service</h2>
              <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-xs text-neutral-mid"><th className="py-1">Service</th><th>Checks</th><th>Sign ups</th></tr></thead>
                <tbody>{d.by_setting.map(s => <tr key={s.setting} className="border-t border-gray-100"><td className="py-1.5">{s.label}</td><td>{s.count}</td><td>{s.claimed}</td></tr>)}{d.by_setting.length === 0 && <tr><td className="py-3 text-neutral-mid" colSpan={3}>No checks yet.</td></tr>}</tbody></table>
            </section>
            <section className="rounded-2xl border border-gray-100 bg-white p-5">
              <h2 className="text-lg font-bold text-neutral-dark">Latest checks</h2>
              <div className="mt-3 max-h-96 overflow-y-auto">
                <table className="w-full text-sm"><thead><tr className="text-left text-xs text-neutral-mid"><th className="py-1">When</th><th>Policy</th><th>Found</th><th>Regulations</th><th>Account</th></tr></thead>
                  <tbody>{d.recent.map((r, i) => (
                    <tr key={i} className="border-t border-gray-100 align-top">
                      <td className="py-1.5 pr-2 whitespace-nowrap text-xs text-neutral-mid">{new Date(r.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                      <td className="pr-2">{r.policy_name}<span className="block text-xs text-neutral-mid">{r.setting}</span></td>
                      <td className="pr-2">{r.status === 'done' ? r.total : <span className="text-xs text-neutral-mid">{r.status}</span>}</td>
                      <td className="pr-2 text-xs">{r.status !== 'done' ? '' : (r.regs_checked ?? 0) > 0 ? r.reg_names.join('; ') || r.regs_checked : <b className="text-amber-700">none matched</b>}</td>
                      <td>{r.claimed ? 'Yes' : ''}</td>
                    </tr>))}</tbody></table>
              </div>
            </section>
          </div>
          <p className="text-xs text-neutral-mid">{d.note}</p>
        </>)}
      </div>
    </PlatformShell>
  )
}
