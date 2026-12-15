import 'server-only'
import type Database from 'better-sqlite3'
import { getPhysicalLibraryDb, PhysicalLibraryDB } from './physical-library-db'
import { DigitalBookPagesDB, DigitalLibraryDB, getDigitalLibraryDb } from './digital-library-db'

function tableExists(conn: Database.Database, tableName: string): boolean {
  try {
    const row = conn
      .prepare("SELECT name FROM sqlite_master WHERE type IN ('table', 'view') AND name = ? LIMIT 1")
      .get(tableName)
    return Boolean(row)
  } catch {
    return false
  }
}

function getColumnSet(conn: Database.Database, tableName: string): Set<string> {
  try {
    const rows = conn.pragma(`table_info(${tableName})`) as Array<{ name: string }>
    return new Set(rows.map((r) => r.name))
  } catch {
    return new Set()
  }
}

/**
 * Jednokratna i idempotentna migracija svih tablica knjižnice iz glavne baze `app.db`
 * u odvojene baze `physical_library.db` i `digital_library.db`, uz čišćenje starih
 * tablica iz `app.db`.
 */
export function ensureLibrariesMigratedFromAppDb(appDb: Database.Database): void {
  const legacyTables = [
    'library_books',
    'library_journals',
    'external_libraries',
    'library_contact_logs',
    'digital_book_pages',
    'digital_book_pages_fts',
    'digital_library_search_history',
    'digital_library_presence',
  ]

  const hasAnyLegacy = legacyTables.some((t) => tableExists(appDb, t))
  if (!hasAnyLegacy) {
    // Samo osiguraj da su odvojene baze inicijalizirane
    getPhysicalLibraryDb()
    getDigitalLibraryDb()
    return
  }

  const physDb = getPhysicalLibraryDb()
  const digDb = getDigitalLibraryDb()

  try {
    // 1. Migracija vanjskih knjižnica i kontakt logova -> physical_library.db
    if (tableExists(appDb, 'external_libraries')) {
      const extRows = appDb.prepare('SELECT * FROM external_libraries').all() as any[]
      if (extRows.length > 0) {
        const stmt = physDb.prepare(`
          INSERT OR IGNORE INTO external_libraries (
            id, k_kod, naziv, postanski_broj, mjesto, adresa,
            email_sluzbeni, email_direktni, telefon, odgovorna_osoba,
            created_at, updated_at
          ) VALUES (
            @id, @k_kod, @naziv, @postanski_broj, @mjesto, @adresa,
            @email_sluzbeni, @email_direktni, @telefon, @odgovorna_osoba,
            @created_at, @updated_at
          )
        `)
        const tx = physDb.transaction((rows: any[]) => {
          for (const r of rows) {
            stmt.run({
              id: r.id,
              k_kod: r.k_kod ?? null,
              naziv: r.naziv ?? 'Nepoznata ustanova',
              postanski_broj: r.postanski_broj ?? null,
              mjesto: r.mjesto ?? null,
              adresa: r.adresa ?? null,
              email_sluzbeni: r.email_sluzbeni ?? null,
              email_direktni: r.email_direktni ?? null,
              telefon: r.telefon ?? null,
              odgovorna_osoba: r.odgovorna_osoba ?? null,
              created_at: r.created_at ?? null,
              updated_at: r.updated_at ?? null,
            })
          }
        })
        tx(extRows)
      }
    }

    if (tableExists(appDb, 'library_contact_logs')) {
      const logRows = appDb.prepare('SELECT * FROM library_contact_logs').all() as any[]
      if (logRows.length > 0) {
        const stmt = physDb.prepare(`
          INSERT OR IGNORE INTO library_contact_logs (
            id, library_id, contact_date, contact_person_id,
            contact_person_name, library_contact_person, notes,
            created_at, updated_at
          ) VALUES (
            @id, @library_id, @contact_date, @contact_person_id,
            @contact_person_name, @library_contact_person, @notes,
            @created_at, @updated_at
          )
        `)
        const tx = physDb.transaction((rows: any[]) => {
          for (const r of rows) {
            try {
              stmt.run({
                id: r.id,
                library_id: r.library_id,
                contact_date: r.contact_date ?? '',
                contact_person_id: r.contact_person_id ?? null,
                contact_person_name: r.contact_person_name ?? null,
                library_contact_person: r.library_contact_person ?? null,
                notes: r.notes ?? null,
                created_at: r.created_at ?? null,
                updated_at: r.updated_at ?? null,
              })
            } catch {}
          }
        })
        tx(logRows)
      }
    }

    // 2. Migracija časopisa -> physical_library.db
    if (tableExists(appDb, 'library_journals')) {
      const journalRows = appDb.prepare('SELECT * FROM library_journals').all() as any[]
      if (journalRows.length > 0) {
        const stmt = physDb.prepare(`
          INSERT OR IGNORE INTO physical_journals (
            id, broj, naslov, svesci, podrucje, izdavac, issn, napomena,
            cover_url, ai_enriched_fields, ai_enriched_at, ai_enriched_source, source_url,
            attachments, created_at, updated_at
          ) VALUES (
            @id, @broj, @naslov, @svesci, @podrucje, @izdavac, @issn, @napomena,
            @cover_url, @ai_enriched_fields, @ai_enriched_at, @ai_enriched_source, @source_url,
            @attachments, @created_at, @updated_at
          )
        `)
        const tx = physDb.transaction((rows: any[]) => {
          for (const r of rows) {
            stmt.run({
              id: r.id,
              broj: r.broj ?? null,
              naslov: r.naslov ?? 'Bez naslova',
              svesci: r.svesci ?? null,
              podrucje: r.podrucje ?? null,
              izdavac: r.izdavac ?? null,
              issn: r.issn ?? null,
              napomena: r.napomena ?? null,
              cover_url: r.cover_url ?? null,
              ai_enriched_fields: r.ai_enriched_fields ?? null,
              ai_enriched_at: r.ai_enriched_at ?? null,
              ai_enriched_source: r.ai_enriched_source ?? null,
              source_url: r.source_url ?? null,
              attachments: r.attachments ?? '[]',
              created_at: r.created_at ?? null,
              updated_at: r.updated_at ?? null,
            })
          }
        })
        tx(journalRows)
      }
    }

    // 3. Migracija knjiga -> physical_library.db i digital_library.db
    if (tableExists(appDb, 'library_books')) {
      const legacyPageBookIds = new Set<number>()
      if (tableExists(appDb, 'digital_book_pages')) {
        const pageBookRows = appDb
          .prepare('SELECT DISTINCT book_id FROM digital_book_pages')
          .all() as Array<{ book_id: number }>
        for (const pr of pageBookRows) {
          legacyPageBookIds.add(Number(pr.book_id))
        }
      }

      const bookRows = appDb.prepare('SELECT * FROM library_books').all() as any[]

      const physStmt = physDb.prepare(`
        INSERT OR IGNORE INTO physical_books (
          id, broj, autor, naslov, podnaslov, izdavac, mjesto, godina, isbn, uvez,
          stranice, jezik, signatura, polica, udk, napomena, cover_url,
          ai_enriched_fields, ai_enriched_at, ai_enriched_source, source_url, attachments,
          loan_member_id, loan_member_name, loan_date, loan_return_date, loan_notes,
          rights_contacted, rights_contact_date, rights_responded, rights_response_date,
          rights_consent, rights_attachment, is_scanned, is_digitized,
          missing_from_collection, missing_location_note,
          in_digital_library, digital_book_id, local_book_id, google_file_search_doc_name, digital_synced_at,
          created_at, updated_at
        ) VALUES (
          @id, @broj, @autor, @naslov, @podnaslov, @izdavac, @mjesto, @godina, @isbn, @uvez,
          @stranice, @jezik, @signatura, @polica, @udk, @napomena, @cover_url,
          @ai_enriched_fields, @ai_enriched_at, @ai_enriched_source, @source_url, @attachments,
          @loan_member_id, @loan_member_name, @loan_date, @loan_return_date, @loan_notes,
          @rights_contacted, @rights_contact_date, @rights_responded, @rights_response_date,
          @rights_consent, @rights_attachment, @is_scanned, @is_digitized,
          @missing_from_collection, @missing_location_note,
          @in_digital_library, @digital_book_id, @local_book_id, @google_file_search_doc_name, @digital_synced_at,
          @created_at, @updated_at
        )
      `)

      const digStmt = digDb.prepare(`
        INSERT OR IGNORE INTO digital_books (
          id, physical_book_id, broj, autor, naslov, podnaslov, izdavac, mjesto, godina, isbn,
          stranice, jezik, signatura, udk, napomena, cover_url, source_url, attachments,
          local_book_id, google_file_search_doc_name, digital_page_count, digital_metadata,
          is_scanned, is_digitized, in_ai_index, ai_book_code,
          ai_enriched_fields, ai_enriched_at, ai_enriched_source, created_at, updated_at
        ) VALUES (
          @id, @physical_book_id, @broj, @autor, @naslov, @podnaslov, @izdavac, @mjesto, @godina, @isbn,
          @stranice, @jezik, @signatura, @udk, @napomena, @cover_url, @source_url, @attachments,
          @local_book_id, @google_file_search_doc_name, @digital_page_count, @digital_metadata,
          @is_scanned, @is_digitized, @in_ai_index, @ai_book_code,
          @ai_enriched_fields, @ai_enriched_at, @ai_enriched_source, @created_at, @updated_at
        )
      `)

      const nowIso = new Date().toISOString()

      const migrateBooksTx = physDb.transaction(() => {
        const digTx = digDb.transaction(() => {
          for (const b of bookRows) {
            const bookId = Number(b.id)
            const isDigitalOnly = Number(b.is_digital_only || 0) === 1
            const hasGoogleDoc = Boolean(String(b.google_file_search_doc_name || '').trim())
            const hasPages = legacyPageBookIds.has(bookId)
            const isInDigital =
              Number(b.is_digital || 0) === 1 ||
              isDigitalOnly ||
              Number(b.in_ai_index || 0) === 1 ||
              hasGoogleDoc ||
              hasPages

            if (!isDigitalOnly) {
              physStmt.run({
                id: bookId,
                broj: b.broj ?? null,
                autor: b.autor ?? null,
                naslov: b.naslov ?? 'Bez naslova',
                podnaslov: b.podnaslov ?? null,
                izdavac: b.izdavac ?? null,
                mjesto: b.mjesto ?? null,
                godina: b.godina ?? null,
                isbn: b.isbn ?? null,
                uvez: b.uvez ?? null,
                stranice: b.stranice ?? null,
                jezik: b.jezik ?? 'Hrvatski',
                signatura: b.signatura ?? null,
                polica: b.polica ?? null,
                udk: b.udk ?? null,
                napomena: b.napomena ?? null,
                cover_url: b.cover_url ?? null,
                ai_enriched_fields: b.ai_enriched_fields ?? null,
                ai_enriched_at: b.ai_enriched_at ?? null,
                ai_enriched_source: b.ai_enriched_source ?? null,
                source_url: b.source_url ?? null,
                attachments: b.attachments ?? '[]',
                loan_member_id: b.loan_member_id ?? null,
                loan_member_name: b.loan_member_name ?? null,
                loan_date: b.loan_date ?? null,
                loan_return_date: b.loan_return_date ?? null,
                loan_notes: b.loan_notes ?? null,
                rights_contacted: Number(b.rights_contacted || 0),
                rights_contact_date: b.rights_contact_date ?? null,
                rights_responded: Number(b.rights_responded || 0),
                rights_response_date: b.rights_response_date ?? null,
                rights_consent: Number(b.rights_consent || 0),
                rights_attachment: b.rights_attachment ?? null,
                is_scanned: Number(b.is_scanned || 0),
                is_digitized: isInDigital ? 1 : Number(b.is_digitized || 0),
                missing_from_collection: Number(b.missing_from_collection || 0),
                missing_location_note: b.missing_location_note ?? null,
                in_digital_library: isInDigital ? 1 : 0,
                digital_book_id: isInDigital ? bookId : null,
                local_book_id: b.local_book_id ?? null,
                google_file_search_doc_name: b.google_file_search_doc_name ?? null,
                digital_synced_at: isInDigital ? nowIso : null,
                created_at: b.created_at ?? null,
                updated_at: b.updated_at ?? null,
              })
            }

            if (isInDigital) {
              digStmt.run({
                id: bookId,
                physical_book_id: isDigitalOnly ? null : bookId,
                broj: b.broj ?? null,
                autor: b.autor ?? null,
                naslov: b.naslov ?? 'Bez naslova',
                podnaslov: b.podnaslov ?? null,
                izdavac: b.izdavac ?? null,
                mjesto: b.mjesto ?? null,
                godina: b.godina ?? null,
                isbn: b.isbn ?? null,
                stranice: b.stranice ?? null,
                jezik: b.jezik ?? 'Hrvatski',
                signatura: b.signatura ?? null,
                udk: b.udk ?? null,
                napomena: b.napomena ?? null,
                cover_url: b.cover_url ?? null,
                source_url: b.source_url ?? null,
                attachments: b.attachments ?? '[]',
                local_book_id: b.local_book_id ?? null,
                google_file_search_doc_name: b.google_file_search_doc_name ?? null,
                digital_page_count: b.digital_page_count ?? b.stranice ?? null,
                digital_metadata: b.digital_metadata ?? null,
                is_scanned: Number(b.is_scanned ?? 1),
                is_digitized: 1,
                in_ai_index: 1,
                ai_book_code: b.ai_book_code ?? '',
                ai_enriched_fields: b.ai_enriched_fields ?? null,
                ai_enriched_at: b.ai_enriched_at ?? null,
                ai_enriched_source: b.ai_enriched_source ?? null,
                created_at: b.created_at ?? null,
                updated_at: b.updated_at ?? null,
              })
            }
          }
        })
        digTx()
      })
      migrateBooksTx()
    }

    // 4. Migracija FTS5 stranica -> digital_library.db
    if (tableExists(appDb, 'digital_book_pages')) {
      const pageRows = appDb.prepare('SELECT * FROM digital_book_pages').all() as any[]
      if (pageRows.length > 0) {
        const existingBookIds = new Set(
          (digDb.prepare('SELECT id FROM digital_books').all() as Array<{ id: number }>).map((r) =>
            Number(r.id)
          )
        )
        const insertPage = digDb.prepare(`
          INSERT OR IGNORE INTO digital_book_pages (
            id, book_id, pdf_page, printed_page_label, content, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        const tx = digDb.transaction((rows: any[]) => {
          for (const p of rows) {
            if (!existingBookIds.has(Number(p.book_id))) continue
            insertPage.run(
              p.id,
              p.book_id,
              p.pdf_page,
              p.printed_page_label ?? '',
              p.content ?? '',
              p.created_at ?? null,
              p.updated_at ?? null
            )
          }
        })
        tx(pageRows)
      }
    }

    // 5. Migracija povijesti pretraga i prisutnosti -> digital_library.db
    if (tableExists(appDb, 'digital_library_search_history')) {
      const histRows = appDb.prepare('SELECT * FROM digital_library_search_history').all() as any[]
      if (histRows.length > 0) {
        const stmt = digDb.prepare(`
          INSERT OR IGNORE INTO digital_library_search_history (
            id, user_id, user_name, user_email, user_role, query,
            google_doc_name, filtered_book_title, sources_count, took_ms,
            model_used, answer_preview, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        const tx = digDb.transaction((rows: any[]) => {
          for (const r of rows) {
            stmt.run(
              r.id,
              r.user_id ?? 'unknown',
              r.user_name ?? 'Korisnik',
              r.user_email ?? null,
              r.user_role ?? 'member',
              r.query ?? '',
              r.google_doc_name ?? null,
              r.filtered_book_title ?? null,
              Number(r.sources_count || 0),
              Number(r.took_ms || 0),
              r.model_used ?? null,
              r.answer_preview ?? null,
              r.created_at ?? null
            )
          }
        })
        tx(histRows)
      }
    }

    if (tableExists(appDb, 'digital_library_presence')) {
      const presRows = appDb.prepare('SELECT * FROM digital_library_presence').all() as any[]
      if (presRows.length > 0) {
        const stmt = digDb.prepare(`
          INSERT OR IGNORE INTO digital_library_presence (
            session_key, user_id, user_name, user_email, user_role,
            status, current_query, last_query, connected_at, last_seen_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        const tx = digDb.transaction((rows: any[]) => {
          for (const r of rows) {
            stmt.run(
              r.session_key,
              r.user_id ?? 'unknown',
              r.user_name ?? 'Korisnik',
              r.user_email ?? null,
              r.user_role ?? 'member',
              r.status ?? 'browsing',
              r.current_query ?? null,
              r.last_query ?? null,
              r.connected_at ?? new Date().toISOString(),
              r.last_seen_at ?? new Date().toISOString()
            )
          }
        })
        tx(presRows)
      }
    }

    // 6. Migracija scanner stats override iz app.db settings -> digital_library_settings
    if (tableExists(appDb, 'settings')) {
      const settingsCols = getColumnSet(appDb, 'settings')
      if (settingsCols.has('digital_library_stats')) {
        const sRow = appDb
          .prepare('SELECT digital_library_stats FROM settings WHERE id = 1 LIMIT 1')
          .get() as { digital_library_stats?: string | null } | undefined
        if (sRow?.digital_library_stats && String(sRow.digital_library_stats).trim()) {
          digDb
            .prepare(
              `INSERT OR IGNORE INTO digital_library_settings (key, value, updated_at)
               VALUES ('scanner_stats_override', ?, CURRENT_TIMESTAMP)`
            )
            .run(String(sRow.digital_library_stats))
        }
      }
    }

    // 7. Ukloni stare tablice knjižnice iz app.db da baze ostanu strogo odvojene
    appDb.exec(`
      DROP TRIGGER IF EXISTS digital_book_pages_ai;
      DROP TRIGGER IF EXISTS digital_book_pages_ad;
      DROP TRIGGER IF EXISTS digital_book_pages_au;
      DROP TABLE IF EXISTS digital_book_pages_fts;
      DROP TABLE IF EXISTS digital_book_pages;
      DROP TABLE IF EXISTS digital_library_search_history;
      DROP TABLE IF EXISTS digital_library_presence;
      DROP TABLE IF EXISTS library_contact_logs;
      DROP TABLE IF EXISTS external_libraries;
      DROP TABLE IF EXISTS library_journals;
      DROP TABLE IF EXISTS library_books;
    `)
    console.log('[Library Migration] Podaci knjižnice uspješno odvojeni u physical_library.db i digital_library.db.')
  } catch (err) {
    console.error('[Library Migration] Greška pri migraciji knjižnice iz app.db:', err)
    throw err
  }
}

/**
 * Automatska sinkronizacija fizičke knjige u bazu Digitalne knjižnice (`digital_library.db`).
 * Poziva se kad se fizička knjiga označi za Digitalnu knjižnicu ili kad se uredi već povezana knjiga.
 */
export function syncPhysicalBookToDigitalLibrary(physicalBook: any): {
  action: 'created' | 'updated'
  digitalBookId: number
  digitalBook: any
} {
  if (!physicalBook || !physicalBook.id) {
    throw new Error('Nevažeći zapis fizičke knjige za sinkronizaciju.')
  }

  const physicalId = Number(physicalBook.id)
  const existingDigitalId =
    physicalBook.digital_book_id && Number(physicalBook.digital_book_id) > 0
      ? Number(physicalBook.digital_book_id)
      : null

  let targetDigital: any = existingDigitalId ? DigitalLibraryDB.getBook(existingDigitalId) : null
  if (!targetDigital) {
    const matched = DigitalLibraryDB.findBookBySyncKeys({
      physicalBookId: physicalId,
      localBookId: physicalBook.local_book_id || null,
      googleDocName: physicalBook.google_file_search_doc_name || null,
      signature: physicalBook.signatura || null,
      inventoryBroj:
        physicalBook.broj !== null && physicalBook.broj !== undefined
          ? Number(physicalBook.broj)
          : null,
      title: physicalBook.naslov || null,
    })
    targetDigital = matched.book
  }

  const nowIso = new Date().toISOString()
  let digitalBookId = 0
  let action: 'created' | 'updated' = 'created'

  if (targetDigital) {
    action = 'updated'
    digitalBookId = Number(targetDigital.id)
    const updatePayload: Record<string, any> = {
      physical_book_id: physicalId,
      broj: physicalBook.broj ?? targetDigital.broj ?? null,
      naslov: physicalBook.naslov || targetDigital.naslov,
      podnaslov: physicalBook.podnaslov ?? targetDigital.podnaslov ?? null,
      autor: physicalBook.autor ?? targetDigital.autor ?? null,
      izdavac: physicalBook.izdavac ?? targetDigital.izdavac ?? null,
      mjesto: physicalBook.mjesto ?? targetDigital.mjesto ?? null,
      godina: physicalBook.godina ?? targetDigital.godina ?? null,
      isbn: physicalBook.isbn ?? targetDigital.isbn ?? null,
      stranice: physicalBook.stranice ?? targetDigital.stranice ?? null,
      jezik: physicalBook.jezik || targetDigital.jezik || 'Hrvatski',
      signatura: physicalBook.signatura ?? targetDigital.signatura ?? null,
      udk: physicalBook.udk ?? targetDigital.udk ?? null,
      napomena: physicalBook.napomena ?? targetDigital.napomena ?? null,
      source_url: physicalBook.source_url ?? targetDigital.source_url ?? null,
      cover_url: physicalBook.cover_url || targetDigital.cover_url || null,
      is_digitized: 1,
      in_ai_index: 1,
    }
    if (!targetDigital.digital_page_count && physicalBook.stranice) {
      updatePayload.digital_page_count = Number(physicalBook.stranice)
    }
    if (physicalBook.local_book_id && !targetDigital.local_book_id) {
      updatePayload.local_book_id = physicalBook.local_book_id
    }
    if (physicalBook.google_file_search_doc_name && !targetDigital.google_file_search_doc_name) {
      updatePayload.google_file_search_doc_name = physicalBook.google_file_search_doc_name
    }
    DigitalLibraryDB.updateBook(digitalBookId, updatePayload)
  } else {
    action = 'created'
    digitalBookId = DigitalLibraryDB.insertBook({
      physical_book_id: physicalId,
      broj: physicalBook.broj ?? null,
      naslov: physicalBook.naslov || 'Bez naslova',
      podnaslov: physicalBook.podnaslov ?? null,
      autor: physicalBook.autor ?? null,
      izdavac: physicalBook.izdavac ?? null,
      mjesto: physicalBook.mjesto ?? null,
      godina: physicalBook.godina ?? null,
      isbn: physicalBook.isbn ?? null,
      stranice: physicalBook.stranice ?? null,
      jezik: physicalBook.jezik || 'Hrvatski',
      signatura: physicalBook.signatura ?? null,
      udk: physicalBook.udk ?? null,
      napomena: physicalBook.napomena ?? null,
      source_url: physicalBook.source_url ?? null,
      cover_url: physicalBook.cover_url ?? null,
      local_book_id: physicalBook.local_book_id ?? null,
      google_file_search_doc_name: physicalBook.google_file_search_doc_name ?? null,
      digital_page_count: physicalBook.stranice ? Number(physicalBook.stranice) : null,
      is_scanned: Number(physicalBook.is_scanned ?? 1),
      is_digitized: 1,
      in_ai_index: 1,
      digital_metadata: {
        synced_from_physical_at: nowIso,
      },
    })
  }

  const digitalBook = DigitalLibraryDB.getBook(digitalBookId)

  PhysicalLibraryDB.updateBook(physicalId, {
    in_digital_library: 1,
    is_digitized: 1,
    digital_book_id: digitalBookId,
    local_book_id: digitalBook?.local_book_id ?? physicalBook.local_book_id ?? null,
    google_file_search_doc_name:
      digitalBook?.google_file_search_doc_name ?? physicalBook.google_file_search_doc_name ?? null,
    digital_synced_at: nowIso,
  })

  return { action, digitalBookId, digitalBook }
}

/**
 * Odvezuje fizičku knjigu od Digitalne knjižnice kad korisnik isključi oznaku.
 * Ako digitalni zapis nema OCR stranice ni Google/local vezu i zadan je `onTrashEmptyDigital`,
 * šalje ga u Smeće umjesto brisanja bez traga; ako ima obrađene podatke, čuva ih i samo skida vezu.
 */
export function unlinkPhysicalBookFromDigitalLibrary(
  physicalBookId: number,
  options?: { onTrashEmptyDigital?: (digitalBookId: number) => void }
): { unlinked: boolean; removedDigital: boolean; keptWithData: boolean; digitalBookId: number | null } {
  const phys = PhysicalLibraryDB.getBook(physicalBookId)
  const linkedId =
    phys?.digital_book_id && Number(phys.digital_book_id) > 0 ? Number(phys.digital_book_id) : null

  PhysicalLibraryDB.updateBook(physicalBookId, {
    in_digital_library: 0,
    digital_book_id: null,
    digital_synced_at: null,
  })

  const dig =
    (linkedId ? DigitalLibraryDB.getBook(linkedId) : null) ||
    DigitalLibraryDB.getBookByPhysicalId(physicalBookId)

  if (!dig) {
    return { unlinked: true, removedDigital: false, keptWithData: false, digitalBookId: null }
  }

  const pagesCount = DigitalBookPagesDB.countPagesForBook(Number(dig.id))
  const hasRichDigitalData =
    pagesCount > 0 ||
    Boolean(String(dig.google_file_search_doc_name || '').trim()) ||
    Boolean(String(dig.local_book_id || '').trim())

  if (hasRichDigitalData) {
    DigitalLibraryDB.updateBook(Number(dig.id), { physical_book_id: null })
    return {
      unlinked: true,
      removedDigital: false,
      keptWithData: true,
      digitalBookId: Number(dig.id),
    }
  }

  if (options?.onTrashEmptyDigital) {
    options.onTrashEmptyDigital(Number(dig.id))
  } else {
    DigitalLibraryDB.deleteBook(Number(dig.id))
  }

  return {
    unlinked: true,
    removedDigital: true,
    keptWithData: false,
    digitalBookId: Number(dig.id),
  }
}

/**
 * Povezuje knjigu iz Digitalne knjižnice s odgovarajućom fizičkom knjigom (ako postoji u `physical_library.db`),
 * bez gaženja fizičkih podataka — upisuje samo status da je knjiga dostupna u Digitalnoj knjižnici.
 */
export function linkDigitalBookToMatchingPhysicalBook(digitalBook: any): number | null {
  if (!digitalBook || !digitalBook.id) return null
  const digitalId = Number(digitalBook.id)

  if (digitalBook.physical_book_id && Number(digitalBook.physical_book_id) > 0) {
    const existingPhys = PhysicalLibraryDB.getBook(Number(digitalBook.physical_book_id))
    if (existingPhys) {
      PhysicalLibraryDB.updateBook(Number(existingPhys.id), {
        in_digital_library: 1,
        is_digitized: 1,
        digital_book_id: digitalId,
        ...(digitalBook.local_book_id && !existingPhys.local_book_id
          ? { local_book_id: digitalBook.local_book_id }
          : {}),
        ...(digitalBook.google_file_search_doc_name && !existingPhys.google_file_search_doc_name
          ? { google_file_search_doc_name: digitalBook.google_file_search_doc_name }
          : {}),
        digital_synced_at: new Date().toISOString(),
      })
      return Number(existingPhys.id)
    }
  }

  const allPhysical = PhysicalLibraryDB.getAllBooks()
  const localId = String(digitalBook.local_book_id || '').trim()
  const docName = String(digitalBook.google_file_search_doc_name || '').trim()
  const sig = String(digitalBook.signatura || '').trim().toLowerCase()
  const broj =
    digitalBook.broj !== null && digitalBook.broj !== undefined && Number(digitalBook.broj) > 0
      ? Number(digitalBook.broj)
      : null

  let match = allPhysical.find((p) => Number(p.digital_book_id || 0) === digitalId)
  if (!match && localId) {
    match = allPhysical.find((p) => String(p.local_book_id || '').trim() === localId)
  }
  if (!match && docName) {
    match = allPhysical.find((p) => String(p.google_file_search_doc_name || '').trim() === docName)
  }
  if (!match && sig) {
    match = allPhysical.find((p) => String(p.signatura || '').trim().toLowerCase() === sig)
  }
  if (!match && broj !== null) {
    match = allPhysical.find((p) => Number(p.broj || 0) === broj)
  }

  if (!match) return null

  const physId = Number(match.id)
  DigitalLibraryDB.updateBook(digitalId, { physical_book_id: physId })
  PhysicalLibraryDB.updateBook(physId, {
    in_digital_library: 1,
    is_digitized: 1,
    digital_book_id: digitalId,
    ...(localId && !match.local_book_id ? { local_book_id: localId } : {}),
    ...(docName && !match.google_file_search_doc_name
      ? { google_file_search_doc_name: docName }
      : {}),
    digital_synced_at: new Date().toISOString(),
  })
  return physId
}
