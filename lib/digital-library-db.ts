import 'server-only'
import DatabaseConstructor from 'better-sqlite3'
import type Database from 'better-sqlite3'
import { getDigitalLibraryDbPath } from './db-path'

const SqliteDatabase = (DatabaseConstructor as any).default || DatabaseConstructor

export const DIGITAL_LIBRARY_SCHEMA_VERSION = 1

const globalForDigitalLib = globalThis as unknown as {
  __hrdDigitalLibraryDb?: Database.Database
  __hrdDigitalLibrarySchemaChecked?: boolean
}

function applyPragmas(conn: Database.Database) {
  try { conn.pragma('journal_mode = WAL') } catch {}
  try { conn.pragma('foreign_keys = ON') } catch {}
  try { conn.pragma('busy_timeout = 5000') } catch {}
  try { conn.pragma('synchronous = NORMAL') } catch {}
  try { conn.pragma('temp_store = MEMORY') } catch {}
  try { conn.pragma('cache_size = -16000') } catch {}
}

export function ensureDigitalLibrarySchema(conn: Database.Database): void {
  conn.exec(`
    CREATE TABLE IF NOT EXISTS digital_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      physical_book_id INTEGER,
      broj INTEGER,
      autor TEXT,
      naslov TEXT NOT NULL,
      podnaslov TEXT,
      izdavac TEXT,
      mjesto TEXT,
      godina TEXT,
      isbn TEXT,
      stranice INTEGER,
      jezik TEXT DEFAULT 'Hrvatski',
      signatura TEXT,
      udk TEXT,
      napomena TEXT,
      cover_url TEXT,
      source_url TEXT,
      attachments TEXT DEFAULT '[]',
      local_book_id TEXT,
      google_file_search_doc_name TEXT,
      digital_page_count INTEGER,
      digital_metadata TEXT,
      is_scanned INTEGER DEFAULT 1,
      is_digitized INTEGER DEFAULT 1,
      in_ai_index INTEGER DEFAULT 1,
      ai_book_code TEXT DEFAULT '',
      ai_enriched_fields TEXT,
      ai_enriched_at TEXT,
      ai_enriched_source TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS digital_book_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL,
      pdf_page INTEGER NOT NULL,
      printed_page_label TEXT DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (book_id) REFERENCES digital_books(id) ON DELETE CASCADE,
      UNIQUE(book_id, pdf_page)
    );

    CREATE VIRTUAL TABLE IF NOT EXISTS digital_book_pages_fts USING fts5(
      content,
      printed_page_label,
      content='digital_book_pages',
      content_rowid='id',
      tokenize='unicode61 remove_diacritics 2'
    );

    CREATE TRIGGER IF NOT EXISTS digital_book_pages_ai AFTER INSERT ON digital_book_pages BEGIN
      INSERT INTO digital_book_pages_fts(rowid, content, printed_page_label)
      VALUES (new.id, new.content, new.printed_page_label);
    END;

    CREATE TRIGGER IF NOT EXISTS digital_book_pages_ad AFTER DELETE ON digital_book_pages BEGIN
      INSERT INTO digital_book_pages_fts(digital_book_pages_fts, rowid, content, printed_page_label)
      VALUES ('delete', old.id, old.content, old.printed_page_label);
    END;

    CREATE TRIGGER IF NOT EXISTS digital_book_pages_au AFTER UPDATE ON digital_book_pages BEGIN
      INSERT INTO digital_book_pages_fts(digital_book_pages_fts, rowid, content, printed_page_label)
      VALUES ('delete', old.id, old.content, old.printed_page_label);
      INSERT INTO digital_book_pages_fts(rowid, content, printed_page_label)
      VALUES (new.id, new.content, new.printed_page_label);
    END;

    CREATE TABLE IF NOT EXISTS digital_library_search_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_email TEXT,
      user_role TEXT DEFAULT 'member',
      query TEXT NOT NULL,
      google_doc_name TEXT,
      filtered_book_title TEXT,
      sources_count INTEGER DEFAULT 0,
      took_ms INTEGER DEFAULT 0,
      model_used TEXT,
      answer_preview TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS digital_library_presence (
      session_key TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_email TEXT,
      user_role TEXT DEFAULT 'member',
      status TEXT DEFAULT 'browsing',
      current_query TEXT,
      last_query TEXT,
      connected_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS digital_library_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `)

  const colsToEnsure: Array<[string, string, string]> = [
    ['digital_books', 'physical_book_id', 'INTEGER'],
    ['digital_books', 'udk', 'TEXT'],
    ['digital_books', 'digital_metadata', 'TEXT'],
    ['digital_books', 'digital_page_count', 'INTEGER'],
    ['digital_books', 'local_book_id', 'TEXT'],
    ['digital_books', 'google_file_search_doc_name', 'TEXT'],
    ['digital_books', 'in_ai_index', 'INTEGER DEFAULT 1'],
    ['digital_books', 'ai_book_code', "TEXT DEFAULT ''"],
    ['digital_books', 'ai_enriched_fields', 'TEXT'],
    ['digital_books', 'ai_enriched_at', 'TEXT'],
    ['digital_books', 'ai_enriched_source', 'TEXT'],
    ['digital_books', 'source_url', 'TEXT'],
  ]

  const existingCols = new Set(
    (conn.pragma('table_info(digital_books)') as Array<{ name: string }>).map((c) => c.name)
  )
  for (const [table, col, def] of colsToEnsure) {
    if (table === 'digital_books' && !existingCols.has(col)) {
      try {
        conn.exec(`ALTER TABLE digital_books ADD COLUMN ${col} ${def}`)
        existingCols.add(col)
      } catch {}
    }
  }

  const indexes = [
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_digital_books_physical_book_id ON digital_books(physical_book_id) WHERE physical_book_id IS NOT NULL',
    'CREATE INDEX IF NOT EXISTS idx_digital_books_local_book_id ON digital_books(local_book_id)',
    'CREATE INDEX IF NOT EXISTS idx_digital_books_gfs_doc ON digital_books(google_file_search_doc_name)',
    'CREATE INDEX IF NOT EXISTS idx_digital_books_naslov ON digital_books(naslov)',
    'CREATE INDEX IF NOT EXISTS idx_digital_book_pages_book_id ON digital_book_pages(book_id)',
    'CREATE INDEX IF NOT EXISTS idx_digital_book_pages_book_pdf ON digital_book_pages(book_id, pdf_page)',
    'CREATE INDEX IF NOT EXISTS idx_dl_search_history_created ON digital_library_search_history(created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_dl_search_history_user ON digital_library_search_history(user_id)',
    'CREATE INDEX IF NOT EXISTS idx_dl_presence_last_seen ON digital_library_presence(last_seen_at DESC)',
  ]
  for (const sql of indexes) {
    try { conn.exec(sql) } catch {}
  }

  try {
    conn.pragma(`user_version = ${DIGITAL_LIBRARY_SCHEMA_VERSION}`)
  } catch {}
}

export function getDigitalLibraryDb(): Database.Database {
  if (globalForDigitalLib.__hrdDigitalLibraryDb) {
    if (!globalForDigitalLib.__hrdDigitalLibrarySchemaChecked) {
      ensureDigitalLibrarySchema(globalForDigitalLib.__hrdDigitalLibraryDb)
      globalForDigitalLib.__hrdDigitalLibrarySchemaChecked = true
    }
    return globalForDigitalLib.__hrdDigitalLibraryDb
  }

  const dbPath = getDigitalLibraryDbPath()
  const conn: Database.Database = new SqliteDatabase(dbPath)
  applyPragmas(conn)

  const currentVersion = Number(conn.pragma('user_version', { simple: true }) || 0)
  if (currentVersion < DIGITAL_LIBRARY_SCHEMA_VERSION) {
    ensureDigitalLibrarySchema(conn)
  } else {
    const hasBooks = (conn.pragma('table_info(digital_books)') as any[]).length > 0
    if (!hasBooks) {
      ensureDigitalLibrarySchema(conn)
    }
  }

  globalForDigitalLib.__hrdDigitalLibraryDb = conn
  globalForDigitalLib.__hrdDigitalLibrarySchemaChecked = true
  return conn
}

export function closeDigitalLibraryDb(): void {
  if (globalForDigitalLib.__hrdDigitalLibraryDb) {
    try {
      globalForDigitalLib.__hrdDigitalLibraryDb.close()
    } catch {}
    globalForDigitalLib.__hrdDigitalLibraryDb = undefined
    globalForDigitalLib.__hrdDigitalLibrarySchemaChecked = false
  }
}

export function reopenDigitalLibraryDb(): Database.Database {
  closeDigitalLibraryDb()
  const conn = getDigitalLibraryDb()
  ensureDigitalLibrarySchema(conn)
  return conn
}

const ALLOWED_DIGITAL_BOOK_COLUMNS = new Set([
  'physical_book_id',
  'broj',
  'autor',
  'naslov',
  'podnaslov',
  'izdavac',
  'mjesto',
  'godina',
  'isbn',
  'stranice',
  'jezik',
  'signatura',
  'udk',
  'napomena',
  'cover_url',
  'source_url',
  'attachments',
  'local_book_id',
  'google_file_search_doc_name',
  'digital_page_count',
  'digital_metadata',
  'is_scanned',
  'is_digitized',
  'in_ai_index',
  'ai_book_code',
  'ai_enriched_fields',
  'ai_enriched_at',
  'ai_enriched_source',
  'created_at',
  'updated_at',
])

function parseDigitalBookRow(it: any) {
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

  let digitalMetadata: Record<string, any> | null = null
  if (it.digital_metadata && typeof it.digital_metadata === 'object') {
    digitalMetadata = it.digital_metadata
  } else if (typeof it.digital_metadata === 'string' && it.digital_metadata.trim()) {
    try {
      const parsed = JSON.parse(it.digital_metadata)
      if (parsed && typeof parsed === 'object') digitalMetadata = parsed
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
    digital_metadata: digitalMetadata,
    indexed_pages_count: Number(it.indexed_pages_count ?? digitalMetadata?.indexed_pages_count ?? 0),
    is_digital: 1,
    is_digital_only: it.physical_book_id ? 0 : 1,
  }
}

function sanitizeDigitalBookPayload(d: any): Record<string, any> {
  const clean: Record<string, any> = {}
  for (const [k, v] of Object.entries(d || {})) {
    if (k === 'id' || v === undefined) continue
    if (!ALLOWED_DIGITAL_BOOK_COLUMNS.has(k)) continue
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
  if (clean.digital_metadata !== undefined && clean.digital_metadata !== null && typeof clean.digital_metadata === 'object') {
    clean.digital_metadata = JSON.stringify(clean.digital_metadata)
  }
  return clean
}

function parsePositivePageNumber(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.trunc(val) : 0
  }
  if (typeof val === 'string') {
    const cleaned = val.replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2')
    const match = cleaned.match(/\d+/)
    if (!match) return 0
    const parsed = Number.parseInt(match[0], 10)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
  }
  return 0
}

function parseBookDigitalMetadata(row: any): Record<string, any> | null {
  const raw = row?.digital_metadata
  if (!raw) return null
  if (typeof raw === 'object' && !Array.isArray(raw)) return raw
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {}
  }
  return null
}

function resolveBookScannedPageCount(row: any): number {
  const candidates: number[] = [
    parsePositivePageNumber(row?.digital_page_count),
    parsePositivePageNumber(row?.stranice),
  ]

  const meta = parseBookDigitalMetadata(row)
  if (meta) {
    const sources: Array<Record<string, any>> = [meta]
    if (meta.google_custom_metadata && typeof meta.google_custom_metadata === 'object') {
      sources.push(meta.google_custom_metadata)
    }
    const keys = [
      'source_pages',
      'sourcePages',
      'original_pages',
      'originalPages',
      'izvorne_stranice',
      'pdf_page_count',
      'pdfPageCount',
      'pdf_pages',
      'scanned_pages',
      'scannedPages',
      'total_pages',
      'totalPages',
      'page_count',
      'pageCount',
      'pages_count',
      'pagesCount',
      'pages',
      'num_pages',
      'numPages',
      'broj_stranica',
      'stranice',
    ]
    for (const src of sources) {
      for (const k of keys) {
        candidates.push(parsePositivePageNumber(src[k]))
      }
      for (const [k, v] of Object.entries(src)) {
        if (/(page|stran)/i.test(k) && !/ocr/i.test(k)) {
          candidates.push(parsePositivePageNumber(v))
        }
      }
    }
  }

  return candidates.reduce((max, cur) => (cur > max ? cur : max), 0)
}

function resolveBookOcrPageCount(row: any): number {
  const meta = parseBookDigitalMetadata(row)
  if (!meta) return 0
  const candidates: number[] = []
  const sources: Array<Record<string, any>> = [meta]
  if (meta.google_custom_metadata && typeof meta.google_custom_metadata === 'object') {
    sources.push(meta.google_custom_metadata)
  }
  const keys = [
    'ocr_pages',
    'ocrPages',
    'ocr_page_count',
    'ocrPageCount',
    'ocr_stranice',
    'indexed_pages',
    'indexed_pages_count',
    'processed_pages',
  ]
  for (const src of sources) {
    for (const k of keys) {
      candidates.push(parsePositivePageNumber(src[k]))
    }
  }
  return candidates.reduce((max, cur) => (cur > max ? cur : max), 0)
}

export const DigitalLibraryDB = {
  getBook(id: number): any {
    const conn = getDigitalLibraryDb()
    const row = conn
      .prepare(`
        SELECT b.*,
               (SELECT COUNT(*) FROM digital_book_pages p WHERE p.book_id = b.id) AS indexed_pages_count
        FROM digital_books b
        WHERE b.id = ?
      `)
      .get(id)
    return parseDigitalBookRow(row)
  },

  getBookByPhysicalId(physicalBookId: number): any {
    const conn = getDigitalLibraryDb()
    const row = conn
      .prepare(`
        SELECT b.*,
               (SELECT COUNT(*) FROM digital_book_pages p WHERE p.book_id = b.id) AS indexed_pages_count
        FROM digital_books b
        WHERE b.physical_book_id = ?
        LIMIT 1
      `)
      .get(physicalBookId)
    return parseDigitalBookRow(row)
  },

  getAllBooks(s?: string): any[] {
    const conn = getDigitalLibraryDb()
    const sqlBase = `
      SELECT b.*,
             COALESCE(pc.cnt, 0) AS indexed_pages_count
      FROM digital_books b
      LEFT JOIN (
        SELECT book_id, COUNT(*) AS cnt
        FROM digital_book_pages
        GROUP BY book_id
      ) pc ON pc.book_id = b.id
    `
    if (s) {
      const rows = conn
        .prepare(`${sqlBase} WHERE b.naslov LIKE :s OR b.autor LIKE :s OR b.napomena LIKE :s ORDER BY b.naslov COLLATE NOCASE ASC, b.id ASC`)
        .all({ s: `%${s}%` })
      return rows.map(parseDigitalBookRow)
    }
    const rows = conn
      .prepare(`${sqlBase} ORDER BY b.naslov COLLATE NOCASE ASC, b.id ASC`)
      .all()
    return rows.map(parseDigitalBookRow)
  },

  insertBook(d: any): number {
    const conn = getDigitalLibraryDb()
    const clean = sanitizeDigitalBookPayload({
      ...d,
      attachments: d?.attachments ?? [],
      is_scanned: d?.is_scanned ?? 1,
      is_digitized: d?.is_digitized ?? 1,
      in_ai_index: d?.in_ai_index ?? 1,
    })
    const cols = Object.keys(clean)
    const vals = cols.map((c) => `:${c}`)
    return conn
      .prepare(`INSERT INTO digital_books (${cols.join(',')}) VALUES (${vals.join(',')})`)
      .run(clean).lastInsertRowid as number
  },

  updateBook(id: number, d: any): void {
    const conn = getDigitalLibraryDb()
    const clean = sanitizeDigitalBookPayload(d)
    const cols = Object.keys(clean)
    if (cols.length === 0) return
    const sets = cols.map((c) => `${c}=:${c}`)
    conn
      .prepare(`UPDATE digital_books SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=:id`)
      .run({ ...clean, id })
  },

  deleteBook(id: number): void {
    const conn = getDigitalLibraryDb()
    try { conn.prepare('DELETE FROM digital_book_pages WHERE book_id = ?').run(id) } catch {}
    conn.prepare('DELETE FROM digital_books WHERE id = ?').run(id)
  },

  findBookBySyncKeys(keys: {
    physicalBookId?: number | null
    localBookId?: string | null
    googleDocName?: string | null
    signature?: string | null
    inventoryBroj?: number | null
    title?: string | null
  }): { book: any; matchedBy: string | null } {
    const conn = getDigitalLibraryDb()

    if (keys.physicalBookId && keys.physicalBookId > 0) {
      const row = conn
        .prepare('SELECT * FROM digital_books WHERE physical_book_id = ? LIMIT 1')
        .get(keys.physicalBookId)
      if (row) return { book: parseDigitalBookRow(row), matchedBy: 'physical_book_id' }
    }

    if (keys.localBookId) {
      const row = conn
        .prepare('SELECT * FROM digital_books WHERE local_book_id = ? LIMIT 1')
        .get(keys.localBookId)
      if (row) return { book: parseDigitalBookRow(row), matchedBy: 'local_book_id' }
    }

    if (keys.googleDocName) {
      const row = conn
        .prepare('SELECT * FROM digital_books WHERE google_file_search_doc_name = ? LIMIT 1')
        .get(keys.googleDocName)
      if (row) return { book: parseDigitalBookRow(row), matchedBy: 'google_file_search_doc_name' }
    }

    if (keys.signature) {
      const row = conn
        .prepare(
          "SELECT * FROM digital_books WHERE LOWER(TRIM(COALESCE(signatura, ''))) = LOWER(TRIM(?)) AND TRIM(COALESCE(signatura, '')) != '' LIMIT 1"
        )
        .get(keys.signature)
      if (row) return { book: parseDigitalBookRow(row), matchedBy: 'signature' }
    }

    if (keys.inventoryBroj !== null && keys.inventoryBroj !== undefined && keys.inventoryBroj > 0) {
      const row = conn
        .prepare('SELECT * FROM digital_books WHERE broj = ? LIMIT 1')
        .get(keys.inventoryBroj)
      if (row) return { book: parseDigitalBookRow(row), matchedBy: 'inventory_number' }
    }

    if (keys.title) {
      const row = conn
        .prepare(
          "SELECT * FROM digital_books WHERE LOWER(TRIM(naslov)) = LOWER(TRIM(?)) AND TRIM(naslov) != '' LIMIT 1"
        )
        .get(keys.title)
      if (row) return { book: parseDigitalBookRow(row), matchedBy: 'title' }
    }

    return { book: null, matchedBy: null }
  },
}

export interface ScannerLibraryStatsOverride {
  totalSourcePages: number
  totalOcrPages: number
  totalBooks?: number | null
  source?: string | null
  updatedAt?: string | null
}

export const DigitalLibraryTelemetryDB = {
  getScannerStatsOverride(): ScannerLibraryStatsOverride | null {
    try {
      const conn = getDigitalLibraryDb()
      const row = conn
        .prepare("SELECT value FROM digital_library_settings WHERE key = 'scanner_stats_override' LIMIT 1")
        .get() as { value?: string | null } | undefined
      const raw = row?.value
      if (!raw || !String(raw).trim()) {
        return {
          totalSourcePages: 29910,
          totalOcrPages: 29304,
          source: 'scanner_baseline',
          updatedAt: null,
        }
      }
      const parsed = JSON.parse(String(raw))
      const totalSourcePages = parsePositivePageNumber(parsed?.totalSourcePages)
      const totalOcrPages = parsePositivePageNumber(parsed?.totalOcrPages)
      return {
        totalSourcePages,
        totalOcrPages,
        totalBooks:
          parsed?.totalBooks !== undefined && parsed?.totalBooks !== null
            ? Number(parsed.totalBooks)
            : null,
        source: parsed?.source ? String(parsed.source) : null,
        updatedAt: parsed?.updatedAt ? String(parsed.updatedAt) : null,
      }
    } catch {
      return {
        totalSourcePages: 29910,
        totalOcrPages: 29304,
        source: 'scanner_baseline',
        updatedAt: null,
      }
    }
  },

  setScannerStatsOverride(patch: {
    totalSourcePages?: number | null
    totalOcrPages?: number | null
    totalBooks?: number | null
    source?: string | null
  }): ScannerLibraryStatsOverride {
    const conn = getDigitalLibraryDb()
    const prev = this.getScannerStatsOverride() || {
      totalSourcePages: 29910,
      totalOcrPages: 29304,
    }
    const next: ScannerLibraryStatsOverride = {
      totalSourcePages:
        patch.totalSourcePages !== undefined && patch.totalSourcePages !== null
          ? Math.max(0, Math.trunc(Number(patch.totalSourcePages) || 0))
          : prev.totalSourcePages,
      totalOcrPages:
        patch.totalOcrPages !== undefined && patch.totalOcrPages !== null
          ? Math.max(0, Math.trunc(Number(patch.totalOcrPages) || 0))
          : prev.totalOcrPages,
      totalBooks:
        patch.totalBooks !== undefined ? patch.totalBooks : (prev.totalBooks ?? null),
      source: patch.source || 'manual_or_sync',
      updatedAt: new Date().toISOString(),
    }
    const serialized = JSON.stringify(next)
    conn
      .prepare(
        `INSERT INTO digital_library_settings (key, value, updated_at)
         VALUES ('scanner_stats_override', ?, CURRENT_TIMESTAMP)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`
      )
      .run(serialized)
    return next
  },

  getPublicLibraryStats(): {
    totalBooks: number
    totalScannedPages: number
    totalSourcePages: number
    totalOcrPages: number
    catalogScannedPages: number
    booksWithPageCount: number
    booksMissingPageCount: number
    indexedPagesCount: number
  } {
    try {
      const conn = getDigitalLibraryDb()
      const rows = conn
        .prepare(
          `SELECT id, stranice, digital_page_count, google_file_search_doc_name, digital_metadata
           FROM digital_books`
        )
        .all() as any[]

      const indexedPagesRow = conn
        .prepare('SELECT COUNT(*) AS c FROM digital_book_pages')
        .get() as { c?: number } | undefined
      const indexedPagesCount = Number(indexedPagesRow?.c || 0)

      let catalogScannedPages = 0
      let catalogOcrPages = 0
      let booksWithPageCount = 0
      let booksMissingPageCount = 0

      for (const row of rows) {
        const pages = resolveBookScannedPageCount(row)
        const ocr = resolveBookOcrPageCount(row)
        if (pages > 0) {
          catalogScannedPages += pages
          booksWithPageCount += 1
        } else {
          booksMissingPageCount += 1
        }
        if (ocr > 0) {
          catalogOcrPages += ocr
        }
      }

      const scannerOverride = this.getScannerStatsOverride()
      const totalSourcePages = Math.max(
        catalogScannedPages,
        scannerOverride?.totalSourcePages || 0
      )
      const totalOcrPages = Math.max(
        catalogOcrPages,
        indexedPagesCount,
        scannerOverride?.totalOcrPages || 0
      )
      const totalScannedPages = Math.max(totalSourcePages, totalOcrPages)

      return {
        totalBooks: rows.length,
        totalScannedPages,
        totalSourcePages,
        totalOcrPages,
        catalogScannedPages,
        booksWithPageCount,
        booksMissingPageCount,
        indexedPagesCount,
      }
    } catch {
      return {
        totalBooks: 0,
        totalScannedPages: 29910,
        totalSourcePages: 29910,
        totalOcrPages: 29304,
        catalogScannedPages: 0,
        booksWithPageCount: 0,
        booksMissingPageCount: 0,
        indexedPagesCount: 0,
      }
    }
  },

  insertSearchHistory(entry: {
    userId: string
    userName: string
    userEmail?: string | null
    userRole?: string
    query: string
    googleDocName?: string | null
    filteredBookTitle?: string | null
    sourcesCount?: number
    tookMs?: number
    modelUsed?: string | null
    answerPreview?: string | null
  }) {
    try {
      const conn = getDigitalLibraryDb()
      const res = conn
        .prepare(
          `INSERT INTO digital_library_search_history (
             user_id, user_name, user_email, user_role, query,
             google_doc_name, filtered_book_title, sources_count, took_ms, model_used, answer_preview, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          String(entry.userId || 'unknown'),
          String(entry.userName || 'Korisnik'),
          entry.userEmail ? String(entry.userEmail) : null,
          String(entry.userRole || 'member'),
          String(entry.query || '').trim(),
          entry.googleDocName || null,
          entry.filteredBookTitle || null,
          Number(entry.sourcesCount || 0),
          Number(entry.tookMs || 0),
          entry.modelUsed || null,
          entry.answerPreview ? String(entry.answerPreview).slice(0, 600) : null,
          new Date().toISOString()
        )
      return Number(res.lastInsertRowid || 0)
    } catch (e) {
      console.error('[DigitalLibraryTelemetryDB] insertSearchHistory error:', e)
      return 0
    }
  },

  listSearchHistory(options?: { limit?: number; search?: string }) {
    try {
      const conn = getDigitalLibraryDb()
      const limit = Math.min(Math.max(Number(options?.limit || 100), 1), 500)
      const q = (options?.search || '').trim()
      if (q) {
        const pattern = `%${q}%`
        return conn
          .prepare(
            `SELECT * FROM digital_library_search_history
             WHERE query LIKE ? OR user_name LIKE ? OR user_email LIKE ? OR COALESCE(filtered_book_title, '') LIKE ?
             ORDER BY datetime(created_at) DESC, id DESC
             LIMIT ?`
          )
          .all(pattern, pattern, pattern, pattern, limit) as any[]
      }
      return conn
        .prepare(
          `SELECT * FROM digital_library_search_history
           ORDER BY datetime(created_at) DESC, id DESC
           LIMIT ?`
        )
        .all(limit) as any[]
    } catch (e) {
      console.error('[DigitalLibraryTelemetryDB] listSearchHistory error:', e)
      return []
    }
  },

  getSearchStats() {
    try {
      const conn = getDigitalLibraryDb()
      const todayPrefix = new Date().toISOString().slice(0, 10)
      const totals = conn
        .prepare(
          `SELECT
             COUNT(*) AS totalSearches,
             COUNT(DISTINCT COALESCE(NULLIF(TRIM(user_email), ''), user_id)) AS uniqueSearchers
           FROM digital_library_search_history`
        )
        .get() as any
      const todayRow = conn
        .prepare(
          `SELECT COUNT(*) AS searchesToday
           FROM digital_library_search_history
           WHERE created_at LIKE ?`
        )
        .get(`${todayPrefix}%`) as any
      return {
        totalSearches: Number(totals?.totalSearches || 0),
        uniqueSearchers: Number(totals?.uniqueSearchers || 0),
        searchesToday: Number(todayRow?.searchesToday || 0),
      }
    } catch {
      return { totalSearches: 0, uniqueSearchers: 0, searchesToday: 0 }
    }
  },

  upsertPresence(data: {
    sessionKey: string
    userId: string
    userName: string
    userEmail?: string | null
    userRole?: string
    status?: 'browsing' | 'searching'
    currentQuery?: string | null
    lastQuery?: string | null
  }) {
    const key = String(data.sessionKey || '').trim().slice(0, 120)
    if (!key) return
    const now = new Date().toISOString()
    try {
      const conn = getDigitalLibraryDb()
      const existing = conn
        .prepare('SELECT session_key, connected_at, last_query FROM digital_library_presence WHERE session_key = ?')
        .get(key) as any
      const status = data.status === 'searching' ? 'searching' : 'browsing'
      const currentQuery =
        data.currentQuery !== undefined ? data.currentQuery : status === 'browsing' ? null : null
      const lastQuery =
        data.lastQuery !== undefined && data.lastQuery !== null
          ? data.lastQuery
          : existing?.last_query || null

      if (existing) {
        conn
          .prepare(
            `UPDATE digital_library_presence
             SET user_id = ?, user_name = ?, user_email = ?, user_role = ?,
                 status = ?, current_query = ?, last_query = ?, last_seen_at = ?
             WHERE session_key = ?`
          )
          .run(
            String(data.userId || 'unknown'),
            String(data.userName || 'Korisnik'),
            data.userEmail ? String(data.userEmail) : null,
            String(data.userRole || 'member'),
            status,
            currentQuery,
            lastQuery,
            now,
            key
          )
      } else {
        conn
          .prepare(
            `INSERT INTO digital_library_presence (
               session_key, user_id, user_name, user_email, user_role,
               status, current_query, last_query, connected_at, last_seen_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            key,
            String(data.userId || 'unknown'),
            String(data.userName || 'Korisnik'),
            data.userEmail ? String(data.userEmail) : null,
            String(data.userRole || 'member'),
            status,
            currentQuery,
            lastQuery,
            now,
            now
          )
      }

      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      conn.prepare('DELETE FROM digital_library_presence WHERE last_seen_at < ?').run(dayAgo)
    } catch (e) {
      console.error('[DigitalLibraryTelemetryDB] upsertPresence error:', e)
    }
  },

  removePresence(sessionKey: string) {
    const key = String(sessionKey || '').trim()
    if (!key) return
    try {
      const conn = getDigitalLibraryDb()
      conn.prepare('DELETE FROM digital_library_presence WHERE session_key = ?').run(key)
    } catch {}
  },

  listActivePresence(withinSeconds = 75) {
    try {
      const conn = getDigitalLibraryDb()
      const cutoff = new Date(Date.now() - withinSeconds * 1000).toISOString()
      return conn
        .prepare(
          `SELECT * FROM digital_library_presence
           WHERE last_seen_at >= ?
           ORDER BY CASE WHEN status = 'searching' THEN 0 ELSE 1 END, last_seen_at DESC`
        )
        .all(cutoff) as any[]
    } catch (e) {
      console.error('[DigitalLibraryTelemetryDB] listActivePresence error:', e)
      return []
    }
  },
}

const FTS_CROATIAN_STOP_WORDS = new Set([
  'gdje', 'se', 'spominje', 'spominju', 'prezime', 'prezimena', 'ime', 'imena',
  'u', 'o', 'za', 'je', 'su', 'koje', 'koji', 'koja', 'knjige', 'knjiga', 'knjizi',
  'ima', 'li', 'tko', 'sto', 'šta', 'sta', 'na', 'iz', 'od', 'do', 'po', 'sa', 's',
  'ili', 'da', 'ne', 'te', 'kao', 'sve', 'mi', 'recite', 'pronadi', 'pronađi',
  'trazi', 'traži', 'podatak', 'podatke', 'mjesto', 'mjestu',
])

function buildFtsTokenExpr(rawToken: string): string | null {
  const clean = rawToken.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
  if (clean.length < 2) return null

  const variants = new Set<string>([clean])
  if (clean.includes('đ')) {
    variants.add(clean.replace(/đ/g, 'd'))
    variants.add(clean.replace(/đ/g, 'dj'))
  }
  if (clean.includes('dj')) {
    variants.add(clean.replace(/dj/g, 'đ'))
  }

  const terms = Array.from(variants).map((v) => `"${v}"*`)
  return terms.length > 1 ? `(${terms.join(' OR ')})` : terms[0]
}

function extractFtsTerms(rawQuery: string): string[] {
  const matches = String(rawQuery || '').match(/[\p{L}\p{N}]+/gu) || []
  const lowered = matches.map((t) => t.toLowerCase()).filter((t) => t.length >= 2)
  const filtered = lowered.filter((t) => !FTS_CROATIAN_STOP_WORDS.has(t))
  const chosen = filtered.length > 0 ? filtered : lowered
  const unique = Array.from(new Set(chosen)).slice(0, 8)
  return unique
    .map((t) => buildFtsTokenExpr(t))
    .filter((expr): expr is string => Boolean(expr))
}

export interface DigitalBookPageInput {
  pdf_page: number
  printed_page_label: string
  content: string
}

export interface DigitalBookPageHit {
  pageId: number
  bookId: number
  pdfPage: number
  printedPageLabel: string
  snippet: string
  rank: number
}

export const DigitalBookPagesDB = {
  replaceBookPages(
    bookId: number,
    pages: DigitalBookPageInput[]
  ): { savedPages: number; nonEmptyPages: number } {
    const conn = getDigitalLibraryDb()
    const deduped = new Map<number, DigitalBookPageInput>()
    for (const p of pages) {
      const pdfPage = Math.trunc(Number(p.pdf_page))
      if (!Number.isFinite(pdfPage) || pdfPage < 1) continue
      deduped.set(pdfPage, {
        pdf_page: pdfPage,
        printed_page_label: String(p.printed_page_label ?? '').trim(),
        content: String(p.content ?? '').trim(),
      })
    }

    const sorted = Array.from(deduped.values()).sort((a, b) => a.pdf_page - b.pdf_page)
    let nonEmptyPages = 0

    const tx = conn.transaction((targetBookId: number, rows: DigitalBookPageInput[]) => {
      conn.prepare('DELETE FROM digital_book_pages WHERE book_id = ?').run(targetBookId)
      const insertStmt = conn.prepare(`
        INSERT INTO digital_book_pages (book_id, pdf_page, printed_page_label, content, updated_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      `)
      for (const row of rows) {
        if (row.content.length > 0) nonEmptyPages += 1
        insertStmt.run(targetBookId, row.pdf_page, row.printed_page_label, row.content)
      }
    })

    tx(bookId, sorted)
    return { savedPages: sorted.length, nonEmptyPages }
  },

  listPagesForBook(
    bookId: number,
    options?: { search?: string; limit?: number; offset?: number }
  ): { pages: Array<{ id: number; book_id: number; pdf_page: number; printed_page_label: string; content: string; updated_at: string }>; total: number } {
    const conn = getDigitalLibraryDb()
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 50), 1), 300)
    const offset = Math.max(Math.trunc(options?.offset ?? 0), 0)
    const q = (options?.search || '').trim()

    if (q) {
      const pattern = `%${q}%`
      const pages = conn
        .prepare(
          `SELECT id, book_id, pdf_page, printed_page_label, content, updated_at
           FROM digital_book_pages
           WHERE book_id = ?
             AND (content LIKE ? OR printed_page_label LIKE ? OR CAST(pdf_page AS TEXT) = ?)
           ORDER BY pdf_page ASC
           LIMIT ? OFFSET ?`
        )
        .all(bookId, pattern, pattern, q, limit, offset) as any[]
      const countRow = conn
        .prepare(
          `SELECT COUNT(*) AS c
           FROM digital_book_pages
           WHERE book_id = ?
             AND (content LIKE ? OR printed_page_label LIKE ? OR CAST(pdf_page AS TEXT) = ?)`
        )
        .get(bookId, pattern, pattern, q) as { c?: number } | undefined
      return { pages, total: Number(countRow?.c || 0) }
    }

    const pages = conn
      .prepare(
        `SELECT id, book_id, pdf_page, printed_page_label, content, updated_at
         FROM digital_book_pages
         WHERE book_id = ?
         ORDER BY pdf_page ASC
         LIMIT ? OFFSET ?`
      )
      .all(bookId, limit, offset) as any[]
    const countRow = conn
      .prepare('SELECT COUNT(*) AS c FROM digital_book_pages WHERE book_id = ?')
      .get(bookId) as { c?: number } | undefined
    return { pages, total: Number(countRow?.c || 0) }
  },

  upsertSinglePage(
    bookId: number,
    page: { pdf_page: number; printed_page_label?: string; content?: string }
  ): void {
    const conn = getDigitalLibraryDb()
    const pdfPage = Math.trunc(Number(page.pdf_page))
    if (!Number.isFinite(pdfPage) || pdfPage < 1) {
      throw new Error('Broj PDF stranice mora biti pozitivan cijeli broj.')
    }
    conn
      .prepare(
        `INSERT INTO digital_book_pages (book_id, pdf_page, printed_page_label, content, updated_at)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(book_id, pdf_page) DO UPDATE SET
           printed_page_label = excluded.printed_page_label,
           content = excluded.content,
           updated_at = CURRENT_TIMESTAMP`
      )
      .run(bookId, pdfPage, String(page.printed_page_label ?? '').trim(), String(page.content ?? '').trim())
  },

  deleteSinglePage(bookId: number, pdfPage: number): void {
    const conn = getDigitalLibraryDb()
    conn
      .prepare('DELETE FROM digital_book_pages WHERE book_id = ? AND pdf_page = ?')
      .run(bookId, Math.trunc(Number(pdfPage)))
  },

  countPagesForBook(bookId: number): number {
    try {
      const conn = getDigitalLibraryDb()
      const row = conn
        .prepare('SELECT COUNT(*) AS c FROM digital_book_pages WHERE book_id = ?')
        .get(bookId) as { c?: number } | undefined
      return Number(row?.c || 0)
    } catch {
      return 0
    }
  },

  getTotalIndexedPages(): number {
    try {
      const conn = getDigitalLibraryDb()
      const row = conn
        .prepare('SELECT COUNT(*) AS c FROM digital_book_pages')
        .get() as { c?: number } | undefined
      return Number(row?.c || 0)
    } catch {
      return 0
    }
  },

  searchPages(
    rawQuery: string,
    options?: { limit?: number; bookId?: number }
  ): { hits: DigitalBookPageHit[]; totalMatches: number } {
    const terms = extractFtsTerms(rawQuery)
    if (terms.length === 0) {
      return { hits: [], totalMatches: 0 }
    }

    const conn = getDigitalLibraryDb()
    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 120), 1), 300)
    const bookId =
      typeof options?.bookId === 'number' && Number.isFinite(options.bookId) && options.bookId > 0
        ? Math.trunc(options.bookId)
        : null

    const runFts = (matchExpr: string): { hits: DigitalBookPageHit[]; totalMatches: number } => {
      const whereBook = bookId !== null ? 'AND p.book_id = ?' : ''
      const paramsList: any[] = bookId !== null ? [matchExpr, bookId, limit] : [matchExpr, limit]
      const countParams: any[] = bookId !== null ? [matchExpr, bookId] : [matchExpr]

      const rows = conn
        .prepare(
          `SELECT
             p.id AS pageId,
             p.book_id AS bookId,
             p.pdf_page AS pdfPage,
             p.printed_page_label AS printedPageLabel,
             snippet(digital_book_pages_fts, 0, '«', '»', '…', 20) AS snippet,
             bm25(digital_book_pages_fts) AS rank
           FROM digital_book_pages_fts
           JOIN digital_book_pages p ON p.id = digital_book_pages_fts.rowid
           WHERE digital_book_pages_fts MATCH ?
             ${whereBook}
           ORDER BY bm25(digital_book_pages_fts) ASC, p.pdf_page ASC
           LIMIT ?`
        )
        .all(...paramsList) as any[]

      const countRow = conn
        .prepare(
          `SELECT COUNT(*) AS c
           FROM digital_book_pages_fts
           JOIN digital_book_pages p ON p.id = digital_book_pages_fts.rowid
           WHERE digital_book_pages_fts MATCH ?
             ${whereBook}`
        )
        .get(...countParams) as { c?: number } | undefined

      return {
        hits: rows.map((r) => ({
          pageId: Number(r.pageId),
          bookId: Number(r.bookId),
          pdfPage: Number(r.pdfPage),
          printedPageLabel: String(r.printedPageLabel || '').trim(),
          snippet: String(r.snippet || '').trim(),
          rank: Number(r.rank || 0),
        })),
        totalMatches: Number(countRow?.c || rows.length),
      }
    }

    try {
      const andExpr = terms.join(' AND ')
      const primary = runFts(andExpr)
      if (primary.hits.length > 0 || terms.length < 2) {
        return primary
      }
      const orExpr = terms.join(' OR ')
      return runFts(orExpr)
    } catch (e) {
      console.error('[DigitalBookPagesDB] searchPages error:', e)
      return { hits: [], totalMatches: 0 }
    }
  },
}
