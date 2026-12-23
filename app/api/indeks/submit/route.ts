import { NextRequest, NextResponse } from 'next/server'
import {
  checkRateLimit,
  getClientIp,
  isHoneypotTriggered,
  verifyTurnstileIfConfigured,
} from '@/lib/karta/security'
import { computeVisitorHash, recordAnalyticsEvent } from '@/lib/analytics/db'
import {
  createIndeksSubmission,
  saveIndeksUploadedFile,
  updateIndeksSubmission,
  type SavedIndeksFile,
} from '@/lib/indeks/service'
import {
  sendIndeksSubmissionToSociety,
  sendIndeksSubmitterConfirmation,
} from '@/lib/indeks/emails'

export const dynamic = 'force-dynamic'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

function isValidHttpUrl(raw: string): boolean {
  if (!raw) return false
  try {
    const u = new URL(raw)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request)
    const rl = checkRateLimit(`indeks_submit:${ip}`, 8, 60 * 60 * 1000)
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Previše zahtjeva. Pokušajte ponovno za ${Math.ceil(rl.retryAfterSec / 60)} min.` },
        { status: 429 }
      )
    }

    const formData = await request.formData().catch(() => null)
    if (!formData) {
      return NextResponse.json({ error: 'Neispravan oblik prijave (očekuje se multipart/form-data).' }, { status: 400 })
    }

    // Honeypot zaštita protiv robota
    const hpObj = {
      website: String(formData.get('website') || ''),
      hp_field: String(formData.get('hp_field') || ''),
    }
    if (isHoneypotTriggered(hpObj)) {
      return NextResponse.json({ ok: true, message: 'Hvala na prijavi.' })
    }

    const turnstileToken = String(formData.get('turnstile_token') || '').trim()
    const tsCheck = await verifyTurnstileIfConfigured(turnstileToken, ip)
    if (!tsCheck.ok) {
      return NextResponse.json({ error: tsCheck.error || 'Sigurnosna provjera nije uspjela.' }, { status: 400 })
    }

    const firstName = String(formData.get('first_name') || '').trim().slice(0, 100)
    const lastName = String(formData.get('last_name') || '').trim().slice(0, 100)
    const email = String(formData.get('email') || '').trim().toLowerCase().slice(0, 160)
    const phone = String(formData.get('phone') || '').trim().slice(0, 60)
    const city = String(formData.get('city') || '').trim().slice(0, 120)
    const software = String(formData.get('software') || '').trim().slice(0, 120)
    const note = String(formData.get('note') || '').trim().slice(0, 3000)
    const fileLink = String(formData.get('file_link') || '').trim().slice(0, 600)
    const gdprRaw = String(formData.get('gdpr_consent') || '').trim().toLowerCase()
    const gdprConsent = gdprRaw === '1' || gdprRaw === 'true' || gdprRaw === 'on'

    if (firstName.length < 2) {
      return NextResponse.json({ error: 'Molimo unesite ime (najmanje 2 znaka).' }, { status: 400 })
    }
    if (lastName.length < 2) {
      return NextResponse.json({ error: 'Molimo unesite prezime (najmanje 2 znaka).' }, { status: 400 })
    }
    if (!EMAIL_RE.test(email)) {
      return NextResponse.json({ error: 'Molimo unesite valjanu e-mail adresu.' }, { status: 400 })
    }
    if (!gdprConsent) {
      return NextResponse.json(
        { error: 'Potrebno je potvrditi privolu za obradu podataka i prosljeđivanje datoteke društvu.' },
        { status: 400 }
      )
    }

    const rawFile = formData.get('file')
    const hasUploadedFile = rawFile instanceof File && rawFile.size > 0

    if (!hasUploadedFile && !fileLink) {
      return NextResponse.json(
        { error: 'Priložite GEDCOM / ZIP / rodoslovnu datoteku ili unesite poveznicu za preuzimanje veće datoteke.' },
        { status: 400 }
      )
    }
    if (fileLink && !isValidHttpUrl(fileLink)) {
      return NextResponse.json(
        { error: 'Poveznica za preuzimanje mora započinjati s http:// ili https://.' },
        { status: 400 }
      )
    }

    let savedFile: SavedIndeksFile | null = null
    if (hasUploadedFile) {
      try {
        savedFile = await saveIndeksUploadedFile(rawFile as File)
      } catch (fileErr: any) {
        return NextResponse.json(
          { error: fileErr?.message || 'Pogreška pri pohrani učitane datoteke.' },
          { status: 400 }
        )
      }
    }

    const ua = request.headers.get('user-agent') || ''
    const visitorHash = computeVisitorHash(ip, ua)

    const submission = createIndeksSubmission({
      first_name: firstName,
      last_name: lastName,
      email,
      phone,
      city,
      software,
      note,
      file_link: fileLink,
      original_filename: savedFile?.originalFilename || '',
      stored_filename: savedFile?.storedFilename || '',
      file_url: savedFile?.fileUrl || '',
      file_size: savedFile?.fileSize || 0,
      file_mime: savedFile?.fileMime || '',
      file_ext: savedFile?.fileExt || '',
      gdpr_consent: true,
      submitter_ip_hash: visitorHash,
    })

    // 1. Slanje prijave i datoteke društvu
    let mailSent = false
    let attachedInMail = false
    let mailRecipient = ''
    let mailError = ''
    try {
      const sent = await sendIndeksSubmissionToSociety({
        submission,
        fileBuffer: savedFile?.buffer || null,
      })
      mailSent = true
      attachedInMail = sent.attachedFile
      mailRecipient = sent.recipient
    } catch (err: any) {
      mailError = String(err?.message || 'Nepoznata pogreška pri slanju e-maila.').slice(0, 500)
      console.error('[POST /api/indeks/submit] Greška pri slanju e-maila društvu:', err)
    }

    // 2. Potvrda primitka pošiljatelju
    let confirmationSent = false
    try {
      await sendIndeksSubmitterConfirmation({ submission })
      confirmationSent = true
    } catch (err) {
      console.warn('[POST /api/indeks/submit] Greška pri slanju potvrde pošiljatelju:', err)
    }

    updateIndeksSubmission(submission.id, {
      mail_sent: mailSent ? 1 : 0,
      mail_sent_at: mailSent ? new Date().toISOString() : null,
      mail_recipient: mailRecipient,
      mail_attached_file: attachedInMail ? 1 : 0,
      mail_error: mailError,
      confirmation_sent: confirmationSent ? 1 : 0,
    })

    // 3. Evidencija u jedinstvenoj analitici (/metrics)
    try {
      recordAnalyticsEvent({
        projectSlug: 'rodoslovni_indeks',
        eventType: 'indeks_submission',
        eventLabel: savedFile?.fileExt || 'link',
        visitorHash,
        sessionId: String(formData.get('session_id') || visitorHash).slice(0, 80),
        meta: {
          hasFile: Boolean(savedFile),
          size: savedFile?.fileSize || 0,
        },
      })
    } catch {}

    return NextResponse.json({
      ok: true,
      id: submission.id,
      mailSent,
      attachedInMail,
      confirmationSent,
      originalFilename: savedFile?.originalFilename || null,
    })
  } catch (err: any) {
    console.error('[POST /api/indeks/submit] Greška:', err)
    return NextResponse.json(
      { error: err?.message || 'Došlo je do pogreške pri zaprimanju prijave.' },
      { status: 500 }
    )
  }
}
