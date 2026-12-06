import 'server-only'
import { getGoogleWorkspaceClients } from '@/lib/google-auth'
import { db, markSentItemInvalidEmail, normalizeEmail } from './db'
import type { SentRegistryItem } from './types'

export interface BounceScanResult {
  scannedMessages: number
  matchedCount: number
  markedItems: Array<{
    sentId: number
    email: string
    companyName: string
    reason: string
  }>
}

function decodeBase64Url(input: string): string {
  try {
    return Buffer.from(input.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')
  } catch {
    return ''
  }
}

function extractBodyTextFromPayload(payload: any): string {
  if (!payload) return ''
  const parts: string[] = []
  if (payload.body?.data) {
    parts.push(decodeBase64Url(payload.body.data))
  }
  if (Array.isArray(payload.parts)) {
    for (const part of payload.parts) {
      const mime = String(part?.mimeType || '').toLowerCase()
      if (mime.includes('text/') || mime.includes('message/delivery-status') || mime.includes('multipart/')) {
        parts.push(extractBodyTextFromPayload(part))
      }
    }
  }
  return parts.join('\n')
}

function extractBouncedAddresses(text: string): string[] {
  const found = new Set<string>()
  const headerMatches = text.matchAll(
    /(?:Final-Recipient|Original-Recipient|X-Failed-Recipients)\s*:\s*(?:rfc822\s*;\s*)?([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})/gi
  )
  for (const m of headerMatches) {
    if (m[1]) found.add(normalizeEmail(m[1]))
  }

  const bodyPatterns = [
    /address\s+not\s+found[\s\S]{0,180}?([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})/gi,
    /wasn't\s+delivered\s+to\s+([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})/gi,
    /could\s+not\s+be\s+delivered\s+to[\s:]*([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})/gi,
    /recipient\s+address\s+rejected[\s\S]{0,120}?([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})/gi,
    /<([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12})>/gi,
  ]
  for (const rx of bodyPatterns) {
    for (const m of text.matchAll(rx)) {
      if (m[1]) found.add(normalizeEmail(m[1]))
    }
  }
  return Array.from(found).filter(
    (em) => em && !em.includes('mailer-daemon') && !em.includes('postmaster') && !em.includes('rodoslovlje.hr')
  )
}

/**
 * Skenira Gmail sandučić (posljednjih 30 dana) za obavijestima o neisporučenim porukama (bounce)
 * i automatski ih označava kao neispravne u sent_registry i leads tablicama.
 */
export async function scanGmailBouncesForDonations(): Promise<BounceScanResult> {
  const { gmail } = getGoogleWorkspaceClients({ requireTargetEmail: true })

  const listRes = await gmail.users.messages.list({
    userId: 'me',
    q: 'from:(mailer-daemon OR postmaster OR "Mail Delivery Subsystem") newer_than:30d',
    maxResults: 50,
  })

  const messages = listRes.data.messages || []
  const activeSent = db
    .prepare("SELECT * FROM sent_registry WHERE is_invalid_email = 0 AND status != 'donor'")
    .all() as SentRegistryItem[]

  const sentByEmail = new Map<string, SentRegistryItem>()
  for (const item of activeSent) {
    const e1 = normalizeEmail(item.email_norm)
    const e2 = normalizeEmail(item.recipient_email)
    if (e1) sentByEmail.set(e1, item)
    if (e2) sentByEmail.set(e2, item)
  }

  const markedItems: BounceScanResult['markedItems'] = []
  const alreadyMarkedIds = new Set<number>()

  for (const m of messages) {
    if (!m.id) continue
    try {
      const full = await gmail.users.messages.get({
        userId: 'me',
        id: m.id,
        format: 'full',
      })
      const headers = full.data.payload?.headers || []
      const subjectHeader = headers.find((h) => (h.name || '').toLowerCase() === 'subject')?.value || ''
      const failedHeader = headers.find((h) => (h.name || '').toLowerCase() === 'x-failed-recipients')?.value || ''
      const bodyText = `${subjectHeader}\n${failedHeader}\n${full.data.snippet || ''}\n${extractBodyTextFromPayload(full.data.payload)}`

      const candidateEmails = extractBouncedAddresses(bodyText)
      for (const em of candidateEmails) {
        const matched = sentByEmail.get(em)
        if (!matched || !matched.id || alreadyMarkedIds.has(Number(matched.id))) continue

        const reason = `Automatski otkriven bounce putem Gmaila (${subjectHeader.slice(0, 60) || 'Delivery Status Notification'})`
        markSentItemInvalidEmail(Number(matched.id), reason)
        alreadyMarkedIds.add(Number(matched.id))
        markedItems.push({
          sentId: Number(matched.id),
          email: em,
          companyName: matched.company_name || em,
          reason,
        })
      }
    } catch {
      // preskoči pojedinačnu poruku ako ju nije moguće pročitati
    }
  }

  return {
    scannedMessages: messages.length,
    matchedCount: markedItems.length,
    markedItems,
  }
}
