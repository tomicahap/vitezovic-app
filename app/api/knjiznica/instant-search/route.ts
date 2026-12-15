import { NextRequest, NextResponse } from 'next/server'
import { getAppDb } from '@/lib/database'
import {
  DigitalBookPagesDB,
  DigitalLibraryTelemetryDB,
  getDigitalLibraryDb,
} from '@/lib/digital-library-db'
import { getDigitalLibraryPermissions } from '@/lib/inquiry-permissions'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { isBoardMember } from '@/lib/utils'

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
  const auth = authorizeDigitalLibrary(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  const startedAt = Date.now()
  const q = (request.nextUrl.searchParams.get('q') || '').trim()
  const limitParam = Number(request.nextUrl.searchParams.get('limit') || 50)
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(Math.trunc(limitParam), 1), 200) : 50
  const shouldLog = request.nextUrl.searchParams.get('log') === '1'
  const sessionKey = (request.nextUrl.searchParams.get('sessionKey') || '').trim()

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

    const db = getDigitalLibraryDb()
    const canSeePdfPages = resolveCanSeePdfPages(auth.actor)
    const ftsResult = DigitalBookPagesDB.searchPages(q, { limit: 150 })

    const pageHitsByBook = new Map<
      number,
      {
        bestRank: number
        hitCount: number
        pages: Array<{
          printed_page_label: string | null
          pdf_page?: number
          snippet?: string
        }>
      }
    >()

    for (const hit of ftsResult.hits) {
      let bucket = pageHitsByBook.get(hit.bookId)
      if (!bucket) {
        bucket = { bestRank: hit.rank, hitCount: 0, pages: [] }
        pageHitsByBook.set(hit.bookId, bucket)
      }
      bucket.hitCount += 1
      if (hit.rank < bucket.bestRank) {
        bucket.bestRank = hit.rank
      }
      if (bucket.pages.length < 5) {
        bucket.pages.push(
          canSeePdfPages
            ? {
                printed_page_label: hit.printedPageLabel || null,
                pdf_page: hit.pdfPage,
                snippet: hit.snippet || undefined,
              }
            : {
                printed_page_label: hit.printedPageLabel || null,
              }
        )
      }
    }

    const rows = db
      .prepare(
        `SELECT
           id, physical_book_id, broj, naslov, autor, godina, izdavac, mjesto,
           signatura, udk, napomena, stranice, digital_page_count,
           cover_url, google_file_search_doc_name, local_book_id, digital_metadata
         FROM digital_books`
      )
      .all() as any[]

    const scored: Array<{
      score: number
      matchedTokenCount: number
      item: Record<string, any>
    }> = []

    for (const row of rows) {
      const bookId = Number(row.id)
      const ftsBucket = pageHitsByBook.get(bookId)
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

      if (ftsBucket && ftsBucket.hitCount > 0) {
        matchedLabels.add('Sadržaj stranica')
        score += 18 + Math.min(ftsBucket.hitCount, 12) * 2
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
      const ftsSnippet =
        canSeePdfPages && ftsBucket?.pages?.[0]?.snippet ? ftsBucket.pages[0].snippet : null

      scored.push({
        score,
        matchedTokenCount: Math.max(matchedTokens.size, ftsBucket ? tokens.length : 0),
        item: {
          id: bookId,
          physical_book_id: row.physical_book_id ? Number(row.physical_book_id) : null,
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
          matchedPageCount: ftsBucket?.hitCount || 0,
          pageMatches: ftsBucket?.pages || [],
          summarySnippet:
            ftsSnippet ||
            (summary ? (summary.length > 180 ? `${summary.slice(0, 177)}…` : summary) : null),
          surnames: surnames.slice(0, 8),
          places: places.slice(0, 8),
          keywords: keywords.slice(0, 8),
          catalogUrl: `/digital-library?bookId=${bookId}`,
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

    if (shouldLog) {
      if (sessionKey) {
        DigitalLibraryTelemetryDB.upsertPresence({
          sessionKey,
          userId: auth.actor.id,
          userName: auth.actor.name,
          userEmail: auth.actor.email,
          userRole: auth.actor.role,
          status: 'browsing',
          currentQuery: q.slice(0, 240),
        })
      }

      DigitalLibraryTelemetryDB.insertSearchHistory({
        userId: auth.actor.id,
        userName: auth.actor.name,
        userEmail: auth.actor.email,
        userRole: auth.actor.role,
        query: q,
        googleDocName: null,
        filteredBookTitle: null,
        sourcesCount: scored.length,
        tookMs: durationMs,
        modelUsed: 'sqlite-fts5',
        answerPreview: `Pronađeno knjiga: ${scored.length}, stranica: ${ftsResult.totalMatches}`,
      })
    }

    return NextResponse.json(
      {
        query: q,
        books: scored.slice(0, limit).map((s) => s.item),
        totalMatches: scored.length,
        ftsMatchedPages: ftsResult.totalMatches,
        canSeePdfPages,
        searchEngine: 'sqlite-fts5+catalog',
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
