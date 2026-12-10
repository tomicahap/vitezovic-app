import 'server-only'
import type { NextRequest } from 'next/server'
import { getAppDb } from './database'
import { getVerifiedSession } from './session-auth'
import { extractActor } from './trash'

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
