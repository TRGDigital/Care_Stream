import express from 'express'
import { classifyProviderError, alertProviderIssue } from './lib/provider-errors'
import cors from 'cors'
import helmet from 'helmet'
import { authRouter } from './routes/auth'
import { feedbackRouter } from './routes/feedback'
import { policiesRouter } from './routes/policies'
import { adminSearchRouter } from './routes/admin-search'
import { viewAsGuard } from './lib/view-as'
import { sharedDeviceGuard } from './middleware/sharedDeviceGuard'
import { orgLogoFileRouter } from './lib/org-logo'
import { emailSamplesRouter } from './routes/email-samples'
import { auditImagesPublicRouter } from './routes/audit-images'
import { tabletPublicRouter, tabletRouter, tabletsAdminRouter } from './routes/shared-tablets'
import { queryRouter } from './routes/query'
import { usersRouter } from './routes/users'
import { meRouter } from './routes/me'
import { emailRouter } from './routes/email'
import { whatsappRouter } from './routes/whatsapp'
import { billingRouter, stripeWebhookHandler } from './routes/billing'
import { rememberVisitor } from './middleware/attr-visitor'
import { regulationsRouter } from './routes/regulations'
import { analyticsRouter } from './routes/analytics'
import { suggestionsRouter } from './routes/suggestions'
import { adminRouter } from './routes/admin'
import { onboardingTemplatesRouter } from './routes/onboarding-templates'
import { policySeedsRouter } from './routes/policy-seeds'
import { auditSeedsAdminRouter } from './routes/audit-seeds-admin'
import { platformGlossaryRouter } from './routes/platform-glossary'
import { platformTranslationChangesRouter } from './routes/platform-translation-changes'
import { platformPolicyGapsRouter } from './routes/platform-policy-gaps'
import { platformAdhocTrainingRouter } from './routes/platform-adhoc-training'
import { platformPolicyImagesRouter } from './routes/platform-policy-images'
import { translationSuggestionsRouter } from './routes/translation-suggestions'
import { settingsRouter } from './routes/settings'
import { policyPurchasesRouter } from './routes/policy-purchases'
import { knowledgeRouter } from './routes/knowledge'
import { sitesRouter } from './routes/sites'
import { onboardingRouter } from './routes/onboarding'
import { trainingRouter } from './routes/training'
import { faceToFaceRouter } from './routes/face-to-face'
import { trainingMatrixRouter } from './routes/training-matrix'
import { workforceRouter } from './routes/workforce'
import { holidayRouter, holidayAdminRouter } from './routes/holiday'
import { askRouter } from './routes/ask'
import { letterheadRouter } from './routes/letterhead'
import { signaturesRouter } from './routes/signatures'
import { askDocsRouter } from './routes/ask-docs'
import { notificationsAdminRouter, meNotificationsRouter } from './routes/notifications'
import { meLettersRouter } from './routes/staff-letters'
import { cqcQuestionsRouter } from './routes/cqc-staff-questions'
import { auditsRouter } from './routes/audits'
import { freeTourRouter } from './routes/free-tour'
import { featureRequestsRouter } from './routes/feature-requests'
import { supportChatRouter, supportChatAdminRouter } from './routes/support-chat'
import { dataSourcesAdminRouter, dataSourcesFiguresRouter } from './routes/data-sources'
import { supportRequestsRouter } from './routes/support-requests'
import { publicBlogRouter } from './routes/blog-public'
import { ownerRouter } from './routes/owner-live'
import { deskRouter } from './routes/desk-live'
import { publicUserCasesRouter } from './routes/user-cases-public'
import { publicServicePagesRouter } from './routes/service-pages-public'
import { publicSettingPagesRouter, settingPagesAdminRouter } from './routes/setting-pages'
import { previewAdminRouter } from './routes/preview'
import { userCasesAdminRouter } from './routes/user-cases-admin'
import { servicePagesAdminRouter } from './routes/service-pages-admin'
import { publicTrainingRouter } from './routes/training-public'
import { publicOffersRouter } from './routes/offers-public'
import { shopExtrasRouter } from './routes/shop-extras'
import { publicTrainingReviewRouter } from './routes/training-review-public'
import { publicPolicyReviewRouter } from './routes/policy-review-public'
import { publicPagesRouter } from './routes/pages-public'
import { publicCollectionsRouter } from './routes/collections-public'
import { publicFeaturePagesRouter } from './routes/feature-pages-public'
import { publicImageAltsRouter } from './routes/image-alts'
import { marketingPublicRouter } from './routes/marketing-public'
import { policyCheckPublicRouter } from './routes/policy-check-public'
import { policyCheckRouter } from './routes/policy-check'
import { policyCheckAdminRouter } from './routes/policy-check-admin'
import { exitPopupPublicRouter, exitPopupAdminRouter } from './routes/exit-popup'
import { reviewsAdminRouter, reviewsPublicRouter } from './routes/reviews'
import { publicWebsiteChatRouter, websiteChatAdminRouter } from './routes/website-chat'
import { onboardingPublicRouter } from './routes/onboarding-public'
import { lpPublicRouter } from './routes/lp-public'
import { siteVisitsRouter } from './routes/site-visits'
import { siteCountRouter } from './routes/site-count'
import { policyShopPublicRouter } from './routes/policy-shop-public'
import { agentActionsRouter } from './routes/agent-actions'
import { cronRouter } from './routes/cron'
import { contentRoutineRouter } from './routes/content-routine'
import { publicScenariosRouter, scenariosAdminRouter } from './routes/scenarios'
import { policyTestingAdminRouter, stressRouter } from './routes/policy-testing'
import { staffPhotoFileRouter } from './lib/staff-photos'
import { emailAvatarRouter } from './services/email/email-avatar'
import { publicFamilyRouter, residentPhotoFileRouter } from './routes/residents-public'
import { residentsRouter } from './routes/residents'
import { residentFundingRouter } from './routes/resident-funding'
import { familyStopRouter } from './routes/family-reminders'
import { emailPreviewsAdminRouter } from './routes/email-previews-admin'
import { residentVideosRouter, publicFamilyVideosRouter, residentVideoFileRouter } from './routes/residents-videos'
import { incentivesRouter } from './routes/incentives'
import { superUserRouter } from './routes/super-user'
import { standardTrainingRouter } from './routes/standard-training'
import { seoIndexRouter } from './routes/seo-index'
import { standardProgrammesRouter } from './routes/standard-programmes'
import { programmesRouter } from './routes/programmes'
import { seedTrainingModulesIfEmpty } from './lib/seed-training'
import { sendRenewalReminders } from './services/training/renewalReminders'
import { requireAuth } from './middleware/auth'
import { tenantGuard } from './middleware/tenantGuard'
import { freeTierGuard } from './middleware/freeTierGuard'
import { apiLimiter, publicLimiter } from './middleware/rateLimiter'

const app = express()
const PORT = process.env.PORT || 4000

// Required for express-rate-limit and correct IP detection behind Vercel's proxy
app.set('trust proxy', 1)

app.use(helmet())
const allowedOrigins = (process.env.WEB_URL ?? '')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean)

// Any carestreamai.com origin (apex + subdomains: www, demos, etc.)
const CARESTREAM_ORIGIN = /^https:\/\/([a-z0-9-]+\.)?carestreamai\.com$/
// Named demo links for page drafts shown to Len before release (Vercel aliases we own). Only
// these exact hosts, never *.vercel.app, which anyone can deploy to.
const DEMO_ORIGINS = new Set([
  'https://carestream-course-page-demo.vercel.app',
  'https://carestream-policy-page-demo.vercel.app',
])

app.use(cors({
  origin: (origin, cb) => {
    // Allow requests with no origin (server-to-server, curl)
    if (!origin) return cb(null, true)
    // In development, allow any localhost port
    if (process.env.NODE_ENV !== 'production' && /^http:\/\/localhost:\d+$/.test(origin)) return cb(null, true)
    if (allowedOrigins.includes(origin)) return cb(null, true)
    // Allow first-party subdomains (e.g. demos.carestreamai.com landing pages)
    if (CARESTREAM_ORIGIN.test(origin)) return cb(null, true)
    if (DEMO_ORIGINS.has(origin)) return cb(null, true)
    cb(new Error(`CORS: origin not allowed — ${origin}`))
  },
  credentials: true,
}))

// Serve locally-uploaded files (blog images in dev when S3 is not configured)
const LOCAL_UPLOAD_DIR = process.env.LOCAL_STORAGE_DIR ?? '/tmp/carestreamai'
app.use('/uploads', express.static(LOCAL_UPLOAD_DIR))

// §10.6 — Stripe webhook must receive the raw body for signature verification.
// Mount before express.json() so the Buffer is preserved.
app.post('/billing/webhook', express.raw({ type: 'application/json' }), stripeWebhookHandler)

// Larger limit so the CMS can save page content (HTML body) and rich text.
app.use(express.json({ limit: '5mb' }))
app.use(express.urlencoded({ extended: false, limit: '5mb' })) // Twilio webhooks send form-encoded payloads
app.use(rememberVisitor) // after the body is read

app.get('/health', (_req, res) => res.json({ status: 'ok' }))

// §12.1 — Public routes (auth has its own tighter limiter applied inside the router)
// Public routes are rate limited from here down. apiLimiter sits after requireAuth and keys
// on the user id, so everything in front of the auth boundary was previously unthrottled --
// including a demo endpoint that spends Anthropic credit per call.
app.use('/public', publicLimiter)
app.use('/onboarding', publicLimiter)
app.use('/feedback', publicLimiter)

app.use('/auth', authRouter)

// §6.5 — Platform admin routes. Uses PLATFORM_ADMIN_TOKEN, not tenant JWTs.
// Must be mounted BEFORE requireAuth so it isn't rejected as an unauthenticated request.
app.use('/admin/onboarding-templates', onboardingTemplatesRouter)
app.use('/admin/user-cases', userCasesAdminRouter)
app.use('/admin/scenarios', scenariosAdminRouter)
app.use('/admin/reviews', reviewsAdminRouter)   // owner only: review sequence numbers and approval
app.use('/admin/exit-popup', exitPopupAdminRouter)   // owner only: how the Well-led exit popup performs
app.use('/admin/home-policy-test', policyCheckAdminRouter)   // owner only: how the home page policy check is used
app.use('/admin/policy-testing', policyTestingAdminRouter)   // owner only: scenarios, the judging map and results
app.use('/admin/service-pages', servicePagesAdminRouter)
app.use('/admin/email-previews', emailPreviewsAdminRouter)   // owner-only: send one sample person-led email to a team address
app.use('/admin/setting-pages', settingPagesAdminRouter)
app.use('/admin/preview', previewAdminRouter)
app.use('/admin/standard-training', standardTrainingRouter)
app.use('/admin/seo-index', seoIndexRouter)
app.use('/admin/standard-programmes', standardProgrammesRouter)
app.use('/admin/policy-seeds', policySeedsRouter)
app.use('/admin/audit-seeds', auditSeedsAdminRouter)
app.use('/admin/platform-glossary', platformGlossaryRouter)
app.use('/admin/translation-changes', platformTranslationChangesRouter)
app.use('/admin/policy-gaps', platformPolicyGapsRouter)
app.use('/admin/adhoc-training', platformAdhocTrainingRouter)
app.use('/admin/policy-images', platformPolicyImagesRouter)
app.use('/admin/ai-chat', websiteChatAdminRouter)
app.use('/admin/support-chat', supportChatAdminRouter)   // the live chat inbox (platform token)
app.use('/admin/data-sources', dataSourcesAdminRouter)   // the data sources register (platform token)
app.use('/admin', adminRouter)

// §8.1 — SendGrid Inbound Parse webhook. Unauthenticated — auth is handled
// inside the service (sender looked up against tenant staff list).
// Must be mounted BEFORE requireAuth.
app.use('/email', emailRouter)

// WhatsApp inbound webhook (Twilio). Unauthenticated at the Express layer —
// Twilio signature validation is applied inside the router in production.
// Must be mounted BEFORE requireAuth.
app.use('/whatsapp', whatsappRouter)

// One-click feedback links from email/WhatsApp — no auth required, HMAC-verified.
// Must be mounted BEFORE requireAuth.
app.use('/feedback', feedbackRouter)

// Onboarding email drip: unsubscribe + SendGrid event webhook, no auth. BEFORE requireAuth.
app.use('/onboarding', onboardingPublicRouter)

// Public marketing blog — published posts only, no auth. Must be mounted BEFORE requireAuth.
app.use('/public/page-visit', siteVisitsRouter)
app.use('/public/page-count', siteCountRouter)
app.use('/public/blog', publicBlogRouter)
// The Content Desk (trg-content-desk): review and publish from one place. Bearer DESK_TOKEN, separate from the routine and platform tokens. Before requireAuth, like the routines.
app.use('/desk', deskRouter)
// The owner's central console: read only leads and clients. Bearer OWNER_API_TOKEN, its own rate limit. Before requireAuth.
app.use('/owner', ownerRouter)
app.use('/public/user-cases', publicUserCasesRouter)
app.use('/public/scenarios', publicScenariosRouter)
app.use('/public/service-pages', publicServicePagesRouter)
app.use('/public/setting-pages', publicSettingPagesRouter)
app.use('/public/policy-shop', policyShopPublicRouter)

// Public training-module illustrations (no tenant data), no auth. Must be mounted BEFORE requireAuth.
app.use('/public/training', publicTrainingRouter)
app.use('/public/offers', publicOffersRouter)
app.use('/public/shop', shopExtrasRouter)

// Public external review/sign-off of standard modules (password-gated), no auth. BEFORE requireAuth.
app.use('/public/training-review', publicTrainingReviewRouter)

// Public external review of an updated policy via one-off token link, no auth. BEFORE requireAuth.
app.use('/public/policy-review', publicPolicyReviewRouter)

// Public marketing page SEO metadata — published pages only, no auth. Must be mounted BEFORE requireAuth.
app.use('/public/site-pages', publicPagesRouter)

// Public marketing collections (ecommerce-style SEO pages) — published only, no auth. BEFORE requireAuth.
app.use('/public/collections', publicCollectionsRouter)

// "This is me": the private family form (token link, no sign in). BEFORE requireAuth.
app.use('/public/family/stop', familyStopRouter)   // the "Stop these reminders" link in family reminder emails
app.use('/public/family', publicFamilyVideosRouter)   // video upload (chunked) for the same link
app.use('/public/family', publicFamilyRouter)
// "This is me" photo files: opened only with a link signed for about five minutes, re-checked on every request. BEFORE requireAuth.
app.use('/public/resident-photo', residentPhotoFileRouter)
// Staff profile pictures: signed for about ten minutes, re-checked on every request. BEFORE requireAuth.
app.use('/public/staff-photo', staffPhotoFileRouter)
app.use('/public/tablet', tabletPublicRouter)   // connect a shared tablet from the printed QR (needs the key and a staff PIN)
// The small picture shown in emails to staff: a link that changes when the picture changes, 404 once it is removed. BEFORE requireAuth.
app.use('/public/email-avatar', emailAvatarRouter)
app.use('/public/audit-images', auditImagesPublicRouter)   // the pictures on the audit cards
app.use('/public/org-logo', orgLogoFileRouter)   // the organisation logo as a PNG, for the top of staff emails
// "This is me" video files: signed for about ten minutes, re-checked on every request, HTTP Range supported. BEFORE requireAuth.
app.use('/public/resident-video', residentVideoFileRouter)

// Public DB-driven feature pages (the /pricing feature list) — published only, no auth. BEFORE requireAuth.
app.use('/public/feature-pages', publicFeaturePagesRouter)

// Public alt-text map for static site images, no auth. Must be mounted BEFORE requireAuth.
app.use('/public/image-alts', publicImageAltsRouter)

// Public marketing leads (contact/demo forms) + WebMCP agent-event tracking, no auth.
// Must be mounted BEFORE requireAuth.
app.use('/public/marketing', marketingPublicRouter)
app.use('/public/policy-check', policyCheckPublicRouter)
app.use('/public/reviews', reviewsPublicRouter)   // approved reviews for the site
app.use('/public/exit-popup', exitPopupPublicRouter)
// The website AI chat widget (answers from the public site only).
app.use('/public/chat', publicWebsiteChatRouter)

// Public landing page system (demos.carestreamai.com), no auth. BEFORE requireAuth.
app.use('/public/lp', lpPublicRouter)

// Vercel Cron jobs — self-authorise via x-vercel-cron header / CRON_SECRET.
// Must be mounted BEFORE requireAuth.
app.use('/cron', cronRouter)
// Nightly content routines (blog and collection drafts): bearer token CONTENT_ROUTINE_TOKEN, drafts only.
app.use('/routine/content', contentRoutineRouter)

// §11.1 — All routes below require a valid JWT + tenant context.
// apiLimiter: 100 req/min per user.
// tenantGuard: rejects requests where any supplied tenant_id ≠ JWT claim.
app.use(apiLimiter)
app.use(requireAuth)
// A "view hub as" token is re-checked against the account on every request (switched off means it stops at once); acting is logged.
app.use(viewAsGuard)
// A shared tablet is re-checked on every request (revoke takes effect at once); its chat questions are tagged with the tablet.
app.use(sharedDeviceGuard)
app.use(tenantGuard)
// Free tenants are default closed on the API (a no op for every other tier).
app.use(freeTierGuard)

app.use('/policies', policiesRouter)
app.use('/admin-search', adminSearchRouter)
app.use('/query', queryRouter)
app.use('/users', usersRouter)
app.use('/me/letters', meLettersRouter)   // letters an administrator shared in my hub (My letters; also for a person signed in by PIN on a shared tablet)
app.use('/me/notifications', meNotificationsRouter)   // my notifications from an administrator (also for a person signed in by PIN on a shared tablet)
app.use('/notifications', notificationsAdminRouter)
app.use('/me', meRouter)
app.use('/tablet', tabletRouter)
app.use('/tablets', tabletsAdminRouter)
app.use('/email-samples', emailSamplesRouter)   // an administrator sends themselves a sample of any staff email
app.use('/billing', billingRouter)
app.use('/analytics', analyticsRouter)
app.use('/policy-check', policyCheckRouter)
app.use('/suggestions', suggestionsRouter)
app.use('/regulations', regulationsRouter)
app.use('/settings', settingsRouter)
// Buying a policy we write. Authed: only a signed-in admin can start a checkout.
app.use('/policy-purchases', policyPurchasesRouter)
app.use('/translation-suggestions', translationSuggestionsRouter)
app.use('/knowledge', knowledgeRouter)
app.use('/residents/funding', residentFundingRouter)   // LOCKED funding and fees (pilot, administrators only): before the general residents routes
app.use('/residents', residentVideosRouter)   // video messages (falls through to the router below for everything else)
app.use('/residents', residentsRouter)
app.use('/incentives', incentivesRouter)
app.use('/super-user', superUserRouter)
app.use('/sites', sitesRouter)
app.use('/onboarding', onboardingRouter)
app.use('/training', trainingRouter)
app.use('/programmes', programmesRouter)
app.use('/face-to-face', faceToFaceRouter)
app.use('/training-matrix', trainingMatrixRouter)
app.use('/workforce', workforceRouter)
app.use('/holiday/admin', holidayAdminRouter)   // holiday tracking pilot (CS-1001 only): administrators
app.use('/holiday', holidayRouter)                // holiday tracking pilot: staff, approvers and /meta
app.use('/stress', stressRouter)                   // policy testing pilot (CS-1001 only): test a policy against a scenario
app.use('/ask', askRouter)   // Ask CareStream (pilot: CS-1001, administrators only)
app.use('/letterhead', letterheadRouter)   // organisation letterhead and company details (pilot)
app.use('/signatures', signaturesRouter)   // personal signatures for letters and reports (pilot)
app.use('/ask-docs', askDocsRouter)         // headed PDF, Word and preview of an Ask document (pilot)
app.use('/cqc-questions', cqcQuestionsRouter)
app.use('/audits', auditsRouter)
app.use('/free-tour', freeTourRouter)
app.use('/feature-requests', featureRequestsRouter)
app.use('/support-chat', supportChatRouter)   // the customer's live chat
app.use('/data-sources', dataSourcesFiguresRouter)   // reference figures with as of dates, for admins
app.use('/support-requests', supportRequestsRouter)
app.use('/agent-actions', agentActionsRouter)

seedTrainingModulesIfEmpty()

// Daily renewal reminder scheduler — fires at midnight, reschedules itself
function scheduleMidnightReminders(): void {
  const now  = new Date()
  const next = new Date(now)
  next.setDate(next.getDate() + 1)
  next.setHours(0, 1, 0, 0)  // 00:01 to avoid exact-midnight edge cases
  const msUntilMidnight = next.getTime() - now.getTime()

  setTimeout(() => {
    sendRenewalReminders().catch(e =>
      console.error('[scheduler] Renewal reminder run failed:', e)
    )
    scheduleMidnightReminders()
  }, msUntilMidnight)

  console.log(`[scheduler] Next renewal reminder run in ${Math.round(msUntilMidnight / 60000)} minutes`)
}

// Express 4 error handler — catches any error passed to next(err) or thrown in sync handlers.
// Async handlers must use try/catch and call next(err), but this catches anything that slips through.
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[express-error]', err?.message ?? err)
  // The response here is already generic, so nothing leaks — but a provider failure that
  // reaches this handler would otherwise be invisible, so still raise the internal alert.
  const issue = classifyProviderError(err?.message)
  if (issue) void alertProviderIssue({ issue, rawMessage: String(err?.message ?? err), context: 'Unhandled express error' })
  // A browser origin we do not allow is a refusal, not a server fault: say 403 so it does not look like an outage in the logs.
  if (!res.headersSent && /^CORS: origin not allowed/.test(String(err?.message ?? ''))) { res.status(403).json({ success: false, error: { code: 'CORS_FORBIDDEN', message: 'This origin is not allowed.' } }); return }
  if (!res.headersSent) res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' } })
})

// Prevent unhandled async errors from crashing the process in Express 4.
// Route handlers should use try/catch, but this is the last-resort guard.
process.on('unhandledRejection', (reason) => {
  console.error('[unhandledRejection] Caught unhandled promise rejection:', reason)
})

app.listen(PORT, () => {
  console.log(`CareStreamAI API running on port ${PORT}`)
  scheduleMidnightReminders()
})

export default app
