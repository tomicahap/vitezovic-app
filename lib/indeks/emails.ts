import 'server-only'
import { sendEmail, resolveDefaultSenderEmail, type SendEmailParams } from '@/lib/mail'
import {
  buildHrdMasterEmail,
  escapeHtml,
  formatHrdEmailDate,
  formatHrdEmailTime,
} from '@/lib/hrd-email-system'
import { DatabaseService } from '@/lib/database'
import {
  formatBytesCompact,
  INDEKS_EMAIL_ATTACH_MAX_BYTES,
  INDEKS_EXTERNAL_URL,
  type IndeksSubmissionRow,
} from './service'

function getSettings(): any {
  try {
    return DatabaseService.getSettings() || {}
  } catch {
    return {}
  }
}

export function resolveIndeksAdminEmail(): string {
  const envIndeks = process.env.INDEKS_ADMIN_EMAIL?.trim()
  if (envIndeks && envIndeks.includes('@')) return envIndeks
  const envKarta = process.env.KARTA_ADMIN_EMAIL?.trim()
  if (envKarta && envKarta.includes('@')) return envKarta
  return resolveDefaultSenderEmail(getSettings())
}

function safeLogEmail(action: string, details: string) {
  try {
    DatabaseService.insertLog({
      action,
      user: 'Sustav (Rodoslovni indeks)',
      role: 'system',
      details,
      category: 'email',
      timestamp: new Date().toISOString(),
    })
  } catch {}
}

function renderEmail(params: {
  title: string
  greeting: string
  bodyHtml: string
  infoBoxTitle?: string
  infoBoxRows?: Array<{ label: string; value: string }>
  ctaLabel?: string
  ctaUrl?: string
  closingText?: string
}) {
  const settings = getSettings()
  const infoBoxHtml =
    params.infoBoxRows && params.infoBoxRows.length > 0
      ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">` +
        params.infoBoxRows
          .map(
            (r) =>
              `<tr>` +
              `<td style="padding:4px 10px 4px 0;font-size:13px;color:#475569;font-weight:700;vertical-align:top;white-space:nowrap;">${escapeHtml(r.label)}:</td>` +
              `<td style="padding:4px 0;font-size:13px;color:#1F2937;vertical-align:top;word-break:break-word;">${escapeHtml(r.value)}</td>` +
              `</tr>`
          )
          .join('') +
        `</table>`
      : undefined

  const built = buildHrdMasterEmail({
    templateType: 'sluzbena_obavijest',
    title: params.title,
    greeting: params.greeting,
    bodyTextOrHtml: params.bodyHtml,
    isBodyHtml: true,
    infoBoxTitle: params.infoBoxTitle,
    infoBoxHtml,
    ctaText: params.ctaLabel,
    ctaUrl: params.ctaUrl,
    closingText: params.closingText || 'S poštovanjem,',
    settings,
    forBrowserPreview: false,
  })
  return {
    html: built.html,
    attachments: built.inlineAttachments || [],
  }
}

export async function sendIndeksSubmissionToSociety(params: {
  submission: IndeksSubmissionRow
  fileBuffer?: Buffer | null
  testOnly?: boolean
  overrideRecipient?: string
}): Promise<{ recipient: string; attachedFile: boolean; messageId?: string }> {
  const { submission, fileBuffer, testOnly, overrideRecipient } = params
  const recipient = (overrideRecipient || resolveIndeksAdminEmail()).trim()
  const fullName = `${submission.first_name} ${submission.last_name}`.trim()
  const now = new Date()
  const dateStr = `${formatHrdEmailDate(now)} ${formatHrdEmailTime(now)}`

  const canAttach = Boolean(
    fileBuffer &&
      fileBuffer.length > 0 &&
      fileBuffer.length <= INDEKS_EMAIL_ATTACH_MAX_BYTES &&
      submission.original_filename
  )

  const fileOversizeNote =
    submission.original_filename && !canAttach && fileBuffer && fileBuffer.length > INDEKS_EMAIL_ATTACH_MAX_BYTES
      ? `<p style="margin:12px 0 0;color:#9A3412;font-size:13px;"><strong>Napomena o privitku:</strong> datoteka prelazi 15 MB (${escapeHtml(formatBytesCompact(submission.file_size))}) pa nije priložena u e-mailu. Sigurno je spremljena u sustavu Rodoslovac i dostupna za preuzimanje u modulu <em>Rodoslovni indeks (/admin/indeks)</em>.</p>`
      : ''

  const infoRows: Array<{ label: string; value: string }> = [
    { label: 'Referenca prijave', value: `#${submission.id}` },
    { label: 'Pošiljatelj', value: fullName },
    { label: 'E-mail', value: submission.email },
  ]
  if (submission.phone) infoRows.push({ label: 'Telefon', value: submission.phone })
  if (submission.city) infoRows.push({ label: 'Grad / mjesto', value: submission.city })
  if (submission.software) infoRows.push({ label: 'Rodoslovni program', value: submission.software })
  if (submission.original_filename) {
    infoRows.push({
      label: 'Datoteka',
      value: `${submission.original_filename} (${formatBytesCompact(submission.file_size)})${canAttach ? ' — priložena u e-mailu' : ' — preuzimanje u Rodoslovcu'}`,
    })
  }
  if (submission.file_link) infoRows.push({ label: 'Poveznica za preuzimanje', value: submission.file_link })
  infoRows.push({ label: 'Datum zaprimanja', value: dateStr })
  if (submission.note) infoRows.push({ label: 'Napomena pošiljatelja', value: submission.note })

  const subject = `${testOnly ? '[TEST] ' : ''}Rodoslovni indeks — nova datoteka (${fullName})`
  const plainBody =
    `${testOnly ? '[TESTNA PORUKA]\n\n' : ''}Zaprimljena je nova datoteka za Hrvatski rodoslovni indeks.\n\n` +
    infoRows.map((r) => `${r.label}: ${r.value}`).join('\n') +
    (canAttach ? '\n\nDatoteka je priložena ovom e-mailu.' : '') +
    `\n\nNapomena: Rodoslovac ne obrađuje dalje ovu datoteku — prijava je spremljena i u evidenciji modula /admin/indeks.`

  const publicUrl = (process.env.APP_PUBLIC_URL || '').replace(/\/+$/, '')
  const { html, attachments } = renderEmail({
    title: testOnly ? '[TEST] Nova datoteka za Rodoslovni indeks' : 'Nova datoteka za Rodoslovni indeks',
    greeting: 'Poštovani,',
    bodyHtml:
      `<p>Putem javne stranice <strong>Rodoslovni indeks</strong> zaprimljena je nova dostava rodoslovne datoteke za uvrštavanje u <strong>Hrvatski rodoslovni indeks</strong> (${escapeHtml(INDEKS_EXTERNAL_URL)}).</p>` +
      `<p style="font-size:13px;color:#475569;">Sustav Rodoslovac ne parsira niti dalje obrađuje poslanu datoteku — ovaj obrazac služi isključivo za sigurnu dostavu i evidenciju prijave.</p>` +
      fileOversizeNote,
    infoBoxTitle: 'Podaci o prijavi',
    infoBoxRows: infoRows,
    ctaLabel: publicUrl ? 'Otvori evidenciju prijava' : undefined,
    ctaUrl: publicUrl ? `${publicUrl}/admin/indeks` : undefined,
  })

  const mailAttachments: NonNullable<SendEmailParams['attachments']> = [...attachments]
  if (canAttach && fileBuffer) {
    mailAttachments.push({
      filename: submission.original_filename,
      content: fileBuffer,
      contentType: submission.file_mime || 'application/octet-stream',
      contentDisposition: 'attachment',
    })
  }

  const res = await sendEmail({
    to: recipient,
    replyTo: submission.email,
    subject,
    body: plainBody,
    html,
    attachments: mailAttachments,
  })

  if (!testOnly) {
    safeLogEmail(
      'Rodoslovni indeks: Dostava društvu',
      `Prijava #${submission.id} (${fullName} <${submission.email}>) poslana na ${recipient}${canAttach ? ' s prilogom' : ''}.`
    )
  }

  return {
    recipient,
    attachedFile: canAttach,
    messageId: (res as any)?.messageId,
  }
}

export async function sendIndeksSubmitterConfirmation(params: {
  submission: IndeksSubmissionRow
}) {
  const { submission } = params
  const fullName = `${submission.first_name} ${submission.last_name}`.trim()
  const now = new Date()
  const infoRows: Array<{ label: string; value: string }> = [
    { label: 'Referenca prijave', value: `#${submission.id}` },
    { label: 'Datum primitka', value: `${formatHrdEmailDate(now)} ${formatHrdEmailTime(now)}` },
  ]
  if (submission.original_filename) {
    infoRows.push({
      label: 'Zaprimljena datoteka',
      value: `${submission.original_filename} (${formatBytesCompact(submission.file_size)})`,
    })
  }
  if (submission.file_link) {
    infoRows.push({ label: 'Zaprimljena poveznica', value: submission.file_link })
  }

  const subject = `Potvrda primitka datoteke za Hrvatski rodoslovni indeks (#${submission.id})`
  const plainBody =
    `Poštovani/a ${fullName},\n\n` +
    `hvala Vam na doprinosu Hrvatskom rodoslovnom indeksu (${INDEKS_EXTERNAL_URL}).\n` +
    `Zaprimili smo Vašu prijavu (#${submission.id}) i proslijedili je voditeljima projekta u Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović”.\n\n` +
    `S poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`

  const { html, attachments } = renderEmail({
    title: 'Potvrda primitka datoteke',
    greeting: `Poštovani/a ${escapeHtml(fullName)},`,
    bodyHtml:
      `<p>Zahvaljujemo Vam na doprinosu projektu <strong>Hrvatski rodoslovni indeks</strong>. Vaša je prijava uspješno zaprimljena i proslijeđena voditeljima projekta u Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović”.</p>` +
      `<p style="font-size:13px;color:#475569;">Ova poruka služi kao automatska potvrda primitka. Vaša datoteka bit će pregledana i uvrštena u indeks prema planu obrade društva.</p>`,
    infoBoxTitle: 'Sažetak prijave',
    infoBoxRows: infoRows,
    ctaLabel: 'Otvori Hrvatski rodoslovni indeks',
    ctaUrl: INDEKS_EXTERNAL_URL,
  })

  const res = await sendEmail({
    to: submission.email,
    subject,
    body: plainBody,
    html,
    attachments,
  })
  safeLogEmail(
    'Rodoslovni indeks: Potvrda pošiljatelju',
    `Poslana potvrda za prijavu #${submission.id} na ${submission.email}.`
  )
  return res
}
