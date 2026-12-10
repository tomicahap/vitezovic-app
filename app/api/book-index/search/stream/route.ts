import { NextRequest, NextResponse } from 'next/server'
import {
  getBookIndexConfig,
  openBookIndexSearchStream,
  resolveBookIndexActor,
} from '@/lib/book-index-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const actor = resolveBookIndexActor(request)
  if (!actor.authenticated) {
    return NextResponse.json(
      { detail: 'Prijava je obvezna za pretragu knjiga.' },
      { status: 401 }
    )
  }

  const cfg = getBookIndexConfig()
  if (!cfg.enabled) {
    return NextResponse.json(
      { detail: 'Pretraga indeksiranih knjiga trenutno je onemogućena u postavkama.' },
      { status: 503 }
    )
  }
  if (!cfg.apiUrl) {
    return NextResponse.json(
      {
        detail:
          'Book Index servis još nije povezan. Administrator može upisati URL u Postavke → Integracije.',
      },
      { status: 503 }
    )
  }

  let bodyText = ''
  try {
    bodyText = await request.text()
  } catch {
    return NextResponse.json({ detail: 'Neispravan zahtjev.' }, { status: 400 })
  }

  try {
    const upstream = await openBookIndexSearchStream(bodyText, actor.userRef)
    if (!upstream.ok || !upstream.body) {
      const errText = await upstream.text().catch(() => '')
      let detail = `Servis pretrage vratio status ${upstream.status}.`
      try {
        const parsed = JSON.parse(errText)
        if (parsed?.detail) detail = String(parsed.detail)
      } catch {
        if (errText.trim()) detail = errText.slice(0, 200)
      }
      return NextResponse.json({ detail }, { status: upstream.status || 502 })
    }

    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    })
  } catch (err: any) {
    return NextResponse.json(
      {
        detail:
          err?.message ||
          'Nije moguće kontaktirati Book Index servis na poslužitelju.',
      },
      { status: 502 }
    )
  }
}
