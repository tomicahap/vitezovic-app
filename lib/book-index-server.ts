import 'server-only'
import crypto from 'crypto'
import type { NextRequest } from 'next/server'
import { getAppDb } from './database'
import { getDigitalLibraryDb } from './digital-library-db'
import { getPhysicalLibraryDb } from './physical-library-db'
import { linkDigitalBookToMatchingPhysicalBook } from './library-migration'
import { getVerifiedSession } from './session-auth'
import { extractActor } from './trash'
import { callGeminiJson, getAiCache, setAiCache } from './ai-assistant-server'
import { db as mailcrawlDb } from './mailcrawl/db'
import {
  getCurrentMonthWindow,
  getGeminiDayWindowStartIso,
  getGeminiQuotaGuard,
} from './mailcrawl/usage'

export type BookIndexSearchMode = 'auto' | 'exact' | 'descriptive'

export interface BookIndexConfig {
  enabled: boolean
  apiUrl: string
  serviceToken: string
  adminToken: string
  defaultMode: BookIndexSearchMode
  defaultMinSimilarity: number
  dailyUserQueryLimit: number
  dailyTokenWarningThreshold: number
  source: 'database' | 'env' | 'none'
}

export interface MaskedBookIndexConfig {
  enabled: boolean
  apiUrl: string
  serviceTokenConfigured: boolean
  serviceTokenMasked: string | null
  adminTokenConfigured: boolean
  adminTokenMasked: string | null
  defaultMode: BookIndexSearchMode
  defaultMinSimilarity: number
  dailyUserQueryLimit: number
  dailyTokenWarningThreshold: number
  source: 'database' | 'env' | 'none'
}

function maskSecret(val: string): string | null {
  const s = (val || '').trim()
  if (!s) return null
  if (s.length <= 8) return '*'.repeat(s.length)
  return `${s.slice(0, 4)}...${s.slice(-4)}`
}

function normalizeMode(raw?: string | null): BookIndexSearchMode {
  const v = (raw || '').trim().toLowerCase()
  if (v === 'exact' || v === 'descriptive') return v
  return 'auto'
}

function clampSimilarity(val?: number | null): number {
  const num = Number(val)
  if (!Number.isFinite(num)) return 60
  return Math.max(35, Math.min(95, Math.round(num)))
}

function clampNonNegativeInt(val?: number | null, max = 1000000): number {
  const num = Number(val)
  if (!Number.isFinite(num) || num < 0) return 0
  return Math.min(max, Math.trunc(num))
}

function ensureBookIndexSettingsTable() {
  const db = getAppDb()
  db.exec(`
    CREATE TABLE IF NOT EXISTS book_index_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      api_url TEXT NOT NULL DEFAULT '',
      service_token TEXT NOT NULL DEFAULT '',
      admin_token TEXT NOT NULL DEFAULT '',
      default_mode TEXT NOT NULL DEFAULT 'auto',
      default_min_similarity INTEGER NOT NULL DEFAULT 60,
      daily_user_query_limit INTEGER NOT NULL DEFAULT 0,
      daily_token_warning_threshold INTEGER NOT NULL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `)
  try { db.exec('ALTER TABLE book_index_settings ADD COLUMN daily_user_query_limit INTEGER NOT NULL DEFAULT 0') } catch {}
  try { db.exec('ALTER TABLE book_index_settings ADD COLUMN daily_token_warning_threshold INTEGER NOT NULL DEFAULT 0') } catch {}
  return db
}

export function getBookIndexConfig(): BookIndexConfig {
  const envUrl = (process.env.BOOK_INDEX_API_URL || '').trim().replace(/\/+$/, '')
  const envServiceToken = (process.env.BOOK_INDEX_SERVICE_TOKEN || '').trim()
  const envAdminToken = (process.env.BOOK_INDEX_ADMIN_TOKEN || '').trim()

  try {
    const db = ensureBookIndexSettingsTable()
    const row = db
      .prepare(
        `SELECT enabled, api_url, service_token, admin_token, default_mode, default_min_similarity,
                daily_user_query_limit, daily_token_warning_threshold
         FROM book_index_settings WHERE id = 1`
      )
      .get() as
      | {
          enabled?: number
          api_url?: string
          service_token?: string
          admin_token?: string
          default_mode?: string
          default_min_similarity?: number
          daily_user_query_limit?: number
          daily_token_warning_threshold?: number
        }
      | undefined

    const dbUrl = (row?.api_url || '').trim().replace(/\/+$/, '')
    const dbService = (row?.service_token || '').trim()
    const dbAdmin = (row?.admin_token || '').trim()
    const apiUrl = dbUrl || envUrl
    const serviceToken = dbService || envServiceToken
    const adminToken = dbAdmin || envAdminToken

    const hasDb = Boolean(row)
    const source: 'database' | 'env' | 'none' =
      dbUrl || dbService || dbAdmin
        ? 'database'
        : envUrl || envServiceToken || envAdminToken
          ? 'env'
          : 'none'

    return {
      enabled: hasDb ? Number(row?.enabled ?? 1) === 1 : true,
      apiUrl,
      serviceToken,
      adminToken,
      defaultMode: normalizeMode(row?.default_mode),
      defaultMinSimilarity: clampSimilarity(row?.default_min_similarity),
      dailyUserQueryLimit: clampNonNegativeInt(row?.daily_user_query_limit, 10000),
      dailyTokenWarningThreshold: clampNonNegativeInt(row?.daily_token_warning_threshold, 100000000),
      source,
    }
  } catch {
    return {
      enabled: true,
      apiUrl: envUrl,
      serviceToken: envServiceToken,
      adminToken: envAdminToken,
      defaultMode: 'auto',
      defaultMinSimilarity: 60,
      dailyUserQueryLimit: 0,
      dailyTokenWarningThreshold: 0,
      source: envUrl ? 'env' : 'none',
    }
  }
}

export function getMaskedBookIndexConfig(): MaskedBookIndexConfig {
  const cfg = getBookIndexConfig()
  return {
    enabled: cfg.enabled,
    apiUrl: cfg.apiUrl,
    serviceTokenConfigured: Boolean(cfg.serviceToken),
    serviceTokenMasked: maskSecret(cfg.serviceToken),
    adminTokenConfigured: Boolean(cfg.adminToken),
    adminTokenMasked: maskSecret(cfg.adminToken),
    defaultMode: cfg.defaultMode,
    defaultMinSimilarity: cfg.defaultMinSimilarity,
    dailyUserQueryLimit: cfg.dailyUserQueryLimit,
    dailyTokenWarningThreshold: cfg.dailyTokenWarningThreshold,
    source: cfg.source,
  }
}

export function saveBookIndexConfig(input: {
  enabled?: boolean
  apiUrl?: string
  serviceToken?: string | null
  adminToken?: string | null
  clearServiceToken?: boolean
  clearAdminToken?: boolean
  defaultMode?: string
  defaultMinSimilarity?: number
  dailyUserQueryLimit?: number
  dailyTokenWarningThreshold?: number
}): MaskedBookIndexConfig {
  const db = ensureBookIndexSettingsTable()
  const existing = db
    .prepare(
      `SELECT enabled, api_url, service_token, admin_token, default_mode, default_min_similarity,
              daily_user_query_limit, daily_token_warning_threshold
       FROM book_index_settings WHERE id = 1`
    )
    .get() as
    | {
        enabled?: number
        api_url?: string
        service_token?: string
        admin_token?: string
        default_mode?: string
        default_min_similarity?: number
        daily_user_query_limit?: number
        daily_token_warning_threshold?: number
      }
    | undefined

  const enabledVal =
    typeof input.enabled === 'boolean'
      ? input.enabled
        ? 1
        : 0
      : Number(existing?.enabled ?? 1)
  const apiUrlVal =
    typeof input.apiUrl === 'string'
      ? input.apiUrl.trim().replace(/\/+$/, '')
      : String(existing?.api_url || '')

  let serviceTokenVal = String(existing?.service_token || '')
  if (input.clearServiceToken) {
    serviceTokenVal = ''
  } else if (typeof input.serviceToken === 'string' && input.serviceToken.trim()) {
    serviceTokenVal = input.serviceToken.trim()
  }

  let adminTokenVal = String(existing?.admin_token || '')
  if (input.clearAdminToken) {
    adminTokenVal = ''
  } else if (typeof input.adminToken === 'string' && input.adminToken.trim()) {
    adminTokenVal = input.adminToken.trim()
  }

  const modeVal = input.defaultMode
    ? normalizeMode(input.defaultMode)
    : normalizeMode(existing?.default_mode)
  const simVal =
    input.defaultMinSimilarity !== undefined
      ? clampSimilarity(input.defaultMinSimilarity)
      : clampSimilarity(existing?.default_min_similarity)
  const userQueryLimitVal =
    input.dailyUserQueryLimit !== undefined
      ? clampNonNegativeInt(input.dailyUserQueryLimit, 10000)
      : clampNonNegativeInt(existing?.daily_user_query_limit, 10000)
  const tokenWarnVal =
    input.dailyTokenWarningThreshold !== undefined
      ? clampNonNegativeInt(input.dailyTokenWarningThreshold, 100000000)
      : clampNonNegativeInt(existing?.daily_token_warning_threshold, 100000000)

  db.prepare(
    `INSERT INTO book_index_settings (
       id, enabled, api_url, service_token, admin_token, default_mode, default_min_similarity,
       daily_user_query_limit, daily_token_warning_threshold, updated_at
     ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(id) DO UPDATE SET
       enabled = excluded.enabled,
       api_url = excluded.api_url,
       service_token = excluded.service_token,
       admin_token = excluded.admin_token,
       default_mode = excluded.default_mode,
       default_min_similarity = excluded.default_min_similarity,
       daily_user_query_limit = excluded.daily_user_query_limit,
       daily_token_warning_threshold = excluded.daily_token_warning_threshold,
       updated_at = CURRENT_TIMESTAMP`
  ).run(
    enabledVal,
    apiUrlVal,
    serviceTokenVal,
    adminTokenVal,
    modeVal,
    simVal,
    userQueryLimitVal,
    tokenWarnVal
  )

  return getMaskedBookIndexConfig()
}

export function resolveBookIndexActor(request: NextRequest): {
  authenticated: boolean
  isAdmin: boolean
  userRef: string
  role: string
} {
  const session = getVerifiedSession(request)
  if (session) {
    const roleLower = String(session.role || 'member').trim().toLowerCase()
    return {
      authenticated: true,
      isAdmin: roleLower === 'admin',
      userRef: String(session.email || session.name || session.id),
      role: roleLower,
    }
  }

  const actor = extractActor(request)
  const roleLower = String(actor.role || '').trim().toLowerCase()
  const hasIdentity =
    (actor.id && actor.id !== 'unknown') ||
    Boolean((actor.email || '').trim()) ||
    roleLower === 'admin'

  if (!hasIdentity) {
    return { authenticated: false, isAdmin: false, userRef: '', role: 'anonymous' }
  }

  return {
    authenticated: true,
    isAdmin: roleLower === 'admin',
    userRef: String(actor.email || actor.name || actor.id || 'user'),
    role: roleLower || 'member',
  }
}

export function isBookIndexAdmin(request: NextRequest): boolean {
  const actor = resolveBookIndexActor(request)
  if (actor.isAdmin) return true
  const authHeader = request.headers.get('Authorization') || ''
  return authHeader.replace('Bearer ', '').trim().toLowerCase() === 'admin'
}

export async function openBookIndexSearchStream(
  bodyText: string,
  callerUserRef: string
): Promise<Response> {
  const cfg = getBookIndexConfig()
  if (!cfg.enabled) {
    throw new Error('Pretraga indeksiranih knjiga trenutno je isključena u postavkama.')
  }
  if (!cfg.apiUrl) {
    throw new Error('Book Index API URL nije konfiguriran u Postavke → Integracije.')
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (cfg.serviceToken) headers['X-Service-Token'] = cfg.serviceToken
  if (callerUserRef) headers['X-Caller-User'] = callerUserRef

  return fetch(`${cfg.apiUrl}/api/search/stream`, {
    method: 'POST',
    headers,
    body: bodyText,
    cache: 'no-store',
  })
}

export async function fetchBookIndexLibraryStatus(): Promise<{
  online: boolean
  totalBooks: number
  totalPages: number
  totalChunks: number
} | null> {
  const cfg = getBookIndexConfig()
  if (!cfg.apiUrl) return null

  const headers: Record<string, string> = {}
  if (cfg.serviceToken) headers['X-Service-Token'] = cfg.serviceToken

  try {
    const res = await fetch(`${cfg.apiUrl}/api/status`, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) {
      return { online: false, totalBooks: 0, totalPages: 0, totalChunks: 0 }
    }
    const data = await res.json()
    return {
      online: true,
      totalBooks: Number(data?.total_books ?? 0),
      totalPages: Number(data?.total_pages ?? 0),
      totalChunks: Number(data?.total_chunks ?? 0),
    }
  } catch {
    return { online: false, totalBooks: 0, totalPages: 0, totalChunks: 0 }
  }
}

export async function fetchBookIndexSearchLogs(limit = 30): Promise<{
  total_searches_today: number
  total_searches_all_time: number
  logs: Array<{
    id: string
    query_text: string
    search_mode: string
    min_similarity: number
    results_count: number
    filtered_out_count: number
    model_used: string | null
    took_ms: number
    caller_user_ref: string | null
    created_at: string | null
  }>
} | null> {
  const cfg = getBookIndexConfig()
  if (!cfg.apiUrl) return null

  const headers: Record<string, string> = {}
  if (cfg.adminToken) headers['X-Admin-Token'] = cfg.adminToken

  try {
    const res = await fetch(`${cfg.apiUrl}/api/admin/search-logs?limit=${limit}`, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  }
}

export async function testBookIndexConnection(
  overrideUrl?: string,
  overrideServiceToken?: string
): Promise<{
  ok: boolean
  latencyMs: number
  totalBooks?: number
  totalPages?: number
  aiEnabled?: boolean
  message: string
}> {
  const cfg = getBookIndexConfig()
  const baseUrl = (overrideUrl || cfg.apiUrl || '').trim().replace(/\/+$/, '')
  const token = (overrideServiceToken || cfg.serviceToken || '').trim()

  if (!baseUrl) {
    return { ok: false, latencyMs: 0, message: 'Unesite URL Book Index API servisa.' }
  }

  const startedAt = Date.now()
  try {
    const healthRes = await fetch(`${baseUrl}/api/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    if (!healthRes.ok) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        message: `Servis vratio HTTP ${healthRes.status} na /api/health.`,
      }
    }
    const healthJson = await healthRes.json().catch(() => ({}))

    const headers: Record<string, string> = {}
    if (token) headers['X-Service-Token'] = token
    const statusRes = await fetch(`${baseUrl}/api/status`, {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    })
    const latencyMs = Date.now() - startedAt

    if (statusRes.status === 401) {
      return {
        ok: false,
        latencyMs,
        message: 'Servis radi, ali X-Service-Token nije valjan (HTTP 401).',
      }
    }
    if (!statusRes.ok) {
      return {
        ok: false,
        latencyMs,
        message: `Greška status endpointa (HTTP ${statusRes.status}).`,
      }
    }

    const statusJson = await statusRes.json().catch(() => ({}))
    const totalBooks = Number(statusJson?.total_books ?? 0)
    const totalPages = Number(statusJson?.total_pages ?? 0)
    return {
      ok: true,
      latencyMs,
      totalBooks,
      totalPages,
      aiEnabled: Boolean(healthJson?.ai_enabled),
      message: `Veza uspješna (${latencyMs} ms). Indeksirano knjiga: ${totalBooks} (${totalPages} str.).`,
    }
  } catch (err: any) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      message: `Nije moguće spojiti se na ${baseUrl}: ${err?.message || 'mrežna greška'}.`,
    }
  }
}

export interface BookIndexIndexedBook {
  id: string
  book_code: string | null
  book_title: string
  author: string
  year: number | null
  page_count: number | null
  chunk_count: number | null
  buy_or_borrow_url: string | null
  indexed_at: string | null
  catalog_book_id?: number | null
  catalog_broj?: number | null
  is_digital_only?: boolean
  is_digitized?: boolean
  in_ai_index?: boolean
  loan_member_name?: string | null
  missing_from_collection?: boolean
  source?: 'ai_service' | 'catalog'
}

export function stripCroatianDiacritics(input: string): string {
  return String(input || '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

export function normalizeBookMatchKey(title?: string | null): string {
  return stripCroatianDiacritics(String(title || ''))
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function syncAiBooksToLibrary(indexedBooks: BookIndexIndexedBook[]): {
  insertedCount: number
  linkedCount: number
  totalProcessed: number
} {
  if (!Array.isArray(indexedBooks) || indexedBooks.length === 0) {
    return { insertedCount: 0, linkedCount: 0, totalProcessed: 0 }
  }

  try {
    const digDb = getDigitalLibraryDb()
    const existingRows = digDb
      .prepare(
        `SELECT id, physical_book_id, broj, naslov, autor, godina, stranice, source_url,
                in_ai_index, ai_book_code, local_book_id
         FROM digital_books`
      )
      .all() as any[]

    const byCode = new Map<string, any>()
    const byTitleKey = new Map<string, any>()
    let maxBroj = 0

    for (const row of existingRows) {
      const bNum = Number(row.broj || 0)
      if (Number.isFinite(bNum) && bNum > maxBroj) maxBroj = bNum
      const code = String(row.ai_book_code || row.local_book_id || '').trim().toLowerCase()
      if (code && !byCode.has(code)) byCode.set(code, row)
      const tKey = normalizeBookMatchKey(row.naslov)
      if (tKey && !byTitleKey.has(tKey)) byTitleKey.set(tKey, row)
    }

    const updateStmt = digDb.prepare(
      `UPDATE digital_books
       SET in_ai_index = 1,
           ai_book_code = CASE WHEN TRIM(COALESCE(ai_book_code, '')) = '' AND ? != '' THEN ? ELSE ai_book_code END,
           stranice = CASE WHEN (stranice IS NULL OR stranice = 0) AND ? > 0 THEN ? ELSE stranice END,
           source_url = CASE WHEN TRIM(COALESCE(source_url, '')) = '' AND ? != '' THEN ? ELSE source_url END,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`
    )

    const insertStmt = digDb.prepare(
      `INSERT INTO digital_books (
        broj, naslov, autor, godina, stranice, jezik, source_url,
        napomena, is_searchable, in_ai_index, ai_book_code, attachments
      ) VALUES (?, ?, ?, ?, ?, 'Hrvatski', ?, ?, 1, 1, ?, '[]')`
    )

    let insertedCount = 0
    let linkedCount = 0
    const touchedIds: number[] = []

    const tx = digDb.transaction((items: BookIndexIndexedBook[]) => {
      for (const item of items) {
        const title = String(item.book_title || '').trim()
        if (!title) continue
        const code = String(item.book_code || '').trim()
        const codeLower = code.toLowerCase()
        const titleKey = normalizeBookMatchKey(title)
        const pages = item.page_count !== null && item.page_count > 0 ? item.page_count : 0
        const url = String(item.buy_or_borrow_url || '').trim()

        const matched =
          (codeLower ? byCode.get(codeLower) : undefined) ||
          (titleKey ? byTitleKey.get(titleKey) : undefined)

        if (matched) {
          const alreadyMarked =
            Number(matched.in_ai_index || 0) === 1 &&
            (!code || String(matched.ai_book_code || '').trim() !== '')
          updateStmt.run(code, code, pages, pages, url, url, matched.id)
          touchedIds.push(Number(matched.id))
          if (!alreadyMarked) linkedCount++
          matched.in_ai_index = 1
          if (code && !matched.ai_book_code) {
            matched.ai_book_code = code
            byCode.set(codeLower, matched)
          }
        } else {
          maxBroj += 1
          const res = insertStmt.run(
            maxBroj,
            title,
            String(item.author || '').trim(),
            item.year ? String(item.year) : '',
            pages > 0 ? pages : null,
            url,
            'Automatski upisano iz AI baze (Digitalna knjižnica).',
            code
          )
          const newId = Number(res.lastInsertRowid)
          touchedIds.push(newId)
          const created = {
            id: newId,
            broj: maxBroj,
            naslov: title,
            in_ai_index: 1,
            ai_book_code: code,
          }
          if (codeLower) byCode.set(codeLower, created)
          if (titleKey) byTitleKey.set(titleKey, created)
          insertedCount++
        }
      }
    })

    tx(indexedBooks)
    for (const did of touchedIds) {
      try { linkDigitalBookToMatchingPhysicalBook(did) } catch {}
    }
    return { insertedCount, linkedCount, totalProcessed: indexedBooks.length }
  } catch (err) {
    console.warn('[Book Index Sync] Upozorenje pri sinkronizaciji u digital_books:', err)
    return { insertedCount: 0, linkedCount: 0, totalProcessed: indexedBooks.length }
  }
}

function getPhysicalBookLookupMap(): Map<number, { id: number; broj: number | null; loan_member_name: string | null; missing_from_collection: number }> {
  const map = new Map<number, { id: number; broj: number | null; loan_member_name: string | null; missing_from_collection: number }>()
  try {
    const physDb = getPhysicalLibraryDb()
    const physRows = physDb
      .prepare('SELECT id, broj, loan_member_name, missing_from_collection FROM physical_books')
      .all() as any[]
    for (const p of physRows) {
      map.set(Number(p.id), {
        id: Number(p.id),
        broj: p.broj !== null && p.broj !== undefined ? Number(p.broj) : null,
        loan_member_name: p.loan_member_name ? String(p.loan_member_name) : null,
        missing_from_collection: Number(p.missing_from_collection || 0),
      })
    }
  } catch {}
  return map
}

function enrichAndMergeCatalogBooks(upstreamBooks: BookIndexIndexedBook[]): BookIndexIndexedBook[] {
  try {
    const digDb = getDigitalLibraryDb()
    const physMap = getPhysicalBookLookupMap()
    const rows = digDb
      .prepare(
        `SELECT id, physical_book_id, broj, naslov, autor, godina, stranice, source_url,
                is_searchable, in_ai_index, ai_book_code, local_book_id
         FROM digital_books`
      )
      .all() as any[]

    const byCode = new Map<string, any>()
    const byTitleKey = new Map<string, any>()
    for (const r of rows) {
      const code = String(r.ai_book_code || r.local_book_id || '').trim().toLowerCase()
      if (code && !byCode.has(code)) byCode.set(code, r)
      const tk = normalizeBookMatchKey(r.naslov)
      if (tk && !byTitleKey.has(tk)) byTitleKey.set(tk, r)
    }

    const matchedIds = new Set<number>()
    const enriched: BookIndexIndexedBook[] = upstreamBooks.map((item) => {
      const codeLower = String(item.book_code || '').trim().toLowerCase()
      const tKey = normalizeBookMatchKey(item.book_title)
      const cat =
        (codeLower ? byCode.get(codeLower) : undefined) ||
        (tKey ? byTitleKey.get(tKey) : undefined)

      if (cat) matchedIds.add(Number(cat.id))
      const phys = cat?.physical_book_id ? physMap.get(Number(cat.physical_book_id)) : undefined

      return {
        ...item,
        source: 'ai_service' as const,
        catalog_book_id: phys ? phys.id : cat ? Number(cat.id) : null,
        catalog_broj: phys?.broj ?? (cat?.broj !== null && cat?.broj !== undefined ? Number(cat.broj) : null),
        is_digital_only: cat ? !cat.physical_book_id : false,
        is_digitized: cat ? Number(cat.is_searchable ?? 1) === 1 : true,
        in_ai_index: cat ? Number(cat.in_ai_index || 0) === 1 : true,
        loan_member_name: phys?.loan_member_name || null,
        missing_from_collection: phys ? phys.missing_from_collection === 1 : false,
      }
    })

    for (const r of rows) {
      if (matchedIds.has(Number(r.id))) continue
      if (Number(r.in_ai_index || 0) !== 1 && Number(r.is_searchable ?? 1) !== 1) continue
      const phys = r.physical_book_id ? physMap.get(Number(r.physical_book_id)) : undefined
      const yearNum = r.godina ? parseInt(String(r.godina).replace(/\D+/g, ''), 10) : NaN
      enriched.push({
        id: `catalog-${r.id}`,
        book_code: r.ai_book_code ? String(r.ai_book_code).trim() : r.local_book_id ? String(r.local_book_id).trim() : r.broj ? `#${r.broj}` : null,
        book_title: String(r.naslov || '').trim(),
        author: String(r.autor || '').trim(),
        year: Number.isFinite(yearNum) && yearNum > 0 ? yearNum : null,
        page_count: r.stranice ? Number(r.stranice) : null,
        chunk_count: null,
        buy_or_borrow_url: r.source_url ? String(r.source_url).trim() : null,
        indexed_at: null,
        source: 'catalog' as const,
        catalog_book_id: phys ? phys.id : Number(r.id),
        catalog_broj: phys?.broj ?? (r.broj !== null && r.broj !== undefined ? Number(r.broj) : null),
        is_digital_only: !r.physical_book_id,
        is_digitized: Number(r.is_searchable ?? 1) === 1,
        in_ai_index: Number(r.in_ai_index || 0) === 1,
        loan_member_name: phys?.loan_member_name || null,
        missing_from_collection: phys ? phys.missing_from_collection === 1 : false,
      })
    }

    return enriched.sort((a, b) => a.book_title.localeCompare(b.book_title, 'hr'))
  } catch {
    return upstreamBooks
  }
}

function normalizeBookItem(raw: any, index: number): BookIndexIndexedBook | null {
  if (!raw || typeof raw !== 'object') return null
  const title = String(
    raw.book_title ?? raw.title ?? raw.naslov ?? raw.name ?? ''
  ).trim()
  if (!title) return null

  const codeRaw = raw.book_code ?? raw.code ?? raw.sifra ?? raw.oznaka ?? null
  const yearRaw = raw.year ?? raw.godina ?? null
  const pagesRaw = raw.page_count ?? raw.pages ?? raw.total_pages ?? raw.stranice ?? null
  const chunksRaw = raw.chunk_count ?? raw.chunks ?? raw.total_chunks ?? null

  const yearNum = yearRaw !== null && yearRaw !== '' ? Number(yearRaw) : null
  const pagesNum = pagesRaw !== null && pagesRaw !== '' ? Number(pagesRaw) : null
  const chunksNum = chunksRaw !== null && chunksRaw !== '' ? Number(chunksRaw) : null

  return {
    id: String(raw.id ?? raw.book_id ?? codeRaw ?? `book-${index}`),
    book_code: codeRaw ? String(codeRaw).trim() : null,
    book_title: title,
    author: String(raw.author ?? raw.autor ?? '').trim(),
    year: yearNum !== null && Number.isFinite(yearNum) && yearNum > 0 ? Math.trunc(yearNum) : null,
    page_count: pagesNum !== null && Number.isFinite(pagesNum) && pagesNum >= 0 ? Math.trunc(pagesNum) : null,
    chunk_count: chunksNum !== null && Number.isFinite(chunksNum) && chunksNum >= 0 ? Math.trunc(chunksNum) : null,
    buy_or_borrow_url: raw.buy_or_borrow_url
      ? String(raw.buy_or_borrow_url).trim()
      : raw.url
        ? String(raw.url).trim()
        : null,
    indexed_at: raw.indexed_at
      ? String(raw.indexed_at)
      : raw.updated_at
        ? String(raw.updated_at)
        : raw.created_at
          ? String(raw.created_at)
          : null,
  }
}

function extractBookArray(payload: any): any[] | null {
  if (Array.isArray(payload)) return payload
  if (!payload || typeof payload !== 'object') return null
  if (Array.isArray(payload.books)) return payload.books
  if (Array.isArray(payload.indexed_books)) return payload.indexed_books
  if (Array.isArray(payload.items)) return payload.items
  if (Array.isArray(payload.data)) return payload.data
  return null
}

export async function fetchBookIndexBooks(options?: {
  autoSync?: boolean
}): Promise<{
  configured: boolean
  enabled: boolean
  online: boolean
  supported: boolean
  totalBooks: number
  totalPages: number
  totalChunks: number
  syncResult?: { insertedCount: number; linkedCount: number; totalProcessed: number }
  books: BookIndexIndexedBook[]
}> {
  const cfg = getBookIndexConfig()
  if (!cfg.apiUrl) {
    const localOnly = enrichAndMergeCatalogBooks([])
    return {
      configured: false,
      enabled: cfg.enabled,
      online: false,
      supported: localOnly.length > 0,
      totalBooks: localOnly.length,
      totalPages: localOnly.reduce((acc, item) => acc + (item.page_count ?? 0), 0),
      totalChunks: 0,
      books: localOnly,
    }
  }

  const serviceHeaders: Record<string, string> = {}
  if (cfg.serviceToken) serviceHeaders['X-Service-Token'] = cfg.serviceToken

  const adminHeaders: Record<string, string> = {}
  if (cfg.adminToken) adminHeaders['X-Admin-Token'] = cfg.adminToken

  const statusInfo = cfg.enabled ? await fetchBookIndexLibraryStatus() : null
  const online = Boolean(statusInfo?.online)

  if (!cfg.enabled) {
    return {
      configured: true,
      enabled: false,
      online: false,
      supported: false,
      totalBooks: 0,
      totalPages: 0,
      totalChunks: 0,
      books: [],
    }
  }

  const candidates: Array<{ url: string; headers: Record<string, string> }> = [
    { url: `${cfg.apiUrl}/api/books`, headers: serviceHeaders },
    { url: `${cfg.apiUrl}/api/library/books`, headers: serviceHeaders },
  ]
  if (cfg.adminToken) {
    candidates.push({ url: `${cfg.apiUrl}/api/admin/books`, headers: adminHeaders })
  }
  candidates.push({ url: `${cfg.apiUrl}/api/status`, headers: serviceHeaders })

  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate.url, {
        headers: candidate.headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(5000),
      })
      if (!res.ok) continue
      const json = await res.json().catch(() => null)
      const rawArr = extractBookArray(json)
      if (!rawArr) continue

      const normalized = rawArr
        .map((item, idx) => normalizeBookItem(item, idx))
        .filter((b): b is BookIndexIndexedBook => b !== null)
        .sort((a, b) => a.book_title.localeCompare(b.book_title, 'hr'))

      const syncResult =
        options?.autoSync !== false ? syncAiBooksToLibrary(normalized) : undefined
      const merged = enrichAndMergeCatalogBooks(normalized)

      return {
        configured: true,
        enabled: true,
        online: true,
        supported: true,
        totalBooks: Math.max(statusInfo?.totalBooks || 0, merged.length),
        totalPages:
          statusInfo?.totalPages ||
          merged.reduce((acc, item) => acc + (item.page_count ?? 0), 0),
        totalChunks:
          statusInfo?.totalChunks ||
          merged.reduce((acc, item) => acc + (item.chunk_count ?? 0), 0),
        syncResult,
        books: merged,
      }
    } catch {
      // Try next endpoint candidate
    }
  }

  const fallbackCatalogBooks = enrichAndMergeCatalogBooks([])
  return {
    configured: true,
    enabled: true,
    online,
    supported: fallbackCatalogBooks.length > 0,
    totalBooks: Math.max(statusInfo?.totalBooks ?? 0, fallbackCatalogBooks.length),
    totalPages:
      statusInfo?.totalPages ||
      fallbackCatalogBooks.reduce((acc, item) => acc + (item.page_count ?? 0), 0),
    totalChunks: statusInfo?.totalChunks ?? 0,
    books: fallbackCatalogBooks,
  }
}

function ensureBookIndexUsageTable() {
  const db = getAppDb()
  db.exec(`
    CREATE TABLE IF NOT EXISTS book_index_search_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT DEFAULT '',
      user_ref TEXT DEFAULT '',
      query_text TEXT NOT NULL DEFAULT '',
      search_mode TEXT NOT NULL DEFAULT 'auto',
      min_similarity INTEGER NOT NULL DEFAULT 60,
      results_count INTEGER NOT NULL DEFAULT 0,
      filtered_out_count INTEGER NOT NULL DEFAULT 0,
      model_used TEXT DEFAULT '',
      took_ms INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      is_estimated INTEGER NOT NULL DEFAULT 1,
      estimated_cost_usd REAL DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_book_index_usage_created_at ON book_index_search_usage(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_book_index_usage_user_ref ON book_index_search_usage(user_ref);
  `)
  return db
}

function toIntOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null
  const num = Number(val)
  if (!Number.isFinite(num) || num < 0) return null
  return Math.trunc(num)
}

export function recordBookIndexSearchUsage(params: {
  userId?: string
  userRef?: string
  queryText: string
  searchMode?: string
  minSimilarity?: number
  resultData?: any
}): void {
  try {
    const db = ensureBookIndexUsageTable()
    const rd = params.resultData || {}
    const usage = rd.usage && typeof rd.usage === 'object' ? rd.usage : {}
    const resultsArr = Array.isArray(rd.results) ? rd.results : []

    const exactInput =
      toIntOrNull(rd.input_tokens) ??
      toIntOrNull(rd.prompt_tokens) ??
      toIntOrNull(usage.input_tokens) ??
      toIntOrNull(usage.prompt_tokens) ??
      toIntOrNull(usage.inputTokens)
    const exactOutput =
      toIntOrNull(rd.output_tokens) ??
      toIntOrNull(rd.completion_tokens) ??
      toIntOrNull(usage.output_tokens) ??
      toIntOrNull(usage.completion_tokens) ??
      toIntOrNull(usage.outputTokens)
    const embeddingTokens =
      toIntOrNull(rd.embedding_tokens) ??
      toIntOrNull(usage.embedding_tokens) ??
      0
    const exactTotal =
      toIntOrNull(rd.total_tokens) ??
      toIntOrNull(usage.total_tokens) ??
      toIntOrNull(usage.totalTokens)

    let inputTokens = 0
    let outputTokens = 0
    let totalTokens = 0
    let isEstimated = 1

    if (
      (exactInput !== null && exactInput > 0) ||
      (exactOutput !== null && exactOutput > 0) ||
      (exactTotal !== null && exactTotal > 0)
    ) {
      inputTokens = (exactInput ?? 0) + embeddingTokens
      outputTokens = exactOutput ?? 0
      totalTokens =
        exactTotal !== null && exactTotal > 0
          ? exactTotal
          : inputTokens + outputTokens
      isEstimated = 0
    } else {
      const summaryChars = resultsArr.reduce(
        (sum: number, item: any) =>
          sum +
          String(item?.ai_summary || '').length +
          String(item?.book_title || '').length,
        0
      )
      inputTokens = Math.max(1, Math.ceil(params.queryText.trim().length / 4))
      outputTokens = summaryChars > 0 ? Math.max(1, Math.ceil(summaryChars / 4)) : 0
      totalTokens = inputTokens + outputTokens
      isEstimated = 1
    }

    const rawCost = rd.cost_usd ?? rd.estimated_cost_usd ?? usage.cost_usd
    const costNum =
      rawCost !== null && rawCost !== undefined && Number.isFinite(Number(rawCost))
        ? Number(rawCost)
        : null

    db.prepare(
      `INSERT INTO book_index_search_usage (
        user_id, user_ref, query_text, search_mode, min_similarity,
        results_count, filtered_out_count, model_used, took_ms,
        input_tokens, output_tokens, total_tokens, is_estimated, estimated_cost_usd
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      String(params.userId || '').slice(0, 80),
      String(params.userRef || '').slice(0, 160),
      String(params.queryText || rd.query || '').slice(0, 500),
      normalizeMode(rd.mode || params.searchMode),
      clampSimilarity(rd.min_similarity ?? params.minSimilarity),
      resultsArr.length,
      Math.max(0, Math.trunc(Number(rd.filtered_out_count ?? 0))),
      String(rd.model_used || '').slice(0, 120),
      Math.max(0, Math.trunc(Number(rd.took_ms ?? 0))),
      inputTokens,
      outputTokens,
      totalTokens,
      isEstimated,
      costNum
    )
  } catch (err) {
    console.warn('[Book Index Usage] Upozorenje pri upisu statistike tokena:', err)
  }
}

export function checkUserDailyBookIndexQuota(
  userId: string,
  userRef: string,
  isAdmin: boolean
): {
  allowed: boolean
  usedToday: number
  dailyLimit: number
  remaining: number | null
  isAdmin: boolean
} {
  const cfg = getBookIndexConfig()
  const dailyLimit = cfg.dailyUserQueryLimit
  let usedToday = 0
  try {
    const db = ensureBookIndexUsageTable()
    const row = db
      .prepare(
        `SELECT COUNT(*) as c
         FROM book_index_search_usage
         WHERE date(created_at, 'localtime') = date('now', 'localtime')
           AND (user_id = ? OR user_ref = ?)`
      )
      .get(String(userId || ''), String(userRef || '')) as { c?: number } | undefined
    usedToday = Number(row?.c || 0)
  } catch {}

  if (isAdmin || dailyLimit <= 0) {
    return {
      allowed: true,
      usedToday,
      dailyLimit,
      remaining: dailyLimit > 0 ? Math.max(0, dailyLimit - usedToday) : null,
      isAdmin,
    }
  }

  return {
    allowed: usedToday < dailyLimit,
    usedToday,
    dailyLimit,
    remaining: Math.max(0, dailyLimit - usedToday),
    isAdmin: false,
  }
}

export function getUserRecentBookIndexQueries(
  userId: string,
  userRef: string,
  limit = 5
): Array<{
  query_text: string
  search_mode: BookIndexSearchMode
  min_similarity: number
}> {
  try {
    const db = ensureBookIndexUsageTable()
    const rows = db
      .prepare(
        `SELECT query_text, search_mode, min_similarity, MAX(id) as latest_id
         FROM book_index_search_usage
         WHERE (user_id = ? OR user_ref = ?)
           AND TRIM(query_text) != ''
         GROUP BY LOWER(TRIM(query_text))
         ORDER BY latest_id DESC
         LIMIT ?`
      )
      .all(String(userId || ''), String(userRef || ''), Math.max(1, Math.min(10, limit))) as any[]

    return rows.map((r) => ({
      query_text: String(r.query_text || '').trim(),
      search_mode: normalizeMode(r.search_mode),
      min_similarity: clampSimilarity(r.min_similarity),
    }))
  } catch {
    return []
  }
}

export function getLocalBookIndexUsageSummary(limit = 30): {
  searchesToday: number
  searches30d: number
  searchesTotal: number
  tokensToday: number
  inputTokensToday: number
  outputTokensToday: number
  tokens30d: number
  tokensTotal: number
  exactCount: number
  estimatedCount: number
  totalCostUsd: number
  dailyUserQueryLimit: number
  dailyTokenWarningThreshold: number
  tokenWarningExceeded: boolean
  byModel: Array<{
    model: string
    searches: number
    totalTokens: number
  }>
  byUser: Array<{
    userRef: string
    searchesToday: number
    searchesTotal: number
    tokensToday: number
    tokensTotal: number
  }>
  recentLogs: Array<{
    id: number
    user_ref: string
    query_text: string
    search_mode: string
    min_similarity: number
    results_count: number
    filtered_out_count: number
    model_used: string
    took_ms: number
    input_tokens: number
    output_tokens: number
    total_tokens: number
    is_estimated: boolean
    estimated_cost_usd: number | null
    created_at: string
  }>
} {
  const cfg = getBookIndexConfig()
  try {
    const db = ensureBookIndexUsageTable()
    const todayRow = db
      .prepare(
        `SELECT
           COUNT(*) as searches,
           COALESCE(SUM(input_tokens), 0) as inTok,
           COALESCE(SUM(output_tokens), 0) as outTok,
           COALESCE(SUM(total_tokens), 0) as totTok
         FROM book_index_search_usage
         WHERE date(created_at, 'localtime') = date('now', 'localtime')`
      )
      .get() as any

    const monthRow = db
      .prepare(
        `SELECT
           COUNT(*) as searches,
           COALESCE(SUM(total_tokens), 0) as totTok
         FROM book_index_search_usage
         WHERE datetime(created_at) >= datetime('now', '-30 days')`
      )
      .get() as any

    const totalRow = db
      .prepare(
        `SELECT
           COUNT(*) as searches,
           COALESCE(SUM(total_tokens), 0) as totTok,
           COALESCE(SUM(CASE WHEN is_estimated = 0 THEN 1 ELSE 0 END), 0) as exactCount,
           COALESCE(SUM(CASE WHEN is_estimated = 1 THEN 1 ELSE 0 END), 0) as estimatedCount,
           COALESCE(SUM(COALESCE(estimated_cost_usd, 0)), 0) as totalCost
         FROM book_index_search_usage`
      )
      .get() as any

    const byModelRows = db
      .prepare(
        `SELECT
           CASE WHEN TRIM(COALESCE(model_used, '')) = '' THEN 'bez LLM / lokalno' ELSE model_used END as model,
           COUNT(*) as searches,
           COALESCE(SUM(total_tokens), 0) as totalTokens
         FROM book_index_search_usage
         GROUP BY model
         ORDER BY searches DESC
         LIMIT 8`
      )
      .all() as Array<{ model: string; searches: number; totalTokens: number }>

    const byUserRows = db
      .prepare(
        `SELECT
           CASE WHEN TRIM(COALESCE(user_ref, '')) = '' THEN 'nepoznato' ELSE user_ref END as userRef,
           SUM(CASE WHEN date(created_at, 'localtime') = date('now', 'localtime') THEN 1 ELSE 0 END) as searchesToday,
           COUNT(*) as searchesTotal,
           SUM(CASE WHEN date(created_at, 'localtime') = date('now', 'localtime') THEN COALESCE(total_tokens, 0) ELSE 0 END) as tokensToday,
           COALESCE(SUM(total_tokens), 0) as tokensTotal
         FROM book_index_search_usage
         GROUP BY userRef
         ORDER BY tokensToday DESC, searchesTotal DESC
         LIMIT 12`
      )
      .all() as Array<{
        userRef: string
        searchesToday: number
        searchesTotal: number
        tokensToday: number
        tokensTotal: number
      }>

    const recentRows = db
      .prepare(
        `SELECT id, user_ref, query_text, search_mode, min_similarity, results_count,
                filtered_out_count, model_used, took_ms, input_tokens, output_tokens,
                total_tokens, is_estimated, estimated_cost_usd, created_at
         FROM book_index_search_usage
         ORDER BY id DESC
         LIMIT ?`
      )
      .all(Math.max(1, Math.min(100, limit))) as any[]

    const tokensToday = Number(todayRow?.totTok || 0)

    return {
      searchesToday: Number(todayRow?.searches || 0),
      searches30d: Number(monthRow?.searches || 0),
      searchesTotal: Number(totalRow?.searches || 0),
      tokensToday,
      inputTokensToday: Number(todayRow?.inTok || 0),
      outputTokensToday: Number(todayRow?.outTok || 0),
      tokens30d: Number(monthRow?.totTok || 0),
      tokensTotal: Number(totalRow?.totTok || 0),
      exactCount: Number(totalRow?.exactCount || 0),
      estimatedCount: Number(totalRow?.estimatedCount || 0),
      totalCostUsd: Number(totalRow?.totalCost || 0),
      dailyUserQueryLimit: cfg.dailyUserQueryLimit,
      dailyTokenWarningThreshold: cfg.dailyTokenWarningThreshold,
      tokenWarningExceeded:
        cfg.dailyTokenWarningThreshold > 0 && tokensToday >= cfg.dailyTokenWarningThreshold,
      byModel: byModelRows.map((r) => ({
        model: String(r.model || ''),
        searches: Number(r.searches || 0),
        totalTokens: Number(r.totalTokens || 0),
      })),
      byUser: byUserRows.map((r) => ({
        userRef: String(r.userRef || ''),
        searchesToday: Number(r.searchesToday || 0),
        searchesTotal: Number(r.searchesTotal || 0),
        tokensToday: Number(r.tokensToday || 0),
        tokensTotal: Number(r.tokensTotal || 0),
      })),
      recentLogs: recentRows.map((r) => ({
        id: Number(r.id),
        user_ref: String(r.user_ref || ''),
        query_text: String(r.query_text || ''),
        search_mode: String(r.search_mode || 'auto'),
        min_similarity: Number(r.min_similarity ?? 60),
        results_count: Number(r.results_count ?? 0),
        filtered_out_count: Number(r.filtered_out_count ?? 0),
        model_used: String(r.model_used || ''),
        took_ms: Number(r.took_ms ?? 0),
        input_tokens: Number(r.input_tokens ?? 0),
        output_tokens: Number(r.output_tokens ?? 0),
        total_tokens: Number(r.total_tokens ?? 0),
        is_estimated: Number(r.is_estimated ?? 1) === 1,
        estimated_cost_usd:
          r.estimated_cost_usd !== null && r.estimated_cost_usd !== undefined
            ? Number(r.estimated_cost_usd)
            : null,
        created_at: String(r.created_at || ''),
      })),
    }
  } catch {
    return {
      searchesToday: 0,
      searches30d: 0,
      searchesTotal: 0,
      tokensToday: 0,
      inputTokensToday: 0,
      outputTokensToday: 0,
      tokens30d: 0,
      tokensTotal: 0,
      exactCount: 0,
      estimatedCount: 0,
      totalCostUsd: 0,
      dailyUserQueryLimit: cfg.dailyUserQueryLimit,
      dailyTokenWarningThreshold: cfg.dailyTokenWarningThreshold,
      tokenWarningExceeded: false,
      byModel: [],
      byUser: [],
      recentLogs: [],
    }
  }
}

export async function fetchBookIndexUpstreamUsage(): Promise<Record<string, any> | null> {
  const cfg = getBookIndexConfig()
  if (!cfg.apiUrl || !cfg.adminToken) return null

  const headers: Record<string, string> = { 'X-Admin-Token': cfg.adminToken }
  const endpoints = [
    `${cfg.apiUrl}/api/admin/usage`,
    `${cfg.apiUrl}/api/admin/tokens`,
    `${cfg.apiUrl}/api/admin/stats`,
  ]

  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        headers,
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      })
      if (!res.ok) continue
      const json = await res.json().catch(() => null)
      if (json && typeof json === 'object') {
        return json
      }
    } catch {
      // Ignore unreachable/unsupported endpoints
    }
  }
  return null
}

export function getSystemGeminiUsageSnapshot(): {
  usedToday: number
  dailyLimit: number
  remainingTotal: number
  reservedForOperational: number
  configuredModel: string
  inputTokensToday: number
  outputTokensToday: number
  totalTokensToday: number
  requestsMonth: number
  inputTokensMonth: number
  outputTokensMonth: number
  totalTokensMonth: number
} {
  try {
    const quota = getGeminiQuotaGuard('operational')
    const dayStart = getGeminiDayWindowStartIso(new Date())
    const monthWin = getCurrentMonthWindow(new Date())

    let configuredModel = 'gemini-flash-latest'
    try {
      const row = mailcrawlDb
        .prepare("SELECT value FROM settings WHERE key = 'gemini_model' LIMIT 1")
        .get() as { value?: string } | undefined
      if (row?.value) {
        configuredModel = String(row.value).replace(/^models\//, '').trim() || configuredModel
      }
    } catch {}

    const todayRow = mailcrawlDb
      .prepare(
        `SELECT
           COALESCE(SUM(input_tokens), 0) as inTok,
           COALESCE(SUM(output_tokens), 0) as outTok
         FROM api_usage_logs
         WHERE provider = 'gemini' AND created_at_iso >= ? AND (success = 1 OR status_code = 200)`
      )
      .get(dayStart) as { inTok?: number; outTok?: number } | undefined

    const monthRow = mailcrawlDb
      .prepare(
        `SELECT
           COUNT(*) as reqs,
           COALESCE(SUM(input_tokens), 0) as inTok,
           COALESCE(SUM(output_tokens), 0) as outTok
         FROM api_usage_logs
         WHERE provider = 'gemini' AND created_at_iso >= ? AND (success = 1 OR status_code = 200)`
      )
      .get(monthWin.startIso) as { reqs?: number; inTok?: number; outTok?: number } | undefined

    const inToday = Number(todayRow?.inTok || 0)
    const outToday = Number(todayRow?.outTok || 0)
    const inMonth = Number(monthRow?.inTok || 0)
    const outMonth = Number(monthRow?.outTok || 0)

    return {
      usedToday: quota.usedToday,
      dailyLimit: quota.dailyLimit,
      remainingTotal: quota.remainingTotal,
      reservedForOperational: quota.reservedForOperational,
      configuredModel,
      inputTokensToday: inToday,
      outputTokensToday: outToday,
      totalTokensToday: inToday + outToday,
      requestsMonth: Number(monthRow?.reqs || 0),
      inputTokensMonth: inMonth,
      outputTokensMonth: outMonth,
      totalTokensMonth: inMonth + outMonth,
    }
  } catch {
    return {
      usedToday: 0,
      dailyLimit: 250,
      remainingTotal: 250,
      reservedForOperational: 40,
      configuredModel: 'gemini-flash-latest',
      inputTokensToday: 0,
      outputTokensToday: 0,
      totalTokensToday: 0,
      requestsMonth: 0,
      inputTokensMonth: 0,
      outputTokensMonth: 0,
      totalTokensMonth: 0,
    }
  }
}

export interface NormalizedBookSearchResult {
  book_code: string | null
  book_title: string
  author: string
  year: number | null
  book_page: number
  pages?: number[]
  book_section?: string | null
  ai_summary: string
  kwic_excerpt?: string | null
  raw_excerpt?: string | null
  buy_or_borrow_url: string | null
  relevance_score: number
  match_percent: number
  match_type: string
  catalog_book_id?: number | null
  catalog_broj?: number | null
  is_digital_only?: boolean
  loan_member_name?: string | null
  missing_from_collection?: boolean
}

export interface BookOccurrenceSummary {
  key: string
  book_code: string | null
  book_title: string
  author: string
  year: number | null
  pages: number[]
  sections: string[]
  hit_count: number
  best_match_percent: number
  catalog_book_id: number | null
  catalog_broj: number | null
  is_digital_only: boolean
}

export function normalizeSearchResultItem(raw: any): NormalizedBookSearchResult {
  const rawSummary = String(
    raw?.ai_summary ??
      raw?.summary ??
      raw?.context ??
      raw?.description ??
      raw?.snippet ??
      raw?.excerpt ??
      raw?.text ??
      ''
  ).trim()

  const rawExcerpt = String(
    raw?.snippet ?? raw?.excerpt ?? raw?.text ?? raw?.chunk_text ?? ''
  ).trim()

  const rawSection =
    raw?.book_section ??
    raw?.section ??
    raw?.chapter ??
    raw?.part ??
    raw?.heading ??
    raw?.subsection ??
    null

  const pageNum = Math.max(1, Math.trunc(Number(raw?.book_page ?? raw?.page ?? 1) || 1))
  const pagesArr = Array.isArray(raw?.pages)
    ? Array.from(
        new Set(
          raw.pages
            .map((p: any) => Math.trunc(Number(p)))
            .filter((p: number) => Number.isFinite(p) && p > 0)
        )
      )
    : [pageNum]

  const matchPctRaw = Number(raw?.match_percent ?? Math.round((Number(raw?.relevance_score ?? 0) || 0) * 100))
  const matchPercent = Number.isFinite(matchPctRaw) ? Math.max(0, Math.min(100, Math.round(matchPctRaw))) : 0

  const trimmed = String(rawSection || '').trim()
  return {
    book_code: raw?.book_code ? String(raw.book_code).trim() : null,
    book_title: String(raw?.book_title ?? raw?.title ?? 'Nepoznata knjiga').trim(),
    author: String(raw?.author ?? '').trim(),
    year:
      raw?.year !== null && raw?.year !== undefined && Number.isFinite(Number(raw.year))
        ? Math.trunc(Number(raw.year))
        : null,
    book_page: pageNum,
    pages: pagesArr.length > 0 ? (pagesArr as number[]) : [pageNum],
    book_section: trimmed || null,
    ai_summary: rawSummary,
    kwic_excerpt: null,
    raw_excerpt: rawExcerpt && rawExcerpt !== rawSummary ? rawExcerpt : null,
    buy_or_borrow_url: raw?.buy_or_borrow_url ? String(raw.buy_or_borrow_url).trim() : null,
    relevance_score: Number(raw?.relevance_score ?? matchPercent / 100),
    match_percent: matchPercent,
    match_type: String(raw?.match_type || 'hybrid'),
  }
}

export function matchCatalogForSearchResults(
  results: NormalizedBookSearchResult[]
): NormalizedBookSearchResult[] {
  if (!Array.isArray(results) || results.length === 0) return []
  try {
    const digDb = getDigitalLibraryDb()
    const physMap = getPhysicalBookLookupMap()
    const rows = digDb
      .prepare(
        `SELECT id, physical_book_id, broj, naslov, ai_book_code, local_book_id
         FROM digital_books`
      )
      .all() as any[]

    const byCode = new Map<string, any>()
    const byTitle = new Map<string, any>()
    for (const r of rows) {
      const code = String(r.ai_book_code || r.local_book_id || '').trim().toLowerCase()
      if (code && !byCode.has(code)) byCode.set(code, r)
      const tk = normalizeBookMatchKey(r.naslov)
      if (tk && !byTitle.has(tk)) byTitle.set(tk, r)
    }

    return results.map((item) => {
      const codeLower = String(item.book_code || '').trim().toLowerCase()
      const tKey = normalizeBookMatchKey(item.book_title)
      const cat =
        (codeLower ? byCode.get(codeLower) : undefined) ||
        (tKey ? byTitle.get(tKey) : undefined)

      if (!cat) return item
      const phys = cat.physical_book_id ? physMap.get(Number(cat.physical_book_id)) : undefined
      return {
        ...item,
        catalog_book_id: phys ? phys.id : Number(cat.id),
        catalog_broj: phys?.broj ?? (cat.broj !== null && cat.broj !== undefined ? Number(cat.broj) : null),
        is_digital_only: !cat.physical_book_id,
        loan_member_name: phys?.loan_member_name || null,
        missing_from_collection: phys ? phys.missing_from_collection === 1 : false,
      }
    })
  } catch {
    return results
  }
}

export function buildBookOccurrencesSummary(
  results: NormalizedBookSearchResult[]
): BookOccurrenceSummary[] {
  const map = new Map<string, BookOccurrenceSummary>()
  for (const r of results) {
    const key =
      (r.book_code ? `code:${r.book_code.toLowerCase()}` : '') ||
      `title:${normalizeBookMatchKey(r.book_title)}`
    const existing = map.get(key)
    const pagesToAdd = r.pages && r.pages.length > 0 ? r.pages : [r.book_page]
    const section = r.book_section ? r.book_section.trim() : ''

    if (!existing) {
      map.set(key, {
        key,
        book_code: r.book_code,
        book_title: r.book_title,
        author: r.author,
        year: r.year,
        pages: Array.from(new Set(pagesToAdd)).sort((a, b) => a - b),
        sections: section ? [section] : [],
        hit_count: 1,
        best_match_percent: r.match_percent,
        catalog_book_id: r.catalog_book_id ?? null,
        catalog_broj: r.catalog_broj ?? null,
        is_digital_only: Boolean(r.is_digital_only),
      })
    } else {
      existing.hit_count += 1
      existing.best_match_percent = Math.max(existing.best_match_percent, r.match_percent)
      for (const p of pagesToAdd) {
        if (!existing.pages.includes(p)) existing.pages.push(p)
      }
      existing.pages.sort((a, b) => a - b)
      if (section && !existing.sections.includes(section)) {
        existing.sections.push(section)
      }
    }
  }
  return Array.from(map.values()).sort(
    (a, b) => b.best_match_percent - a.best_match_percent || b.hit_count - a.hit_count
  )
}

export function extractKwicExcerpt(
  text: string,
  query: string,
  maxChars = 420
): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return ''
  if (clean.length <= maxChars) return clean

  const queryTokens = Array.from(
    new Set(
      stripCroatianDiacritics(query)
        .toLowerCase()
        .split(/\s+/)
        .map((t) => t.replace(/[^a-z0-9]/g, ''))
        .filter((t) => t.length >= 3)
    )
  )

  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)

  if (sentences.length > 1 && queryTokens.length > 0) {
    let bestIdx = 0
    let bestScore = -1
    for (let i = 0; i < sentences.length; i++) {
      const normSent = stripCroatianDiacritics(sentences[i]).toLowerCase()
      let score = 0
      for (const tok of queryTokens) {
        if (normSent.includes(tok)) score += 1
      }
      if (score > bestScore) {
        bestScore = score
        bestIdx = i
      }
    }

    if (bestScore > 0) {
      const start = Math.max(0, bestIdx - 1)
      const end = Math.min(sentences.length, bestIdx + 2)
      const windowText = sentences.slice(start, end).join(' ').trim()
      if (windowText.length <= maxChars) {
        return `${start > 0 ? '… ' : ''}${windowText}${end < sentences.length ? ' …' : ''}`
      }
      const single = sentences[bestIdx]
      if (single.length <= maxChars) {
        return `${bestIdx > 0 ? '… ' : ''}${single}${bestIdx + 1 < sentences.length ? ' …' : ''}`
      }
    }
  }

  // Fallback ako je jedna duga rečenica ili bez podudaranja tokena: centriraj oko prvog pogotka
  const normClean = stripCroatianDiacritics(clean).toLowerCase()
  let matchPos = -1
  for (const tok of queryTokens) {
    const idx = normClean.indexOf(tok)
    if (idx !== -1) {
      matchPos = idx
      break
    }
  }

  if (matchPos > 80) {
    const startIdx = Math.max(0, matchPos - Math.floor(maxChars * 0.35))
    const slice = clean.slice(startIdx, startIdx + maxChars).trim()
    return `… ${slice}${startIdx + maxChars < clean.length ? ' …' : ''}`
  }

  const head = clean.slice(0, maxChars)
  const lastSpace = head.lastIndexOf(' ')
  return `${(lastSpace > 120 ? head.slice(0, lastSpace) : head).trim()} …`
}

export function applyKwicExcerpts(
  query: string,
  results: NormalizedBookSearchResult[]
): NormalizedBookSearchResult[] {
  if (!Array.isArray(results) || results.length === 0) return []
  return results.map((r) => {
    const sourceText = r.raw_excerpt || r.ai_summary || ''
    const kwic = extractKwicExcerpt(sourceText, query, 420)
    const sectionLabel = r.book_section ? `u dijelu „${r.book_section}” ` : ''
    const fallbackSummary =
      r.ai_summary && r.ai_summary.trim().length >= 12
        ? r.ai_summary
        : kwic ||
          `Pojam povezan s upitom „${query}” pronađen je na str. ${r.book_page} ${sectionLabel}djela „${r.book_title}”.`

    return {
      ...r,
      kwic_excerpt: kwic || fallbackSummary,
      ai_summary: fallbackSummary,
    }
  })
}

export interface BookIndexOverviewResult {
  ok: boolean
  summary?: string
  model?: string
  cached?: boolean
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number }
  reason?: string
}

export async function generateCombinedContextOverview(
  query: string,
  mode: BookIndexSearchMode,
  results: NormalizedBookSearchResult[]
): Promise<BookIndexOverviewResult> {
  if (!Array.isArray(results) || results.length === 0) {
    return { ok: false, reason: 'Nema pronađenih rezultata za sažetak.' }
  }

  const topItems = results.slice(0, 5).map((r, idx) => ({
    idx: idx + 1,
    book_title: r.book_title,
    author: r.author || '',
    year: r.year || null,
    book_page: r.book_page,
    book_section: r.book_section || '',
    passage: String(r.raw_excerpt || r.kwic_excerpt || r.ai_summary || '').slice(0, 650),
  }))

  const hashPayload = JSON.stringify({
    q: query.trim().toLowerCase(),
    mode,
    items: topItems,
  })
  const cacheKey = `ai-library-overview:${crypto.createHash('sha1').update(hashPayload).digest('hex')}`
  const cached = getAiCache<{ summary?: string }>(cacheKey)
  if (cached?.payload?.summary) {
    return {
      ok: true,
      summary: String(cached.payload.summary).trim(),
      model: cached.model || 'ai_cache',
      cached: true,
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    }
  }

  const prompt = [
    'Ti si arhivski i rodoslovni asistent Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”.',
    `Korisnik je u AI Knjižnici pretražio upit: "${query}" (način: ${mode}).`,
    'Na temelju isključivo priloženih isječaka iz top pronađenih dijelova knjiga napiši JEDAN jasan, pregledan opisni sažetak (4–6 rečenica na hrvatskom jeziku).',
    'Objasni U KOJEM SE KONTEKSTU tražena riječ, ime, pojam ili opis spominju, uz navođenje naslova knjiga i brojeva stranica/dijelova.',
    'Strogo se drži priloženog teksta — ništa ne izmišljaj.',
    'Vrati isključivo JSON objekt oblika: { "summary": "..." }',
    '',
    'Pronađeni odlomci:',
    JSON.stringify(topItems),
  ].join('\n')

  const res = await callGeminiJson<{ summary?: string }>({
    operation: 'ai_library_overview',
    prompt,
    priority: 'operational',
    timeoutMs: 18000,
  })

  if (!res.ok) {
    return { ok: false, reason: res.reason }
  }

  const summary = String(res.data?.summary || '').trim()
  if (!summary) {
    return { ok: false, reason: 'AI nije vratio sažetak konteksta.' }
  }

  setAiCache(cacheKey, 'ai_library_overview', { summary }, res.model)
  return {
    ok: true,
    summary,
    model: res.model,
    cached: false,
    usage: res.usage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
  }
}

export interface BookIndexSingleExplainResult {
  ok: boolean
  explanation?: string
  model?: string
  cached?: boolean
  usage?: { inputTokens: number; outputTokens: number; totalTokens: number }
  reason?: string
}

export async function explainSingleBookPassage(params: {
  query: string
  book_title: string
  author?: string
  year?: number | null
  book_page: number
  book_section?: string | null
  passage: string
}): Promise<BookIndexSingleExplainResult> {
  const cleanPassage = String(params.passage || '').trim().slice(0, 1200)
  if (!cleanPassage) {
    return { ok: false, reason: 'Nema teksta odlomka za analizu.' }
  }

  const hashPayload = JSON.stringify({
    q: params.query.trim().toLowerCase(),
    title: params.book_title,
    page: params.book_page,
    passage: cleanPassage,
  })
  const cacheKey = `ai-library-single:${crypto.createHash('sha1').update(hashPayload).digest('hex')}`
  const cached = getAiCache<{ explanation?: string }>(cacheKey)
  if (cached?.payload?.explanation) {
    return {
      ok: true,
      explanation: String(cached.payload.explanation).trim(),
      model: cached.model || 'ai_cache',
      cached: true,
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
    }
  }

  const prompt = [
    'Ti si rodoslovni i knjižnični asistent Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”.',
    `Korisnik traži: "${params.query}".`,
    `Djelo: "${params.book_title}"${params.author ? `, autor: ${params.author}` : ''}${params.year ? ` (${params.year})` : ''}, stranica ${params.book_page}${params.book_section ? `, dio: ${params.book_section}` : ''}.`,
    'Na temelju isključivo priloženog odlomka napiši kratko i jasno objašnjenje (2–3 rečenice na hrvatskom jeziku): u kojem se kontekstu traženi pojam ili opis ovdje spominje i kakav podatak odlomak donosi.',
    'Vrati isključivo JSON objekt oblika: { "explanation": "..." }',
    '',
    'Odlomak:',
    cleanPassage,
  ].join('\n')

  const res = await callGeminiJson<{ explanation?: string }>({
    operation: 'ai_library_single_passage',
    prompt,
    priority: 'operational',
    timeoutMs: 15000,
  })

  if (!res.ok) {
    return { ok: false, reason: res.reason }
  }

  const explanation = String(res.data?.explanation || '').trim()
  if (!explanation) {
    return { ok: false, reason: 'AI nije vratio objašnjenje odlomka.' }
  }

  setAiCache(cacheKey, 'ai_library_single', { explanation }, res.model)
  return {
    ok: true,
    explanation,
    model: res.model,
    cached: false,
    usage: res.usage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
  }
}
