'use client'

// How the CQC Well-led exit popup performs: shown, started the form, closed, asked for a demo.
// Anonymous counts only. Your own addresses (POLICY_CHECK_ALLOW_IPS) are left out.

import { useEffect, useState } from 'react'
import { usePlatformAuth } from '@/hooks/use-platform-auth'
import { PlatformShell } from '@/components/platform-shell'
import { Loader2, DoorOpen } from 'lucide-react'

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'

type Row = { key: string; shown: number; engaged: number; submitted: number; closed: number; rate: number }
type Stats = {
  totals: { shown: number; engaged: number; submitted: number; closed: number; today: number; d7: number; d30: number; engage_rate: number; submit_rate: number; close_rate: number; avg_secs: number }
  demo_requests: { total: number; d30: number }
  internal_events: number
  progress: { typed: number; typed_no_demo: number; with_detail: number; stopped_at: Array<{ field: string; visitors: number }>; filled: Array<{ field: string; visitors: number }>; blocked_by_browser: Array<{ field: string; visitors: number }>; blocked_total: number; send_failed: number; focused_only_old: number }
  by_trigger: Row[]; by_device: Row[]; by_topic: Row[]; by_page: Row[]
  by_day: Array<{ day: string; shown: number; submitted: number }>
  recent: Array<{ at: string; page: string; topic: string; device: string; trigger: string; secs: number; outcome: string }>
  note: string
}

const TOPIC: Record<string, string> = { gov: 'Governance', learn: 'Learning and improvement', edi: 'Inclusion', cult: 'Shared direction' }
const KEY: Record<string, string> = { mouse: 'Mouse left the window', scroll: 'Scrolled back up (phone)', desktop: 'Desktop', phone: 'Phone' }

const Card = ({ label, value, sub }: { label: string; value: string | number; sub?: string }) => (
  <div className="rounded-2xl border border-gray-100 bg-white p-4"><p className="text-3xl font-extrabold text-neutral-dark">{value}</p><p className="text-sm font-semibold text-neutral-dark">{label}</p>{sub && <p className="text-xs text-neutral-mid">{sub}</p>}</div>
)

function Table({ title, rows, label }: { title: string; rows: Row[]; label?: (k: string) => string }) {
  return (
    <section className="rounded-2xl border border-gray-100 bg-white p-5">
      <h2 className="text-lg font-bold text-neutral-dark">{title}</h2>
      <table className="mt-3 w-full text-sm"><thead><tr className="text-left text-xs text-neutral-mid"><th className="py-1">&nbsp;</th><th>Shown</th><th>Started form</th><th>Demo requests</th><th>Rate</th></tr></thead>
        <tbody>{rows.map(r => <tr key={r.key} className="border-t border-gray-100"><td className="max-w-[16rem] truncate py-1.5 pr-2">{label ? label(r.key) : r.key}</td><td>{r.shown}</td><td>{r.engaged}</td><td>{r.submitted}</td><td>{r.rate}%</td></tr>)}
          {rows.length === 0 && <tr><td className="py-3 text-neutral-mid" colSpan={5}>Nothing yet.</td></tr>}</tbody></table>
    </section>
  )
}

export default function ExitPopupPage() {
  const token = usePlatformAuth()
  const [d, setD] = useState<Stats | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!token) return
    fetch(`${API_URL}/admin/exit-popup`, { headers: { Authorization: `Bearer ${token}` } })
      .then(async r => { const b = await r.json().catch(() => null); if (!r.ok || !b?.success) throw new Error(b?.error?.message ?? 'Could not load.'); return b.data as Stats })
      .then(setD).catch(e => setError(e.message))
  }, [token])

  const max = Math.max(1, ...(d?.by_day ?? []).map(x => x.shown))
  return (
    <PlatformShell>
      <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-8">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold text-neutral-dark"><DoorOpen size={22} />Exit popup</h1>
          <p className="mt-1 text-sm text-neutral-mid">&ldquo;Before you go: can you show CQC you are well led?&rdquo; on the Well-led pages, blogs, scenarios, collections, audits, policies and topics. A demo request form for visitors who are about to leave.</p>
        </div>
        {error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {!d && !error && <div className="flex justify-center p-12"><Loader2 className="animate-spin text-neutral-mid" /></div>}
        {d && (<>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Card label="Shown today" value={d.totals.today} />
            <Card label="Shown, last 7 days" value={d.totals.d7} />
            <Card label="Shown, last 30 days" value={d.totals.d30} />
            <Card label="Shown, last 90 days" value={d.totals.shown} />
            <Card label="Typed in the form" value={`${d.totals.engage_rate}%`} sub={`${d.totals.engaged} visitors typed at least one letter`} />
            <Card label="Asked for a demo" value={d.totals.submitted} sub={`${d.totals.submit_rate}% of those shown`} />
            <Card label="Closed it" value={`${d.totals.close_rate}%`} sub={`${d.totals.closed} visitors`} />
            <Card label="Demo requests received" value={d.demo_requests.total} sub={`${d.demo_requests.d30} in the last 30 days (the real leads)`} />
          </div>

          <section className="rounded-2xl border border-gray-100 bg-white p-5">
            <h2 className="text-lg font-bold text-neutral-dark">Where people stop</h2>
            <p className="mt-1 text-sm text-neutral-mid">Counted from 4 Dec 2026. Only field names are recorded, never what someone typed. The old "started the form" figure ({d.progress.focused_only_old} events) counted the first field being focused automatically when the popup opened, so it is no longer used.</p>
            <div className="mt-4 grid gap-6 md:grid-cols-3">
              {[
                { t: 'Last field they were in (typed, no demo)', rows: d.progress.stopped_at, note: `${d.progress.with_detail} of ${d.progress.typed_no_demo} told us (the rest left the page without closing it)` },
                { t: 'Fields filled in by the time they left', rows: d.progress.filled, note: 'Visitors with that field filled, of everyone shown' },
                { t: 'Stopped by the form itself', rows: [...d.progress.blocked_by_browser, { field: 'send failed', visitors: d.progress.send_failed }], note: 'The browser refused to submit (that field was empty or wrong), or sending the request failed' },
              ].map(b => (
                <div key={b.t}>
                  <h3 className="text-sm font-semibold text-neutral-dark">{b.t}</h3>
                  <table className="mt-2 w-full text-sm"><tbody>{b.rows.map(r => <tr key={r.field} className="border-t border-gray-100"><td className="py-1.5 capitalize">{r.field}</td><td className="text-right font-semibold">{r.visitors}</td></tr>)}</tbody></table>
                  <p className="mt-1 text-xs text-neutral-mid">{b.note}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-2xl border border-gray-100 bg-white p-5">
            <h2 className="text-lg font-bold text-neutral-dark">Last 30 days</h2>
            <div className="mt-4 flex h-32 items-end gap-1" role="img" aria-label="Times shown per day">
              {d.by_day.map(x => (
                <div key={x.day} className="group relative flex-1">
                  <div className="w-full rounded-t bg-teal/30" style={{ height: `${(x.shown / max) * 100}%`, minHeight: x.shown ? 3 : 0 }}>
                    <div className="w-full rounded-t bg-teal" style={{ height: x.shown ? `${(x.submitted / x.shown) * 100}%` : 0 }} />
                  </div>
                  <span className="pointer-events-none absolute -top-8 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded bg-neutral-dark px-2 py-1 text-[11px] text-white group-hover:block">{x.day.slice(5)}: shown {x.shown}, demo requests {x.submitted}</span>
                </div>
              ))}
            </div>
            <p className="mt-2 text-xs text-neutral-mid">Light bars: times shown. Dark part: those that asked for a demo. The popup is shown once per visit, then not again for 14 days.</p>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <Table title="By how it was triggered" rows={d.by_trigger} label={k => KEY[k] ?? k} />
            <Table title="By device" rows={d.by_device} label={k => KEY[k] ?? k} />
            <Table title="By Well-led message" rows={d.by_topic} label={k => TOPIC[k] ?? k} />
            <Table title="By page" rows={d.by_page} />
          </div>

          <section className="rounded-2xl border border-gray-100 bg-white p-5">
            <h2 className="text-lg font-bold text-neutral-dark">Latest visitors who saw it</h2>
            <div className="mt-3 max-h-96 overflow-y-auto">
              <table className="w-full text-sm"><thead><tr className="text-left text-xs text-neutral-mid"><th className="py-1">When</th><th>Page</th><th>Device</th><th>Seconds in</th><th>What happened</th></tr></thead>
                <tbody>{d.recent.map((r, i) => (
                  <tr key={i} className="border-t border-gray-100 align-top">
                    <td className="py-1.5 pr-2 whitespace-nowrap text-xs text-neutral-mid">{new Date(r.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                    <td className="max-w-[18rem] truncate pr-2">{r.page}</td><td className="pr-2">{KEY[r.device] ?? r.device}</td><td className="pr-2">{r.secs}</td>
                    <td className={r.outcome === 'requested a demo' ? 'font-bold text-green-700' : ''}>{r.outcome}</td>
                  </tr>))}
                  {d.recent.length === 0 && <tr><td className="py-3 text-neutral-mid" colSpan={5}>Nobody has seen it yet.</td></tr>}</tbody></table>
            </div>
          </section>
          <p className="text-xs text-neutral-mid">{d.note}{d.internal_events > 0 ? ` ${d.internal_events} events from your own addresses are left out.` : ''}</p>
        </>)}
      </div>
    </PlatformShell>
  )
}
