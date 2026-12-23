import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaDb } from '@/lib/karta/db'
import { cleanEmailInput, cleanWs } from '@/lib/karta/normalize'
import { generateActionToken } from '@/lib/karta/tokens'
import { getPublicBaseUrl } from '@/lib/karta/security'
import { sendContactRequestResearcherApproval } from '@/lib/karta/emails'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const status = request.nextUrl.searchParams.get('status') || ''
  const db = getKartaDb()
  const where = status ? 'WHERE cr.status = ?' : ''
  const params = status ? [status] : []

  const rows = db
    .prepare(
      `SELECT cr.id, cr.researcher_id, cr.entry_id, cr.requester_name, cr.requester_email, cr.requester_phone,
              cr.message, cr.source, cr.status, cr.researcher_note, cr.shared_contact_mode,
              cr.consent_sent_at, cr.responded_at, cr.contact_sent_at, cr.processed_by,
              cr.admin_note, cr.expires_at, cr.created_at,
              r.ir_code, e.place_name
       FROM map_contact_requests cr
       INNER JOIN map_researchers r ON r.id = cr.researcher_id
       LEFT JOIN map_research_entries e ON e.id = cr.entry_id
       ${where}
       ORDER BY cr.created_at DESC
       LIMIT 300`
    )
    .all(...params)

  return NextResponse.json({ requests: rows })
}

export async function POST(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const body = await request.json().catch(() => null)
  const irCode = cleanWs(body?.ir_code || '').toUpperCase()
  const reqName = cleanWs(body?.requester_name || '')
  const reqEmail = cleanEmailInput(body?.requester_email || '')
  if (!irCode || !reqName || !reqEmail) {
    return NextResponse.json({ error: 'Unesite IR oznaku, ime tražitelja i e-mail.' }, { status: 400 })
  }

  const db = getKartaDb()
  const researcher = db.prepare('SELECT * FROM map_researchers WHERE upper(ir_code) = ? LIMIT 1').get(irCode) as any
  if (!researcher) return NextResponse.json({ error: `Istraživač ${irCode} nije pronađen.` }, { status: 404 })
  if (Boolean(researcher.is_deceased)) {
    return NextResponse.json(
      { error: 'Istraživač je označen kao preminuo — nije moguće kreirati zahtjev za kontakt.' },
      { status: 400 }
    )
  }

  const expiresAt = new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString()
  const sendApprovalEmail = body?.send_approval_email !== false
  const initialStatus = sendApprovalEmail ? 'AWAITING_RESEARCHER' : 'AWAITING_ADMIN'

  const created = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO map_contact_requests (
           researcher_id, entry_id, requester_name, requester_email, requester_phone,
           message, source, status, consent_sent_at, processed_by, admin_note, expires_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'MANUAL_ADMIN', ?, ?, ?, ?, ?)`
      )
      .run(
        researcher.id,
        body?.entry_id ? Number(body.entry_id) : null,
        reqName,
        reqEmail,
        cleanWs(body?.requester_phone || '') || null,
        cleanWs(body?.message || '') || null,
        initialStatus,
        sendApprovalEmail ? new Date().toISOString() : null,
        auth.actor.name,
        cleanWs(body?.admin_note || '') || null,
        expiresAt
      )
    const requestId = Number(info.lastInsertRowid)
    const rawToken = sendApprovalEmail ? generateActionToken('CONTACT_APPROVAL', requestId, 14 * 24, db).rawToken : null
    return { requestId, rawToken }
  })()

  if (sendApprovalEmail && created.rawToken) {
    const approvalUrl = `${getPublicBaseUrl(request)}/karta/zahtjev/${created.rawToken}`
    await sendContactRequestResearcherApproval({
      researcherEmail: researcher.email,
      researcherName: `${researcher.first_name} ${researcher.last_name}`.trim(),
      irCode: researcher.ir_code,
      placeName: cleanWs(body?.place_name || '') || 'Sva istraživanja',
      requesterName: reqName,
      message: cleanWs(body?.message || ''),
      approvalUrl,
      expiresAtIso: expiresAt,
    }).catch(() => {})
  }

  return NextResponse.json({ ok: true, id: created.requestId })
}
