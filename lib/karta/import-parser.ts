import 'server-only'
import * as XLSX from 'xlsx'
import type Database from 'better-sqlite3'
import {
  allocateNextIrCode,
  getKartaDb,
  parseIrNumber,
  replaceEntrySurnames,
  syncIrCounterAtLeast,
} from './db'
import {
  AMBIG_PLACE_RE,
  cleanCountry,
  cleanEmailInput,
  cleanWs,
  normalizeHr,
  normalizeParishName,
  normalizePersonName,
  normalizePlaceName,
  parseHrDate,
  parseReligions,
  parseSources,
  parseSurnames,
  validateSinglePlaceName,
  type SurnameToken,
} from './normalize'

export const COLUMN_ALIASES: Record<string, string[]> = {
  ir_code: ['oznaka istraživača', 'oznaka istrazivaca', 'ir_code', 'ir', 'šifra', 'sifra'],
  entry_date: ['datum upisa', 'submission date', 'entry_date', 'datum'],
  first_name: ['ime', 'first_name', 'first name'],
  last_name: ['prezime', 'last_name', 'last name'],
  email: ['e-mail', 'email', 'mail', 'e-pošta', 'e-posta'],
  phone: ['broj telefona', 'telefon', 'phone', 'mobitel'],
  start_year: [
    'od kada se bavite rodoslovljem?',
    'od kada se bavite rodoslovljem',
    'godina početka',
    'start_year',
  ],
  country: ['država', 'drzava', 'country'],
  place_name: ['mjesto', 'place_name', 'place', 'lokacija'],
  geocode_query: ['geocode upit', 'geocode_query'],
  parish: ['župa', 'zupa', 'parish'],
  religion: ['vjera', 'religion', 'religija'],
  surnames: ['prezimena', 'surnames', 'surnames_raw'],
  sources: ['izvori podataka', 'izvori', 'sources'],
  latitude: ['latitude', 'lat'],
  longitude: ['longitude', 'lon', 'lng'],
  coord_source: ['izvor koordinata', 'coord_source'],
  geocode_precision: ['preciznost', 'geocode_precision'],
  status: ['status'],
  review_note: ['napomena za provjeru', 'review_note', 'napomena'],
}

export const IMPORT_FIELD_LABELS: Record<string, string> = {
  ir_code: 'Oznaka istraživača (IR-)',
  entry_date: 'Datum upisa',
  first_name: 'Ime *',
  last_name: 'Prezime *',
  email: 'E-mail *',
  phone: 'Broj telefona',
  start_year: 'Godina početka',
  country: 'Država *',
  place_name: 'Mjesto *',
  geocode_query: 'Geocode upit',
  parish: 'Župa',
  religion: 'Vjera *',
  surnames: 'Prezimena',
  sources: 'Izvori podataka',
  latitude: 'Latitude',
  longitude: 'Longitude',
  coord_source: 'Izvor koordinata',
  geocode_precision: 'Preciznost',
  status: 'Status',
  review_note: 'Napomena za provjeru',
}

export interface ImportIssue {
  row: number | null
  severity: 'ERROR' | 'WARNING' | 'INFO'
  field: string
  message: string
}

export interface ParsedImportRow {
  row_number: number
  valid: boolean
  ir_code: string | null
  first_name: string
  last_name: string
  email: string
  phone: string | null
  start_year: number | null
  entry_date: string | null
  country: string
  place_name: string
  place_norm: string
  geocode_query: string
  parish: string | null
  parish_norm: string | null
  religions: string[]
  surnames_raw: string | null
  surnames_tokens: SurnameToken[]
  sources: string[]
  latitude: number | null
  longitude: number | null
  coord_source: string
  geocode_precision: string
  status: 'ACTIVE' | 'HIDDEN' | 'NEEDS_REVIEW'
  review_note: string | null
}

export interface ParsedTabularResult {
  ok: boolean
  sheet: string
  all_sheets: string[]
  columns_found: string[]
  mapping: Record<string, string>
  total_rows: number
  valid_rows: number
  error_count: number
  warning_count: number
  issues: ImportIssue[]
  rows: ParsedImportRow[]
}

export type DuplicateStrategy = 'SKIP' | 'UPDATE' | 'IMPORT_REVIEW'

export interface DryRunRowPreview extends ParsedImportRow {
  action: 'NEW_RESEARCHER_NEW_ENTRY' | 'EXISTING_RESEARCHER_NEW_ENTRY' | 'DUPLICATE_SKIP' | 'DUPLICATE_UPDATE' | 'DUPLICATE_REVIEW' | 'ERROR'
  matched_ir_code: string | null
  row_issues: ImportIssue[]
}

export interface DryRunResult {
  parsed: Omit<ParsedTabularResult, 'rows'>
  duplicate_strategy: DuplicateStrategy
  summary: {
    total_rows: number
    new_researchers: number
    existing_researchers: number
    new_entries: number
    duplicates: number
    warnings: number
    errors: number
  }
  preview_rows: DryRunRowPreview[]
}

function decodeCsvBuffer(buf: Buffer): string {
  // Pokušaj UTF-8 (s ili bez BOM-a); ako sadrži replacement znakove, koristi windows-1250 pa latin1
  const utf8 = buf.toString('utf8').replace(/^\uFEFF/, '')
  if (!utf8.includes('\uFFFD')) {
    return utf8
  }
  try {
    const dec = new TextDecoder('windows-1250')
    return dec.decode(buf)
  } catch {
    return buf.toString('latin1')
  }
}

export function autoMapColumns(columns: string[]): Record<string, string> {
  const normCols = new Map<string, string>()
  for (const col of columns) {
    const key = cleanWs(col).toLowerCase()
    if (key && !normCols.has(key)) normCols.set(key, col)
  }
  const mapping: Record<string, string> = {}
  for (const [field, aliases] of Object.entries(COLUMN_ALIASES)) {
    for (const a of aliases) {
      const hit = normCols.get(a)
      if (hit) {
        mapping[field] = hit
        break
      }
    }
  }
  return mapping
}

export function parseTabularBuffer(
  buffer: Buffer,
  filename: string,
  options?: { sheetName?: string | null; customMapping?: Record<string, string> | null }
): ParsedTabularResult {
  const ext = filename.toLowerCase().slice(filename.lastIndexOf('.'))
  let wb: XLSX.WorkBook
  if (ext === '.csv') {
    const text = decodeCsvBuffer(buffer)
    wb = XLSX.read(text, { type: 'string', raw: false })
  } else {
    wb = XLSX.read(buffer, { type: 'buffer', cellDates: false })
  }

  const allSheets = wb.SheetNames || []
  let chosen = options?.sheetName || ''
  if (!chosen || !allSheets.includes(chosen)) {
    for (const pref of ['Cisti_Podaci', 'HDA ODBOR']) {
      if (allSheets.includes(pref)) {
        chosen = pref
        break
      }
    }
    if (!chosen) chosen = allSheets[0] || 'Sheet1'
  }

  const sheet = wb.Sheets[chosen]
  const rawJson = sheet
    ? (XLSX.utils.sheet_to_json(sheet, { defval: null, raw: true }) as Array<Record<string, any>>)
    : []

  const columnsFound = sheet
    ? (() => {
        const headerRows = XLSX.utils.sheet_to_json(sheet, { header: 1, range: 0 }) as any[][]
        return Array.isArray(headerRows[0])
          ? headerRows[0].map((x) => cleanWs(x)).filter(Boolean)
          : Object.keys(rawJson[0] || {})
      })()
    : []

  // Osiguraj da mapiramo stvarne ključeve iz sheet_to_json (koji mogu imati tab/razmake)
  const sampleKeys = rawJson.length > 0 ? Object.keys(rawJson[0]) : columnsFound
  const mapping = autoMapColumns(sampleKeys)
  if (options?.customMapping) {
    for (const [k, v] of Object.entries(options.customMapping)) {
      if (v && sampleKeys.includes(v)) {
        mapping[k] = v
      }
    }
  }

  const requiredFields = ['first_name', 'last_name', 'email', 'country', 'place_name', 'religion']
  const missingCols = requiredFields.filter((f) => !mapping[f])
  if (missingCols.length > 0) {
    return {
      ok: false,
      sheet: chosen,
      all_sheets: allSheets,
      columns_found: sampleKeys,
      mapping,
      total_rows: rawJson.length,
      valid_rows: 0,
      error_count: missingCols.length,
      warning_count: 0,
      issues: missingCols.map((f) => ({
        row: null,
        severity: 'ERROR',
        field: f,
        message: `Nedostaje obavezni stupac: ${IMPORT_FIELD_LABELS[f] || f}`,
      })),
      rows: [],
    }
  }

  const rows: ParsedImportRow[] = []
  const issues: ImportIssue[] = []
  const validCoordSources = new Set([
    'KMZ_L9_EXACT',
    'KMZ_L9_ALIAS',
    'KMZ_L9_SAME_PLACE',
    'KMZ_AUX_FS',
    'NOMINATIM',
    'MANUAL_PIN',
    'MISSING',
  ])
  const validPrecisions = new Set(['EXACT', 'APPROX', 'MULTI_PLACE', 'MANUAL', 'MISSING'])

  rawJson.forEach((r, idx) => {
    const rowNum = idx + 2
    const get = (field: string) => {
      const col = mapping[field]
      return col ? r[col] : null
    }

    // Preskoči potpuno prazne retke
    const anyVal = Object.values(r).some((v) => v !== null && v !== undefined && String(v).trim() !== '')
    if (!anyVal) return

    const email = cleanEmailInput(get('email'))
    const first_name = normalizePersonName(get('first_name'))
    const last_name = normalizePersonName(get('last_name'))
    const country = cleanCountry(get('country'))
    const place_name = normalizePlaceName(get('place_name'))
    const irRaw = cleanWs(get('ir_code')).toUpperCase()
    const ir_code = irRaw || null
    let phone = cleanWs(get('phone')) || null
    if (phone && /^\d+$/.test(phone) && /^9\d{7,9}$/.test(phone)) {
      // Čuvamo izvornu vrijednost ali dajemo upozorenje
    }
    const parish = normalizeParishName(get('parish')) || null
    const religions = parseReligions(get('religion'))
    const { raw: surnamesRaw, tokens: surnames_tokens } = parseSurnames(get('surnames'))
    const sources = parseSources(get('sources'))
    const entry_date = parseHrDate(get('entry_date')) || null
    const geocode_query =
      cleanWs(get('geocode_query')) ||
      (country.toLowerCase() === 'ostale zemlje' ? place_name : `${place_name}, ${country}`)

    const rowErrors: Array<{ severity: 'ERROR' | 'WARNING'; field: string; message: string }> = []

    if (!first_name || !last_name) {
      rowErrors.push({
        severity: 'ERROR',
        field: 'first_name',
        message: 'Nedostaje ime ili prezime istraživača',
      })
    }
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      rowErrors.push({
        severity: 'ERROR',
        field: 'email',
        message: `Neispravan e-mail: '${email}'`,
      })
    }
    if (!country || !place_name) {
      rowErrors.push({
        severity: 'ERROR',
        field: 'place_name',
        message: 'Nedostaje država ili mjesto',
      })
    }
    if (religions.length === 0) {
      rowErrors.push({
        severity: 'WARNING',
        field: 'religion',
        message: 'Nedostaje vjera',
      })
    }

    let start_year: number | null = null
    const rawSy = get('start_year')
    if (rawSy !== null && rawSy !== undefined && String(rawSy).trim() !== '') {
      const syNum = Number(String(rawSy).replace(',', '.').trim())
      if (Number.isFinite(syNum)) {
        const syInt = Math.floor(syNum)
        if (syInt >= 1930 && syInt <= 2030) {
          start_year = syInt
        } else {
          rowErrors.push({
            severity: 'WARNING',
            field: 'start_year',
            message: `Neuobičajena godina početka: ${syInt}`,
          })
        }
      } else {
        rowErrors.push({
          severity: 'WARNING',
          field: 'start_year',
          message: `Nevažeća godina početka: '${rawSy}'`,
        })
      }
    }

    if (phone && /^9\d/.test(phone)) {
      rowErrors.push({
        severity: 'WARNING',
        field: 'phone',
        message: 'Broj telefona možda nema vodeću nulu',
      })
    }

    let latitude: number | null = null
    let longitude: number | null = null
    const rawLat = get('latitude')
    const rawLon = get('longitude')
    const hasLat = rawLat !== null && rawLat !== undefined && String(rawLat).trim() !== ''
    const hasLon = rawLon !== null && rawLon !== undefined && String(rawLon).trim() !== ''
    if (hasLat || hasLon) {
      const latN = Number(String(rawLat ?? '').replace(',', '.').trim())
      const lonN = Number(String(rawLon ?? '').replace(',', '.').trim())
      if (
        Number.isFinite(latN) &&
        Number.isFinite(lonN) &&
        latN >= -90 &&
        latN <= 90 &&
        lonN >= -180 &&
        lonN <= 180
      ) {
        latitude = latN
        longitude = lonN
      } else {
        rowErrors.push({
          severity: 'WARNING',
          field: 'latitude',
          message: 'Nevažeće koordinate — bit će zanemarene',
        })
      }
    }

    const singlePlaceCheck = validateSinglePlaceName(place_name)
    const isAmbig = Boolean(
      place_name &&
      (!singlePlaceCheck.valid || AMBIG_PLACE_RE.test(place_name)) &&
      latitude === null
    )
    if (!singlePlaceCheck.valid) {
      rowErrors.push({
        severity: 'WARNING',
        field: 'place_name',
        message: 'Otkriveno je više naziva mjesta ili opisni unos — preporuča se svako mjesto unijeti zasebno i ručno provjeriti pin',
      })
    } else if (isAmbig) {
      rowErrors.push({
        severity: 'WARNING',
        field: 'place_name',
        message: 'Opisno ili višestruko mjesto — preporuča se ručna provjera pina',
      })
    }

    for (const e of rowErrors) {
      issues.push({ row: rowNum, severity: e.severity, field: e.field, message: e.message })
    }

    const hasHardError = rowErrors.some((e) => e.severity === 'ERROR')
    const rawStatus = cleanWs(get('status')).toUpperCase()
    const status: 'ACTIVE' | 'HIDDEN' | 'NEEDS_REVIEW' =
      rawStatus === 'ACTIVE' || rawStatus === 'HIDDEN' || rawStatus === 'NEEDS_REVIEW'
        ? rawStatus
        : isAmbig
          ? 'NEEDS_REVIEW'
          : 'ACTIVE'

    const rawCoordSrc = cleanWs(get('coord_source')).toUpperCase()
    const coord_source = validCoordSources.has(rawCoordSrc)
      ? rawCoordSrc
      : latitude !== null && longitude !== null
        ? 'MANUAL_PIN'
        : 'MISSING'

    const rawPrec = cleanWs(get('geocode_precision')).toUpperCase()
    const geocode_precision = validPrecisions.has(rawPrec)
      ? rawPrec
      : latitude !== null && longitude !== null
        ? 'MANUAL'
        : isAmbig
          ? 'MULTI_PLACE'
          : 'MISSING'

    const review_note =
      cleanWs(get('review_note')) ||
      (isAmbig ? 'Opisno/višestruko mjesto — provjeriti pin' : null)

    rows.push({
      row_number: rowNum,
      valid: !hasHardError,
      ir_code,
      first_name,
      last_name,
      email,
      phone,
      start_year,
      entry_date,
      country,
      place_name,
      place_norm: normalizeHr(place_name),
      geocode_query,
      parish,
      parish_norm: parish ? normalizeHr(parish) : null,
      religions,
      surnames_raw: surnamesRaw || null,
      surnames_tokens,
      sources,
      latitude,
      longitude,
      coord_source,
      geocode_precision,
      status,
      review_note,
    })
  })

  return {
    ok: true,
    sheet: chosen,
    all_sheets: allSheets,
    columns_found: sampleKeys,
    mapping,
    total_rows: rows.length,
    valid_rows: rows.filter((x) => x.valid).length,
    error_count: issues.filter((i) => i.severity === 'ERROR').length,
    warning_count: issues.filter((i) => i.severity === 'WARNING').length,
    issues,
    rows,
  }
}

export function runDryRunPreview(
  parsed: ParsedTabularResult,
  duplicateStrategy: DuplicateStrategy = 'SKIP',
  conn?: Database.Database
): DryRunResult {
  const db = conn || getKartaDb()

  const existingResearchers = db
    .prepare('SELECT id, ir_code, email FROM map_researchers')
    .all() as Array<{ id: number; ir_code: string; email: string }>

  const resByIr = new Map<string, number>()
  const resByEmail = new Map<string, { id: number; ir_code: string }>()
  for (const r of existingResearchers) {
    resByIr.set(r.ir_code.toUpperCase(), r.id)
    const em = r.email.trim().toLowerCase()
    if (!resByEmail.has(em)) {
      resByEmail.set(em, { id: r.id, ir_code: r.ir_code })
    }
  }

  const existingEntries = db
    .prepare(
      `SELECT id, researcher_id, place_norm, COALESCE(parish_norm, '') as parish_norm_val, COALESCE(surnames_raw, '') as surnames_raw_val
       FROM map_research_entries`
    )
    .all() as Array<{ id: number; researcher_id: number; place_norm: string; parish_norm_val: string; surnames_raw_val: string }>

  const entryKeySet = new Set<string>()
  for (const e of existingEntries) {
    entryKeySet.add(`${e.researcher_id}|${e.place_norm}|${e.parish_norm_val}|${e.surnames_raw_val}`)
  }

  const issuesByRow = new Map<number, ImportIssue[]>()
  for (const iss of parsed.issues) {
    if (iss.row === null) continue
    const list = issuesByRow.get(iss.row) || []
    list.push(iss)
    issuesByRow.set(iss.row, list)
  }

  const seenNewEmails = new Set<string>()
  const seenNewIrs = new Set<string>()
  const existingMatchedSet = new Set<string>()
  let newEntries = 0
  let duplicates = 0
  let hardErrors = 0

  const preview_rows: DryRunRowPreview[] = parsed.rows.map((row) => {
    const row_issues = issuesByRow.get(row.row_number) || []
    if (!row.valid) {
      hardErrors++
      return { ...row, action: 'ERROR', matched_ir_code: null, row_issues }
    }

    let matchedId: number | null = null
    let matchedIr: string | null = null

    if (row.ir_code && resByIr.has(row.ir_code.toUpperCase())) {
      matchedId = resByIr.get(row.ir_code.toUpperCase())!
      matchedIr = row.ir_code.toUpperCase()
    } else if (!row.ir_code && resByEmail.has(row.email)) {
      const m = resByEmail.get(row.email)!
      matchedId = m.id
      matchedIr = m.ir_code
    } else if (row.ir_code && !resByIr.has(row.ir_code.toUpperCase())) {
      // Novi eksplicitni IR-
      seenNewIrs.add(row.ir_code.toUpperCase())
      newEntries++
      return { ...row, action: 'NEW_RESEARCHER_NEW_ENTRY', matched_ir_code: row.ir_code, row_issues }
    } else {
      // Novi istraživač bez IR- (grupiraj po istom e-mailu)
      seenNewEmails.add(row.email)
      newEntries++
      return { ...row, action: 'NEW_RESEARCHER_NEW_ENTRY', matched_ir_code: null, row_issues }
    }

    existingMatchedSet.add(matchedIr)
    const dupKey = `${matchedId}|${row.place_norm}|${row.parish_norm || ''}|${row.surnames_raw || ''}`
    if (entryKeySet.has(dupKey)) {
      duplicates++
      const action =
        duplicateStrategy === 'UPDATE'
          ? 'DUPLICATE_UPDATE'
          : duplicateStrategy === 'IMPORT_REVIEW'
            ? 'DUPLICATE_REVIEW'
            : 'DUPLICATE_SKIP'
      return { ...row, action, matched_ir_code: matchedIr, row_issues }
    }

    newEntries++
    return { ...row, action: 'EXISTING_RESEARCHER_NEW_ENTRY', matched_ir_code: matchedIr, row_issues }
  })

  const { rows: _omit, ...parsedMeta } = parsed
  return {
    parsed: parsedMeta,
    duplicate_strategy: duplicateStrategy,
    summary: {
      total_rows: parsed.total_rows,
      new_researchers: seenNewEmails.size + seenNewIrs.size,
      existing_researchers: existingMatchedSet.size,
      new_entries: newEntries,
      duplicates,
      warnings: parsed.warning_count,
      errors: hardErrors + (parsed.ok ? 0 : parsed.error_count),
    },
    preview_rows,
  }
}

export function commitImportBatch(
  parsed: ParsedTabularResult,
  duplicateStrategy: DuplicateStrategy,
  actorName: string,
  filename: string,
  conn?: Database.Database
): {
  batchId: number
  insertedResearchers: number
  insertedEntries: number
  updatedEntries: number
  skippedRows: number
  reviewRows: number
  errorRows: number
} {
  const db = conn || getKartaDb()

  return db.transaction(() => {
    const batchInfo = db
      .prepare(
        `INSERT INTO map_import_batches (
           import_type, filename, duplicate_strategy, total_rows, status, imported_by
         ) VALUES ('XLS_IMPORT', ?, ?, ?, 'COMMITTED', ?)`
      )
      .run(filename, duplicateStrategy, parsed.total_rows, actorName)
    const batchId = Number(batchInfo.lastInsertRowid)

    const insertErr = db.prepare(
      `INSERT INTO map_import_errors (batch_id, row_number, severity, field_name, message, raw_row_json)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    for (const iss of parsed.issues) {
      insertErr.run(batchId, iss.row, iss.severity, iss.field, iss.message, null)
    }

    const findResByIr = db.prepare('SELECT id, ir_code FROM map_researchers WHERE upper(ir_code) = upper(?) LIMIT 1')
    const findResByEmail = db.prepare('SELECT id, ir_code FROM map_researchers WHERE lower(email) = lower(?) LIMIT 1')
    const insertRes = db.prepare(
      `INSERT INTO map_researchers (
         ir_code, first_name, last_name, email, phone, start_year,
         share_phone_allowed, status, enrolled_at, import_batch_id
       ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
    )

    const findEntryDup = db.prepare(
      `SELECT id, latitude, longitude, coord_source, geocode_precision
       FROM map_research_entries
       WHERE researcher_id = ? AND place_norm = ? AND COALESCE(parish_norm, '') = ? AND COALESCE(surnames_raw, '') = ?
       LIMIT 1`
    )
    const insertEntry = db.prepare(
      `INSERT INTO map_research_entries (
         researcher_id, country, place_name, place_norm, geocode_query,
         parish, parish_norm, religions_json, surnames_raw, sources_json,
         latitude, longitude, coord_source, geocode_precision, entry_date,
         status, review_note, import_batch_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    const updateEntry = db.prepare(
      `UPDATE map_research_entries
       SET country = ?, place_name = ?, geocode_query = ?, parish = ?, parish_norm = ?,
           religions_json = ?, sources_json = ?,
           latitude = COALESCE(?, latitude),
           longitude = COALESCE(?, longitude),
           coord_source = CASE WHEN ? IS NOT NULL THEN ? ELSE coord_source END,
           geocode_precision = CASE WHEN ? IS NOT NULL THEN ? ELSE geocode_precision END,
           status = ?, review_note = COALESCE(?, review_note),
           updated_at = datetime('now')
       WHERE id = ?`
    )

    const newEmailToResId = new Map<string, number>()
    const todayIso = new Date().toISOString().slice(0, 10)

    let insertedResearchers = 0
    let insertedEntries = 0
    let updatedEntries = 0
    let skippedRows = 0
    let reviewRows = 0
    let errorRows = 0

    for (const row of parsed.rows) {
      if (!row.valid) {
        errorRows++
        continue
      }

      let researcherId: number | null = null

      if (row.ir_code) {
        const hit = findResByIr.get(row.ir_code) as { id: number; ir_code: string } | undefined
        if (hit) {
          researcherId = hit.id
        } else {
          const info = insertRes.run(
            row.ir_code,
            row.first_name,
            row.last_name,
            row.email,
            row.phone,
            row.start_year || new Date().getFullYear(),
            'ACTIVE',
            row.entry_date || todayIso,
            batchId
          )
          researcherId = Number(info.lastInsertRowid)
          insertedResearchers++
          const irNum = parseIrNumber(row.ir_code)
          if (irNum) syncIrCounterAtLeast(irNum, db)
        }
      } else {
        const hitEmail = findResByEmail.get(row.email) as { id: number; ir_code: string } | undefined
        if (hitEmail) {
          researcherId = hitEmail.id
        } else if (newEmailToResId.has(row.email)) {
          researcherId = newEmailToResId.get(row.email)!
        } else {
          const irCode = allocateNextIrCode(db)
          const info = insertRes.run(
            irCode,
            row.first_name,
            row.last_name,
            row.email,
            row.phone,
            row.start_year || new Date().getFullYear(),
            'ACTIVE',
            row.entry_date || todayIso,
            batchId
          )
          researcherId = Number(info.lastInsertRowid)
          newEmailToResId.set(row.email, researcherId)
          insertedResearchers++
        }
      }

      const dup = findEntryDup.get(
        researcherId,
        row.place_norm,
        row.parish_norm || '',
        row.surnames_raw || ''
      ) as { id: number } | undefined

      if (dup) {
        if (duplicateStrategy === 'SKIP') {
          skippedRows++
          continue
        }
        if (duplicateStrategy === 'UPDATE') {
          updateEntry.run(
            row.country,
            row.place_name,
            row.geocode_query,
            row.parish,
            row.parish_norm,
            JSON.stringify(row.religions),
            JSON.stringify(row.sources),
            row.latitude,
            row.longitude,
            row.latitude,
            row.coord_source,
            row.latitude,
            row.geocode_precision,
            row.status,
            row.review_note,
            dup.id
          )
          replaceEntrySurnames(db, dup.id, row.surnames_tokens)
          updatedEntries++
          continue
        }
        // IMPORT_REVIEW
        const info = insertEntry.run(
          researcherId,
          row.country,
          row.place_name,
          row.place_norm,
          row.geocode_query,
          row.parish,
          row.parish_norm,
          JSON.stringify(row.religions),
          row.surnames_raw,
          JSON.stringify(row.sources),
          row.latitude,
          row.longitude,
          row.coord_source,
          row.geocode_precision,
          row.entry_date || todayIso,
          'NEEDS_REVIEW',
          row.review_note || 'Uvezeno kao potencijalni duplikat — provjeriti',
          batchId
        )
        replaceEntrySurnames(db, Number(info.lastInsertRowid), row.surnames_tokens)
        insertedEntries++
        reviewRows++
        continue
      }

      const info = insertEntry.run(
        researcherId,
        row.country,
        row.place_name,
        row.place_norm,
        row.geocode_query,
        row.parish,
        row.parish_norm,
        JSON.stringify(row.religions),
        row.surnames_raw,
        JSON.stringify(row.sources),
        row.latitude,
        row.longitude,
        row.coord_source,
        row.geocode_precision,
        row.entry_date || todayIso,
        row.status,
        row.review_note,
        batchId
      )
      replaceEntrySurnames(db, Number(info.lastInsertRowid), row.surnames_tokens)
      insertedEntries++
      if (row.status === 'NEEDS_REVIEW') reviewRows++
    }

    db.prepare(
      `UPDATE map_import_batches
       SET inserted_researchers = ?, inserted_entries = ?, updated_entries = ?,
           skipped_rows = ?, review_rows = ?, error_rows = ?,
           summary_json = ?
       WHERE id = ?`
    ).run(
      insertedResearchers,
      insertedEntries,
      updatedEntries,
      skippedRows,
      reviewRows,
      errorRows,
      JSON.stringify({
        sheet: parsed.sheet,
        warningCount: parsed.warning_count,
        errorCount: parsed.error_count,
      }),
      batchId
    )

    return {
      batchId,
      insertedResearchers,
      insertedEntries,
      updatedEntries,
      skippedRows,
      reviewRows,
      errorRows,
    }
  })()
}

export function rollbackImportBatch(
  batchId: number,
  actorName: string,
  conn?: Database.Database
): { deletedEntries: number; deletedResearchers: number } {
  const db = conn || getKartaDb()
  return db.transaction(() => {
    const batch = db.prepare('SELECT id, status FROM map_import_batches WHERE id = ?').get(batchId) as
      | { id: number; status: string }
      | undefined
    if (!batch) {
      throw new Error('Uvozni batch nije pronađen.')
    }
    if (batch.status === 'ROLLED_BACK') {
      throw new Error('Ovaj uvozni batch je već poništen.')
    }
    const delEntries = db.prepare('DELETE FROM map_research_entries WHERE import_batch_id = ?').run(batchId)
    const delRes = db.prepare('DELETE FROM map_researchers WHERE import_batch_id = ?').run(batchId)
    db.prepare(
      `UPDATE map_import_batches
       SET status = 'ROLLED_BACK', rolled_back_at = datetime('now'), rolled_back_by = ?
       WHERE id = ?`
    ).run(actorName, batchId)
    return {
      deletedEntries: delEntries.changes,
      deletedResearchers: delRes.changes,
    }
  })()
}

export function buildEmptyImportTemplateBuffer(): Buffer {
  const wb = XLSX.utils.book_new()
  const headers = [
    'Oznaka istraživača',
    'Datum upisa',
    'Ime',
    'Prezime',
    'e-mail',
    'Broj telefona',
    'Od kada se bavite rodoslovljem?',
    'Država',
    'Mjesto',
    'Geocode upit',
    'Župa',
    'Vjera',
    'Prezimena',
    'Izvori podataka',
    'Latitude',
    'Longitude',
    'Izvor koordinata',
    'Preciznost',
    'Status',
    'Napomena za provjeru',
  ]
  const example = [
    '',
    '23.12.2026.',
    'Ana',
    'Primjer',
    'ana.primjer@example.hr',
    '0912345678',
    2018,
    'Hrvatska',
    'Samobor',
    'Samobor, Hrvatska',
    'Sv. Anastazije',
    'Rimokatolička',
    'Primjer, Horvat, Kovač',
    'Matične knjige; Groblja',
    '',
    '',
    '',
    '',
    'ACTIVE',
    '',
  ]
  const ws = XLSX.utils.aoa_to_sheet([headers, example])
  ws['!cols'] = headers.map((h) => ({ wch: Math.max(16, h.length + 2) }))
  XLSX.utils.book_append_sheet(wb, ws, 'Cisti_Podaci')

  const upute = XLSX.utils.aoa_to_sheet([
    ['UPUTE ZA UVOZ — KARTA RODOSLOVNIH ISTRAŽIVANJA'],
    ['Obavezna polja:', 'Ime, Prezime, e-mail, Država, Mjesto, Vjera'],
    ['Oznaka istraživača:', 'Ostavite prazno za automatsku dodjelu sljedeće IR-xxxx oznake (ili upišite postojeću).'],
    ['Datum upisa:', 'Format DD.MM.YYYY. ili YYYY-MM-DD'],
    ['Vjera (više vrijednosti odvojite zarezom):', 'Rimokatolička, Pravoslavna, Grkokatolička, Evangelička, Reformska / Kalvinska, Židovska, Islamska, Ostalo, Nepoznato'],
    ['Izvori podataka (odvojite točka-zarezom ili novim retkom):', 'Matične knjige, Status Animarum, Groblja, Usmena predaja, Katastar, Popis stanovništva, Sudski spisi, Vojni spisi, Ostalo'],
    ['Latitude / Longitude:', 'Opcionalno — ako su prazni, naknadno se mogu geokodirati ili ručno pomaknuti pin.'],
  ])
  upute['!cols'] = [{ wch: 44 }, { wch: 80 }]
  XLSX.utils.book_append_sheet(wb, upute, 'Upute')

  return Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))
}
