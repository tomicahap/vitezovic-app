import { NextRequest, NextResponse } from 'next/server'
import { getKartaDb } from '@/lib/karta/db'
import { consumeActionToken, lookupActionToken } from '@/lib/karta/tokens'
import {
  cleanCountry,
  cleanWs,
  normalizeParishName,
  normalizePersonName,
  normalizePlaceName,
  normalizeSurnamesRaw,
  parseReligions,
  parseSources,
  validateSinglePlaceName,
} from '@/lib/karta/normalize'
import { getPublicBaseUrl, isHoneypotTriggered } from '@/lib/karta/security'
import { sendAdminNewSubmissionNotification } from '@/lib/karta/emails'

export const dynamic = 'force-dynamic'

function safeJsonArray(raw: unknown): string[] {
  if (!raw || typeof raw !== 'string') return []
  try {
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr.map(String) : []
  } catch {
    return []
  }
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params
  const db = getKartaDb()
  const lookup = lookupActionToken(token, 'SELF_EDIT', db)
  if (!lookup.ok) {
    const msg =
      lookup.reason === 'EXPIRED'
        ? 'Poveznica za izmjenu podataka je istekla (vrijedi 24 sata). Zatražite novu poveznicu.'
        : lookup.reason === 'USED'
          ? 'Ova poveznica je već iskorištena.'
          : 'Poveznica za izmjenu podataka nije valjana.'
    return NextResponse.json({ error: msg, reason: lookup.reason }, { status: 400 })
  }

  const researcher = db
    .prepare(
      `SELECT id, ir_code, first_name, last_name, email, phone, start_year, share_phone_allowed, enrolled_at
       FROM map_researchers
       WHERE id = ? LIMIT 1`
    )
    .get(lookup.record.target_id) as any

  if (!researcher) {
    return NextResponse.json({ error: 'Istraživač nije pronađen.' }, { status: 404 })
  }

  const entries = db
    .prepare(
      `SELECT id, country, place_name, parish, religions_json, surnames_raw, sources_json, latitude, longitude, entry_date, status
       FROM map_research_entries
       WHERE researcher_id = ? AND status != 'HIDDEN'
       ORDER BY place_name ASC, id ASC`
    )
    .all(researcher.id) as any[]

  return NextResponse.json({
    researcher: {
      ir_code: researcher.ir_code,
      first_name: researcher.first_name,
      last_name: researcher.last_name,
      email: researcher.email,
      phone: researcher.phone || '',
      start_year: researcher.start_year,
      share_phone_allowed: Boolean(researcher.share_phone_allowed),
    },
    entries: entries.map((e) => ({
      id: e.id,
      country: e.country,
      place_name: e.place_name,
      parish: e.parish || '',
      religions: safeJsonArray(e.religions_json),
      surnames_raw: e.surnames_raw || '',
      sources: safeJsonArray(e.sources_json),
      latitude: e.latitude,
      longitude: e.longitude,
      entry_date: e.entry_date,
    })),
    expires_at: lookup.record.expires_at,
  })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await params
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Neispravan zahtjev.' }, { status: 400 })
    }
    if (isHoneypotTriggered(body)) {
      return NextResponse.json({ ok: true })
    }

    const db = getKartaDb()
    const lookup = lookupActionToken(token, 'SELF_EDIT', db)
    if (!lookup.ok) {
      return NextResponse.json(
        { error: 'Poveznica za izmjenu više nije valjana ili je već iskorištena.' },
        { status: 400 }
      )
    }

    const researcher = db
      .prepare(
        `SELECT id, ir_code, first_name, last_name, email, phone, start_year, share_phone_allowed
         FROM map_researchers WHERE id = ? LIMIT 1`
      )
      .get(lookup.record.target_id) as any

    if (!researcher) {
      return NextResponse.json({ error: 'Istraživač nije pronađen.' }, { status: 404 })
    }

    const currentYear = new Date().getFullYear()
    const startYear = Math.min(currentYear, Math.max(1940, Number(body.start_year) || researcher.start_year))
    const rawEntries = Array.isArray(body.entries)
      ? body.entries.filter((e: any) => e && cleanWs(e.place_name) && cleanWs(e.country)).slice(0, 80)
      : []

    for (let i = 0; i < rawEntries.length; i++) {
      const e = rawEntries[i]
      if (e.action !== 'DELETE') {
        const placeCheck = validateSinglePlaceName(e.place_name)
        if (!placeCheck.valid) {
          return NextResponse.json(
            { error: `Mjesto #${i + 1}: ${placeCheck.error}` },
            { status: 400 }
          )
        }
      }
    }

    const cleanedEntries = rawEntries.map((e: any) => ({
      id: e.id ? Number(e.id) : null,
      action: e.action === 'DELETE' ? 'DELETE' : e.id ? 'UPDATE' : 'ADD',
      country: cleanCountry(e.country),
      place_name: e.action === 'DELETE' ? cleanWs(e.place_name) : normalizePlaceName(e.place_name),
      parish: normalizeParishName(e.parish || '') || null,
      religions: parseReligions(e.religions),
      surnames_raw: normalizeSurnamesRaw(e.surnames_raw || '') || null,
      sources: parseSources(e.sources || []),
      latitude: typeof e.latitude === 'number' && Number.isFinite(e.latitude) ? e.latitude : null,
      longitude: typeof e.longitude === 'number' && Number.isFinite(e.longitude) ? e.longitude : null,
    }))

    const payload = {
      ir_code: researcher.ir_code,
      first_name: normalizePersonName(body.first_name) || researcher.first_name,
      last_name: normalizePersonName(body.last_name) || researcher.last_name,
      email: researcher.email,
      requested_email_change: cleanWs(body.requested_email_change || '') || null,
      phone: cleanWs(body.phone || '') || null,
      start_year: startYear,
      share_phone_allowed: Boolean(body.share_phone_allowed),
      entries: cleanedEntries,
      note: cleanWs(body.note || '') || null,
    }

    const tx = db.transaction(() => {
      const consumed = consumeActionToken(lookup.record.id, db)
      if (!consumed) {
        throw new Error('TOKEN_ALREADY_USED')
      }
      const info = db
        .prepare(
          `INSERT INTO map_submissions (submission_type, researcher_id, payload_json, gdpr_consent_at, status)
           VALUES ('EDIT_EXISTING', ?, ?, ?, 'PENDING')`
        )
        .run(researcher.id, JSON.stringify(payload), new Date().toISOString())
      return Number(info.lastInsertRowid)
    })

    const submissionId = tx()
    const adminUrl = `${getPublicBaseUrl(request)}/admin/karta?tab=izmjene`

    await sendAdminNewSubmissionNotification({
      submissionId,
      type: 'EDIT_EXISTING',
      researcherName: `${payload.first_name} ${payload.last_name}`,
      researcherEmail: researcher.email,
      irCode: researcher.ir_code,
      placesCount: cleanedEntries.filter((e: any) => e.action !== 'DELETE').length,
      adminUrl,
    }).catch(() => {})

    return NextResponse.json({
      ok: true,
      submissionId,
      message:
        'Vaš zahtjev za izmjenu podataka je zaprimljen i bit će objavljen nakon pregleda administratora.',
    })
  } catch (err: any) {
    if (err?.message === 'TOKEN_ALREADY_USED') {
      return NextResponse.json({ error: 'Ova poveznica je već iskorištena.' }, { status: 400 })
    }
    console.error('[POST /api/karta/self-edit/[token]] Greška:', err)
    return NextResponse.json({ error: 'Greška pri spremanju izmjena.' }, { status: 500 })
  }
}
