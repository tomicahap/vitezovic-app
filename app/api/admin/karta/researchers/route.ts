import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaDb } from '@/lib/karta/db'
import { cleanEmailInput, cleanWs } from '@/lib/karta/normalize'
import { TrashService } from '@/lib/trash'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const q = cleanWs(request.nextUrl.searchParams.get('q') || '').toLowerCase()
  const status = request.nextUrl.searchParams.get('status') || ''

  const db = getKartaDb()
  const where: string[] = []
  const params: any[] = []
  if (status) {
    where.push('r.status = ?')
    params.push(status)
  }
  if (q) {
    where.push('(lower(r.ir_code) LIKE ? OR lower(r.first_name) LIKE ? OR lower(r.last_name) LIKE ? OR lower(r.email) LIKE ?)')
    const like = `%${q}%`
    params.push(like, like, like, like)
  }

  const rows = db
    .prepare(
      `SELECT r.*,
              (SELECT COUNT(*) FROM map_research_entries e WHERE e.researcher_id = r.id) AS entry_count,
              (SELECT COUNT(*) FROM map_research_entries e WHERE e.researcher_id = r.id AND e.status = 'NEEDS_REVIEW') AS review_entry_count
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
  db.prepare(
    `UPDATE map_researchers
     SET first_name = ?, last_name = ?, email = ?, phone = ?, start_year = ?,
         share_phone_allowed = ?, status = ?, admin_note = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(
    cleanWs(body.first_name ?? existing.first_name),
    cleanWs(body.last_name ?? existing.last_name),
    cleanEmailInput(body.email ?? existing.email),
    cleanWs(body.phone ?? existing.phone ?? '') || null,
    Number(body.start_year ?? existing.start_year),
    body.share_phone_allowed !== undefined ? (body.share_phone_allowed ? 1 : 0) : existing.share_phone_allowed,
    status,
    body.admin_note !== undefined ? (cleanWs(body.admin_note) || null) : existing.admin_note,
    id
  )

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
