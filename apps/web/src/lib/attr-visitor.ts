// The visitor number from our own lead measurement (set only after a yes to analytics), sent with a checkout.
export function attrVisitor(): string | undefined {
  if (typeof document === 'undefined') return undefined
  return /(?:^|;\s*)_attr_vid=([A-Za-z0-9_-]{8,64})(?:;|$)/.exec(document.cookie)?.[1]
}
