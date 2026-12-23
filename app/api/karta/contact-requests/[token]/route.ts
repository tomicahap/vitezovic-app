import { NextRequest, NextResponse } from 'next/server'
import { getKartaDb } from '@/lib/karta/db'
import { consumeActionToken, lookupActionToken } from '@/lib/karta/tokens'
import { cleanWs } from '@/lib/karta/normalize'
import {
  sendContactApprovedConfirmationToResearcher,
  sendContactApprovedToRequester,
  sendContactDeclinedOrExpiredToRequester,
} from '@/lib/karta/emails'

export const dynamic = 'force-dynamic'

/**
 * GET NIKAD ne mijenja status u bazi — potpuna otpornost na automatske e-mail skenere!
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params
  const db = getKartaDb()
  const lookup = lookupActionToken(token, 'CONTACT_APPROVAL', db)
  if (!lookup.ok) {
    const msg =
      lookup.reason === 'EXPIRED'
        ? 'Rok za odgovor na ovaj zahtjev (14 dana) je istekao.'
        : lookup.reason === 'USED'
          ? 'Na ovaj zahtjev je već odgovoreno.'
          : 'Poveznica nije valjana.'
    return NextResponse.json({ error: msg, reason: lookup.reason }, { status: 400 })
  }

  const row = db
    .prepare(
      `SELECT cr.id, cr.requester_name, cr.message, cr.status, cr.expires_at, cr.created_at,
              r.ir_code, r.phone, r.share_phone_allowed, r.is_deceased,
              e.place_name
       FROM map_contact_requests cr
       INNER JOIN map_researchers r ON r.id = cr.researcher_id
       LEFT JOIN map_research_entries e ON e.id = cr.entry_id
       WHERE cr.id = ?
       LIMIT 1`
    )
    .get(lookup.record.target_id) as any

  if (!row) {
    return NextResponse.json({ error: 'Zahtjev nije pronađen.' }, { status: 404 })
  }
  if (Boolean(row.is_deceased)) {
    return NextResponse.json(
      { error: 'Ovaj istraživač je označen kao preminuo i kontaktiranje više nije moguće.' },
      { status: 400 }
    )
  }

  // Namjerno NE vraća requester_email ni requester_phone prije odobrenja!
  return NextResponse.json({
    request: {
      id: row.id,
      ir_code: row.ir_code,
      place_name: row.place_name || 'Sva istraživanja',
      requester_name: row.requester_name,
      message: row.message || '',
      status: row.status,
      has_phone: Boolean(row.phone && String(row.phone).trim()),
      share_phone_allowed: Boolean(row.share_phone_allowed),
      expires_at: row.expires_at,
      created_at: row.created_at,
    },
  })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params
    const body = await request.json().catch(() => null)
    const decision = String(body?.decision || '').toUpperCase()
    if (decision !== 'APPROVE' && decision !== 'REJECT') {
      return NextResponse.json({ error: 'Odaberite Odobri ili Odbij.' }, { status: 400 })
    }

    const db = getKartaDb()
    const lookup = lookupActionToken(token, 'CONTACT_APPROVAL', db)
    if (!lookup.ok) {
      return NextResponse.json(
        { error: 'Ova poveznica više nije valjana ili je već obrađena.' },
        { status: 400 }
      )
    }

    const row = db
      .prepare(
        `SELECT cr.*, r.ir_code, r.first_name, r.last_name, r.email AS researcher_email,
                r.phone AS researcher_phone, r.share_phone_allowed, r.is_deceased,
                e.place_name
         FROM map_contact_requests cr
         INNER JOIN map_researchers r ON r.id = cr.researcher_id
         LEFT JOIN map_research_entries e ON e.id = cr.entry_id
         WHERE cr.id = ?
         LIMIT 1`
      )
      .get(lookup.record.target_id) as any

    if (!row) {
      return NextResponse.json({ error: 'Zahtjev nije pronađen.' }, { status: 404 })
    }
    if (Boolean(row.is_deceased)) {
      return NextResponse.json(
        { error: 'Ovaj istraživač je označen kao preminuo i kontaktiranje više nije moguće.' },
        { status: 400 }
      )
    }

    const researcherNote = cleanWs(body?.researcher_note || '').slice(0, 1000) || null
    const requestedMode = String(body?.shared_contact_mode || 'EMAIL_ONLY').toUpperCase()
    const canSharePhone = Boolean(row.researcher_phone && row.share_phone_allowed)
    const sharedMode: 'EMAIL_ONLY' | 'EMAIL_AND_PHONE' =
      requestedMode === 'EMAIL_AND_PHONE' && canSharePhone ? 'EMAIL_AND_PHONE' : 'EMAIL_ONLY'

    const placeName = row.place_name || 'Sva istraživanja'
    const researcherName = `${row.first_name} ${row.last_name}`.trim()

    const tx = db.transaction(() => {
      const ok = consumeActionToken(lookup.record.id, db)
      if (!ok) throw new Error('TOKEN_ALREADY_USED')

      if (decision === 'APPROVE') {
        db.prepare(
          `UPDATE map_contact_requests
           SET status = 'APPROVED_SENT',
               shared_contact_mode = ?,
               researcher_note = ?,
               responded_at = datetime('now'),
               contact_sent_at = datetime('now'),
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(sharedMode, researcherNote, row.id)
      } else {
        db.prepare(
          `UPDATE map_contact_requests
           SET status = 'REJECTED',
               researcher_note = ?,
               responded_at = datetime('now'),
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(researcherNote, row.id)
      }
    })
    tx()

    if (decision === 'APPROVE') {
      await Promise.allSettled([
        sendContactApprovedToRequester({
          requesterEmail: row.requester_email,
          requesterName: row.requester_name,
          irCode: row.ir_code,
          placeName,
          researcherEmail: row.researcher_email,
          researcherPhone: row.researcher_phone || null,
          sharedMode,
          researcherNote,
        }),
        sendContactApprovedConfirmationToResearcher({
          researcherEmail: row.researcher_email,
          researcherName,
          irCode: row.ir_code,
          placeName,
          requesterName: row.requester_name,
          requesterEmail: row.requester_email,
          requesterPhone: row.requester_phone || null,
          sharedMode,
        }),
      ])
      return NextResponse.json({
        ok: true,
        status: 'APPROVED_SENT',
        shared_contact_mode: sharedMode,
        message:
          sharedMode === 'EMAIL_AND_PHONE'
            ? 'Odobreno! Vaš e-mail i telefon poslani su tražitelju.'
            : 'Odobreno! Vaša e-mail adresa poslana je tražitelju.',
      })
    } else {
      await sendContactDeclinedOrExpiredToRequester({
        requesterEmail: row.requester_email,
        requesterName: row.requester_name,
        irCode: row.ir_code,
        placeName,
        reason: 'REJECTED',
      }).catch(() => {})
      return NextResponse.json({
        ok: true,
        status: 'REJECTED',
        message: 'Zahtjev je odbijen. Tražitelju je poslana neutralna obavijest bez osobnih podataka.',
      })
    }
  } catch (err: any) {
    if (err?.message === 'TOKEN_ALREADY_USED') {
      return NextResponse.json({ error: 'Na ovaj zahtjev je već odgovoreno.' }, { status: 400 })
    }
    console.error('[POST /api/karta/contact-requests/[token]] Greška:', err)
    return NextResponse.json({ error: 'Došlo je do greške pri obradi odluke.' }, { status: 500 })
  }
}
