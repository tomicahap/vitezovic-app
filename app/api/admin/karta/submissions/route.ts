import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaDb } from '@/lib/karta/db'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const typeFilter = request.nextUrl.searchParams.get('type') || ''
  const statusFilter = request.nextUrl.searchParams.get('status') || ''

  const db = getKartaDb()
  const where: string[] = []
  const params: any[] = []
  if (typeFilter) {
    where.push('s.submission_type = ?')
    params.push(typeFilter)
  }
  if (statusFilter) {
    where.push('s.status = ?')
    params.push(statusFilter)
  }

  const sql = `
    SELECT s.*, r.ir_code AS existing_ir_code, r.first_name AS ex_first_name, r.last_name AS ex_last_name,
           r.email AS ex_email, r.phone AS ex_phone, r.start_year AS ex_start_year, r.share_phone_allowed AS ex_share_phone
    FROM map_submissions s
    LEFT JOIN map_researchers r ON r.id = s.researcher_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY CASE s.status WHEN 'PENDING' THEN 0 ELSE 1 END, s.created_at DESC
    LIMIT 200
  `
  const rows = db.prepare(sql).all(...params) as any[]

  const submissions = rows.map((row) => {
    let payload: any = {}
    try { payload = JSON.parse(row.payload_json || '{}') } catch {}

    // Detekcija postojećeg e-maila za NEW_RESEARCHER
    let emailMatches: any[] = []
    if (row.submission_type === 'NEW_RESEARCHER' && payload.email) {
      emailMatches = db
        .prepare('SELECT id, ir_code, first_name, last_name, status FROM map_researchers WHERE lower(email) = lower(?)')
        .all(String(payload.email)) as any[]
    }

    // Za EDIT_EXISTING učitaj postojeće upise radi "prije → poslije" usporedbe
    let currentEntries: any[] = []
    if (row.submission_type === 'EDIT_EXISTING' && row.researcher_id) {
      currentEntries = (
        db
          .prepare('SELECT * FROM map_research_entries WHERE researcher_id = ?')
          .all(row.researcher_id) as any[]
      ).map((e) => ({
        ...e,
        religions: JSON.parse(e.religions_json || '[]'),
        sources: JSON.parse(e.sources_json || '[]'),
      }))
    }

    return {
      ...row,
      payload,
      emailMatches,
      currentResearcher: row.researcher_id
        ? {
            ir_code: row.existing_ir_code,
            first_name: row.ex_first_name,
            last_name: row.ex_last_name,
            email: row.ex_email,
            phone: row.ex_phone,
            start_year: row.ex_start_year,
            share_phone_allowed: Boolean(row.ex_share_phone),
          }
        : null,
      currentEntries,
    }
  })

  return NextResponse.json({ submissions })
}
