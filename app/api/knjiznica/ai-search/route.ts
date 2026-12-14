import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService, DigitalLibraryTelemetryDB } from '@/lib/database'
import { requireModuleAccess } from '@/lib/module-auth-server'
import {
  getDigitalLibraryStatusSummary,
  searchDigitalLibraryWithGemini,
} from '@/lib/digital-library-ai'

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

  return NextResponse.json(getDigitalLibraryStatusSummary())
}

export async function POST(request: NextRequest) {
  const auth = authorizeLibraryOrAiLibrary(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  let body: Record<string, any>
  try {
    body = (await request.json()) as Record<string, any>
  } catch {
    return NextResponse.json({ error: 'Neispravan JSON zahtjev.' }, { status: 400 })
  }

  const query = typeof body.query === 'string' ? body.query.trim() : ''
  if (!query) {
    return NextResponse.json(
      { error: 'Unesite pitanje ili pojam za pretragu digitalnih knjiga.' },
      { status: 400 }
    )
  }

  const googleDocName =
    typeof body.google_doc_name === 'string' && body.google_doc_name.trim()
      ? body.google_doc_name.trim()
      : null

  const sessionKey =
    typeof body.session_key === 'string' && body.session_key.trim()
      ? body.session_key.trim()
      : ''

  if (sessionKey) {
    DigitalLibraryTelemetryDB.upsertPresence({
      sessionKey,
      userId: auth.actor.id,
      userName: auth.actor.name,
      userEmail: auth.actor.email,
      userRole: auth.actor.role,
      status: 'searching',
      currentQuery: query.slice(0, 240),
    })
  }

  try {
    const result = await searchDigitalLibraryWithGemini({
      query,
      googleDocName,
    })

    DigitalLibraryTelemetryDB.insertSearchHistory({
      userId: auth.actor.id,
      userName: auth.actor.name,
      userEmail: auth.actor.email,
      userRole: auth.actor.role,
      query,
      googleDocName,
      filteredBookTitle: result.filteredBook?.naslov || null,
      sourcesCount: result.sources.length,
      tookMs: result.tookMs,
      modelUsed: result.model || null,
      answerPreview: result.answer || null,
    })

    if (sessionKey) {
      DigitalLibraryTelemetryDB.upsertPresence({
        sessionKey,
        userId: auth.actor.id,
        userName: auth.actor.name,
        userEmail: auth.actor.email,
        userRole: auth.actor.role,
        status: 'browsing',
        currentQuery: null,
        lastQuery: query.slice(0, 240),
      })
    }

    try {
      DatabaseService.insertLog({
        userId: auth.actor.id,
        userName: auth.actor.name,
        userRole: auth.actor.role,
        action: 'AI pretraga digitalnih knjiga',
        details: `Upit: „${query}”${
          result.filteredBook ? ` (knjiga: ${result.filteredBook.naslov})` : ''
        } — izvora: ${result.sources.length}, trajanje: ${result.tookMs} ms`,
      })
    } catch {}

    return NextResponse.json(result)
  } catch (error: any) {
    if (sessionKey) {
      DigitalLibraryTelemetryDB.upsertPresence({
        sessionKey,
        userId: auth.actor.id,
        userName: auth.actor.name,
        userEmail: auth.actor.email,
        userRole: auth.actor.role,
        status: 'browsing',
        currentQuery: null,
      })
    }

    const statusCode =
      typeof error?.statusCode === 'number'
        ? error.statusCode
        : typeof error?.status === 'number'
          ? error.status
          : 502

    console.error('[AI Search Digital Library] Error:', error)
    return NextResponse.json(
      {
        error:
          error?.message ||
          'Greška pri komunikaciji s Google Gemini File Search servisom.',
      },
      { status: statusCode >= 400 && statusCode < 600 ? statusCode : 500 }
    )
  }
}
