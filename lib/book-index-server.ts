import 'server-only'
import type { NextRequest } from 'next/server'
import { getAppDb } from './database'
import { getVerifiedSession } from './session-auth'
import { extractActor } from './trash'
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
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `)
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
        `SELECT enabled, api_url, service_token, admin_token, default_mode, default_min_similarity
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
}): MaskedBookIndexConfig {
  const db = ensureBookIndexSettingsTable()
  const existing = db
    .prepare(
      `SELECT enabled, api_url, service_token, admin_token, default_mode, default_min_similarity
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

  db.prepare(
    `INSERT INTO book_index_settings (
       id, enabled, api_url, service_token, admin_token, default_mode, default_min_similarity, updated_at
     ) VALUES (1, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(id) DO UPDATE SET
       enabled = excluded.enabled,
       api_url = excluded.api_url,
       service_token = excluded.service_token,
       admin_token = excluded.admin_token,
       default_mode = excluded.default_mode,
       default_min_similarity = excluded.default_min_similarity,
       updated_at = CURRENT_TIMESTAMP`
  ).run(enabledVal, apiUrlVal, serviceTokenVal, adminTokenVal, modeVal, simVal)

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

export async function fetchBookIndexBooks(): Promise<{
  configured: boolean
  enabled: boolean
  online: boolean
  supported: boolean
  totalBooks: number
  totalPages: number
  totalChunks: number
  books: BookIndexIndexedBook[]
}> {
  const cfg = getBookIndexConfig()
  if (!cfg.apiUrl) {
    return {
      configured: false,
      enabled: cfg.enabled,
      online: false,
      supported: false,
      totalBooks: 0,
      totalPages: 0,
      totalChunks: 0,
      books: [],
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

      return {
        configured: true,
        enabled: true,
        online: true,
        supported: true,
        totalBooks: statusInfo?.totalBooks || normalized.length,
        totalPages:
          statusInfo?.totalPages ||
          normalized.reduce((acc, item) => acc + (item.page_count ?? 0), 0),
        totalChunks:
          statusInfo?.totalChunks ||
          normalized.reduce((acc, item) => acc + (item.chunk_count ?? 0), 0),
        books: normalized,
      }
    } catch {
      // Try next endpoint candidate
    }
  }

  return {
    configured: true,
    enabled: true,
    online,
    supported: false,
    totalBooks: statusInfo?.totalBooks ?? 0,
    totalPages: statusInfo?.totalPages ?? 0,
    totalChunks: statusInfo?.totalChunks ?? 0,
    books: [],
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
      toIntOrNull(usage.prompt_tokens)
    const exactOutput =
      toIntOrNull(rd.output_tokens) ??
      toIntOrNull(rd.completion_tokens) ??
      toIntOrNull(usage.output_tokens) ??
      toIntOrNull(usage.completion_tokens)
    const embeddingTokens =
      toIntOrNull(rd.embedding_tokens) ??
      toIntOrNull(usage.embedding_tokens) ??
      0
    const exactTotal =
      toIntOrNull(rd.total_tokens) ??
      toIntOrNull(usage.total_tokens)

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
  byModel: Array<{
    model: string
    searches: number
    totalTokens: number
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

    return {
      searchesToday: Number(todayRow?.searches || 0),
      searches30d: Number(monthRow?.searches || 0),
      searchesTotal: Number(totalRow?.searches || 0),
      tokensToday: Number(todayRow?.totTok || 0),
      inputTokensToday: Number(todayRow?.inTok || 0),
      outputTokensToday: Number(todayRow?.outTok || 0),
      tokens30d: Number(monthRow?.totTok || 0),
      tokensTotal: Number(totalRow?.totTok || 0),
      exactCount: Number(totalRow?.exactCount || 0),
      estimatedCount: Number(totalRow?.estimatedCount || 0),
      totalCostUsd: Number(totalRow?.totalCost || 0),
      byModel: byModelRows.map((r) => ({
        model: String(r.model || ''),
        searches: Number(r.searches || 0),
        totalTokens: Number(r.totalTokens || 0),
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
      byModel: [],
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
