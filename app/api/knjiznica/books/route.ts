import { NextRequest, NextResponse } from 'next/server'
import { getAppDb } from '@/lib/database'
import { requireModuleAccess } from '@/lib/module-auth-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function authorizeLibraryOrAiLibrary(request: NextRequest) {
  const libAuth = requireModuleAccess(request, 'library')
  if (libAuth.ok) return libAuth
  if (libAuth.status === 401) return libAuth
  const aiAuth = requireModuleAccess(request, 'ai_library')
  if (aiAuth.ok) return aiAuth
  return libAuth
}

export async function GET(request: NextRequest) {
  const auth = authorizeLibraryOrAiLibrary(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const db = getAppDb()
    const rows = db
      .prepare(
        `SELECT
           id,
           naslov,
           autor,
           godina,
           google_file_search_doc_name,
           COALESCE(NULLIF(digital_page_count, 0), CAST(stranice AS INTEGER), 0) AS digital_page_count,
           cover_url
         FROM library_books
         WHERE COALESCE(is_digital, 0) = 1
            OR TRIM(COALESCE(google_file_search_doc_name, '')) != ''
         ORDER BY naslov COLLATE NOCASE ASC, id ASC`
      )
      .all() as any[]

    return NextResponse.json(
      {
        books: rows.map((r) => ({
          id: Number(r.id),
          naslov: String(r.naslov || ''),
          autor: r.autor || null,
          godina: r.godina || null,
          google_file_search_doc_name: r.google_file_search_doc_name || null,
          digital_page_count: Number(r.digital_page_count || 0),
          cover_url: r.cover_url || null,
        })),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    console.error('[Digital Library Books GET Error]:', error)
    return NextResponse.json(
      { error: 'Greška pri dohvaćanju popisa digitalnih knjiga.' },
      { status: 500 }
    )
  }
}
