import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getKartaDb } from '@/lib/karta/db'
import { cleanEmailInput, cleanWs } from '@/lib/karta/normalize'
import {
  checkRateLimit,
  getClientIp,
  getPublicBaseUrl,
  isHoneypotTriggered,
  verifyTurnstileIfConfigured,
} from '@/lib/karta/security'
import { generateActionToken } from '@/lib/karta/tokens'
import {
  sendContactRequestRequesterConfirmation,
  sendContactRequestResearcherApproval,
} from '@/lib/karta/emails'
import { computeVisitorHash, recordAnalyticsEvent } from '@/lib/analytics/db'

const reqSchema = z.object({
  ir_code: z.string().min(3).max(20),
  entry_id: z.number().int().positive().optional().nullable(),
  requester_name: z.string().min(2, 'Unesite svoje ime i prezime.').max(140),
  requester_email: z.string().email('Unesite ispravnu e-mail adresu.').max(200),
  requester_phone: z.string().max(60).optional().nullable(),
  message: z.string().min(5, 'Napišite kratku poruku istraživaču (najmanje 5 znakova).').max(2000),
  turnstileToken: z.string().optional().nullable(),
  website: z.string().optional().nullable(),
  hp_field: z.string().optional().nullable(),
})

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request)
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Neispravan zahtjev.' }, { status: 400 })
    }

    if (isHoneypotTriggered(body)) {
      return NextResponse.json({ ok: true, message: 'Zahtjev je zaprimljen.' })
    }

    const rlIp = checkRateLimit(`karta_cr_ip:${ip}`, 10, 60 * 60 * 1000)
    if (!rlIp.allowed) {
      return NextResponse.json(
        { error: 'Prekoračili ste limit zahtjeva za kontakt u sat vremena.' },
        { status: 429 }
      )
    }

    const parsed = reqSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Provjerite unesena polja.' },
        { status: 400 }
      )
    }

    const data = parsed.data
    const turnstile = await verifyTurnstileIfConfigured(data.turnstileToken, ip)
    if (!turnstile.ok) {
      return NextResponse.json({ error: turnstile.error }, { status: 400 })
    }

    const requesterEmail = cleanEmailInput(data.requester_email)
    const rlEm = checkRateLimit(`karta_cr_em:${requesterEmail}`, 5, 60 * 60 * 1000)
    if (!rlEm.allowed) {
      return NextResponse.json(
        { error: 'Poslali ste previše zahtjeva s ove e-mail adrese u sat vremena.' },
        { status: 429 }
      )
    }

    const db = getKartaDb()
    const researcher = db
      .prepare(
        `SELECT id, ir_code, first_name, last_name, email, is_deceased
         FROM map_researchers
         WHERE upper(ir_code) = upper(?) AND status != 'ARCHIVED'
         LIMIT 1`
      )
      .get(cleanWs(data.ir_code)) as any

    if (!researcher) {
      return NextResponse.json({ error: 'Istraživač nije pronađen.' }, { status: 404 })
    }
    if (Boolean(researcher.is_deceased)) {
      return NextResponse.json(
        { error: 'Ovaj istraživač je označen kao preminuo i više ga nije moguće kontaktirati.' },
        { status: 400 }
      )
    }

    let placeName = 'Sva istraživanja'
    let entryId: number | null = null
    if (data.entry_id) {
      const entry = db
        .prepare(
          `SELECT id, place_name FROM map_research_entries
           WHERE id = ? AND researcher_id = ? LIMIT 1`
        )
        .get(data.entry_id, researcher.id) as { id: number; place_name: string } | undefined
      if (entry) {
        entryId = entry.id
        placeName = entry.place_name
      }
    }

    const expiresAt = new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString()
    const requesterName = cleanWs(data.requester_name)
    const requesterPhone = cleanWs(data.requester_phone || '') || null
    const message = String(data.message || '').trim()

    const created = db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO map_contact_requests (
             researcher_id, entry_id, requester_name, requester_email, requester_phone,
             message, source, status, consent_sent_at, expires_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'WEB_FORM', 'AWAITING_RESEARCHER', datetime('now'), ?)`
        )
        .run(
          researcher.id,
          entryId,
          requesterName,
          requesterEmail,
          requesterPhone,
          message,
          expiresAt
        )
      const requestId = Number(info.lastInsertRowid)
      const { rawToken } = generateActionToken('CONTACT_APPROVAL', requestId, 14 * 24, db)
      return { requestId, rawToken }
    })()

    const approvalUrl = `${getPublicBaseUrl(request)}/karta/zahtjev/${created.rawToken}`
    recordAnalyticsEvent({
      projectSlug: 'karta_istrazivanja',
      eventType: 'contact_request_created',
      eventLabel: researcher.ir_code,
      visitorHash: computeVisitorHash(ip, request.headers.get('user-agent') || ''),
    })

    await Promise.allSettled([
      sendContactRequestResearcherApproval({
        researcherEmail: researcher.email,
        researcherName: `${researcher.first_name} ${researcher.last_name}`.trim(),
        irCode: researcher.ir_code,
        placeName,
        requesterName,
        message,
        approvalUrl,
        expiresAtIso: expiresAt,
      }),
      sendContactRequestRequesterConfirmation({
        requesterEmail,
        requesterName,
        irCode: researcher.ir_code,
        placeName,
      }),
    ])

    return NextResponse.json({
      ok: true,
      message:
        'Vaš zahtjev za kontakt je zaprimljen. Društvo je kontaktiralo istraživača te ćete dobiti njegove kontakt podatke čim odobri.',
    })
  } catch (err: any) {
    console.error('[POST /api/karta/contact-requests] Greška:', err)
    return NextResponse.json(
      { error: 'Došlo je do greške pri slanju zahtjeva za kontakt.' },
      { status: 500 }
    )
  }
}
