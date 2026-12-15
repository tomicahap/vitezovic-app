import crypto from 'crypto'
import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService, getAppDb } from '@/lib/database'
import { SettingsService } from '@/src/services/settings-service'
import {
  sendEmail,
  hasConfiguredEmailTransport,
  resolveDefaultSenderEmail,
} from '@/lib/mail'
import { buildHrdMasterEmail, escapeHtml } from '@/lib/hrd-email-system'
import { getNextSequentialMemberNumber } from '@/lib/member-numbering'
import { inspectMemberDate } from '@/lib/date-validation'
import { hashPassword } from '@/lib/password-hash'
import { formatDateDMY, formatDateTimeDMY } from '@/lib/utils'
import {
  getMissingMemberFields,
  SINGLE_USE_LINK_EMAIL_NOTICE_HTML,
  SINGLE_USE_LINK_EMAIL_NOTICE_PLAIN,
} from '@/lib/member-missing-fields'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function parseResearchAreasInput(raw: any): string[] {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '').trim()).filter(Boolean)
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return []
    if (trimmed.startsWith('[')) {
      try {
        const parsed = JSON.parse(trimmed)
        if (Array.isArray(parsed)) {
          return parsed.map((x) => String(x || '').trim()).filter(Boolean)
        }
      } catch {}
    }
    return trimmed
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  }
  return []
}

function buildInitials(name: string): string {
  return (
    name
      .trim()
      .split(/\s+/)
      .map((n) => n[0] || '')
      .filter(Boolean)
      .join('')
      .toUpperCase()
      .slice(0, 6) || 'CL'
  )
}

function normalizeOptionalDate(val: any): string {
  if (val === undefined || val === null) return ''
  const s = String(val).trim()
  if (!s) return ''
  const inspected = inspectMemberDate(s)
  return inspected.isoDate || s
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, any>

    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const email = typeof body.email === 'string' ? body.email.trim() : ''
    const emailLower = email.toLowerCase()
    const statuteAccepted = body.statuteAccepted === true || body.statuteAccepted === 'true' || body.statuteAccepted === 1

    if (!name) {
      return NextResponse.json(
        { error: 'Ime i prezime je obvezno polje.' },
        { status: 400 }
      )
    }

    if (!emailLower || !EMAIL_REGEX.test(emailLower)) {
      return NextResponse.json(
        { error: 'Unesite ispravnu adresu e-pošte.' },
        { status: 400 }
      )
    }

    if (!statuteAccepted) {
      return NextResponse.json(
        {
          error:
            'Za podnošenje pristupnice obvezno je prihvatiti Statut, etički kodeks te prava i obveze člana HRD-a „Pavao Ritter Vitezović”.',
        },
        { status: 400 }
      )
    }

    const db = getAppDb()
    const nowIso = new Date().toISOString()
    const todayIso = nowIso.split('T')[0]

    const researchAreasArr = parseResearchAreasInput(body.researchAreas)
    const researchAreasJson = JSON.stringify(researchAreasArr)
    const birthDateIso = normalizeOptionalDate(body.birthDate)
    const phone = typeof body.phone === 'string' ? body.phone.trim() : ''
    const landlinePhone = typeof body.landlinePhone === 'string' ? body.landlinePhone.trim() : ''
    const maidenName = typeof body.maidenName === 'string' ? body.maidenName.trim() : ''
    const oib = typeof body.oib === 'string' ? body.oib.trim() : ''
    const birthPlace = typeof body.birthPlace === 'string' ? body.birthPlace.trim() : ''
    const birthCountry = typeof body.birthCountry === 'string' ? body.birthCountry.trim() : ''
    const address = typeof body.address === 'string' ? body.address.trim() : ''
    const occupation = typeof body.occupation === 'string' ? body.occupation.trim() : ''
    const workExperience = typeof body.workExperience === 'string' ? body.workExperience.trim() : ''
    const hobbiesSkills = typeof body.hobbiesSkills === 'string' ? body.hobbiesSkills.trim() : ''
    const foreignLanguages = typeof body.foreignLanguages === 'string' ? body.foreignLanguages.trim() : ''
    const note = typeof body.note === 'string' ? body.note.trim() : ''
    const initials = buildInitials(name)
    const accessRightsJson = JSON.stringify({
      digital_library: { view: true, edit: false },
      library_only: true,
    })
    const placeholderPasswordHash = hashPassword(crypto.randomBytes(24).toString('hex'))

    const source =
      typeof body.source === 'string' && body.source.trim() === 'web_pristupnica'
        ? 'web_pristupnica'
        : 'knjiznica'
    const sourceLabel =
      source === 'web_pristupnica'
        ? 'Mrežna pristupnica (/pristupnica)'
        : 'Digitalna knjižnica (/knjiznica)'

    const missingFields = getMissingMemberFields({
      name,
      email,
      maidenName,
      oib,
      birthDate: birthDateIso,
      birthPlace,
      birthCountry,
      phone,
      landlinePhone,
      address,
      occupation,
      workExperience,
      hobbiesSkills,
      foreignLanguages,
      researchAreas: researchAreasArr,
      joinDate: todayIso,
    })
    const hasMissingFields = missingFields.length > 0
    const dataFormToken = hasMissingFields
      ? crypto.randomBytes(24).toString('hex')
      : null

    let createdMemberId = 0
    let assignedNumber = '001'

    try {
      const insertTx = db.transaction(() => {
        const existing = db
          .prepare('SELECT id, membership_application_status FROM members WHERE lower(trim(email)) = ? LIMIT 1')
          .get(emailLower) as any

        if (existing) {
          const isPending = String(existing.membership_application_status || '') === 'pending_payment'
          const err: any = new Error(
            isPending
              ? 'Pristupnica s ovom adresom e-pošte već je zaprimljena i čeka evidenciju uplate članarine te odobrenje administratora.'
              : 'Korisnik s ovom adresom e-pošte već je evidentiran u bazi članova. Ako ste već član, upotrijebite opciju „Zatraži pristup”.'
          )
          err.statusCode = 409
          throw err
        }

        const existingRows = db
          .prepare('SELECT id, name, email, role, membershipNumber, registryNumber, joinDate FROM members')
          .all() as any[]

        const nextSeq = getNextSequentialMemberNumber(existingRows)
        assignedNumber = nextSeq.formatted

        const result = db
          .prepare(
            `INSERT INTO members (
               name, email, initials, phone, landline_phone, maiden_name, oib,
               birthDate, birth_place, birth_country, address, occupation,
               work_experience, hobbies_skills, foreign_languages,
               membershipNumber, registryNumber, status, paymentStatus, joinDate,
               researchAreas, research_areas, additionalAreas, functions, note,
               avatar, role, payments, honorary, exemptFromPayment, expelled, deceased,
               accessRights, access_rights, password, is_temp_password, status_clana,
               statute_accepted, statute_accepted_at, membership_application_status,
               data_form_token, data_form_single_use, data_form_sent_at
             ) VALUES (
               ?, ?, ?, ?, ?, ?, ?,
               ?, ?, ?, ?, ?,
               ?, ?, ?,
               ?, ?, 'pending', 'pending', ?,
               ?, ?, 0, '[]', ?,
               '/placeholder.svg', 'member', '[]', 0, 0, 0, 0,
               ?, ?, ?, 1, 'NA ČEKANJU',
               1, ?, 'pending_payment',
               ?, ?, ?
             )`
          )
          .run(
            name,
            email,
            initials,
            phone || null,
            landlinePhone || null,
            maidenName || null,
            oib || null,
            birthDateIso || null,
            birthPlace || null,
            birthCountry || null,
            address || null,
            occupation || null,
            workExperience || null,
            hobbiesSkills || null,
            foreignLanguages || null,
            assignedNumber,
            assignedNumber,
            todayIso,
            researchAreasJson,
            researchAreasJson,
            note || null,
            accessRightsJson,
            accessRightsJson,
            placeholderPasswordHash,
            nowIso,
            dataFormToken,
            dataFormToken ? 1 : 0,
            dataFormToken ? nowIso : null
          )

        createdMemberId = Number(result.lastInsertRowid)
      })

      insertTx()
    } catch (txErr: any) {
      if (txErr?.statusCode === 409) {
        return NextResponse.json({ error: txErr.message }, { status: 409 })
      }
      throw txErr
    }

    // Slanje automatskog e-maila sa svim podacima pristupnice, eventualnim linkom za dopunu te uputama za uplatu
    const settingsService = new SettingsService()
    const settings = (await settingsService.getSettings()) as any

    const host =
      request.headers.get('x-forwarded-host') ||
      request.headers.get('host') ||
      request.nextUrl.host
    const protocol =
      request.headers.get('x-forwarded-proto') || (host.includes('localhost') ? 'http' : 'https')
    const origin = `${protocol}://${host}`
    const dataFormUrl = dataFormToken
      ? `${origin}/dopuna-podataka/${dataFormToken}`
      : null

    let emailSent = false
    let emailWarning: string | null = null

    if (settings && hasConfiguredEmailTransport(settings)) {
      try {
        const inlineAttachments: Array<{
          filename: string
          content: Buffer
          contentType: string
          cid?: string
          contentDisposition?: 'inline' | 'attachment'
        }> = []

        let slipBase64 = ''
        if (settings.paymentSlipUrl) {
          const match = String(settings.paymentSlipUrl).match(/^data:([^;,]+);base64,([\s\S]+)$/i)
          const slipMime = match ? match[1].toLowerCase() : 'image/png'
          slipBase64 = match
            ? match[2].replace(/\s+/g, '')
            : String(settings.paymentSlipUrl).includes(',')
              ? String(settings.paymentSlipUrl).split(',')[1].replace(/\s+/g, '')
              : ''
          if (slipBase64) {
            inlineAttachments.push({
              filename: 'uplatnica.png',
              content: Buffer.from(slipBase64, 'base64'),
              contentType: slipMime,
              cid: 'uplatnica_cid',
              contentDisposition: 'inline',
            })
          }
        }

        let qrBase64 = ''
        if (settings.paymentQrUrl) {
          const match = String(settings.paymentQrUrl).match(/^data:([^;,]+);base64,([\s\S]+)$/i)
          const qrMime = match ? match[1].toLowerCase() : 'image/png'
          qrBase64 = match
            ? match[2].replace(/\s+/g, '')
            : String(settings.paymentQrUrl).includes(',')
              ? String(settings.paymentQrUrl).split(',')[1].replace(/\s+/g, '')
              : ''
          if (qrBase64) {
            inlineAttachments.push({
              filename: 'barkod_za_uplatu.png',
              content: Buffer.from(qrBase64, 'base64'),
              contentType: qrMime,
              cid: 'qr_cid',
              contentDisposition: 'inline',
            })
          }
        }

        const summaryRows: Array<[string, string]> = [
          ['Ime i prezime', name],
          ['Djevojačko prezime', maidenName || 'nije upisano'],
          ['E-mail adresa', email],
          ['OIB', oib || 'nije upisano'],
          ['Datum rođenja', birthDateIso ? formatDateDMY(birthDateIso) : 'nije upisano'],
          [
            'Mjesto i država rođenja',
            [birthPlace, birthCountry].filter(Boolean).join(', ') || 'nije upisano',
          ],
          ['Mobitel', phone || 'nije upisano'],
          ['Fiksni telefon', landlinePhone || 'nije upisano'],
          ['Adresa stanovanja', address || 'nije upisano'],
          ['Zanimanje / struka', occupation || 'nije upisano'],
          ['Strani jezici', foreignLanguages || 'nije upisano'],
          ['Radno iskustvo', workExperience || 'nije upisano'],
          ['Hobiji i vještine', hobbiesSkills || 'nije upisano'],
          [
            'Istraživačka područja',
            researchAreasArr.length > 0 ? researchAreasArr.join(', ') : 'nije upisano',
          ],
          ['Napomena', note || 'nije upisano'],
          ['Statut i etički kodeks', 'Prihvaćeno (www.rodoslovlje.hr)'],
        ]

        const summaryTableHtml = `
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #FFFFFF; border: 1px solid #E2E8F0; margin-bottom: 16px;">
            <tr>
              <td colspan="2" style="background-color: #1E3A5F; color: #FFFFFF; padding: 10px 14px; font-family: Georgia, 'Times New Roman', serif; font-size: 14px; font-weight: bold;">
                Pregled zaprimljenih podataka iz Vaše pristupnice
              </td>
            </tr>
            ${summaryRows
              .map(
                ([label, value]) => `
              <tr>
                <td width="38%" style="padding: 8px 12px; border-top: 1px solid #E2E8F0; background-color: #F8FAFC; font-family: Arial, Helvetica, sans-serif; font-size: 12px; font-weight: bold; color: #1E3A5F; vertical-align: top;">
                  ${escapeHtml(label)}
                </td>
                <td width="62%" style="padding: 8px 12px; border-top: 1px solid #E2E8F0; font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: ${
                  value === 'nije upisano' ? '#64748B' : '#1F2937'
                }; vertical-align: top;">
                  ${escapeHtml(value)}
                </td>
              </tr>`
              )
              .join('')}
          </table>`

        const missingFieldsHtml =
          hasMissingFields && dataFormUrl
            ? `
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #FEFCE8; border: 1px solid #E2E8F0; border-left: 4px solid #D97706; margin-bottom: 16px;">
            <tr>
              <td style="padding: 14px 16px; font-family: Arial, Helvetica, sans-serif; font-size: 13px; color: #1F2937;">
                <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 14px; font-weight: bold; color: #7C2D12; margin-bottom: 6px;">
                  Dopuna podataka koji nedostaju u kartonu
                </div>
                <div style="margin-bottom: 8px;">
                  Sljedeća polja ostala su nepopunjena prilikom prijave:
                  <strong>${escapeHtml(missingFields.map((f) => f.label).join(', '))}</strong>.
                </div>
                <div style="margin-bottom: 8px;">
                  Možete ih dopuniti putem Vaše osobne jednokratne poveznice:<br/>
                  <a href="${escapeHtml(dataFormUrl)}" style="color: #1F77C5; font-weight: bold; word-break: break-all;">${escapeHtml(dataFormUrl)}</a>
                </div>
                ${SINGLE_USE_LINK_EMAIL_NOTICE_HTML}
              </td>
            </tr>
          </table>`
            : ''

        const paymentInstructionsHtml = `
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; border-left: 4px solid #1E3A5F; margin-bottom: 16px;">
            <tr>
              <td style="padding: 14px 16px; font-family: Arial, Helvetica, sans-serif; font-size: 13px; color: #1F2937; line-height: 1.6;">
                <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 14px; font-weight: bold; color: #7C2D12; margin-bottom: 6px;">
                  Uputa za uplatu godišnje članarine
                </div>
                <div><strong>Primatelj:</strong> Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”</div>
                <div><strong>Opis / svrha plaćanja:</strong> Članarina — ${escapeHtml(name)} (Br. ${escapeHtml(assignedNumber)})</div>
                <div><strong>Rok i aktivacija:</strong> Nakon što uplata bude vidljiva na računu Društva, administrator će odobriti Vaš zahtjev te ćete na ovu adresu e-pošte primiti poveznicu za aktivaciju i ulaz u Digitalnu knjižnicu.</div>
              </td>
            </tr>
          </table>`

        let embedHtml = summaryTableHtml + missingFieldsHtml + paymentInstructionsHtml
        if (qrBase64) {
          embedHtml += `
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
        if (slipBase64) {
          embedHtml += `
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

        const emailSubject =
          'Zaprimljena pristupnica, pregled podataka i upute za uplatu članarine — HRD „Pavao Ritter Vitezović”'
        const emailBody =
          'Zahvaljujemo na ispunjenoj pristupnici i zanimanju za članstvo u Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović”.\n\n' +
          'Vaši podaci uspješno su evidentirani zajedno s prihvatom Statuta, etičkog kodeksa te prava i obveza člana (dostupnih na www.rodoslovlje.hr). U nastavku ove poruke dostavljamo Vam cjeloviti pregled zaprimljenih podataka.\n\n' +
          (hasMissingFields && dataFormUrl
            ? `Ako želite naknadno dopuniti prazna polja (${missingFields.map((f) => f.label).join(', ')}), upotrijebite svoju jednokratnu poveznicu:\n${dataFormUrl}\n\n${SINGLE_USE_LINK_EMAIL_NOTICE_PLAIN}\n\n`
            : '') +
          'Kako bismo dovršili upis i aktivirali Vaš pristup Digitalnoj knjižnici Društva, molimo izvršite uplatu godišnje članarine prema uplatnici i 2D barkodu u nastavku. Nakon što evidentiramo uplatu, administrator će odobriti pristup i aktivirati Vaše članstvo, o čemu ćete odmah dobiti obavijest e-poštom.'

        const infoBoxHtml = `
          <div>Kandidat / član: <strong>${escapeHtml(name)}</strong></div>
          <div>Dodijeljeni redni broj / broj u matici: <strong>${escapeHtml(assignedNumber)}</strong></div>
          <div>Datum prijave: <strong>${escapeHtml(formatDateDMY(todayIso))}</strong></div>
          <div>Status zahtjeva: <strong style="color: #7C2D12;">Čeka evidenciju uplate članarine i odobrenje administratora</strong></div>
        `

        const built = buildHrdMasterEmail({
          templateType: 'informacije_clanstvo',
          title: emailSubject,
          greeting: `Poštovani/a ${name},`,
          bodyTextOrHtml: emailBody,
          infoBoxTitle: 'Podaci o Vašoj pristupnici',
          infoBoxHtml,
          extraContentHtml: embedHtml || undefined,
          closingText:
            'Nakon evidencije uplate i aktivacije članstva, na ovu adresu e-pošte primit ćete poveznicu za pristup Digitalnoj knjižnici.',
          settings,
        })

        await sendEmail({
          to: email,
          subject: emailSubject,
          body: built.plainText,
          html: built.html,
          config: settings,
          attachments: [...inlineAttachments, ...built.inlineAttachments],
        })

        emailSent = true
      } catch (mailErr: any) {
        console.error('[Library Apply Membership Mail Error]:', mailErr)
        emailWarning = mailErr?.message || 'Slanje e-maila za uplatu nije uspjelo.'
      }

      // Obavijest administratoru e-poštom da imamo novog člana na čekanju
      try {
        const adminEmail = resolveDefaultSenderEmail(settings)
        if (adminEmail) {
          const memberCardUrl = `${origin}/members/${createdMemberId}`
          const adminSubject = `Nova prijava za članstvo: ${name} (Br. ${assignedNumber}) — HRD „Pavao Ritter Vitezović”`
          const adminBody =
            `Zaprimljena je nova pristupnica za članstvo u Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović”.\n\n` +
            `Kandidat je pohranjen u registar sa statusom „Na čekanju” i automatski je dobio e-mail sa sažetkom podataka i uputama za uplatu članarine.\n\n` +
            `Nakon provjere i evidentiranja uplate članarine, kliknite na donju poveznicu za otvaranje kartona člana i aktivaciju članstva.`

          const adminInfoHtml = `
            <div>Ime i prezime: <strong>${escapeHtml(name)}</strong></div>
            <div>E-pošta: <strong>${escapeHtml(email)}</strong></div>
            <div>Mobitel: <strong>${escapeHtml(phone || '—')}</strong></div>
            <div>Redni broj / matica: <strong>${escapeHtml(assignedNumber)}</strong></div>
            <div>Izvor prijave: <strong>${escapeHtml(sourceLabel)}</strong></div>
            <div>Datum i vrijeme prijave: <strong>${escapeHtml(formatDateTimeDMY(nowIso))}</strong></div>
            <div>E-mail kandidatu: <strong>${emailSent ? 'Poslan sa svim podacima i uputama za uplatu' : 'Nije poslan (' + escapeHtml(emailWarning || 'greška') + ')'}</strong></div>
          `

          const adminBuilt = buildHrdMasterEmail({
            templateType: 'informacije_clanstvo',
            title: adminSubject,
            greeting: 'Poštovani administratore,',
            bodyTextOrHtml: adminBody,
            infoBoxTitle: 'Podaci o novom kandidatu za članstvo',
            infoBoxHtml: adminInfoHtml,
            ctaText: 'Otvori karton novog člana',
            ctaUrl: memberCardUrl,
            closingText: 'Ova obavijest je automatski generirana u sustavu Rodoslovac.',
            settings,
          })

          await sendEmail({
            to: adminEmail,
            subject: adminSubject,
            body: adminBuilt.plainText,
            html: adminBuilt.html,
            config: settings,
            attachments: adminBuilt.inlineAttachments,
          })
        }
      } catch (adminMailErr) {
        console.error('[Apply Membership Admin Notification Mail Error]:', adminMailErr)
      }
    } else {
      emailWarning = 'Slanje e-pošte trenutno nije konfigurirano u postavkama sustava.'
    }

    try {
      DatabaseService.insertLog({
        userId: String(createdMemberId || 'public'),
        userName: name,
        userRole: 'member',
        action:
          source === 'web_pristupnica'
            ? 'Nova pristupnica (web registracija)'
            : 'Nova pristupnica putem Digitalne knjižnice',
        details: `Kandidat ${name} (${email}) podnio je pristupnicu putem ${sourceLabel} (Redni br. / Matica: ${assignedNumber}). Statut prihvaćen. E-mail za uplatu: ${emailSent ? 'poslan' : 'nije poslan'}.`,
        timestamp: nowIso,
      })
    } catch {}

    return NextResponse.json({
      success: true,
      memberId: createdMemberId,
      membershipNumber: assignedNumber,
      registryNumber: assignedNumber,
      emailSent,
      emailWarning,
      hasMissingFields,
      message: emailSent
        ? `Pristupnica je uspješno zaprimljena (Redni broj i matica: ${assignedNumber}). Na ${email} poslani su svi podaci i upute za uplatu članarine s uplatnicom i QR kodom.`
        : `Pristupnica je uspješno zaprimljena (Redni broj i matica: ${assignedNumber}), ali automatsko slanje e-maila nije uspjelo. Obratite se administratoru društva.`,
    })
  } catch (error: any) {
    console.error('[Library Apply Membership POST Error]:', error)
    return NextResponse.json(
      { error: error?.message || 'Pogreška pri spremanju pristupnice.' },
      { status: 500 }
    )
  }
}
