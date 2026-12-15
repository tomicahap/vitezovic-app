import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService, getAppDb } from '@/lib/database'
import { SettingsService } from '@/src/services/settings-service'
import { sendEmail, hasConfiguredEmailTransport } from '@/lib/mail'
import { buildHrdMasterEmail, escapeHtml } from '@/lib/hrd-email-system'
import { formatDoNotContactError } from '@/lib/do-not-contact'
import { hashPassword } from '@/lib/password-hash'
import { parseAccessRights } from '@/lib/inquiry-permissions'
import { resolveServerSenderIdentity } from '@/lib/sender-role-server'
import { isAdminRecord } from '@/src/services/member-service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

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
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, any>
    const rawEmail = typeof body.email === 'string' ? body.email.trim() : ''
    const normalizedEmail = rawEmail.toLowerCase()

    if (!normalizedEmail || !EMAIL_REGEX.test(normalizedEmail)) {
      return NextResponse.json(
        { error: 'Unesite ispravnu adresu e-pošte.' },
        { status: 400 }
      )
    }

    const db = getAppDb()
    const member = db
      .prepare('SELECT * FROM members WHERE lower(trim(email)) = ? LIMIT 1')
      .get(normalizedEmail) as any

    if (!member || isAdminRecord(member)) {
      return NextResponse.json(
        {
          error:
            'Navedena adresa e-pošte nije pronađena u evidenciji članova HRD-a. Ako još niste član, kliknite „Želim postati član”.',
          code: 'NOT_MEMBER',
        },
        { status: 404 }
      )
    }

    if (member.deceased === 1 || member.deceased === true) {
      return NextResponse.json(
        { error: 'Za ovaj zapis nije moguće izdati pristup.' },
        { status: 403 }
      )
    }

    if (member.expelled === 1 || member.expelled === true) {
      return NextResponse.json(
        {
          error:
            'Vaše članstvo u Društvu nije aktivno. Obratite se administratoru društva ili ispunite novu pristupnicu.',
        },
        { status: 403 }
      )
    }

    if (String(member.membership_application_status || '').trim() === 'pending_payment') {
      return NextResponse.json(
        {
          error:
            'Vaša pristupnica čeka evidenciju uplate članarine i odobrenje administratora. Nakon odobrenja primit ćete e-mail s poveznicom za pristup knjižnici.',
        },
        { status: 403 }
      )
    }

    if (member.do_not_contact === 1 || member.do_not_contact === true) {
      return NextResponse.json(
        {
          error: formatDoNotContactError([
            {
              id: member.id,
              name: member.name || '',
              email: member.email || rawEmail,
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
            'Slanje e-pošte trenutno nije konfigurirano u sustavu. Obratite se administratoru društva.',
        },
        { status: 503 }
      )
    }

    // Pripremi prava pristupa: zadrži postojeća CMS prava ako postoje, inače dodijeli library_only
    const existingRights = parseAccessRights(member.access_rights ?? member.accessRights)
    const hasOtherCmsRights = CMS_OTHER_MODULE_KEYS.some(
      (k) => existingRights[k]?.view === true || existingRights[k]?.edit === true
    )

    const updatedRights: Record<string, any> = {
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
      updatedRights.library_only = true
    } else {
      delete updatedRights.library_only
    }

    const invitationToken = crypto.randomBytes(32).toString('hex')
    const tokenExpiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    const tempPasswordHash =
      typeof member.password === 'string' && member.password.trim()
        ? member.password
        : hashPassword(crypto.randomBytes(16).toString('hex'))

    const host =
      request.headers.get('x-forwarded-host') ||
      request.headers.get('host') ||
      request.nextUrl.host
    const protocol =
      request.headers.get('x-forwarded-proto') || (host.includes('localhost') ? 'http' : 'https')
    const origin = `${protocol}://${host}`
    const accessUrl = `${origin}/pozivnica/${invitationToken}?next=/knjiznica`
    const libraryPortalUrl = `${origin}/knjiznica`

    const sender = resolveServerSenderIdentity(null, settings)
    const emailSubject = 'Pristup Digitalnoj knjižnici — HRD „Pavao Ritter Vitezović”'
    const emailBody =
      'Zaprimili smo Vaš zahtjev za pristup Digitalnoj knjižnici Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”.\n\n' +
      'Klikom na poveznicu ispod automatski ćete se prijaviti i odmah postaviti svoju novu osobnu lozinku. ' +
      'Nakon postavljanja lozinke otvorit će se Digitalna knjižnica u kojoj možete pretraživati sva digitalizirana izdanja.'

    const infoBoxHtml = `
      <div style="margin-bottom: 8px;"><strong>Korisničko ime (E-pošta):</strong><br/><code style="background: #FFFFFF; padding: 3px 8px; border: 1px solid #E2E8F0; color: #1E3A5F; font-weight: bold; display: inline-block; margin-top: 2px;">${escapeHtml(member.email)}</code></div>
      <div style="margin-bottom: 8px;"><strong>Poveznica za aktivaciju pristupa Digitalnoj knjižnici:</strong><br/><a href="${escapeHtml(accessUrl)}" style="color: #1F77C5; font-weight: bold; word-break: break-all;">${escapeHtml(accessUrl)}</a></div>
      <div style="font-size: 12px; color: #475569; margin-top: 6px;">Poveznica vrijedi 7 dana i jednokratna je. Prilikom prve prijave obvezno je postavljanje vlastite lozinke, a za sve buduće prijave koristite adresu <a href="${escapeHtml(libraryPortalUrl)}" style="color: #1F77C5;">${escapeHtml(libraryPortalUrl)}</a>.</div>
    `

    const built = buildHrdMasterEmail({
      templateType: 'informacije_clanstvo',
      title: emailSubject,
      greeting: `Poštovani/a ${member.name},`,
      bodyTextOrHtml: emailBody,
      infoBoxTitle: 'Podaci za pristup Digitalnoj knjižnici',
      infoBoxHtml,
      ctaText: 'Otvori Digitalnu knjižnicu i postavi lozinku',
      ctaUrl: accessUrl,
      closingText: 'Ugodno istraživanje u Digitalnoj knjižnici Društva!',
      settings,
      sender,
    })

    await sendEmail({
      to: member.email,
      subject: emailSubject,
      body: built.plainText,
      html: built.html,
      config: settings,
      attachments: built.inlineAttachments,
    })

    const nowIso = new Date().toISOString()
    const rightsJson = JSON.stringify(updatedRights)
    db.prepare(
      `UPDATE members
       SET invitationSent = 1,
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
      tempPasswordHash,
      invitationToken,
      tokenExpiresAt,
      rightsJson,
      rightsJson,
      Number(member.id)
    )

    try {
      DatabaseService.insertLog({
        userId: String(member.id),
        userName: member.name || 'Član',
        userRole: member.role || 'member',
        action: 'Zahtjev za pristup Digitalnoj knjižnici',
        details: `Član ${member.name} (${member.email}) zatražio je pristup Digitalnoj knjižnici; poslana aktivacijska poveznica (${updatedRights.library_only ? 'samo knjižnica' : 'član s postojećim pravima'}).`,
        timestamp: nowIso,
      })
    } catch {}

    return NextResponse.json({
      success: true,
      message: `Poveznica za pristup Digitalnoj knjižnici poslana je na ${member.email}. Provjerite svoju e-poštu i postavite lozinku pri prvoj prijavi.`,
    })
  } catch (error: any) {
    console.error('[Library Request Access POST Error]:', error)
    return NextResponse.json(
      { error: error?.message || 'Pogreška pri obradi zahtjeva za pristup.' },
      { status: 500 }
    )
  }
}
