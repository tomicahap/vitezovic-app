#!/usr/bin/env node
/**
 * Pozadinsko / CLI geokodiranje nedostajućih koordinata putem OpenStreetMap Nominatim.
 * Poštuje limit max 1 req/s (pauza >= 1100 ms) i trajni cache map_geocode_cache u karta.db.
 *
 * Pokretanje:
 *   npm run karta:geocode -- --email "rodoslovlje@rodoslovlje.hr" [--limit 50] [--layers]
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

const args = process.argv.slice(2)
let email = process.env.NOMINATIM_CONTACT_EMAIL || process.env.KARTA_ADMIN_EMAIL || 'rodoslovlje@rodoslovlje.hr'
let limit = 0
let doLayers = false
let delayMs = 1100

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--email' && args[i + 1]) { email = args[++i]; continue }
  if (args[i] === '--limit' && args[i + 1]) { limit = Number(args[++i]) || 0; continue }
  if (args[i] === '--delay' && args[i + 1]) { delayMs = Math.max(1100, Number(args[++i]) || 1100); continue }
  if (args[i] === '--layers') { doLayers = true; continue }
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

function resolveLayersDir() {
  if (process.env.KARTA_DATA_DIR) return path.join(process.env.KARTA_DATA_DIR, 'layers')
  if (fs.existsSync(PROD_KARTA_DIR) || (process.platform !== 'win32' && fs.existsSync('/var/data/prv_data'))) {
    return path.join(PROD_KARTA_DIR, 'layers')
  }
  return path.join(process.cwd(), 'data', 'karta', 'layers')
}

const normKey = (q) => String(q || '').toLowerCase().replace(/\s+/g, ' ').trim()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function nominatimLookup(query) {
  const params = new URLSearchParams({
    q: query,
    format: 'jsonv2',
    limit: '1',
    email,
    'accept-language': 'hr',
  })
  const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
    headers: { 'User-Agent': `RodoslovacKartaGeocoder/1.0 (${email})` },
    signal: AbortSignal.timeout(15000),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = await res.json()
  if (Array.isArray(data) && data.length > 0) {
    return {
      status: 'OK',
      lat: Math.round(Number(data[0].lat) * 1e7) / 1e7,
      lon: Math.round(Number(data[0].lon) * 1e7) / 1e7,
      displayName: String(data[0].display_name || ''),
    }
  }
  return { status: 'NOT_FOUND', lat: null, lon: null, displayName: null }
}

const db = new Database(resolveDbPath())
db.pragma('journal_mode = WAL')
db.pragma('busy_timeout = 5000')

const getCache = db.prepare('SELECT * FROM map_geocode_cache WHERE query_norm = ?')
const setCache = db.prepare(`
  INSERT INTO map_geocode_cache (query_norm, latitude, longitude, display_name, provider, status, fetched_at)
  VALUES (?, ?, ?, ?, 'nominatim', ?, datetime('now'))
  ON CONFLICT(query_norm) DO UPDATE SET
    latitude = excluded.latitude,
    longitude = excluded.longitude,
    display_name = excluded.display_name,
    status = excluded.status,
    fetched_at = datetime('now')
`)

async function resolveQuery(q) {
  const k = normKey(q)
  if (!k) return { status: 'NOT_FOUND', lat: null, lon: null, displayName: null, fromCache: true }
  const cached = getCache.get(k)
  if (cached && cached.status !== 'ERROR') {
    return {
      status: cached.status,
      lat: cached.latitude,
      lon: cached.longitude,
      displayName: cached.display_name,
      fromCache: true,
    }
  }
  try {
    const r = await nominatimLookup(q)
    setCache.run(k, r.lat, r.lon, r.displayName, r.status)
    await sleep(delayMs)
    return { ...r, fromCache: false }
  } catch (err) {
    setCache.run(k, null, null, String(err.message || err), 'ERROR')
    await sleep(delayMs)
    return { status: 'ERROR', lat: null, lon: null, displayName: String(err.message || err), fromCache: false }
  }
}

async function main() {
  const rows = db.prepare(`
    SELECT id, place_name, country, geocode_query, geocode_precision
    FROM map_research_entries
    WHERE latitude IS NULL OR longitude IS NULL
  `).all()

  const queryMap = new Map()
  for (const r of rows) {
    const q = (r.geocode_query || `${r.place_name}, ${r.country}`).trim()
    const k = normKey(q)
    if (!queryMap.has(k)) queryMap.set(k, q)
  }

  let queries = Array.from(queryMap.values()).sort()
  if (limit > 0) queries = queries.slice(0, limit)

  console.log(`[karta:geocode] Upisa bez koordinata: ${rows.length} | Jedinstvenih upita: ${queries.length} | Delay: ${delayMs} ms`)
  const updateEntry = db.prepare(`
    UPDATE map_research_entries
    SET latitude = ?, longitude = ?, coord_source = 'NOMINATIM',
        geocode_precision = CASE WHEN geocode_precision = 'MISSING' THEN 'APPROX' ELSE geocode_precision END,
        updated_at = datetime('now')
    WHERE (latitude IS NULL OR longitude IS NULL) AND lower(trim(COALESCE(geocode_query, place_name || ', ' || country))) = ?
  `)

  let filled = 0
  let i = 0
  for (const q of queries) {
    i++
    const res = await resolveQuery(q)
    console.log(`  [${i}/${queries.length}] ${q} -> ${res.status}${res.fromCache ? ' (cache)' : ''} (${res.lat}, ${res.lon})`)
    if (res.status === 'OK' && res.lat != null && res.lon != null) {
      const info = updateEntry.run(res.lat, res.lon, normKey(q))
      filled += info.changes
    }
  }
  console.log(`[karta:geocode] Gotovo! Ažurirano ${filled} upisa.`)

  if (doLayers) {
    const layersDir = resolveLayersDir()
    const files = fs.readdirSync(layersDir).filter((f) => f.endsWith('.geojson')).sort()
    let reqCount = 0
    for (const file of files) {
      const fp = path.join(layersDir, file)
      const gj = JSON.parse(fs.readFileSync(fp, 'utf8'))
      let updated = 0
      for (const feat of gj.features || []) {
        const props = feat.properties || {}
        if (feat.geometry || props.geocode_status === 'UNMAPPABLE_GENERIC') continue
        const q = props.geocode_query || props.name
        if (limit > 0 && reqCount >= limit) break
        const res = await resolveQuery(q)
        if (!res.fromCache) reqCount++
        if (res.status === 'OK' && res.lat != null && res.lon != null) {
          feat.geometry = { type: 'Point', coordinates: [res.lon, res.lat] }
          props.geocode_status = 'NOMINATIM_POINT'
          updated++
        }
      }
      if (updated > 0) {
        fs.writeFileSync(fp, JSON.stringify(gj, null, 2), 'utf8')
        const slug = file.replace(/\.geojson$/, '')
        const coordsCount = (gj.features || []).filter((f) => f.geometry).length
        const needsGeo = (gj.features || []).filter((f) => !f.geometry && f.properties?.geocode_status !== 'UNMAPPABLE_GENERIC').length
        db.prepare("UPDATE map_layers SET coords_count = ?, needs_geocoding = ?, updated_at = datetime('now') WHERE slug = ?").run(coordsCount, needsGeo, slug)
      }
      console.log(`[karta:geocode] Sloj ${file}: dodano ${updated} novih koordinata.`)
    }
  }

  db.close()
}

main().catch((err) => {
  console.error('[karta:geocode] Greška:', err)
  db.close()
  process.exit(1)
})
