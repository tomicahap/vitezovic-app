#!/usr/bin/env node
/**
 * Migracijska skripta za modul "Karta rodoslovnih istraživanja".
 * Pokretanje: npm run karta:migrate
 */
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'

const PROD_DB_DIR = '/var/data/prv_data/db'
const PROD_KARTA_DIR = '/var/data/prv_data/karta'

function loadDotEnv() {
  const envPath = path.join(process.cwd(), '.env')
  if (!fs.existsSync(envPath)) return
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const t = line.trim()
    if (!t || t.startsWith('#')) continue
    const idx = t.indexOf('=')
    if (idx <= 0) continue
    const key = t.slice(0, idx).trim()
    const val = t.slice(idx + 1).trim().replace(/^["']|["']$/g, '')
    if (!(key in process.env)) process.env[key] = val
  }
}
loadDotEnv()

function resolveDbPath() {
  if (process.env.KARTA_DATABASE_PATH) return process.env.KARTA_DATABASE_PATH
  if (process.env.DB_DIR) return path.join(process.env.DB_DIR, 'karta.db')
  if (process.env.DATABASE_PATH) return path.join(path.dirname(process.env.DATABASE_PATH), 'karta.db')
  if (fs.existsSync(PROD_DB_DIR)) {
    return path.join(PROD_DB_DIR, 'karta.db')
  }
  return path.join(process.cwd(), 'data', 'karta.db')
}

function resolveDataDir() {
  if (process.env.KARTA_DATA_DIR) return process.env.KARTA_DATA_DIR
  if (fs.existsSync(PROD_KARTA_DIR) || (process.platform !== 'win32' && fs.existsSync('/var/data/prv_data'))) {
    return PROD_KARTA_DIR
  }
  return path.join(process.cwd(), 'data', 'karta')
}

const dbPath = resolveDbPath()
const dataDir = resolveDataDir()

fs.mkdirSync(path.dirname(dbPath), { recursive: true })
fs.mkdirSync(path.join(dataDir, 'layers'), { recursive: true })
fs.mkdirSync(path.join(dataDir, 'icons'), { recursive: true })
fs.mkdirSync(path.join(dataDir, 'imports'), { recursive: true })

const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')
db.pragma('busy_timeout = 5000')
db.pragma('synchronous = NORMAL')

db.exec(`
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

const cols = db.pragma('table_info(map_layers)').map((c) => c.name)
if (!cols.includes('needs_geocoding')) {
  db.exec('ALTER TABLE map_layers ADD COLUMN needs_geocoding INTEGER NOT NULL DEFAULT 0')
}
if (!cols.includes('unmappable_json')) {
  db.exec("ALTER TABLE map_layers ADD COLUMN unmappable_json TEXT NOT NULL DEFAULT '[]'")
}
db.pragma('user_version = 1')

const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'map_%' ORDER BY name").all().map((r) => r.name)
console.log(`[karta:migrate] OK -> ${dbPath}`)
console.log(`[karta:migrate] Data dir -> ${dataDir}`)
console.log(`[karta:migrate] Tablice (${tables.length}): ${tables.join(', ')}`)
db.close()
