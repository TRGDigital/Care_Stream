// §8.5 — Outbound email via SendGrid.
// (sendCronReportEmail, the daily scheduled-jobs report, is at the end of this file.)
// Sets correct thread headers (In-Reply-To, References) so replies land in the same thread.

import sgMail from '@sendgrid/mail'
import '../../lib/email-guard'   // never email reserved fictional domains (example.com and similar)
import { signFeedbackToken } from '../../lib/feedback-token'
import { siteUrl } from '../../lib/urls'
import { reminderCopy } from '../../lib/family-reminders-copy'
import { emailSubjectFor } from '../../lib/feature-request-kind'
import { personLedEmail, personFrom, type PersonAdmin } from './person-email'
import {
  ALLOC_COPY, allocationContent, trainingReminderContent, faceToFaceReminderContent, cqcPrepContent, onboardingContent,
  updateContent, actionPlanContent, type AllocationKind,
} from './person-content'
import { resolveActor } from './email-avatar'
import { LOGO_BLOCK, LOGO_ROW } from './org-logo-markers'
import { holidayCardHtml, holidayHeadline, holidayIntro, holidaySubject, holidayButton, type HolidayEmailInput } from './holiday-content'
import { notificationCardHtml, notificationHeadline, notificationSubject } from './notification-content'
import { applyOrgLogo, orgLogoForTenant, brandColourForTenant } from '../../lib/org-logo'
import { applyBrandAccent } from '../../lib/brand-colour'

const INBOUND_DOMAIN = process.env.INBOUND_EMAIL_DOMAIN ?? 'carestreamai.co.uk'
const WEB_URL        = siteUrl()
const LOGO_URL       = `${WEB_URL}/logo-color.png`

// Brand colours
const PURPLE       = '#9B52B5'
const PURPLE_DARK  = '#7A3D9A'
const NEUTRAL_DARK = '#1A1530'
const NEUTRAL_MID  = '#5E4D70'

// ─── Person-led frame (staff emails an admin triggered) ──────────────────────
// When the acting admin is known the email shows them (photo, name, role, home) and is sent "<Name> via CareStream".
// With no acting person, each function keeps its existing branded look.
const personFooterNote = (admin: PersonAdmin, did: string) =>
  `You received this because ${admin.name}${admin.homeName ? ` at ${admin.homeName}` : ''} ${did} in CareStream. If you were not expecting it, please speak to your manager.`
// The one primary button every staff-facing email ends with: it takes them to the right place in the hub.
const hubButton = (href: string, label: string) => `
    <div style="text-align:center;margin:0 0 28px">
      <a href="${href}" style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">${label}</a>
    </div>`
const hubLink = (path: string) => `${WEB_URL}${path}`
const personSender = (admin: PersonAdmin, email: string) => ({ email, name: personFrom(admin) })

// Lazy initialisation — API key may not be set in test environments.
let initialised = false
function ensureInitialised(): void {
  if (!initialised && process.env.SENDGRID_API_KEY) {
    sgMail.setApiKey(process.env.SENDGRID_API_KEY)
    initialised = true
  }
}

// ─── Shared header / footer ───────────────────────────────────────────────────

function emailHeader(): string {
  return `
  <div style="background:#ffffff;padding:28px 32px 20px;border-bottom:1px solid #e5e7eb;text-align:center">
    <img src="${LOGO_URL}" alt="CareStreamAI" height="64" style="display:inline-block;height:64px;max-width:260px">
  </div>`
}

export function emailFooter(orgName?: string): string {
  const text = orgName
    ? `This email was sent on behalf of <strong>${orgName}</strong> via CareStreamAI. If you were not expecting this, please contact your administrator.`
    : `The CareStreamAI Team &mdash; Powered by TRG Digital`
  return `<!--CS_FOOTER-->
  <div style="border-top:1px solid #e5e7eb;padding-top:20px;margin-top:32px">
    <p style="margin:0;font-size:12px;color:#9ca3af">${text}</p>
  </div><!--/CS_FOOTER-->`
}

export function emailWrapper(content: string): string {
  return `
<div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;background:#ffffff;border-radius:10px;overflow:hidden;border:1px solid #e5e7eb">
  ${emailHeader()}
  <div style="padding:32px 32px 24px">
    ${LOGO_BLOCK}${content}
  </div>
</div>`.trim()
}

/** THE STAFF EMAIL LAYOUT (Len, 24 Nov 2026): every email to a member of staff has the same structure as the person-led emails: CareStream header,
 *  the organisation logo, the headline, the person it is from (picture, name, role, home), the content in a card, and a footer note.
 *  Builders that have no acting administrator use this; the shared sender (lib/staff-email-finalize.ts) fills the markers, showing the acting
 *  administrator if the email names one and otherwise the account's main administrator. */
export const STAFF_MARK = { headline: '<!--CS_HEADLINE-->', person: '<!--CS_PERSON-->', note: '<!--CS_NOTE-->' }
export function staffWrapper(content: string): string {
  const font = 'font-family:Inter,Arial,Helvetica,sans-serif'
  const body = content.replace(/<!--CS_FOOTER-->[\s\S]*?<!--\/CS_FOOTER-->/g, '')
  return `<!doctype html>
<html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light only"><title>CareStream</title></head>
<body style="margin:0;padding:0;background:#f4f4f7" bgcolor="#f4f4f7">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f4f7" style="background:#f4f4f7"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="width:100%;max-width:600px;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;border-collapse:separate">
    <tr><td align="left" style="padding:20px 32px 8px"><img src="${LOGO_URL}" alt="CareStream" height="28" style="display:block;height:28px;width:auto;border:0;${font};font-size:15px;font-weight:700;color:${PURPLE}"></td></tr>
    ${LOGO_ROW}
    <tr><td align="center" style="${font};padding:20px 40px 22px;font-size:22px;line-height:30px;font-weight:700;color:${NEUTRAL_DARK}">${STAFF_MARK.headline}</td></tr>
    ${STAFF_MARK.person}
    <tr><td style="padding:0 32px 8px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#faf8fc" style="border:1px solid #e5e7eb;border-radius:12px;border-collapse:separate;background:#faf8fc">
        <tr><td style="padding:22px 22px 8px;${font};font-size:15px;line-height:1.6;color:#374151">${body}</td></tr>
      </table>
    </td></tr>
    <tr><td align="center" style="${font};padding:26px 40px 24px;font-size:12px;line-height:18px;color:#9ca3af">${STAFF_MARK.note}</td></tr>
  </table>
</td></tr></table>
</body></html>`
}

// ─── Reply ────────────────────────────────────────────────────────────────────

export interface SendReplyOptions {
  to:            string
  subject:       string
  htmlBody:      string
  threadId:      string
  citations:     Array<{ policy_name: string; version: number }>
  staffFirstName: string
  queryId?:      string
}

export async function sendEmailReply(opts: SendReplyOptions): Promise<void> {
  ensureInitialised()

  const from    = process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const subject = buildSubject(opts.subject)
  const html    = buildHtmlEmail(opts.staffFirstName, opts.htmlBody, opts.citations, opts.queryId)

  await sgMail.send({
    to:   opts.to,
    from,
    subject,
    html,
    headers: {
      'In-Reply-To': `<${opts.threadId}>`,
      'References':  `<${opts.threadId}>`,
    },
  })
}

// ─── Rejection (unknown sender) ───────────────────────────────────────────────

export async function sendRejectionEmail(to: string, subject: string): Promise<void> {
  ensureInitialised()

  const from = process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi,</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px">
      Thank you for your email. Unfortunately we were unable to verify your email address
      against the staff records for this organisation.
    </p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 32px">
      If you believe this is an error, please ask your manager or care home administrator
      to ensure your email address is registered on CareStreamAI.
    </p>
    ${emailFooter()}
  `)

  await sgMail.send({
    to,
    from,
    subject: `Re: ${subject}`,
    html,
  })
}

// ─── Email verification ───────────────────────────────────────────────────────

export async function sendVerificationEmail(to: string, name: string, verificationUrl: string): Promise<void> {
  ensureInitialised()

  if (!process.env.SENDGRID_API_KEY) {
    console.warn('[email] SENDGRID_API_KEY not set — skipping verification email')
    return
  }

  const from      = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = name.split(' ')[0] ?? name

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>

    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px">
      Thanks for signing up to CareStreamAI. Please verify your email address to activate your account.
    </p>

    <div style="text-align:center;margin:0 0 32px">
      <a href="${verificationUrl}"
         style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">
        Verify my email address
      </a>
    </div>

    <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0 0 8px">
      This link expires in <strong>24 hours</strong>. If you did not create a CareStreamAI account, you can safely ignore this email.
    </p>

    <p style="color:#9ca3af;font-size:12px;margin:0">
      If the button above does not work, copy and paste this link into your browser:<br>
      <span style="color:${PURPLE}">${verificationUrl}</span>
    </p>

    ${emailFooter()}
  `)

  await sgMail.send({
    to,
    from,
    subject: 'Verify your CareStreamAI email address',
    html,
    trackingSettings: { clickTracking: { enable: false, enableText: false } },
  })
}

// ─── New-account notification to the platform owner ─────────────────────────────
// Sent whenever a new tenant registers. Recipient defaults to len@carestreamai.com
// (override with PLATFORM_NOTIFY_EMAIL).
export async function sendNewTenantNotification(opts: {
  orgName: string; adminName: string; adminEmail: string; accountNumber: string; slug: string; planName?: string | null
  accountType?: string; isTest?: boolean; emailType?: string | null; careSetting?: string | null
  cameFrom?: string[]; ip?: string | null; location?: string | null; device?: string | null
  context?: Array<[string, string]>
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping new-tenant notification'); return }

  const to   = process.env.PLATFORM_NOTIFY_EMAIL ?? 'len@carestreamai.com'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const row  = (k: string, v: string) => `<tr><td style="padding:5px 16px 5px 0;color:#6b7280;font-size:13px;white-space:nowrap">${k}</td><td style="padding:5px 0;color:${NEUTRAL_DARK};font-size:13px;font-weight:600">${esc(v)}</td></tr>`

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">🎉 New CareStream account</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 18px">A new organisation has just registered on CareStreamAI.${opts.isTest ? ' This is a TEST sign up made with the preview code.' : ''}</p>
    <table style="border-collapse:collapse;margin:0 0 22px">
      ${row('Account type', opts.accountType ?? opts.planName ?? '—')}
      ${row('Organisation', opts.orgName)}
      ${row('Account number', opts.accountNumber)}
      ${row('Admin', opts.adminName)}
      ${row('Admin email', opts.adminEmail)}
      ${opts.emailType ? row('Email type', opts.emailType) : ''}
      ${opts.careSetting ? row('Care setting', opts.careSetting) : ''}
      ${(opts.cameFrom?.length ? opts.cameFrom : ['Not recorded']).map((t, i) => row(i === 0 ? 'Came from' : '', t)).join('')}
      ${row('IP address', opts.ip ?? 'Not recorded')}
      ${opts.location ? row('Location (from IP)', opts.location) : ''}
      ${opts.device ? row('Device', opts.device) : ''}
      ${(opts.context ?? []).map(([k, v]) => row(k, v)).join('')}
      ${row('Slug', opts.slug)}
    </table>
    <p style="color:#9ca3af;font-size:12px;margin:0">Open the platform console → Clients to view the account.</p>
    ${emailFooter()}
  `)

  await sgMail.send({ to, from, subject: `${opts.isTest ? '[TEST] ' : ''}New CareStream account${opts.accountType ? ` (${opts.accountType})` : ''}: ${opts.orgName} (${opts.accountNumber})`, html })
}

// ─── Paid-policy purchase notification to the platform owner ────────────────────
// Sent when a client's policy purchase is reconciled: work is now owed, and the
// Paid Policies tab is where it happens.
// The policy shop buyer's own confirmation. Note the existing
// sendPolicyPurchaseNotification goes to the PLATFORM, not the customer — until this,
// somebody could pay and receive nothing at all.
//
// It carries the sign-in link because for a shop buyer this email IS the way in: they
// have an account they never registered for and no password.
export async function sendPolicyPurchaseConfirmation(opts: {
  to: string
  name: string
  titles: string[]
  totalPence: number
  link: string
  expiresMins: number
  isNewAccount: boolean
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) {
    console.warn('[email] SENDGRID_API_KEY not set — skipping policy purchase confirmation'); return
  }
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (v: any) => String(v ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const n = opts.titles.length
  const days = Math.round(opts.expiresMins / (60 * 24))

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:18px;font-weight:700;margin:0 0 8px">Thank you, your ${n === 1 ? 'policy is' : 'policies are'} being written</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 16px">
      Hello ${esc(opts.name)}, we have your payment of £${(opts.totalPence / 100).toFixed(2)} for
      ${n} ${n === 1 ? 'policy' : 'policies'}. Each one is written for your organisation from the
      legislation behind it, then read and approved by a person before it carries your name.
      They will be ready within <strong>2 working days</strong>.
    </p>
    <ul style="margin:0 0 20px;padding-left:20px;color:#374151;font-size:14px">
      ${opts.titles.map(t => `<li style="padding:2px 0">${esc(t)}</li>`).join('')}
    </ul>
    <p style="margin:0 0 20px">
      <a href="${esc(opts.link)}" style="display:inline-block;background:#2563EB;color:#fff;text-decoration:none;font-weight:600;font-size:15px;padding:13px 28px;border-radius:10px">
        Open your policies
      </a>
    </p>
    <p style="color:#6B7280;font-size:13px;line-height:1.6;margin:0 0 14px">
      That link signs you in and lasts ${days} days.
      ${opts.isNewAccount
        ? 'We have created an account for you, so there is nothing to set up. A separate email lets you choose a password if you would rather sign in that way.'
        : 'It is the same account you used last time, so your new policies sit alongside the ones you already have.'}
    </p>
    <p style="color:#6B7280;font-size:13px;line-height:1.6;margin:0">
      You will see each policy move from being written to ready on that page. We will email you
      again when they are there.
    </p>
  `)

  await sgMail.send({
    to: opts.to, from,
    subject: n === 1 ? `Your ${opts.titles[0]} is being written` : `Your ${n} policies are being written`,
    html,
  })
}

// Who hears about a sale. Purchases have their own address, separate from PLATFORM_NOTIFY_EMAIL
// (new accounts, feature requests), because Len wants every order at lenny@trgdigital.co.uk.
const PURCHASE_NOTIFY_TO = () => process.env.PURCHASE_NOTIFY_EMAIL ?? 'lenny@trgdigital.co.uk'

export async function sendPolicyPurchaseNotification(opts: {
  tenantName: string; accountNumber?: string | null; titles: string[]; totalPence: number
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping policy-purchase notification'); return }

  const to   = PURCHASE_NOTIFY_TO()
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">💷 Policy order paid</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 14px">
      <strong>${esc(opts.tenantName)}</strong>${opts.accountNumber ? ` (${esc(opts.accountNumber)})` : ''} has paid
      £${(opts.totalPence / 100).toFixed(2)} for ${opts.titles.length} ${opts.titles.length === 1 ? 'policy' : 'policies'}:
    </p>
    <ul style="margin:0 0 18px;padding-left:20px;color:#374151;font-size:14px">
      ${opts.titles.map(t => `<li style="padding:2px 0">${esc(t)}</li>`).join('')}
    </ul>
    <p style="color:#9ca3af;font-size:12px;margin:0">Write, verify and approve it in the platform console → Paid Policies.</p>
    ${emailFooter()}
  `)

  await sgMail.send({ to, from, subject: `Policy order: ${opts.tenantName} — ${opts.titles.length} ${opts.titles.length === 1 ? 'policy' : 'policies'} paid`, html })
}

// ─── Training-order notification to the platform owner ────────────────────────
// Sent once per paid training order (shop Buy page, /basket, or in-console), from the
// reconcile step, which is idempotent on the Stripe payment id.
export async function sendTrainingPurchaseNotification(opts: {
  tenantName: string; accountNumber?: string | null; buyerName: string | null; buyerEmail: string | null
  lines: { title: string; qty: number }[]; totalPence: number
  source: 'new_account' | 'existing_account' | 'console'
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping training-purchase notification'); return }

  const to   = PURCHASE_NOTIFY_TO()
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const licences = opts.lines.reduce((n, l) => n + l.qty, 0)
  const courses  = opts.lines.length
  const how = opts.source === 'new_account' ? 'New training-only account created'
            : opts.source === 'console' ? 'Bought from inside their CareStream console'
            : 'Added to their existing account'

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">🎓 Training order paid</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 14px">
      <strong>${esc(opts.tenantName)}</strong>${opts.accountNumber ? ` (${esc(opts.accountNumber)})` : ''} has paid
      £${(opts.totalPence / 100).toFixed(2)} for ${licences} ${licences === 1 ? 'licence' : 'licences'}
      across ${courses} ${courses === 1 ? 'course' : 'courses'}:
    </p>
    <ul style="margin:0 0 14px;padding-left:20px;color:#374151;font-size:14px">
      ${opts.lines.map(l => `<li style="padding:2px 0">${l.qty} × ${esc(l.title)}</li>`).join('')}
    </ul>
    <p style="color:#374151;font-size:13px;line-height:1.6;margin:0 0 18px">
      Buyer: ${esc(opts.buyerName || '—')}${opts.buyerEmail ? ` &lt;${esc(opts.buyerEmail)}&gt;` : ''}<br>${how}.
    </p>
    ${emailFooter()}
  `)

  await sgMail.send({ to, from, subject: `Training order: ${opts.tenantName} — ${licences} ${licences === 1 ? 'licence' : 'licences'}, £${(opts.totalPence / 100).toFixed(2)} paid`, html })
}

// ─── Feature-request notification to the platform owner ─────────────────────────
// Sent whenever a client submits a feature request from Help & Guides.
export async function sendFeatureRequestNotification(opts: {
  tenantName: string; submitterName?: string | null; submitterEmail?: string | null; title: string; details: string; kind?: 'feature' | 'bug'; pageUrl?: string | null
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping feature-request notification'); return }
  const bug = opts.kind === 'bug'

  const to   = process.env.PLATFORM_NOTIFY_EMAIL ?? 'len@carestreamai.com'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const row  = (k: string, v: string) => `<tr><td style="padding:5px 16px 5px 0;color:#6b7280;font-size:13px;white-space:nowrap">${k}</td><td style="padding:5px 0;color:${NEUTRAL_DARK};font-size:13px;font-weight:600">${esc(v)}</td></tr>`

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">${bug ? '🐞 New bug report' : '💡 New feature request'}</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 18px">${bug ? 'A client has reported a bug from the support menu.' : 'A client has submitted a feature request from the support menu or Help &amp; Guides.'}</p>
    <table style="border-collapse:collapse;margin:0 0 16px">
      ${row('Client', opts.tenantName)}
      ${row('From', opts.submitterName ?? '—')}
      ${row('Email', opts.submitterEmail ?? '—')}
      ${row('Title', opts.title)}
      ${opts.pageUrl ? row('Page', opts.pageUrl) : ''}
    </table>
    <p style="color:#6b7280;font-size:13px;margin:0 0 4px">${bug ? 'What happened' : 'Details'}</p>
    <div style="white-space:pre-wrap;color:${NEUTRAL_DARK};font-size:14px;line-height:1.6;background:#f9fafb;border:1px solid #eef0f2;border-radius:8px;padding:12px 14px;margin:0 0 18px">${esc(opts.details)}</div>
    <p style="color:#9ca3af;font-size:12px;margin:0">Open the platform console → Feature Requests to triage it.</p>
    ${emailFooter()}
  `)

  await sgMail.send({ to, from, subject: emailSubjectFor(bug ? 'bug' : 'feature', opts.tenantName, opts.title), html })
}

// ─── Support / service request (raised from the Guides page) ──────────────────
// Goes to the platform owner, CC's the submitting admin, and carries the tenant's
// CS number so the account is easy to find. The attached image (if any) is inlined.
export async function sendSupportRequestNotification(opts: {
  tenantName: string; csNumber?: string | null
  submitterName?: string | null; submitterEmail?: string | null
  message: string
  image?: { buffer: Buffer; filename: string; type: string } | null
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping support-request notification'); return }

  const to        = process.env.PLATFORM_NOTIFY_EMAIL ?? 'len@carestreamai.com'
  const fromEmail = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const from      = { email: fromEmail, name: 'New CareStream Support' }
  const esc  = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const line = (k: string, v: string) => `<p style="margin:0 0 4px;font-size:14px;color:${NEUTRAL_DARK}"><strong>${k}:</strong> ${esc(v)}</p>`

  // Deliberately plain, self-contained HTML — no branded full-width card. A fixed-
  // width, overflow:hidden wrapper overlaps the sender's own signature when this
  // email is replied to; a simple top-aligned block keeps replies clean. A matching
  // plain-text part is included for clients that quote text on reply.
  const html = `
<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.6;color:${NEUTRAL_DARK}">
  <p style="margin:0 0 12px">A client has raised a support request from Help &amp; Guides.</p>
  ${line('Client', opts.tenantName)}
  ${line('CS number', opts.csNumber ?? '—')}
  ${line('From', opts.submitterName ?? '—')}
  ${line('Email', opts.submitterEmail ?? '—')}
  ${opts.image ? line('Attachment', opts.image.filename) : ''}
  <p style="margin:14px 0 4px;font-size:14px;color:${NEUTRAL_MID}"><strong>Message</strong></p>
  <div style="white-space:pre-wrap;font-size:14px;color:${NEUTRAL_DARK}">${esc(opts.message)}</div>
  <p style="margin:16px 0 0;font-size:12px;color:#9ca3af">Reply to reach ${esc(opts.submitterName ?? 'the client')} directly (they are CC'd). Track it in the platform console under Service Requests.</p>
</div>`.trim()

  const text = [
    'A client has raised a support request from Help & Guides.',
    '',
    `Client: ${opts.tenantName}`,
    `CS number: ${opts.csNumber ?? '-'}`,
    `From: ${opts.submitterName ?? '-'}`,
    `Email: ${opts.submitterEmail ?? '-'}`,
    ...(opts.image ? [`Attachment: ${opts.image.filename}`] : []),
    '',
    'Message:',
    opts.message,
  ].join('\n')

  const msg: Parameters<typeof sgMail.send>[0] = {
    to, from,
    subject: `Support request from ${opts.tenantName}${opts.csNumber ? ` (${opts.csNumber})` : ''}`,
    text,
    html,
  }
  // CC the submitting admin and set reply-to so a reply reaches them.
  if (opts.submitterEmail) { (msg as any).cc = opts.submitterEmail; (msg as any).replyTo = opts.submitterEmail }
  if (opts.image) {
    (msg as any).attachments = [{
      content: opts.image.buffer.toString('base64'),
      filename: opts.image.filename,
      type: opts.image.type,
      disposition: 'attachment',
    }]
  }
  await sgMail.send(msg)
}

// ─── Face-to-face / training payroll report (PDF attachment) ──────────────────
export async function sendF2FPayrollEmail(opts: { to: string; orgName: string; monthLabel: string; pdfBase64: string }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping payroll report email'); return }
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 12px">Hi,</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 18px">Attached is the training report for <strong>${opts.orgName}</strong> covering <strong>${opts.monthLabel}</strong>. It lists face-to-face, adhoc and annual training allocated and completed in the period, with the owed-pay hours indicator for face-to-face sessions.</p>
    ${emailFooter(opts.orgName)}
  `)
  await sgMail.send({
    to: opts.to, from,
    subject: `Training report for ${opts.orgName}, ${opts.monthLabel}`,
    html,
    attachments: [{ content: opts.pdfBase64, filename: `training-report-${opts.monthLabel.replace(/\s+/g, '-')}.pdf`, type: 'application/pdf', disposition: 'attachment' }],
  })
}

// ─── Passwordless sign-in link (magic link) ───────────────────────────────────

export async function sendStaffLoginLinkEmail(opts: { to: string; name: string; link: string; expiresMins: number }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) {
    console.warn('[email] SENDGRID_API_KEY not set — skipping sign-in link email')
    return
  }
  const from      = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = (opts.name || '').split(' ')[0] || 'there'
  const hrs = opts.expiresMins >= 60 ? `${Math.round(opts.expiresMins / 60)} hours` : `${opts.expiresMins} minutes`

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>

    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px">
      Tap the button below to sign in to CareStream — no password needed.
    </p>

    <div style="text-align:center;margin:0 0 32px">
      <a href="${opts.link}"
         style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">
        Sign in to CareStream
      </a>
    </div>

    <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0 0 8px">
      This link works once and expires in <strong>${hrs}</strong>. Once you're in, add CareStream to your home screen so it opens like an app. If you didn't request this, you can ignore it.
    </p>

    <p style="color:#9ca3af;font-size:12px;margin:0">
      If the button doesn't work, copy and paste this link into your browser:<br>
      <span style="color:${PURPLE}">${opts.link}</span>
    </p>

    ${emailFooter()}
  `)

  await sgMail.send({ to: opts.to, from, subject: 'Your CareStream sign-in link', html, trackingSettings: { clickTracking: { enable: false, enableText: false } } })
}

// ─── External policy review invitation ─────────────────────────────────────────
// One-off link to an external person (e.g. a consultant or trustee) to read the
// updated policy and approve it or send feedback. The token gates access.

export async function sendPolicyExternalReviewEmail(opts: {
  to: string; name: string; policyName: string; orgName: string; link: string; changes: number
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) {
    console.warn('[email] SENDGRID_API_KEY not set — skipping policy external review email')
    return
  }
  const fromEmail = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const from      = { email: fromEmail, name: 'CareStream Policies' }
  const firstName = (opts.name || '').split(' ')[0] || 'there'
  const changeLine = opts.changes === 1 ? '1 change' : `${opts.changes} changes`

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>

    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 20px">
      <strong>${opts.orgName}</strong> would like your approval on an updated policy before it goes live to their team.
    </p>

    <div style="background:#f8f6fb;border:1px solid #ece6f4;border-radius:8px;padding:16px 20px;margin:0 0 24px">
      <p style="color:${NEUTRAL_MID};font-size:12px;text-transform:uppercase;letter-spacing:0.04em;margin:0 0 4px">Policy for review</p>
      <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:600;margin:0 0 2px">${opts.policyName}</p>
      <p style="color:#6b7280;font-size:13px;margin:0">${changeLine} to review</p>
    </div>

    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px">
      Open the link below to read the policy, then approve it or send your feedback. Nothing goes live until you have had your say.
    </p>

    <div style="text-align:center;margin:0 0 32px">
      <a href="${opts.link}"
         style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">
        Review the policy
      </a>
    </div>

    <p style="color:#9ca3af;font-size:12px;margin:0">
      If the button doesn't work, copy and paste this link into your browser:<br>
      <span style="color:${PURPLE}">${opts.link}</span>
    </p>

    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({ to: opts.to, from, subject: `Please review: ${opts.policyName}`, html })
}

// ─── Live support chat ──────────────────────────────────────────────────────────
// To the team: a customer has started a live chat, or left a message because nobody was online.
export async function sendSupportChatNotification(opts: {
  kind: 'live' | 'offline'; customerName: string; customerEmail: string; reference: string; homeName: string; plan: string; message: string; chatId: string
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping support chat notification'); return }
  const to   = process.env.SUPPORT_CHAT_NOTIFY_EMAIL ?? process.env.PLATFORM_NOTIFY_EMAIL ?? 'lenny@trgdigital.co.uk'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (x: any) => String(x ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const row  = (k: string, v: string) => `<tr><td style="padding:5px 16px 5px 0;color:#6b7280;font-size:13px;white-space:nowrap">${k}</td><td style="padding:5px 0;color:${NEUTRAL_DARK};font-size:14px">${esc(v)}</td></tr>`
  const live = opts.kind === 'live'
  const link = `${WEB_URL}/platform/live-chat?chat=${encodeURIComponent(opts.chatId)}`
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">${live ? 'A customer is waiting in live chat' : 'A customer left a message'}</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 18px">${live ? 'Open the inbox to answer while they are still here.' : 'Nobody was online, so they left their details. You can answer from the inbox and the reply is emailed to them.'}</p>
    <table style="border-collapse:collapse;margin:0 0 16px">
      ${row('Home', opts.homeName || '-')}${row('Reference', opts.reference || '-')}${row('Plan', opts.plan || '-')}${row('Name', opts.customerName || '-')}${row('Email', opts.customerEmail || '-')}
    </table>
    <div style="white-space:pre-wrap;color:${NEUTRAL_DARK};font-size:14px;line-height:1.6;background:#f9fafb;border:1px solid #eef0f2;border-radius:8px;padding:12px 14px;margin:0 0 18px">${esc(opts.message).slice(0, 4000)}</div>
    <div style="text-align:center;margin:0 0 24px"><a href="${esc(link)}" style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">Open the live chat inbox</a></div>
    ${emailFooter()}
  `)
  await sgMail.send({ to, from, subject: `${live ? 'Live chat' : 'Message'} from ${opts.homeName || opts.customerName || 'a customer'} (${opts.reference || 'no reference'})`, html })
}

// To the customer: the team's answer to a message they left (or to a chat they left before it was answered).
export async function sendSupportChatReplyEmail(opts: { to: string; customerName: string; agentName: string; reply: string; original: string }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping support chat reply'); return }
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (x: any) => String(x ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const first = (opts.customerName || '').trim().split(' ')[0] || 'there'
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hello ${esc(first)},</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 14px">Thank you for getting in touch. ${esc(opts.agentName || 'The CareStream team')} has replied to your message:</p>
    <div style="white-space:pre-wrap;color:${NEUTRAL_DARK};font-size:15px;line-height:1.6;background:#faf8fc;border:1px solid #e5e7eb;border-radius:8px;padding:14px 16px;margin:0 0 18px">${esc(opts.reply).slice(0, 4000)}</div>
    <p style="color:#6b7280;font-size:13px;margin:0 0 4px">Your message was</p>
    <div style="white-space:pre-wrap;color:#6b7280;font-size:13px;line-height:1.6;border-left:3px solid #e5e7eb;padding:2px 12px;margin:0 0 18px">${esc(opts.original).slice(0, 1500)}</div>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 18px">If you need anything else, just reply to this email or start a chat from Help in CareStream.</p>
    ${emailFooter()}
  `)
  await sgMail.send({ to: opts.to, from: { email: from, name: opts.agentName ? `${opts.agentName} at CareStream` : 'CareStream support' }, replyTo: process.env.SUPPORT_REPLY_TO ?? 'support@carestreamai.com', subject: 'Your reply from CareStream support', html })
}

// ─── Training licence renewal reminder (training-only tier) ─────────────────────

export async function sendTrainingRenewalEmail(opts: {
  to: string; name: string; manageUrl: string
  items: Array<{ module: string; count: number; due: Date }>
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) {
    console.warn('[email] SENDGRID_API_KEY not set — skipping licence renewal email')
    return
  }
  const from      = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = (opts.name || '').split(' ')[0] || 'there'
  const fmt = (d: Date) => { try { return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) } catch { return '' } }
  const rows = opts.items.map(i => `
    <tr>
      <td style="padding:10px 12px;border-bottom:1px solid #eee;color:${NEUTRAL_DARK};font-size:14px">${i.module}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #eee;color:#6b7280;font-size:14px;text-align:center">${i.count}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #eee;color:#6b7280;font-size:14px;text-align:right">${fmt(i.due)}</td>
    </tr>`).join('')

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 20px">
      Some of your CareStream training licences are coming up for renewal. Renew them to keep your team's training and compliance records active and up to date.
    </p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 24px">
      <tr>
        <td style="padding:8px 12px;border-bottom:2px solid #eee;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#9ca3af">Module</td>
        <td style="padding:8px 12px;border-bottom:2px solid #eee;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#9ca3af;text-align:center">Licences</td>
        <td style="padding:8px 12px;border-bottom:2px solid #eee;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#9ca3af;text-align:right">Renews</td>
      </tr>
      ${rows}
    </table>
    <div style="text-align:center;margin:0 0 28px">
      <a href="${opts.manageUrl}" style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">Manage your licences</a>
    </div>
    <p style="color:#9ca3af;font-size:12px;margin:0">If you've already renewed, you can ignore this reminder.</p>
    ${emailFooter()}
  `)

  await sgMail.send({ to: opts.to, from, subject: 'Your CareStream training licences are due for renewal', html })
}

// ─── Password reset ───────────────────────────────────────────────────────────

export async function sendPasswordResetEmail(to: string, name: string, resetUrl: string): Promise<void> {
  ensureInitialised()

  if (!process.env.SENDGRID_API_KEY) {
    console.warn('[email] SENDGRID_API_KEY not set — skipping password reset email')
    return
  }

  const from      = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = name.split(' ')[0] ?? name

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>

    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px">
      We received a request to reset the password for your CareStreamAI account.
      Click the button below to choose a new password.
    </p>

    <div style="text-align:center;margin:0 0 32px">
      <a href="${resetUrl}"
         style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">
        Reset my password
      </a>
    </div>

    <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0 0 8px">
      This link expires in <strong>1 hour</strong>. If you did not request a password reset, you can safely ignore this email — your password will not change.
    </p>

    <p style="color:#9ca3af;font-size:12px;margin:0">
      If the button above does not work, copy and paste this link into your browser:<br>
      <span style="color:${PURPLE}">${resetUrl}</span>
    </p>

    ${emailFooter()}
  `)

  await sgMail.send({
    to,
    from,
    subject: 'Reset your CareStreamAI password',
    html,
    trackingSettings: { clickTracking: { enable: false, enableText: false } },
  })
}

// ─── Password set-up (new training buyers) ───────────────────────────────────
// Sent alongside the magic sign-in link when a purchase provisions a NEW account,
// so the buyer always has a second way in if the one-time link is lost or consumed.
export async function sendPasswordSetupEmail(to: string, name: string, setupUrl: string): Promise<void> {
  ensureInitialised()

  if (!process.env.SENDGRID_API_KEY) {
    console.warn('[email] SENDGRID_API_KEY not set — skipping password setup email')
    return
  }

  const from      = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = name.split(' ')[0] ?? name

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>

    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px">
      Welcome to CareStreamAI! Your account is ready. To make sure you can always sign in,
      set a password for your account now — it only takes a moment.
    </p>

    <div style="text-align:center;margin:0 0 32px">
      <a href="${setupUrl}"
         style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">
        Set up my password
      </a>
    </div>

    <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0 0 8px">
      This link expires in <strong>7 days</strong>. Once set, sign in any time at carestreamai.com/login
      with your email address and password.
    </p>

    <p style="color:#9ca3af;font-size:12px;margin:0">
      If the button above does not work, copy and paste this link into your browser:<br>
      <span style="color:${PURPLE}">${setupUrl}</span>
    </p>

    ${emailFooter()}
  `)

  await sgMail.send({
    to,
    from,
    subject: 'Set up your CareStreamAI password',
    html,
    trackingSettings: { clickTracking: { enable: false, enableText: false } },
  })
}

// ─── Training update notification ────────────────────────────────────────────

export interface SendTrainingUpdateOptions {
  to:       string
  name:     string
  orgName:  string
  subject:  string
  bodyHtml: string
  /** The admin who triggered this, when there is one: the email is then person-led and sent "<Name> via CareStream". */
  actorUserId?:  string | null
  /** What they did, after their name, for example "has booked your supervision". Used for the headline and subject. */
  personAction?: string
  /** The button at the end of the email and its hub path, for example "View my supervisions" and "/chat?view=supervisions". Defaults to the hub home. */
  buttonLabel?: string
  buttonPath?:  string
}

// Shared by the two free-form update emails (training, audit): person-led when there is an acting admin.
async function sendUpdateEmail(opts: SendTrainingUpdateOptions): Promise<void> {
  const from      = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = opts.name.split(' ')[0] ?? opts.name
  const admin = await resolveActor(opts.actorUserId)
  if (admin) {
    const c = updateContent(admin.name, { personAction: opts.personAction, bodyHtml: opts.bodyHtml, buttonLabel: opts.buttonLabel, path: opts.buttonPath })
    const html = personLedEmail({
      admin, headline: c.headline, bodyHtml: c.bodyHtml,
      button: { label: c.buttonLabel!, href: hubLink(c.path!) },
      footerNote: personFooterNote(admin, c.footerDid), logoUrl: LOGO_URL,
    })
    await sgMail.send({ to: opts.to, from: personSender(admin, from), subject: c.headline, html })
    return
  }
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>
    ${opts.bodyHtml}
    ${/<a\s/i.test(opts.bodyHtml) && !opts.buttonPath ? '' : hubButton(hubLink(opts.buttonPath ?? '/chat'), opts.buttonLabel ?? 'Open my hub')}
    ${emailFooter(opts.orgName)}
  `)
  await sgMail.send({ to: opts.to, from, subject: opts.subject, html })
}

export async function sendTrainingUpdateEmail(opts: SendTrainingUpdateOptions): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return
  if (opts.actorUserId) { await sendUpdateEmail(opts); return }

  const from      = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = opts.name.split(' ')[0] ?? opts.name

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>
    ${opts.bodyHtml}
    ${/<a\s/i.test(opts.bodyHtml) && !opts.buttonPath ? '' : hubButton(hubLink(opts.buttonPath ?? '/chat'), opts.buttonLabel ?? 'Open my hub')}
    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({ to: opts.to, from, subject: opts.subject, html })
}

// ─── Audit update notification ────────────────────────────────────────────────

export interface SendAuditUpdateOptions {
  to:       string
  name:     string
  orgName:  string
  subject:  string
  bodyHtml: string
  actorUserId?:  string | null
  personAction?: string
  buttonLabel?: string
  buttonPath?:  string
}

// The audit PDF report, emailed to admins when an audit is completed or signed off.
export async function sendAuditReportEmail(opts: {
  to: string; name: string; orgName: string; auditName: string; subject: string | null
  period: string; approved: boolean; runId: string; pdf: Buffer
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return
  const from      = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = opts.name.split(' ')[0] ?? opts.name
  const what      = `${opts.auditName}${opts.subject ? ` (${opts.subject})` : ''}`
  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px">
      The <strong>${what}</strong> audit for <strong>${opts.period}</strong> has been ${opts.approved ? 'signed off' : 'completed'}. The full report is attached as a PDF and saved with the audit.
    </p>
    <p style="margin:0 0 8px"><a href="${WEB_URL}/audits/${opts.runId}" style="display:inline-block;background:#0d9488;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-size:13px;font-weight:600">Open the audit</a></p>
    ${emailFooter(opts.orgName)}
  `)
  const file = `${what}-${opts.period}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  await sgMail.send({
    to: opts.to, from, subject: `Audit report: ${what}, ${opts.period}`, html,
    attachments: [{ content: opts.pdf.toString('base64'), filename: `${file}.pdf`, type: 'application/pdf', disposition: 'attachment' }],
  })
}

export async function sendAuditUpdateEmail(opts: SendAuditUpdateOptions): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return
  if (opts.actorUserId) { await sendUpdateEmail(opts); return }

  const from      = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = opts.name.split(' ')[0] ?? opts.name

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>
    ${opts.bodyHtml}
    ${/<a\s/i.test(opts.bodyHtml) && !opts.buttonPath ? '' : hubButton(hubLink(opts.buttonPath ?? '/chat'), opts.buttonLabel ?? 'Open my hub')}
    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({ to: opts.to, from, subject: opts.subject, html })
}

// ─── CQC staff prep notification ─────────────────────────────────────────────

export interface SendCqcPrepOptions {
  to:           string
  name:         string
  orgName:      string
  questionCount: number
  portalUrl:    string
  actorUserId?: string | null
}

export async function sendCqcPrepEmail(opts: SendCqcPrepOptions): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return

  const from      = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = opts.name.split(' ')[0] ?? opts.name

  const admin = await resolveActor(opts.actorUserId)
  if (admin) {
    const c = cqcPrepContent(admin.name, opts.questionCount)
    const html = personLedEmail({
      admin, headline: c.headline, intro: c.intro, details: c.details,
      button: { label: c.buttonLabel!, href: `${opts.portalUrl}${c.path}` },
      footerNote: personFooterNote(admin, c.footerDid), logoUrl: LOGO_URL,
    })
    await sgMail.send({ to: opts.to, from: personSender(admin, from), subject: c.headline, html })
    return
  }

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px">
      You have <strong>${opts.questionCount} new CQC preparation ${opts.questionCount === 1 ? 'question' : 'questions'}</strong> assigned to you.
      Take a few minutes to review and prepare your answers before the next inspection.
    </p>
    <div style="text-align:center;margin:0 0 32px">
      <a href="${opts.portalUrl}/cqc"
         style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">
        View my CQC questions
      </a>
    </div>
    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({
    to:   opts.to,
    from,
    subject: `You have ${opts.questionCount} new CQC prep ${opts.questionCount === 1 ? 'question' : 'questions'} — ${opts.orgName}`,
    html,
  })
}

// ─── Onboarding notification ──────────────────────────────────────────────────

export interface SendOnboardingUpdateOptions {
  to:        string
  name:      string
  orgName:   string
  subject:   string
  bodyHtml:  string
  portalUrl: string
  actorUserId?: string | null
}

export async function sendOnboardingUpdateEmail(opts: SendOnboardingUpdateOptions): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return

  const from      = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = opts.name.split(' ')[0] ?? opts.name

  const admin = await resolveActor(opts.actorUserId)
  if (admin) {
    const c = onboardingContent(admin.name, opts.bodyHtml)
    const html = personLedEmail({
      admin, headline: c.headline, bodyHtml: c.bodyHtml,
      button: { label: c.buttonLabel!, href: `${opts.portalUrl}${c.path}` },
      footerNote: personFooterNote(admin, c.footerDid), logoUrl: LOGO_URL,
    })
    await sgMail.send({ to: opts.to, from: personSender(admin, from), subject: c.headline, html })
    return
  }

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>
    ${opts.bodyHtml}
    <div style="text-align:center;margin:0 0 32px">
      <a href="${opts.portalUrl}/chat?view=induction"
         style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">
        Start my induction
      </a>
    </div>
    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({ to: opts.to, from, subject: opts.subject, html })
}

// ─── Staff allocation notification (training / annual training) ───────────────
// Sent to a staff member when an admin assigns them work, with a deep link to the
// relevant section of the staff hub.

export type { AllocationKind }

export async function sendStaffAllocationEmail(opts: { to: string; name: string; orgName: string; kind: AllocationKind; portalUrl: string; actorUserId?: string | null }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return
  const c         = ALLOC_COPY[opts.kind]
  const from      = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = (opts.name || '').split(' ')[0] || 'there'
  const link      = `${opts.portalUrl.replace(/\/$/, '')}${c.path}`

  const admin = await resolveActor(opts.actorUserId)
  if (admin) {
    const pc = allocationContent(admin.name, opts.kind)
    const html = personLedEmail({
      admin, headline: pc.headline, intro: pc.intro, details: pc.details,
      button: { label: pc.buttonLabel!, href: link },
      footerNote: personFooterNote(admin, pc.footerDid), logoUrl: LOGO_URL,
    })
    await sgMail.send({ to: opts.to, from: personSender(admin, from), subject: pc.headline, html })
    return
  }

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px">
      Your manager has assigned you new <strong>${c.noun}</strong> in CareStream. Open the hub to get started, you can do it on your phone or computer.
    </p>
    <div style="text-align:center;margin:0 0 28px">
      <a href="${link}"
         style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">
        ${c.cta}
      </a>
    </div>
    <p style="color:#9ca3af;font-size:12px;line-height:1.6;margin:0 0 8px">
      Tip: add CareStream to your phone&rsquo;s home screen so it opens like an app.
    </p>
    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({ to: opts.to, from, subject: `New ${c.noun} assigned to you — ${opts.orgName}`, html })
}

// A reminder for one allocated course, sent when an admin presses "Re-send email" in
// Training > Staff progress. Names the course (and the due date, if there is one), because a
// reminder that only says "you have training" is easy to ignore.
export async function sendTrainingReminderEmail(opts: {
  to: string; name: string; orgName: string; courseName: string; dueDate: Date | null
  kind: 'training' | 'annual_training'; portalUrl: string; actorUserId?: string | null
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const c         = ALLOC_COPY[opts.kind]
  const from      = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = (opts.name || '').split(' ')[0] || 'there'
  const link      = `${opts.portalUrl.replace(/\/$/, '')}${c.path}`

  const admin = await resolveActor(opts.actorUserId)
  if (admin) {
    const pc = trainingReminderContent(admin.name, { courseName: opts.courseName, dueDate: opts.dueDate, kind: opts.kind })
    const html = personLedEmail({
      admin, headline: pc.headline, intro: pc.intro, details: pc.details,
      button: { label: pc.buttonLabel!, href: link },
      footerNote: personFooterNote(admin, pc.footerDid), logoUrl: LOGO_URL,
    })
    await sgMail.send({ to: opts.to, from: personSender(admin, from), subject: `${admin.name} sent you a reminder: ${opts.courseName}`, html })
    return
  }
  const course    = opts.courseName.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch] as string))
  const due       = opts.dueDate
    ? ` It is due by <strong>${opts.dueDate.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</strong>.`
    : ''

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px">
      This is a reminder from your manager to complete <strong>${course}</strong> in CareStream.${due}
      You can do it on your phone or computer, and your progress is saved as you go.
    </p>
    <div style="text-align:center;margin:0 0 28px">
      <a href="${link}"
         style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">
        ${c.cta}
      </a>
    </div>
    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({ to: opts.to, from, subject: `Reminder: ${opts.courseName}, ${opts.orgName}`, html })
}

// ─── Training-only onboarding guide (sent to new training clients) ────────────
// A fully branded walkthrough of the three-step setup: add staff, allocate the
// purchased modules, staff complete them in the hub, plus how to track progress.
// Screenshots are hosted on the web app at /email/training-setup/step-N.jpg.

export async function sendTrainingOnboardingGuideEmail(opts: { to: string; name: string }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping training onboarding guide'); return }
  const from      = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = (opts.name || '').split(' ')[0] || 'there'
  const img = (n: number, alt: string) =>
    `<img src="${WEB_URL}/email/training-setup/step-${n}.jpg" alt="${alt}" width="536" style="display:block;width:100%;max-width:536px;border:1px solid #e5e7eb;border-radius:8px;margin:0 0 14px">`
  const stepHeading = (label: string, title: string) => `
    <p style="margin:32px 0 4px;font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${PURPLE}">${label}</p>
    <h2 style="margin:0 0 12px;font-size:19px;color:${NEUTRAL_DARK}">${title}</h2>`
  const bullet = (text: string) => `
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 8px"><tr>
      <td style="vertical-align:top;padding-right:10px"><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${PURPLE};margin-top:7px"></span></td>
      <td style="font-size:15px;line-height:1.6;color:#374151">${text}</td>
    </tr></table>`
  const para = (text: string) => `<p style="color:#374151;font-size:15px;line-height:1.65;margin:0 0 14px">${text}</p>`

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>

    ${para(`Welcome to CareStream Training. Your account and training licences are ready to go, so here is a simple walkthrough of how to get your team training. There are just three steps: <strong>add your staff</strong>, <strong>allocate the training</strong>, and your staff <strong>complete it in their own training hub</strong>. Setup usually takes less than five minutes.`)}

    ${stepHeading('Step 1', 'Set up your staff members')}
    ${bullet(`In your admin portal, click <strong>Staff</strong> in the left-hand menu.`)}
    ${bullet(`Click <strong>Add staff member</strong> and complete their details.`)}
    ${img(1, 'The Staff page in the CareStream admin portal')}
    ${img(2, 'The Add staff member form')}
    ${para(`Pay close attention to the <strong>language settings</strong>. You have complete control over the language each staff member receives their training in: English, or any other language as their first language. You can also set a second language and <strong>allow switching</strong>, so they can flip an individual question or lesson into their second language whenever it helps their understanding. It is a simple way to make sure nothing is lost in translation.`)}
    ${para(`As soon as you save, the staff member receives an email with their personal login details for their own <strong>training hub</strong>, which is where all their training modules and follow-up questions will appear.`)}

    ${stepHeading('Step 2', 'Allocate the training')}
    ${bullet(`Click <strong>Training</strong> in the left-hand menu and press <strong>Allocate to staff</strong> on any of your purchased modules, or`)}
    ${bullet(`Click <strong>Licences</strong> to see every licence you own and allocate any available one to a staff member.`)}
    ${img(3, 'Allocating a module from the Training page')}
    ${img(4, 'Allocating from the Training Licences page')}
    ${para(`Each licence covers one staff member on one training module. The moment you allocate, the staff member automatically receives an email letting them know a new training module has been assigned and is ready to complete. Nothing else for you to do.`)}

    ${stepHeading('Step 3', 'Staff complete the training in their hub')}
    ${img(5, 'The staff training hub showing assigned modules')}
    ${para(`Once logged in, your staff can add the CareStream training hub to their phone or computer home screen so it opens just like an app, and they are notified whenever a new module is available to them. Each module teaches a short lesson first, then checks understanding with a set of questions. When they pass, a certificate is stored on their record automatically, and anything they got wrong resurfaces later as follow-up questions until they have mastered it.`)}

    ${stepHeading('Track progress', 'Training analytics')}
    ${bullet(`Click <strong>Staff</strong> in the left-hand menu.`)}
    ${bullet(`Click <strong>View</strong> next to any staff member to open their personal record and analytics.`)}
    ${img(6, 'A staff member&rsquo;s personal training analytics')}
    ${para(`You can track exactly how each staff member is performing across their training modules: what has been completed, assessment scores, and their certificates, with a team-wide view under <strong>Analytics</strong>. Everything is stored in one place, ready whenever you need evidence of training.`)}

    <div style="text-align:center;margin:32px 0 8px">
      <a href="${WEB_URL}/login"
         style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">
        Sign in and set up your staff
      </a>
    </div>

    <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:16px 0 0;text-align:center">
      Questions? Just reply to this email and we will help you get set up.
    </p>

    ${emailFooter()}
  `)

  await sgMail.send({ to: opts.to, from: { email: from, name: 'Welcome to CareStream' }, subject: 'Getting started with your CareStream training', html })
}

// ─── Training completion notification (to tenant admins) ─────────────────────
// Sent when a staff member passes a training module: their certificate is on
// their record, ready to view/download from the staff record page.

export async function sendTrainingCompletionEmail(opts: {
  to: string; adminName: string; staffName: string; moduleName: string; orgName: string
  score: number; cpdHours: number | null
  learningGain: { before: number; total: number } | null
  staffId: string
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return
  const from      = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = (opts.adminName || '').split(' ')[0] || 'there'
  const recordUrl = `${WEB_URL}/staff/${opts.staffId}`

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>

    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 20px">
      Good news: <strong>${opts.staffName}</strong> has just completed
      <strong>${opts.moduleName}</strong> with a score of <strong>${opts.score}%</strong>.
      Their certificate has been added to their training record and is ready to view and download.
    </p>

    <div style="background:#f8f6fb;border:1px solid #e5e7eb;border-radius:10px;padding:14px 18px;margin:0 0 24px">
      <p style="margin:0 0 4px;font-size:13px;color:#374151"><strong>Module:</strong> ${opts.moduleName}</p>
      <p style="margin:0 0 4px;font-size:13px;color:#374151"><strong>Score:</strong> ${opts.score}%${opts.cpdHours ? ` &middot; <strong>CPD time:</strong> ${opts.cpdHours} hours` : ''}</p>
      ${opts.learningGain ? `<p style="margin:0;font-size:13px;color:#374151"><strong>Learning gain:</strong> scored ${opts.learningGain.before} of ${opts.learningGain.total} on the pre-course check, passed with ${opts.score}%</p>` : ''}
    </div>

    <div style="text-align:center;margin:0 0 28px">
      <a href="${recordUrl}"
         style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">
        View their record and certificate
      </a>
    </div>

    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({ to: opts.to, from: { email: from, name: 'CareStream Training' }, subject: `${opts.staffName} has completed ${opts.moduleName} — certificate ready`, html })
}

// ─── Face-to-face session reminder (admin-triggered) ─────────────────────────

export async function sendFaceToFaceReminderEmail(opts: { to: string; name: string; orgName: string; title: string; dateLabel: string; trainerLabel?: string | null; actorUserId?: string | null }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return
  const from      = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = (opts.name || '').split(' ')[0] || 'there'

  const admin = await resolveActor(opts.actorUserId)
  if (admin) {
    const pc = faceToFaceReminderContent(admin.name, { title: opts.title, dateLabel: opts.dateLabel, trainerLabel: opts.trainerLabel })
    const html = personLedEmail({
      admin, headline: pc.headline, intro: pc.intro, details: pc.details,
      button: { label: pc.buttonLabel!, href: hubLink(pc.path!) },
      footerNote: personFooterNote(admin, pc.footerDid), logoUrl: LOGO_URL,
    })
    await sgMail.send({ to: opts.to, from: personSender(admin, from), subject: `${admin.name} sent you a reminder: ${opts.title} on ${opts.dateLabel}`, html })
    return
  }

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 20px">
      This is a reminder that you&rsquo;re booked into a <strong>face-to-face training session</strong>:
    </p>
    <table style="width:100%;border-collapse:collapse;margin:0 0 24px">
      <tr><td style="padding:6px 0;color:#6b7280;font-size:13px;width:90px">Training</td><td style="padding:6px 0;color:${NEUTRAL_DARK};font-size:15px;font-weight:600">${opts.title}</td></tr>
      <tr><td style="padding:6px 0;color:#6b7280;font-size:13px">Date</td><td style="padding:6px 0;color:${NEUTRAL_DARK};font-size:15px;font-weight:600">${opts.dateLabel}</td></tr>
      ${opts.trainerLabel ? `<tr><td style="padding:6px 0;color:#6b7280;font-size:13px">Delivered by</td><td style="padding:6px 0;color:${NEUTRAL_DARK};font-size:15px">${opts.trainerLabel}</td></tr>` : ''}
    </table>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 24px">
      Please make sure you attend. If you can&rsquo;t make it, let your manager know as soon as possible.
    </p>
    ${hubButton(hubLink('/chat?view=progress'), 'See my training progress')}
    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({ to: opts.to, from, subject: `Reminder: ${opts.title} on ${opts.dateLabel} — ${opts.orgName}`, html })
}

// ─── Staff welcome / credentials email ───────────────────────────────────────

export interface SendWelcomeEmailOptions {
  to:             string
  staffName:      string
  orgName:        string
  tempPassword:   string
  portalUrl:      string
  inboundEmail?:  string | null
  whatsappNumber?: string | null
}

export async function sendStaffWelcomeEmail(opts: SendWelcomeEmailOptions): Promise<void> {
  ensureInitialised()

  if (!process.env.SENDGRID_API_KEY) {
    throw new Error('Email is not configured on this server. Please set SENDGRID_API_KEY.')
  }

  const from      = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = opts.staffName.split(' ')[0] ?? opts.staffName

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${firstName},</p>

    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px">
      Your account on <strong>CareStreamAI</strong> has been set up by ${opts.orgName}.
      You can now log in to the staff Chat Hub to get instant answers to policy and procedure questions.
    </p>

    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:20px 24px;margin:0 0 24px">
      <p style="margin:0 0 12px;font-size:13px;font-weight:600;color:${NEUTRAL_MID};text-transform:uppercase;letter-spacing:0.05em">Your login details</p>
      <table style="width:100%;border-collapse:collapse">
        <tr>
          <td style="padding:6px 0;font-size:14px;color:#6b7280;width:100px">Portal</td>
          <td style="padding:6px 0;font-size:14px">
            <a href="${opts.portalUrl}" style="color:${PURPLE};font-weight:600">${opts.portalUrl}</a>
          </td>
        </tr>
        <tr>
          <td style="padding:6px 0;font-size:14px;color:#6b7280">Username</td>
          <td style="padding:6px 0;font-size:14px;color:${NEUTRAL_DARK};font-weight:500">${opts.to}</td>
        </tr>
        <tr>
          <td style="padding:6px 0;font-size:14px;color:#6b7280">Password</td>
          <td style="padding:6px 0;font-size:14px;color:${NEUTRAL_DARK};font-family:monospace;font-weight:600;letter-spacing:0.05em">${opts.tempPassword}</td>
        </tr>
      </table>
    </div>

    <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:20px 24px;margin:0 0 24px">
      <p style="margin:0 0 12px;font-size:13px;font-weight:600;color:${NEUTRAL_MID};text-transform:uppercase;letter-spacing:0.05em">Ways to ask CareStreamAI a question</p>
      <table style="width:100%;border-collapse:collapse">
        <tr>
          <td style="padding:6px 0;font-size:14px;color:#6b7280;width:100px">Web portal</td>
          <td style="padding:6px 0;font-size:14px"><a href="${opts.portalUrl}" style="color:${PURPLE};font-weight:600">${opts.portalUrl}</a></td>
        </tr>
        ${opts.inboundEmail ? `<tr>
          <td style="padding:6px 0;font-size:14px;color:#6b7280">Email</td>
          <td style="padding:6px 0;font-size:14px;color:${NEUTRAL_DARK};font-weight:500">${opts.inboundEmail}</td>
        </tr>` : ''}
        ${opts.whatsappNumber ? `<tr>
          <td style="padding:6px 0;font-size:14px;color:#6b7280">WhatsApp</td>
          <td style="padding:6px 0;font-size:14px;color:${NEUTRAL_DARK};font-weight:500">${opts.whatsappNumber}</td>
        </tr>` : ''}
      </table>
      <p style="margin:12px 0 0;font-size:13px;color:#6b7280;line-height:1.6">Ask in any language by web chat, email, or WhatsApp — you'll get an answer in the same language.</p>
    </div>

    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 16px">
      Once logged in you can ask questions like <em>"What is the medication administration policy?"</em>
      or <em>"What are the fire evacuation procedures?"</em> — CareStreamAI will find the relevant
      information from your organisation's policies instantly.
    </p>

    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 32px">
      If you have any trouble logging in, please speak to your manager or administrator.
    </p>

    ${hubButton(opts.portalUrl, 'Open my hub')}

    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({
    to:      opts.to,
    from,
    subject: `Your CareStreamAI login details — ${opts.orgName}`,
    html,
    trackingSettings: { clickTracking: { enable: false, enableText: false } },
  })
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildSubject(original: string): string {
  const base = original.startsWith('Re:') ? original : `Re: ${original}`
  return `${base} — CareStreamAI`
}

function buildHtmlEmail(
  firstName:  string,
  bodyHtml:   string,
  citations:  Array<{ policy_name: string; version: number }>,
  queryId?:   string,
): string {
  const citationText = citations.map(c => `${c.policy_name} (v${c.version})`).join(', ')
  const citationBlock = citations.length > 0
    ? `<p style="color:#666;font-size:12px;border-top:1px solid #eee;padding-top:12px;margin-top:24px;">
         <strong>Sources referenced:</strong> ${citationText}
       </p>`
    : ''

  const API_BASE = process.env.API_BASE_URL ?? 'https://api.carestreamai.co.uk'
  const feedbackBlock = queryId ? (() => {
    const posSig = signFeedbackToken(queryId, 'positive')
    const negSig = signFeedbackToken(queryId, 'negative')
    const posUrl = `${API_BASE}/feedback/${queryId}/positive?sig=${posSig}`
    const negUrl = `${API_BASE}/feedback/${queryId}/negative?sig=${negSig}`
    return `
    <div style="border-top:1px solid #eee;padding-top:16px;margin-top:24px;text-align:center">
      <p style="color:#9ca3af;font-size:12px;margin:0 0 10px">Was this answer helpful?</p>
      <a href="${posUrl}" style="display:inline-block;margin:0 8px;padding:8px 20px;background:#F5EEFA;border:1px solid #d8b4fe;border-radius:8px;color:${PURPLE_DARK};font-size:13px;font-weight:600;text-decoration:none">👍 Yes, helpful</a>
      <a href="${negUrl}" style="display:inline-block;margin:0 8px;padding:8px 20px;background:#fff7ed;border:1px solid #fed7aa;border-radius:8px;color:#c2410c;font-size:13px;font-weight:600;text-decoration:none">👎 Could be better</a>
    </div>`
  })() : ''

  return staffWrapper(`
    <p>Hi ${firstName},</p>
    ${bodyHtml}
    ${citationBlock}
    ${feedbackBlock}
    <p style="color:#aaa;font-size:12px;margin-top:32px">
      Just reply to this email to continue the conversation — I'll remember what we discussed.
    </p>
    ${emailFooter()}
  `)
}

// ─── Marketing lead notification ──────────────────────────────────────────────
// Sent to the sales inbox when a contact/demo form is submitted (by a human or an
// AI agent via WebMCP), so leads are never lost. Recipient: SALES_NOTIFICATION_EMAIL,
// falling back to the first PLATFORM_ADMIN_EMAILS entry, then hello@.

export interface SendLeadNotificationOptions {
  type:         'contact' | 'demo'
  source:       'web' | 'agent'
  name:         string
  email:        string
  organisation?: string | null
  role?:        string | null
  phone?:       string | null
  homes?:       string | null
  subject?:     string | null
  message?:     string | null
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))

export async function sendLeadNotificationEmail(opts: SendLeadNotificationOptions): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return

  const isDemo = opts.type === 'demo'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  // Demo requests go to len@carestreamai.com (overridable); contact enquiries to sales.
  const to = isDemo
    ? (process.env.DEMO_NOTIFICATION_EMAIL ?? 'len@carestreamai.com')
    : (process.env.SALES_NOTIFICATION_EMAIL ??
       (process.env.PLATFORM_ADMIN_EMAILS ?? '').split(',').map(e => e.trim()).filter(Boolean)[0] ??
       'hello@carestreamai.com')

  const heading = isDemo ? 'New demo request' : 'New contact enquiry'
  const via = opts.source === 'agent' ? ' (submitted by an AI agent via WebMCP)' : ''

  const rows: Array<[string, string | null | undefined]> = [
    ['Name', opts.name],
    ['Email', opts.email],
    ['Organisation', opts.organisation],
    ['Role', opts.role],
    ['Phone', opts.phone],
    ['Homes / locations', opts.homes],
    ['Subject', opts.subject],
    ['Source', opts.source === 'agent' ? 'AI agent (WebMCP)' : 'Website'],
  ]
  const rowsHtml = rows
    .filter(([, v]) => v != null && String(v).trim() !== '')
    .map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:${NEUTRAL_MID};font-size:13px;vertical-align:top"><strong>${k}</strong></td><td style="padding:6px 0;color:${NEUTRAL_DARK};font-size:13px">${esc(String(v))}</td></tr>`)
    .join('')

  const messageHtml = opts.message?.trim()
    ? `<p style="color:${NEUTRAL_MID};font-size:13px;margin:18px 0 6px"><strong>Message</strong></p>
       <p style="color:${NEUTRAL_DARK};font-size:14px;line-height:1.6;white-space:pre-wrap;margin:0">${esc(opts.message)}</p>`
    : ''

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 4px">${heading}</p>
    <p style="color:${NEUTRAL_MID};font-size:13px;margin:0 0 18px">A new lead came in via the CareStreamAI website${via}.</p>
    <table style="border-collapse:collapse;width:100%">${rowsHtml}</table>
    ${messageHtml}
    ${emailFooter()}
  `)

  const subjectTag = isDemo ? 'Demo Request' : 'Contact Enquiry'
  const subjectWho = `${opts.name}${opts.organisation ? `, ${opts.organisation}` : ''}`
  await sgMail.send({
    to,
    from,
    replyTo: opts.email,
    subject: `${subjectTag}: ${subjectWho}`,
    html,
  })
}

// ─── Landing page (PPC) submission notification ───────────────────────────────
export interface SendLpSubmissionOptions {
  campaignSlug:     string
  additionalEmails: string[]
  data:             Record<string, any>
  attribution:      { utm_source?: string | null; utm_medium?: string | null; utm_campaign?: string | null; gclid?: string | null; page_url?: string | null }
  submissionId:     string
}

export async function sendLpSubmissionEmail(opts: SendLpSubmissionOptions): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return

  const from  = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const owner = process.env.OWNER_NOTIFICATION_EMAIL ?? process.env.DEMO_NOTIFICATION_EMAIL ?? 'len@carestreamai.com'
  const to    = Array.from(new Set([owner, ...(opts.additionalEmails ?? [])].filter(Boolean)))

  const name    = String(opts.data?.fullName ?? opts.data?.name ?? 'Unknown')
  const company = String(opts.data?.organisation ?? opts.data?.company ?? 'Unknown')

  const dataRows = Object.entries(opts.data ?? {})
    .filter(([k, v]) => k !== 'company_website' && v != null && String(v).trim() !== '')
    .map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;color:${NEUTRAL_MID};font-size:13px;vertical-align:top"><strong>${esc(k)}</strong></td><td style="padding:6px 0;color:${NEUTRAL_DARK};font-size:13px">${esc(String(v))}</td></tr>`)
    .join('')

  const attr = opts.attribution ?? {}
  const attrRows = ([
    ['Campaign (UTM)', attr.utm_campaign],
    ['Source',         attr.utm_source],
    ['Medium',         attr.utm_medium],
    ['gclid',          attr.gclid],
    ['Page',           attr.page_url],
  ] as Array<[string, string | null | undefined]>)
    .filter(([, v]) => v != null && String(v).trim() !== '')
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:${NEUTRAL_MID};font-size:12px"><strong>${k}</strong></td><td style="padding:4px 0;color:${NEUTRAL_MID};font-size:12px">${esc(String(v))}</td></tr>`)
    .join('')

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 4px">New landing page enquiry</p>
    <p style="color:${NEUTRAL_MID};font-size:13px;margin:0 0 18px">Campaign: ${esc(opts.campaignSlug)}</p>
    <table style="border-collapse:collapse;width:100%">${dataRows}</table>
    ${attrRows ? `<p style="color:${NEUTRAL_MID};font-size:12px;margin:18px 0 4px"><strong>Attribution</strong></p><table style="border-collapse:collapse;width:100%">${attrRows}</table>` : ''}
    ${emailFooter()}
  `)

  await sgMail.send({
    to,
    from,
    replyTo: String(opts.data?.workEmail ?? opts.data?.email ?? from),
    subject: `[LP] CareStream ${opts.campaignSlug} — submission from ${name} at ${company}`,
    html,
  })
}

// ─── Audit action-plan assignment emails ────────────────────────────────────────
// Sent when an action plan is approved: each staff member gets their assigned actions;
// admins get any actions assigned to external contractors (which they track themselves).

type ActionLine = { description: string; priority: string; due_date: string | null; audit_name: string; contractor?: string | null }

const PRIORITY_LABEL: Record<string, { label: string; bg: string; fg: string }> = {
  immediate: { label: 'Do now',   bg: '#fee2e2', fg: '#b91c1c' },
  priority:  { label: 'Priority', bg: '#fef3c7', fg: '#b45309' },
  monitor:   { label: 'Monitor',  bg: '#e2e8f0', fg: '#475569' },
}
const escHtml = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
const dueLabel = (iso: string | null) => iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null

function actionRowsHtml(actions: ActionLine[], showContractor = false): string {
  return actions.map(a => {
    const p = PRIORITY_LABEL[a.priority] ?? PRIORITY_LABEL.priority
    const due = dueLabel(a.due_date)
    const meta = [
      escHtml(a.audit_name),
      showContractor && a.contractor ? `Contractor: ${escHtml(a.contractor)}` : '',
      due ? `Due ${due}` : '',
    ].filter(Boolean).join(' &nbsp;·&nbsp; ')
    return `
    <tr>
      <td style="padding:12px 14px;border:1px solid #e5e7eb;border-radius:8px">
        <div style="display:inline-block;padding:2px 8px;border-radius:9999px;background:${p.bg};color:${p.fg};font-size:11px;font-weight:700;margin-bottom:6px">${p.label}</div>
        <p style="margin:0 0 4px;color:${NEUTRAL_DARK};font-size:14px;line-height:1.5">${escHtml(a.description)}</p>
        <p style="margin:0;color:#6b7280;font-size:12px">${meta}</p>
      </td>
    </tr>`
  }).join('<tr><td style="height:8px"></td></tr>')
}

export async function sendActionPlanStaffEmail(opts: { to: string; staffName: string; orgName: string; actions: ActionLine[]; actorUserId?: string | null }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping action-plan staff email'); return }
  const from      = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const firstName = opts.staffName.split(' ')[0] || opts.staffName
  const n         = opts.actions.length
  const hubUrl    = `${WEB_URL}/chat?view=actions`   // opens My actions (signing in first if needed)

  const admin = await resolveActor(opts.actorUserId)
  if (admin) {
    const pc = actionPlanContent(admin.name, opts.actions)
    const html = personLedEmail({
      admin, headline: pc.headline, intro: pc.intro,
      bodyHtml: `<table role="presentation" style="border-collapse:separate;width:100%">${actionRowsHtml(opts.actions)}</table>`,
      button: { label: pc.buttonLabel!, href: hubUrl },
      footerNote: personFooterNote(admin, pc.footerDid), logoUrl: LOGO_URL,
    })
    await sgMail.send({ to: opts.to, from: personSender(admin, from), subject: pc.headline, html })
    return
  }

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${escHtml(firstName)},</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 20px">
      ${escHtml(opts.orgName)} has assigned you <strong>${n} action${n === 1 ? '' : 's'}</strong> from an audit action plan. Please complete ${n === 1 ? 'it' : 'them'} and mark ${n === 1 ? 'it' : 'each one'} done in your CareStream hub, under <strong>My actions</strong>.
    </p>
    <table style="border-collapse:separate;width:100%;margin:0 0 24px">${actionRowsHtml(opts.actions)}</table>
    <div style="text-align:center;margin:0 0 28px">
      <a href="${hubUrl}" style="display:inline-block;padding:12px 28px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">Open my actions</a>
    </div>
    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({ to: opts.to, from, subject: `${n} audit action${n === 1 ? '' : 's'} assigned to you — ${opts.orgName}`, html })
}

export async function sendActionPlanExternalEmail(opts: { to: string; orgName: string; actions: ActionLine[] }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping action-plan external email'); return }
  const from   = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const n      = opts.actions.length
  const hubUrl = `${WEB_URL}/login`

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi,</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 20px">
      An audit action plan at <strong>${escHtml(opts.orgName)}</strong> has <strong>${n} action${n === 1 ? '' : 's'}</strong> assigned to an external contractor. As an administrator, please track ${n === 1 ? 'this' : 'these'} and tick ${n === 1 ? 'it' : 'each one'} off once the work is complete, in your hub under <strong>My actions → External contractor actions</strong>.
    </p>
    <table style="border-collapse:separate;width:100%;margin:0 0 24px">${actionRowsHtml(opts.actions, true)}</table>
    <div style="text-align:center;margin:0 0 28px">
      <a href="${hubUrl}" style="display:inline-block;padding:12px 28px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">Open my actions</a>
    </div>
    ${emailFooter(opts.orgName)}
  `)

  await sgMail.send({ to: opts.to, from, subject: `External contractor actions to track — ${opts.orgName}`, html })
}

// ─── CPD assessor activity alert ─────────────────────────────────────────────
// While a course is with the CPD Certification Service, tell us the moment their
// assessor actually starts looking. Sent to REVIEWER_ALERT_EMAIL.

// Internal alert: an AI provider refused a request. Sent to the team, never to a tenant.
// Deliberately carries the RAW provider message — the whole point is that we see the detail
// the tenant was shielded from.
// Returns whether the mail was actually handed to SendGrid. Callers need to know: an alert
// that silently did nothing is worse than no alert, because it looks like one was sent.
export async function sendProviderCreditAlert(opts: {
  to: string
  issue: 'credit' | 'rate_limit' | 'upstream'
  rawMessage: string
  context: string
  when: Date
}): Promise<boolean> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) {
    console.error('[provider-alert] SENDGRID_API_KEY is not set — alert NOT sent:', opts.rawMessage)
    return false
  }
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const stamp = opts.when.toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' })

  const headline: Record<string, string> = {
    credit:     'An AI provider account has run out of credit',
    rate_limit: 'An AI provider is rate limiting us',
    upstream:   'An AI provider returned an error',
  }
  const action: Record<string, string> = {
    credit:     'Analyses, policy previews and the AI assistant will keep failing until the account is topped up. This needs a person.',
    rate_limit: 'This usually clears on its own. Worth watching if it repeats.',
    upstream:   'Check the raw message below — it may be a key, a model name or a provider outage.',
  }
  const tone: Record<string, string> = { credit: '#b91c1c', rate_limit: '#b45309', upstream: '#b45309' }

  // Escape the provider text: it is untrusted input being placed into HTML.
  const safeRaw = String(opts.rawMessage)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

  const html = emailWrapper(`
    <p style="color:${tone[opts.issue]};font-size:15px;font-weight:700;margin:0 0 16px">${headline[opts.issue]}</p>

    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 20px">
      ${action[opts.issue]}
    </p>

    <div style="background:#f8f6fb;border:1px solid #e5e7eb;border-radius:10px;padding:14px 18px;margin:0 0 20px">
      <p style="margin:0 0 4px;font-size:13px;color:#374151"><strong>Where:</strong> ${opts.context}</p>
      <p style="margin:0 0 4px;font-size:13px;color:#374151"><strong>When:</strong> ${stamp}</p>
      <p style="margin:0;font-size:13px;color:#374151"><strong>Type:</strong> ${opts.issue}</p>
    </div>

    <p style="color:#6b7280;font-size:13px;margin:0 0 6px"><strong>Raw provider message</strong> (tenants never see this):</p>
    <div style="background:#111827;border-radius:8px;padding:12px 14px;margin:0 0 24px">
      <code style="color:#e5e7eb;font-size:12px;line-height:1.5;word-break:break-word">${safeRaw}</code>
    </div>

    <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0 0 8px">
      The tenant saw a neutral message instead, with no supplier, account or link in it.
      Repeat alerts of the same type are grouped so an outage does not flood your inbox.
    </p>
  `)

  await sgMail.send({
    to: opts.to,
    from: { email: from, name: 'CareStream' },
    subject: `CareStream: ${headline[opts.issue]}`,
    html,
  })
  return true
}

export async function sendReviewerActivityEmail(opts: {
  to: string
  reviewerName: string
  reviewerEmail: string
  event: string            // human-readable: what they just did
  detail?: string | null   // optional second line
  when: Date
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const stamp = opts.when.toLocaleString('en-GB', { timeZone: 'Europe/London', dateStyle: 'medium', timeStyle: 'short' })

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">CPD assessor activity</p>

    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 20px">
      <strong>${opts.event}</strong>
    </p>

    <div style="background:#f8f6fb;border:1px solid #e5e7eb;border-radius:10px;padding:14px 18px;margin:0 0 24px">
      <p style="margin:0 0 4px;font-size:13px;color:#374151"><strong>Who:</strong> ${opts.reviewerName} (${opts.reviewerEmail})</p>
      <p style="margin:0 0 4px;font-size:13px;color:#374151"><strong>When:</strong> ${stamp}</p>
      ${opts.detail ? `<p style="margin:0;font-size:13px;color:#374151">${opts.detail}</p>` : ''}
    </div>

    <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0 0 8px">
      You are receiving this because a reviewer account is active. Alerts are grouped so a single
      session does not send repeatedly.
    </p>
  `)

  await sgMail.send({
    to: opts.to,
    from: { email: from, name: 'CareStream' },
    subject: `CPD assessor: ${opts.event}`,
    html,
  })
}

// ─── Agency booking about to end ──────────────────────────────────────────────
// Sent to a home's admins three days before an agency worker's access lapses. The point is
// that nobody discovers it afterwards: either extend the booking, or let it end knowing that
// it will. Says plainly that the record is kept, because the fear it answers is "will I lose
// their training evidence".
export async function sendAgencyExpiryEmail(opts: {
  to: string[]; workerName: string; agencyName: string; endsOn: Date; graceHours: number
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping agency expiry email'); return }
  if (!opts.to.length) return

  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (v: any) => String(v ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const when = opts.endsOn.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })

  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">
      ${esc(opts.workerName)}'s access ends on ${esc(when)}
    </p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 16px">
      ${esc(opts.workerName)}${opts.agencyName ? ` from ${esc(opts.agencyName)}` : ''} is booked with you until
      <strong>${esc(when)}</strong>. Their access to the staff hub stays on for a further
      ${opts.graceHours} hours after that, so a night shift starting on the last booked day is not cut off
      partway through.
    </p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 16px">
      If they are staying, open their record in <strong>Staff</strong> and extend the end date. If they are
      not, you need do nothing: their access will end on its own.
    </p>
    <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0 0 18px">
      Nothing is deleted either way. Their training record and completions are kept as evidence, and if they
      come back you can re-book the same record rather than adding them again.
    </p>
    ${emailFooter()}
  `)

  await sgMail.send({
    to: opts.to, from,
    subject: `Agency access ends ${when}: ${opts.workerName}`,
    html,
  })
}

// ─── Scheduled-jobs report to the platform owner ──────────────────────────────
// Sent daily. Leads with what did NOT run: the failure this exists to catch was eight jobs
// stopping silently for 96 days, so a green list is the least valuable thing in here.
export async function sendCronReportEmail(report: {
  generated_at: string
  healthy: number
  problems: number
  jobs: Array<{
    job: string; cadence: string; matters: string; status: string
    last_run_at: string | null; hours_since: number | null; duration_ms: number | null
    error: string; captured: Array<{ key: string; value: string }>
  }>
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping cron report'); return }

  const to   = process.env.OPS_NOTIFY_EMAIL ?? 'lenny@trgdigital.co.uk'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))

  const TONE: Record<string, { bg: string; fg: string; word: string }> = {
    ok:      { bg: '#ecfdf5', fg: '#047857', word: 'Ran' },
    failed:  { bg: '#fef2f2', fg: '#b91c1c', word: 'Failed' },
    overdue: { bg: '#fffbeb', fg: '#b45309', word: 'Did not run' },
    never:   { bg: '#fef2f2', fg: '#b91c1c', word: 'Never run' },
  }

  const when = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '&mdash;'

  const card = (j: (typeof report.jobs)[number]) => {
    const tone = TONE[j.status] ?? TONE.failed
    const captured = j.captured.length
      ? `<table style="border-collapse:collapse;margin:8px 0 0">${j.captured
          .map(c => `<tr><td style="padding:2px 14px 2px 0;color:#6b7280;font-size:12px">${esc(c.key)}</td><td style="padding:2px 0;color:${NEUTRAL_DARK};font-size:12px;font-weight:600">${esc(c.value)}</td></tr>`)
          .join('')}</table>`
      : ''
    // Why it matters is shown only when something is wrong. "credential-expiry failed" means
    // little at 7am; "Enterprise admins were not warned about expiring DBS checks" means a lot.
    const problem = j.status === 'ok' ? '' :
      `<p style="margin:6px 0 0;color:${tone.fg};font-size:12px">${esc(j.matters)}${j.error ? ` &middot; ${esc(j.error.slice(0, 200))}` : ''}</p>`
    return `
    <div style="border:1px solid #e5e7eb;border-left:4px solid ${tone.fg};border-radius:8px;padding:12px 14px;margin:0 0 10px;background:${tone.bg}">
      <table style="width:100%;border-collapse:collapse"><tr>
        <td style="color:${NEUTRAL_DARK};font-size:14px;font-weight:700">${esc(j.job)}</td>
        <td style="text-align:right;color:${tone.fg};font-size:12px;font-weight:700">${tone.word}</td>
      </tr></table>
      <p style="margin:4px 0 0;color:#6b7280;font-size:12px">
        ${esc(j.cadence)} &middot; last ${when(j.last_run_at)}${j.hours_since !== null ? ` (${j.hours_since}h ago)` : ''}${j.duration_ms !== null ? ` &middot; took ${Math.round(j.duration_ms / 1000)}s` : ''}
      </p>
      ${problem}
      ${captured}
    </div>`
  }

  const problems = report.jobs.filter(j => j.status !== 'ok')
  const healthy  = report.jobs.filter(j => j.status === 'ok')

  const headline = report.problems === 0
    ? `<p style="color:#047857;font-size:16px;font-weight:700;margin:0 0 4px">All ${report.healthy} scheduled jobs ran</p>`
    : `<p style="color:#b91c1c;font-size:16px;font-weight:700;margin:0 0 4px">${report.problems} scheduled ${report.problems === 1 ? 'job needs' : 'jobs need'} attention</p>`

  const html = emailWrapper(`
    ${headline}
    <p style="color:#374151;font-size:13px;line-height:1.6;margin:0 0 18px">
      CareStream scheduled jobs, ${when(report.generated_at)}.
      ${report.problems === 0 ? 'Nothing to do.' : 'The jobs below either failed or have not run when they should have.'}
    </p>
    ${problems.map(card).join('')}
    ${healthy.length ? `<p style="color:#6b7280;font-size:12px;font-weight:700;margin:18px 0 8px;text-transform:uppercase;letter-spacing:.04em">Ran normally</p>` : ''}
    ${healthy.map(card).join('')}
    ${emailFooter()}
  `)

  await sgMail.send({
    to, from,
    subject: report.problems === 0
      ? `CareStream jobs: all ${report.healthy} ran`
      : `CareStream jobs: ${report.problems} need attention`,
    html,
  })
}

// ─── Weekly indexing report (RalfyIndex, both sites) ─────────────────────────

export async function sendIndexingReportEmail(report: {
  generated_at: string
  days: number
  balance: number | null
  sites: Array<{
    site: string; available: boolean; error?: string
    submitted: number; failed: number | null; pending: number | null
    breakdown: Array<{ label: string; submitted: number; pending?: number }>
    last_submitted_at: string | null
  }>
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set — skipping indexing report'); return }

  const to   = process.env.INDEXING_REPORT_EMAIL ?? 'lenny@trgdigital.co.uk'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const when = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'never'

  // A day's quota for CareAssura is about 40 URLs, so under ~300 credits is roughly a week left.
  const LOW = 300
  const total = report.sites.reduce((n, s) => n + s.submitted, 0)
  const failed = report.sites.reduce((n, s) => n + (s.failed ?? 0), 0)
  const warnings: string[] = []
  if (report.balance === null) warnings.push('Could not read the RalfyIndex balance. The API key may have been rejected.')
  else if (report.balance < LOW) warnings.push(`Only ${report.balance} RalfyIndex credits left. Both sites stop indexing when this reaches zero.`)
  if (failed > 0) warnings.push(`${failed} submission${failed === 1 ? '' : 's'} failed this week.`)
  for (const s of report.sites) {
    if (!s.available) warnings.push(`${s.site}: ${s.error}`)
    else if (s.submitted === 0) warnings.push(`${s.site} pushed nothing this week (last successful push: ${when(s.last_submitted_at)}).`)
  }

  const siteCard = (s: (typeof report.sites)[number]) => {
    const rows = s.breakdown.map(b => `
      <tr>
        <td style="padding:5px 0;color:#374151;font-size:13px">${esc(b.label)}</td>
        <td style="padding:5px 0;text-align:right;color:${NEUTRAL_DARK};font-size:13px;font-weight:700">${b.submitted}</td>
        ${s.pending !== null ? `<td style="padding:5px 0 5px 14px;text-align:right;color:#6b7280;font-size:12px">${b.pending ?? 0} waiting</td>` : ''}
      </tr>`).join('')
    return `
    <div style="border:1px solid #e5e7eb;border-radius:8px;padding:14px 16px;margin:0 0 12px">
      <table style="width:100%;border-collapse:collapse"><tr>
        <td style="color:${NEUTRAL_DARK};font-size:15px;font-weight:700">${esc(s.site)}</td>
        <td style="text-align:right;color:${PURPLE_DARK};font-size:22px;font-weight:700">${s.available ? s.submitted : '&mdash;'}</td>
      </tr></table>
      <p style="margin:2px 0 8px;color:#6b7280;font-size:12px">
        pages pushed${s.failed !== null ? ` &middot; ${s.failed} failed` : ''}${s.pending !== null ? ` &middot; ${s.pending.toLocaleString('en-GB')} still waiting in the queue` : ''}
        &middot; last push ${when(s.last_submitted_at)}
      </p>
      ${rows ? `<table style="width:100%;border-collapse:collapse;border-top:1px solid #f3f4f6">${rows}</table>` : ''}
    </div>`
  }

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 4px">${total} page${total === 1 ? '' : 's'} sent for indexing last week</p>
    <p style="color:#374151;font-size:13px;line-height:1.6;margin:0 0 16px">
      RalfyIndex, the ${report.days} days to ${when(report.generated_at)}.
      Credits remaining: <strong>${report.balance ?? 'unknown'}</strong> (shared by both sites).
    </p>
    ${warnings.length ? `<div style="border:1px solid #fcd34d;background:#fffbeb;border-radius:8px;padding:12px 14px;margin:0 0 14px">${warnings
      .map(w => `<p style="margin:0 0 4px;color:#92400e;font-size:13px">${esc(w)}</p>`).join('')}</div>` : ''}
    ${report.sites.map(siteCard).join('')}
    ${emailFooter()}
  `)

  await sgMail.send({
    to, from,
    subject: `Indexing last week: ${total} page${total === 1 ? '' : 's'} pushed${warnings.length ? ' (needs a look)' : ''}`,
    html,
  })
}

// ─── Offer changes, to the platform owner ──────────────────────────────────────
// Sent by the hourly offer job when an offer from the calendar starts or ends on the site,
// with every page it changed on, so nothing about a promotion goes live unnoticed.
type OfferForEmail = { name: string; label: string | null; headline: string | null; multi_text: string | null; kind: string; range: string; starts_on: string; ends_on: string; key: string }
export async function sendOfferChangeEmail(opts: {
  started: { offer: OfferForEmail; pages: { label: string; url: string }[] }[]
  ended: { offer: OfferForEmail; pages: { label: string; url: string }[] }[]
  upcoming: OfferForEmail[]
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping offer change email'); return }
  const to = process.env.OFFER_NOTIFY_EMAIL ?? 'lenny@trgdigital.co.uk'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  const range = (r: string) => ({ training: 'Training', policies: 'Policies', both: 'Training and policies' } as Record<string, string>)[r] ?? r

  const block = (title: string, colour: string, items: typeof opts.started) => items.map(({ offer: o, pages }) => `
    <div style="border:1px solid #e5e7eb;border-left:4px solid ${colour};border-radius:8px;padding:14px 16px;margin:0 0 14px">
      <p style="margin:0 0 4px;font-size:12px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:${colour}">${title} · ${esc(range(o.range))}</p>
      <p style="margin:0 0 4px;font-size:16px;font-weight:700;color:${NEUTRAL_DARK}">${esc(o.name)}</p>
      ${o.headline ? `<p style="margin:0 0 6px;font-size:14px;color:#374151">${esc(o.headline)}</p>` : ''}
      ${o.multi_text ? `<p style="margin:0 0 6px;font-size:13px;color:#6b7280">${esc(o.multi_text)}</p>` : ''}
      <p style="margin:0 0 10px;font-size:13px;color:#374151">${day(o.starts_on)} to ${day(o.ends_on)} (ends midnight)</p>
      <p style="margin:0 0 4px;font-size:13px;font-weight:700;color:${NEUTRAL_DARK}">${title === 'Started' ? 'Now showing on' : 'Removed from'} ${pages.length} ${pages.length === 1 ? 'page' : 'pages'}:</p>
      <ul style="margin:0;padding-left:18px;font-size:12px;line-height:1.6;color:#374151">
        ${pages.map(p => `<li><a href="${esc(p.url)}" style="color:#7B3FBF">${esc(p.label)}</a></li>`).join('')}
      </ul>
    </div>`).join('')

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">🎃 CareStream offers have changed</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 16px">The offer calendar has moved on. Here is what changed on the site, and where.</p>
    ${block('Started', '#15803d', opts.started)}
    ${block('Ended', '#6b7280', opts.ended)}
    ${opts.upcoming.length ? `
      <p style="margin:6px 0 6px;font-size:13px;font-weight:700;color:${NEUTRAL_DARK}">Coming up next</p>
      <ul style="margin:0 0 16px;padding-left:18px;font-size:13px;line-height:1.6;color:#374151">
        ${opts.upcoming.map(o => `<li><strong>${esc(o.name)}</strong> (${esc(range(o.range))}): ${day(o.starts_on)} to ${day(o.ends_on)}</li>`).join('')}
      </ul>` : ''}
    <p style="color:#6b7280;font-size:12px;line-height:1.6;margin:0 0 16px">
      Track how each offer is doing at <a href="https://trg-funnel-insights.vercel.app/offers" style="color:#7B3FBF">Funnel Insights › Offers</a>,
      where the calendar is also edited.
    </p>
    ${emailFooter()}
  `)
  const names = [...opts.started.map(s => `${s.offer.name} started`), ...opts.ended.map(s => `${s.offer.name} ended`)]
  await sgMail.send({ to, from, subject: `CareStream offers: ${names.join(', ')}`.slice(0, 200), html })
}

// ─── A basket shared for sign-off ───────────────────────────────────────────────
// A buyer sends their basket to the person who approves the spend (a manager, the owner, the
// finance office), with the prices, any offer and one button that rebuilds the basket to buy.
export async function sendBasketShareEmail(opts: {
  to: string; fromName: string; note: string; funnel: 'training' | 'policies'
  lines: { title: string; detail: string; pence: number }[]; totalPence: number; link: string
  offer: { label: string; headline: string; ends_on: string } | null
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (s: any) => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
  const gbp = (p: number) => `£${(p / 100).toFixed(2)}`
  const what = opts.funnel === 'training' ? 'staff training' : 'care policies'
  const ends = opts.offer ? new Date(`${opts.offer.ends_on}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : ''
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:17px;font-weight:700;margin:0 0 8px">${esc(opts.fromName)} has sent you a CareStream basket to approve</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 14px">It is for ${what}. Everything is below, with one button to buy it.</p>
    ${opts.note ? `<blockquote style="margin:0 0 16px;padding:10px 14px;border-left:3px solid #7B3FBF;background:#F7F5FA;color:#374151;font-size:14px;line-height:1.6">${esc(opts.note)}</blockquote>` : ''}
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 6px">
      ${opts.lines.map(l => `<tr><td style="padding:8px 0;border-bottom:1px solid #eee"><strong>${esc(l.title)}</strong><br><span style="color:#6b7280;font-size:12px">${esc(l.detail)}</span></td><td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${l.pence ? gbp(l.pence) : 'Free'}</td></tr>`).join('')}
      <tr><td style="padding:10px 0;font-weight:700">Total</td><td style="padding:10px 0;text-align:right;font-weight:700">${gbp(opts.totalPence)}</td></tr>
    </table>
    <p style="color:#6b7280;font-size:12px;margin:0 0 16px">One-off payment, no subscription. Prices are confirmed at checkout.</p>
    ${opts.offer ? `<p style="margin:0 0 16px;padding:10px 14px;border-radius:8px;background:#1F1530;color:#F6F1FB;font-size:13px">🎃 <strong style="color:#F28C38">${esc(opts.offer.label)}: ${esc(opts.offer.headline)}.</strong> Ends midnight, ${esc(ends)}.</p>` : ''}
    <p style="margin:0 0 18px"><a href="${esc(opts.link)}" style="display:inline-block;background:#F28C38;color:#1F1530;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px">View the basket and buy</a></p>
    <p style="color:#374151;font-size:13px;line-height:1.6;margin:0 0 16px">Prefer to pay by invoice or purchase order? <a href="https://www.carestreamai.com/contact?about=Invoice%20or%20purchase%20order" style="color:#7B3FBF">Ask us for an invoice</a> and we will set it up.</p>
    ${emailFooter()}
  `)
  await sgMail.send({ to: opts.to, from, replyTo: from, subject: `${opts.fromName} has sent you a CareStream basket to approve`, html })
}

// ─── An invoice / purchase order request from the shop ──────────────────────────
// A buyer who cannot pay by card asks for an invoice from the basket or buy page. Goes to the
// platform owner with everything needed to raise it; replying goes straight to the buyer.
export async function sendInvoiceRequestEmail(opts: {
  funnel: 'training' | 'policies'; org: string; name: string; email: string; phone: string
  address: string; po: string; note: string; items: string[]
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (s: any) => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
  const row = (k: string, v: string) => v ? `<tr><td style="padding:5px 10px 5px 0;color:#6b7280;vertical-align:top;white-space:nowrap">${k}</td><td style="padding:5px 0">${esc(v).replace(/\n/g, '<br>')}</td></tr>` : ''
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">🧾 Invoice requested (${opts.funnel === 'training' ? 'training' : 'policies'})</p>
    <p style="color:#374151;font-size:14px;margin:0 0 12px">${esc(opts.org)} would like to pay by invoice. Reply to this email to reach them.</p>
    <table style="font-size:14px;border-collapse:collapse;margin:0 0 14px">
      ${row('Organisation', opts.org)}${row('Contact', opts.name)}${row('Email', opts.email)}${row('Phone', opts.phone)}
      ${row('Billing address', opts.address)}${row('PO number', opts.po)}${row('Note', opts.note)}
    </table>
    <p style="margin:0 0 6px;font-size:14px;font-weight:700">In their basket</p>
    <ul style="margin:0 0 16px;padding-left:18px;font-size:14px">${opts.items.map(i => `<li>${esc(i)}</li>`).join('') || '<li>(empty)</li>'}</ul>
    ${emailFooter()}
  `)
  await sgMail.send({ to: PURCHASE_NOTIFY_TO(), from, replyTo: opts.email, subject: `Invoice requested: ${opts.org}`.slice(0, 150), html })
}

// A quote request from the CPD courses page (Get a quote overlay): their details and basket, to the
// platform owner, who replies to the buyer directly.
export async function sendQuoteRequestEmail(opts: {
  org: string; name: string; email: string; phone: string; staff: string; services: string
  note: string; items: string[]; page: string
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (s: any) => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
  const row = (k: string, v: string) => v ? `<tr><td style="padding:5px 10px 5px 0;color:#6b7280;vertical-align:top;white-space:nowrap">${k}</td><td style="padding:5px 0">${esc(v).replace(/\n/g, '<br>')}</td></tr>` : ''
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">💬 Quote requested (CPD training)</p>
    <p style="color:#374151;font-size:14px;margin:0 0 12px">${esc(opts.org)} would like a quote. Reply to this email to reach them.</p>
    <table style="font-size:14px;border-collapse:collapse;margin:0 0 14px">
      ${row('Organisation', opts.org)}${row('Contact', opts.name)}${row('Email', opts.email)}${row('Phone', opts.phone)}
      ${row('Staff to train', opts.staff)}${row('Homes or services', opts.services)}${row('Note', opts.note)}${row('Page', opts.page)}
    </table>
    <p style="margin:0 0 6px;font-size:14px;font-weight:700">In their basket</p>
    <ul style="margin:0 0 16px;padding-left:18px;font-size:14px">${opts.items.map(i => `<li>${esc(i)}</li>`).join('') || '<li>(empty)</li>'}</ul>
    ${emailFooter()}
  `)
  await sgMail.send({ to: PURCHASE_NOTIFY_TO(), from, replyTo: opts.email, subject: `Quote requested: ${opts.org}`.slice(0, 150), html })
}

// ─── Basket recovery: a buyer left the shop with something in their basket ──────
// Stage 1 about an hour after they stopped, stage 2 the next day. Each carries the priced basket,
// one button back to it, and a link that stops these reminders for good. Replies reach a person.
const RECOVERY_REVIEW = {
  training: 'I haven’t found anything else as comprehensive, easy to use, or as clever… The training modules and matrix are extremely useful.',
  policies: 'I haven’t found anything else as comprehensive, easy to use, or as clever; to have a tool such as this for our company policies to act as a living on-hand guide for my staff.',
}
/** What is true of the training courses in a basket, read from their shop modules, so email 3
 *  only claims CPD or a workplace sign-off where the course really has it. */
export type BasketCourseFacts = { cpdTitles: string[]; practicalTitles: string[]; courseCount: number }
type BasketRecoveryOpts = {
  to: string; stage: 1 | 2 | 3; name: string; org: string; funnel: 'training' | 'policies'
  lines: { title: string; detail: string; pence: number }[]; totalPence: number; link: string
  offer: { label: string; headline: string; ends_on: string } | null
  optOutUrl: string; subjectPrefix?: string
  /** Stage 3, training only. Without it no CPD or sign-off answer is given. */
  facts?: BasketCourseFacts
}

// Stage 3, about 72 hours after the first: the last one. Not a harder push: answers to what
// usually holds a care manager back (is it CPD, language, who signs off competence), and the
// invoice or purchase order offer up front. An offer is mentioned only when one in the offer
// engine is really applied to the basket, with its real end date.
export function renderBasketRecoveryEmail3(opts: Omit<BasketRecoveryOpts, 'to' | 'stage'>): { subject: string; html: string } {
  const esc = (s: any) => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
  const gbp = (p: number) => `£${(p / 100).toFixed(2)}`
  const training = opts.funnel === 'training'
  const first = (opts.name || '').trim().split(/\s+/)[0] || ''
  const forOrg = opts.org ? ` for ${esc(opts.org)}` : ''
  const ends = opts.offer ? new Date(`${opts.offer.ends_on}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : ''
  const list = (t: string[]) => t.length <= 1 ? (t[0] ?? '') : `${t.slice(0, -1).join(', ')} and ${t[t.length - 1]}`
  const f = opts.facts

  const qa: [string, string][] = training
    ? [
        f && f.cpdTitles.length
          ? ['Is it CPD certified?', f.cpdTitles.length === f.courseCount
              ? `Yes. ${f.courseCount === 1 ? `${esc(f.cpdTitles[0])} is` : 'Every course in your basket is'} CPD Certified, and each learner gets a certificate with their name on it the moment they pass.`
              : `${esc(list(f.cpdTitles))} ${f.cpdTitles.length === 1 ? 'is' : 'are'} CPD Certified. Every learner gets a certificate with their name on it the moment they pass.`]
          : ['Do staff get a certificate?', 'Yes. Each learner gets a certificate with their name on it the moment they pass.'],
        ['What if English is not their first language?', 'Every lesson is available in over 60 languages, chosen for each staff member. Your reports stay in English.'],
        f && f.practicalTitles.length
          ? ['Who signs off competence?', `You do. The knowledge and its assessment are online. For ${esc(list(f.practicalTitles))}, you or your assessor observe each competency at work and sign it off, using the observation checklist we provide.`]
          : ['Can staff start straight away?', 'Yes. Allocate a licence to each member of staff and they can begin the same day, on any phone.'],
      ]
    : [
        ['Is it written for my service?', 'Yes. Each policy is written for your service and read by a person before it carries your name.'],
        ['How long does it take?', 'Delivered within 2 working days of your answers.'],
        ['What if it is not right for us?', 'It is refunded in full within 14 days.'],
      ]

  const subject = (opts.subjectPrefix ?? '') + (training ? 'Any questions before your staff start?' : 'Any questions before you order your policies?')
  const link = `${opts.link}${opts.link.includes('?') ? '&' : '?'}utm_source=carestream&utm_medium=email&utm_campaign=basket_recovery_3`

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:18px;font-weight:700;margin:0 0 8px">${first ? `${esc(first)}, any` : 'Any'} questions before you buy?</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 16px">Your basket${forOrg} is still saved. This is our last reminder, so here are quick answers to what care managers usually ask us first.</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 6px">
      ${opts.lines.map(l => `<tr><td style="padding:8px 0;border-bottom:1px solid #eee"><strong>${esc(l.title)}</strong><br><span style="color:#6b7280;font-size:12px">${esc(l.detail)}</span></td><td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${l.pence ? gbp(l.pence) : 'Free'}</td></tr>`).join('')}
      <tr><td style="padding:10px 0;font-weight:700">Total</td><td style="padding:10px 0;text-align:right;font-weight:700;white-space:nowrap">${gbp(opts.totalPence)} + VAT</td></tr>
    </table>
    <p style="color:#6b7280;font-size:12px;margin:0 0 16px">VAT is added at checkout. One-off payment, no subscription.</p>
    ${opts.offer ? `<p style="margin:0 0 16px;padding:10px 14px;border-radius:8px;background:#1F1530;color:#F6F1FB;font-size:13px;line-height:1.5"><strong style="color:#F28C38">${esc(opts.offer.label)}: ${esc(opts.offer.headline)}.</strong> It is applied to your basket until midnight on ${esc(ends)}.</p>` : ''}
    <p style="margin:0 0 20px"><a href="${esc(link)}" style="display:inline-block;background:#F28C38;color:#1F1530;font-weight:700;text-decoration:none;padding:13px 24px;border-radius:10px">Return to my basket</a></p>
    <div style="margin:0 0 20px;padding:14px 16px;border-radius:10px;border:1px solid #E4D9F2;background:#F7F5FA">
      <p style="color:${NEUTRAL_DARK};font-size:15px;font-weight:700;margin:0 0 4px">Need an invoice or purchase order for your manager?</p>
      <p style="color:#374151;font-size:14px;line-height:1.6;margin:0">Reply to this email and we will send one. You can also forward this email to whoever signs off spending.</p>
    </div>
    ${qa.map(([q, a]) => `<p style="color:${NEUTRAL_DARK};font-size:14px;font-weight:700;margin:0 0 2px">${q}</p><p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 14px">${a}</p>`).join('')}
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:4px 0 16px">Something else on your mind? Just reply and a real person will answer. CareStream is built by people who have worked in care homes.</p>
    ${emailFooter().replace(' &mdash; Powered', ', powered')}
    <p style="color:#9ca3af;font-size:11px;line-height:1.5;margin:12px 0 0">You are receiving this because you started an order on carestreamai.com. This is the last reminder about this basket. <a href="${esc(opts.optOutUrl)}" style="color:#9ca3af">Stop basket reminders</a>.</p>
  `)
  return { subject: subject.slice(0, 150), html }
}

export async function sendBasketRecoveryEmail(opts: BasketRecoveryOpts): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  if (opts.stage === 3) {
    const { subject, html } = renderBasketRecoveryEmail3(opts)
    await sgMail.send({ to: opts.to, from, replyTo: PURCHASE_NOTIFY_TO(), subject, html })
    return
  }
  const esc = (s: any) => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
  const gbp = (p: number) => `£${(p / 100).toFixed(2)}`
  const training = opts.funnel === 'training'
  const what = training ? 'staff training' : 'care policies'
  const first = (opts.name || '').trim().split(/\s+/)[0] || ''
  const ends = opts.offer ? new Date(`${opts.offer.ends_on}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }) : ''
  const forOrg = opts.org ? ` for ${esc(opts.org)}` : ''
  const why = training
    ? ['Staff can start the same day, in over 60 languages', 'A certificate for every staff member, ready for your CQC evidence', 'Any licence not yet started is refunded in full within 14 days']
    : ['Written for your service and read by a person before it carries your name', 'Delivered within 2 working days of your answers', 'Not right for your service? Refunded in full within 14 days']
  const tick = '<span style="color:#1F8A5B;font-weight:700">&#10003;</span>'

  const intro = opts.stage === 1
    ? `You were part way through ordering ${what}${forOrg}. We have kept everything, so you can pick up exactly where you left off.`
    : opts.offer
      ? `Your basket${forOrg} is still saved, and the ${esc(opts.offer.label)} price in it ends at midnight on ${esc(ends)}.`
      : `Your basket${forOrg} is still saved. If something stopped you, reply to this email and a real person will help.`
  const subject = (opts.subjectPrefix ?? '') + (opts.stage === 1
    ? 'Your CareStream basket is saved'
    : opts.offer ? `${opts.offer.label} ends ${ends}: your basket is still saved` : `Still need ${what}? Your basket is saved`)
  const link = `${opts.link}${opts.link.includes('?') ? '&' : '?'}utm_source=carestream&utm_medium=email&utm_campaign=basket_recovery_${opts.stage}`

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:18px;font-weight:700;margin:0 0 8px">${first ? `${esc(first)}, your` : 'Your'} basket is saved</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 16px">${intro}</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin:0 0 6px">
      ${opts.lines.map(l => `<tr><td style="padding:8px 0;border-bottom:1px solid #eee"><strong>${esc(l.title)}</strong><br><span style="color:#6b7280;font-size:12px">${esc(l.detail)}</span></td><td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;white-space:nowrap">${l.pence ? gbp(l.pence) : 'Free'}</td></tr>`).join('')}
      <tr><td style="padding:10px 0;font-weight:700">Total</td><td style="padding:10px 0;text-align:right;font-weight:700">${gbp(opts.totalPence)}</td></tr>
    </table>
    <p style="color:#6b7280;font-size:12px;margin:0 0 16px">One-off payment, no subscription. Prices are confirmed at checkout.</p>
    ${opts.offer ? `<p style="margin:0 0 16px;padding:10px 14px;border-radius:8px;background:#1F1530;color:#F6F1FB;font-size:13px">🎃 <strong style="color:#F28C38">${esc(opts.offer.label)}: ${esc(opts.offer.headline)}.</strong> Ends midnight, ${esc(ends)}.</p>` : ''}
    <p style="margin:0 0 20px"><a href="${esc(link)}" style="display:inline-block;background:#F28C38;color:#1F1530;font-weight:700;text-decoration:none;padding:13px 24px;border-radius:10px">Return to my basket</a></p>
    <table style="font-size:13px;color:#374151;margin:0 0 18px;border-collapse:collapse">
      ${why.map(w => `<tr><td style="padding:3px 8px 3px 0;vertical-align:top">${tick}</td><td style="padding:3px 0">${w}</td></tr>`).join('')}
    </table>
    ${opts.stage === 2 ? `<blockquote style="margin:0 0 18px;padding:10px 14px;border-left:3px solid #7B3FBF;background:#F7F5FA;color:#374151;font-size:13px;line-height:1.6">&ldquo;${esc(RECOVERY_REVIEW[opts.funnel])}&rdquo;<br><span style="color:#6b7280;font-size:12px">A. Arbery, Nursing Home</span></blockquote>` : ''}
    <p style="color:#374151;font-size:13px;line-height:1.6;margin:0 0 16px">Need sign-off first, or prefer to pay by invoice or purchase order? Just reply to this email and we will sort it out. CareStream is built by people who have worked in care homes.</p>
    ${emailFooter()}
    <p style="color:#9ca3af;font-size:11px;line-height:1.5;margin:12px 0 0">You are receiving this because you started an order on carestreamai.com. <a href="${esc(opts.optOutUrl)}" style="color:#9ca3af">Stop basket reminders</a>.</p>
  `)
  await sgMail.send({ to: opts.to, from, replyTo: PURCHASE_NOTIFY_TO(), subject: subject.slice(0, 150), html })
}

// ─── Email capture: the free checklist, and an offer held for 30 days ───────────────────────
function captureFooter(unsubscribeUrl: string): string {
  const esc = (s: any) => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
  return `<p style="color:#9ca3af;font-size:11px;line-height:1.5;margin:12px 0 0">You are receiving this because you asked for it on carestreamai.com, and we will email you CareStream offers and guides every two weeks. <a href="${esc(unsubscribeUrl)}" style="color:#9ca3af">Unsubscribe</a>.</p>`
}

export async function sendChecklistEmail(opts: {
  to: string; name: string; productName: string; funnel: 'training' | 'policies'
  pdf: Buffer; filename: string; link: string; unsubscribeUrl: string
  /** From the quiz variant: their three answers, shown as results above the checklist. */
  quiz?: { q: string; a: 'yes' | 'unsure' | 'no' }[]; requiredCount?: number
  /** The offer held for them (the quiz ends with the offer): shown above the checklist. */
  held?: { label: string; expiresOn: string; link: string }
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (s: any) => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
  const first = (opts.name || '').trim().split(/\s+/)[0] || ''
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:18px;font-weight:700;margin:0 0 8px">${first ? `${esc(first)}, here` : 'Here'} ${opts.quiz?.length ? 'are your results and' : 'is'} your ${esc(opts.productName)} checklist</p>
    ${opts.quiz?.length ? (() => {
      const covered = opts.quiz.filter(x => x.a === 'yes').length
      const mark = { yes: ['&#10003; Yes', '#1F8A5B'], unsure: ['? Not sure', '#B4581A'], no: ['&#10007; No', '#B42318'] } as const
      return `<p style="margin:0 0 8px;font-size:15px;color:#374151"><strong style="color:#F28C38;font-size:22px">${covered} of 3</strong> covered in your current policy</p>
      <table style="width:100%;border-collapse:collapse;font-size:13px;margin:0 0 10px">${opts.quiz.map(x => `<tr><td style="padding:7px 0;border-bottom:1px solid #eee;color:#374151">${esc(x.q)}</td><td style="padding:7px 0 7px 10px;border-bottom:1px solid #eee;white-space:nowrap;font-weight:700;color:${mark[x.a][1]}">${mark[x.a][0]}</td></tr>`).join('')}</table>
      <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 14px">${covered === 3 ? 'A good start.' : `Your policy may be missing ${3 - covered} of these.`} An inspector expects ${opts.requiredCount ? `all ${opts.requiredCount} required elements` : 'every required element'} to be covered, not just these three. The checklist attached lists every one.</p>`
    })() : ''}
    ${opts.held ? `<div style="margin:0 0 16px;padding:14px 16px;border-radius:10px;background:#1F1530;color:#D9CFE6;font-size:14px;line-height:1.6">
      <strong style="color:#F28C38">Your ${esc(opts.held.label)} is held until ${esc(new Date(`${opts.held.expiresOn}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))}.</strong>
      Use <a href="${esc(opts.held.link)}" style="color:#FFFFFF;font-weight:700">your personal link</a> any time before then and it is applied in your basket.</div>` : ''}
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 14px">It is attached as a PDF. Use it to check any ${esc(opts.productName)} before you buy it, ${opts.funnel === 'training' ? 'whichever provider it comes from' : 'whether you buy one, write your own or have one written'}, so it stands up when CQC asks to see it.</p>
    <p style="margin:0 0 18px"><a href="${esc(opts.link)}" style="display:inline-block;background:#F28C38;color:#1F1530;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px">See how ours measures up</a></p>
    <p style="color:#374151;font-size:13px;line-height:1.6;margin:0 0 16px">Questions? Just reply to this email. CareStream is built by people who have worked in care homes.</p>
    ${emailFooter()}
    ${captureFooter(opts.unsubscribeUrl)}
  `)
  await sgMail.send({
    to: opts.to, from, replyTo: PURCHASE_NOTIFY_TO(), subject: `${opts.quiz?.length ? 'Your results and ' : 'Your '}${opts.productName} checklist`.slice(0, 150), html,
    attachments: [{ content: opts.pdf.toString('base64'), filename: opts.filename, type: 'application/pdf', disposition: 'attachment' }],
  })
}

export async function sendOfferLockEmail(opts: {
  to: string; name: string; productName: string; link: string
  offerLabel: string; offerHeadline: string; expiresOn: string; unsubscribeUrl: string
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (s: any) => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
  const first = (opts.name || '').trim().split(/\s+/)[0] || ''
  const until = new Date(`${opts.expiresOn}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:18px;font-weight:700;margin:0 0 8px">${first ? `${esc(first)}, your` : 'Your'} ${esc(opts.offerLabel)} is held until ${esc(until)}</p>
    <p style="margin:0 0 14px;padding:10px 14px;border-radius:8px;background:#1F1530;color:#F6F1FB;font-size:13px"><strong style="color:#F28C38">${esc(opts.offerLabel)}:</strong> ${esc(opts.offerHeadline)}</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 14px">Use your personal link any time before ${esc(until)} and the offer is applied to ${esc(opts.productName)} at checkout, even after it has ended on the site.</p>
    <p style="margin:0 0 18px"><a href="${esc(opts.link)}" style="display:inline-block;background:#F28C38;color:#1F1530;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px">Use my offer</a></p>
    <p style="color:#374151;font-size:13px;line-height:1.6;margin:0 0 16px">Need sign-off first, or prefer to pay by invoice? Just reply to this email and we will sort it out.</p>
    ${emailFooter()}
    ${captureFooter(opts.unsubscribeUrl)}
  `)
  await sgMail.send({ to: opts.to, from, replyTo: PURCHASE_NOTIFY_TO(), subject: `Your ${opts.offerLabel} is held until ${until}`.slice(0, 150), html })
}

// ─── Review request: one email, 7 days after a training order (services/shop/review-requests.ts) ───
export async function sendReviewRequestEmail(opts: {
  to: string; name: string; productName: string; link: string; subjectPrefix?: string
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (s: any) => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
  const first = (opts.name || '').trim().split(/\s+/)[0] || ''
  const star = (n: number) => `<a href="${esc(`${opts.link}&stars=${n}`)}" style="text-decoration:none;color:#F2A33A;font-size:30px;line-height:1;padding:0 2px">&#9733;</a>`
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:18px;font-weight:700;margin:0 0 8px">${first ? `${esc(first)}, how` : 'How'} is ${esc(opts.productName)} going?</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 16px">It has been a week since your team started. We would love to know how they are finding it. It takes under a minute, and it helps other care managers choose the right training.</p>
    <p style="color:#374151;font-size:14px;font-weight:600;margin:0 0 6px">How would you rate it?</p>
    <p style="margin:0 0 18px">${[1, 2, 3, 4, 5].map(star).join('')}</p>
    <p style="margin:0 0 20px"><a href="${esc(opts.link)}" style="display:inline-block;background:#F28C38;color:#1F1530;font-weight:700;text-decoration:none;padding:13px 24px;border-radius:10px">Leave a short review</a></p>
    <p style="color:#374151;font-size:13px;line-height:1.6;margin:0 0 16px">Something not right? Just reply to this email and a real person will sort it out. CareStream is built by people who have worked in care homes.</p>
    ${emailFooter()}
    <p style="color:#9ca3af;font-size:11px;line-height:1.5;margin:12px 0 0">You are receiving this once because you bought training on carestreamai.com. We will not ask again for this order.</p>
  `)
  await sgMail.send({ to: opts.to, from, replyTo: PURCHASE_NOTIFY_TO(), subject: `${opts.subjectPrefix ?? ''}How is ${opts.productName} going for your team?`.slice(0, 150), html })
}

/** The review sequence emails (services/reviews/sequence.ts): three short asks, each with star links and an unsubscribe link. */
export async function sendReviewSequenceEmail(opts: {
  to: string; name: string; step: 1 | 2 | 3; link: string; unsub: string; subjectPrefix?: string
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (s: any) => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
  const first = (opts.name || '').trim().split(/\s+/)[0] || ''
  const hi = first ? `${esc(first)}, ` : ''
  const star = (n: number) => `<a href="${esc(`${opts.link}&stars=${n}`)}" style="text-decoration:none;color:#F2A33A;font-size:30px;line-height:1;padding:0 2px">&#9733;</a>`
  const copy = {
    1: { subject: `${first ? `${first}, how` : 'How'} is CareStream working for you?`, head: `${hi}how is CareStream working for you?`,
         text: 'Thank you for choosing CareStream. We would love to know how it is going. It takes under a minute, and your words help other care providers decide if we are right for them.' },
    2: { subject: 'A quick favour: could you review CareStream?', head: `${hi}could you spare a minute?`,
         text: 'We asked last week how CareStream is working for you. If you have a minute, a short review (even two lines) means a great deal to a small team, and it helps other care managers find us.' },
    3: { subject: 'Last note from us about a review', head: `${hi}one last note from us`,
         text: 'This is the last time we will ask. If CareStream has helped, a short honest review would be wonderful. If it has not, we would just as much like to know, so we can put it right.' },
  }[opts.step]
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:18px;font-weight:700;margin:0 0 8px">${copy.head}</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 16px">${copy.text}</p>
    <p style="color:#374151;font-size:14px;font-weight:600;margin:0 0 6px">How would you rate CareStream?</p>
    <p style="margin:0 0 18px">${[1, 2, 3, 4, 5].map(star).join('')}</p>
    <p style="margin:0 0 20px"><a href="${esc(opts.link)}" style="display:inline-block;background:#F28C38;color:#1F1530;font-weight:700;text-decoration:none;padding:13px 24px;border-radius:10px">Leave a short review</a></p>
    <p style="color:#374151;font-size:13px;line-height:1.6;margin:0 0 16px">Something not right? Just reply to this email and a real person will sort it out. CareStream is built by people who have worked in care homes.</p>
    ${emailFooter()}
    <p style="color:#9ca3af;font-size:11px;line-height:1.5;margin:12px 0 0">You are receiving this because you have a CareStream account. <a href="${esc(opts.unsub)}" style="color:#9ca3af">Stop these review emails</a>.</p>
  `)
  await sgMail.send({ to: opts.to, from, replyTo: PURCHASE_NOTIFY_TO(), subject: `${opts.subjectPrefix ?? ''}${copy.subject}`.slice(0, 150), html })
}

// ─── Daily Google Ads search term review ────────────────────────────────────────
export type DigestTerm = { term: string; why: string; groups: string[]; clicks: number; impressions: number; cost_pence: number; conversions: number }
export type SearchTermsDigest = {
  from: string; to: string; link: string
  accounts: { site: string; name: string; latest_day: string | null; negatives: DigestTerm[]; keywords: DigestTerm[]; check: DigestTerm[] }[]
}

export async function sendSearchTermsDigestEmail(d: SearchTermsDigest): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping search terms digest'); return }
  const to = process.env.SEARCH_TERMS_DIGEST_EMAIL ?? 'lenny@trgdigital.co.uk'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const day = (iso: string | null) => iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : 'no data yet'
  const money = (p: number) => `£${(p / 100).toFixed(2)}`
  const list = (title: string, colour: string, howTo: string, terms: DigestTerm[], match: (t: string) => string) => !terms.length ? '' : `
    <p style="margin:14px 0 4px;font-size:13px;font-weight:700;color:${colour};text-transform:uppercase;letter-spacing:.04em">${title} (${terms.length})</p>
    <p style="margin:0 0 6px;font-size:12px;color:#6b7280">${howTo}</p>
    <table style="width:100%;border-collapse:collapse;font-size:13px">
      ${terms.map(t => `<tr>
        <td style="padding:6px 8px;border-top:1px solid #f0f0f0"><strong style="font-family:Menlo,Consolas,monospace;color:${NEUTRAL_DARK}">${esc(match(t.term))}</strong>
          <div style="color:#6b7280;font-size:12px">${esc(t.why)}${t.groups.length ? ` · ${esc(t.groups.join(', '))}` : ''}</div></td>
        <td style="padding:6px 8px;border-top:1px solid #f0f0f0;white-space:nowrap;color:#374151;font-size:12px;text-align:right">${t.clicks} clicks · ${money(t.cost_pence)}</td>
      </tr>`).join('')}
    </table>`
  const total = d.accounts.reduce((n, a) => n + a.negatives.length + a.keywords.length + a.check.length, 0)
  const sections = d.accounts.map(a => `
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:14px 16px;margin:0 0 16px">
      <p style="margin:0 0 2px;font-size:16px;font-weight:700;color:${NEUTRAL_DARK}">${esc(a.name)}</p>
      <p style="margin:0;font-size:12px;color:#6b7280">Search terms up to ${day(a.latest_day)}</p>
      ${!a.negatives.length && !a.keywords.length && !a.check.length ? '<p style="margin:10px 0 0;font-size:13px;color:#15803d">Nothing to action today.</p>' : ''}
      ${list('Add as negative keywords', '#b91c1c', 'Add each to the campaign&apos;s negative keywords (shown in phrase match).', a.negatives, t => `"${t}"`)}
      ${list('Add as keywords', '#15803d', 'These converted and are not keywords yet: add them to the ad group shown.', a.keywords, t => `[${t}]`)}
      ${list('Check', '#b45309', 'Money spent with no conversion yet: add as a negative only if it is not a buyer search.', a.check, t => t)}
    </div>`).join('')
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">Your daily search terms check</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 16px">
      ${total ? `${total} search ${total === 1 ? 'term needs' : 'terms need'} a decision across your Google Ads accounts (last 14 days).` : 'Nothing needs a decision today across your Google Ads accounts.'}
      When you have added one in Google Ads, press <strong>Actioned</strong> next to it in
      <a href="${esc(d.link)}" style="color:#7B3FBF">Funnel Insights › Ads › Search terms</a> and it will drop off this email.
    </p>
    ${sections}
    ${emailFooter()}
  `)
  const subject = total ? `Search terms to check: ${d.accounts.map(a => `${a.name} ${a.negatives.length} negatives, ${a.keywords.length} keywords`).join(' · ')}` : 'Search terms: nothing to action today'
  await sgMail.send({ to, from, subject: subject.slice(0, 200), html })
}

// ─── Bid strategy milestone: a Google Ads campaign reached 30 or 50 confirmed sales or leads in 30 days ───
export type ConversionMilestone = {
  site: string; account: string; campaign_id: string; campaign: string; threshold: number
  confirmed: number; google_conv: number; kind: string; advice: string
}

export async function sendConversionMilestoneEmail(link: string, due: ConversionMilestone[]): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('SENDGRID_API_KEY not set')
  const to = process.env.CONVERSION_MILESTONE_EMAIL ?? process.env.SEARCH_TERMS_DIGEST_EMAIL ?? 'lenny@trgdigital.co.uk'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const rows = due.map(m => `
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:14px 16px;margin:0 0 12px">
      <p style="margin:0 0 2px;font-size:12px;color:#6b7280">${esc(m.account)}</p>
      <p style="margin:0 0 6px;font-size:16px;font-weight:700;color:${NEUTRAL_DARK}">${esc(m.campaign)}</p>
      <p style="margin:0 0 8px;font-size:14px;color:#374151"><strong>${m.confirmed} confirmed ${esc(m.kind)}</strong> in the last 30 days (milestone ${m.threshold}). Google Ads counted ${m.google_conv}.</p>
      <p style="margin:0;font-size:14px;color:#15803d;font-weight:600">${esc(m.advice)}</p>
    </div>`).join('')
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">Time to change a bid strategy</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 16px">
      ${due.length === 1 ? 'A Google Ads campaign has' : `${due.length} Google Ads campaigns have`} enough confirmed sales or leads for smart bidding.
      Change it in Google Ads › Campaign › Settings › Bidding. If Google&apos;s own count is much lower, check the campaign&apos;s primary conversion actions first.
      Progress for every campaign is in <a href="${esc(link)}" style="color:#7B3FBF">Funnel Insights › Ads</a>.
    </p>
    ${rows}
    ${emailFooter()}
  `)
  const subject = due.length === 1
    ? `${due[0].campaign}: ${due[0].confirmed} ${due[0].kind} in 30 days, ready for ${due[0].threshold >= 50 ? 'a target' : 'Maximise conversions'}`
    : `${due.length} campaigns ready for a new bid strategy`
  await sgMail.send({ to, from, subject: subject.slice(0, 200), html })
}

// ─── Reminders from Funnel Insights › CRO ideas, emailed when due (cron /reminders) ───
export type ReminderPosition = { position: string; label: string; clicks: number; mobile: number; desktop: number; ad: number; not_ad: number }
export type DueReminder = {
  id: number; site: string; kind: string; title: string; body: string | null; link: string | null; due_at: string
  data?: { days?: number; total?: number; positions?: ReminderPosition[]; note?: string | null; error?: string }
}

export async function sendReminderEmail(r: DueReminder, links: { cro: string; changes: string }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('SENDGRID_API_KEY not set')
  const to = process.env.REMINDER_EMAIL ?? process.env.CONVERSION_MILESTONE_EMAIL ?? process.env.SEARCH_TERMS_DIGEST_EMAIL ?? 'lenny@trgdigital.co.uk'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const td = 'padding:8px 10px;border-bottom:1px solid #e5e7eb;font-size:14px;color:#374151'
  let data = ''
  if (r.kind === 'cta_test') {
    const d = r.data || {}
    const pos = d.positions || []
    data = d.error ? `<p style="color:#b45309;font-size:14px">Button click data could not be read: ${esc(d.error)}</p>`
      : !pos.length ? `<p style="color:#6b7280;font-size:14px">${esc(d.note || 'No position data yet')} (${d.total ?? 0} Add to basket clicks in the last ${d.days ?? 14} days).</p>`
      : `<p style="color:${NEUTRAL_DARK};font-size:15px;font-weight:700;margin:16px 0 6px">Add to basket clicks by button, last ${d.days ?? 14} days</p>
         <table style="border-collapse:collapse;width:100%">
           <tr><th align="left" style="${td};font-weight:700">Button</th><th align="right" style="${td};font-weight:700">Clicks</th><th align="right" style="${td};font-weight:700">Phone</th><th align="right" style="${td};font-weight:700">Computer</th><th align="right" style="${td};font-weight:700">From ads</th></tr>
           ${pos.map(p => `<tr><td style="${td}">${esc(p.label)}</td><td align="right" style="${td};font-weight:700">${p.clicks}</td><td align="right" style="${td}">${p.mobile}</td><td align="right" style="${td}">${p.desktop}</td><td align="right" style="${td}">${p.ad}</td></tr>`).join('')}
         </table>`
  }
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 8px">${esc(r.title)}</p>
    ${r.body ? `<p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 12px;white-space:pre-wrap">${esc(r.body)}</p>` : ''}
    ${data}
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:16px 0 0">
      ${r.link ? `<a href="${esc(r.link)}" style="color:#7B3FBF">Open the link</a> · ` : ''}<a href="${esc(links.cro)}" style="color:#7B3FBF">CRO ideas</a> · <a href="${esc(links.changes)}" style="color:#7B3FBF">Campaign changes</a>
    </p>
    ${emailFooter()}
  `)
  await sgMail.send({ to, from, subject: `Reminder: ${r.title}`.slice(0, 200), html })
}



// ─── Nightly content routine confirmation, to the platform owner ─────────────────
// Sent once at the end of the nightly blog and collection routines (POST /routine/content/notify) with the drafts
// created in the last day, so Len can keep track. A night that created nothing says so loudly, because the quiet
// failure is the one that goes unnoticed. If no email arrives at all, the routine itself did not run to the end.
export async function sendContentDraftsEmail(opts: {
  kind: 'blog' | 'collections' | 'scenarios'
  items: Array<{ title: string; slug: string; primary_keyword: string | null; created_at: Date | string }>
  report: string
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping content drafts email'); return }

  const to   = process.env.CONTENT_REPORT_EMAIL ?? 'lenny@trgdigital.co.uk'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (s: any) => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const label = opts.kind === 'blog' ? 'blog post' : opts.kind === 'scenarios' ? 'scenario page' : 'collection page'
  const n = opts.items.length
  const link = `${siteUrl()}/platform/blog`
  const rows = opts.items.map(i => `
    <tr>
      <td style="padding:8px 0;border-top:1px solid #f3f4f6;font-size:13px;color:#374151">
        <strong style="color:${NEUTRAL_DARK}">${esc(i.title)}</strong><br>
        <span style="color:#6b7280">${esc(opts.kind === 'blog' ? '/blog/' : opts.kind === 'scenarios' ? '/scenarios/' : '/collection/')}${esc(i.slug)}${i.primary_keyword ? ` &middot; ${esc(i.primary_keyword)}` : ''}</span>
      </td>
    </tr>`).join('')
  const report = String(opts.report ?? '').slice(0, 6000)

  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">
      ${n === 0 ? `No ${label}s were created last night` : `${n} ${label}${n === 1 ? '' : 's'} created last night`}
    </p>
    <p style="color:#374151;font-size:13px;line-height:1.6;margin:0 0 14px">
      ${n === 0
        ? 'The routine reported in but saved nothing. Its own report is below, so you can see why.'
        : `They are drafts and are not public. Review and publish them in <a href="${link}" style="color:${PURPLE_DARK}">the platform blog area</a>${opts.kind === 'collections' ? ' (Collections tab)' : opts.kind === 'scenarios' ? ' (Scenarios tab)' : ''}.`}
    </p>
    ${n ? `<table style="width:100%;border-collapse:collapse;margin:0 0 16px">${rows}</table>` : ''}
    ${report ? `<p style="color:${NEUTRAL_DARK};font-size:13px;font-weight:700;margin:0 0 6px">The routine's report</p>
    <div style="white-space:pre-wrap;border:1px solid #e5e7eb;border-radius:8px;padding:12px 14px;font-size:12px;line-height:1.55;color:#374151">${esc(report)}</div>` : ''}
    ${emailFooter()}
  `)

  await sgMail.send({
    to, from,
    subject: n === 0
      ? `Nightly ${label}s: nothing created (needs a look)`
      : `Nightly ${label}s: ${n} draft${n === 1 ? '' : 's'} created`,
    html,
    trackingSettings: { clickTracking: { enable: false, enableText: false } },
  })
}


/** A plain reminder to the platform owner (used by the scheduled routines): a subject and a short message, sent through SendGrid. */
export async function sendOwnerReminderEmail(opts: { subject: string; message: string }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping owner reminder email'); return }
  const to   = process.env.CONTENT_REPORT_EMAIL ?? 'lenny@trgdigital.co.uk'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (x: any) => String(x ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 10px">${esc(opts.subject)}</p>
    <div style="white-space:pre-wrap;font-size:13px;line-height:1.6;color:#374151">${esc(String(opts.message ?? '').slice(0, 12000))}</div>
    ${emailFooter()}
  `)
  await sgMail.send({ to, from, subject: opts.subject.slice(0, 150), html, trackingSettings: { clickTracking: { enable: false, enableText: false } } })
}


// ─── "This is me" resident profiles ────────────────────────────────────────────
function residentFrom(name: string) {
  const fromEmail = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  return { email: fromEmail, name }
}
const escResident = (s: any) => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c] as string))
const residentButton = (href: string, label: string) => `
  <div style="text-align:center;margin:0 0 28px">
    <a href="${href}" style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">${escResident(label)}</a>
  </div>
  <p style="color:#9ca3af;font-size:12px;margin:0 0 8px">If the button does not work, copy and paste this link into your browser:<br><span style="color:${PURPLE}">${escResident(href)}</span></p>`

/** The person-led layout for emails to families: the organisation logo, the administrator's picture and name, then the message, sent "<Name> via CareStream".
 *  Families are not users of any account, so the logo is looked up by the tenant (not by the recipient). Returns null when the sender cannot be resolved,
 *  and the caller keeps the plain layout. */
async function residentPersonMessage(o: { tenantId?: string | null; actorUserId?: string | null; headline: (adminName: string) => string; intro: string; bodyHtml: string; button: { label: string; href: string }; footerNote: (admin: PersonAdmin) => string }) {
  const admin = await resolveActor(o.actorUserId)
  if (!admin) return null
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const headline = o.headline(admin.name)
  let html = personLedEmail({ admin, headline, intro: o.intro, bodyHtml: o.bodyHtml, button: o.button, footerNote: o.footerNote(admin), logoUrl: LOGO_URL })
  html = applyOrgLogo(html, o.tenantId ? await orgLogoForTenant(o.tenantId).catch(() => null) : null)
  html = applyBrandAccent(html, o.tenantId ? await brandColourForTenant(o.tenantId).catch(() => null) : null)   // the button takes the organisation's colour
  return { html, headline, from: personSender(admin, from) }
}

/** To a friend or family member: a private link to a short form about the resident. Throws on a send failure so the caller can say so. */
export async function sendResidentFamilyInviteEmail(opts: {
  to: string; inviteeName: string; residentName: string; homeName: string; senderName: string; link: string; days: number; tenantId?: string | null; senderUserId?: string | null
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping resident family invite'); return }
  const first = (opts.inviteeName || '').trim().split(' ')[0] || 'there'
  const para = (t: string, last = false) => `<p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 ${last ? 0 : 14}px">${t}</p>`
  const how = `The form takes about five minutes. It asks the kind of things that help the team care for ${escResident(opts.residentName)} as the person they are: favourite things, routines, what helps when they are worried, the people who matter to them. Answer as many or as few as you like, and you can add photos, a short video message or a voice note too.`
  const privacy = `Your answers go to the manager at ${escResident(opts.homeName)}, who reads them first. They are only shared with the care team once the manager has approved them. Please do not include medical details or anything private you would not want the team to know.`
  const person = await residentPersonMessage({
    tenantId: opts.tenantId, actorUserId: opts.senderUserId,
    headline: n => `${n} would love your help getting to know ${opts.residentName}`,
    intro: `Hello ${first}. ${opts.homeName} would like to get to know ${opts.residentName} a little better, and you can help.`,
    bodyHtml: para(how) + para(privacy, true),
    button: { label: 'Tell us about ' + opts.residentName, href: opts.link },
    footerNote: a => `You received this because ${a.name} at ${opts.homeName} invited you through CareStream. This link is just for you and stops working after ${opts.days} days. If you were not expecting this email, you can ignore it.`,
  })
  if (person) {
    await sgMail.send({ to: opts.to, from: person.from, subject: person.headline, html: person.html, trackingSettings: { clickTracking: { enable: false, enableText: false } } })
    return
  }
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hello ${escResident(first)},</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px">
      ${escResident(opts.senderName)} at <strong>${escResident(opts.homeName)}</strong> would love your help getting to know <strong>${escResident(opts.residentName)}</strong> a little better.
    </p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px">${how}</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 22px">${privacy}</p>
    ${residentButton(opts.link, 'Tell us about ' + opts.residentName)}
    <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0">This link is just for you and stops working after ${opts.days} days. If you were not expecting this email, you can ignore it.</p>
    ${emailFooter(opts.homeName)}
  `)
  await sgMail.send({ to: opts.to, from: residentFrom('CareStream'), subject: `Help us get to know ${opts.residentName}`, html, trackingSettings: { clickTracking: { enable: false, enableText: false } } })
}

/** The button on the "someone has replied" email. With no voice notes it reads exactly as it always has. */
export function submissionButtonLabel(n: { answers: number; photos: number; videos: number; voices: number }): string {
  const files = n.photos + n.videos + n.voices
  if (files === 0) return 'Review the answers'
  if (n.answers > 0) return 'Review the answers and files'
  if (n.voices > 0) return n.photos + n.videos === 0 ? 'Review the voice notes' : 'Review the photos, videos and voice notes'
  return n.videos > 0 && n.photos === 0 ? 'Review the video messages' : 'Review the photos and videos'
}

/** To the admin who invited a family member: they have replied, answers are waiting for approval. */
export async function sendResidentFamilySubmissionEmail(opts: {
  to: string; adminName: string; homeName: string; residentName: string; contributorName: string; relationship: string; count: number; photoCount?: number; videoCount?: number; voiceCount?: number; link: string
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping resident submission email'); return }
  const first = (opts.adminName || '').trim().split(' ')[0] || 'there'
  const photos = opts.photoCount ?? 0
  const videos = opts.videoCount ?? 0
  const voices = opts.voiceCount ?? 0
  const added = [opts.count > 0 ? `${opts.count} ${opts.count === 1 ? 'answer' : 'answers'}` : '', photos > 0 ? `${photos} ${photos === 1 ? 'photo' : 'photos'}` : '', videos > 0 ? `${videos} ${videos === 1 ? 'video message' : 'video messages'}` : '', voices > 0 ? `${voices} ${voices === 1 ? 'voice note' : 'voice notes'}` : ''].filter(Boolean).join(' and ')
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${escResident(first)},</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px">
      <strong>${escResident(opts.contributorName)}</strong> (${escResident(opts.relationship)}) has added ${added} about <strong>${escResident(opts.residentName)}</strong>.
      They are waiting for you to read and approve. Staff cannot see them until you do.
    </p>
    ${residentButton(opts.link, submissionButtonLabel({ answers: opts.count, photos, videos, voices }))}
    ${emailFooter(opts.homeName)}
  `)
  await sgMail.send({ to: opts.to, from: residentFrom('CareStream'), subject: `${opts.contributorName} has added to ${opts.residentName}'s profile`, html, trackingSettings: { clickTracking: { enable: false, enableText: false } } })
}

/** A friendly, plain reminder to a family contact with a fresh private link and a one click stop link. Throws on a send failure so the caller can retry later. */
export async function sendResidentFamilyReminderEmail(opts: {
  to: string; inviteeName: string; residentName: string; homeName: string; link: string; stopLink: string; days: number; tenantId?: string | null; senderUserId?: string | null
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping family reminder'); return }
  const c = reminderCopy({ residentName: opts.residentName, homeName: opts.homeName, days: opts.days })
  const first = (opts.inviteeName || '').trim().split(' ')[0] || 'there'
  const stop = `<p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0">${escResident(c.stopLead)} <a href="${escResident(opts.stopLink)}" style="color:${PURPLE_DARK}">${escResident(c.stop)}</a></p>`
  const person = await residentPersonMessage({
    tenantId: opts.tenantId, actorUserId: opts.senderUserId,
    headline: () => c.subject,
    intro: `Hello ${first}. ${c.intro}`,
    bodyHtml: `<p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 14px">${escResident(c.review)}</p>` + stop,
    button: { label: c.button, href: opts.link },
    footerNote: a => `You received this because ${a.name} at ${opts.homeName} invited you through CareStream. ${c.expiry}`,
  })
  if (person) {
    await sgMail.send({ to: opts.to, from: person.from, subject: c.subject, html: person.html, trackingSettings: { clickTracking: { enable: false, enableText: false } } })
    return
  }
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hello ${escResident(first)},</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px">${escResident(c.intro)}</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 22px">${escResident(c.review)}</p>
    ${residentButton(opts.link, c.button)}
    <p style="color:#6b7280;font-size:13px;line-height:1.6;margin:0 0 16px">${escResident(c.expiry)}</p>
    ${stop}
    ${emailFooter(opts.homeName)}
  `)
  await sgMail.send({ to: opts.to, from: residentFrom('CareStream'), subject: c.subject, html, trackingSettings: { clickTracking: { enable: false, enableText: false } } })
}

/** To the admins who hold the resident archive permission: someone has died or moved on and the archive needs actioning. */
export async function sendResidentArchiveTaskEmail(opts: {
  to: string[]; homeName: string; residentName: string; status: 'deceased' | 'left'; statusDate: string; retentionUntil: string; link: string
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping resident archive email'); return }
  if (!opts.to.length) return
  const what = opts.status === 'deceased' ? 'has died' : 'has moved on'
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 12px">An archive needs your attention</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px">
      <strong>${escResident(opts.residentName)}</strong> ${what} (${escResident(opts.statusDate)}). Their "This is me" profile has been taken out of the hub and the assistant, and any family links have been cancelled.
    </p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 8px">Please action the archive in the Knowledge base, under Residents, then Archived:</p>
    <ul style="color:#374151;font-size:14px;line-height:1.7;margin:0 0 18px;padding-left:20px">
      <li>Confirm the archive and whether a memory book was shared with the family</li>
      <li>Remove the family email addresses once they are no longer needed</li>
      <li>Keep a copy if the home needs one (the profile is kept until ${escResident(opts.retentionUntil)}, seven years from archiving, then it should be deleted)</li>
    </ul>
    ${residentButton(opts.link, 'Open the archive')}
    ${emailFooter(opts.homeName)}
  `)
  await sgMail.send({ to: opts.to, from: residentFrom('CareStream'), subject: `Archive needed: ${opts.residentName}`, html, trackingSettings: { clickTracking: { enable: false, enableText: false } } })
}

/** To the archive admins: retention dates that are near or have passed. */
export async function sendResidentRetentionEmail(opts: {
  to: string[]; homeName: string; link: string
  items: Array<{ name: string; retentionUntil: string; overdue: boolean }>
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping resident retention email'); return }
  if (!opts.to.length || !opts.items.length) return
  const rows = opts.items.map(i => `<li style="margin:0 0 6px"><strong>${escResident(i.name)}</strong>: ${i.overdue ? 'retention ended' : 'retention ends'} ${escResident(i.retentionUntil)}</li>`).join('')
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 12px">Archived resident profiles to review</p>
    <p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 12px">These archived profiles have reached, or are close to, the end of their retention period. Please delete them if they are no longer needed, or extend the date.</p>
    <ul style="color:#374151;font-size:14px;line-height:1.7;margin:0 0 20px;padding-left:20px">${rows}</ul>
    ${residentButton(opts.link, 'Open the archive')}
    ${emailFooter(opts.homeName)}
  `)
  await sgMail.send({ to: opts.to, from: residentFrom('CareStream'), subject: `Archived profiles to review (${opts.items.length})`, html, trackingSettings: { clickTracking: { enable: false, enableText: false } } })
}


/** Platform owner diagnostic: send a plain test email and report exactly what SendGrid answered (status and message id), plus the From address
 *  actually in use. A 202 means SendGrid accepted it for delivery; it does not mean the recipient's mail system accepted it. */
export async function sendEmailDeliveryTest(to: string): Promise<{ status: number; message_id: string | null; from: string; to: string }> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('SENDGRID_API_KEY is not set on this server.')
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 12px">This is a delivery test from CareStream.</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 12px">
      You are seeing it because someone asked us to check that email reaches <strong>${escHtml(to)}</strong>. There is nothing for you to do.
      It was sent from <strong>${escHtml(from)}</strong>.
    </p>
    ${emailFooter()}
  `)
  const [resp] = await sgMail.send({ to, from, subject: 'CareStream delivery test', html, trackingSettings: { clickTracking: { enable: false, enableText: false } } })
  return { status: resp.statusCode, message_id: (resp.headers?.['x-message-id'] as string) ?? null, from, to }
}


// ─── Staff incentives ──────────────────────────────────────────────────────────
/** A short plain notification about incentives (an incentive waiting for approval, approved or rejected). One button, no tracking. */
export type EmailBlock = { h: string } | { p: string } | { list: Array<string | { text: string; note?: string }> }

function renderBlocks(body: string | EmailBlock[]): string {
  const blocks: EmailBlock[] = typeof body === 'string' ? [{ p: body }] : body
  return blocks.map(b => {
    if ('h' in b) return `<p style="color:${NEUTRAL_DARK};font-size:13px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;margin:22px 0 8px">${escResident(b.h)}</p>`
    if ('p' in b) return `<p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 16px">${escResident(b.p)}</p>`
    const items = b.list.map(i => {
      const text = typeof i === 'string' ? i : i.text
      const note = typeof i === 'string' ? '' : i.note
      return `<tr><td style="padding:10px 14px;border-bottom:1px solid #f1f1f4;color:#374151;font-size:15px;line-height:1.5">${escResident(text)}</td>${note ? `<td style="padding:10px 14px;border-bottom:1px solid #f1f1f4;color:${PURPLE_DARK};font-size:14px;font-weight:700;text-align:right;white-space:nowrap;vertical-align:top">${escResident(note)}</td>` : ''}</tr>`
    }).join('')
    return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #f1f1f4;border-radius:8px;border-collapse:separate;margin:0 0 16px">${items}</table>`
  }).join('')
}

export async function sendIncentiveEmail(opts: { to: string[]; subject: string; heading: string; body: string | EmailBlock[]; buttonLabel: string; link: string; orgName: string }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping incentive email'); return }
  const to = Array.from(new Set(opts.to.filter(Boolean)))
  if (!to.length) return
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:20px;font-weight:700;margin:0 0 16px">${escResident(opts.heading)}</p>
    ${renderBlocks(opts.body)}
    <div style="text-align:center;margin:26px 0 8px">
      <a href="${opts.link}" style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">${escResident(opts.buttonLabel)}</a>
    </div>
    ${emailFooter(opts.orgName)}
  `)
  await sgMail.send({ to, from, subject: opts.subject, html, trackingSettings: { clickTracking: { enable: false, enableText: false } } })
}

// ─── Staff birthdays (workforce compliance) ───────────────────────────────────
// THE APPROVED BIRTHDAY EMAIL (Len, 24 Nov 2026). This is the only version: person-led, shown as sent by the account's main administrator
// (picture, name, role, home), "<Name> via CareStream", a celebration banner, a warm message that never mentions age, and the hub button.
// There is no other layout: with no administrator to show, nothing is sent (the caller skips and logs it).
export async function sendStaffBirthdayEmail(opts: { to: string; name: string; orgName: string; actorUserId?: string | null; subjectPrefix?: string }): Promise<boolean> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return false
  const admin = await resolveActor(opts.actorUserId)
  if (!admin) return false
  const from = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const first = escHtml(opts.name.split(' ')[0] ?? opts.name)
  const org = escHtml(opts.orgName)
  const subject = `${opts.subjectPrefix ?? ''}Happy birthday, ${opts.name.split(' ')[0] ?? opts.name} \u{1F382}`
  // A celebration banner: table based and inline styled so it holds in Outlook and Gmail. The emoji are decoration only; the words carry it.
  const banner = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 20px"><tr>
      <td align="center" bgcolor="#F6EDFA" style="background:#F6EDFA;border-radius:14px;padding:26px 16px;border:1px solid #E7D3F1">
        <div style="font-size:30px;line-height:36px;letter-spacing:6px;margin:0 0 6px" aria-hidden="true">&#127880; &#127874; &#127881;</div>
        <div style="font-family:Inter,Arial,Helvetica,sans-serif;font-size:34px;line-height:40px;font-weight:800;color:${PURPLE_DARK};margin:0">Happy birthday, ${first}!</div>
        <div style="font-family:Inter,Arial,Helvetica,sans-serif;font-size:15px;line-height:22px;color:${NEUTRAL_MID};margin:8px 0 0">Today is all about you.</div>
        <div style="font-size:22px;line-height:28px;letter-spacing:8px;margin:10px 0 0" aria-hidden="true">&#127882; &#10024; &#127880; &#10024; &#127882;</div>
      </td></tr></table>`
  const message = `<p style="color:#374151;font-size:15px;line-height:1.7;margin:0 0 12px">Everyone at ${org} is wishing you a wonderful birthday. Thank you for everything you do for the people we support. You make a real difference, every single day.</p>` +
    `<p style="color:#374151;font-size:15px;line-height:1.7;margin:0">We hope you get a little time to celebrate, and a slice of cake.</p>`
  const html = personLedEmail({
    admin, headline: `${admin.name} wishes you a very happy birthday`,
    bodyHtml: banner + message,
    button: { label: 'Open my hub', href: hubLink('/chat') },
    footerNote: personFooterNote(admin, 'sent you birthday wishes'), logoUrl: LOGO_URL,
  })
  await sgMail.send({ to: opts.to, from: personSender(admin, from), subject, html })
  return true
}

// ─── Shared tablet PIN ────────────────────────────────────────────────────────
// Person-led like the other staff emails: it shows the administrator who sent it (picture, name, role, home) and is sent "<Name> via CareStream".
// With no acting administrator it falls back to the company-branded layout. The PIN is never in the subject or the headline.
export async function sendStaffPinEmail(opts: { to: string; name: string; orgName: string; pin: string; kind: 'new' | 'resend' | 'regenerated'; actorUserId?: string | null }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) return
  const from = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const first = escHtml(opts.name.split(' ')[0] ?? opts.name)
  const pinBlock = `<p style="font-size:38px;font-weight:700;letter-spacing:12px;color:${PURPLE_DARK};margin:0 0 14px;text-align:center">${escHtml(opts.pin)}</p>`
  const how = `<p style="color:#374151;font-size:15px;line-height:1.6;margin:0 0 10px">On a shared tablet, tap <strong>Who's using it?</strong>, choose your name and enter this PIN to open your own training, actions and records.</p>` +
    `<p style="color:#666;font-size:13px;line-height:1.6;margin:0">Keep it to yourself: anything done after you enter it is recorded as you. If you think someone else knows it, ask your manager for a new one.</p>`
  const lead = {
    new:         `${escHtml(opts.orgName)} uses shared tablets, and you now have a personal PIN to use yours on them:`,
    resend:      'Here is your tablet PIN again:',
    regenerated: 'Your tablet PIN has been changed. Your new PIN is:',
  }[opts.kind]
  const action = { new: 'has set up your tablet PIN', resend: 'has sent you your tablet PIN again', regenerated: 'has given you a new tablet PIN' }[opts.kind]

  const admin = await resolveActor(opts.actorUserId)
  if (admin) {
    const html = personLedEmail({
      admin, headline: `${admin.name} ${action}`, intro: lead,
      bodyHtml: pinBlock + how,
      button: { label: 'Open my hub', href: hubLink('/chat') },
      footerNote: personFooterNote(admin, action.replace(/^has /, '')), logoUrl: LOGO_URL,
    })
    const r: any = await sgMail.send({ to: opts.to, from: personSender(admin, from), subject: `${admin.name} ${action}`, html })
    console.log(`[pin-email] queued ${opts.kind} status=${r?.[0]?.statusCode} id=${r?.[0]?.headers?.['x-message-id'] ?? 'none'} to=${opts.to.replace(/^(.).*(@.*)$/, '$1***$2')}`)
    return
  }
  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${first},</p>
    <p style="color:${NEUTRAL_DARK};font-size:15px;line-height:1.6;margin:0 0 16px">${lead}</p>
    ${pinBlock}${how}
    ${hubButton(hubLink('/chat'), 'Open my hub')}
    ${emailFooter(opts.orgName)}
  `)
  await sgMail.send({ to: opts.to, from: { email: from, name: opts.orgName }, subject: `Your ${opts.orgName} tablet PIN`, html })
}

/** An administrator's notification to a member of staff: the person led layout, the title and message in the card, and a button to read it in the hub. */
/** Holiday emails, in the person led layout: from the approver (or, for a request, from the person asking), the organisation logo, the days and the total.
 *  kind: requested (to an approver), approved, rejected, edited, removed (to the person). Throws on a send failure so the caller can record it. */
export async function sendHolidayEmail(opts: { to: string; name: string; orgName: string; actorUserId?: string | null } & HolidayEmailInput): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const from = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const first = escHtml(opts.name.split(' ')[0] ?? opts.name)
  const btn = holidayButton(opts.kind)
  const link = hubLink(btn.path)
  const card = holidayCardHtml(opts)
  const subject = holidaySubject(opts)
  const admin = await resolveActor(opts.actorUserId)
  if (admin) {
    const did = opts.kind === 'requested' ? 'asked for holiday' : opts.kind === 'approved' ? 'approved your holiday' : opts.kind === 'edited' ? 'changed your holiday' : opts.kind === 'removed' ? 'removed your holiday' : 'not approved your holiday'
    const html = personLedEmail({
      admin, headline: holidayHeadline(opts), intro: holidayIntro(opts), bodyHtml: card, button: { label: btn.label, href: link },
      footerNote: personFooterNote(admin, did), logoUrl: LOGO_URL,
    })
    await sgMail.send({ to: opts.to, from: personSender(admin, from), subject, html })
    return
  }
  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${first},</p>
    <p style="color:${NEUTRAL_DARK};font-size:15px;line-height:1.6;margin:0 0 16px">${escHtml(holidayHeadline(opts))}. ${escHtml(holidayIntro(opts))}</p>
    ${card}
    ${hubButton(link, btn.label)}
    ${emailFooter(opts.orgName)}
  `)
  await sgMail.send({ to: opts.to, from: { email: from, name: opts.orgName }, subject, html })
}

/** A document (for example an approved letter) emailed to one member of staff as a PDF attachment, from the administrator who shared it, in the person led layout with the organisation logo. */
export async function sendStaffDocumentEmail(opts: { to: string; name: string; orgName: string; actorUserId?: string | null; subject: string; intro: string; attachmentName: string; pdf: Buffer; noun?: string }): Promise<void> {
  const noun = opts.noun ?? 'letter'   // 'letter' for staff letters; 'report' when a governance report is emailed to the administrators
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const from = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const first = escHtml(opts.name.split(' ')[0] ?? opts.name)
  const attachment = [{ content: opts.pdf.toString('base64'), filename: opts.attachmentName, type: 'application/pdf', disposition: 'attachment' }]
  const admin = await resolveActor(opts.actorUserId)
  if (admin) {
    const html = personLedEmail({
      admin, headline: `${admin.name} has sent you a ${noun}`, intro: opts.intro,
      bodyHtml: `<p style="color:#374151;font-size:15px;line-height:1.6;margin:0">The ${noun} is attached to this email as a PDF.${noun === 'letter' ? ' Please keep it with your records.' : ''}</p>`,
      button: { label: 'Open my hub', href: hubLink('/chat') },
      footerNote: personFooterNote(admin, `sent you a ${noun}`), logoUrl: LOGO_URL,
    })
    await sgMail.send({ to: opts.to, from: personSender(admin, from), subject: opts.subject, html, attachments: attachment as any })
    return
  }
  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${first},</p>
    <p style="color:${NEUTRAL_DARK};font-size:15px;line-height:1.6;margin:0 0 16px">${escHtml(opts.intro)} The ${noun} is attached as a PDF.</p>
    ${emailFooter(opts.orgName)}
  `)
  await sgMail.send({ to: opts.to, from: { email: from, name: opts.orgName }, subject: opts.subject, html, attachments: attachment as any })
}

export async function sendStaffNotificationEmail(opts: {
  to: string; name: string; orgName: string; title: string; body: string; notificationId: string; actorUserId?: string | null; kind?: 'new' | 'reminder'; attachments?: number; designedHtml?: string
}): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) throw new Error('Email is not configured')
  const kind = opts.kind ?? 'new'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? `noreply@${INBOUND_DOMAIN}`
  const first = escHtml(opts.name.split(' ')[0] ?? opts.name)
  const card = opts.designedHtml ?? notificationCardHtml(opts.title, opts.body, opts.attachments ?? 0)   // a designed newsletter replaces the plain card
  const admin = await resolveActor(opts.actorUserId)
  const link = hubLink(`/my-notifications/${encodeURIComponent(opts.notificationId)}`)
  if (admin) {
    const html = personLedEmail({
      admin, headline: notificationHeadline(admin.name, kind), intro: kind === 'reminder' ? 'You have not read it yet. It is waiting in your hub.' : 'Here is what they wrote. You can read it and mark it as read in your hub.',
      bodyHtml: card, button: { label: 'Read it in my hub', href: link },
      footerNote: personFooterNote(admin, 'sent you a notification'), logoUrl: LOGO_URL,
    })
    await sgMail.send({ to: opts.to, from: personSender(admin, from), subject: notificationSubject(admin.name, opts.title, kind), html })
    return
  }
  const html = staffWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:15px;margin:0 0 16px">Hi ${first},</p>
    <p style="color:${NEUTRAL_DARK};font-size:15px;line-height:1.6;margin:0 0 16px">${escHtml(opts.orgName)} has sent you a notification.</p>
    ${card}
    ${hubButton(link, 'Read it in my hub')}
    ${emailFooter(opts.orgName)}
  `)
  await sgMail.send({ to: opts.to, from: { email: from, name: opts.orgName }, subject: notificationSubject(opts.orgName, opts.title, kind), html })
}


/** To the platform owner: the weekly data sources check found something that changed, failed or needs a person to look. One email per run, never sent when all is quiet. */
export async function sendDataSourcesEmail(opts: { subject: string; lines: string[] }): Promise<void> {
  ensureInitialised()
  if (!process.env.SENDGRID_API_KEY) { console.warn('[email] SENDGRID_API_KEY not set, skipping data sources email'); return }
  const to   = process.env.DATA_SOURCES_NOTIFY_EMAIL ?? process.env.PLATFORM_NOTIFY_EMAIL ?? 'lenny@trgdigital.co.uk'
  const from = process.env.SENDGRID_FROM_ADDRESS ?? process.env.SENDGRID_FROM_EMAIL ?? `noreply@${INBOUND_DOMAIN}`
  const esc  = (x: any) => String(x ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c] as string))
  const html = emailWrapper(`
    <p style="color:${NEUTRAL_DARK};font-size:16px;font-weight:700;margin:0 0 6px">Reference figures to look at</p>
    <p style="color:#374151;font-size:14px;line-height:1.6;margin:0 0 14px">The weekly check of the figures that Ask CareStream uses found ${opts.lines.length === 1 ? 'one thing' : `${opts.lines.length} things`}. A figure that could not be read, or looked wrong, was not used: the last good figure is still held.</p>
    <ul style="color:${NEUTRAL_DARK};font-size:14px;line-height:1.6;margin:0 0 18px;padding-left:20px">${opts.lines.map(l => `<li style="margin-bottom:8px">${esc(l)}</li>`).join('')}</ul>
    <div style="text-align:center;margin:0 0 24px"><a href="${WEB_URL}/platform/data-sources" style="display:inline-block;padding:14px 32px;background:${PURPLE};color:#ffffff;font-size:15px;font-weight:600;border-radius:8px;text-decoration:none">Open the data sources</a></div>
    ${emailFooter()}
  `)
  await sgMail.send({ to, from, subject: opts.subject, html })
}
