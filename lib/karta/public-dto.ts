import 'server-only'
import { getKartaDb } from './db'
import { cleanSurnameForStats, normalizeHr } from './normalize'
import { ensureKartaAssetsPresent } from './seed'

/**
 * Strogi javni DTO za /karta i /api/karta/public.
 * NIKAD ne sadrži: first_name, last_name, email, phone, admin_note, submission_date.
 */
export interface PublicMapEntryDto {
  id: number
  place_name: string
  ir_code: string
  entry_date: string
  start_year: number
  country: string
  parish: string | null
  religions: string[]
  surnames_raw: string | null
  surnames_tokens: Array<{ display: string; norm: string }>
  sources: string[]
  latitude: number | null
  longitude: number | null
  coord_source: string
  geocode_precision: string
  place_norm: string
  parish_norm: string | null
  is_deceased: boolean
}

export interface PublicLayerDto {
  slug: string
  label_hr: string
  label_kml: string | null
  icon_url: string | null
  geojson_url: string
  color_hex: string
  default_visible: boolean
  sort_order: number
  feature_count: number
  coords_count: number
  needs_geocoding: number
  unmappable_generic_items: Array<{
    name: string
    place: string
    country: string
    url: string
  }>
}

export interface PublicKartaStats {
  totalResearchers: number
  totalEntries: number
  entriesWithCoords: number
  uniquePlaces: number
  uniqueCountries: number
  byCountry: Array<{ name: string; count: number }>
  topSources: Array<{ name: string; count: number }>
  topSurnames: Array<{ name: string; count: number }>
  byDecade: Array<{ decade: string; count: number }>
}

export interface PublicKartaFilters {
  surname?: string
  ir?: string
  country?: string
  place?: string
  parish?: string
  religion?: string
  source?: string
}

function safeJsonArray(raw: unknown): string[] {
  if (!raw || typeof raw !== 'string') return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.map((x) => String(x)).filter(Boolean) : []
  } catch {
    return []
  }
}

export function getPublicLayers(): PublicLayerDto[] {
  ensureKartaAssetsPresent()
  const db = getKartaDb()
  const rows = db
    .prepare(
      `SELECT slug, label_hr, label_kml, icon_path, color_hex, default_visible,
              sort_order, feature_count, coords_count, needs_geocoding, unmappable_json
       FROM map_layers
       ORDER BY sort_order ASC, label_hr ASC`
    )
    .all() as Array<any>

  return rows.map((row) => {
    let unmappable: any[] = []
    try {
      const parsed = JSON.parse(row.unmappable_json || '[]')
      if (Array.isArray(parsed)) unmappable = parsed
    } catch {}
    return {
      slug: String(row.slug),
      label_hr: String(row.label_hr),
      label_kml: row.label_kml ? String(row.label_kml) : null,
      icon_url: row.icon_path ? `/api/karta/icons/${encodeURIComponent(String(row.icon_path))}` : null,
      geojson_url: `/api/karta/layers/${encodeURIComponent(String(row.slug))}`,
      color_hex: String(row.color_hex || '#64748b'),
      default_visible: Boolean(row.default_visible),
      sort_order: Number(row.sort_order || 0),
      feature_count: Number(row.feature_count || 0),
      coords_count: Number(row.coords_count || 0),
      needs_geocoding: Number(row.needs_geocoding || 0),
      unmappable_generic_items: unmappable.map((u) => ({
        name: String(u?.name || ''),
        place: String(u?.place || ''),
        country: String(u?.country || ''),
        url: String(u?.url || ''),
      })),
    }
  })
}

export function queryPublicKartaData(filters: PublicKartaFilters = {}) {
  const db = getKartaDb()

  // Eksplicitni SELECT — NIKAD ne dohvaća first_name, last_name, email, phone, admin_note
  const rawEntries = db
    .prepare(
      `SELECT
         e.id,
         e.place_name,
         r.ir_code,
         e.entry_date,
         r.start_year,
         e.country,
         e.parish,
         e.religions_json,
         e.surnames_raw,
         e.sources_json,
         e.latitude,
         e.longitude,
         e.coord_source,
         e.geocode_precision,
         e.place_norm,
         e.parish_norm,
         r.is_deceased
       FROM map_research_entries e
       INNER JOIN map_researchers r ON r.id = e.researcher_id
       WHERE e.status != 'HIDDEN'
         AND r.status != 'ARCHIVED'
       ORDER BY r.ir_code ASC, e.place_name ASC, e.id ASC`
    )
    .all() as Array<any>

  const surnameRows = db
    .prepare(
      `SELECT entry_id, surname_display, surname_norm
       FROM map_entry_surnames`
    )
    .all() as Array<{ entry_id: number; surname_display: string; surname_norm: string }>

  const tokensByEntry = new Map<number, Array<{ display: string; norm: string }>>()
  for (const sr of surnameRows) {
    let arr = tokensByEntry.get(sr.entry_id)
    if (!arr) {
      arr = []
      tokensByEntry.set(sr.entry_id, arr)
    }
    arr.push({ display: sr.surname_display, norm: sr.surname_norm })
  }

  const allEntries: PublicMapEntryDto[] = rawEntries.map((row) => ({
    id: Number(row.id),
    place_name: String(row.place_name),
    ir_code: String(row.ir_code),
    entry_date: String(row.entry_date),
    start_year: Number(row.start_year),
    country: String(row.country),
    parish: row.parish ? String(row.parish) : null,
    religions: safeJsonArray(row.religions_json),
    surnames_raw: row.surnames_raw ? String(row.surnames_raw) : null,
    surnames_tokens: tokensByEntry.get(Number(row.id)) || [],
    sources: safeJsonArray(row.sources_json),
    latitude: row.latitude === null || row.latitude === undefined ? null : Number(row.latitude),
    longitude: row.longitude === null || row.longitude === undefined ? null : Number(row.longitude),
    coord_source: String(row.coord_source || 'MISSING'),
    geocode_precision: String(row.geocode_precision || 'MISSING'),
    place_norm: String(row.place_norm || normalizeHr(row.place_name)),
    parish_norm: row.parish_norm ? String(row.parish_norm) : null,
    is_deceased: Boolean(row.is_deceased),
  }))

  // Filter options iz cijelog javnog skupa
  const countriesSet = new Set<string>()
  const religionsSet = new Set<string>()
  const sourcesSet = new Set<string>()
  const irCodesSet = new Set<string>()
  for (const e of allEntries) {
    if (e.country) countriesSet.add(e.country)
    if (e.ir_code) irCodesSet.add(e.ir_code)
    for (const rel of e.religions) religionsSet.add(rel)
    for (const src of e.sources) sourcesSet.add(src)
  }

  // Primijeni filtere (bez dijakritike)
  const fSurname = normalizeHr(filters.surname || '')
  const fIr = String(filters.ir || '').trim().toUpperCase()
  const fCountry = normalizeHr(filters.country || '')
  const fPlace = normalizeHr(filters.place || '')
  const fParish = normalizeHr(filters.parish || '')
  const fReligion = normalizeHr(filters.religion || '')
  const fSource = normalizeHr(filters.source || '')

  const entries = allEntries.filter((e) => {
    if (fIr && e.ir_code.toUpperCase() !== fIr && !e.ir_code.toUpperCase().includes(fIr)) return false
    if (fCountry && normalizeHr(e.country) !== fCountry) return false
    if (fPlace && !e.place_norm.includes(fPlace)) return false
    if (fParish && !(e.parish_norm || '').includes(fParish)) return false
    if (fReligion && !e.religions.some((r) => normalizeHr(r) === fReligion)) return false
    if (fSource && !e.sources.some((s) => normalizeHr(s) === fSource)) return false
    if (fSurname) {
      const tokenMatch = e.surnames_tokens.some((t) => t.norm.includes(fSurname))
      const rawMatch = normalizeHr(e.surnames_raw || '').includes(fSurname)
      if (!tokenMatch && !rawMatch) return false
    }
    return true
  })

  // Javna statistika (na cijelom javnom skupu)
  const researcherStartYears = new Map<string, number>()
  const placesSet = new Set<string>()
  const countryMap = new Map<string, number>()
  const sourceMap = new Map<string, number>()
  const surnameMap = new Map<string, { display: string; count: number }>()
  let entriesWithCoords = 0

  for (const e of allEntries) {
    if (!researcherStartYears.has(e.ir_code)) {
      researcherStartYears.set(e.ir_code, e.start_year)
    }
    placesSet.add(`${e.country}::${e.place_norm}`)
    if (e.latitude !== null && e.longitude !== null) entriesWithCoords++

    countryMap.set(e.country, (countryMap.get(e.country) || 0) + 1)
    for (const s of e.sources) {
      sourceMap.set(s, (sourceMap.get(s) || 0) + 1)
    }
    const seenInEntry = new Set<string>()
    for (const t of e.surnames_tokens) {
      const cleaned = cleanSurnameForStats(t.display, t.norm)
      if (!cleaned || seenInEntry.has(cleaned.norm)) continue
      seenInEntry.add(cleaned.norm)
      const prev = surnameMap.get(cleaned.norm)
      if (prev) {
        prev.count++
      } else {
        surnameMap.set(cleaned.norm, { display: cleaned.display, count: 1 })
      }
    }
  }

  const decadeMap = new Map<string, number>()
  for (const sy of researcherStartYears.values()) {
    if (!Number.isFinite(sy) || sy < 1900 || sy > 2100) continue
    const dec = Math.floor(sy / 10) * 10
    const label = `${dec}-ih`
    decadeMap.set(label, (decadeMap.get(label) || 0) + 1)
  }

  const stats: PublicKartaStats = {
    totalResearchers: researcherStartYears.size,
    totalEntries: allEntries.length,
    entriesWithCoords,
    uniquePlaces: placesSet.size,
    uniqueCountries: countryMap.size,
    byCountry: Array.from(countryMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    topSources: Array.from(sourceMap.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12),
    topSurnames: Array.from(surnameMap.values())
      .sort((a, b) => b.count - a.count || a.display.localeCompare(b.display, 'hr'))
      .slice(0, 20)
      .map((x) => ({ name: x.display, count: x.count })),
    byDecade: Array.from(decadeMap.entries())
      .map(([decade, count]) => ({ decade, count }))
      .sort((a, b) => parseInt(a.decade, 10) - parseInt(b.decade, 10)),
  }

  return {
    entries,
    allEntriesCount: allEntries.length,
    layers: getPublicLayers(),
    stats,
    filterOptions: {
      countries: Array.from(countriesSet).sort((a, b) => a.localeCompare(b, 'hr')),
      religions: Array.from(religionsSet).sort((a, b) => a.localeCompare(b, 'hr')),
      sources: Array.from(sourcesSet).sort((a, b) => a.localeCompare(b, 'hr')),
      irCodes: Array.from(irCodesSet).sort((a, b) => a.localeCompare(b)),
    },
    turnstileSiteKey:
      process.env.TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY
        ? process.env.TURNSTILE_SITE_KEY
        : null,
  }
}
