import { NextRequest, NextResponse } from 'next/server'
import { MemberService } from '@/src/services/member-service'
import { SettingsService } from '@/src/services/settings-service'
import { sendEmail, hasConfiguredEmailTransport, resolveDefaultSenderEmail } from '@/lib/mail'
import { computeMemberStates, StatusSettings } from '@/lib/member-status'
import { DatabaseService } from '@/lib/database'
import { buildHrdMasterEmail, escapeHtml } from '@/lib/hrd-email-system'
import { DoNotContactBlockedError, formatDoNotContactError, getDoNotContactEmailSet } from '@/lib/do-not-contact'
import { abortableSleep, computeSafePacingMs, createNdjsonStreamResponse } from '@/lib/ndjson-stream'
import { resolveServerSenderIdentity } from '@/lib/sender-role-server'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { formatDateDMY } from '@/lib/utils'
import {
  DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS,
  DEFAULT_SECOND_PAYMENT_REMINDER_BODY,
  DEFAULT_SECOND_PAYMENT_REMINDER_SUBJECT,
  getMemberPaymentReminderState,
  renderMemberPaymentTemplate,
  type MemberPaymentReminderHistoryItem,
} from '@/lib/member-payment-reminders'

const memberService = new MemberService()
const settingsService = new SettingsService()

function enrichMemberWithLiveState(m: any, statusSettings: StatusSettings) {
  const computed = computeMemberStates(m, statusSettings)
  return {
    ...m,
    status: computed.status,
    paymentStatus: computed.paymentStatus,
    status_clana: computed.status_clana,
    datum_zadnje_uplate: computed.datum_zadnje_uplate,
  }
}

const isExpelledMember = (m: any) =>
  Boolean(m?.expelled || m?.status === 'expired' || m?.status_clana === 'ISPISAN')

function getRequestIp(request: NextRequest): string {
  const fwd = request.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return request.headers.get('x-real-ip') || 'nepoznat'
}

export async function POST(request: NextRequest) {
  let auth = requireModuleAccess(request, 'finances', {
    allowMemberAction: 'obavijesti_za_placanje',
  })
  if (!auth.ok && auth.status === 403) {
    auth = requireModuleAccess(request, 'members', { requireEdit: true })
  }
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }
  const actor = auth.actor
  const requestIp = getRequestIp(request)

  try {
    const settings = await settingsService.getSettings()
    if (!settings) {
      return NextResponse.json({ error: 'Postavke sustava nisu pronađene.' }, { status: 404 })
    }

    if (!hasConfiguredEmailTransport(settings)) {
      return NextResponse.json({ error: 'Slanje e-pošte nije konfigurirano u postavkama sustava (Google Workspace ili SMTP).' }, { status: 400 })
    }

    const body = await request.json()
    const {
      memberId,
      memberIds,
      customSubject,
      customBody,
      includeSlip = true,
      includeQr = true,
      sender: rawSender,
      testOnly,
      testEmail,
      stream,
      reminderStage: rawStage,
      ignoreCooldown = false,
      excludeExpelled = false,
    } = body

    const reminderStage: 1 | 2 = Number(rawStage) === 2 ? 2 : 1
    const sender = resolveServerSenderIdentity(rawSender, settings)
    const cooldownRaw = Number((settings as any).paymentReminderCooldownDays)
    const cooldownDays =
      Number.isFinite(cooldownRaw) && cooldownRaw >= 0
        ? cooldownRaw
        : DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS

    const statusSettings: StatusSettings = {
      overdueAfterDays: settings.overdueAfterDays || 365,
      expiredAfterDays: settings.expiredAfterDays || 730,
      requirePaymentToBeActive: Boolean((settings as any).requirePaymentToBeActive),
    }

    let membersToNotify: any[] = []

    if (memberId) {
      const member = await memberService.getMember(Number(memberId))
      if (!member) {
        return NextResponse.json({ error: 'Član nije pronađen.' }, { status: 404 })
      }
      membersToNotify = [enrichMemberWithLiveState(member, statusSettings)]
    } else if (Array.isArray(memberIds) && memberIds.length > 0) {
      const idSet = new Set(memberIds.map((x: any) => Number(x)).filter(Number.isFinite))
      const allMembers = await memberService.getAllMembers()
      membersToNotify = allMembers
        .filter((m) => idSet.has(Number(m.id)))
        .map((m) => enrichMemberWithLiveState(m, statusSettings))
    } else {
      const members = await memberService.getAllMembers()
      membersToNotify = members
        .map((m) => enrichMemberWithLiveState(m, statusSettings))
        .filter((m) => {
          const remState = getMemberPaymentReminderState(m, cooldownDays)
          if (!remState.isUnpaid) return false
          if (reminderStage === 2) {
            return remState.hasActiveReminder && remState.activeCycleCount >= 1
          }
          return true
        })

      if (membersToNotify.length === 0 && !testOnly) {
        return NextResponse.json({
          success: true,
          count: 0,
          errors: 0,
          message:
            reminderStage === 2
              ? 'Nema nepodmirenih članova koji čekaju 2. podsjetnik.'
              : 'Nema nepodmirenih članova (DUG ili neaktivan status).',
        })
      }
    }

    let skippedDoNotContactCount = 0
    let skippedDeceasedCount = 0
    let skippedExpelledCount = 0
    let skippedIneligibleCount = 0
    let skippedCooldownCount = 0

    if (!testOnly) {
      // Single member strict validation before sending
      if (memberId && membersToNotify.length === 1) {
        const single = membersToNotify[0]
        if (single?.deceased) {
          return NextResponse.json(
            { error: 'Slanje podsjetnika preminulom članu nije dopušteno.' },
            { status: 403 }
          )
        }
        if (single?.doNotContact) {
          return NextResponse.json(
            {
              error: formatDoNotContactError([
                {
                  id: single.id,
                  name: single.name,
                  email: single.email || '',
                  doNotContactDate: single.doNotContactDate || '',
                  doNotContactNote: single.doNotContactNote || '',
                },
              ]),
            },
            { status: 403 }
          )
        }
        if (excludeExpelled && isExpelledMember(single)) {
          return NextResponse.json(
            { error: 'Član je ispisan/odjavljen i isključen je odabranim filterom.' },
            { status: 403 }
          )
        }
        const remState = getMemberPaymentReminderState(single, cooldownDays)
        if (!remState.isUnpaid) {
          return NextResponse.json(
            {
              error:
                'Ovaj član nema nepodmirenu članarinu (članarina je podmirena, počasni je član ili oslobođen plaćanja).',
            },
            { status: 400 }
          )
        }
        if (reminderStage === 2 && !ignoreCooldown && remState.isInCooldown) {
          return NextResponse.json(
            {
              error: `Preporučeno razdoblje hlađenja između podsjetnika je ${cooldownDays} dana (preostalo još ${remState.daysUntilCooldownEnds} d.). Uključite opciju iznimke u prozoru ako želite poslati ranije.`,
              code: 'COOLDOWN_ACTIVE',
              daysUntilCooldownEnds: remState.daysUntilCooldownEnds,
            },
            { status: 409 }
          )
        }
      }

      const blockedEmails = getDoNotContactEmailSet()
      const filteredList: any[] = []

      for (const m of membersToNotify) {
        if (!m) {
          skippedIneligibleCount++
          continue
        }
        if (m.deceased) {
          skippedDeceasedCount++
          continue
        }
        const emailLower = String(m.email || '').trim().toLowerCase()
        if (m.doNotContact || (emailLower && blockedEmails.has(emailLower))) {
          skippedDoNotContactCount++
          continue
        }
        if (excludeExpelled && isExpelledMember(m)) {
          skippedExpelledCount++
          continue
        }
        const remState = getMemberPaymentReminderState(m, cooldownDays)
        if (!remState.isUnpaid) {
          skippedIneligibleCount++
          continue
        }
        if (reminderStage === 2 && !ignoreCooldown && remState.isInCooldown) {
          skippedCooldownCount++
          continue
        }
        filteredList.push(m)
      }

      membersToNotify = filteredList

      if (membersToNotify.length === 0) {
        if (skippedDoNotContactCount > 0 && skippedCooldownCount === 0 && skippedIneligibleCount === 0) {
          return NextResponse.json(
            {
              error:
                'Nema dopuštenih primatelja — svi odabrani članovi na izričitu su napomenu zatražili da ih se ne kontaktira.',
            },
            { status: 403 }
          )
        }
        if (skippedCooldownCount > 0 && skippedIneligibleCount === 0) {
          return NextResponse.json(
            {
              error: `Svi odabrani članovi (${skippedCooldownCount}) još su unutar razdoblja hlađenja od ${cooldownDays} dana od zadnjeg podsjetnika.`,
              code: 'COOLDOWN_ACTIVE',
            },
            { status: 409 }
          )
        }
        return NextResponse.json(
          {
            error:
              'Niti jedan odabrani član ne ispunjava uvjete za ovaj podsjetnik (članarina je podmirena, nedostaje e-mail ili traje razdoblje hlađenja).',
          },
          { status: 400 }
        )
      }
    }

    // Prepare attachments (HUB-3 slip & QR barcode)
    const baseAttachments: Array<{
      filename: string
      content: Buffer
      contentType: string
      cid?: string
      contentDisposition?: 'inline' | 'attachment'
    }> = []

    let slipMime = 'image/png'
    let slipBase64 = ''
    if (includeSlip && settings.paymentSlipUrl) {
      const match = settings.paymentSlipUrl.match(/^data:([^;,]+);base64,([\s\S]+)$/i)
      if (match) {
        slipMime = match[1].toLowerCase()
        slipBase64 = match[2].replace(/\s+/g, '')
      } else if (settings.paymentSlipUrl.includes(',')) {
        slipBase64 = settings.paymentSlipUrl.split(',')[1].replace(/\s+/g, '')
      }
      if (slipBase64) {
        baseAttachments.push({
          filename: 'uplatnica.png',
          content: Buffer.from(slipBase64, 'base64'),
          contentType: slipMime,
          cid: 'uplatnica_cid',
          contentDisposition: 'inline',
        })
      }
    }

    let qrMime = 'image/png'
    let qrBase64 = ''
    if (includeQr && settings.paymentQrUrl) {
      const match = settings.paymentQrUrl.match(/^data:([^;,]+);base64,([\s\S]+)$/i)
      if (match) {
        qrMime = match[1].toLowerCase()
        qrBase64 = match[2].replace(/\s+/g, '')
      } else if (settings.paymentQrUrl.includes(',')) {
        qrBase64 = settings.paymentQrUrl.split(',')[1].replace(/\s+/g, '')
      }
      if (qrBase64) {
        baseAttachments.push({
          filename: 'barkod_za_uplatu.png',
          content: Buffer.from(qrBase64, 'base64'),
          contentType: qrMime,
          cid: 'qr_cid',
          contentDisposition: 'inline',
        })
      }
    }

    const defaultSubject =
      reminderStage === 2
        ? String((settings as any).secondPaymentEmailSubject || '').trim() ||
          DEFAULT_SECOND_PAYMENT_REMINDER_SUBJECT
        : settings.paymentEmailSubject || 'Obavijest o članarini — HRD „Pavao Ritter Vitezović”'

    const defaultBody =
      reminderStage === 2
        ? String((settings as any).secondPaymentEmailBody || '').trim() ||
          DEFAULT_SECOND_PAYMENT_REMINDER_BODY
        : settings.paymentEmailBody ||
          'Poštovani/a {{name}},\n\nPrema evidenciji Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”, molimo Vas za podmirenje godišnje članarine za tekuće razdoblje.'

    const rawSubject = customSubject?.trim() || defaultSubject
    const rawBody = customBody?.trim() || defaultBody
    const now = new Date().toISOString()

    const buildEmbedHtml = () => {
      let extra = ''
      if (includeQr && qrBase64) {
        extra += `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; margin-bottom: 16px;">
          <tr>
            <td align="center" style="padding: 16px;">
              <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 14px; font-weight: bold; color: #7C2D12; margin-bottom: 6px;">2D barkod za brzo plaćanje (m-banking)</div>
              <div style="font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #1F2937; margin-bottom: 12px;">Skenirajte ovaj barkod kamerom unutar aplikacije Vaše banke („Skeniraj i plati”) za trenutačno popunjavanje naloga.</div>
              <div style="display: inline-block; background-color: #FFFFFF; padding: 10px; border: 1px solid #E2E8F0;">
                <img src="cid:qr_cid" alt="2D Barkod za uplatu" width="220" style="display: block; max-width: 220px; width: 100%; height: auto;" />
              </div>
            </td>
          </tr>
        </table>`
      }
      if (includeSlip && slipBase64) {
        extra += `
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0;">
          <tr>
            <td align="center" style="padding: 16px;">
              <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 14px; font-weight: bold; color: #7C2D12; margin-bottom: 6px;">Uplatnica HUB-3 za uplatu članarine</div>
              <div style="font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #1F2937; margin-bottom: 12px;">Uplatu možete izvršiti putem internetskog bankarstva ili prema prikazanoj uplatnici.</div>
              <div style="background-color: #FFFFFF; padding: 8px; border: 1px solid #E2E8F0;">
                <img src="cid:uplatnica_cid" alt="Uplatnica HUB-3" width="500" style="display: block; max-width: 100%; width: 100%; height: auto;" />
              </div>
            </td>
          </tr>
        </table>`
      }
      return extra
    }

    const buildInfoBoxHtml = (m: any) => {
      const prevDate =
        reminderStage === 2 && m?.lastPaymentReminderAt
          ? formatDateDMY(m.lastPaymentReminderAt)
          : ''
      return `<div>Član: <strong>${escapeHtml(m.name)}</strong>${
        m.registryNumber ? ` • Broj matice: <strong>${escapeHtml(m.registryNumber)}</strong>` : ''
      }<br/>Status članarine: <strong style="color: #7C2D12;">Podmirenje članarine za tekuće razdoblje</strong>${
        prevDate && prevDate !== '—'
          ? `<br/>Prethodna obavijest poslana: <strong>${escapeHtml(prevDate)}</strong>`
          : ''
      }</div>`
    }

    if (testOnly) {
      const sampleMember =
        membersToNotify.find((m) => !m?.doNotContact) ||
        membersToNotify[0] || {
          name: 'Ivan Horvat',
          email: resolveDefaultSenderEmail(settings),
          registryNumber: '001',
          membershipNumber: '001',
          lastPaymentReminderAt: new Date(Date.now() - cooldownDays * 86400000).toISOString(),
        }
      const memberSubject = renderMemberPaymentTemplate(rawSubject, sampleMember)
      const memberBody = renderMemberPaymentTemplate(rawBody, sampleMember)

      const built = buildHrdMasterEmail({
        templateType: 'obavijest_clanovima',
        title: memberSubject,
        subtitle:
          reminderStage === 2
            ? 'Drugi podsjetnik za članarinu — podrška radu Društva'
            : 'Službena obavijest o članarini',
        bodyTextOrHtml: memberBody,
        infoBoxTitle: 'Evidencija primatelja',
        infoBoxHtml: buildInfoBoxHtml(sampleMember),
        extraContentHtml: buildEmbedHtml(),
        settings,
        sender,
      })

      const targetRecipient = testEmail?.trim() || resolveDefaultSenderEmail(settings)
      await sendEmail({
        to: targetRecipient,
        subject: `[TEST] ${memberSubject}`,
        body: built.plainText,
        html: built.html,
        config: settings,
        attachments: [...built.inlineAttachments, ...baseAttachments],
      })

      try {
        DatabaseService.insertLog({
          userId: actor.id,
          userName: actor.name,
          userRole: actor.role,
          action: 'Testni podsjetnik za članarinu',
          details: `Poslan [TEST] ${reminderStage}. podsjetnik za članarinu na ${targetRecipient} (IP: ${requestIp}).`,
          timestamp: now,
        })
      } catch (logErr) {
        console.error('Greška pri upisu loga testnog podsjetnika:', logErr)
      }

      return NextResponse.json({
        success: true,
        testOnly: true,
        count: 1,
        errors: 0,
        sentAt: now,
        message: `Testni ${reminderStage === 2 ? '2. ' : ''}podsjetnik za članarinu poslan je na ${targetRecipient}.`,
        warnings: built.warnings,
      })
    }

    const totalSkipped =
      skippedDoNotContactCount +
      skippedDeceasedCount +
      skippedExpelledCount +
      skippedIneligibleCount +
      skippedCooldownCount

    const runSending = async (emit?: (obj: Record<string, any>) => void) => {
      let sentCount = 0
      let errorCount = 0
      let processedCount = 0
      let cancelled = false
      const errorsList: string[] = []
      const sentMemberIds: number[] = []
      const updatedReminders: Record<
        number,
        {
          lastPaymentReminderAt: string
          paymentReminderCount: number
          paymentReminderHistory: MemberPaymentReminderHistoryItem[]
        }
      > = {}
      const total = membersToNotify.length
      const delayMs = computeSafePacingMs(total)

      emit?.({
        type: 'start',
        total,
        skipped: totalSkipped,
        delayMs,
        startedAt: new Date().toISOString(),
      })

      for (let i = 0; i < membersToNotify.length; i++) {
        if (request.signal.aborted) {
          cancelled = true
          break
        }

        const member = membersToNotify[i]
        emit?.({
          type: 'progress',
          total,
          processed: processedCount,
          sent: sentCount,
          failed: errorCount,
          skipped: totalSkipped,
          currentName: member.name,
          currentEmail: member.email || '',
          delayMs,
        })

        if (!member.email || !member.email.includes('@')) {
          errorCount++
          processedCount++
          const msg = `${member.name}: Nedostaje valjana email adresa.`
          errorsList.push(msg)
          emit?.({
            type: 'progress',
            total,
            processed: processedCount,
            sent: sentCount,
            failed: errorCount,
            skipped: totalSkipped,
            currentName: member.name,
            currentEmail: member.email || '',
            lastError: msg,
          })
          continue
        }

        try {
          const remState = getMemberPaymentReminderState(member, cooldownDays)
          const effectiveStage = reminderStage === 2 ? Math.max(2, remState.activeCycleCount + 1) : remState.hasActiveReminder ? remState.activeCycleCount + 1 : 1
          const memberSubject = renderMemberPaymentTemplate(rawSubject, member)
          const memberBody = renderMemberPaymentTemplate(rawBody, member)

          const built = buildHrdMasterEmail({
            templateType: 'obavijest_clanovima',
            title: memberSubject,
            subtitle:
              reminderStage === 2
                ? 'Drugi podsjetnik za članarinu — podrška radu Društva'
                : 'Službena obavijest o članarini',
            bodyTextOrHtml: memberBody,
            infoBoxTitle: 'Evidencija primatelja',
            infoBoxHtml: buildInfoBoxHtml(member),
            extraContentHtml: buildEmbedHtml(),
            settings,
            sender,
          })

          await sendEmail({
            to: member.email,
            subject: memberSubject,
            body: built.plainText,
            html: built.html,
            config: settings,
            attachments: [...built.inlineAttachments, ...baseAttachments],
          })

          const nextCount = reminderStage === 2 ? Math.max(2, effectiveStage) : Math.max(1, effectiveStage)
          const existingHistory: MemberPaymentReminderHistoryItem[] = Array.isArray(member.paymentReminderHistory)
            ? [...member.paymentReminderHistory]
            : []
          existingHistory.push({
            sentAt: now,
            stage: nextCount,
            subject: memberSubject,
            sentBy: sender?.userName || 'Administrator',
          })

          try {
            await memberService.updateMember(member.id, {
              lastPaymentReminderAt: now,
              paymentReminderCount: nextCount,
              paymentReminderHistory: existingHistory,
            })
            updatedReminders[member.id] = {
              lastPaymentReminderAt: now,
              paymentReminderCount: nextCount,
              paymentReminderHistory: existingHistory,
            }
          } catch (dbErr) {
            console.error(`Greška pri ažuriranju evidencije opomene za člana ${member.id}:`, dbErr)
          }

          try {
            DatabaseService.insertLog({
              userId: sender?.userId || 'system',
              userName: sender?.userName || 'Administrator',
              userRole: sender?.userRole || 'admin',
              action:
                reminderStage === 2
                  ? 'Slanje 2. podsjetnika za članarinu'
                  : 'Slanje podsjetnika za članarinu',
              details: `Poslan ${nextCount}. podsjetnik za članarinu članu: ${member.name} (${member.email}). Predmet: "${memberSubject}"`,
              timestamp: now,
            })
          } catch (logErr) {
            console.error(`Greška pri upisu aktivnosti za opomenu člana ${member.id}:`, logErr)
          }

          sentCount++
          processedCount++
          sentMemberIds.push(member.id)
          emit?.({
            type: 'progress',
            total,
            processed: processedCount,
            sent: sentCount,
            failed: errorCount,
            skipped: totalSkipped,
            currentName: member.name,
            currentEmail: member.email,
          })
        } catch (err: any) {
          console.error(`Neuspjelo slanje maila članu ${member.email}:`, err)
          errorCount++
          processedCount++
          const errMsg = `${member.name} (${member.email}): ${err.message || 'Greška'}`
          errorsList.push(errMsg)
          emit?.({
            type: 'progress',
            total,
            processed: processedCount,
            sent: sentCount,
            failed: errorCount,
            skipped: totalSkipped,
            currentName: member.name,
            currentEmail: member.email,
            lastError: errMsg,
          })
        }

        if (i < membersToNotify.length - 1 && delayMs > 0) {
          const ok = await abortableSleep(delayMs, request.signal)
          if (!ok) {
            cancelled = true
            break
          }
        }
      }

      if (sentCount === 0 && errorCount > 0 && !cancelled) {
        return {
          status: 500,
          payload: {
            success: false,
            count: 0,
            errors: errorCount,
            sentMemberIds,
            error: `Slanje nije uspjelo za niti jednog primatelja. ${errorsList[0] || 'Provjerite SMTP postavke.'}`,
            details: errorsList,
          },
        }
      }

      const skipNotes: string[] = []
      if (skippedDeceasedCount > 0) skipNotes.push(`preminuli: ${skippedDeceasedCount}`)
      if (skippedExpelledCount > 0) skipNotes.push(`ispisani/odjavljeni: ${skippedExpelledCount}`)
      if (skippedCooldownCount > 0) skipNotes.push(`u razdoblju hlađenja: ${skippedCooldownCount}`)
      if (skippedIneligibleCount > 0) skipNotes.push(`podmireni/nepodobni: ${skippedIneligibleCount}`)
      if (skippedDoNotContactCount > 0) skipNotes.push(`zabrana kontakta: ${skippedDoNotContactCount}`)
      const skipText = skipNotes.length > 0 ? ` Preskočeno (${skipNotes.join(', ')}).` : ''

      return {
        status: 200,
        cancelled,
        payload: {
          success: true,
          cancelled,
          count: sentCount,
          errors: errorCount,
          skippedDoNotContactCount,
          skippedDeceasedCount,
          skippedExpelledCount,
          skippedCooldownCount,
          skippedIneligibleCount,
          sentMemberIds,
          updatedReminders,
          sentAt: now,
          message: cancelled
            ? `Slanje je zaustavljeno. Poslano ${sentCount} od ${total} obavijesti.${errorCount > 0 ? ` Neuspjelo: ${errorCount}.` : ''}`
            : `Uspješno poslano ${sentCount} ${reminderStage === 2 ? 'drugih podsjetnika' : 'obavijesti'}.${errorCount > 0 ? ` Neuspjelo: ${errorCount}.` : ''}${skipText}`,
          details: errorsList,
        },
      }
    }

    if (stream) {
      return createNdjsonStreamResponse(async (emit) => {
        const outcome = await runSending(emit)
        if (!outcome.payload.success) {
          emit({ type: 'error', error: outcome.payload.error, details: outcome.payload.details })
          return
        }
        emit({
          type: 'done',
          cancelled: Boolean(outcome.cancelled),
          sent: outcome.payload.count,
          failed: outcome.payload.errors,
          skipped: totalSkipped,
          processed: (outcome.payload.count || 0) + (outcome.payload.errors || 0),
          total: membersToNotify.length,
          finishedAt: new Date().toISOString(),
          result: outcome.payload,
        })
      })
    }

    const outcome = await runSending()
    return NextResponse.json(outcome.payload, { status: outcome.status })
  } catch (error: any) {
    if (error instanceof DoNotContactBlockedError) {
      return NextResponse.json({ error: error.message }, { status: 403 })
    }
    console.error('Payment notification error:', error)
    return NextResponse.json({ error: error.message || 'Interna greška poslužitelja.' }, { status: 500 })
  }
}
