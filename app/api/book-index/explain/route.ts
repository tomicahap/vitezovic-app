import { NextRequest, NextResponse } from 'next/server'
import {
  explainSingleBookPassage,
  generateCombinedContextOverview,
  normalizeSearchResultItem,
  recordBookIndexSearchUsage,
  type BookIndexSearchMode,
} from '@/lib/book-index-server'
import { requireModuleAccess } from '@/lib/module-auth-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function normalizeModeParam(raw?: string | null): BookIndexSearchMode {
  const v = String(raw || '').trim().toLowerCase()
  if (v === 'exact' || v === 'descriptive') return v
  return 'auto'
}

export async function POST(request: NextRequest) {
  const auth = requireModuleAccess(request, 'ai_library')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  let body: any = {}
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Neispravan zahtjev.' }, { status: 400 })
  }

  const query = String(body?.query || '').trim()
  if (query.length < 2) {
    return NextResponse.json({ error: 'Nedostaje tekst upita.' }, { status: 400 })
  }

  const scope = body?.scope === 'single' ? 'single' : 'overview'
  const callerUserRef = String(
    auth.actor.email || auth.actor.name || auth.actor.id || 'user'
  )
  const startedAt = Date.now()

  if (scope === 'single') {
    const item = body?.item
    if (!item || typeof item !== 'object') {
      return NextResponse.json({ error: 'Nedostaju podaci odlomka.' }, { status: 400 })
    }
    const passage = String(
      item.raw_excerpt || item.kwic_excerpt || item.ai_summary || ''
    ).trim()
    if (!passage) {
      return NextResponse.json(
        { error: 'Nema teksta odlomka za analizu.' },
        { status: 400 }
      )
    }

    const res = await explainSingleBookPassage({
      query,
      book_title: String(item.book_title || 'Nepoznata knjiga'),
      author: String(item.author || ''),
      year: item.year ? Number(item.year) : null,
      book_page: Math.max(1, Math.trunc(Number(item.book_page || 1))),
      book_section: item.book_section ? String(item.book_section) : null,
      passage,
    })

    if (!res.ok) {
      return NextResponse.json(
        { error: res.reason || 'AI analiza odlomka nije uspjela.' },
        { status: 502 }
      )
    }

    if (!res.cached && res.usage && res.usage.totalTokens > 0) {
      recordBookIndexSearchUsage({
        userId: auth.actor.id,
        userRef: callerUserRef,
        queryText: `[AI odlomak] ${query} (${String(item.book_title || '').slice(0, 60)}, str. ${item.book_page || 1})`,
        searchMode: 'exact',
        minSimilarity: Number(item.match_percent || 60),
        resultData: {
          model_used: res.model || '',
          took_ms: Date.now() - startedAt,
          results: [item],
          usage: res.usage,
        },
      })
    }

    return NextResponse.json({
      ok: true,
      explanation: res.explanation,
      model: res.model,
      cached: Boolean(res.cached),
      usage: res.usage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    })
  }

  const rawResults = Array.isArray(body?.results) ? body.results : []
  if (rawResults.length === 0) {
    return NextResponse.json(
      { error: 'Nema pronađenih rezultata za sažetak.' },
      { status: 400 }
    )
  }

  const mode = normalizeModeParam(body?.mode)
  const normalized = rawResults.slice(0, 5).map((r: any) => ({
    ...normalizeSearchResultItem(r),
    kwic_excerpt: r?.kwic_excerpt ? String(r.kwic_excerpt) : null,
    raw_excerpt: r?.raw_excerpt ? String(r.raw_excerpt) : null,
  }))

  const ov = await generateCombinedContextOverview(query, mode, normalized)
  if (!ov.ok) {
    return NextResponse.json(
      { error: ov.reason || 'AI sažetak konteksta nije uspio.' },
      { status: 502 }
    )
  }

  if (!ov.cached && ov.usage && ov.usage.totalTokens > 0) {
    recordBookIndexSearchUsage({
      userId: auth.actor.id,
      userRef: callerUserRef,
      queryText: `[AI pregled] ${query}`,
      searchMode: 'descriptive',
      minSimilarity: 60,
      resultData: {
        model_used: ov.model || '',
        took_ms: Date.now() - startedAt,
        results: normalized,
        usage: ov.usage,
      },
    })
  }

  return NextResponse.json({
    ok: true,
    summary: ov.summary,
    model: ov.model,
    cached: Boolean(ov.cached),
    usage: ov.usage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
  })
}
