import Link from 'next/link'

/** The visible breadcrumb trail. It is drawn from the SAME list that goes into the BreadcrumbList schema (the schema must
 *  describe what the visitor can see), so callers pass one list to both. Every crumb but the last is a link; the last is the
 *  current page. Hidden for Google Ads visitors (they get the stripped header): see .ppc-strip .cs-crumbs in globals.css. */
export function BreadcrumbNav({ items }: { items: Array<{ name: string; path: string }> }) {
  if (items.length < 2) return null
  return (
    <nav aria-label="Breadcrumb" className="cs-crumbs mx-auto max-w-content px-6 pt-4 text-sm text-neutral-mid">
      <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-1 p-0">
        {items.map((it, i) => {
          const last = i === items.length - 1
          return (
            <li key={it.path} className="flex min-w-0 items-center gap-2">
              {last
                ? <span aria-current="page" className="block max-w-[70vw] truncate font-semibold text-neutral-dark md:max-w-[40rem]">{it.name}</span>
                : <Link href={it.path} className="hover:text-teal hover:underline">{it.name}</Link>}
              {!last && <span aria-hidden="true">›</span>}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
