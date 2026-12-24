import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaDb, replaceEntrySurnames } from '@/lib/karta/db'
import {
  cleanCountry,
  cleanWs,
  normalizeHr,
  normalizeParishName,
  normalizePlaceName,
  parseReligions,
  parseSources,
  parseSurnames,
  validateSinglePlaceName,
} from '@/lib/karta/normalize'
import { TrashService } from '@/lib/trash'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const q = normalizeHr(request.nextUrl.searchParams.get('q') || '')
  const status = request.nextUrl.searchParams.get('status') || ''
  const missingCoords = request.nextUrl.searchParams.get('missingCoords') === '1'
  const ir = (request.nextUrl.searchParams.get('ir') || '').trim().toUpperCase()

  const db = getKartaDb()
  const where: string[] = []
  const params: any[] = []
  if (status) {
    where.push('e.status = ?')
    params.push(status)
  }
  if (missingCoords) {
    where.push('(e.latitude IS NULL OR e.longitude IS NULL)')
  }
  if (ir) {
    where.push('upper(r.ir_code) = ?')
    params.push(ir)
  }
  if (q) {
    where.push('(e.place_norm LIKE ? OR COALESCE(e.parish_norm, \'\') LIKE ? OR lower(COALESCE(e.surnames_raw, \'\')) LIKE ? OR lower(r.ir_code) LIKE ?)')
    const like = `%${q}%`
    params.push(like, like, like, like)
  }

  const rows = (
    db
      .prepare(
        `SELECT e.*, r.ir_code, r.first_name, r.last_name, r.email
         FROM map_research_entries e
         INNER JOIN map_researchers r ON r.id = e.researcher_id
         ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
         ORDER BY CASE e.status WHEN 'NEEDS_REVIEW' THEN 0 ELSE 1 END, r.ir_code ASC, e.place_name ASC
         LIMIT 500`
      )
      .all(...params) as any[]
  ).map((e) => ({
    ...e,
    religions: JSON.parse(e.religions_json || '[]'),
    sources: JSON.parse(e.sources_json || '[]'),
  }))

  return NextResponse.json({ entries: rows })
}

export async function PATCH(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const body = await request.json().catch(() => null)
  const id = Number(body?.id)
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: 'Neispravan ID upisa.' }, { status: 400 })
  }

  const db = getKartaDb()
  const existing = db.prepare('SELECT * FROM map_research_entries WHERE id = ?').get(id) as any
  if (!existing) return NextResponse.json({ error: 'Upis nije pronađen.' }, { status: 404 })

  if (
    body.place_name !== undefined &&
    normalizeHr(body.place_name) !== normalizeHr(existing.place_name)
  ) {
    const placeCheck = validateSinglePlaceName(body.place_name)
    if (!placeCheck.valid) {
      return NextResponse.json({ error: placeCheck.error }, { status: 400 })
    }
  }

  const country = body.country !== undefined ? cleanCountry(body.country) : cleanCountry(existing.country)
  const placeName = body.place_name !== undefined ? normalizePlaceName(body.place_name) : normalizePlaceName(existing.place_name)
  const parish = body.parish !== undefined ? (normalizeParishName(body.parish) || null) : (normalizeParishName(existing.parish) || null)
  const religions = body.religions !== undefined ? parseReligions(body.religions) : JSON.parse(existing.religions_json || '[]')
  const sources = body.sources !== undefined ? parseSources(body.sources) : JSON.parse(existing.sources_json || '[]')
  const lat = body.latitude !== undefined ? (body.latitude === null || body.latitude === '' ? null : Number(body.latitude)) : existing.latitude
  const lng = body.longitude !== undefined ? (body.longitude === null || body.longitude === '' ? null : Number(body.longitude)) : existing.longitude
  const pinChanged = lat !== existing.latitude || lng !== existing.longitude
  const coordSource = pinChanged ? (lat !== null && lng !== null ? 'MANUAL_PIN' : 'MISSING') : existing.coord_source
  const geocodePrecision = pinChanged ? (lat !== null && lng !== null ? 'MANUAL' : 'MISSING') : existing.geocode_precision
  let status = ['ACTIVE', 'HIDDEN', 'NEEDS_REVIEW'].includes(body.status) ? body.status : existing.status
  if (
    pinChanged &&
    lat !== null &&
    lng !== null &&
    existing.status === 'NEEDS_REVIEW' &&
    body.status !== 'HIDDEN' &&
    body.keepNeedsReview !== true &&
    body.autoResolveOnPin !== false
  ) {
    status = 'ACTIVE'
  }
  const reviewNote = body.review_note !== undefined ? (cleanWs(body.review_note) || null) : existing.review_note

  let surnamesRaw = existing.surnames_raw
  let tokens: Array<{ display: string; norm: string }> | null = null
  if (body.surnames_raw !== undefined) {
    const parsed = parseSurnames(body.surnames_raw)
    surnamesRaw = parsed.raw || null
    tokens = parsed.tokens
  }

  const remainingReviewEntries = db.transaction(() => {
    db.prepare(
      `UPDATE map_research_entries
       SET country = ?, place_name = ?, place_norm = ?, geocode_query = ?,
           parish = ?, parish_norm = ?, religions_json = ?, surnames_raw = ?, sources_json = ?,
           latitude = ?, longitude = ?, coord_source = ?, geocode_precision = ?,
           status = ?, review_note = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      country,
      placeName,
      normalizeHr(placeName),
      country.toLowerCase() === 'ostale zemlje' ? placeName : `${placeName}, ${country}`,
      parish,
      parish ? normalizeHr(parish) : null,
      JSON.stringify(religions),
      surnamesRaw,
      JSON.stringify(sources),
      lat,
      lng,
      coordSource,
      geocodePrecision,
      status,
      reviewNote,
      id
    )
    if (tokens) {
      replaceEntrySurnames(db, id, tokens)
    }
    const row = db
      .prepare(
        `SELECT COUNT(*) as c FROM map_research_entries
         WHERE researcher_id = ? AND status = 'NEEDS_REVIEW'`
      )
      .get(existing.researcher_id) as { c: number }
    return Number(row?.c || 0)
  })()

  return NextResponse.json({ ok: true, status, remainingReviewEntries })
}

export async function DELETE(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const id = Number(request.nextUrl.searchParams.get('id'))
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: 'Neispravan ID upisa.' }, { status: 400 })
  }

  const db = getKartaDb()
  const existing = db.prepare('SELECT * FROM map_research_entries WHERE id = ?').get(id) as any
  if (!existing) return NextResponse.json({ error: 'Upis nije pronađen.' }, { status: 404 })

  const tokens = db.prepare('SELECT * FROM map_entry_surnames WHERE entry_id = ?').all(id)
  try {
    TrashService.trashKartaItem({
      entityType: 'map_research_entry',
      originalId: id,
      title: `${existing.place_name} (${existing.country})`,
      subtitle: existing.surnames_raw || '',
      data: existing,
      related: { tokens },
      actor: { id: auth.actor.id, name: auth.actor.name, role: auth.actor.role, email: auth.actor.email },
    })
  } catch (e) {
    console.warn('[Karta] Trash warning:', e)
  }

  db.prepare('DELETE FROM map_research_entries WHERE id = ?').run(id)
  return NextResponse.json({ ok: true, researcherId: existing.researcher_id })
}
