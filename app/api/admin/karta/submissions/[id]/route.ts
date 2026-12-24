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
} from '@/lib/karta/normalize'
import { getPublicBaseUrl } from '@/lib/karta/security'
import {
  sendResearcherSubmissionApproved,
  sendResearcherSubmissionRejected,
} from '@/lib/karta/emails'
import { DatabaseService } from '@/lib/database'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const { id } = await params
  const submissionId = Number(id)
  if (!Number.isFinite(submissionId) || submissionId <= 0) {
    return NextResponse.json({ error: 'Neispravan ID prijave.' }, { status: 400 })
  }

  const body = await request.json().catch(() => null)
  const decision = String(body?.decision || '').toUpperCase()
  if (decision !== 'APPROVE' && decision !== 'REJECT') {
    return NextResponse.json({ error: 'Odaberite APPROVE ili REJECT.' }, { status: 400 })
  }

  const db = getKartaDb()
  const sub = db.prepare('SELECT * FROM map_submissions WHERE id = ? LIMIT 1').get(submissionId) as any
  if (!sub) return NextResponse.json({ error: 'Prijava nije pronađena.' }, { status: 404 })
  if (sub.status !== 'PENDING') {
    return NextResponse.json({ error: 'Ova prijava je već obrađena.' }, { status: 400 })
  }

  const payload = JSON.parse(sub.payload_json || '{}')
  const todayIso = new Date().toISOString().slice(0, 10)

  if (decision === 'REJECT') {
    const reason = cleanWs(body?.rejection_reason || '')
    // Odbijanje NE troši IR- broj iz map_counters!
    db.prepare(
      `UPDATE map_submissions
       SET status = 'REJECTED', rejection_reason = ?, processed_by = ?, processed_at = datetime('now')
       WHERE id = ?`
    ).run(reason || null, auth.actor.name, submissionId)

    if (payload.email) {
      await sendResearcherSubmissionRejected({
        email: cleanEmailInput(payload.email),
        name: `${payload.first_name || ''} ${payload.last_name || ''}`.trim() || 'Istraživaču',
        reason,
      }).catch(() => {})
    }

    try {
      DatabaseService.insertLog({
        action: 'Karta: Odbijena prijava',
        user: auth.actor.name,
        role: auth.actor.role,
        details: `Prijava #${submissionId} (${sub.submission_type}) odbijena. Razlog: ${reason || '—'}`,
        category: 'karta',
        timestamp: new Date().toISOString(),
      })
    } catch {}

    return NextResponse.json({ ok: true, status: 'REJECTED' })
  }

  // APPROVE (u transakciji: atomska dodjela IR-0142+ tek ovdje!)
  const overrides: Record<number, { latitude?: number | null; longitude?: number | null }> = body?.coordOverrides || {}

  const txResult = db.transaction(() => {
    if (sub.submission_type === 'NEW_RESEARCHER') {
      const irCode = allocateNextIrCode(db)
      const info = db
        .prepare(
          `INSERT INTO map_researchers (
             ir_code, first_name, last_name, email, phone, start_year,
             share_phone_allowed, gdpr_consent_at, status, enrolled_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`
        )
        .run(
          irCode,
          normalizePersonName(payload.first_name),
          normalizePersonName(payload.last_name),
          cleanEmailInput(payload.email),
          cleanWs(payload.phone || '') || null,
          Number(payload.start_year) || new Date().getFullYear(),
          payload.share_phone_allowed ? 1 : 0,
          sub.gdpr_consent_at || new Date().toISOString(),
          todayIso
        )
      const researcherId = Number(info.lastInsertRowid)

      const insertEntry = db.prepare(
        `INSERT INTO map_research_entries (
           researcher_id, country, place_name, place_norm, geocode_query,
           parish, parish_norm, religions_json, surnames_raw, sources_json,
           latitude, longitude, coord_source, geocode_precision, entry_date, status
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`
      )

      const entries: any[] = Array.isArray(payload.entries) ? payload.entries : []
      entries.forEach((e, idx) => {
        const country = cleanCountry(e.country)
        const placeName = normalizePlaceName(e.place_name)
        const parish = normalizeParishName(e.parish || '') || null
        const { raw: surnamesRaw, tokens } = parseSurnames(e.surnames_raw)
        const ov = overrides[idx]
        const lat = ov?.latitude !== undefined ? ov.latitude : (typeof e.latitude === 'number' ? e.latitude : null)
        const lng = ov?.longitude !== undefined ? ov.longitude : (typeof e.longitude === 'number' ? e.longitude : null)
        const hasPin = lat !== null && lng !== null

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
          lat,
          lng,
          hasPin ? 'MANUAL_PIN' : 'MISSING',
          hasPin ? 'MANUAL' : 'MISSING',
          todayIso
        )
        replaceEntrySurnames(db, Number(eInfo.lastInsertRowid), tokens)
      })

      db.prepare(
        `UPDATE map_submissions
         SET status = 'APPROVED', researcher_id = ?, processed_by = ?, processed_at = datetime('now')
         WHERE id = ?`
      ).run(researcherId, auth.actor.name, submissionId)

      return { irCode, researcherId, email: cleanEmailInput(payload.email), name: `${payload.first_name} ${payload.last_name}`.trim() }
    } else {
      // EDIT_EXISTING
      const resId = Number(sub.researcher_id)
      const existing = db.prepare('SELECT * FROM map_researchers WHERE id = ?').get(resId) as any
      if (!existing) throw new Error('Istraživač više ne postoji.')

      db.prepare(
        `UPDATE map_researchers
         SET first_name = ?, last_name = ?, phone = ?, start_year = ?, share_phone_allowed = ?,
             status = CASE WHEN status = 'NEEDS_REVIEW' THEN 'ACTIVE' ELSE status END,
             admin_note = CASE WHEN ? IS NOT NULL THEN COALESCE(admin_note || ' | ', '') || ? ELSE admin_note END,
             updated_at = datetime('now')
         WHERE id = ?`
      ).run(
        normalizePersonName(payload.first_name) || existing.first_name,
        normalizePersonName(payload.last_name) || existing.last_name,
        cleanWs(payload.phone || '') || null,
        Number(payload.start_year) || existing.start_year,
        payload.share_phone_allowed ? 1 : 0,
        payload.requested_email_change ? 1 : null,
        payload.requested_email_change ? `Zahtjev za promjenu e-maila: ${payload.requested_email_change}` : '',
        resId
      )

      const entries: any[] = Array.isArray(payload.entries) ? payload.entries : []
      for (const e of entries) {
        if (e.action === 'DELETE' && e.id) {
          db.prepare("UPDATE map_research_entries SET status = 'HIDDEN', updated_at = datetime('now') WHERE id = ? AND researcher_id = ?").run(Number(e.id), resId)
        } else if (e.action === 'UPDATE' && e.id) {
          const country = cleanCountry(e.country)
          const placeName = normalizePlaceName(e.place_name)
          const parish = normalizeParishName(e.parish || '') || null
          const { raw: surnamesRaw, tokens } = parseSurnames(e.surnames_raw)
          db.prepare(
            `UPDATE map_research_entries
             SET country = ?, place_name = ?, place_norm = ?, geocode_query = ?, parish = ?, parish_norm = ?,
                 religions_json = ?, surnames_raw = ?, sources_json = ?,
                 latitude = COALESCE(?, latitude), longitude = COALESCE(?, longitude),
                 status = CASE WHEN status = 'NEEDS_REVIEW' THEN 'ACTIVE' ELSE status END,
                 updated_at = datetime('now')
             WHERE id = ? AND researcher_id = ?`
          ).run(
            country,
            placeName,
            normalizeHr(placeName),
            country.toLowerCase() === 'ostale zemlje' ? placeName : `${placeName}, ${country}`,
            parish,
            parish ? normalizeHr(parish) : null,
            JSON.stringify(parseReligions(e.religions)),
            surnamesRaw || null,
            JSON.stringify(parseSources(e.sources)),
            typeof e.latitude === 'number' ? e.latitude : null,
            typeof e.longitude === 'number' ? e.longitude : null,
            Number(e.id),
            resId
          )
          replaceEntrySurnames(db, Number(e.id), tokens)
        } else if (e.action === 'ADD') {
          const country = cleanCountry(e.country)
          const placeName = normalizePlaceName(e.place_name)
          const parish = normalizeParishName(e.parish || '') || null
          const { raw: surnamesRaw, tokens } = parseSurnames(e.surnames_raw)
          const hasPin = typeof e.latitude === 'number' && typeof e.longitude === 'number'
          const info = db
            .prepare(
              `INSERT INTO map_research_entries (
                 researcher_id, country, place_name, place_norm, geocode_query,
                 parish, parish_norm, religions_json, surnames_raw, sources_json,
                 latitude, longitude, coord_source, geocode_precision, entry_date, status
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`
            )
            .run(
              resId,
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
              todayIso
            )
          replaceEntrySurnames(db, Number(info.lastInsertRowid), tokens)
        }
      }

      db.prepare(
        `UPDATE map_submissions
         SET status = 'APPROVED', processed_by = ?, processed_at = datetime('now')
         WHERE id = ?`
      ).run(auth.actor.name, submissionId)

      return { irCode: existing.ir_code, researcherId: resId, email: existing.email, name: `${existing.first_name} ${existing.last_name}`.trim() }
    }
  })()

  const mapUrl = `${getPublicBaseUrl(request)}/karta?ir=${encodeURIComponent(txResult.irCode)}`
  if (sub.submission_type === 'NEW_RESEARCHER' && body?.sendEmail !== false) {
    await sendResearcherSubmissionApproved({
      email: txResult.email,
      name: txResult.name,
      irCode: txResult.irCode,
      mapUrl,
    }).catch(() => {})
  }

  try {
    DatabaseService.insertLog({
      action: 'Karta: Odobrena prijava',
      user: auth.actor.name,
      role: auth.actor.role,
      details: `Odobrena prijava #${submissionId} -> ${txResult.irCode}`,
      category: 'karta',
      timestamp: new Date().toISOString(),
    })
  } catch {}

  return NextResponse.json({ ok: true, status: 'APPROVED', ir_code: txResult.irCode })
}
