import 'server-only'
import crypto from 'crypto'
import nodemailer from 'nodemailer'
import { google, gmail_v1 } from 'googleapis'
import { SettingsService } from '@/src/services/settings-service'
import { DatabaseService } from '@/lib/database'
import { assertEmailsAllowedToContact } from '@/lib/do-not-contact'
import {
  formatGmailError,
  getGoogleWorkspaceClients,
  getGoogleWorkspaceEmailStatus,
  GOOGLE_WORKSPACE_SCOPES,
  validateServiceAccountJson,
} from '@/lib/google-auth'

const settingsService = new SettingsService()

const DEFAULT_DISPLAY_NAME = 'Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”'

export interface SendEmailParams {
  to: string
  cc?: string
  bcc?: string
  replyTo?: string
  fromDisplayName?: string
  subject: string
  body?: string
  html?: string
  config?: any
  headers?: Record<string, string>
  forceSmtp?: boolean
  attachments?: {
    filename: string
    content?: any
    path?: string
    cid?: string
    encoding?: string
    contentType?: string
    contentDisposition?: 'inline' | 'attachment'
  }[]
}

let cachedTransporter: nodemailer.Transporter | null = null
let lastConfigKey: string | null = null

let cachedGmailClient: gmail_v1.Gmail | null = null
let cachedGmailKey: string | null = null

export { getGoogleWorkspaceEmailStatus }

export function isGoogleWorkspaceMailConfigured(settingsOverride?: any): boolean {
  return getGoogleWorkspaceEmailStatus(settingsOverride).configured
}

export function hasConfiguredEmailTransport(settingsOverride?: any): boolean {
  if (isGoogleWorkspaceMailConfigured(settingsOverride)) return true
  const dbSettings: any = DatabaseService.getSettings()
  const smtpHost = String(settingsOverride?.smtpHost || dbSettings?.smtpHost || process.env.SMTP_HOST || '').trim()
  const smtpFrom = String(settingsOverride?.smtpFrom || dbSettings?.smtpFrom || process.env.SMTP_FROM || process.env.SMTP_USER || '').trim()
  return Boolean(smtpHost && smtpFrom)
}

export function resolveDefaultSenderEmail(settingsOverride?: any): string {
  const dbSettings: any = DatabaseService.getSettings()
  const candidates = [
    settingsOverride?.gmailMailbox,
    dbSettings?.gmailMailbox,
    settingsOverride?.smtpFrom,
    dbSettings?.smtpFrom,
    settingsOverride?.smtpUser,
    dbSettings?.smtpUser,
  ]
  for (const c of candidates) {
    const val = String(c || '').trim()
    if (val && val.includes('@')) return val
  }
  return 'rodoslovlje@rodoslovlje.hr'
}

async function streamOrBufferToBuffer(input: any): Promise<Buffer> {
  if (!input) return Buffer.alloc(0)
  if (Buffer.isBuffer(input)) return input
  if (typeof input === 'string') return Buffer.from(input, 'utf8')
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = []
    input.on('data', (chunk: any) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)))
    input.on('end', () => resolve(Buffer.concat(chunks)))
    input.on('error', (err: any) => reject(err))
  })
}

function normalizeWorkspaceFromHeader(
  rawFrom: string | undefined,
  targetEmail: string,
  defaultDisplayName?: string
): string {
  const cleanEmail = targetEmail.trim()
  let displayName = (defaultDisplayName || '').trim()

  if (!displayName && rawFrom) {
    const trimmed = String(rawFrom).trim()
    const ltIdx = trimmed.indexOf('<')
    if (ltIdx > 0) {
      displayName = trimmed.slice(0, ltIdx).trim().replace(/^["']|["']$/g, '').trim()
    }
  }

  if (!displayName) {
    displayName = DEFAULT_DISPLAY_NAME
  }

  const safeName = displayName.replace(/"/g, '')
  return `"${safeName}" <${cleanEmail}>`
}

function getCachedGmailClient(options?: {
  rawJsonOverride?: string | null
  targetEmailOverride?: string | null
}): { gmail: gmail_v1.Gmail; targetEmail: string; clientEmail: string } {
  const dbSettings: any = DatabaseService.getSettings()
  const jsonToUse = options?.rawJsonOverride ?? dbSettings?.googleServiceAccountJson
  const targetEmail = String(options?.targetEmailOverride ?? dbSettings?.gmailMailbox ?? '').trim()

  const validation = validateServiceAccountJson(jsonToUse)
  if (!validation.valid || !validation.credentials) {
    throw new Error(validation.error || 'Google Service Account JSON ključ nije konfiguriran u Postavkama.')
  }
  if (!targetEmail || !targetEmail.includes('@')) {
    throw new Error('Adresa Google Workspace računa (gmailMailbox) nije definirana u Postavkama.')
  }

  const creds = validation.credentials
  const normalizedKey = creds.private_key.replace(/\\n/g, '\n')
  const keyHash = crypto.createHash('sha256').update(normalizedKey).digest('hex').slice(0, 16)
  const cacheKey = `${creds.client_email}|${targetEmail.toLowerCase()}|${keyHash}`

  if (!cachedGmailClient || cachedGmailKey !== cacheKey) {
    const auth = new google.auth.JWT({
      email: creds.client_email,
      key: normalizedKey,
      scopes: GOOGLE_WORKSPACE_SCOPES,
      subject: targetEmail,
    })
    cachedGmailClient = google.gmail({ version: 'v1', auth })
    cachedGmailKey = cacheKey
  }

  return {
    gmail: cachedGmailClient,
    targetEmail,
    clientEmail: creds.client_email,
  }
}

export async function verifyGoogleWorkspaceMailConnection(options?: {
  rawJsonOverride?: string | null
  targetEmailOverride?: string | null
}): Promise<{ ok: true; emailAddress: string; messagesTotal: number; clientEmail: string }> {
  let targetEmail = ''
  try {
    const client = getGoogleWorkspaceClients({
      rawJsonOverride: options?.rawJsonOverride,
      targetEmailOverride: options?.targetEmailOverride,
      requireTargetEmail: true,
    })
    targetEmail = client.targetEmail
    const profile = await client.gmail.users.getProfile({ userId: 'me' })
    return {
      ok: true,
      emailAddress: profile.data.emailAddress || targetEmail,
      messagesTotal: profile.data.messagesTotal ?? 0,
      clientEmail: client.serviceAccount.client_email,
    }
  } catch (err: any) {
    cachedGmailClient = null
    cachedGmailKey = null
    throw new Error(formatGmailError(err, targetEmail))
  }
}

export async function sendViaGoogleWorkspaceApi(
  mailOptions: nodemailer.SendMailOptions,
  options?: {
    rawJsonOverride?: string | null
    targetEmailOverride?: string | null
    defaultDisplayName?: string
  }
): Promise<{
  success: true
  messageId: string
  threadId: string | null
  channel: 'google_workspace_api'
  fromEmail: string
}> {
  let targetEmail = ''
  try {
    const { gmail, targetEmail: resolvedEmail } = getCachedGmailClient({
      rawJsonOverride: options?.rawJsonOverride,
      targetEmailOverride: options?.targetEmailOverride,
    })
    targetEmail = resolvedEmail

    const normalizedFrom = normalizeWorkspaceFromHeader(
      typeof mailOptions.from === 'string' ? mailOptions.from : undefined,
      targetEmail,
      options?.defaultDisplayName
    )

    const mailComposer = nodemailer.createTransport({
      streamTransport: true,
      newline: 'windows',
    })

    const composed = await mailComposer.sendMail({
      ...mailOptions,
      from: normalizedFrom,
    })

    const rawBuffer = await streamOrBufferToBuffer((composed as any).message)
    const encodedRaw = rawBuffer
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '')

    const res = await gmail.users.messages.send({
      userId: 'me',
      requestBody: { raw: encodedRaw },
    })

    const messageId = res.data.id || ''
    const threadId = res.data.threadId || null
    console.log('Email sent via Google Workspace API (%s): %s', targetEmail, messageId)
    return {
      success: true,
      messageId,
      threadId,
      channel: 'google_workspace_api',
      fromEmail: targetEmail,
    }
  } catch (err: any) {
    cachedGmailClient = null
    cachedGmailKey = null
    const friendly = formatGmailError(err, targetEmail)
    console.error('Google Workspace Gmail API error:', friendly)
    throw new Error(`Greška pri slanju putem Google Workspace API-ja: ${friendly}`)
  }
}

export async function sendEmail({
  to,
  cc,
  bcc,
  replyTo,
  fromDisplayName,
  subject,
  body,
  html,
  config,
  headers,
  forceSmtp,
  attachments,
}: SendEmailParams) {
  // Stroga poslužiteljska zaštita: članovi s oznakom "Ne kontaktirati" nikada ne smiju primiti e-mail
  assertEmailsAllowedToContact(to, cc, bcc)

  const dbRawSettings: any = DatabaseService.getSettings()
  const settingsFromDb: any = config ? {} : await settingsService.getSettings()

  const workspaceOverride = {
    googleServiceAccountJson:
      config?.googleServiceAccountJson ?? dbRawSettings?.googleServiceAccountJson,
    gmailMailbox: config?.gmailMailbox ?? dbRawSettings?.gmailMailbox,
  }
  const wsStatus = getGoogleWorkspaceEmailStatus(workspaceOverride)

  // 1. Primarni kanal: Google Workspace Gmail API (DKIM potpis domene rodoslovlje.hr)
  if (!forceSmtp && wsStatus.configured) {
    return await sendViaGoogleWorkspaceApi(
      {
        from: `"${(fromDisplayName || DEFAULT_DISPLAY_NAME).replace(/"/g, '')}" <${wsStatus.mailbox}>`,
        to,
        ...(cc ? { cc } : {}),
        ...(bcc ? { bcc } : {}),
        ...(replyTo ? { replyTo } : {}),
        subject,
        text: body,
        html: html || (body ? body.replace(/\n/g, '<br>') : ''),
        ...(headers ? { headers } : {}),
        attachments: attachments || [],
      },
      {
        rawJsonOverride: workspaceOverride.googleServiceAccountJson,
        targetEmailOverride: wsStatus.mailbox,
        defaultDisplayName: fromDisplayName || DEFAULT_DISPLAY_NAME,
      }
    )
  }

  // 2. Rezervni kanal: SMTP (postavke iz baze ili env varijable SMTP_*)
  const host = (config?.smtpHost || settingsFromDb?.smtpHost || dbRawSettings?.smtpHost || process.env.SMTP_HOST || '').trim()
  const port = Number(config?.smtpPort || settingsFromDb?.smtpPort || dbRawSettings?.smtpPort || process.env.SMTP_PORT) || 587
  const user = (config?.smtpUser || settingsFromDb?.smtpUser || dbRawSettings?.smtpUser || process.env.SMTP_USER || '').trim()
  const rawPass = config?.smtpPass || settingsFromDb?.smtpPass || dbRawSettings?.smtpPass || process.env.SMTP_PASS || ''
  let pass = typeof rawPass === 'string' ? rawPass.trim() : String(rawPass || '')
  if (host.includes('gmail') && pass.includes(' ')) {
    pass = pass.replace(/\s+/g, '')
  }
  const envSecure = process.env.SMTP_SECURE === 'true' || process.env.SMTP_SECURE === '1'
  const secure =
    config?.smtpSecure !== undefined
      ? Boolean(config.smtpSecure)
      : settingsFromDb?.smtpSecure !== undefined || dbRawSettings?.smtpSecure !== undefined
        ? Boolean(settingsFromDb?.smtpSecure ?? dbRawSettings?.smtpSecure)
        : envSecure
  const from = (config?.smtpFrom || settingsFromDb?.smtpFrom || dbRawSettings?.smtpFrom || process.env.SMTP_FROM || '').trim()

  if (!host) {
    if (process.env.NODE_ENV !== 'production' || process.env.KARTA_MAIL_LOG_ONLY === '1') {
      const devFrom = from || user || 'rodoslovlje@rodoslovlje.hr'
      console.log('=== [DEV MAIL LOG — nije podešen Google Workspace ni SMTP] ===')
      console.log('FROM:', devFrom)
      console.log('TO:', to, cc ? `CC: ${cc}` : '', bcc ? `BCC: ${bcc}` : '')
      console.log('SUBJECT:', subject)
      console.log('BODY:', (body || '').slice(0, 1500))
      console.log('=============================================================')
      return {
        success: true,
        messageId: `dev-log-${Date.now()}`,
        channel: 'dev_console' as const,
        fromEmail: devFrom,
      }
    }
    console.error('Mail Transport Error: neither Google Workspace nor SMTP host is configured')
    throw new Error(
      'Slanje e-pošte nije konfigurirano. Povežite Google Workspace (Gmail API) ili podesite rezervni SMTP poslužitelj u Postavkama.'
    )
  }

  const configKey = `${host}:${port}:${user}:${pass}:${secure}`

  if (!cachedTransporter || lastConfigKey !== configKey) {
    cachedTransporter = nodemailer.createTransport({
      pool: true,
      maxConnections: 5,
      maxMessages: 100,
      host,
      port,
      secure: secure && port === 465,
      auth: {
        user: user || '',
        pass: pass || '',
      },
      tls: {
        rejectUnauthorized: false,
      },
    })
    lastConfigKey = configKey
  }

  const fromEmail = from || user || 'noreply@rodoslovlje.hr'
  const safeName = (fromDisplayName || DEFAULT_DISPLAY_NAME).replace(/"/g, '')

  try {
    const info = await cachedTransporter.sendMail({
      from: `"${safeName}" <${fromEmail}>`,
      to,
      ...(cc ? { cc } : {}),
      ...(bcc ? { bcc } : {}),
      ...(replyTo ? { replyTo } : {}),
      subject,
      text: body,
      html: html || (body ? body.replace(/\n/g, '<br>') : ''),
      ...(headers ? { headers } : {}),
      attachments: attachments || [],
    })

    console.log('Email sent via SMTP fallback: %s', info.messageId)
    return { success: true, messageId: info.messageId, channel: 'smtp_fallback' as const, fromEmail }
  } catch (error: any) {
    console.error('SMTP error:', error)
    cachedTransporter = null
    lastConfigKey = null
    throw new Error(`Greška pri slanju: ${error.message}`)
  }
}
