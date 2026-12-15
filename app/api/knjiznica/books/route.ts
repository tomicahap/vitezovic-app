import { NextRequest, NextResponse } from 'next/server'
import { getDigitalLibraryDb } from '@/lib/digital-library-db'
import { requireModuleAccess } from '@/lib/module-auth-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function authorizeDigitalLibrary(request: NextRequest) {
  const dlAuth = requireModuleAccess(request, 'digital_library')
  if (dlAuth.ok) return dlAuth
  if (dlAuth.status === 401) return dlAuth
  const libAuth = requireModuleAccess(request, 'library')
  if (libAuth.ok) return libAuth
  const aiAuth = requireModuleAccess(request, 'ai_library')
  if (aiAuth.ok) return aiAuth
  return dlAuth
}

export async function GET(request: NextRequest) {
  const auth = authorizeDigitalLibrary(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const db = getDigitalLibraryDb()
    const rows = db
      .prepare(
        `SELECT
           id,
           physical_book_id,
           naslov,
           autor,
           godina,
           google_file_search_doc_name,
           COALESCE(NULLIF(digital_page_count, 0), CAST(stranice AS INTEGER), 0) AS digital_page_count,
           cover_url
         FROM digital_books
         ORDER BY naslov COLLATE NOCASE ASC, id ASC`
      )
      .all() as any[]

    return NextResponse.json(
      {
        books: rows.map((r) => ({
          id: Number(r.id),
          physical_book_id: r.physical_book_id ? Number(r.physical_book_id) : null,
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
