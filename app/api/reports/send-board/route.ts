import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { requireReportsAccess } from '@/lib/report-auth-server'
import { DatabaseService } from '@/lib/database'
import { MemberService, isAdminRecord } from '@/src/services/member-service'
import { SettingsService } from '@/src/services/settings-service'
import { sendEmail, resolveDefaultSenderEmail } from '@/lib/mail'
import { buildBoardAnnouncementEmail } from '@/lib/hrd-email-system'
import { resolveServerSenderIdentity } from '@/lib/sender-role-server'
import { generateReportPdfBuffer } from '@/lib/report-pdf'
import { sanitizePdfFileNamePart } from '@/lib/member-pdf'
import { normalizeSelectedSections, resolveTemplateLabel } from '@/lib/report-config'
import { formatDateDMY, formatDateTimeDMY, getMemberActiveFunctions, isBoardMember } from '@/lib/utils'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  try {
    const auth = requireReportsAccess(request, { requireBoardSend: true })
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status })
    }
    const { actor } = auth

    const body = await request.json()
    const {
      startDate,
      endDate,
      reportType = 'detailed',
      reportData,
      selectedSections,
      narrativeText,
      templateId,
      templateLabel,
      subject,
      message,
      testOnly = false,
      testEmail,
      recipientIds,
    } = body || {}

    if (!startDate || !endDate || !reportData) {
      return NextResponse.json(
        { error: 'Nedostaju podaci izvješća ili raspon datuma.' },
        { status: 400 }
      )
    }

    const cleanReportType: 'summary' | 'detailed' =
      reportType === 'summary' ? 'summary' : 'detailed'
    const normalizedSections = normalizeSelectedSections(selectedSections)
    const effectiveTemplateLabel =
      String(templateLabel || '').trim() || resolveTemplateLabel(templateId)

    const settingsService = new SettingsService()
    const settings: any = (await settingsService.getSettings()) || {}
    const memberService = new MemberService()
    const allMembers = await memberService.getAllMembers()

    const resolvedSender = resolveServerSenderIdentity(
      {
        userId: actor.id,
        userName:
          actor.role === 'admin'
            ? settings.adminName?.trim() || actor.name || 'Administrator'
            : actor.name,
        userEmail: actor.email,
        userRole: actor.role,
      },
      settings
    )
    const senderDisplayName =
      resolvedSender?.userName ||
      (actor.role === 'admin' ? settings.adminName?.trim() : '') ||
      actor.name ||
      'Administrator'
    const senderRoleLabel =
      resolvedSender?.userFunction ||
      (actor.role === 'admin'
        ? 'Administrator'
        : actor.role === 'moderator'
        ? 'Moderator'
        : 'Član tijela društva')

    // Aktivni članovi tijela društva (isključujući preminule, ispisane, admin i Ne kontaktirati)
    const seenEmails = new Set<string>()
    const currentBoardRecipients: Array<{
      id: number
      name: string
      email: string
      functionsLabel: string
    }> = []

    for (const m of allMembers) {
      if (!m || m.deceased || m.expelled || m.doNotContact || isAdminRecord(m)) continue
      if (!isBoardMember(m)) continue
      const email = String(m.email || '').trim()
      if (!email || !email.includes('@')) continue
      const key = email.toLowerCase()
      if (seenEmails.has(key)) continue
      seenEmails.add(key)
      currentBoardRecipients.push({
        id: Number(m.id),
        name: m.name || email,
        email,
        functionsLabel: getMemberActiveFunctions(m).join(', '),
      })
    }

    let targetRecipients = currentBoardRecipients
    if (!testOnly) {
      if (Array.isArray(recipientIds)) {
        const selectedSet = new Set(recipientIds.map((id: any) => Number(id)))
        targetRecipients = currentBoardRecipients.filter((r) => selectedSet.has(r.id))
      }
      if (targetRecipients.length === 0) {
        return NextResponse.json(
          { error: 'Nema odabranih primatelja iz aktivnog sastava tijela društva.' },
          { status: 400 }
        )
      }
    } else {
      const fallbackTestEmail =
        String(testEmail || '').trim() ||
        (actor.email && actor.email.includes('@') ? actor.email.trim() : '') ||
        resolveDefaultSenderEmail(settings)
      if (!fallbackTestEmail || !fallbackTestEmail.includes('@')) {
        return NextResponse.json(
          { error: 'Unesite valjanu testnu e-mail adresu.' },
          { status: 400 }
        )
      }
      targetRecipients = [
        {
          id: 0,
          name: 'Testni primatelj',
          email: fallbackTestEmail,
          functionsLabel: 'Testni prikaz',
        },
      ]
    }

    const pdfBuffer = generateReportPdfBuffer({
      startDate,
      endDate,
      generatedBy: senderDisplayName,
      generatedByRole: senderRoleLabel,
      reportType: cleanReportType,
      reportData,
      selectedSections: normalizedSections,
      narrativeText: typeof narrativeText === 'string' ? narrativeText.trim() : undefined,
      templateLabel: effectiveTemplateLabel,
    })

    const safeFileName = `Izvjesce_HRD_${sanitizePdfFileNamePart(
      cleanReportType === 'summary' ? 'Sumarno' : 'Detaljno'
    )}_${startDate}_do_${endDate}.pdf`

    const cleanSubject =
      String(subject || '').trim() ||
      `Izvješće o radu HRD-a (${formatDateDMY(startDate)} – ${formatDateDMY(endDate)})`
    const cleanMessage =
      String(message || '').trim() ||
      `Poštovani članovi tijela Društva,\n\nu privitku Vam dostavljamo službeno ${
        cleanReportType === 'summary' ? 'sumarno' : 'detaljno'
      } izvješće o radu Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović” za razdoblje od ${formatDateDMY(
        startDate
      )} do ${formatDateDMY(endDate)} (${effectiveTemplateLabel}).`

    const originHeader = request.headers.get('origin')
    const hostHeader = request.headers.get('host')
    const proto = request.headers.get('x-forwarded-proto') || 'https'
    const serverOrigin =
      originHeader || (hostHeader ? `${proto}://${hostHeader}` : 'https://cms.rodoslovlje.hr')

    const now = new Date()
    const formattedDateTime = formatDateTimeDMY(now)

    let storedAttachmentUrl = ''
    if (!testOnly) {
      const uploadDir = process.env.UPLOAD_FOLDER || path.join(process.cwd(), 'data', 'uploads')
      if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true })
      }
      const uniqueName = `${Date.now()}_${safeFileName}`
      fs.writeFileSync(path.join(uploadDir, uniqueName), pdfBuffer)
      storedAttachmentUrl = `/api/uploads/${uniqueName}`
    }

    const attachmentMeta = [
      {
        name: safeFileName,
        url: storedAttachmentUrl || `/api/reports/pdf`,
        size: pdfBuffer.length,
        mimeType: 'application/pdf',
      },
    ]

    const built = buildBoardAnnouncementEmail({
      subject: cleanSubject,
      message: cleanMessage,
      senderName: senderDisplayName,
      sentDate: now,
      formattedDateTime,
      ctaUrl: serverOrigin,
      settings,
      attachments: attachmentMeta,
      sender: {
        userId: actor.id,
        userName: senderDisplayName,
        userEmail: actor.email,
        userRole: actor.role,
      },
    })

    const allEmailAttachments = [
      ...built.inlineAttachments,
      {
        filename: safeFileName,
        content: pdfBuffer,
        contentType: 'application/pdf',
        contentDisposition: 'attachment' as const,
      },
    ]

    const smtpConfig = {
      smtpHost: settings.smtpHost,
      smtpPort: settings.smtpPort || 587,
      smtpUser: settings.smtpUser || '',
      smtpPass: settings.smtpPass || '',
      smtpSecure: settings.smtpSecure ? 1 : 0,
      smtpFrom: settings.smtpFrom,
    }

    const finalSubject = testOnly ? `[TEST] ${cleanSubject}` : cleanSubject
    let sentCount = 0
    let failedCount = 0
    const recipientLogList: any[] = []
    let lastError = ''

    for (let i = 0; i < targetRecipients.length; i++) {
      const r = targetRecipients[i]
      try {
        await sendEmail({
          to: r.email,
          subject: finalSubject,
          body: built.plainText,
          html: built.html,
          attachments: allEmailAttachments,
          config: smtpConfig,
        })
        sentCount++
        recipientLogList.push({ ...r, status: 'sent' })
      } catch (err: any) {
        failedCount++
        lastError = err?.message || 'Greška pri slanju.'
        recipientLogList.push({ ...r, status: 'failed', error: lastError })
      }

      if (!testOnly && i < targetRecipients.length - 1) {
        await new Promise((res) => setTimeout(res, 150))
      }
    }

    if (sentCount === 0 && failedCount > 0) {
      return NextResponse.json(
        { error: `Slanje e-pošte nije uspjelo: ${lastError}` },
        { status: 500 }
      )
    }

    if (testOnly) {
      return NextResponse.json({
        success: true,
        testOnly: true,
        sentTo: targetRecipients[0]?.email,
        fileName: safeFileName,
      })
    }

    try {
      DatabaseService.insertBoardAnnouncement({
        subject: cleanSubject,
        message: cleanMessage,
        senderId: actor.id,
        senderName: senderDisplayName,
        senderRole: senderRoleLabel,
        senderEmail: actor.email || '',
        recipientsJson: JSON.stringify(recipientLogList),
        attachmentsJson: JSON.stringify(attachmentMeta),
        sentCount,
        failedCount,
        totalRecipients: targetRecipients.length,
        syncedBoardNotice: true,
        sentAt: now.toISOString(),
      })
    } catch (annErr) {
      console.warn('[Reports Send Board] Warning inserting board_announcements:', annErr)
    }

    try {
      DatabaseService.insertLog({
        userId: actor.id,
        userName: senderDisplayName,
        userRole: actor.role || 'admin',
        action: 'Slanje izvješća tijelima društva',
        details: `Poslano PDF izvješće (${safeFileName}) za ${formatDateDMY(startDate)} – ${formatDateDMY(
          endDate
        )} za ${sentCount}/${targetRecipients.length} članova tijela društva.`,
        timestamp: now.toISOString(),
      })
    } catch {}

    return NextResponse.json({
      success: true,
      testOnly: false,
      sentCount,
      failedCount,
      totalRecipients: targetRecipients.length,
      fileName: safeFileName,
    })
  } catch (err: any) {
    console.error('[Reports Send Board] Error:', err)
    return NextResponse.json(
      { error: err?.message || 'Greška pri slanju izvješća tijelima društva.' },
      { status: 500 }
    )
  }
}
