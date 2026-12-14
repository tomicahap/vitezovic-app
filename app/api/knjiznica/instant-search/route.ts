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

const CROATIAN_STOP_WORDS = new Set([
  'gdje',
  'se',
  'spominje',
  'spominju',
  'prezime',
  'prezimena',
  'ime',
  'imena',
  'u',
  'o',
  'za',
  'je',
  'su',
  'koje',
  'koji',
  'koja',
  'knjige',
  'knjiga',
  'knjizi',
  'ima',
  'li',
  'tko',
  'sto',
  'šta',
  'na',
  'iz',
  'od',
  'do',
  'po',
  'sa',
  's',
  'ili',
  'da',
  'ne',
  'te',
  'kao',
  'sve',
  'mi',
  'recite',
  'pronadi',
  'pronađi',
  'trazi',
  'traži',
  'podatak',
  'podatke',
  'mjesto',
  'mjestu',
])

function normalizeSearchText(raw?: unknown): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function extractQueryTokens(query: string): string[] {
  const normalized = normalizeSearchText(query)
  if (!normalized) return []
  const rawTokens = normalized.split(' ').filter(Boolean)
  const filtered = rawTokens.filter(
    (t) => t.length >= 2 && !CROATIAN_STOP_WORDS.has(t)
  )
  return Array.from(new Set(filtered.length > 0 ? filtered : rawTokens.filter((t) => t.length >= 2))).slice(0, 8)
}

function tokenMatchesField(fieldNormalized: string, token: string): boolean {
  if (!fieldNormalized || !token) return false
  if (fieldNormalized.includes(token)) return true
  if (token.length >= 5) {
    const stem = token.slice(0, token.length - 2)
    if (stem.length >= 4 && fieldNormalized.includes(stem)) return true
  }
  return false
}

function parseDigitalMetadata(raw: unknown): Record<string, any> {
  if (!raw) return {}
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, any>
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed
      }
    } catch {}
  }
  return {}
}

function toStringArray(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map((x) => String(x || '').trim()).filter(Boolean)
  }
  if (typeof val === 'string' && val.trim()) {
    return val
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
  }
  return []
}

export async function GET(request: NextRequest) {
  const auth = authorizeLibraryOrAiLibrary(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  const startedAt = Date.now()
  const q = (request.nextUrl.searchParams.get('q') || '').trim()
  const limitParam = Number(request.nextUrl.searchParams.get('limit') || 12)
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.trunc(limitParam), 1), 30) : 12

  if (q.length < 2) {
    return NextResponse.json(
      {
        query: q,
        books: [],
        totalMatches: 0,
        duration_ms: 0,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  }

  try {
    const tokens = extractQueryTokens(q)
    if (tokens.length === 0) {
      return NextResponse.json(
        {
          query: q,
          books: [],
          totalMatches: 0,
          duration_ms: Date.now() - startedAt,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      )
    }

    const db = getAppDb()
    const rows = db
      .prepare(
        `SELECT
           id, broj, naslov, autor, godina, izdavac, mjesto,
           signatura, udk, napomena, stranice, digital_page_count,
           cover_url, google_file_search_doc_name, local_book_id, digital_metadata
         FROM library_books
         WHERE COALESCE(is_digital, 0) = 1
            OR TRIM(COALESCE(google_file_search_doc_name, '')) != ''`
      )
      .all() as any[]

    const scored: Array<{
      score: number
      matchedTokenCount: number
      item: Record<string, any>
    }> = []

    for (const row of rows) {
      const meta = parseDigitalMetadata(row.digital_metadata)
      const surnames = toStringArray(meta.surnames)
      const places = toStringArray(meta.places)
      const keywords = toStringArray(meta.keywords)
      const summary = String(meta.summary || row.napomena || '').trim()

      const fields: Array<{ label: string; weight: number; norm: string }> = [
        { label: 'Naslov', weight: 10, norm: normalizeSearchText(row.naslov) },
        { label: 'Prezimena', weight: 9, norm: normalizeSearchText(surnames.join(' ')) },
        { label: 'Autor', weight: 8, norm: normalizeSearchText(row.autor) },
        {
          label: 'Mjesta',
          weight: 8,
          norm: normalizeSearchText([places.join(' '), row.mjesto].filter(Boolean).join(' ')),
        },
        { label: 'Ključne riječi', weight: 7, norm: normalizeSearchText(keywords.join(' ')) },
        { label: 'Sažetak', weight: 5, norm: normalizeSearchText(summary) },
        {
          label: 'Katalog',
          weight: 4,
          norm: normalizeSearchText(
            [row.signatura, row.udk, row.izdavac, row.godina].filter(Boolean).join(' ')
          ),
        },
      ]

      let score = 0
      const matchedTokens = new Set<string>()
      const matchedLabels = new Set<string>()

      for (const token of tokens) {
        let tokenMatched = false
        for (const f of fields) {
          if (tokenMatchesField(f.norm, token)) {
            score += f.weight
            matchedLabels.add(f.label)
            tokenMatched = true
          }
        }
        if (tokenMatched) {
          matchedTokens.add(token)
        }
      }

      if (score <= 0) continue

      const normalizedFullQuery = normalizeSearchText(q)
      if (normalizedFullQuery.length >= 4 && fields[0].norm.includes(normalizedFullQuery)) {
        score += 15
      }
      if (matchedTokens.size === tokens.length && tokens.length > 1) {
        score += 8
      }

      const rawPageCount = Number(row.digital_page_count || row.stranice || 0)

      scored.push({
        score,
        matchedTokenCount: matchedTokens.size,
        item: {
          id: Number(row.id),
          broj: row.broj ?? null,
          naslov: String(row.naslov || ''),
          autor: row.autor || null,
          godina: row.godina || null,
          izdavac: row.izdavac || null,
          signatura: row.signatura || null,
          cover_url: row.cover_url || null,
          digital_page_count: Number.isFinite(rawPageCount) && rawPageCount > 0 ? rawPageCount : null,
          google_file_search_doc_name: row.google_file_search_doc_name || null,
          matchedIn: Array.from(matchedLabels),
          summarySnippet: summary ? (summary.length > 180 ? `${summary.slice(0, 177)}…` : summary) : null,
          surnames: surnames.slice(0, 8),
          places: places.slice(0, 8),
          keywords: keywords.slice(0, 8),
          catalogUrl: `/library?bookId=${Number(row.id)}`,
        },
      })
    }

    scored.sort((a, b) => {
      if (b.matchedTokenCount !== a.matchedTokenCount) {
        return b.matchedTokenCount - a.matchedTokenCount
      }
      if (b.score !== a.score) {
        return b.score - a.score
      }
      return String(a.item.naslov).localeCompare(String(b.item.naslov), 'hr')
    })

    const durationMs = Date.now() - startedAt
    return NextResponse.json(
      {
        query: q,
        books: scored.slice(0, limit).map((s) => s.item),
        totalMatches: scored.length,
        duration_ms: durationMs,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    console.error('[Instant Search Digital Library Error]:', error)
    return NextResponse.json(
      { error: 'Greška pri brzoj pretrazi kataloga digitalnih knjiga.' },
      { status: 500 }
    )
  }
}
