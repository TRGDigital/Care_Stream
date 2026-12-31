// The visitor number from our own lead measurement, sent by the web app with a checkout. It goes on the Stripe session as
// metadata so a sale can be joined to the pages and adverts before it. It exists only after a yes to analytics cookies.
import { AsyncLocalStorage } from 'node:async_hooks'
import type { NextFunction, Request, Response } from 'express'

const store = new AsyncLocalStorage<string>()

export function rememberVisitor(req: Request, _res: Response, next: NextFunction) {
  const v = req.body?.attr_vid
  if (typeof v === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(v)) return store.run(v, () => next())
  next()
}

export function visitorMetadata(): { attr_vid?: string } {
  const v = store.getStore()
  return v ? { attr_vid: v } : {}
}
