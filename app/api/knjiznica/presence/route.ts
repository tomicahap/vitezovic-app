import { NextRequest, NextResponse } from 'next/server'
import { DigitalLibraryTelemetryDB } from '@/lib/database'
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

export async function POST(request: NextRequest) {
  const auth = authorizeLibraryOrAiLibrary(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  let body: Record<string, any> = {}
  try {
    body = (await request.json()) as Record<string, any>
  } catch {
    return NextResponse.json({ error: 'Neispravan JSON zahtjev.' }, { status: 400 })
  }

  // Podrška i za sendBeacon s action: 'disconnect'
  const sessionKey = typeof body.sessionKey === 'string' ? body.sessionKey.trim() : ''
  if (!sessionKey) {
    return NextResponse.json({ error: 'Nedostaje identifikator sesije.' }, { status: 400 })
  }

  if (body.action === 'disconnect') {
    DigitalLibraryTelemetryDB.removePresence(sessionKey)
    return NextResponse.json({ ok: true })
  }

  const status = body.status === 'searching' ? 'searching' : 'browsing'
  const currentQuery =
    typeof body.currentQuery === 'string' && body.currentQuery.trim()
      ? body.currentQuery.trim().slice(0, 240)
      : null

  DigitalLibraryTelemetryDB.upsertPresence({
    sessionKey,
    userId: auth.actor.id,
    userName: auth.actor.name,
    userEmail: auth.actor.email,
    userRole: auth.actor.role,
    status,
    currentQuery,
  })

  return NextResponse.json({ ok: true })
}

export async function DELETE(request: NextRequest) {
  const auth = authorizeLibraryOrAiLibrary(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  let sessionKey = request.nextUrl.searchParams.get('sessionKey')?.trim() || ''
  if (!sessionKey) {
    try {
      const body = (await request.json()) as Record<string, any>
      if (typeof body?.sessionKey === 'string') {
        sessionKey = body.sessionKey.trim()
      }
    } catch {}
  }

  if (sessionKey) {
    DigitalLibraryTelemetryDB.removePresence(sessionKey)
  }

  return NextResponse.json({ ok: true })
}
