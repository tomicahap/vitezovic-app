#!/usr/bin/env node
/**
 * Idempotentna seed skripta za modul "Karta rodoslovnih istraživanja".
 * Uvozi _karta_paket/data/seed_karta.json, 8 GeoJSON slojeva i icon-1..icon-9.png.
 * Pokretanje: npm run karta:seed [-- --source /putanja/do/_karta_paket]
 */
import Database from 'better-sqlite3'
import fs from 'fs'
import path from 'path'
import { execFileSync } from 'child_process'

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

const args = process.argv.slice(2)
let sourceArg = null
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--source' && args[i + 1]) {
    sourceArg = args[i + 1]
    i++
  }
}

function findSourceDir() {
  const candidates = [
    sourceArg,
    path.join(process.cwd(), '_karta_paket'),
    '/var/data/prv_data/_karta_paket',
    path.join('/app', '_karta_paket'),
  ].filter(Boolean)
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'data', 'seed_karta.json'))) {
      return c
    }
  }
  throw new Error('Nije pronađena mapa _karta_paket s data/seed_karta.json. Proslijedi --source <putanja>.')
}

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

function normalizeHr(value) {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/ž/g, 'z')
    .replace(/š/g, 's')
    .replace(/ć/g, 'c')
    .replace(/č/g, 'c')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ä/g, 'a')
    .replace(/ß/g, 'ss')
}

// Osiguraj shemu
execFileSync(process.execPath, [path.join(process.cwd(), 'scripts', 'migrate-karta.mjs')], {
  stdio: 'inherit',
  env: process.env,
})

const sourceDir = findSourceDir()
const dbPath = resolveDbPath()
const dataDir = resolveDataDir()
const layersDest = path.join(dataDir, 'layers')
const iconsDest = path.join(dataDir, 'icons')
fs.mkdirSync(layersDest, { recursive: true })
fs.mkdirSync(iconsDest, { recursive: true })

console.log(`[karta:seed] Izvor: ${sourceDir}`)
console.log(`[karta:seed] Baza: ${dbPath}`)
console.log(`[karta:seed] Trajni folder: ${dataDir}`)

// 1. Kopiraj GeoJSON slojeve i ikone na trajni volume
const srcLayers = path.join(sourceDir, 'data', 'layers')
for (const file of fs.readdirSync(srcLayers)) {
  if (file.endsWith('.geojson') || file === 'layers_manifest.json') {
    fs.copyFileSync(path.join(srcLayers, file), path.join(layersDest, file))
  }
}

const srcIcons = path.join(sourceDir, 'data', 'icons')
let copiedIcons = 0
for (const file of fs.readdirSync(srcIcons)) {
  if (file.endsWith('.png')) {
    fs.copyFileSync(path.join(srcIcons, file), path.join(iconsDest, file))
    copiedIcons++
  }
}

const seed = JSON.parse(fs.readFileSync(path.join(sourceDir, 'data', 'seed_karta.json'), 'utf8'))
const manifest = JSON.parse(fs.readFileSync(path.join(srcLayers, 'layers_manifest.json'), 'utf8'))

const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')
db.pragma('busy_timeout = 5000')

const tx = db.transaction(() => {
  // 2. Uvezi / osvježi slojeve u map_layers
  const upsertLayer = db.prepare(`
    INSERT INTO map_layers (slug, label_hr, label_kml, geojson_path, icon_path, color_hex, default_visible, sort_order, feature_count, coords_count, needs_geocoding, unmappable_json, updated_at)
    VALUES (@slug, @label_hr, @label_kml, @geojson_path, @icon_path, @color_hex, @default_visible, @sort_order, @feature_count, @coords_count, @needs_geocoding, @unmappable_json, datetime('now'))
    ON CONFLICT(slug) DO UPDATE SET
      label_hr = excluded.label_hr,
      label_kml = excluded.label_kml,
      geojson_path = excluded.geojson_path,
      icon_path = excluded.icon_path,
      color_hex = excluded.color_hex,
      default_visible = excluded.default_visible,
      sort_order = excluded.sort_order,
      feature_count = excluded.feature_count,
      coords_count = excluded.coords_count,
      needs_geocoding = excluded.needs_geocoding,
      unmappable_json = excluded.unmappable_json,
      updated_at = datetime('now')
  `)

  for (const layer of manifest.auxiliary_layers || []) {
    upsertLayer.run({
      slug: layer.slug,
      label_hr: layer.label_hr,
      label_kml: layer.label_kml || null,
      geojson_path: layer.geojson_file,
      icon_path: layer.icon_file || null,
      color_hex: layer.color_hex || '#64748b',
      default_visible: layer.default_visible ? 1 : 0,
      sort_order: layer.sort_order ?? 0,
      feature_count: layer.total_features ?? 0,
      coords_count: layer.with_kmz_coords ?? 0,
      needs_geocoding: layer.needs_geocoding ?? 0,
      unmappable_json: JSON.stringify(layer.unmappable_generic_items || []),
    })
  }

  // 3. Idempotentno uvezi istraživače
  const insertResearcher = db.prepare(`
    INSERT OR IGNORE INTO map_researchers (
      ir_code, first_name, last_name, email, phone, start_year,
      share_phone_allowed, gdpr_consent_at, gdpr_consent_ver, status,
      admin_note, enrolled_at, import_batch_id
    ) VALUES (
      @ir_code, @first_name, @last_name, @email, @phone, @start_year,
      @share_phone_allowed, @gdpr_consent_at, 'v1', @status,
      @admin_note, @enrolled_at, NULL
    )
  `)
  const findResearcherId = db.prepare('SELECT id FROM map_researchers WHERE ir_code = ?')

  let insertedResearchers = 0
  const researcherIdByIr = new Map()
  for (const r of seed.researchers || []) {
    const info = insertResearcher.run({
      ir_code: r.ir_code,
      first_name: String(r.first_name || '').trim(),
      last_name: String(r.last_name || '').trim(),
      email: String(r.email || '').trim().toLowerCase(),
      phone: r.phone ? String(r.phone).trim() : null,
      start_year: Number(r.start_year) || 2020,
      share_phone_allowed: r.share_phone_allowed === false ? 0 : 1,
      gdpr_consent_at: r.enrolled_at || null,
      status: ['ACTIVE', 'ARCHIVED', 'NEEDS_REVIEW'].includes(r.status) ? r.status : 'ACTIVE',
      admin_note: r.admin_note || null,
      enrolled_at: r.enrolled_at || new Date().toISOString().slice(0, 10),
    })
    if (info.changes > 0) insertedResearchers++
    const row = findResearcherId.get(r.ir_code)
    if (row) researcherIdByIr.set(r.ir_code, row.id)
  }

  // 4. Idempotentno uvezi upise (provjera po researcher_id + place_norm + parish_norm + COALESCE(surnames_raw,''))
  const existingEntryCheck = db.prepare(`
    SELECT id FROM map_research_entries
    WHERE researcher_id = ? AND place_norm = ? AND COALESCE(parish_norm, '') = ? AND COALESCE(surnames_raw, '') = ?
    LIMIT 1
  `)
  const insertEntry = db.prepare(`
    INSERT INTO map_research_entries (
      researcher_id, country, place_name, place_norm, geocode_query,
      parish, parish_norm, religions_json, surnames_raw, sources_json,
      latitude, longitude, coord_source, geocode_precision, entry_date,
      status, review_note, import_batch_id
    ) VALUES (
      @researcher_id, @country, @place_name, @place_norm, @geocode_query,
      @parish, @parish_norm, @religions_json, @surnames_raw, @sources_json,
      @latitude, @longitude, @coord_source, @geocode_precision, @entry_date,
      @status, @review_note, NULL
    )
  `)
  const insertSurname = db.prepare(`
    INSERT OR IGNORE INTO map_entry_surnames (entry_id, surname_display, surname_norm)
    VALUES (?, ?, ?)
  `)

  let insertedEntries = 0
  let skippedEntries = 0
  let insertedTokens = 0

  for (const e of seed.entries || []) {
    const researcherId = researcherIdByIr.get(e.ir_code)
    if (!researcherId) {
      throw new Error(`Nedostaje istraživač ${e.ir_code} za upis ${e.place_name}`)
    }
    const placeNorm = e.place_norm || normalizeHr(e.place_name)
    const parishNorm = e.parish ? (e.parish_norm || normalizeHr(e.parish)) : null
    const surnamesRaw = e.surnames_raw ? String(e.surnames_raw).trim() : null

    const exists = existingEntryCheck.get(researcherId, placeNorm, parishNorm || '', surnamesRaw || '')
    let entryId
    if (exists) {
      skippedEntries++
      entryId = exists.id
    } else {
      const info = insertEntry.run({
        researcher_id: researcherId,
        country: String(e.country || '').trim(),
        place_name: String(e.place_name || '').trim(),
        place_norm: placeNorm,
        geocode_query: e.geocode_query || `${e.place_name}, ${e.country}`,
        parish: e.parish || null,
        parish_norm: parishNorm,
        religions_json: JSON.stringify(Array.isArray(e.religions) ? e.religions : []),
        surnames_raw: surnamesRaw,
        sources_json: JSON.stringify(Array.isArray(e.sources) ? e.sources : []),
        latitude: e.latitude ?? null,
        longitude: e.longitude ?? null,
        coord_source: e.coord_source || (e.latitude != null ? 'KMZ_L9_EXACT' : 'MISSING'),
        geocode_precision: e.geocode_precision || (e.latitude != null ? 'EXACT' : 'MISSING'),
        entry_date: e.entry_date || new Date().toISOString().slice(0, 10),
        status: ['ACTIVE', 'HIDDEN', 'NEEDS_REVIEW'].includes(e.status) ? e.status : 'ACTIVE',
        review_note: e.review_note || null,
      })
      entryId = info.lastInsertRowid
      insertedEntries++
    }

    const tokens = e.surnames_tokens || []
    for (const t of tokens) {
      const disp = String(t.display || '').trim()
      const norm = String(t.norm || normalizeHr(disp)).trim()
      if (disp && norm) {
        const res = insertSurname.run(entryId, disp, norm)
        if (res.changes > 0) insertedTokens++
      }
    }
  }

  // 5. Postavi ir_sequence na barem 141
  db.prepare("INSERT OR IGNORE INTO map_counters (key, last_value) VALUES ('ir_sequence', 141)").run()
  db.prepare("UPDATE map_counters SET last_value = MAX(last_value, ?) WHERE key = 'ir_sequence'").run(
    Number(seed.meta?.ir_sequence_start || 141)
  )

  return { insertedResearchers, insertedEntries, skippedEntries, insertedTokens }
})

const result = tx()

// Provjera stanja
const stats = {
  researchers: db.prepare('SELECT COUNT(*) as c FROM map_researchers').get().c,
  entries: db.prepare('SELECT COUNT(*) as c FROM map_research_entries').get().c,
  withCoords: db.prepare('SELECT COUNT(*) as c FROM map_research_entries WHERE latitude IS NOT NULL AND longitude IS NOT NULL').get().c,
  missingCoords: db.prepare('SELECT COUNT(*) as c FROM map_research_entries WHERE latitude IS NULL OR longitude IS NULL').get().c,
  needsReviewEntries: db.prepare("SELECT COUNT(*) as c FROM map_research_entries WHERE status = 'NEEDS_REVIEW'").get().c,
  needsReviewResearchers: db.prepare("SELECT COUNT(*) as c FROM map_researchers WHERE status = 'NEEDS_REVIEW'").get().c,
  surnameTokens: db.prepare('SELECT COUNT(*) as c FROM map_entry_surnames').get().c,
  layers: db.prepare('SELECT COUNT(*) as c FROM map_layers').get().c,
  irSequence: db.prepare("SELECT last_value FROM map_counters WHERE key = 'ir_sequence'").get().last_value,
  lindar: db.prepare(`
    SELECT r.ir_code, e.place_name, e.latitude, e.longitude, e.status
    FROM map_research_entries e JOIN map_researchers r ON r.id = e.researcher_id
    WHERE e.place_norm = 'lindar'
  `).all(),
  sikic: db.prepare(`
    SELECT r.ir_code, e.place_name, s.surname_display
    FROM map_entry_surnames s
    JOIN map_research_entries e ON e.id = s.entry_id
    JOIN map_researchers r ON r.id = e.researcher_id
    WHERE s.surname_norm = 'sikic'
    ORDER BY r.ir_code, e.place_name
  `).all(),
}

console.log(`[karta:seed] Dodano: ${result.insertedResearchers} istraživača, ${result.insertedEntries} upisa (preskočeno ${result.skippedEntries}), ${result.insertedTokens} prezimenska tokena, kopirano ${copiedIcons} ikona.`)
console.log('[karta:seed] Provjera stanja baze:', JSON.stringify(stats, null, 2))
db.close()
