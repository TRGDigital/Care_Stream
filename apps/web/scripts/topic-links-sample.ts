import { loadCatalogue, pick } from '../src/lib/topic-links'
const SPEC: Record<string, any> = {
  audit: { neighbours: 3, course: 1, policy: 1, scenario: 1, blog: 2 },
  scenario: { neighbours: 3, audit: 2, policy: 1, course: 1 },
  blog: { audit: 1, scenario: 1, policy: 1, course: 1 },
  course: { audit: 1, scenario: 1, policy: 1 },
  policy: { audit: 1, scenario: 1, course: 1 },
}
async function main() {
  const all = await loadCatalogue()
  const by: Record<string, number> = {}; all.forEach(i => (by[i.kind] = (by[i.kind] ?? 0) + 1)); console.log('catalogue', by)
  const every = process.argv[2] === 'all'
  const inbound = new Map<string, number>(); const stats: Record<string, number[]> = {}
  for (const it of all) {
    const l = pick(all, it, SPEC[it.kind])
    l.forEach(x => inbound.set(x.path, (inbound.get(x.path) ?? 0) + 1))
    ;(stats[it.kind] ??= []).push(l.filter(x => x.kind !== it.kind).length)
    if (!every && ((it.kind === 'audit' || it.kind === 'scenario' || it.kind === 'blog') && Math.random() < 0.05)) console.log(`\n[${it.kind}] ${it.title}\n` + l.map(x => `   ${x.kind.padEnd(8)} ${x.title}`).join('\n'))
  }
  for (const k of ['audit', 'scenario']) { const v = all.filter(i => i.kind === k).map(i => inbound.get(i.path) ?? 0); v.sort((a, b) => a - b); console.log(k, 'new inlinks: min', v[0], 'median', v[Math.floor(v.length / 2)], 'max', v[v.length - 1]) }
  for (const k of Object.keys(stats)) console.log(k, 'cross-kind links per page, mean', (stats[k].reduce((a, b) => a + b, 0) / stats[k].length).toFixed(1), '| pages with none', stats[k].filter(x => x === 0).length, 'of', stats[k].length)
}
main()
