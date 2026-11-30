// The home page policy check: file checks, the "counts only" promise, the protections, and the claim wiring.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
process.env.OPENAI_API_KEY ||= 'test'; process.env.ANTHROPIC_API_KEY ||= 'test'; process.env.PINECONE_API_KEY ||= 'test'   // the AI clients are created on import; nothing here calls them
const load = async () => ({ ...(await import('../routes/policy-check-public')), ...(await import('../services/policy-check/engine')) })

const src = (f: string) => fs.readFileSync(path.resolve(__dirname, f), 'utf8')

test('POLICY CHECK: the file type comes from the real bytes, and a disguised file is refused', async () => {
  const { sniff } = await load()
  assert.equal(sniff('Safeguarding.pdf', Buffer.from('%PDF-1.7 ....')), 'application/pdf')
  assert.equal(sniff('x.docx', Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2])), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  assert.equal(sniff('notes.txt', Buffer.from('plain words')), 'text/plain')
  assert.equal(sniff('evil.pdf', Buffer.from('MZ\x90\x00 an exe')), null)          // a program renamed to .pdf
  assert.equal(sniff('evil.docx', Buffer.from('%PDF-1.7')), null)                  // the name and the bytes disagree
  assert.equal(sniff('photo.png', Buffer.from([0x89, 0x50, 0x4e, 0x47])), null)    // not a document type we take
  assert.equal(sniff('bin.txt', Buffer.from([65, 0, 66, 0])), null)                // a binary pretending to be text
})

test('POLICY CHECK: only something that looks like a policy is checked', async () => {
  const { looksLikePolicy, MIN_TEXT_CHARS } = await load()
  assert.equal(looksLikePolicy('Safeguarding policy', 'x'.repeat(MIN_TEXT_CHARS - 1)).ok, false)   // too short to read
  const body = 'Purpose and scope. This policy sets out how staff must act. '.repeat(40)
  assert.equal(looksLikePolicy('Safeguarding Adults Policy', body).ok, true)
  assert.equal(looksLikePolicy('Medication Training Exam Answer Sheet', body).ok, false)           // an exam, not a policy
})

test('POLICY CHECK: the plan always has the four fixed steps and finishes only when every step is done or skipped', async () => {
  const { isFinished, BASE_PLAN } = await load()
  assert.deepEqual(BASE_PLAN.map(p => p.key), ['read', 'scope', 'outofdate', 'wording'])
  const plan = BASE_PLAN.map(p => ({ ...p }))
  assert.equal(isFinished(plan), false)
  plan.forEach((p, i) => { p.state = i % 2 ? 'skipped' : 'done' })
  assert.equal(isFinished(plan), true)
})

test('POLICY CHECK: a visitor is only ever given counts, never a finding', () => {
  const pub = src('../routes/policy-check-public.ts')
  const snap = pub.slice(pub.indexOf('function snapshot'), pub.indexOf('async function sweep'))
  assert.match(snap, /counts: finished \? t\.counts : null/)
  assert.doesNotMatch(snap, /t\.result/)                       // the findings column is never read for a visitor
  const okCalls = pub.match(/ok\(res, [^\n]*/g) ?? []
  assert.ok(okCalls.length >= 4 && okCalls.every(c => /^ok\(res, (snapshot\(|\{ enabled)/.test(c)), 'every response to a visitor is a snapshot or the config: ' + okCalls.join(' | '))
  const authed = src('../routes/policy-check.ts')
  assert.match(authed, /t\.tenant_id !== tenantOf\(req\)/)       // the full result needs the account that claimed it
})

test('POLICY CHECK: the protections are all in place and it ships switched off', () => {
  const pub = src('../routes/policy-check-public.ts')
  assert.match(pub, /POLICY_CHECK_ENABLED \?\? 'false'/)                                  // dark launch
  assert.match(pub, /company_website/)                                                   // honeypot
  assert.match(pub, /PER_VISITOR_PER_DAY = 2/); assert.match(pub, /POLICY_CHECK_DAILY_CAP \?\? 100/)
  assert.match(pub, /scan\.status !== 'clean' && process\.env\.POLICY_CHECK_ALLOW_UNSCANNED !== 'true'/)   // the virus scan is mandatory
  assert.match(pub, /req\.body\?\.consent !== 'yes'/)                                    // consent is required
  assert.match(pub, /turnstile/i)
  assert.match(pub, /text_body: null/)                                                   // the policy text is erased
  assert.match(pub, /RETENTION_DAYS = 7/)
})

test('POLICY CHECK: signing up claims it, and the Free API guard lets the account read it', () => {
  const auth = src('../routes/auth.ts')
  assert.match(auth, /check_token:\s+z\.string\(\)\.regex\(\/\^\[a-f0-9\]\{48\}\$\/\)\.optional\(\)/)
  assert.match(auth, /policyCheckTrial\.updateMany\(\{ where: \{ token: parsed\.data\.check_token, tenant_id: null, status: 'done' \}/)
  assert.match(auth, /&check=\$\{claimedCheck\}/)
  assert.match(src('../middleware/freeTierGuard.ts'), /\^\\\/policy-check\\\/\[a-f0-9\]\{48\}\(\\\/claim\)\?\$/)
  assert.match(src('../app.ts'), /app\.use\('\/public\/policy-check', policyCheckPublicRouter\)/)
})

test('POLICY CHECK (web): sits under the Well-led section, shows counts only, says nothing about a rating, and carries the check through sign up', () => {
  const web = (f: string) => fs.readFileSync(path.resolve(__dirname, '../../../web/src', f), 'utf8')
  const home = web('components/marketing/home-page-v2.tsx')
  assert.ok(home.indexOf('<WellLedSection />') < home.indexOf('<PolicyCheckSection />'), 'below the Well-led section')
  const comp = web('components/marketing/policy-check-home.tsx')
  const copy = comp.replace(/^\s*\/\/.*$/gm, '')
  assert.doesNotMatch(copy, /[–—]/)                                   // no dashes in site copy
  assert.doesNotMatch(copy, /CQC compliant|guarantee|rating will|your rating/i)
  assert.match(copy, /not a statement about whether your service is compliant/)
  assert.doesNotMatch(copy, /\.result\b|findings/)                               // the visitor card has no findings to show
  assert.match(copy, /check=\$\{snap\.token\}/)
  assert.match(copy, /if \(!cfg\?\.enabled\) return null/)                      // renders nothing until it is switched on
  assert.match(web('app/(signup)/register/register-form.tsx'), /check_token: initial\.check \|\| undefined/)
  assert.match(web('app/(auth)/verify-email/page.tsx'), /`\/policy-check\/\$\{check\}`/)
  assert.match(web('middleware.ts'), /FREE_ALLOWED = \[[^\]]*'\/policy-check'/)
})

test('POLICY CHECK: the seven wording checks match the account, a regulation is always looked for, and usage stays visible after clean up', async () => {
  const { HEALTH_CHECKS } = await import('../services/policy-testing/clarity')
  const web = (f: string) => fs.readFileSync(path.resolve(__dirname, '../../../web/src', f), 'utf8')
  const home = web('components/marketing/policy-check-home.tsx')
  const listed = (home.match(/const WORDING_CHECKS = \[([^\]]*)\]/)?.[1] ?? '').split(/',\s*'/).map(s => s.replace(/^'|'$/g, '').trim())
  assert.deepEqual(listed, HEALTH_CHECKS.map(c => c.label))            // the same seven, in the same words, as Policy health in an account
  const eng = src('../services/policy-check/engine.ts')
  assert.match(eng, /pickByTopic\(checkable/)                          // when the title does not decide it, the topic does
  assert.match(eng, /checkBands\(r\.findings, r\.metrics\.words\)/)
  assert.match(eng, /CANDIDATE_FLOOR = 0\.35/); assert.match(eng, /MAX_REGULATIONS = 3/)
  const pub = src('../routes/policy-check-public.ts')
  assert.doesNotMatch(pub, /policyCheckTrial\.deleteMany/)             // never deleted outright: the platform keeps the counts
  assert.match(pub, /data: \{ policy_name: '', result: \{\}, plan: \[\], state: \{\} \}/)
  const admin = src('../routes/policy-check-admin.ts')
  assert.match(admin, /policyCheckAdminRouter\.use\(requirePlatformAdmin\)/)
  assert.doesNotMatch(admin, /result: true/)                           // the console reads counts, never findings
  assert.match(src('../app.ts'), /app\.use\('\/admin\/home-policy-test', policyCheckAdminRouter\)/)
  assert.match(web('components/platform-shell.tsx'), /label: 'Home page policy test'/)
})

test('POLICY CHECK: an allowed IP skips only the per visitor limit', async () => {
  const { allowedIp } = await load()
  const list = '203.0.113.7, 198.51.100.20'
  assert.equal(allowedIp('203.0.113.7', list), true)
  assert.equal(allowedIp('::ffff:198.51.100.20', list), true)       // the form an IPv4 address takes behind some proxies
  assert.equal(allowedIp('203.0.113.8', list), false)
  assert.equal(allowedIp('203.0.113.7', ''), false)                  // nothing allowed when the setting is empty
  assert.equal(allowedIp(undefined, list), false)
  const pub = src('../routes/policy-check-public.ts')
  assert.match(pub, /!allowedIp\(req\.ip\) && \(await/)                // only the per visitor count is skipped
  assert.match(pub, /DAILY_CAP\(\)\) \{ err\(res, 'BUSY'/)             // the daily cap still applies
  assert.doesNotMatch(pub, /\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/)       // no address written into the code
})
