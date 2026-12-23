import 'server-only'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import DatabaseConstructor from 'better-sqlite3'
import type Database from 'better-sqlite3'
import { getAnalyticsDbPath, getDatabaseDir } from '@/lib/db-path'

const SqliteDatabase = (DatabaseConstructor as any).default || DatabaseConstructor

export const ANALYTICS_SCHEMA_VERSION = 1

export const ANALYTICS_CRITICAL_TABLES = [
  'analytics_visits',
  'analytics_events',
] as const

const globalForAnalytics = globalThis as unknown as {
  __hrdAnalyticsDb?: Database.Database
  __hrdAnalyticsSchemaChecked?: boolean
  __hrdAnalyticsSalt?: string
}

function applyPragmas(conn: Database.Database) {
  try { conn.pragma('journal_mode = WAL') } catch {}
  try { conn.pragma('foreign_keys = ON') } catch {}
  try { conn.pragma('busy_timeout = 5000') } catch {}
  try { conn.pragma('synchronous = NORMAL') } catch {}
  try { conn.pragma('temp_store = MEMORY') } catch {}
  try { conn.pragma('cache_size = -16000') } catch {}
}

export function ensureAnalyticsSchema(conn: Database.Database): void {
  conn.exec(`
    CREATE TABLE IF NOT EXISTS analytics_visits (
      id               INTEGER PRIMARY KEY AUTOINCREMENT,
      project_slug     TEXT NOT NULL,
      path             TEXT NOT NULL,
      query_summary    TEXT,
      visitor_hash     TEXT NOT NULL,
      session_id       TEXT NOT NULL,
      is_authenticated INTEGER NOT NULL DEFAULT 0,
      user_id          TEXT,
      user_name        TEXT,
      user_role        TEXT,
      device_type      TEXT NOT NULL DEFAULT 'desktop',
      browser          TEXT NOT NULL DEFAULT 'Ostalo',
      os               TEXT NOT NULL DEFAULT 'Ostalo',
      referrer_host    TEXT,
      visited_at       TEXT NOT NULL DEFAULT (datetime('now')),
      visit_date       TEXT NOT NULL,
      visit_month      TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_analytics_visits_proj_date ON analytics_visits (project_slug, visit_date);
    CREATE INDEX IF NOT EXISTS idx_analytics_visits_proj_month ON analytics_visits (project_slug, visit_month);
    CREATE INDEX IF NOT EXISTS idx_analytics_visits_proj_visitor ON analytics_visits (project_slug, visitor_hash);
    CREATE INDEX IF NOT EXISTS idx_analytics_visits_proj_time ON analytics_visits (project_slug, visited_at);
    CREATE INDEX IF NOT EXISTS idx_analytics_visits_session_dedup ON analytics_visits (project_slug, path, session_id, visited_at);

    CREATE TABLE IF NOT EXISTS analytics_events (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      project_slug TEXT NOT NULL,
      event_type   TEXT NOT NULL,
      event_label  TEXT,
      visitor_hash TEXT NOT NULL,
      session_id   TEXT,
      user_id      TEXT,
      meta_json    TEXT,
      created_at   TEXT NOT NULL DEFAULT (datetime('now')),
      event_date   TEXT NOT NULL,
      event_month  TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_analytics_events_proj_type_date ON analytics_events (project_slug, event_type, event_date);
    CREATE INDEX IF NOT EXISTS idx_analytics_events_proj_month ON analytics_events (project_slug, event_month);
  `)

  try {
    conn.pragma(`user_version = ${ANALYTICS_SCHEMA_VERSION}`)
  } catch {}
}

export function getAnalyticsDb(): Database.Database {
  if (!globalForAnalytics.__hrdAnalyticsDb) {
    const dbPath = getAnalyticsDbPath()
    const conn = new SqliteDatabase(dbPath)
    applyPragmas(conn)
    ensureAnalyticsSchema(conn)
    globalForAnalytics.__hrdAnalyticsDb = conn
    globalForAnalytics.__hrdAnalyticsSchemaChecked = true
  } else if (!globalForAnalytics.__hrdAnalyticsSchemaChecked) {
    applyPragmas(globalForAnalytics.__hrdAnalyticsDb)
    ensureAnalyticsSchema(globalForAnalytics.__hrdAnalyticsDb)
    globalForAnalytics.__hrdAnalyticsSchemaChecked = true
  }
  return globalForAnalytics.__hrdAnalyticsDb!
}

export function closeAnalyticsDb(): void {
  if (globalForAnalytics.__hrdAnalyticsDb) {
    try { globalForAnalytics.__hrdAnalyticsDb.pragma('wal_checkpoint(TRUNCATE)') } catch {}
    try { globalForAnalytics.__hrdAnalyticsDb.close() } catch {}
    globalForAnalytics.__hrdAnalyticsDb = undefined
    globalForAnalytics.__hrdAnalyticsSchemaChecked = false
  }
}

export function reopenAnalyticsDb(): Database.Database {
  closeAnalyticsDb()
  return getAnalyticsDb()
}

function getAnalyticsSalt(): string {
  if (globalForAnalytics.__hrdAnalyticsSalt) return globalForAnalytics.__hrdAnalyticsSalt
  try {
    const dir = getDatabaseDir()
    fs.mkdirSync(dir, { recursive: true })
    const saltFile = path.join(dir, '.analytics-salt')
    if (fs.existsSync(saltFile)) {
      const saved = fs.readFileSync(saltFile, 'utf8').trim()
      if (saved.length >= 16) {
        globalForAnalytics.__hrdAnalyticsSalt = saved
        return saved
      }
    }
    const generated = crypto.randomBytes(24).toString('hex')
    fs.writeFileSync(saltFile, generated, { encoding: 'utf8', mode: 0o600 })
    globalForAnalytics.__hrdAnalyticsSalt = generated
    return generated
  } catch {
    globalForAnalytics.__hrdAnalyticsSalt = 'hrd-rodoslovac-analytics-default-salt'
    return globalForAnalytics.__hrdAnalyticsSalt
  }
}

/**
 * GDPR-usklađeni anonimizirani otisak posjetitelja: SHA-256(salt + IP + UA).
 * Sirova IP adresa NIKADA se ne pohranjuje u bazu.
 */
export function computeVisitorHash(ip: string, userAgent: string): string {
  const raw = `${getAnalyticsSalt()}|${ip || 'unknown'}|${(userAgent || '').slice(0, 200)}`
  return crypto.createHash('sha256').update(raw).digest('hex').slice(0, 24)
}

export interface ParsedUserAgentMeta {
  isBot: boolean
  deviceType: 'desktop' | 'mobile' | 'tablet'
  browser: string
  os: string
}

const BOT_RE =
  /bot|crawler|spider|slurp|mediapartners|facebookexternalhit|linkedinbot|whatsapp|telegrambot|uptimerobot|pingdom|headlesschrome|curl\/|python-requests|go-http-client|wget/i

export function parseUserAgentMeta(uaRaw?: string | null): ParsedUserAgentMeta {
  const ua = String(uaRaw || '')
  if (!ua || BOT_RE.test(ua)) {
    return { isBot: Boolean(ua && BOT_RE.test(ua)), deviceType: 'desktop', browser: 'Ostalo', os: 'Ostalo' }
  }

  let deviceType: 'desktop' | 'mobile' | 'tablet' = 'desktop'
  if (/ipad|tablet|playbook|silk/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) {
    deviceType = 'tablet'
  } else if (/mobile|iphone|ipod|android|blackberry|iemobile|opera mini/i.test(ua)) {
    deviceType = 'mobile'
  }

  let browser = 'Ostalo'
  if (/edg\//i.test(ua)) browser = 'Edge'
  else if (/opr\/|opera/i.test(ua)) browser = 'Opera'
  else if (/chrome\/|crios\//i.test(ua)) browser = 'Chrome'
  else if (/firefox\/|fxios\//i.test(ua)) browser = 'Firefox'
  else if (/safari\//i.test(ua) && !/chrome/i.test(ua)) browser = 'Safari'

  let os = 'Ostalo'
  if (/windows/i.test(ua)) os = 'Windows'
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'iOS'
  else if (/mac os x|macintosh/i.test(ua)) os = 'macOS'
  else if (/android/i.test(ua)) os = 'Android'
  else if (/linux/i.test(ua)) os = 'Linux'

  return { isBot: false, deviceType, browser, os }
}

function getLocalDateParts(now = new Date()): { iso: string; date: string; month: string } {
  const iso = now.toISOString()
  const date = iso.slice(0, 10)
  const month = iso.slice(0, 7)
  return { iso, date, month }
}

export function recordAnalyticsVisit(params: {
  projectSlug: string
  path: string
  querySummary?: string | null
  visitorHash: string
  sessionId: string
  isAuthenticated?: boolean
  userId?: string | null
  userName?: string | null
  userRole?: string | null
  deviceType: 'desktop' | 'mobile' | 'tablet'
  browser: string
  os: string
  referrerHost?: string | null
}): { recorded: boolean; deduplicated?: boolean } {
  const db = getAnalyticsDb()
  const { iso, date, month } = getLocalDateParts()
  const cutoffIso = new Date(Date.now() - 30 * 1000).toISOString()
  const cleanPath = String(params.path || '/').slice(0, 250)

  // Deduplikacija ponovljenog učitavanja iste rute unutar iste sesije u 30 sekundi
  const dup = db
    .prepare(
      `SELECT id FROM analytics_visits
       WHERE project_slug = ? AND path = ? AND session_id = ? AND visited_at >= ?
       LIMIT 1`
    )
    .get(params.projectSlug, cleanPath, params.sessionId, cutoffIso)

  if (dup) {
    return { recorded: false, deduplicated: true }
  }

  db.prepare(
    `INSERT INTO analytics_visits (
       project_slug, path, query_summary, visitor_hash, session_id,
       is_authenticated, user_id, user_name, user_role,
       device_type, browser, os, referrer_host,
       visited_at, visit_date, visit_month
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    params.projectSlug,
    cleanPath,
    params.querySummary ? String(params.querySummary).slice(0, 180) : null,
    params.visitorHash,
    String(params.sessionId || params.visitorHash).slice(0, 80),
    params.isAuthenticated ? 1 : 0,
    params.userId ? String(params.userId).slice(0, 60) : null,
    params.userName ? String(params.userName).slice(0, 120) : null,
    params.userRole ? String(params.userRole).slice(0, 40) : null,
    params.deviceType,
    params.browser,
    params.os,
    params.referrerHost ? String(params.referrerHost).slice(0, 120) : null,
    iso,
    date,
    month
  )

  return { recorded: true }
}

export function recordAnalyticsEvent(params: {
  projectSlug: string
  eventType: string
  eventLabel?: string | null
  visitorHash: string
  sessionId?: string | null
  userId?: string | null
  meta?: Record<string, any> | null
}): void {
  try {
    const db = getAnalyticsDb()
    const { iso, date, month } = getLocalDateParts()
    db.prepare(
      `INSERT INTO analytics_events (
         project_slug, event_type, event_label, visitor_hash, session_id,
         user_id, meta_json, created_at, event_date, event_month
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      params.projectSlug,
      String(params.eventType || 'event').slice(0, 80),
      params.eventLabel ? String(params.eventLabel).slice(0, 160) : null,
      params.visitorHash,
      params.sessionId ? String(params.sessionId).slice(0, 80) : null,
      params.userId ? String(params.userId).slice(0, 60) : null,
      params.meta ? JSON.stringify(params.meta).slice(0, 1000) : null,
      iso,
      date,
      month
    )
  } catch (err) {
    console.warn('[Analytics] Upozorenje pri upisu događaja:', err)
  }
}
