import 'server-only'
import DatabaseConstructor from 'better-sqlite3'
import type Database from 'better-sqlite3'
import { getKartaDbPath } from '@/lib/db-path'
import {
  cleanCountry,
  normalizeHr,
  normalizeParishName,
  normalizePersonName,
  normalizePlaceName,
  normalizeSurnamesRaw,
  parseSurnames,
} from './normalize'

const SqliteDatabase = (DatabaseConstructor as any).default || DatabaseConstructor

export const KARTA_SCHEMA_VERSION = 3

const globalForKarta = globalThis as unknown as {
  __hrdKartaDb?: Database.Database
  __hrdKartaSchemaChecked?: boolean
}

function applyPragmas(conn: Database.Database) {
  try { conn.pragma('journal_mode = WAL') } catch {}
  try { conn.pragma('foreign_keys = ON') } catch {}
  try { conn.pragma('busy_timeout = 5000') } catch {}
  try { conn.pragma('synchronous = NORMAL') } catch {}
  try { conn.pragma('temp_store = MEMORY') } catch {}
  try { conn.pragma('cache_size = -16000') } catch {}
}

function ensureColumn(conn: Database.Database, table: string, column: string, definition: string) {
  try {
    const cols = conn.pragma(`table_info(${table})`) as Array<{ name: string }>
    if (!cols.some((c) => c.name === column)) {
      conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`)
    }
  } catch (err) {
    console.warn(`[KartaDB] Upozorenje pri dodavanju stupca ${table}.${column}:`, err)
  }
}

export function ensureKartaSchema(conn: Database.Database): void {
  conn.exec(`
    CREATE TABLE IF NOT EXISTS map_counters (
        key         TEXT PRIMARY KEY,
        last_value  INTEGER NOT NULL
    );

    INSERT OR IGNORE INTO map_counters (key, last_value) VALUES ('ir_sequence', 141);

    CREATE TABLE IF NOT EXISTS map_import_batches (
        id                   INTEGER PRIMARY KEY AUTOINCREMENT,
        import_type          TEXT NOT NULL CHECK (import_type IN ('MANUAL_SINGLE','XLS_IMPORT','KMZ_LAYERS')),
        filename             TEXT,
        duplicate_strategy   TEXT NOT NULL DEFAULT 'SKIP'
                             CHECK (duplicate_strategy IN ('SKIP','UPDATE','IMPORT_REVIEW')),
        total_rows           INTEGER NOT NULL DEFAULT 0,
        inserted_researchers INTEGER NOT NULL DEFAULT 0,
        inserted_entries     INTEGER NOT NULL DEFAULT 0,
        updated_entries      INTEGER NOT NULL DEFAULT 0,
        skipped_rows         INTEGER NOT NULL DEFAULT 0,
        review_rows          INTEGER NOT NULL DEFAULT 0,
        error_rows           INTEGER NOT NULL DEFAULT 0,
        status               TEXT NOT NULL DEFAULT 'PREVIEW'
                             CHECK (status IN ('PREVIEW','COMMITTED','ROLLED_BACK','FAILED')),
        summary_json         TEXT,
        imported_by          TEXT,
        rolled_back_at       TEXT,
        rolled_back_by       TEXT,
        created_at           TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS map_import_errors (
        id           INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_id     INTEGER NOT NULL REFERENCES map_import_batches(id) ON DELETE CASCADE,
        row_number   INTEGER,
        severity     TEXT NOT NULL DEFAULT 'WARNING' CHECK (severity IN ('ERROR','WARNING','INFO')),
        field_name   TEXT,
        message      TEXT NOT NULL,
        raw_row_json TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_map_import_errors_batch ON map_import_errors (batch_id);

    CREATE TABLE IF NOT EXISTS map_researchers (
        id                  INTEGER PRIMARY KEY AUTOINCREMENT,
        ir_code             TEXT NOT NULL UNIQUE,
        first_name          TEXT NOT NULL,
        last_name           TEXT NOT NULL,
        email               TEXT NOT NULL,
        phone               TEXT,
        start_year          INTEGER NOT NULL,
        share_phone_allowed INTEGER NOT NULL DEFAULT 1,
        gdpr_consent_at     TEXT,
        gdpr_consent_ver    TEXT NOT NULL DEFAULT 'v1',
        status              TEXT NOT NULL DEFAULT 'ACTIVE'
                            CHECK (status IN ('ACTIVE','ARCHIVED','NEEDS_REVIEW')),
        is_deceased         INTEGER NOT NULL DEFAULT 0,
        deceased_note       TEXT,
        admin_note          TEXT,
        enrolled_at         TEXT NOT NULL,
        import_batch_id     INTEGER REFERENCES map_import_batches(id) ON DELETE SET NULL,
        created_at          TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_map_researchers_email ON map_researchers (lower(email));
    CREATE INDEX IF NOT EXISTS idx_map_researchers_status ON map_researchers (status);

    CREATE TABLE IF NOT EXISTS map_research_entries (
        id                INTEGER PRIMARY KEY AUTOINCREMENT,
        researcher_id     INTEGER NOT NULL REFERENCES map_researchers(id) ON DELETE CASCADE,
        country           TEXT NOT NULL,
        place_name        TEXT NOT NULL,
        place_norm        TEXT NOT NULL,
        geocode_query     TEXT,
        parish            TEXT,
        parish_norm       TEXT,
        religions_json    TEXT NOT NULL DEFAULT '[]',
        surnames_raw      TEXT,
        sources_json      TEXT NOT NULL DEFAULT '[]',
        latitude          REAL,
        longitude         REAL,
        coord_source      TEXT NOT NULL DEFAULT 'MISSING'
                          CHECK (coord_source IN ('KMZ_L9_EXACT','KMZ_L9_ALIAS','KMZ_L9_SAME_PLACE','KMZ_AUX_FS','NOMINATIM','MANUAL_PIN','MISSING')),
        geocode_precision TEXT NOT NULL DEFAULT 'MISSING'
                          CHECK (geocode_precision IN ('EXACT','APPROX','MULTI_PLACE','MANUAL','MISSING')),
        entry_date        TEXT NOT NULL,
        status            TEXT NOT NULL DEFAULT 'ACTIVE'
                          CHECK (status IN ('ACTIVE','HIDDEN','NEEDS_REVIEW')),
        review_note       TEXT,
        import_batch_id   INTEGER REFERENCES map_import_batches(id) ON DELETE SET NULL,
        created_at        TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at        TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_map_entries_researcher ON map_research_entries (researcher_id);
    CREATE INDEX IF NOT EXISTS idx_map_entries_country_place ON map_research_entries (country, place_norm);
    CREATE INDEX IF NOT EXISTS idx_map_entries_status ON map_research_entries (status);
    CREATE INDEX IF NOT EXISTS idx_map_entries_batch ON map_research_entries (import_batch_id);

    CREATE TABLE IF NOT EXISTS map_entry_surnames (
        entry_id        INTEGER NOT NULL REFERENCES map_research_entries(id) ON DELETE CASCADE,
        surname_display TEXT NOT NULL,
        surname_norm    TEXT NOT NULL,
        PRIMARY KEY (entry_id, surname_norm)
    );
    CREATE INDEX IF NOT EXISTS idx_map_surnames_norm ON map_entry_surnames (surname_norm);

    CREATE TABLE IF NOT EXISTS map_submissions (
        id               INTEGER PRIMARY KEY AUTOINCREMENT,
        submission_type  TEXT NOT NULL CHECK (submission_type IN ('NEW_RESEARCHER','EDIT_EXISTING')),
        researcher_id    INTEGER REFERENCES map_researchers(id) ON DELETE SET NULL,
        payload_json     TEXT NOT NULL,
        gdpr_consent_at  TEXT,
        status           TEXT NOT NULL DEFAULT 'PENDING'
                         CHECK (status IN ('PENDING','APPROVED','REJECTED')),
        rejection_reason TEXT,
        processed_by     TEXT,
        processed_at     TEXT,
        created_at       TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_map_submissions_status ON map_submissions (status);

    CREATE TABLE IF NOT EXISTS map_contact_requests (
        id                  INTEGER PRIMARY KEY AUTOINCREMENT,
        researcher_id       INTEGER NOT NULL REFERENCES map_researchers(id) ON DELETE CASCADE,
        entry_id            INTEGER REFERENCES map_research_entries(id) ON DELETE SET NULL,
        requester_name      TEXT NOT NULL,
        requester_email     TEXT NOT NULL,
        requester_phone     TEXT,
        message             TEXT,
        source              TEXT NOT NULL DEFAULT 'WEB_FORM' CHECK (source IN ('WEB_FORM','MANUAL_ADMIN')),
        status              TEXT NOT NULL DEFAULT 'AWAITING_RESEARCHER'
                            CHECK (status IN ('AWAITING_ADMIN','AWAITING_RESEARCHER','APPROVED_SENT','REJECTED','EXPIRED','CANCELLED')),
        researcher_note     TEXT,
        shared_contact_mode TEXT CHECK (shared_contact_mode IN ('EMAIL_ONLY','EMAIL_AND_PHONE') OR shared_contact_mode IS NULL),
        consent_sent_at     TEXT,
        responded_at        TEXT,
        contact_sent_at     TEXT,
        processed_by        TEXT,
        admin_note          TEXT,
        expires_at          TEXT,
        created_at          TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at          TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_map_contact_req_status ON map_contact_requests (status);
    CREATE INDEX IF NOT EXISTS idx_map_contact_req_res ON map_contact_requests (researcher_id);

    CREATE TABLE IF NOT EXISTS map_action_tokens (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        token_hash TEXT NOT NULL UNIQUE,
        purpose    TEXT NOT NULL CHECK (purpose IN ('CONTACT_APPROVAL','SELF_EDIT')),
        target_id  INTEGER NOT NULL,
        expires_at TEXT NOT NULL,
        used_at    TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_map_tokens_lookup ON map_action_tokens (token_hash, purpose);

    CREATE TABLE IF NOT EXISTS map_layers (
        id              INTEGER PRIMARY KEY AUTOINCREMENT,
        slug            TEXT NOT NULL UNIQUE,
        label_hr        TEXT NOT NULL,
        label_kml       TEXT,
        geojson_path    TEXT NOT NULL,
        icon_path       TEXT,
        color_hex       TEXT NOT NULL DEFAULT '#64748b',
        default_visible INTEGER NOT NULL DEFAULT 0,
        sort_order      INTEGER NOT NULL DEFAULT 0,
        feature_count   INTEGER NOT NULL DEFAULT 0,
        coords_count    INTEGER NOT NULL DEFAULT 0,
        needs_geocoding INTEGER NOT NULL DEFAULT 0,
        unmappable_json TEXT NOT NULL DEFAULT '[]',
        updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS map_geocode_cache (
        query_norm   TEXT PRIMARY KEY,
        latitude     REAL,
        longitude    REAL,
        display_name TEXT,
        provider     TEXT NOT NULL DEFAULT 'nominatim',
        status       TEXT NOT NULL CHECK (status IN ('OK','NOT_FOUND','ERROR')),
        fetched_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `)

  ensureColumn(conn, 'map_layers', 'needs_geocoding', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(conn, 'map_layers', 'unmappable_json', "TEXT NOT NULL DEFAULT '[]'")
  ensureColumn(conn, 'map_researchers', 'is_deceased', 'INTEGER NOT NULL DEFAULT 0')
  ensureColumn(conn, 'map_researchers', 'deceased_note', 'TEXT')

  let currentVersion = 0
  try {
    currentVersion = Number(conn.pragma('user_version', { simple: true }) || 0)
  } catch {}

  // Idempotentna migracija v3: standardizacija velikih/malih slova, razmaka i naziva država na postojećim zapisima
  if (currentVersion < 3) {
    try {
      conn.transaction(() => {
        const resRows = conn
          .prepare('SELECT id, first_name, last_name FROM map_researchers')
          .all() as Array<{ id: number; first_name: string; last_name: string }>
        const updRes = conn.prepare(
          'UPDATE map_researchers SET first_name = ?, last_name = ? WHERE id = ?'
        )
        for (const r of resRows) {
          const fn = normalizePersonName(r.first_name) || r.first_name
          const ln = normalizePersonName(r.last_name) || r.last_name
          if (fn !== r.first_name || ln !== r.last_name) {
            updRes.run(fn, ln, r.id)
          }
        }

        const entryRows = conn
          .prepare(
            'SELECT id, country, place_name, place_norm, geocode_query, parish, parish_norm, surnames_raw FROM map_research_entries'
          )
          .all() as Array<{
          id: number
          country: string
          place_name: string
          place_norm: string
          geocode_query: string | null
          parish: string | null
          parish_norm: string | null
          surnames_raw: string | null
        }>
        const updEntry = conn.prepare(
          `UPDATE map_research_entries
           SET country = ?, place_name = ?, place_norm = ?, geocode_query = ?,
               parish = ?, parish_norm = ?, surnames_raw = ?
           WHERE id = ?`
        )
        const delSurnames = conn.prepare('DELETE FROM map_entry_surnames WHERE entry_id = ?')
        const insSurname = conn.prepare(
          'INSERT OR IGNORE INTO map_entry_surnames (entry_id, surname_display, surname_norm) VALUES (?, ?, ?)'
        )

        for (const e of entryRows) {
          const country = cleanCountry(e.country) || e.country
          const placeName = normalizePlaceName(e.place_name) || e.place_name
          const placeNorm = normalizeHr(placeName)
          const geocodeQuery =
            country.toLowerCase() === 'ostale zemlje' ? placeName : `${placeName}, ${country}`
          const parish = e.parish ? normalizeParishName(e.parish) || e.parish : null
          const parishNorm = parish ? normalizeHr(parish) : null
          const surnamesRaw = e.surnames_raw
            ? normalizeSurnamesRaw(e.surnames_raw) || e.surnames_raw
            : null

          if (
            country !== e.country ||
            placeName !== e.place_name ||
            placeNorm !== e.place_norm ||
            geocodeQuery !== (e.geocode_query || '') ||
            parish !== e.parish ||
            parishNorm !== e.parish_norm ||
            surnamesRaw !== e.surnames_raw
          ) {
            updEntry.run(
              country,
              placeName,
              placeNorm,
              geocodeQuery,
              parish,
              parishNorm,
              surnamesRaw,
              e.id
            )
          }

          if (surnamesRaw) {
            const { tokens } = parseSurnames(surnamesRaw)
            if (tokens.length > 0) {
              delSurnames.run(e.id)
              for (const t of tokens) {
                if (t.norm && t.display) {
                  insSurname.run(e.id, t.display, t.norm)
                }
              }
            }
          }
        }
      })()
    } catch (err) {
      console.warn('[KartaDB] Upozorenje pri migraciji v3 (standardizacija zapisa):', err)
    }
  }

  try {
    conn.pragma(`user_version = ${KARTA_SCHEMA_VERSION}`)
  } catch {}
}

export function getKartaDb(): Database.Database {
  if (!globalForKarta.__hrdKartaDb) {
    const dbPath = getKartaDbPath()
    const conn = new SqliteDatabase(dbPath)
    applyPragmas(conn)
    ensureKartaSchema(conn)
    globalForKarta.__hrdKartaDb = conn
    globalForKarta.__hrdKartaSchemaChecked = true
  } else if (!globalForKarta.__hrdKartaSchemaChecked) {
    applyPragmas(globalForKarta.__hrdKartaDb)
    ensureKartaSchema(globalForKarta.__hrdKartaDb)
    globalForKarta.__hrdKartaSchemaChecked = true
  }
  return globalForKarta.__hrdKartaDb!
}

export function closeKartaDb(): void {
  if (globalForKarta.__hrdKartaDb) {
    try {
      globalForKarta.__hrdKartaDb.pragma('wal_checkpoint(TRUNCATE)')
    } catch {}
    try {
      globalForKarta.__hrdKartaDb.close()
    } catch {}
    globalForKarta.__hrdKartaDb = undefined
    globalForKarta.__hrdKartaSchemaChecked = false
  }
}

export function reopenKartaDb(): Database.Database {
  closeKartaDb()
  return getKartaDb()
}

export function parseIrNumber(irCode?: string | null): number | null {
  if (!irCode) return null
  const m = String(irCode).trim().toUpperCase().match(/^IR-(\d+)$/)
  if (!m) return null
  const n = Number(m[1])
  return Number.isFinite(n) && n > 0 ? n : null
}

export function formatIrCode(num: number): string {
  return `IR-${String(Math.max(1, Math.floor(num))).padStart(4, '0')}`
}

/**
 * Atomski dodjeljuje sljedeću slobodnu IR-xxxx oznaku (mora se pozvati unutar transakcije ili samostalno).
 */
export function allocateNextIrCode(conn?: Database.Database): string {
  const db = conn || getKartaDb()
  const run = () => {
    db.prepare("INSERT OR IGNORE INTO map_counters (key, last_value) VALUES ('ir_sequence', 141)").run()
    db.prepare("UPDATE map_counters SET last_value = last_value + 1 WHERE key = 'ir_sequence'").run()
    const row = db.prepare("SELECT last_value FROM map_counters WHERE key = 'ir_sequence'").get() as { last_value: number }
    return formatIrCode(row.last_value)
  }
  if (db.inTransaction) {
    return run()
  }
  return db.transaction(run)()
}

export function syncIrCounterAtLeast(numericVal: number, conn?: Database.Database): void {
  if (!Number.isFinite(numericVal) || numericVal <= 0) return
  const db = conn || getKartaDb()
  db.prepare("INSERT OR IGNORE INTO map_counters (key, last_value) VALUES ('ir_sequence', 141)").run()
  db.prepare(
    "UPDATE map_counters SET last_value = MAX(last_value, ?) WHERE key = 'ir_sequence'"
  ).run(Math.floor(numericVal))
}

export function getKartaNextIrPreview(): string {
  const db = getKartaDb()
  const row = db.prepare("SELECT last_value FROM map_counters WHERE key = 'ir_sequence'").get() as
    | { last_value: number }
    | undefined
  const last = row?.last_value ?? 141
  return formatIrCode(last + 1)
}

export function replaceEntrySurnames(
  conn: Database.Database,
  entryId: number,
  tokens: Array<{ display: string; norm: string }>
): void {
  conn.prepare('DELETE FROM map_entry_surnames WHERE entry_id = ?').run(entryId)
  const stmt = conn.prepare(
    'INSERT OR IGNORE INTO map_entry_surnames (entry_id, surname_display, surname_norm) VALUES (?, ?, ?)'
  )
  for (const t of tokens) {
    if (t.norm && t.display) {
      stmt.run(entryId, t.display, t.norm)
    }
  }
}

export const KARTA_CRITICAL_TABLES = [
  'map_counters',
  'map_researchers',
  'map_research_entries',
  'map_entry_surnames',
  'map_submissions',
  'map_contact_requests',
  'map_action_tokens',
  'map_layers',
  'map_import_batches',
  'map_import_errors',
  'map_geocode_cache',
] as const
