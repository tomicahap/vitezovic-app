import { NextRequest, NextResponse } from 'next/server'
import {
  getBookIndexConfig,
  openBookIndexSearchStream,
  recordBookIndexSearchUsage,
} from '@/lib/book-index-server'
import { requireModuleAccess } from '@/lib/module-auth-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const auth = requireModuleAccess(request, 'ai_library')
  if (!auth.ok) {
    return NextResponse.json(
      { detail: auth.error || 'Nemate ovlast za korištenje AI Knjižnice.' },
      { status: auth.status }
    )
  }

  const cfg = getBookIndexConfig()
  if (!cfg.enabled) {
    return NextResponse.json(
      { detail: 'AI Knjižnica trenutno je onemogućena u postavkama sustava.' },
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

  let parsedReq: { query?: string; mode?: string; min_similarity?: number } = {}
  try {
    parsedReq = JSON.parse(bodyText)
  } catch {}

  const callerUserRef = String(
    auth.actor.email || auth.actor.name || auth.actor.id || 'user'
  )

  try {
    const upstream = await openBookIndexSearchStream(bodyText, callerUserRef)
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

    const decoder = new TextDecoder('utf-8')
    let ndjsonBuffer = ''
    let recorded = false

    const handleLine = (line: string) => {
      if (recorded) return
      const clean = line.trim()
      if (!clean) return
      try {
        const ev = JSON.parse(clean)
        if (ev?.type === 'result' && ev?.data) {
          recorded = true
          recordBookIndexSearchUsage({
            userId: auth.actor.id,
            userRef: callerUserRef,
            queryText: String(parsedReq.query || ev.data.query || ''),
            searchMode: parsedReq.mode,
            minSimilarity: parsedReq.min_similarity,
            resultData: ev.data,
          })
        }
      } catch {}
    }

    const teeStream = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        controller.enqueue(chunk)
        try {
          ndjsonBuffer += decoder.decode(chunk, { stream: true })
          const lines = ndjsonBuffer.split('\n')
          ndjsonBuffer = lines.pop() ?? ''
          for (const line of lines) handleLine(line)
        } catch {}
      },
      flush() {
        try {
          const tail = ndjsonBuffer + decoder.decode()
          if (tail.trim()) handleLine(tail)
        } catch {}
      },
    })

    const pipedBody = upstream.body.pipeThrough(teeStream)

    return new Response(pipedBody, {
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
