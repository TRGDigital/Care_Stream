import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import express from 'express'
import { createOwnerRouter } from './owner'

const TOKEN = 'o'.repeat(40)
const at = new Date('2026-12-01T10:00:00Z')
const queries: any[] = []
const many = (rows: any[]) => async (args: any) => { queries.push(args); return rows }
const tenant = (id: string, o: any = {}) => ({ id, name: `Home ${id}`, tier: 'full', subscription_status: 'active', stripe_subscription_id: 'sub_x', enterprise_discount: false, closure_requested_at: null, created_at: at, plan: { name: 'Professional', price_monthly_pence: 10000 }, ...o })
const prisma = {
  marketingLead: { findMany: many([{ id: '1', type: 'demo', name: 'Ann', email: 'ann@example.test', phone: null, message: 'm'.repeat(1500), status: 'new', created_at: at }]), count: async () => 7 },
  lpSubmission: { findMany: many([{ id: '2', data: { fullName: 'Bo', workEmail: 'bo@example.test', secret: 'no' }, status: 'new', created_at: new Date('2026-12-02T10:00:00Z') }]), count: async () => 1 },
  tenant: { findMany: many([tenant('a', { enterprise_discount: true }), tenant('b', { stripe_subscription_id: null }), tenant('g', { tier: 'training_only' })]) },
  trainingLicense: { findMany: many([{ tenant_id: 'g' }]) },
  user: { findMany: many([{ tenant_id: 'a', name: 'Cat', email: 'cat@example.test', is_active: true, last_login_at: at, created_at: at }]) },
}

async function withServer(run: (get: (auth?: string) => Promise<Response>) => Promise<void>) {
  const app = express(); app.use('/owner', createOwnerRouter({ prisma }))
  const server = http.createServer(app); await new Promise<void>(r => server.listen(0, r))
  const url = `http://127.0.0.1:${(server.address() as any).port}/owner/central`
  try { await run(auth => fetch(url, { headers: auth ? { Authorization: auth } : {} })) } finally { server.close() }
}

test('503 when the token is unset or short, 401 when missing or wrong', async () => {
  await withServer(async get => {
    delete process.env.OWNER_API_TOKEN; assert.equal((await get(`Bearer ${TOKEN}`)).status, 503)
    process.env.OWNER_API_TOKEN = 'short'; assert.equal((await get('Bearer short')).status, 503)
    process.env.OWNER_API_TOKEN = TOKEN
    for (const auth of [undefined, 'Bearer wrong', TOKEN]) assert.equal((await get(auth)).status, 401)
  })
})

test('contract shape, grant learners left out, only listed columns read', async () => {
  process.env.OWNER_API_TOKEN = TOKEN
  await withServer(async get => {
    const res = await get(`Bearer ${TOKEN}`)
    assert.equal(res.headers.get('cache-control'), 'no-store')
    const j = await res.json() as any
    assert.deepEqual(j.totals, { leads: 8, clients: 2 })
    assert.deepEqual(j.leads.map((l: any) => l.id), ['lp:2', 'lead:1'])
    assert.equal(j.leads[1].message.length, 1000)
    assert.equal(JSON.stringify(j).includes('secret'), false)
    assert.deepEqual(j.clients.map((c: any) => [c.id, c.email, c.monthlyPence, c.lastActiveAt]), [['a', 'cat@example.test', 8000, at.toISOString()], ['b', '', null, null]])
  })
  for (const q of queries) assert.ok(q.select && !q.include)
})
