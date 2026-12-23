import { NextRequest, NextResponse } from 'next/server'
import { MemberService } from '@/src/services/member-service'
import { SettingsService } from '@/src/services/settings-service'
import { sendEmail, hasConfiguredEmailTransport, resolveDefaultSenderEmail } from '@/lib/mail'
import { DatabaseService } from '@/lib/database'
import { buildHrdMasterEmail, escapeHtml } from '@/lib/hrd-email-system'
import { formatDateDMY } from '@/lib/utils'
import { DoNotContactBlockedError, formatDoNotContactError } from '@/lib/do-not-contact'
import { resolveServerSenderIdentity } from '@/lib/sender-role-server'
import { requireModuleAccess } from '@/lib/module-auth-server'

function getRequestIp(request: NextRequest): string {
  const fwd = request.headers.get('x-forwarded-for')
  if (fwd) return fwd.split(',')[0].trim()
  return request.headers.get('x-real-ip') || 'nepoznat'
}

const memberService = new MemberService()
const settingsService = new SettingsService()

export async function POST(request: NextRequest) {
  const auth = requireModuleAccess(request, 'members', {
    requireEdit: true,
    allowMemberAction: 'rodjendanske_cestitke',
  })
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
      return NextResponse.json(
        { error: 'Slanje e-pošte nije konfigurirano u postavkama sustava (Google Workspace ili SMTP).' },
        { status: 400 }
      )
    }

    const body = await request.json()
    const { memberId, customSubject, customBody, sender: rawSender, testOnly, testEmail } = body
    const sender = resolveServerSenderIdentity(rawSender, settings)

    if (!memberId) {
      return NextResponse.json({ error: 'Nedostaje ID člana.' }, { status: 400 })
    }

    const member = await memberService.getMember(Number(memberId))
    if (!member) {
      return NextResponse.json({ error: 'Član nije pronađen.' }, { status: 404 })
    }

    if (!testOnly && member.deceased) {
      return NextResponse.json(
        { error: 'Slanje rođendanske čestitke preminulom članu nije dopušteno.' },
        { status: 403 }
      )
    }

    if (!testOnly && member.doNotContact) {
      return NextResponse.json(
        {
          error: formatDoNotContactError([
            {
              id: member.id,
              name: member.name,
              email: member.email || '',
              doNotContactDate: member.doNotContactDate || '',
              doNotContactNote: member.doNotContactNote || '',
            },
          ]),
        },
        { status: 403 }
      )
    }

    if (!testOnly && (!member.email || !member.email.includes('@'))) {
      return NextResponse.json(
        { error: `${member.name} nema unesenu valjanu email adresu.` },
        { status: 400 }
      )
    }

    const defaultSubject =
      (settings as any).birthdayEmailSubject ||
      'Sretan rođendan želi Vam HRD „Pavao Ritter Vitezović”!'
    const defaultBody =
      (settings as any).birthdayEmailBody ||
      'Poštovani/a {{name}},\n\nU ime Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović” od srca Vam želimo sretan rođendan, puno zdravlja, radosti i uspjeha u daljnjem radu i istraživanju!'

    const rawSubject = customSubject?.trim() || defaultSubject
    const rawBody = customBody?.trim() || defaultBody

    const memberSubject = rawSubject
      .replace(/{{name}}/gi, member.name)
      .replace(/{{ime}}/gi, member.name)

    const memberBody = rawBody
      .replace(/{{name}}/gi, member.name)
      .replace(/{{ime}}/gi, member.name)
      .replace(/{{email}}/gi, member.email || '')

    const built = buildHrdMasterEmail({
      templateType: 'obavijest_clanovima',
      title: memberSubject,
      subtitle: 'Rođendanska čestitka članu Društva',
      bodyTextOrHtml: memberBody,
      infoBoxTitle: `Sretan rođendan, ${member.name}!`,
      infoBoxHtml: `<div>Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” želi Vam sve najbolje povodom Vašeg rođendana${
        member.birthDate ? ` (${escapeHtml(formatDateDMY(member.birthDate, member.birthDate))})` : ''
      }!</div>`,
      settings,
      sender,
    })

    const now = new Date().toISOString()
    const targetRecipient = testOnly
      ? testEmail?.trim() || resolveDefaultSenderEmail(settings)
      : member.email

    await sendEmail({
      to: targetRecipient,
      subject: testOnly ? `[TEST] ${memberSubject}` : memberSubject,
      body: built.plainText,
      html: built.html,
      config: settings,
      attachments: built.inlineAttachments,
    })

    if (!testOnly) {
      try {
        await memberService.updateMember(member.id, {
          lastBirthdayEmailAt: now,
        })
      } catch (dbErr) {
        console.error(`Greška pri ažuriranju datuma rođendanske čestitke za člana ${member.id}:`, dbErr)
      }

      try {
        DatabaseService.insertLog({
          userId: sender?.userId || 'system',
          userName: sender?.userName || 'Administrator',
          userRole: sender?.userRole || 'admin',
          action: 'Slanje rođendanske čestitke',
          details: `Poslana rođendanska čestitka članu: ${member.name} (${member.email}). Predmet: "${memberSubject}"`,
          timestamp: now,
        })
      } catch (logErr) {
        console.error(`Greška pri upisu aktivnosti za rođendansku čestitku člana ${member.id}:`, logErr)
      }
    } else {
      try {
        DatabaseService.insertLog({
          userId: actor.id,
          userName: actor.name,
          userRole: actor.role,
          action: 'Testna rođendanska čestitka',
          details: `Poslana [TEST] rođendanska čestitka (uzorak: ${member.name}) na ${targetRecipient} (IP: ${requestIp}).`,
          timestamp: now,
        })
      } catch {}
    }

    return NextResponse.json({
      success: true,
      testOnly: Boolean(testOnly),
      sentAt: now,
      message: testOnly
        ? `Testna rođendanska čestitka poslana je na ${targetRecipient}!`
        : `Rođendanska čestitka je uspješno poslana na ${member.email}!`,
      warnings: built.warnings,
    })
  } catch (error: any) {
    if (error instanceof DoNotContactBlockedError) {
      return NextResponse.json({ error: error.message }, { status: 403 })
    }
    console.error('Birthday email error:', error)
    return NextResponse.json(
      { error: error.message || 'Interna greška poslužitelja prilikom slanja rođendanske čestitke.' },
      { status: 500 }
    )
  }
}
