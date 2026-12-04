import dates from '@/data/page-dates.json'

export interface PageDates { published?: string; modified?: string }

// Real dates from git history (see scripts/page-dates.mjs). Returns nothing for a page without a recorded date: no date is ever guessed.
export function pageDates(kind: 'scenarios' | 'cqc-well-led' | 'care-audits', slug: string): PageDates {
  const d = (dates as any)[kind]?.[slug]
  return d ? { published: d.published, modified: d.modified } : {}
}

/** The day the template for every page of this kind last changed (from git history), or undefined. */
export function templateDate(kind: 'course' | 'policy'): string | undefined {
  return (dates as any).templates?.[kind] || undefined
}

const LONG = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
export const longDate = (iso?: string) => (iso ? LONG.format(new Date(iso + 'T00:00:00Z')) : '')

// "Published 20 November 2026. Last updated 27 November 2026." (or just the first part when the two dates are the same). Empty when no date is known.
export function datesLine(d: PageDates): string {
  if (!d.published && !d.modified) return ''
  const pub = d.published ? `Published ${longDate(d.published)}.` : ''
  const mod = d.modified && d.modified !== d.published ? ` Last updated ${longDate(d.modified)}.` : ''
  return (pub + mod).trim()
}
