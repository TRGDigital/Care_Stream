// The CQC Well-led exit popup: where it shows, how it stays out of the way, and that it sends the demo lead.
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'

const web = (f: string) => fs.readFileSync(path.resolve(__dirname, '../../../web/src', f), 'utf8')

test('WELL-LED EXIT: shows only where the banner shows, plus the overview, never the demo page or the shop', async () => {
  const { showsWellLedExit } = await import('../../../web/src/components/marketing/well-led-exit').catch(() => ({ showsWellLedExit: null as any }))
  if (!showsWellLedExit) { // the component pulls in lucide and the path alias, which this runner cannot resolve: check the rule from source
    const src = web('components/marketing/well-led-exit.tsx')
    assert.match(src, /if \(p === HUB_PATH\) return true\n  return showsWellLedBanner\(p\)/)
    return
  }
  if (/EXIT_POPUP_ENABLED = false/.test(web('components/marketing/well-led-exit.tsx'))) { assert.equal(showsWellLedExit('/blog/some-post'), false, 'popup is switched off'); return }   // switched off on request: nothing shows anywhere
  for (const p of ['/blog/some-post', '/scenarios/x', '/collection/y', '/care-audits/z', '/care-policies/p', '/cqc-well-led', '/cqc-well-led/governance']) assert.equal(showsWellLedExit(p), true, p)
  for (const p of ['/demo', '/pricing', '/', '/care-policies/checkout', '/go/anything', '/blog']) assert.equal(showsWellLedExit(p), false, p)
})

test('WELL-LED EXIT: once a visit, 14 days between, 90 days after a request; owns the exit from the email capture', () => {
  const src = web('components/marketing/well-led-exit.tsx')
  assert.match(src, /watchTopExit\(/)   // the shared rule, not a private one
  assert.match(src, /REPEAT_DAYS = 14/); assert.match(src, /DONE_DAYS = 90/); assert.match(src, /MIN_MS = 8000/)
  const sup = src.slice(src.indexOf('function suppressed'), src.indexOf('type Values'))
  assert.match(sup, /if \(sess\(SHOWN_SESSION\)\) return true/)
  assert.doesNotMatch(sup, /cs-exitq|cs-cap-exit/)   // the email capture's own flags never switch this popup off
  assert.match(src, /otherModalOpen\(\)\) return/)   // and it never stacks on another open modal
  const om = src.slice(src.indexOf('function otherModalOpen'), src.indexOf('// Only our own flags'))
  assert.match(om, /cs\.visibility === 'visible'/)      // a window that is only hidden with CSS (the Book a demo window) is not open
  assert.match(om, /closest\('\[aria-hidden="true"\]'\)/)
  assert.match(src, /get\('exitpopup'\) === '1'/)    // the owner can always preview it
  assert.match(src, /sess\('cs-cap-exit', true\)/)
  assert.match(web('components/marketing/capture-overlay.tsx'), /__csWlExit\) return/)
  assert.match(web('components/marketing/capture-overlay.tsx'), /watchTopExit\(/)   // the email capture exit uses the same rule
  assert.match(web('app/(marketing)/layout.tsx'), /<WellLedBanner \/>\n\s+<WellLedExit \/>/)
})

test('WELL-LED EXIT: it posts a demo lead to the same endpoint as the /demo form, and the copy follows the house rules', () => {
  const src = web('components/marketing/well-led-exit.tsx')
  assert.match(src, /\/public\/marketing\/leads/); assert.match(src, /type: 'demo'/); assert.match(src, /subject: 'CQC Well-led popup'/)
  assert.match(src, /Before you go: can you show CQC you are well led\?/)
  assert.match(src, /not a rating/)
  const copy = src.replace(/^\s*\/\/.*$/gm, '')
  assert.doesNotMatch(copy, /[–—]/); assert.doesNotMatch(copy, /CQC compliant|guarantee/i)
})

test('EXIT INTENT: a fast real mouse stops reporting well below the edge, and the rule still catches it', async () => {
  const { isTopExit, watchTopExit, TOP_EDGE_PX, UP_ZONE_PX } = await import('../../../web/src/lib/exit-intent')
  assert.equal(isTopExit(0, false), true); assert.equal(isTopExit(TOP_EDGE_PX, false), true)
  assert.equal(isTopExit(60, true), true)                  // moving up fast, last seen 60px down
  assert.equal(isTopExit(UP_ZONE_PX, true), true)
  assert.equal(isTopExit(60, false), false)                // not moving up: not an exit
  assert.equal(isTopExit(UP_ZONE_PX + 1, true), false)     // too far down to be heading for the tabs
  // the real wiring, with a stub document
  const handlers: Record<string, Array<(e: any) => void>> = {}
  const on = (k: string) => (n: string, f: any) => { (handlers[k + n] ||= []).push(f) }
  ;(globalThis as any).document = { addEventListener: on('d:'), removeEventListener: () => {}, documentElement: { addEventListener: on('h:'), removeEventListener: () => {} } }
  let fired = 0
  const stop = watchTopExit(() => { fired++ })
  const fire = (k: string, e: any) => (handlers[k] || []).forEach(f => f(e))
  fire('d:mousemove', { clientY: 400 }); fire('d:mousemove', { clientY: 250 }); fire('d:mousemove', { clientY: 90 })
  fire('d:mouseout', { clientY: 90, relatedTarget: null }); assert.equal(fired, 1, 'a fast upward exit stopping at 90px')
  fire('d:mouseout', { clientY: 90, relatedTarget: {} }); assert.equal(fired, 1, 'moving onto another element is not leaving')
  fire('d:mousemove', { clientY: 90 }); fire('d:mousemove', { clientY: 200 })
  fire('d:mouseout', { clientY: 90, relatedTarget: null }); assert.equal(fired, 1, 'moving down is not an exit')
  fire('h:mouseleave', { clientY: -2, relatedTarget: null }); assert.equal(fired, 2, 'the page edge leave also counts')
  stop()
})

test('WELL-LED EXIT: ?exitdebug=1 shows what the browser reports, and is off otherwise', () => {
  const src = web('components/marketing/well-led-exit.tsx')
  assert.match(src, /get\('exitdebug'\) === '1'/); assert.match(src, /exit debug/)
  assert.match(src, /if \(!on\) return/)   // nothing is logged or shown without the switch
})

test('FREE DROPDOWN: the account overlay mentions CQC Well-led as evidence, with a link to the guide, and no dashes or rating claims', () => {
  const src = web('components/marketing/free-dropdown.tsx').replace(/^\s*\/\/.*$/gm, '').replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  assert.match(src, /Start building your evidence for CQC Well-led:/)
  assert.match(src, /href="\/cqc-well-led\?from=free-dropdown"/)
  assert.doesNotMatch(src, /[–—]/)
  assert.doesNotMatch(src, /CQC compliant|guarantee|improve your rating/i)
})

test('EXIT POPUP TRACKING: anonymous events, internal addresses left out, and the console numbers', () => {
  const api = fs.readFileSync(path.resolve(__dirname, '../routes/exit-popup.ts'), 'utf8')
  assert.match(api, /z\.enum\(EVENTS\)/); assert.match(api, /\['shown', 'engaged', 'typed', 'invalid', 'error', 'closed', 'submitted'\]/)
  assert.match(api, /internal: allowedIp\(req\.ip\)/)                      // the owner's own tests are marked, and left out of the numbers
  assert.match(api, /const real = rows\.filter\(r => !r\.internal\)/)
  assert.match(api, /res\.status\(204\)\.end\(\)/)                         // tracking never errors back to the page
  assert.doesNotMatch(api, /\bemail\s*[:=]|ip_hash|user_agent/)         // nothing that identifies a person is stored (the field NAME 'email' appears in progress counts, never a value)
  assert.match(api, /regex\(\/\^\[a-z0-9:;\+_,-\]\*\$\/\)/)                // detail can only hold field names and a status word, never typed text
  assert.match(api, /subject: 'CQC Well-led popup'/)                        // the real leads are counted alongside
  assert.match(fs.readFileSync(path.resolve(__dirname, '../app.ts'), 'utf8'), /app\.use\('\/admin\/exit-popup', exitPopupAdminRouter\)/)
  const pop = web('components/marketing/well-led-exit.tsx')
  assert.match(pop, /track\('shown', ctx\(\)\)/); assert.match(pop, /track\('closed', ctx\(\), progress\(\)\)/); assert.match(pop, /track\('typed', ctx\(\)/); assert.match(pop, /track\('submitted', ctx\(\), progress\(\)\)/)
  assert.doesNotMatch(pop, /track\('engaged'/)                           // focus is not starting the form: the first field is focused automatically
  assert.match(pop, /animate-ping[^"]*motion-reduce:animate-none/)          // the pulsing green dot, still when the visitor prefers reduced motion
  assert.match(web('components/platform-shell.tsx'), /label: 'Exit popup'/)
})
