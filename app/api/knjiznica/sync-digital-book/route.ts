import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import {
  DatabaseService,
  DigitalBookPagesDB,
  type DigitalBookPageInput,
  DigitalLibraryTelemetryDB,
  LibraryDB,
  getAppDb,
} from '@/lib/database'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_COVER_BYTES = 10 * 1024 * 1024 // 10 MB

function timingSafeSecretEquals(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided, 'utf8').digest()
  const hashB = crypto.createHash('sha256').update(expected, 'utf8').digest()
  return crypto.timingSafeEqual(hashA, hashB)
}

function normalizeText(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value).trim()
  return ''
}

function normalizeAuthors(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((item) => normalizeText(item))
      .filter(Boolean)
      .join(', ')
  }
  return normalizeText(value)
}

function normalizeStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return Array.from(
      new Set(
        value
          .map((item) => normalizeText(item))
          .filter(Boolean)
      )
    )
  }
  if (typeof value === 'string' && value.trim()) {
    return Array.from(
      new Set(
        value
          .split(/[,;\n]+/)
          .map((item) => item.trim())
          .filter(Boolean)
      )
    )
  }
  return []
}

function normalizePositiveInt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  if (!Number.isFinite(num)) return null
  const intVal = Math.trunc(num)
  return intVal > 0 ? intVal : null
}

function normalizePagesPayload(raw: unknown): DigitalBookPageInput[] | null {
  if (!Array.isArray(raw)) return null
  const result: DigitalBookPageInput[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const pdfPage = normalizePositiveInt(
      rec.pdf_page ?? rec.pdfPage ?? rec.page_number ?? rec.page
    )
    if (pdfPage === null) continue

    const printedPageLabel = normalizeText(
      rec.printed_page_label ?? rec.printedPageLabel ?? rec.printed_page ?? rec.page_label
    )
    const rawContent = rec.content ?? rec.text ?? ''
    const content =
      typeof rawContent === 'string'
        ? rawContent.trim()
        : typeof rawContent === 'number' && Number.isFinite(rawContent)
          ? String(rawContent).trim()
          : ''

    result.push({
      pdf_page: pdfPage,
      printed_page_label: printedPageLabel,
      content,
    })
  }
  return result
}

function parseInventoryBroj(value: unknown): number | null {
  const raw = normalizeText(value)
  if (!raw || !/^\d+$/.test(raw)) return null
  const num = Number.parseInt(raw, 10)
  return Number.isFinite(num) && num > 0 ? num : null
}

function buildSafeCoverSlug(input: string): string {
  const ascii = input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return ascii || 'knjiga'
}

function detectImageExtension(buffer: Buffer, rawFilename?: string): string {
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp'
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return '.png'
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return '.jpg'
  }
  const ext = path.extname(String(rawFilename || '').trim()).toLowerCase()
  if (ext === '.webp' || ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
    return ext === '.jpeg' ? '.jpg' : ext
  }
  return '.webp'
}

function saveCoverImage(
  rawBase64: unknown,
  rawFilename: unknown,
  slugSource: string
): string | null {
  const str = normalizeText(rawBase64)
  if (!str) return null

  const stripped = str.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, '')
  if (!stripped) return null

  const buffer = Buffer.from(stripped, 'base64')
  if (!buffer || buffer.length === 0) {
    throw new Error('Dekodirana slika naslovnice je prazna.')
  }
  if (buffer.length > MAX_COVER_BYTES) {
    throw new Error('Slika naslovnice premašuje maksimalnu veličinu od 10 MB.')
  }

  const ext = detectImageExtension(buffer, normalizeText(rawFilename))
  const safeSlug = buildSafeCoverSlug(slugSource)
  const hash8 = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 8)
  const filename = `digital-cover-${safeSlug}-${hash8}${ext}`

  const uploadDir = path.resolve(
    process.env.UPLOAD_FOLDER || path.join(process.cwd(), 'data', 'uploads')
  )
  fs.mkdirSync(uploadDir, { recursive: true })
  const targetPath = path.resolve(uploadDir, filename)
  if (!targetPath.startsWith(uploadDir + path.sep)) {
    throw new Error('Neispravna putanja za spremanje naslovnice.')
  }

  fs.writeFileSync(targetPath, buffer)
  return `/api/uploads/${filename}`
}

export async function POST(request: NextRequest) {
  try {
    const expectedSecret = (process.env.DIGITAL_LIBRARY_SYNC_SECRET || '').trim()
    if (!expectedSecret) {
      return NextResponse.json(
        { error: 'DIGITAL_LIBRARY_SYNC_SECRET nije konfiguriran na poslužitelju.' },
        { status: 503 }
      )
    }

    const providedSecret = (request.headers.get('x-sync-secret') || '').trim()
    if (!providedSecret || !timingSafeSecretEquals(providedSecret, expectedSecret)) {
      return NextResponse.json(
        { error: 'Neovlašten pristup: neispravan X-Sync-Secret ključ.' },
        { status: 401 }
      )
    }

    let body: Record<string, any>
    try {
      body = (await request.json()) as Record<string, any>
    } catch {
      return NextResponse.json(
        { error: 'Neispravan JSON payload.' },
        { status: 400 }
      )
    }

    // Ako alat za skeniranje šalje ukupne brojače (izvorne / OCR stranice), spremi ih
    const scannerSourcePages = normalizePositiveInt(
      body.scanner_total_source_pages ??
        body.total_source_pages ??
        body.izvorne_stranice_ukupno ??
        body.total_scanned_pages
    )
    const scannerOcrPages = normalizePositiveInt(
      body.scanner_total_ocr_pages ??
        body.total_ocr_pages ??
        body.ocr_stranice_ukupno
    )
    const scannerTotalBooks = normalizePositiveInt(
      body.scanner_total_books ?? body.total_books_in_scanner
    )
    if (scannerSourcePages !== null || scannerOcrPages !== null) {
      DigitalLibraryTelemetryDB.setScannerStatsOverride({
        ...(scannerSourcePages !== null ? { totalSourcePages: scannerSourcePages } : {}),
        ...(scannerOcrPages !== null ? { totalOcrPages: scannerOcrPages } : {}),
        ...(scannerTotalBooks !== null ? { totalBooks: scannerTotalBooks } : {}),
        source: 'scanner_sync',
      })
      if (body.stats_only === true) {
        return NextResponse.json({
          status: 'ok',
          action: 'stats_updated',
          stats: DigitalLibraryTelemetryDB.getPublicLibraryStats(),
        })
      }
    }

    const localBookId = normalizeText(body.local_book_id) || null
    const googleDocName = normalizeText(body.google_file_search_doc_name) || null
    const title = normalizeText(body.title)
    const authors = normalizeAuthors(body.authors)
    const publishYear = normalizeText(body.publish_year)
    const publisher = normalizeText(body.publisher)
    const placeOfPublication = normalizeText(body.place_of_publication)
    const signature = normalizeText(body.signature)
    const inventoryNumberRaw = normalizeText(body.inventory_number)
    const inventoryBroj = parseInventoryBroj(body.inventory_number)
    const udk = normalizeText(body.udk)
    const summary = normalizeText(body.summary)
    const keywords = normalizeStringArray(body.keywords)
    const surnames = normalizeStringArray(body.surnames)
    const places = normalizeStringArray(body.places)
    const incomingPages = normalizePagesPayload(body.pages)
    const pagesArrayCount =
      incomingPages && incomingPages.length > 0 ? incomingPages.length : null
    const sourcePages = normalizePositiveInt(body.source_pages ?? body.sourcePages ?? body.izvorne_stranice ?? body.original_pages)
    const ocrPages = normalizePositiveInt(body.ocr_pages ?? body.ocrPages ?? body.ocr_stranice ?? body.ocr_page_count)
    const pdfPageCount = normalizePositiveInt(body.pdf_page_count ?? body.pdfPageCount)
    const pdfPages = normalizePositiveInt(body.pdf_pages)
    const scannedPages = normalizePositiveInt(body.scanned_pages)
    const totalPages = normalizePositiveInt(body.total_pages ?? body.totalPages)
    const rawPageCount = normalizePositiveInt(body.page_count ?? body.pageCount)
    const pagesVal = Array.isArray(body.pages)
      ? normalizePositiveInt(body.pages_count)
      : normalizePositiveInt(body.pages ?? body.pages_count)
    const numPages = normalizePositiveInt(body.num_pages)
    const brojStranica = normalizePositiveInt(body.broj_stranica)
    const allPageCandidates = [
      sourcePages,
      pdfPageCount,
      pdfPages,
      scannedPages,
      totalPages,
      rawPageCount,
      pagesVal,
      numPages,
      brojStranica,
      ocrPages,
      pagesArrayCount,
    ].filter((n): n is number => n !== null && n > 0)
    const pageCount = allPageCandidates.length > 0 ? Math.max(...allPageCandidates) : null

    const db = getAppDb()

    // 1. Idempotentno traženje postojećeg zapisa
    let existingRow: any = null
    let matchedBy: string | null = null

    if (localBookId) {
      existingRow = db
        .prepare('SELECT * FROM library_books WHERE local_book_id = ? LIMIT 1')
        .get(localBookId)
      if (existingRow) matchedBy = 'local_book_id'
    }

    if (!existingRow && googleDocName) {
      existingRow = db
        .prepare('SELECT * FROM library_books WHERE google_file_search_doc_name = ? LIMIT 1')
        .get(googleDocName)
      if (existingRow) matchedBy = 'google_file_search_doc_name'
    }

    if (!existingRow && signature) {
      existingRow = db
        .prepare(
          "SELECT * FROM library_books WHERE LOWER(TRIM(COALESCE(signatura, ''))) = LOWER(TRIM(?)) AND TRIM(COALESCE(signatura, '')) != '' LIMIT 1"
        )
        .get(signature)
      if (existingRow) matchedBy = 'signature'
    }

    if (!existingRow && inventoryBroj !== null) {
      existingRow = db
        .prepare('SELECT * FROM library_books WHERE broj = ? LIMIT 1')
        .get(inventoryBroj)
      if (existingRow) matchedBy = 'inventory_number'
    }

    // 2. Spremanje naslovnice ako je poslana
    let savedCoverUrl: string | null = null
    try {
      savedCoverUrl = saveCoverImage(
        body.cover_webp_base64,
        body.cover_filename,
        localBookId || title || signature || 'digitalna-knjiga'
      )
    } catch (coverErr: any) {
      return NextResponse.json(
        { error: coverErr?.message || 'Neispravna slika naslovnice.' },
        { status: 400 }
      )
    }

    const existingParsed = existingRow ? LibraryDB.getBook(Number(existingRow.id)) : null
    const prevDigitalMeta =
      existingParsed?.digital_metadata && typeof existingParsed.digital_metadata === 'object'
        ? existingParsed.digital_metadata
        : {}

    const mergedDigitalMetadata: Record<string, any> = {
      ...prevDigitalMeta,
      ...(udk ? { udk } : {}),
      ...(inventoryNumberRaw ? { inventory_number: inventoryNumberRaw } : {}),
      ...(summary ? { summary } : {}),
      ...(keywords.length > 0 ? { keywords } : {}),
      ...(surnames.length > 0 ? { surnames } : {}),
      ...(places.length > 0 ? { places } : {}),
      ...(sourcePages !== null ? { source_pages: sourcePages } : {}),
      ...(ocrPages !== null ? { ocr_pages: ocrPages } : {}),
      ...(pdfPageCount !== null ? { pdf_page_count: pdfPageCount } : {}),
      ...(pdfPages !== null ? { pdf_pages: pdfPages } : {}),
      ...(scannedPages !== null ? { scanned_pages: scannedPages } : {}),
      ...(totalPages !== null ? { total_pages: totalPages } : {}),
      ...(rawPageCount !== null ? { page_count: rawPageCount } : {}),
      ...(pagesVal !== null ? { pages: pagesVal } : {}),
      ...(numPages !== null ? { num_pages: numPages } : {}),
      ...(brojStranica !== null ? { broj_stranica: brojStranica } : {}),
      synced_at: new Date().toISOString(),
    }

    if (existingParsed) {
      const isDigitalOnlyRecord = Number(existingParsed.is_digital_only || 0) === 1
      const hasExistingCover = Boolean(normalizeText(existingParsed.cover_url))

      const updates: Record<string, any> = {
        is_digital: 1,
        is_digitized: 1,
        in_ai_index: 1,
        digital_metadata: mergedDigitalMetadata,
      }

      if (localBookId) updates.local_book_id = localBookId
      if (googleDocName) updates.google_file_search_doc_name = googleDocName
      if (pageCount !== null) updates.digital_page_count = pageCount

      if (savedCoverUrl && (!hasExistingCover || isDigitalOnlyRecord)) {
        updates.cover_url = savedCoverUrl
      }

      if (isDigitalOnlyRecord) {
        // Digitalni zapis: ažuriraj poslana neprazna bibliografska polja
        if (title) updates.naslov = title
        if (authors) updates.autor = authors
        if (publishYear) updates.godina = publishYear
        if (publisher) updates.izdavac = publisher
        if (placeOfPublication) updates.mjesto = placeOfPublication
        if (signature) updates.signatura = signature
        if (inventoryBroj !== null) updates.broj = inventoryBroj
        if (udk) updates.udk = udk
        if (pageCount !== null) updates.stranice = pageCount
        if (summary) updates.napomena = summary
      } else {
        // Postojeća fizička knjiga: NIKADA ne briše niti gazi postojeće podatke — popunjava samo prazna polja
        if (authors && !normalizeText(existingParsed.autor)) updates.autor = authors
        if (publishYear && !normalizeText(existingParsed.godina)) updates.godina = publishYear
        if (publisher && !normalizeText(existingParsed.izdavac)) updates.izdavac = publisher
        if (placeOfPublication && !normalizeText(existingParsed.mjesto)) updates.mjesto = placeOfPublication
        if (signature && !normalizeText(existingParsed.signatura)) updates.signatura = signature
        if (udk && !normalizeText(existingParsed.udk)) updates.udk = udk
        if (pageCount !== null && !existingParsed.stranice) updates.stranice = pageCount
        if (summary && !normalizeText(existingParsed.napomena)) updates.napomena = summary
      }

      LibraryDB.updateBook(Number(existingParsed.id), updates)

      let pagesIndexed = 0
      if (incomingPages !== null && (incomingPages.length > 0 || body.clear_pages === true)) {
        const pageRes = DigitalBookPagesDB.replaceBookPages(
          Number(existingParsed.id),
          incomingPages
        )
        pagesIndexed = pageRes.savedPages
      }
      const totalIndexedPages = DigitalBookPagesDB.countPagesForBook(Number(existingParsed.id))
      if (pagesIndexed > 0 || (incomingPages !== null && body.clear_pages === true)) {
        LibraryDB.updateBook(Number(existingParsed.id), {
          digital_metadata: {
            ...mergedDigitalMetadata,
            indexed_pages_count: totalIndexedPages,
          },
        })
      }

      const updatedBook = LibraryDB.getBook(Number(existingParsed.id))

      try {
        DatabaseService.insertLog({
          userId: 'system-sync',
          userName: 'Digitalna knjižnica (Sync)',
          userRole: 'system',
          action: 'Sinkronizacija digitalne knjige',
          details: `Ažurirana digitalna knjiga #${updatedBook.id} „${updatedBook.naslov}” (uparivanje: ${matchedBy || 'id'}${pagesIndexed > 0 ? `, FTS5 stranica: ${pagesIndexed}` : ''})`,
        })
      } catch {}

      return NextResponse.json({
        status: 'ok',
        action: 'updated',
        matched_by: matchedBy,
        library_book_id: updatedBook.id,
        cover_url: updatedBook.cover_url || null,
        pages_indexed: pagesIndexed,
        total_indexed_pages: totalIndexedPages,
      })
    }

    // 3. Kreiranje novog zapisa ako knjiga još ne postoji u bazi knjižnice
    if (!title) {
      return NextResponse.json(
        { error: 'Polje "title" je obavezno za dodavanje nove knjige.' },
        { status: 400 }
      )
    }

    const newBookId = LibraryDB.insertBook({
      broj: inventoryBroj,
      naslov: title,
      autor: authors || null,
      izdavac: publisher || null,
      mjesto: placeOfPublication || null,
      godina: publishYear || null,
      stranice: pageCount,
      jezik: 'Hrvatski',
      signatura: signature || null,
      udk: udk || null,
      napomena: summary || null,
      cover_url: savedCoverUrl,
      is_digital: 1,
      is_digitized: 1,
      is_digital_only: 1,
      in_ai_index: 1,
      local_book_id: localBookId,
      google_file_search_doc_name: googleDocName,
      digital_page_count: pageCount,
      digital_metadata: mergedDigitalMetadata,
    })

    let pagesIndexed = 0
    if (incomingPages !== null && incomingPages.length > 0) {
      const pageRes = DigitalBookPagesDB.replaceBookPages(newBookId, incomingPages)
      pagesIndexed = pageRes.savedPages
    }
    const totalIndexedPages = DigitalBookPagesDB.countPagesForBook(newBookId)
    if (pagesIndexed > 0) {
      LibraryDB.updateBook(newBookId, {
        digital_metadata: {
          ...mergedDigitalMetadata,
          indexed_pages_count: totalIndexedPages,
        },
      })
    }

    const createdBook = LibraryDB.getBook(newBookId)

    try {
      DatabaseService.insertLog({
        userId: 'system-sync',
        userName: 'Digitalna knjižnica (Sync)',
        userRole: 'system',
        action: 'Sinkronizacija digitalne knjige',
        details: `Dodana nova digitalna knjiga #${createdBook.id} „${createdBook.naslov}” (local_book_id: ${localBookId || '—'}${pagesIndexed > 0 ? `, FTS5 stranica: ${pagesIndexed}` : ''})`,
      })
    } catch {}

    return NextResponse.json({
      status: 'ok',
      action: 'created',
      matched_by: null,
      library_book_id: createdBook.id,
      cover_url: createdBook.cover_url || null,
      pages_indexed: pagesIndexed,
      total_indexed_pages: totalIndexedPages,
    })
  } catch (error: any) {
    console.error('[Sync Digital Book] Error:', error)
    return NextResponse.json(
      { error: error?.message || 'Greška pri sinkronizaciji digitalne knjige.' },
      { status: 500 }
    )
  }
}
