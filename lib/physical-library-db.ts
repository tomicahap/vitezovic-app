import 'server-only'
import DatabaseConstructor from 'better-sqlite3'
import type Database from 'better-sqlite3'
import { getPhysicalLibraryDbPath } from './db-path'

const SqliteDatabase = (DatabaseConstructor as any).default || DatabaseConstructor

export const PHYSICAL_LIBRARY_SCHEMA_VERSION = 1

const globalForPhysicalLib = globalThis as unknown as {
  __hrdPhysicalLibraryDb?: Database.Database
  __hrdPhysicalLibrarySchemaChecked?: boolean
}

function applyPragmas(conn: Database.Database) {
  try { conn.pragma('journal_mode = WAL') } catch {}
  try { conn.pragma('foreign_keys = ON') } catch {}
  try { conn.pragma('busy_timeout = 5000') } catch {}
  try { conn.pragma('synchronous = NORMAL') } catch {}
  try { conn.pragma('temp_store = MEMORY') } catch {}
  try { conn.pragma('cache_size = -16000') } catch {}
}

export function ensurePhysicalLibrarySchema(conn: Database.Database): void {
  conn.exec(`
    CREATE TABLE IF NOT EXISTS physical_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      broj INTEGER,
      autor TEXT,
      naslov TEXT NOT NULL,
      podnaslov TEXT,
      izdavac TEXT,
      mjesto TEXT,
      godina TEXT,
      isbn TEXT,
      uvez TEXT,
      stranice INTEGER,
      jezik TEXT DEFAULT 'Hrvatski',
      signatura TEXT,
      polica TEXT,
      udk TEXT,
      napomena TEXT,
      cover_url TEXT,
      ai_enriched_fields TEXT,
      ai_enriched_at TEXT,
      ai_enriched_source TEXT,
      source_url TEXT,
      attachments TEXT DEFAULT '[]',
      loan_member_id INTEGER,
      loan_member_name TEXT,
      loan_date TEXT,
      loan_return_date TEXT,
      loan_notes TEXT,
      rights_contacted INTEGER DEFAULT 0,
      rights_contact_date TEXT,
      rights_responded INTEGER DEFAULT 0,
      rights_response_date TEXT,
      rights_consent INTEGER DEFAULT 0,
      rights_attachment TEXT,
      is_scanned INTEGER DEFAULT 0,
      is_digitized INTEGER DEFAULT 0,
      missing_from_collection INTEGER DEFAULT 0,
      missing_location_note TEXT,
      in_digital_library INTEGER DEFAULT 0,
      digital_book_id INTEGER,
      local_book_id TEXT,
      google_file_search_doc_name TEXT,
      digital_synced_at TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS physical_journals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      broj INTEGER,
      naslov TEXT NOT NULL,
      svesci TEXT,
      podrucje TEXT,
      izdavac TEXT,
      issn TEXT,
      napomena TEXT,
      cover_url TEXT,
      ai_enriched_fields TEXT,
      ai_enriched_at TEXT,
      ai_enriched_source TEXT,
      source_url TEXT,
      attachments TEXT DEFAULT '[]',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS external_libraries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      k_kod TEXT,
      naziv TEXT NOT NULL,
      postanski_broj TEXT,
      mjesto TEXT,
      adresa TEXT,
      email_sluzbeni TEXT,
      email_direktni TEXT,
      telefon TEXT,
      odgovorna_osoba TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS library_contact_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      library_id INTEGER NOT NULL,
      contact_date TEXT NOT NULL,
      contact_person_id INTEGER,
      contact_person_name TEXT,
      library_contact_person TEXT,
      notes TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (library_id) REFERENCES external_libraries (id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS physical_library_meta (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `)

  const colsToEnsure: Array<[string, string, string]> = [
    ['physical_books', 'udk', 'TEXT'],
    ['physical_books', 'in_digital_library', 'INTEGER DEFAULT 0'],
    ['physical_books', 'digital_book_id', 'INTEGER'],
    ['physical_books', 'local_book_id', 'TEXT'],
    ['physical_books', 'google_file_search_doc_name', 'TEXT'],
    ['physical_books', 'digital_synced_at', 'TEXT'],
    ['physical_books', 'missing_from_collection', 'INTEGER DEFAULT 0'],
    ['physical_books', 'missing_location_note', 'TEXT'],
    ['physical_books', 'ai_enriched_fields', 'TEXT'],
    ['physical_books', 'ai_enriched_at', 'TEXT'],
    ['physical_books', 'ai_enriched_source', 'TEXT'],
    ['physical_books', 'source_url', 'TEXT'],
    ['physical_journals', 'cover_url', 'TEXT'],
    ['physical_journals', 'ai_enriched_fields', 'TEXT'],
    ['physical_journals', 'ai_enriched_at', 'TEXT'],
    ['physical_journals', 'ai_enriched_source', 'TEXT'],
    ['physical_journals', 'source_url', 'TEXT'],
  ]

  const colCache = new Map<string, Set<string>>()
  const getCols = (table: string): Set<string> => {
    let cached = colCache.get(table)
    if (!cached) {
      const info = conn.pragma(`table_info(${table})`) as Array<{ name: string }>
      cached = new Set(info.map((c) => c.name))
      colCache.set(table, cached)
    }
    return cached
  }

  for (const [table, col, def] of colsToEnsure) {
    const existing = getCols(table)
    if (!existing.has(col)) {
      try {
        conn.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`)
        existing.add(col)
      } catch {}
    }
  }

  const indexes = [
    'CREATE INDEX IF NOT EXISTS idx_physical_books_naslov ON physical_books(naslov)',
    'CREATE INDEX IF NOT EXISTS idx_physical_books_created_at ON physical_books(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_physical_books_in_digital ON physical_books(in_digital_library)',
    'CREATE INDEX IF NOT EXISTS idx_physical_books_digital_id ON physical_books(digital_book_id)',
    'CREATE INDEX IF NOT EXISTS idx_physical_books_signatura ON physical_books(signatura)',
    'CREATE INDEX IF NOT EXISTS idx_physical_books_broj ON physical_books(broj)',
    'CREATE INDEX IF NOT EXISTS idx_library_contact_logs_lib ON library_contact_logs(library_id)',
  ]
  for (const sql of indexes) {
    try { conn.exec(sql) } catch {}
  }

  try {
    conn.pragma(`user_version = ${PHYSICAL_LIBRARY_SCHEMA_VERSION}`)
  } catch {}
}

export function getPhysicalLibraryDb(): Database.Database {
  if (globalForPhysicalLib.__hrdPhysicalLibraryDb) {
    if (!globalForPhysicalLib.__hrdPhysicalLibrarySchemaChecked) {
      ensurePhysicalLibrarySchema(globalForPhysicalLib.__hrdPhysicalLibraryDb)
      globalForPhysicalLib.__hrdPhysicalLibrarySchemaChecked = true
    }
    return globalForPhysicalLib.__hrdPhysicalLibraryDb
  }

  const dbPath = getPhysicalLibraryDbPath()
  const conn: Database.Database = new SqliteDatabase(dbPath)
  applyPragmas(conn)

  const currentVersion = Number(conn.pragma('user_version', { simple: true }) || 0)
  if (currentVersion < PHYSICAL_LIBRARY_SCHEMA_VERSION) {
    ensurePhysicalLibrarySchema(conn)
  } else {
    // Osiguraj da su osnovne tablice prisutne i kod prazne/nove baze
    const hasBooks = (conn.pragma('table_info(physical_books)') as any[]).length > 0
    if (!hasBooks) {
      ensurePhysicalLibrarySchema(conn)
    }
  }

  globalForPhysicalLib.__hrdPhysicalLibraryDb = conn
  globalForPhysicalLib.__hrdPhysicalLibrarySchemaChecked = true
  return conn
}

export function closePhysicalLibraryDb(): void {
  if (globalForPhysicalLib.__hrdPhysicalLibraryDb) {
    try {
      globalForPhysicalLib.__hrdPhysicalLibraryDb.close()
    } catch {}
    globalForPhysicalLib.__hrdPhysicalLibraryDb = undefined
    globalForPhysicalLib.__hrdPhysicalLibrarySchemaChecked = false
  }
}

export function reopenPhysicalLibraryDb(): Database.Database {
  closePhysicalLibraryDb()
  const conn = getPhysicalLibraryDb()
  ensurePhysicalLibrarySchema(conn)
  return conn
}

const ALLOWED_PHYSICAL_BOOK_COLUMNS = new Set([
  'broj',
  'autor',
  'naslov',
  'podnaslov',
  'izdavac',
  'mjesto',
  'godina',
  'isbn',
  'uvez',
  'stranice',
  'jezik',
  'signatura',
  'polica',
  'udk',
  'napomena',
  'cover_url',
  'ai_enriched_fields',
  'ai_enriched_at',
  'ai_enriched_source',
  'source_url',
  'attachments',
  'loan_member_id',
  'loan_member_name',
  'loan_date',
  'loan_return_date',
  'loan_notes',
  'rights_contacted',
  'rights_contact_date',
  'rights_responded',
  'rights_response_date',
  'rights_consent',
  'rights_attachment',
  'is_scanned',
  'is_digitized',
  'missing_from_collection',
  'missing_location_note',
  'in_digital_library',
  'digital_book_id',
  'local_book_id',
  'google_file_search_doc_name',
  'digital_synced_at',
  'created_at',
  'updated_at',
])

const ALLOWED_PHYSICAL_JOURNAL_COLUMNS = new Set([
  'broj',
  'naslov',
  'svesci',
  'podrucje',
  'izdavac',
  'issn',
  'napomena',
  'cover_url',
  'ai_enriched_fields',
  'ai_enriched_at',
  'ai_enriched_source',
  'source_url',
  'attachments',
  'created_at',
  'updated_at',
])

function parsePhysicalRow(it: any) {
  if (!it) return it
  let aiFields: string[] = []
  if (Array.isArray(it.ai_enriched_fields)) {
    aiFields = it.ai_enriched_fields
  } else if (typeof it.ai_enriched_fields === 'string' && it.ai_enriched_fields.trim()) {
    try {
      const parsed = JSON.parse(it.ai_enriched_fields)
      if (Array.isArray(parsed)) aiFields = parsed.map(String)
    } catch {}
  }

  let attachments: any[] = []
  if (Array.isArray(it.attachments)) {
    attachments = it.attachments
  } else if (typeof it.attachments === 'string' && it.attachments.trim()) {
    try {
      const parsed = JSON.parse(it.attachments)
      if (Array.isArray(parsed)) attachments = parsed
    } catch {}
  }

  return {
    ...it,
    attachments,
    ai_enriched_fields: aiFields,
    in_digital_library: Number(it.in_digital_library || 0),
    is_digital: Number(it.in_digital_library || 0),
  }
}

function sanitizeBookWritePayload(d: any): Record<string, any> {
  const clean: Record<string, any> = {}
  for (const [k, v] of Object.entries(d || {})) {
    if (k === 'id' || v === undefined) continue
    if (!ALLOWED_PHYSICAL_BOOK_COLUMNS.has(k)) continue
    clean[k] = v
  }
  if (clean.in_digital_library === undefined && d?.is_digital !== undefined) {
    clean.in_digital_library = d.is_digital ? 1 : 0
  }
  if (clean.in_digital_library !== undefined) {
    clean.in_digital_library = clean.in_digital_library === true || Number(clean.in_digital_library) === 1 ? 1 : 0
  }
  if (clean.attachments !== undefined) {
    clean.attachments = Array.isArray(clean.attachments)
      ? JSON.stringify(clean.attachments)
      : typeof clean.attachments === 'string'
        ? clean.attachments
        : '[]'
  }
  if (Array.isArray(clean.ai_enriched_fields)) {
    clean.ai_enriched_fields = JSON.stringify(clean.ai_enriched_fields)
  }
  return clean
}

function sanitizeJournalWritePayload(d: any): Record<string, any> {
  const clean: Record<string, any> = {}
  for (const [k, v] of Object.entries(d || {})) {
    if (k === 'id' || v === undefined) continue
    if (!ALLOWED_PHYSICAL_JOURNAL_COLUMNS.has(k)) continue
    clean[k] = v
  }
  if (clean.attachments !== undefined) {
    clean.attachments = Array.isArray(clean.attachments)
      ? JSON.stringify(clean.attachments)
      : typeof clean.attachments === 'string'
        ? clean.attachments
        : '[]'
  }
  if (Array.isArray(clean.ai_enriched_fields)) {
    clean.ai_enriched_fields = JSON.stringify(clean.ai_enriched_fields)
  }
  return clean
}

export const PhysicalLibraryDB = {
  getJournal(id: number): any {
    const conn = getPhysicalLibraryDb()
    return parsePhysicalRow(conn.prepare('SELECT * FROM physical_journals WHERE id = ?').get(id))
  },

  getAllJournals(s?: string): any[] {
    const conn = getPhysicalLibraryDb()
    const rows = s
      ? conn
          .prepare('SELECT * FROM physical_journals WHERE naslov LIKE :s OR napomena LIKE :s ORDER BY id DESC')
          .all({ s: `%${s}%` })
      : conn.prepare('SELECT * FROM physical_journals ORDER BY id DESC').all()
    return rows.map(parsePhysicalRow)
  },

  insertJournal(d: any): number {
    const conn = getPhysicalLibraryDb()
    const clean = sanitizeJournalWritePayload({ ...d, attachments: d?.attachments ?? [] })
    const cols = Object.keys(clean)
    const vals = cols.map((c) => `:${c}`)
    return conn
      .prepare(`INSERT INTO physical_journals (${cols.join(',')}) VALUES (${vals.join(',')})`)
      .run(clean).lastInsertRowid as number
  },

  updateJournal(id: number, d: any): void {
    const conn = getPhysicalLibraryDb()
    const clean = sanitizeJournalWritePayload(d)
    const cols = Object.keys(clean)
    if (cols.length === 0) return
    const sets = cols.map((c) => `${c}=:${c}`)
    conn
      .prepare(`UPDATE physical_journals SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=:id`)
      .run({ ...clean, id })
  },

  deleteJournal(id: number): void {
    const conn = getPhysicalLibraryDb()
    conn.prepare('DELETE FROM physical_journals WHERE id = ?').run(id)
  },

  getBook(id: number): any {
    const conn = getPhysicalLibraryDb()
    return parsePhysicalRow(conn.prepare('SELECT * FROM physical_books WHERE id = ?').get(id))
  },

  getBookByDigitalId(digitalBookId: number): any {
    const conn = getPhysicalLibraryDb()
    return parsePhysicalRow(
      conn.prepare('SELECT * FROM physical_books WHERE digital_book_id = ? LIMIT 1').get(digitalBookId)
    )
  },

  getAllBooks(s?: string, l?: boolean): any[] {
    const conn = getPhysicalLibraryDb()
    let sql = 'SELECT * FROM physical_books'
    const w: string[] = []
    const p: Record<string, any> = {}
    if (s) {
      w.push('(naslov LIKE :s OR autor LIKE :s OR napomena LIKE :s)')
      p.s = `%${s}%`
    }
    if (l) {
      w.push('loan_member_name IS NOT NULL AND loan_member_name != ""')
    }
    if (w.length) sql += ' WHERE ' + w.join(' AND ')
    return conn.prepare(sql + ' ORDER BY naslov ASC').all(p).map(parsePhysicalRow)
  },

  insertBook(d: any): number {
    const conn = getPhysicalLibraryDb()
    const clean = sanitizeBookWritePayload({ ...d, attachments: d?.attachments ?? [] })
    const cols = Object.keys(clean)
    const vals = cols.map((c) => `:${c}`)
    return conn
      .prepare(`INSERT INTO physical_books (${cols.join(',')}) VALUES (${vals.join(',')})`)
      .run(clean).lastInsertRowid as number
  },

  updateBook(id: number, d: any): void {
    const conn = getPhysicalLibraryDb()
    const clean = sanitizeBookWritePayload(d)
    const cols = Object.keys(clean)
    if (cols.length === 0) return
    const sets = cols.map((c) => `${c}=:${c}`)
    conn
      .prepare(`UPDATE physical_books SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=:id`)
      .run({ ...clean, id })
  },

  deleteBook(id: number): void {
    const conn = getPhysicalLibraryDb()
    conn.prepare('DELETE FROM physical_books WHERE id = ?').run(id)
  },
}

const ALLOWED_EXTERNAL_LIB_COLS = new Set([
  'k_kod',
  'naziv',
  'postanski_broj',
  'mjesto',
  'adresa',
  'email_sluzbeni',
  'email_direktni',
  'telefon',
  'odgovorna_osoba',
])

const ALLOWED_CONTACT_LOG_COLS = new Set([
  'library_id',
  'contact_date',
  'contact_person_id',
  'contact_person_name',
  'library_contact_person',
  'notes',
])

export const PhysicalExternalLibrariesDB = {
  getAll(): any[] {
    const conn = getPhysicalLibraryDb()
    return conn
      .prepare(`
        SELECT el.*,
               MAX(lcl.contact_date) as last_contact_date,
               COUNT(lcl.id) as contact_count
        FROM external_libraries el
        LEFT JOIN library_contact_logs lcl ON el.id = lcl.library_id
        GROUP BY el.id
        ORDER BY el.naziv ASC
      `)
      .all()
  },

  getById(id: number): any {
    const conn = getPhysicalLibraryDb()
    return conn.prepare('SELECT * FROM external_libraries WHERE id = ?').get(id)
  },

  insert(l: any): number {
    const conn = getPhysicalLibraryDb()
    const clean: Record<string, any> = {}
    for (const [k, v] of Object.entries(l || {})) {
      if (ALLOWED_EXTERNAL_LIB_COLS.has(k) && v !== undefined) clean[k] = v
    }
    const cols = Object.keys(clean)
    const vals = cols.map((v) => `:${v}`)
    return conn
      .prepare(`INSERT INTO external_libraries (${cols.join(',')}) VALUES (${vals.join(',')})`)
      .run(clean).lastInsertRowid as number
  },

  update(id: number, l: any): void {
    const conn = getPhysicalLibraryDb()
    const clean: Record<string, any> = {}
    for (const [k, v] of Object.entries(l || {})) {
      if (ALLOWED_EXTERNAL_LIB_COLS.has(k) && v !== undefined) clean[k] = v
    }
    const cols = Object.keys(clean)
    if (cols.length === 0) return
    const sets = cols.map((v) => `${v}=:${v}`)
    conn
      .prepare(`UPDATE external_libraries SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=:id`)
      .run({ ...clean, id })
  },

  delete(id: number): void {
    const conn = getPhysicalLibraryDb()
    conn.prepare('DELETE FROM external_libraries WHERE id = ?').run(id)
  },

  getContactLogs(libraryId: number): any[] {
    const conn = getPhysicalLibraryDb()
    return conn
      .prepare('SELECT * FROM library_contact_logs WHERE library_id = ? ORDER BY contact_date DESC')
      .all(libraryId)
  },

  insertContactLog(log: any): number {
    const conn = getPhysicalLibraryDb()
    const clean: Record<string, any> = {}
    for (const [k, v] of Object.entries(log || {})) {
      if (ALLOWED_CONTACT_LOG_COLS.has(k) && v !== undefined) clean[k] = v
    }
    const cols = Object.keys(clean)
    const vals = cols.map((v) => `:${v}`)
    return conn
      .prepare(`INSERT INTO library_contact_logs (${cols.join(',')}) VALUES (${vals.join(',')})`)
      .run(clean).lastInsertRowid as number
  },

  deleteContactLog(id: number): void {
    const conn = getPhysicalLibraryDb()
    conn.prepare('DELETE FROM library_contact_logs WHERE id = ?').run(id)
  },
}
