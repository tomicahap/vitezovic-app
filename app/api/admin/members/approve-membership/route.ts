import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService, getAppDb } from '@/lib/database'
import { SettingsService } from '@/src/services/settings-service'
import { sendEmail, hasConfiguredEmailTransport, resolveDefaultSenderEmail } from '@/lib/mail'
import { buildHrdMasterEmail, escapeHtml } from '@/lib/hrd-email-system'
import { formatDoNotContactError } from '@/lib/do-not-contact'
import { hashPassword } from '@/lib/password-hash'
import { parseAccessRights } from '@/lib/inquiry-permissions'
import { resolveServerSenderIdentity } from '@/lib/sender-role-server'
import { getVerifiedSession } from '@/lib/session-auth'
import { extractActor } from '@/lib/trash'
import { isAdminRecord } from '@/src/services/member-service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const CMS_OTHER_MODULE_KEYS = [
  'members',
  'meetings',
  'projects',
  'finances',
  'library',
  'archive',
  'drive',
  'logs',
  'reports',
  'contacts',
  'lectures',
  'links',
  'gmail',
  'chronicle',
  'polls',
  'notifications',
  'research_inquiries',
  'research_inquiries_zaprimljeno',
  'research_inquiries_uradu',
  'research_inquiries_zavrseno',
]

export async function POST(request: NextRequest) {
  const session = getVerifiedSession(request)
  if (!session || String(session.role || '').trim().toLowerCase() !== 'admin') {
    return NextResponse.json(
      { error: 'Pristup odbijen. Odobravanje članstva dopušteno je isključivo administratoru.' },
      { status: 403 }
    )
  }

  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, any>
    const memberId = Number(body.memberId)
    const testOnly = Boolean(body.testOnly)
    const testEmail = typeof body.testEmail === 'string' ? body.testEmail.trim() : ''

    if (!Number.isFinite(memberId) || memberId <= 0) {
      return NextResponse.json(
        { error: 'Nedostaje valjani identifikator člana (memberId).' },
        { status: 400 }
      )
    }

    const db = getAppDb()
    const member = db.prepare('SELECT * FROM members WHERE id = ? LIMIT 1').get(memberId) as any
    if (!member || isAdminRecord(member)) {
      return NextResponse.json({ error: 'Član nije pronađen.' }, { status: 404 })
    }

    if (!testOnly && (member.do_not_contact === 1 || member.do_not_contact === true)) {
      return NextResponse.json(
        {
          error: formatDoNotContactError([
            {
              id: member.id,
              name: member.name || '',
              email: member.email || '',
              doNotContactDate: member.do_not_contact_date || '',
              doNotContactNote: member.do_not_contact_note || '',
            },
          ]),
        },
        { status: 403 }
      )
    }

    const settingsService = new SettingsService()
    const settings = (await settingsService.getSettings()) as any
    if (!settings || !hasConfiguredEmailTransport(settings)) {
      return NextResponse.json(
        {
          error:
            'Slanje e-pošte nije konfigurirano u postavkama sustava (Google Workspace ili SMTP).',
        },
        { status: 400 }
      )
    }

    const actor = extractActor(request, body)
    const sender = resolveServerSenderIdentity(
      {
        userId: actor.id,
        userName: actor.name,
        userEmail: actor.email,
        userRole: 'admin',
      },
      settings
    )

    const host =
      request.headers.get('x-forwarded-host') ||
      request.headers.get('host') ||
      request.nextUrl.host
    const protocol =
      request.headers.get('x-forwarded-proto') || (host.includes('localhost') ? 'http' : 'https')
    const origin = `${protocol}://${host}`

    const invitationToken = testOnly ? 'test-pregled' : crypto.randomBytes(32).toString('hex')
    const tokenExpiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
    const accessUrl = `${origin}/pozivnica/${invitationToken}?next=/knjiznica`
    const libraryPortalUrl = `${origin}/knjiznica`

    const emailSubject =
      'Članstvo aktivirano — pristup Digitalnoj knjižnici HRD „Pavao Ritter Vitezović”'
    const emailBody =
      'Sa zadovoljstvom Vas obavještavamo da je Vaša uplata članarine evidentirana te da je administrator odobrio i aktivirao Vaše članstvo u Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović”.\n\n' +
      'Sada možete pregledavati i pretraživati Digitalnu knjižnicu Društva. Klikom na donju poveznicu automatski ćete se prijaviti u knjižnicu i odmah postaviti svoju novu osobnu lozinku.'

    const infoBoxHtml = `
      <div style="margin-bottom: 6px;">Član: <strong>${escapeHtml(member.name)}</strong>${
        member.registryNumber
          ? ` • Redni br. / Matica: <strong>${escapeHtml(member.registryNumber)}</strong>`
          : ''
      }</div>
      <div style="margin-bottom: 6px;">Korisničko ime (E-pošta): <code style="background: #FFFFFF; padding: 2px 7px; border: 1px solid #E2E8F0; color: #1E3A5F; font-weight: bold;">${escapeHtml(member.email)}</code></div>
      <div style="margin-bottom: 6px;"><strong>Poveznica za prvi ulaz i postavljanje lozinke:</strong><br/><a href="${escapeHtml(accessUrl)}" style="color: #1F77C5; font-weight: bold; word-break: break-all;">${escapeHtml(accessUrl)}</a></div>
      <div style="font-size: 12px; color: #475569;">Nakon postavljanja lozinke, Digitalnoj knjižnici uvijek pristupate na adresi <a href="${escapeHtml(libraryPortalUrl)}" style="color: #1F77C5;">${escapeHtml(libraryPortalUrl)}</a>.</div>
    `

    const built = buildHrdMasterEmail({
      templateType: 'informacije_clanstvo',
      title: emailSubject,
      greeting: `Poštovani/a ${member.name},`,
      bodyTextOrHtml: emailBody,
      infoBoxTitle: 'Vaše članstvo je aktivirano',
      infoBoxHtml,
      ctaText: 'Otvori Digitalnu knjižnicu i postavi lozinku',
      ctaUrl: accessUrl,
      closingText: 'Dobro došli u Hrvatsko rodoslovno društvo i našu Digitalnu knjižnicu!',
      settings,
      sender,
    })

    const recipientEmail = testOnly
      ? testEmail || resolveDefaultSenderEmail(settings)
      : member.email
    const finalSubject = testOnly ? `[TEST] ${emailSubject}` : emailSubject

    await sendEmail({
      to: recipientEmail,
      subject: finalSubject,
      body: built.plainText,
      html: built.html,
      config: settings,
      attachments: built.inlineAttachments,
    })

    const nowIso = new Date().toISOString()

    if (!testOnly) {
      const existingRights = parseAccessRights(member.access_rights ?? member.accessRights)
      const hasOtherCmsRights = CMS_OTHER_MODULE_KEYS.some(
        (k) => existingRights[k]?.view === true || existingRights[k]?.edit === true
      )
      const nextRights: Record<string, any> = {
        ...existingRights,
        digital_library: {
          view: true,
          edit: Boolean(existingRights.digital_library?.edit),
        },
      }
      if (
        !hasOtherCmsRights &&
        existingRights.digital_library?.edit !== true &&
        member.role !== 'admin' &&
        member.role !== 'moderator'
      ) {
        nextRights.library_only = true
      } else {
        delete nextRights.library_only
      }
      const nextRightsJson = JSON.stringify(nextRights)

      const passwordHash =
        typeof member.password === 'string' && member.password.trim()
          ? member.password
          : hashPassword(crypto.randomBytes(16).toString('hex'))

      db.prepare(
        `UPDATE members
         SET status = 'active',
             status_clana = 'AKTIVAN',
             membership_application_status = 'approved',
             membership_approved_at = ?,
             membership_approved_by = ?,
             invitationSent = 1,
             invitation_sent_at = ?,
             password = ?,
             is_temp_password = 1,
             invitation_token = ?,
             invitation_token_expires_at = ?,
             accessRights = ?,
             access_rights = ?,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`
      ).run(
        nowIso,
        actor.name || 'Administrator',
        nowIso,
        passwordHash,
        invitationToken,
        tokenExpiresAt,
        nextRightsJson,
        nextRightsJson,
        memberId
      )

      try {
        DatabaseService.insertLog({
          userId: actor.id,
          userName: actor.name,
          userRole: actor.role || 'admin',
          action: 'Odobrenje članstva i pristupa knjižnici',
          details: `Administrator ${actor.name} odobrio je pristup i aktivirao članstvo za ${member.name} (${member.email}, Redni br. ${member.membershipNumber || '—'}). Poslan e-mail s poveznicom za knjižnicu.`,
          timestamp: nowIso,
        })
      } catch {}
    }

    return NextResponse.json({
      success: true,
      testOnly,
      sentTo: recipientEmail,
      approvedAt: testOnly ? null : nowIso,
      message: testOnly
        ? `Testni e-mail odobrenja poslan je na ${recipientEmail}.`
        : `Članstvo je aktivirano za ${member.name} i poslana je obavijest s poveznicom na ${member.email}.`,
    })
  } catch (error: any) {
    console.error('[Approve Membership POST Error]:', error)
    return NextResponse.json(
      { error: error?.message || 'Greška prilikom odobravanja članstva.' },
      { status: 500 }
    )
  }
}
