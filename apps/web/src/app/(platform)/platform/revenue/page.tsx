'use client'

import { useEffect, useState } from 'react'
import { usePlatformAuth } from '@/hooks/use-platform-auth'
import { createPlatformClient, type RevenueData } from '@/lib/platform-api'
import { PlatformShell } from '@/components/platform-shell'
import { AlertCircle, Building2, CheckCircle2, Loader2, RefreshCw, TrendingUp, Wallet, Zap } from 'lucide-react'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function pence(p: number) {
  return new Intl.NumberFormat('en-GB', {
    style:    'currency',
    currency: 'GBP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(p / 100)
}

function penceExact(p: number | null) {
  if (p === null) return '—'
  return new Intl.NumberFormat('en-GB', {
    style:    'currency',
    currency: 'GBP',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(p / 100)
}

const BILLING: Record<string, { label: string; cls: string }> = {
  paid:      { label: 'Paying',    cls: 'bg-green-100 text-green-700' },
  past_due:  { label: 'Past due',  cls: 'bg-orange-100 text-orange-700' },
  trial:     { label: 'Trial',     cls: 'bg-blue-100 text-blue-700' },
  comped:    { label: 'Comped',    cls: 'bg-purple-100 text-purple-700' },
  cancelled: { label: 'Cancelled', cls: 'bg-gray-100 text-gray-600' },
  none:      { label: 'No plan',   cls: 'bg-gray-100 text-gray-500' },
}
function BillingBadge({ b }: { b: string }) {
  const m = BILLING[b] ?? BILLING.none
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${m.cls}`}>{m.label}</span>
}

/** Plain bars, no chart library: one bar per period, the tallest fills the height. */
function Bars({ rows, label }: { rows: Array<{ key: string; value: number; tip: string }>; label: (k: string) => string }) {
  const max = Math.max(1, ...rows.map(r => r.value))
  return (
    <div>
      <div className="flex h-40 items-end gap-1">
        {rows.map(r => (
          <div key={r.key} className="group relative flex h-full flex-1 items-end" title={r.tip}>
            <div className={`w-full rounded-t ${r.value > 0 ? 'bg-teal' : 'bg-gray-100'}`} style={{ height: `${Math.max(r.value > 0 ? 4 : 1, (r.value / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-1 text-[10px] text-neutral-mid">
        {rows.map((r, i) => (
          <div key={r.key} className="flex-1 text-center">{i % Math.ceil(rows.length / 6) === 0 ? label(r.key) : ''}</div>
        ))}
      </div>
    </div>
  )
}

function SummaryCard({
  label, value, sub, accent = false, Icon,
}: {
  label:   string
  value:   string
  sub?:    string
  accent?: boolean
  Icon:    React.ElementType
}) {
  return (
    <div className={`rounded-xl border p-5 ${accent ? 'border-teal/30 bg-teal-light' : 'border-gray-200 bg-white'}`}>
      <div className="mb-3 flex items-center gap-2">
        <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${accent ? 'bg-teal/10' : 'bg-neutral-light'}`}>
          <Icon size={15} className={accent ? 'text-teal' : 'text-neutral-mid'} />
        </div>
        <p className="text-xs font-medium text-neutral-mid">{label}</p>
      </div>
      <p className={`text-2xl font-bold ${accent ? 'text-teal' : 'text-neutral-dark'}`}>{value}</p>
      {sub && <p className="mt-1 text-xs text-neutral-mid">{sub}</p>}
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function RevenuePage() {
  const token = usePlatformAuth()
  const [data,    setData]    = useState<RevenueData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = (refresh = false) => {
    if (!token) return
    if (refresh) setRefreshing(true)
    createPlatformClient(token).revenue(refresh)
      .then(d => { setData(d); setError(null) })
      .catch(e => setError(e.message))
      .finally(() => { setLoading(false); setRefreshing(false) })
  }

  useEffect(() => { load() }, [token])   // eslint-disable-line react-hooks/exhaustive-deps

  if (!token) return null

  return (
    <PlatformShell>
      <div className="space-y-8">

        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-semibold text-neutral-dark">Revenue</h1>
            <p className="mt-1 max-w-3xl text-sm text-neutral-mid">
              Taken straight from Stripe: recurring revenue is the monthly price of live Stripe subscriptions, and the charts are what customers were actually charged, less refunds.
              Accounts that are active here but have nothing in Stripe are comped or internal, and are counted separately so they never look like income.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {data?.stripe_connected ? (
              <span className="flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs font-medium text-green-700">
                <CheckCircle2 size={13} /> Stripe connected
              </span>
            ) : data ? (
              <span className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700">
                <AlertCircle size={13} /> Stripe unavailable
              </span>
            ) : null}
            <button onClick={() => load(true)} disabled={loading || refreshing}
              className="flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-neutral-dark hover:bg-neutral-light disabled:opacity-50">
              <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} /> Refresh
            </button>
          </div>
        </div>

        {data && !data.stripe_connected && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Could not read Stripe{data.stripe_error ? `: ${data.stripe_error}` : ''}. The figures below are from the database only and may count comped accounts as paying. Money charts are blank until Stripe responds.
          </div>
        )}

        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
        )}

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <Loader2 size={28} className="animate-spin text-neutral-mid" />
          </div>
        ) : data && (
          <>
            {/* ── Summary cards ─────────────────────────────────────────────── */}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <SummaryCard
                label="Monthly recurring revenue"
                value={pence(data.summary.mrr_pence)}
                sub={`${data.summary.active_count} paying subscription${data.summary.active_count !== 1 ? 's' : ''}, before VAT`}
                accent
                Icon={TrendingUp}
              />
              <SummaryCard
                label="Annual recurring revenue"
                value={pence(data.summary.arr_pence)}
                sub="MRR × 12"
                Icon={TrendingUp}
              />
              <SummaryCard
                label="Taken, last 30 days"
                value={data.stripe ? pence(data.stripe.paid_last_30d_pence) : '—'}
                sub={data.stripe ? `${pence(data.stripe.paid_last_30d_by_kind.subscription)} subscriptions, ${pence(data.stripe.paid_last_30d_by_kind.one_off)} courses and policies` : 'Needs Stripe'}
                Icon={Wallet}
              />
              <SummaryCard
                label="Taken, this month"
                value={data.stripe ? pence(data.stripe.paid_this_month_pence) : '—'}
                sub={data.stripe ? `${pence(data.stripe.paid_12m_pence)} in the last 12 months` : 'Needs Stripe'}
                Icon={Wallet}
              />
            </div>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <SummaryCard label="Paying subscriptions" value={String(data.summary.active_count)} sub={`${data.summary.trialling_count} on trial`} Icon={Building2} />
              <SummaryCard label="Comped or internal" value={String(data.summary.comped_count ?? 0)} sub="Active here, nothing in Stripe" Icon={Building2} />
              <SummaryCard label="Past due or cancelled" value={`${data.summary.past_due_count} / ${data.summary.cancelled_count}`} sub="Past due / cancelled" Icon={Building2} />
              <SummaryCard label="Total clients" value={String(data.summary.total_count)} sub={data.stripe ? `Refunded in 12 months: ${pence(data.stripe.refunded_12m_pence)}` : 'All statuses'} Icon={Building2} />
            </div>
            {data.stripe?.truncated && (
              <p className="text-xs text-amber-700">Stripe has more records than one request reads, so the older totals may be slightly low.</p>
            )}

            {/* ── Status breakdown bar ──────────────────────────────────────── */}
            {data.summary.total_count > 0 && (() => {
              const segments = [
                { label: 'Paying',    count: data.summary.active_count,    color: 'bg-green-500'  },
                { label: 'Comped',    count: data.summary.comped_count ?? 0, color: 'bg-purple-400' },
                { label: 'Trial',     count: data.summary.trialling_count, color: 'bg-blue-400'   },
                { label: 'Past due',  count: data.summary.past_due_count,  color: 'bg-orange-400' },
                { label: 'Cancelled', count: data.summary.cancelled_count, color: 'bg-gray-300'   },
              ].filter(s => s.count > 0)
              const total = data.summary.total_count
              return (
                <div className="rounded-xl border border-gray-200 bg-white p-5">
                  <h2 className="mb-4 text-sm font-semibold text-neutral-dark">Subscription status breakdown</h2>
                  <div className="flex h-3 w-full overflow-hidden rounded-full">
                    {segments.map(s => (
                      <div
                        key={s.label}
                        className={`${s.color} transition-all`}
                        style={{ width: `${(s.count / total) * 100}%` }}
                        title={`${s.label}: ${s.count}`}
                      />
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-4">
                    {segments.map(s => (
                      <div key={s.label} className="flex items-center gap-2 text-xs text-neutral-mid">
                        <span className={`h-2.5 w-2.5 rounded-full ${s.color}`} />
                        {s.label}: <span className="font-medium text-neutral-dark">{s.count}</span>
                        <span className="text-neutral-mid/60">({Math.round((s.count / total) * 100)}%)</span>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })()}

            {/* ── Plan breakdown ────────────────────────────────────────────── */}
            {data.plan_breakdown.length > 0 && (
              <div className="rounded-xl border border-gray-200 bg-white">
                <div className="border-b border-gray-100 px-5 py-4">
                  <h2 className="text-sm font-semibold text-neutral-dark">Revenue by plan</h2>
                  <p className="mt-0.5 text-xs text-neutral-mid">What Stripe subscriptions bring in per plan, after any discount. Comped accounts are shown but add nothing.</p>
                </div>
                <table className="w-full text-sm">
                  <thead className="border-b border-gray-100 text-left text-xs font-medium uppercase tracking-wide text-neutral-mid">
                    <tr>
                      <th className="px-5 py-3">Plan</th>
                      <th className="px-5 py-3 text-right">List price / mo</th>
                      <th className="px-5 py-3 text-right">Paying</th>
                      <th className="px-5 py-3 text-right">Comped</th>
                      <th className="px-5 py-3 text-right">Trialling</th>
                      <th className="px-5 py-3 text-right">MRR</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.plan_breakdown.map(p => (
                      <tr key={p.plan_name} className="hover:bg-neutral-light/50">
                        <td className="px-5 py-3 font-medium text-neutral-dark">{p.plan_name}</td>
                        <td className="px-5 py-3 text-right text-neutral-mid">{penceExact(p.plan_price_pence)}</td>
                        <td className="px-5 py-3 text-right">
                          <span className="inline-block rounded-full bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                            {p.active_count}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <span className="inline-block rounded-full bg-purple-50 px-2 py-0.5 text-xs font-medium text-purple-700">
                            {p.comped_count ?? 0}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <span className="inline-block rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-600">
                            {p.trialling_count}
                          </span>
                        </td>
                        <td className="px-5 py-3 text-right font-semibold text-teal">
                          {p.mrr_pence > 0 ? penceExact(p.mrr_pence) : <span className="text-neutral-mid font-normal">—</span>}
                        </td>
                      </tr>
                    ))}
                    {/* Totals row */}
                    <tr className="border-t-2 border-gray-200 bg-neutral-light/40">
                      <td className="px-5 py-3 text-xs font-semibold uppercase tracking-wide text-neutral-mid" colSpan={5}>Total MRR</td>
                      <td className="px-5 py-3 text-right text-base font-bold text-teal">{penceExact(data.summary.mrr_pence)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {/* ── Latest payments, so any one can be checked against Stripe ── */}
            {data.stripe?.recent && (
              <div className="rounded-xl border border-gray-200 bg-white">
                <div className="border-b border-gray-100 px-5 py-4">
                  <h2 className="text-sm font-semibold text-neutral-dark">Latest payments</h2>
                  <p className="mt-0.5 text-xs text-neutral-mid">The most recent successful charges in Stripe, newest first, less any refund. Courses and policies are one-off purchases.</p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b border-gray-100 text-left text-xs font-medium uppercase tracking-wide text-neutral-mid">
                      <tr><th className="px-5 py-3">Date</th><th className="px-5 py-3">What</th><th className="px-5 py-3">Type</th><th className="px-5 py-3 text-right">Amount</th></tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {data.stripe.recent.map((r, i) => (
                        <tr key={i}>
                          <td className="whitespace-nowrap px-5 py-3 text-xs text-neutral-mid">{new Date(r.at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                          <td className="px-5 py-3 text-neutral-dark">{r.description}</td>
                          <td className="px-5 py-3 text-xs text-neutral-mid">{r.kind === 'subscription' ? 'Subscription' : 'One-off purchase'}</td>
                          <td className="px-5 py-3 text-right font-medium text-neutral-dark">{penceExact(r.net_pence)}{r.refunded_pence > 0 && <span className="ml-1 text-xs font-normal text-orange-600">(refunded {penceExact(r.refunded_pence)})</span>}</td>
                        </tr>
                      ))}
                      {data.stripe.recent.length === 0 && <tr><td colSpan={4} className="px-5 py-6 text-center text-sm text-neutral-mid">No payments in the last 12 months</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ── Revenue charts, from Stripe charges less refunds ─────────── */}
            {data.stripe_connected && (
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-gray-200 bg-white p-5">
                  <h2 className="text-sm font-semibold text-neutral-dark">Taken each day, last 30 days</h2>
                  <p className="mb-4 mt-0.5 text-xs text-neutral-mid">Every successful charge less refunds, including VAT where Stripe charged it.</p>
                  <Bars
                    rows={data.daily_series.map(d => ({ key: d.date, value: d.revenue_pence, tip: `${d.date}: ${penceExact(d.revenue_pence)}` }))}
                    label={k => new Date(k).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}
                  />
                </div>
                <div className="rounded-xl border border-gray-200 bg-white p-5">
                  <h2 className="text-sm font-semibold text-neutral-dark">Taken each month, last 12 months</h2>
                  <p className="mb-4 mt-0.5 text-xs text-neutral-mid">Subscriptions and one-off purchases together. Hover a bar for the split.</p>
                  <Bars
                    rows={data.monthly_series.map(m => ({
                      key: m.month, value: m.revenue_pence,
                      tip: `${m.month}: ${penceExact(m.revenue_pence)} (subscriptions ${penceExact(m.subscription_pence ?? 0)}, courses and policies ${penceExact(m.one_off_pence ?? 0)})`,
                    }))}
                    label={k => new Date(`${k}-01`).toLocaleDateString('en-GB', { month: 'short' })}
                  />
                </div>
              </div>
            )}

            {/* ── Client revenue table ──────────────────────────────────────── */}
            <div className="rounded-xl border border-gray-200 bg-white">
              <div className="border-b border-gray-100 px-5 py-4">
                <h2 className="text-sm font-semibold text-neutral-dark">All clients</h2>
                <p className="mt-0.5 text-xs text-neutral-mid">
                  Each client matched to its Stripe subscription. Comped means active here with nothing in Stripe.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="border-b border-gray-100 text-left text-xs font-medium uppercase tracking-wide text-neutral-mid">
                    <tr>
                      <th className="px-5 py-3">Client</th>
                      <th className="px-5 py-3">Plan</th>
                      <th className="px-5 py-3 text-right">Stripe / mo</th>
                      <th className="px-5 py-3">Billing</th>
                      <th className="px-5 py-3">Stripe customer</th>
                      <th className="px-5 py-3">Joined</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {data.clients.map(c => (
                      <tr key={c.id} className="hover:bg-neutral-light/50">
                        <td className="px-5 py-3 font-medium text-neutral-dark">{c.name}</td>
                        <td className="px-5 py-3 text-neutral-mid">{c.plan_name ?? <span className="italic text-neutral-mid/60">None</span>}</td>
                        <td className="px-5 py-3 text-right">
                          {(c.stripe_mrr_pence ?? 0) > 0
                            ? <span className="font-medium text-neutral-dark">{penceExact(c.stripe_mrr_pence ?? 0)}</span>
                            : <span className="text-neutral-mid/60">—</span>
                          }
                        </td>
                        <td className="px-5 py-3"><BillingBadge b={c.billing ?? 'none'} /></td>
                        <td className="px-5 py-3">
                          {c.stripe_customer_id
                            ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700">
                                <Zap size={10} />
                                {c.stripe_customer_id}
                              </span>
                            ) : (
                              <span className="text-xs text-neutral-mid/60">Not linked</span>
                            )
                          }
                        </td>
                        <td className="whitespace-nowrap px-5 py-3 text-xs text-neutral-mid">
                          {new Date(c.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </td>
                      </tr>
                    ))}
                    {data.clients.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-5 py-8 text-center text-sm text-neutral-mid">No clients yet</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {/* MRR note */}
              <div className="border-t border-gray-100 px-5 py-3">
                <p className="text-xs text-neutral-mid">
                  Recurring revenue counts <strong className="text-neutral-dark">paying</strong> Stripe subscriptions (and any past due, which are still owed) at their price after discount and before VAT.
                  Trials, comped and cancelled clients add nothing. Figures are cached for five minutes; use Refresh to read Stripe again.
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </PlatformShell>
  )
}
