import { NextRequest, NextResponse } from 'next/server'
import { sendEmail, hasConfiguredEmailTransport, resolveDefaultSenderEmail } from '@/lib/mail'
import { SettingsService } from '@/src/services/settings-service'
import { buildHrdMasterEmail, escapeHtml, HrdEmailTemplateTypeId } from '@/lib/hrd-email-system'
import { DatabaseService } from '@/lib/database'
import { DoNotContactBlockedError } from '@/lib/do-not-contact'
import { resolveServerSenderIdentity } from '@/lib/sender-role-server'
import { requireModuleAccess } from '@/lib/module-auth-server'

function getRequestIp(request: NextRequest): string {
  const fwd = request.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return request.headers.get('x-real-ip') || 'nepoznat'
}

const settingsService = new SettingsService()

export async function POST(request: NextRequest) {
  let auth = requireModuleAccess(request, 'members', { requireEdit: true })
  if (!auth.ok && auth.status === 403) {
    auth = requireModuleAccess(request, 'gmail', { requireEdit: true })
  }
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }
  const actor = auth.actor
  const requestIp = getRequestIp(request)

  try {
    const settings: any = await settingsService.getSettings()
    if (!settings || !hasConfiguredEmailTransport(settings)) {
      return NextResponse.json(
        { error: 'Slanje e-pošte nije konfigurirano u postavkama sustava (Google Workspace ili SMTP).' },
        { status: 400 }
      )
    }

    const body = await request.json()
    const {
      action = 'send',
      to,
      cc,
      bcc,
      subject,
      templateType = 'sluzbena_obavijest',
      title,
      greeting,
      bodyText,
      infoBoxTitle,
      infoBoxContent,
      ctaText,
      ctaUrl,
      closingText,
      sender: rawSender,
      testOnly,
      testEmail,
    } = body

    const sender = resolveServerSenderIdentity(rawSender, settings)

    const built = buildHrdMasterEmail({
      templateType: templateType as HrdEmailTemplateTypeId,
      title: title || subject || 'Službena poruka',
      greeting: greeting?.trim() || undefined,
      bodyTextOrHtml: bodyText || '',
      infoBoxTitle: infoBoxTitle?.trim() || undefined,
      infoBoxHtml: infoBoxContent?.trim()
        ? `<div>${escapeHtml(infoBoxContent).replace(/\n/g, '<br/>')}</div>`
        : undefined,
      ctaText: ctaText?.trim() || undefined,
      ctaUrl: ctaUrl?.trim() || undefined,
      closingText: closingText?.trim() || undefined,
      settings,
      sender,
      forBrowserPreview: action === 'preview',
    })

    if (action === 'preview') {
      return NextResponse.json({
        success: true,
        html: built.html,
        plainText: built.plainText,
        warnings: built.warnings,
      })
    }

    const targetRecipient = testOnly
      ? testEmail?.trim() || resolveDefaultSenderEmail(settings)
      : String(to || '').trim()

    if (!targetRecipient) {
      return NextResponse.json({ error: 'Unesite primatelja e-pošte.' }, { status: 400 })
    }

    const finalSubject = testOnly
      ? `[TEST] ${subject || title || 'Službena poruka'}`
      : subject || title || 'Službena poruka'

    await sendEmail({
      to: targetRecipient,
      cc: testOnly ? undefined : cc?.trim() || undefined,
      bcc: testOnly ? undefined : bcc?.trim() || undefined,
      subject: finalSubject,
      body: built.plainText,
      html: built.html,
      config: settings,
      attachments: built.inlineAttachments,
    })

    const now = new Date().toISOString()
    if (!testOnly) {
      try {
        DatabaseService.insertLog({
          userId: sender?.userId || actor.id,
          userName: sender?.userName || actor.name,
          userRole: sender?.userRole || actor.role,
          action: 'Slanje službenog e-maila (HRD uređivač)',
          details: `Poslan službeni e-mail (${templateType}) primatelju: ${targetRecipient}. Predmet: "${finalSubject}"`,
          timestamp: now,
        })
      } catch {}
    } else {
      try {
        DatabaseService.insertLog({
          userId: actor.id,
          userName: actor.name,
          userRole: actor.role,
          action: 'Testni službeni e-mail (HRD uređivač)',
          details: `Poslan [TEST] službeni e-mail (${templateType}) na ${targetRecipient} (IP: ${requestIp}).`,
          timestamp: now,
        })
      } catch {}
    }

    return NextResponse.json({
      success: true,
      testOnly: Boolean(testOnly),
      sentTo: targetRecipient,
      sentAt: now,
      message: testOnly
        ? `Testni e-mail uspješno je poslan na ${targetRecipient}.`
        : `Službeni e-mail uspješno je poslan primatelju ${targetRecipient}.`,
      warnings: built.warnings,
    })
  } catch (error: any) {
    if (error instanceof DoNotContactBlockedError) {
      return NextResponse.json({ error: error.message }, { status: 403 })
    }
    console.error('Compose official email error:', error)
    return NextResponse.json(
      { error: error.message || 'Greška prilikom slanja službenog e-maila.' },
      { status: 500 }
    )
  }
}
