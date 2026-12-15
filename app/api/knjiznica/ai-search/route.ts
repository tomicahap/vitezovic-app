import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService, getAppDb } from '@/lib/database'
import { DigitalLibraryTelemetryDB } from '@/lib/digital-library-db'
import { getDigitalLibraryPermissions } from '@/lib/inquiry-permissions'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { isBoardMember } from '@/lib/utils'
import {
  getDigitalLibraryStatusSummary,
  searchDigitalLibraryWithGemini,
} from '@/lib/digital-library-ai'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function authorizeDigitalLibrary(request: NextRequest) {
  const dlAuth = requireModuleAccess(request, 'digital_library')
  if (dlAuth.ok) return dlAuth
  if (dlAuth.status === 401) return dlAuth
  const aiAuth = requireModuleAccess(request, 'ai_library')
  if (aiAuth.ok) return aiAuth
  return dlAuth
}

function resolveCanSeePdfPages(actor: { id: string; email?: string; role: string; member?: any }): boolean {
  const role = String(actor.role || '').trim().toLowerCase()
  if (role === 'admin' || role === 'moderator') return true
  if (actor.member && getDigitalLibraryPermissions(actor.member).edit) return true

  try {
    const db = getAppDb()
    const numId = Number(actor.id)
    let memberRow: any = actor.member || null
    if (!memberRow && Number.isFinite(numId) && numId > 0 && numId !== 2579) {
      memberRow = db
        .prepare('SELECT id, functions, expelled, deceased, access_rights, accessRights FROM members WHERE id = ? LIMIT 1')
        .get(numId)
    }
    if (!memberRow && actor.email) {
      memberRow = db
        .prepare(
          'SELECT id, functions, expelled, deceased, access_rights, accessRights FROM members WHERE lower(trim(email)) = ? LIMIT 1'
        )
        .get(actor.email.trim().toLowerCase())
    }
    if (!memberRow) return false
    if (memberRow.deceased === 1 || memberRow.expelled === 1) return false
    if (getDigitalLibraryPermissions(memberRow).edit) return true
    return isBoardMember(memberRow)
  } catch {
    return false
  }
}

export async function GET(request: NextRequest) {
  const auth = authorizeDigitalLibrary(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  return NextResponse.json(getDigitalLibraryStatusSummary())
}

export async function POST(request: NextRequest) {
  const auth = authorizeDigitalLibrary(request)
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

  const canSeePdfPages = resolveCanSeePdfPages(auth.actor)

  try {
    const result = await searchDigitalLibraryWithGemini({
      query,
      canSeePdfPages,
    })

    console.log(
      `[AI Search Digital Library] model=${result.model_used} duration_ms=${result.duration_ms} sources=${result.sources.length} canSeePdfPages=${canSeePdfPages} query="${query.slice(0, 80)}"`
    )

    DigitalLibraryTelemetryDB.insertSearchHistory({
      userId: auth.actor.id,
      userName: auth.actor.name,
      userEmail: auth.actor.email,
      userRole: auth.actor.role,
      query,
      googleDocName: null,
      filteredBookTitle: null,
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
        details: `Upit: „${query}” — izvora: ${result.sources.length}, trajanje: ${result.tookMs} ms`,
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
