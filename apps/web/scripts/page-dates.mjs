// Real publish and modified dates for pages whose content lives in the repository, taken from git history (first commit that added the file,
// and the latest commit that touched it), so structured data and the visible "last updated" line never carry an invented date.
// Run from the repository root: node apps/web/scripts/page-dates.mjs   (then commit src/data/page-dates.json)
import { execFileSync } from 'node:child_process'
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const WEB = 'apps/web'
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trim()
const range = (file) => {
  const lines = git('log', '--follow', '--format=%aI', '--', file).split('\n').filter(Boolean)
  return lines.length ? { published: lines[lines.length - 1].slice(0, 10), modified: lines[0].slice(0, 10) } : null
}
const out = { generated: new Date().toISOString().slice(0, 10), note: 'From git history: first commit that added the file, latest commit that touched it.', scenarios: {}, 'cqc-well-led': {}, 'care-audits': {} }
for (const f of readdirSync(join(WEB, 'src/data/scenarios')).filter(f => f.endsWith('.json'))) {
  const r = range(join(WEB, 'src/data/scenarios', f)); if (r) out.scenarios[f.replace(/\.json$/, '')] = r
}
for (const f of readdirSync(join(WEB, 'src/lib/audit-pages')).filter(f => f.endsWith('.ts') && f !== 'index.ts' && !f.startsWith('_'))) {
  const r = range(join(WEB, 'src/lib/audit-pages', f)); if (r) out['care-audits'][f.replace(/\.ts$/, '')] = r      // each audit's data file is named by its slug
}
const wl = range(join(WEB, 'src/lib/well-led-pages.ts'))      // both Well-led pages are defined in this one file, so they share its dates
if (wl) for (const slug of ['index', 'governance', 'learning', 'inclusion', 'direction']) out['cqc-well-led'][slug] = wl      // 'index' is the /cqc-well-led overview page
// When the TEMPLATE that renders every course page, and every policy page, last changed: the latest commit touching its files. The sitemap uses the later of this and the
// page's own data date for lastmod, so a template change (new links, new schema) tells search engines the pages changed, and a date is never invented.
const latest = (...files) => git('log', '-1', '--format=%aI', '--', ...files).slice(0, 10) || null
out.templates = {
  course: latest(join(WEB, 'src/app/(marketing)/staff-training/[slug]/page.tsx'), join(WEB, 'src/components/marketing/module-page-v2.tsx'), join(WEB, 'src/components/marketing/module-page-v2.css')),
  policy: latest(join(WEB, 'src/app/(marketing)/care-policies/[slug]/page.tsx'), join(WEB, 'src/components/marketing/policy-page-v2.tsx'), join(WEB, 'src/components/marketing/policy-page-v2.css')),
}
writeFileSync(join(WEB, 'src/data/page-dates.json'), JSON.stringify(out, null, 2) + '\n')
console.log('scenarios with dates:', Object.keys(out.scenarios).length, '| cqc-well-led:', Object.keys(out['cqc-well-led']).length, '| care-audits:', Object.keys(out['care-audits']).length)
