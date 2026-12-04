// Repairs links that were pasted into stored content (collection "related links", blog bodies) in a shape a browser reads as a RELATIVE path, which is how
// "- /staff-training/x" became /collection/- /staff-training/x, "(https://site/x.pdf" became /blog/(https://site/x.pdf and "england.nhs.uk/x" became /blog/england.nhs.uk/x:
//  - a leading list dash or bullet is removed;
//  - stray opening brackets are removed, and so is a closing bracket that has no opening one;
//  - a full address of this site becomes a path on this site;
//  - an address that starts with a domain but has no https:// gets https://.
// Anything that is already a path, an anchor, a query, mailto:, tel: or an absolute address is returned unchanged.
const HOSTISH = /^(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:[/:?#]|$)/i
const count = (s: string, ch: string) => s.split(ch).length - 1

export function cleanHref(raw: string | null | undefined): string {
  let h = String(raw ?? '').trim()
  if (!h) return h
  h = h.replace(/^(?:[-*•]\s+)+/, '')
  h = h.replace(/^[(<[]+\s*/, '')
  while (/[)\]>]$/.test(h) && count(h, ')') > count(h, '(')) h = h.slice(0, -1)
  h = h.trim()
  const own = h.match(/^https?:\/+(?:www\.)?carestreamai\.com(\/.*)?$/i)
  if (own) return own[1] || '/'
  if (/^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith('/') || h.startsWith('#') || h.startsWith('?')) return h
  if (HOSTISH.test(h)) return 'https://' + h
  return h
}

// Applies cleanHref to every <a href="..."> in a block of stored HTML. Links that are already fine are left byte for byte as they were.
export function cleanBodyLinks(html: string): string {
  return html.replace(/(<a\b[^>]*?\shref=)(["'])(.*?)\2/gi, (m, pre: string, q: string, val: string) => {
    const fixed = cleanHref(val.replace(/&amp;/g, '&'))
    return fixed === val.replace(/&amp;/g, '&') ? m : `${pre}${q}${fixed.replace(/&/g, '&amp;')}${q}`
  })
}

// A request for a path such as /collection/- https:/www.carestreamai.com/blog/x came from one of those broken links. If the address inside it is a page on this
// site, return that page's path so the request can be redirected there. Addresses on other sites are not followed.
export function ownPathFromBrokenUrl(segments: string[]): string | null {
  let p: string
  try { p = decodeURIComponent(segments.join('/')) } catch { return null }
  const m = p.match(/https?:\/+(?:www\.)?carestreamai\.com(\/[^\s?#]*)$/i)
  return m ? m[1] : null
}
