import test from 'node:test'
import assert from 'node:assert/strict'

// subscriptionMonthlyPence turns a Stripe subscription into its monthly price in pence (before tax).
const load = async () => (await import('../services/billing/revenue')).subscriptionMonthlyPence
const sub = (items: any[], discount?: any) => ({ items: { data: items }, discount }) as any
const item = (unit: number, interval: string, qty = 1, interval_count = 1) => ({ price: { unit_amount: unit, recurring: { interval, interval_count } }, quantity: qty })

test('a monthly plan is its price', async () => {
  const f = await load()
  assert.equal(f(sub([item(23000, 'month')])), 23000)
})
test('an annual plan is spread over twelve months', async () => {
  const f = await load()
  assert.equal(f(sub([item(276000, 'year')])), 23000)
})
test('quantity multiplies, a percent discount reduces, a trial or one-off adds nothing', async () => {
  const f = await load()
  assert.equal(f(sub([item(10000, 'month', 3)])), 30000)
  assert.equal(f(sub([item(38500, 'month')], { coupon: { percent_off: 20, duration: 'forever' } })), 30800)
  assert.equal(f(sub([{ price: { unit_amount: 2599, recurring: null }, quantity: 1 }])), 0)
})
