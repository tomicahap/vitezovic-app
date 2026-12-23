import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaDb } from '@/lib/karta/db'
import { DatabaseService } from '@/lib/database'
import { cleanEmailInput, cleanWs } from '@/lib/karta/normalize'
import { TrashService } from '@/lib/trash'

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

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const db = getKartaDb()

  // Detaljni prikaz jednog istraživača sa svim upisima i poviješću zahtjeva za kontakt
  const idParam = request.nextUrl.searchParams.get('id')
  if (idParam) {
    const rid = Number(idParam)
    if (!Number.isFinite(rid) || rid <= 0) {
      return NextResponse.json({ error: 'Neispravan ID istraživača.' }, { status: 400 })
    }
    const researcher = db.prepare('SELECT * FROM map_researchers WHERE id = ? LIMIT 1').get(rid) as any
    if (!researcher) {
      return NextResponse.json({ error: 'Istraživač nije pronađen.' }, { status: 404 })
    }
    const entries = (
      db
        .prepare(
          `SELECT * FROM map_research_entries
           WHERE researcher_id = ?
           ORDER BY CASE status WHEN 'NEEDS_REVIEW' THEN 0 ELSE 1 END, place_name ASC`
        )
        .all(rid) as any[]
    ).map((e) => ({
      ...e,
      religions: safeJsonArray(e.religions_json),
      sources: safeJsonArray(e.sources_json),
    }))
    const contactRequests = db
      .prepare(
        `SELECT cr.*, e.place_name
         FROM map_contact_requests cr
         LEFT JOIN map_research_entries e ON e.id = cr.entry_id
         WHERE cr.researcher_id = ?
         ORDER BY cr.created_at DESC`
      )
      .all(rid)

    return NextResponse.json({
      researcher,
      entries,
      contactRequests,
    })
  }

  const q = cleanWs(request.nextUrl.searchParams.get('q') || '').toLowerCase()
  const status = request.nextUrl.searchParams.get('status') || ''
  const deceasedParam = request.nextUrl.searchParams.get('deceased') || ''

  const where: string[] = []
  const params: any[] = []
  if (deceasedParam === '1' || deceasedParam === 'true') {
    where.push('COALESCE(r.is_deceased, 0) = 1')
  } else if (status) {
    where.push('r.status = ?')
    params.push(status)
  }
  if (q) {
    where.push(
      `(lower(r.ir_code) LIKE ? OR lower(r.first_name) LIKE ? OR lower(r.last_name) LIKE ? OR lower(r.first_name || ' ' || r.last_name) LIKE ? OR lower(r.email) LIKE ? OR lower(COALESCE(r.phone, '')) LIKE ? OR lower(COALESCE(r.admin_note, '')) LIKE ?)`
    )
    const like = `%${q}%`
    params.push(like, like, like, like, like, like, like)
  }

  const rows = db
    .prepare(
      `SELECT r.*,
              (SELECT COUNT(*) FROM map_research_entries e WHERE e.researcher_id = r.id) AS entry_count,
              (SELECT COUNT(*) FROM map_research_entries e WHERE e.researcher_id = r.id AND e.latitude IS NOT NULL AND e.longitude IS NOT NULL) AS coords_count,
              (SELECT COUNT(*) FROM map_research_entries e WHERE e.researcher_id = r.id AND e.status = 'NEEDS_REVIEW') AS review_entry_count,
              (SELECT GROUP_CONCAT(DISTINCT e.country) FROM map_research_entries e WHERE e.researcher_id = r.id) AS countries_summary,
              (SELECT GROUP_CONCAT(e.place_name, ', ') FROM map_research_entries e WHERE e.researcher_id = r.id) AS places_summary,
              (SELECT COUNT(*) FROM map_contact_requests cr WHERE cr.researcher_id = r.id) AS contact_requests_count
       FROM map_researchers r
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY r.ir_code ASC`
    )
    .all(...params)

  return NextResponse.json({ researchers: rows })
}

export async function PATCH(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const body = await request.json().catch(() => null)
  const id = Number(body?.id)
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: 'Neispravan ID istraživača.' }, { status: 400 })
  }

  const db = getKartaDb()
  const existing = db.prepare('SELECT * FROM map_researchers WHERE id = ?').get(id) as any
  if (!existing) return NextResponse.json({ error: 'Istraživač nije pronađen.' }, { status: 404 })

  const status = ['ACTIVE', 'ARCHIVED', 'NEEDS_REVIEW'].includes(body.status) ? body.status : existing.status
  const prevDeceased = Boolean(existing.is_deceased)
  const nextDeceased = body.is_deceased !== undefined ? (body.is_deceased ? 1 : 0) : (existing.is_deceased ? 1 : 0)
  const nextDeceasedNote =
    body.deceased_note !== undefined
      ? (cleanWs(body.deceased_note) || null)
      : (existing.deceased_note || null)

  db.prepare(
    `UPDATE map_researchers
     SET first_name = ?, last_name = ?, email = ?, phone = ?, start_year = ?,
         share_phone_allowed = ?, status = ?, is_deceased = ?, deceased_note = ?,
         admin_note = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    cleanWs(body.first_name ?? existing.first_name),
    cleanWs(body.last_name ?? existing.last_name),
    cleanEmailInput(body.email ?? existing.email),
    cleanWs(body.phone ?? existing.phone ?? '') || null,
    Number(body.start_year ?? existing.start_year),
    body.share_phone_allowed !== undefined ? (body.share_phone_allowed ? 1 : 0) : existing.share_phone_allowed,
    status,
    nextDeceased,
    nextDeceasedNote,
    body.admin_note !== undefined ? (cleanWs(body.admin_note) || null) : existing.admin_note,
    id
  )

  if (prevDeceased !== Boolean(nextDeceased)) {
    try {
      DatabaseService.insertLog({
        action: nextDeceased ? 'Karta: Istraživač označen kao preminuo' : 'Karta: Uklonjena oznaka preminulog istraživača',
        user: auth.actor.name,
        userId: auth.actor.id,
        role: auth.actor.role,
        details: `${existing.ir_code} (${existing.first_name} ${existing.last_name})${nextDeceasedNote ? ` — napomena: ${nextDeceasedNote}` : ''}`,
        timestamp: new Date().toISOString(),
      })
    } catch {}
  }

  return NextResponse.json({ ok: true })
}

export async function DELETE(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const id = Number(request.nextUrl.searchParams.get('id'))
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: 'Neispravan ID istraživača.' }, { status: 400 })
  }

  const db = getKartaDb()
  const existing = db.prepare('SELECT * FROM map_researchers WHERE id = ?').get(id) as any
  if (!existing) return NextResponse.json({ error: 'Istraživač nije pronađen.' }, { status: 404 })

  const relatedEntries = db.prepare('SELECT * FROM map_research_entries WHERE researcher_id = ?').all(id)
  try {
    TrashService.trashKartaItem({
      entityType: 'map_researcher',
      originalId: id,
      title: `${existing.ir_code} — ${existing.first_name} ${existing.last_name}`,
      subtitle: existing.email,
      data: existing,
      related: { entries: relatedEntries },
      actor: { id: auth.actor.id, name: auth.actor.name, role: auth.actor.role, email: auth.actor.email },
    })
  } catch (e) {
    console.warn('[Karta] Trash warning:', e)
  }

  db.prepare('DELETE FROM map_researchers WHERE id = ?').run(id)
  return NextResponse.json({ ok: true })
}
