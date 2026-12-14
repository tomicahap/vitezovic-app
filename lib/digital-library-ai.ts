import 'server-only'
import { GoogleGenAI, type GroundingChunk } from '@google/genai'
import { getAppDb, LibraryDB } from './database'
import { getCampaignSettings } from './mailcrawl/db'
import {
  executeWithGeminiModelFailover,
  getLastActiveGeminiModel,
  isAutoModelValue,
  normalizeGeminiModelId,
} from './gemini-model-manager'

const DEFAULT_STORE_NAME = 'fileSearchStores/rodoslovac-digitalna-knjizn-yqdolna35n11'
const DEFAULT_MODEL = 'auto'

export const DIGITAL_LIBRARY_SYSTEM_INSTRUCTION = [
  'Ti si stručni istraživački pomoćnik za digitalizirane knjige i rodoslovnu građu Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”.',
  'Odgovaraj isključivo na temelju pronađenih odlomaka iz digitaliziranih knjiga na hrvatskom jeziku, jasno, pregledno i opisno.',
  'Uz svaki podatak obvezno navedi naslov knjige i točnu referencu stranice u obliku: `Fizička knjiga: str. X | PDF: str. Y` (točno onako kako piše u oznakama unutar teksta).',
  'Ako se podatak spominje na više mjesta ili u više knjiga, pregledno navedi svako pojavljivanje sa zasebnom oznakom stranice.',
  'Ako u digitaliziranim knjigama nema traženog podatka, jasno reci da podatak nije pronađen u digitaliziranoj građi i nemoj nagađati.',
].join('\n')

export interface DigitalLibraryBookSummary {
  id: number
  broj: number | null
  naslov: string
  autor: string | null
  godina: string | null
  izdavac: string | null
  signatura: string | null
  cover_url: string | null
  digital_page_count: number | null
  google_file_search_doc_name: string | null
  local_book_id: string | null
  is_digital: number
  catalogUrl: string
}

export interface DigitalLibrarySourceChunk {
  index: number
  title: string
  text: string
  documentName: string | null
  uri: string | null
  pageNumber: number | null
  pageReferences: string[]
  book: DigitalLibraryBookSummary | null
}

export interface DigitalLibraryMatchedBook extends DigitalLibraryBookSummary {
  chunkCount: number
  pageReferences: string[]
}

export interface DigitalLibrarySearchResult {
  query: string
  answer: string
  model: string
  failoverOccurred?: boolean
  failoverNote?: string | null
  storeName: string
  tookMs: number
  filteredDocName: string | null
  filteredBook: DigitalLibraryBookSummary | null
  sources: DigitalLibrarySourceChunk[]
  matchedBooks: DigitalLibraryMatchedBook[]
  usage: {
    inputTokens: number
    outputTokens: number
    totalTokens: number
  } | null
}

export function resolveDigitalLibraryConfig() {
  let campaignSettings: Record<string, any> = {}
  try {
    campaignSettings = getCampaignSettings() || {}
  } catch {}

  const apiKey =
    (process.env.GEMINI_API_KEY || '').trim() ||
    String(campaignSettings.gemini_api_key || '').trim()

  const storeName = (
    process.env.GEMINI_FILE_SEARCH_STORE_NAME || DEFAULT_STORE_NAME
  ).trim()

  const model = normalizeGeminiModelId(
    process.env.GEMINI_SEARCH_MODEL || process.env.GEMINI_MODEL || DEFAULT_MODEL
  ) || DEFAULT_MODEL

  return {
    apiKey,
    storeName,
    model,
    hasApiKey: Boolean(apiKey),
    hasStoreName: Boolean(storeName),
  }
}

export function getDigitalLibraryStatusSummary() {
  const cfg = resolveDigitalLibraryConfig()
  let digitalBooksCount = 0
  let syncedWithGoogleDocCount = 0

  try {
    const db = getAppDb()
    const counts = db
      .prepare(
        `SELECT
           SUM(CASE WHEN COALESCE(is_digital, 0) = 1 THEN 1 ELSE 0 END) AS digital_count,
           SUM(CASE WHEN TRIM(COALESCE(google_file_search_doc_name, '')) != '' THEN 1 ELSE 0 END) AS gfs_count
         FROM library_books`
      )
      .get() as { digital_count?: number; gfs_count?: number } | undefined
    digitalBooksCount = Number(counts?.digital_count || 0)
    syncedWithGoogleDocCount = Number(counts?.gfs_count || 0)
  } catch {}

  const activeOrLastModel = isAutoModelValue(cfg.model)
    ? getLastActiveGeminiModel() || 'auto'
    : cfg.model

  return {
    configured: cfg.hasApiKey && cfg.hasStoreName,
    hasApiKey: cfg.hasApiKey,
    storeNameConfigured: cfg.hasStoreName,
    model: activeOrLastModel,
    configuredModel: cfg.model,
    digitalBooksCount,
    syncedWithGoogleDocCount,
  }
}

function normalizeMatchString(value?: string | null): string {
  return String(value || '')
    .replace(/\.(pdf|txt|md|docx?|json)$/i, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

function toBookSummary(book: any): DigitalLibraryBookSummary {
  return {
    id: Number(book.id),
    broj: book.broj !== null && book.broj !== undefined ? Number(book.broj) : null,
    naslov: String(book.naslov || 'Bez naslova'),
    autor: book.autor ? String(book.autor) : null,
    godina: book.godina ? String(book.godina) : null,
    izdavac: book.izdavac ? String(book.izdavac) : null,
    signatura: book.signatura ? String(book.signatura) : null,
    cover_url: book.cover_url ? String(book.cover_url) : null,
    digital_page_count:
      book.digital_page_count !== null && book.digital_page_count !== undefined
        ? Number(book.digital_page_count)
        : book.stranice !== null && book.stranice !== undefined
          ? Number(book.stranice)
          : null,
    google_file_search_doc_name: book.google_file_search_doc_name
      ? String(book.google_file_search_doc_name)
      : null,
    local_book_id: book.local_book_id ? String(book.local_book_id) : null,
    is_digital: Number(book.is_digital || 0),
    catalogUrl: `/library?bookId=${Number(book.id)}`,
  }
}

function extractPageReferences(text: string): string[] {
  const refs = new Set<string>()
  const fullPattern = /Fizička\s+knjiga:\s*str\.\s*[^|\n;)]+\|\s*PDF:\s*str\.\s*\d+/gi
  let match: RegExpExecArray | null
  while ((match = fullPattern.exec(text)) !== null) {
    refs.add(match[0].replace(/\s+/g, ' ').trim())
  }
  if (refs.size === 0) {
    const simplePattern = /\bstr\.\s*\d+(?:\s*[-–]\s*\d+)?/gi
    while ((match = simplePattern.exec(text)) !== null) {
      refs.add(match[0].replace(/\s+/g, ' ').trim())
    }
  }
  return Array.from(refs).slice(0, 8)
}

function extractDocShortId(docName?: string | null): string {
  const s = String(docName || '').trim()
  if (!s) return ''
  const parts = s.split('/documents/')
  if (parts.length > 1 && parts[1]) return parts[1].trim()
  const segments = s.split('/')
  return segments[segments.length - 1]?.trim() || ''
}

function escapeMetadataFilterValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

async function resolveMetadataFilterForDoc(
  ai: GoogleGenAI,
  googleDocName: string
): Promise<string | undefined> {
  if (!googleDocName.startsWith('fileSearchStores/')) return undefined
  try {
    const doc = await ai.fileSearchStores.documents.get({ name: googleDocName })
    const metaList = Array.isArray(doc?.customMetadata) ? doc.customMetadata : []
    if (metaList.length === 0) return undefined

    const preferredOrder = ['local_book_id', 'book_id', 'google_file_search_doc_name', 'file_name', 'title']
    const sorted = [...metaList].sort((a, b) => {
      const idxA = preferredOrder.indexOf(String(a.key || ''))
      const idxB = preferredOrder.indexOf(String(b.key || ''))
      const rankA = idxA === -1 ? 99 : idxA
      const rankB = idxB === -1 ? 99 : idxB
      return rankA - rankB
    })

    for (const entry of sorted) {
      const key = String(entry.key || '').trim()
      if (!key || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(key)) continue
      if (typeof entry.stringValue === 'string' && entry.stringValue.trim()) {
        return `${key} = "${escapeMetadataFilterValue(entry.stringValue.trim())}"`
      }
      if (typeof entry.numericValue === 'number' && Number.isFinite(entry.numericValue)) {
        return `${key} = ${entry.numericValue}`
      }
    }
  } catch (err) {
    console.warn('[Digital Library AI] Nije moguće dohvatiti metadata dokumenta za filter:', err)
  }
  return undefined
}

function matchChunkToBook(
  chunk: GroundingChunk,
  allBooks: any[],
  filteredBook: any | null
): DigitalLibraryBookSummary | null {
  const ctx = chunk.retrievedContext
  if (!ctx) return filteredBook ? toBookSummary(filteredBook) : null

  const candidateDocNames = [
    ctx.documentName,
    ctx.uri,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean)

  const customMetaValues: Record<string, string> = {}
  if (Array.isArray(ctx.customMetadata)) {
    for (const item of ctx.customMetadata) {
      const k = String(item?.key || '').trim().toLowerCase()
      const v =
        typeof item?.stringValue === 'string'
          ? item.stringValue.trim()
          : typeof item?.numericValue === 'number'
            ? String(item.numericValue)
            : ''
      if (k && v) customMetaValues[k] = v
    }
  }

  // 1. Točno podudaranje google_file_search_doc_name ili kratkog ID-a dokumenta
  for (const docRef of [
    ...candidateDocNames,
    customMetaValues.google_file_search_doc_name,
    customMetaValues.doc_name,
  ].filter(Boolean)) {
    const shortRef = extractDocShortId(docRef)
    const exact = allBooks.find((b) => {
      const bDoc = String(b.google_file_search_doc_name || '').trim()
      if (!bDoc) return false
      if (bDoc === docRef) return true
      const bShort = extractDocShortId(bDoc)
      return Boolean(shortRef && bShort && bShort === shortRef)
    })
    if (exact) return toBookSummary(exact)
  }

  // 2. Podudaranje po local_book_id
  const metaLocalId = customMetaValues.local_book_id || customMetaValues.book_id
  if (metaLocalId) {
    const byLocal = allBooks.find(
      (b) => String(b.local_book_id || '').trim() === metaLocalId
    )
    if (byLocal) return toBookSummary(byLocal)
  }

  // 3. Podudaranje po naslovu dokumenta / URI-ju
  const titleNorm = normalizeMatchString(ctx.title || customMetaValues.title || customMetaValues.file_name)
  if (titleNorm && titleNorm.length >= 3) {
    const exactTitle = allBooks.find((b) => normalizeMatchString(b.naslov) === titleNorm)
    if (exactTitle) return toBookSummary(exactTitle)

    const partialTitle = allBooks.find((b) => {
      const bookNorm = normalizeMatchString(b.naslov)
      return (
        bookNorm.length >= 4 &&
        (bookNorm.includes(titleNorm) || titleNorm.includes(bookNorm))
      )
    })
    if (partialTitle) return toBookSummary(partialTitle)
  }

  // Ako je korisnik filtrirao točno jednu knjigu, fallback na tu knjigu
  if (filteredBook) {
    return toBookSummary(filteredBook)
  }

  return null
}

export async function searchDigitalLibraryWithGemini(params: {
  query: string
  googleDocName?: string | null
}): Promise<DigitalLibrarySearchResult> {
  const query = String(params.query || '').trim()
  if (!query) {
    throw new Error('Upit za pretragu ne može biti prazan.')
  }

  const cfg = resolveDigitalLibraryConfig()
  if (!cfg.hasApiKey) {
    const err: any = new Error(
      'GEMINI_API_KEY nije konfiguriran na poslužitelju. Dodajte ga u .env datoteku.'
    )
    err.statusCode = 503
    throw err
  }
  if (!cfg.hasStoreName) {
    const err: any = new Error(
      'GEMINI_FILE_SEARCH_STORE_NAME nije konfiguriran na poslužitelju.'
    )
    err.statusCode = 503
    throw err
  }

  const googleDocName = String(params.googleDocName || '').trim() || null
  const db = getAppDb()
  const allBooks = LibraryDB.getAllBooks()

  let filteredBookRow: any = null
  if (googleDocName) {
    filteredBookRow = db
      .prepare('SELECT * FROM library_books WHERE google_file_search_doc_name = ? LIMIT 1')
      .get(googleDocName)
    if (!filteredBookRow) {
      const shortId = extractDocShortId(googleDocName)
      if (shortId) {
        filteredBookRow = allBooks.find(
          (b) => extractDocShortId(b.google_file_search_doc_name) === shortId
        )
      }
    }
  }

  const ai = new GoogleGenAI({ apiKey: cfg.apiKey })
  const startedAt = Date.now()

  const metadataFilter = googleDocName
    ? await resolveMetadataFilterForDoc(ai, googleDocName)
    : undefined

  const userPrompt = filteredBookRow
    ? [
        `Pretražuj isključivo odabranu knjigu: „${filteredBookRow.naslov}”${
          filteredBookRow.autor ? ` (autor: ${filteredBookRow.autor})` : ''
        }${filteredBookRow.godina ? ` (${filteredBookRow.godina})` : ''}.`,
        `Referenca dokumenta: ${googleDocName}.`,
        `Korisničko pitanje: ${query}`,
      ].join('\n')
    : query

  const failoverOutcome = await executeWithGeminiModelFailover({
    apiKey: cfg.apiKey,
    preferredModel: cfg.model,
    requireFileSearch: true,
    operation: 'digital_library_search',
    runAttempt: async (candidateModel) => {
      const resp = await ai.models.generateContent({
        model: candidateModel,
        contents: userPrompt,
        config: {
          systemInstruction: DIGITAL_LIBRARY_SYSTEM_INSTRUCTION,
          temperature: 0.2,
          tools: [
            {
              fileSearch: {
                fileSearchStoreNames: [cfg.storeName],
                ...(metadataFilter ? { metadataFilter } : {}),
              },
            },
          ],
        },
      })
      return { ok: true, data: resp }
    },
  })

  if (!failoverOutcome.ok) {
    const err: any = new Error(failoverOutcome.reason)
    err.statusCode = failoverOutcome.statusCode || 502
    throw err
  }

  const response = failoverOutcome.data
  const usedModel = failoverOutcome.model
  const failoverNote = failoverOutcome.failoverOccurred
    ? failoverOutcome.failoverEvents
        .map((e) => `${e.fromModel} (HTTP ${e.statusCode}) → ${e.toModel || usedModel}`)
        .join('; ')
    : null
  const tookMs = Date.now() - startedAt
  const answer = String(response.text || '').trim()
  const candidate = response.candidates?.[0]
  const rawChunks = candidate?.groundingMetadata?.groundingChunks || []

  // Prioritiziraj digitalne knjige pri uparivanju naslova
  const sortedBooksForMatching = [...allBooks].sort((a, b) => {
    const scoreA = (Number(a.is_digital || 0) === 1 ? 2 : 0) + (a.google_file_search_doc_name ? 4 : 0)
    const scoreB = (Number(b.is_digital || 0) === 1 ? 2 : 0) + (b.google_file_search_doc_name ? 4 : 0)
    return scoreB - scoreA
  })

  const sources: DigitalLibrarySourceChunk[] = []
  const matchedBooksMap = new Map<number, DigitalLibraryMatchedBook>()

  rawChunks.forEach((chunk, idx) => {
    const ctx = chunk?.retrievedContext
    if (!ctx) return

    const text = String(ctx.text || '').trim()
    const matchedBook = matchChunkToBook(chunk, sortedBooksForMatching, filteredBookRow)
    const pageRefs = extractPageReferences(text)
    if (pageRefs.length === 0 && typeof ctx.pageNumber === 'number' && ctx.pageNumber > 0) {
      pageRefs.push(`str. ${ctx.pageNumber}`)
    }

    const title =
      String(ctx.title || '').trim() ||
      matchedBook?.naslov ||
      extractDocShortId(ctx.documentName || ctx.uri) ||
      `Izvor ${idx + 1}`

    sources.push({
      index: sources.length + 1,
      title,
      text,
      documentName: ctx.documentName ? String(ctx.documentName) : null,
      uri: ctx.uri ? String(ctx.uri) : null,
      pageNumber: typeof ctx.pageNumber === 'number' ? ctx.pageNumber : null,
      pageReferences: pageRefs,
      book: matchedBook,
    })

    if (matchedBook) {
      const existing = matchedBooksMap.get(matchedBook.id)
      if (existing) {
        existing.chunkCount += 1
        existing.pageReferences = Array.from(
          new Set([...existing.pageReferences, ...pageRefs])
        )
      } else {
        matchedBooksMap.set(matchedBook.id, {
          ...matchedBook,
          chunkCount: 1,
          pageReferences: pageRefs,
        })
      }
    }
  })

  const usageMeta = response.usageMetadata
  const usage = usageMeta
    ? {
        inputTokens: Number(usageMeta.promptTokenCount || 0),
        outputTokens: Number(usageMeta.candidatesTokenCount || 0),
        totalTokens: Number(usageMeta.totalTokenCount || 0),
      }
    : null

  return {
    query,
    answer:
      answer ||
      'Podatak nije pronađen u digitaliziranoj građi za zadani upit.',
    model: usedModel,
    failoverOccurred: failoverOutcome.failoverOccurred,
    failoverNote,
    storeName: cfg.storeName,
    tookMs,
    filteredDocName: googleDocName,
    filteredBook: filteredBookRow ? toBookSummary(filteredBookRow) : null,
    sources,
    matchedBooks: Array.from(matchedBooksMap.values()),
    usage,
  }
}

export interface GoogleStoreSyncResult {
  status: 'ok'
  storeName: string
  totalInGoogleStore: number
  createdCount: number
  linkedExistingCount: number
  alreadySyncedCount: number
}

function cleanDisplayNameToTitle(raw?: string | null, fallbackId?: string): string {
  const cleaned = String(raw || '')
    .replace(/\.(pdf|txt|md|docx?|json)$/i, '')
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (cleaned) return cleaned
  return fallbackId || 'Digitalna knjiga'
}

export async function syncBooksFromGoogleFileSearch(): Promise<GoogleStoreSyncResult> {
  const cfg = resolveDigitalLibraryConfig()
  if (!cfg.hasApiKey) {
    const err: any = new Error(
      'GEMINI_API_KEY nije konfiguriran na poslužitelju. Dodajte ga u .env datoteku.'
    )
    err.statusCode = 503
    throw err
  }
  if (!cfg.hasStoreName) {
    const err: any = new Error(
      'GEMINI_FILE_SEARCH_STORE_NAME nije konfiguriran na poslužitelju.'
    )
    err.statusCode = 503
    throw err
  }

  const ai = new GoogleGenAI({ apiKey: cfg.apiKey })
  const pager = await ai.fileSearchStores.documents.list({
    parent: cfg.storeName,
    config: { pageSize: 20 },
  })

  const db = getAppDb()
  let allBooks = LibraryDB.getAllBooks()

  let totalInGoogleStore = 0
  let createdCount = 0
  let linkedExistingCount = 0
  let alreadySyncedCount = 0

  for await (const doc of pager) {
    const docName = String(doc?.name || '').trim()
    if (!docName) continue
    totalInGoogleStore += 1

    const meta: Record<string, string> = {}
    const listMeta: Record<string, string[]> = {}
    if (Array.isArray(doc.customMetadata)) {
      for (const item of doc.customMetadata) {
        const key = String(item?.key || '').trim().toLowerCase()
        if (!key) continue
        if (typeof item?.stringValue === 'string' && item.stringValue.trim()) {
          meta[key] = item.stringValue.trim()
        } else if (typeof item?.numericValue === 'number' && Number.isFinite(item.numericValue)) {
          meta[key] = String(item.numericValue)
        } else if (Array.isArray(item?.stringListValue?.values)) {
          const vals = item.stringListValue.values
            .map((v) => String(v || '').trim())
            .filter(Boolean)
          if (vals.length > 0) {
            listMeta[key] = vals
            meta[key] = vals.join(', ')
          }
        }
      }
    }

    const localBookId = meta.local_book_id || meta.book_id || null
    const resolvedTitle =
      meta.title ||
      cleanDisplayNameToTitle(doc.displayName, extractDocShortId(docName))
    const authors = meta.authors || meta.author || ''
    const publishYear = meta.publish_year || meta.year || ''
    const publisher = meta.publisher || ''
    const placeOfPublication = meta.place_of_publication || meta.place || ''
    const signature = meta.signature || ''
    const inventoryRaw = meta.inventory_number || ''
    const inventoryBroj =
      inventoryRaw && /^\d+$/.test(inventoryRaw) ? Number.parseInt(inventoryRaw, 10) : null
    const udk = meta.udk || ''
    const pageCountRaw = meta.page_count || meta.pages || ''
    const pageCountNum = Number(pageCountRaw)
    const pageCount =
      Number.isFinite(pageCountNum) && pageCountNum > 0 ? Math.trunc(pageCountNum) : null

    // 1. Traženje postojećeg zapisa
    let existingBook: any = allBooks.find(
      (b) => String(b.google_file_search_doc_name || '').trim() === docName
    )
    const hadSameGoogleDoc = Boolean(existingBook)

    if (!existingBook && localBookId) {
      existingBook = allBooks.find(
        (b) => String(b.local_book_id || '').trim() === localBookId
      )
    }

    if (!existingBook && signature) {
      const sigLower = signature.trim().toLowerCase()
      existingBook = allBooks.find(
        (b) => String(b.signatura || '').trim().toLowerCase() === sigLower
      )
    }

    if (!existingBook) {
      const targetNorm = normalizeMatchString(resolvedTitle)
      if (targetNorm.length >= 4) {
        existingBook = allBooks.find(
          (b) => normalizeMatchString(b.naslov) === targetNorm
        )
      }
    }

    const nowIso = new Date().toISOString()
    const googleMetaPatch: Record<string, any> = {
      ...(doc.displayName ? { google_display_name: doc.displayName } : {}),
      ...(doc.state ? { google_state: String(doc.state) } : {}),
      ...(doc.mimeType ? { google_mime_type: doc.mimeType } : {}),
      ...(doc.sizeBytes ? { google_size_bytes: doc.sizeBytes } : {}),
      ...(udk ? { udk } : {}),
      ...(inventoryRaw ? { inventory_number: inventoryRaw } : {}),
      ...(listMeta.keywords ? { keywords: listMeta.keywords } : {}),
      ...(listMeta.surnames ? { surnames: listMeta.surnames } : {}),
      ...(listMeta.places ? { places: listMeta.places } : {}),
      synced_from_google_at: nowIso,
    }

    if (existingBook) {
      const prevMeta =
        existingBook.digital_metadata && typeof existingBook.digital_metadata === 'object'
          ? existingBook.digital_metadata
          : {}
      const updates: Record<string, any> = {
        is_digital: 1,
        is_digitized: 1,
        google_file_search_doc_name: docName,
        digital_metadata: {
          ...prevMeta,
          ...googleMetaPatch,
        },
      }

      if (localBookId && !existingBook.local_book_id) {
        updates.local_book_id = localBookId
      }
      if (pageCount !== null && !existingBook.digital_page_count) {
        updates.digital_page_count = pageCount
      }
      // Nikada ne briše niti gazi postojeće fizičke podatke — popunjava samo prazna polja
      if (authors && !String(existingBook.autor || '').trim()) updates.autor = authors
      if (publishYear && !String(existingBook.godina || '').trim()) updates.godina = publishYear
      if (publisher && !String(existingBook.izdavac || '').trim()) updates.izdavac = publisher
      if (placeOfPublication && !String(existingBook.mjesto || '').trim()) updates.mjesto = placeOfPublication
      if (signature && !String(existingBook.signatura || '').trim()) updates.signatura = signature
      if (udk && !String(existingBook.udk || '').trim()) updates.udk = udk
      if (pageCount !== null && !existingBook.stranice) updates.stranice = pageCount

      LibraryDB.updateBook(Number(existingBook.id), updates)

      if (hadSameGoogleDoc) {
        alreadySyncedCount += 1
      } else {
        linkedExistingCount += 1
      }
      const updated = LibraryDB.getBook(Number(existingBook.id))
      allBooks = allBooks.map((b) => (b.id === updated.id ? updated : b))
    } else {
      const newId = LibraryDB.insertBook({
        broj: inventoryBroj && inventoryBroj > 0 ? inventoryBroj : null,
        naslov: resolvedTitle,
        autor: authors || null,
        izdavac: publisher || null,
        mjesto: placeOfPublication || null,
        godina: publishYear || null,
        stranice: pageCount,
        jezik: 'Hrvatski',
        signatura: signature || null,
        udk: udk || null,
        is_digital: 1,
        is_digitized: 1,
        is_digital_only: 1,
        local_book_id: localBookId,
        google_file_search_doc_name: docName,
        digital_page_count: pageCount,
        digital_metadata: googleMetaPatch,
      })
      createdCount += 1
      const inserted = db.prepare('SELECT * FROM library_books WHERE id = ?').get(newId)
      if (inserted) {
        allBooks.push(LibraryDB.getBook(newId))
      }
    }
  }

  return {
    status: 'ok',
    storeName: cfg.storeName,
    totalInGoogleStore,
    createdCount,
    linkedExistingCount,
    alreadySyncedCount,
  }
}
