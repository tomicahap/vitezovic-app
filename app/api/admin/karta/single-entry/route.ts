import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { allocateNextIrCode, getKartaDb, replaceEntrySurnames } from '@/lib/karta/db'
import {
  cleanCountry,
  cleanEmailInput,
  cleanWs,
  normalizeHr,
  normalizeParishName,
  normalizePersonName,
  normalizePlaceName,
  parseReligions,
  parseSources,
  parseSurnames,
  validateSinglePlaceName,
} from '@/lib/karta/normalize'
import { getPublicBaseUrl } from '@/lib/karta/security'
import { sendResearcherSubmissionApproved } from '@/lib/karta/emails'

export const dynamic = 'force-dynamic'

// Live provjera duplikata (e-mail ili IR + Mjesto + Župa)
export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const email = cleanEmailInput(request.nextUrl.searchParams.get('email') || '')
  const ir = cleanWs(request.nextUrl.searchParams.get('ir') || '').toUpperCase()
  const place = normalizeHr(request.nextUrl.searchParams.get('place') || '')
  const parish = normalizeHr(request.nextUrl.searchParams.get('parish') || '')

  const db = getKartaDb()
  const emailDup = email
    ? db.prepare('SELECT id, ir_code, first_name, last_name, status FROM map_researchers WHERE lower(email) = lower(?)').all(email)
    : []

  const entryDup =
    ir && place
      ? db
          .prepare(
            `SELECT e.id, r.ir_code, e.place_name, e.parish, e.surnames_raw
             FROM map_research_entries e
             INNER JOIN map_researchers r ON r.id = e.researcher_id
             WHERE upper(r.ir_code) = ? AND e.place_norm = ? AND COALESCE(e.parish_norm, '') = ?`
          )
          .all(ir, place, parish)
      : []

  return NextResponse.json({ emailDup, entryDup })
}

export async function POST(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Neispravan zahtjev.' }, { status: 400 })
  }

  const mode = body.mode === 'existing' ? 'existing' : 'new'
  const entries: any[] = Array.isArray(body.entries) ? body.entries : []
  if (entries.length === 0) {
    return NextResponse.json({ error: 'Dodajte barem jedno mjesto istraživanja.' }, { status: 400 })
  }

  for (let i = 0; i < entries.length; i++) {
    const placeCheck = validateSinglePlaceName(entries[i]?.place_name)
    if (!placeCheck.valid) {
      return NextResponse.json(
        { error: `Mjesto #${i + 1}: ${placeCheck.error}` },
        { status: 400 }
      )
    }
  }

  const db = getKartaDb()
  const todayIso = new Date().toISOString().slice(0, 10)

  const result = db.transaction(() => {
    const batchInfo = db
      .prepare(
        `INSERT INTO map_import_batches (
           import_type, filename, duplicate_strategy, total_rows, status, imported_by
         ) VALUES ('MANUAL_SINGLE', 'ručni_unos', 'IMPORT_REVIEW', ?, 'COMMITTED', ?)`
      )
      .run(entries.length, auth.actor.name)
    const batchId = Number(batchInfo.lastInsertRowid)

    let researcherId: number
    let irCode: string
    let researcherEmail: string
    let researcherName: string
    let insertedResearchers = 0

    if (mode === 'existing') {
      const existing = db
        .prepare('SELECT * FROM map_researchers WHERE id = ? LIMIT 1')
        .get(Number(body.researcher_id)) as any
      if (!existing) throw new Error('Odabrani istraživač nije pronađen.')
      researcherId = existing.id
      irCode = existing.ir_code
      researcherEmail = existing.email
      researcherName = `${existing.first_name} ${existing.last_name}`.trim()
    } else {
      const firstName = normalizePersonName(body.first_name)
      const lastName = normalizePersonName(body.last_name)
      const email = cleanEmailInput(body.email)
      if (!firstName || !lastName || !email) {
        throw new Error('Ime, prezime i e-mail novog istraživača su obavezni.')
      }
      irCode = allocateNextIrCode(db)
      const info = db
        .prepare(
          `INSERT INTO map_researchers (
             ir_code, first_name, last_name, email, phone, start_year,
             share_phone_allowed, gdpr_consent_at, status, admin_note, enrolled_at, import_batch_id
           ) VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), 'ACTIVE', ?, ?, ?)`
        )
        .run(
          irCode,
          firstName,
          lastName,
          email,
          cleanWs(body.phone || '') || null,
          Number(body.start_year) || new Date().getFullYear(),
          body.share_phone_allowed === false ? 0 : 1,
          cleanWs(body.admin_note || '') || null,
          todayIso,
          batchId
        )
      researcherId = Number(info.lastInsertRowid)
      researcherEmail = email
      researcherName = `${firstName} ${lastName}`
      insertedResearchers = 1
    }

    const insertEntry = db.prepare(
      `INSERT INTO map_research_entries (
         researcher_id, country, place_name, place_norm, geocode_query,
         parish, parish_norm, religions_json, surnames_raw, sources_json,
         latitude, longitude, coord_source, geocode_precision, entry_date,
         status, import_batch_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    let insertedEntries = 0
    for (const e of entries) {
      const country = cleanCountry(e.country)
      const placeName = normalizePlaceName(e.place_name)
      if (!country || !placeName) continue
      const parish = normalizeParishName(e.parish || '') || null
      const { raw: surnamesRaw, tokens } = parseSurnames(e.surnames_raw)
      const hasPin = typeof e.latitude === 'number' && typeof e.longitude === 'number'
      const status = ['ACTIVE', 'NEEDS_REVIEW', 'HIDDEN'].includes(e.status) ? e.status : 'ACTIVE'
      const eInfo = insertEntry.run(
        researcherId,
        country,
        placeName,
        normalizeHr(placeName),
        country.toLowerCase() === 'ostale zemlje' ? placeName : `${placeName}, ${country}`,
        parish,
        parish ? normalizeHr(parish) : null,
        JSON.stringify(parseReligions(e.religions)),
        surnamesRaw || null,
        JSON.stringify(parseSources(e.sources)),
        hasPin ? e.latitude : null,
        hasPin ? e.longitude : null,
        hasPin ? 'MANUAL_PIN' : 'MISSING',
        hasPin ? 'MANUAL' : 'MISSING',
        e.entry_date || todayIso,
        status,
        batchId
      )
      replaceEntrySurnames(db, Number(eInfo.lastInsertRowid), tokens)
      insertedEntries++
    }

    db.prepare(
      'UPDATE map_import_batches SET inserted_researchers = ?, inserted_entries = ? WHERE id = ?'
    ).run(insertedResearchers, insertedEntries, batchId)

    return { batchId, irCode, researcherId, researcherEmail, researcherName, insertedEntries }
  })()

  if (body.send_email) {
    await sendResearcherSubmissionApproved({
      email: result.researcherEmail,
      name: result.researcherName,
      irCode: result.irCode,
      mapUrl: `${getPublicBaseUrl(request)}/karta?ir=${encodeURIComponent(result.irCode)}`,
    }).catch(() => {})
  }

  return NextResponse.json({ ok: true, ...result })
}
