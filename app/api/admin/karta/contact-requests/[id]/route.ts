import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaDb } from '@/lib/karta/db'
import { cleanWs } from '@/lib/karta/normalize'
import { generateActionToken } from '@/lib/karta/tokens'
import { getPublicBaseUrl } from '@/lib/karta/security'
import {
  sendContactDeclinedOrExpiredToRequester,
  sendContactRequestReminderDay7,
} from '@/lib/karta/emails'

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const { id } = await params
  const reqId = Number(id)
  const body = await request.json().catch(() => null)
  const action = String(body?.action || '').toUpperCase()

  const db = getKartaDb()
  const row = db
    .prepare(
      `SELECT cr.*, r.ir_code, r.first_name, r.last_name, r.email AS researcher_email, r.is_deceased, e.place_name
       FROM map_contact_requests cr
       INNER JOIN map_researchers r ON r.id = cr.researcher_id
       LEFT JOIN map_research_entries e ON e.id = cr.entry_id
       WHERE cr.id = ? LIMIT 1`
    )
    .get(reqId) as any

  if (!row) return NextResponse.json({ error: 'Zahtjev nije pronađen.' }, { status: 404 })

  if (action === 'REMIND') {
    if (Boolean(row.is_deceased)) {
      return NextResponse.json(
        { error: 'Istraživač je označen kao preminuo — slanje podsjetnika nije dopušteno.' },
        { status: 400 }
      )
    }
    const newExp = row.expires_at || new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString()
    const { rawToken } = generateActionToken('CONTACT_APPROVAL', reqId, 7 * 24, db)
    const approvalUrl = `${getPublicBaseUrl(request)}/karta/zahtjev/${rawToken}`
    await sendContactRequestReminderDay7({
      researcherEmail: row.researcher_email,
      researcherName: `${row.first_name} ${row.last_name}`.trim(),
      irCode: row.ir_code,
      placeName: row.place_name || 'Sva istraživanja',
      requesterName: row.requester_name,
      approvalUrl,
      expiresAtIso: newExp,
    })
    db.prepare("UPDATE map_contact_requests SET processed_by = ?, updated_at = datetime('now') WHERE id = ?").run(auth.actor.name, reqId)
    return NextResponse.json({ ok: true, message: 'Podsjetnik je poslan istraživaču.' })
  }

  if (action === 'EXPIRE') {
    db.prepare("UPDATE map_contact_requests SET status = 'EXPIRED', processed_by = ?, updated_at = datetime('now') WHERE id = ?").run(auth.actor.name, reqId)
    await sendContactDeclinedOrExpiredToRequester({
      requesterEmail: row.requester_email,
      requesterName: row.requester_name,
      irCode: row.ir_code,
      placeName: row.place_name || 'Sva istraživanja',
      reason: 'EXPIRED',
    }).catch(() => {})
    return NextResponse.json({ ok: true, message: 'Zahtjev označen kao istekao.' })
  }

  if (action === 'CANCEL') {
    db.prepare("UPDATE map_contact_requests SET status = 'CANCELLED', processed_by = ?, admin_note = COALESCE(?, admin_note), updated_at = datetime('now') WHERE id = ?")
      .run(auth.actor.name, cleanWs(body?.admin_note || '') || null, reqId)
    return NextResponse.json({ ok: true })
  }

  if (body?.admin_note !== undefined) {
    db.prepare("UPDATE map_contact_requests SET admin_note = ?, processed_by = ?, updated_at = datetime('now') WHERE id = ?")
      .run(cleanWs(body.admin_note) || null, auth.actor.name, reqId)
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Nepoznata radnja.' }, { status: 400 })
}
