// Wires the Desk router to the real database and the same publish helpers the admin uses. Kept apart from desk.ts so that file can be tested without a database.
import { prisma } from '../db/client'
import { siteUrl } from '../lib/urls'
import { logPageEvent } from '../services/page-metrics/performance'
import { queueWebsiteReindex } from '../services/website-chat/indexer'
import { submitUrlsForIndexing } from '../services/ralfyindex/indexer'
import { importBlogDrafts } from './admin'
import { createDeskRouter } from './desk'

export const deskRouter = createDeskRouter({ prisma, siteUrl, logPageEvent, queueWebsiteReindex, submitUrlsForIndexing: submitUrlsForIndexing as any, importBlogDrafts })
