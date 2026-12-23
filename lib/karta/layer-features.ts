import 'server-only'
import fs from 'fs'
import path from 'path'
import { getKartaLayersDir } from '@/lib/db-path'
import { getKartaDb } from './db'
import { cleanWs, normalizeHr } from './normalize'

export interface LayerFeatureItem {
  index: number
  name: string
  place: string
  country: string
  geocode_query: string
  geocode_status: string
  familysearch_url: string
  latitude: number | null
  longitude: number | null
  is_unmappable: boolean
}

export interface GeoJsonFeatureCollection {
  type: 'FeatureCollection'
  features: any[]
}

export function isValidPointGeometry(geom: any): boolean {
  if (!geom || geom.type !== 'Point' || !Array.isArray(geom.coordinates) || geom.coordinates.length < 2) {
    return false
  }
  const lng = Number(geom.coordinates[0])
  const lat = Number(geom.coordinates[1])
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
}

export function isGenericUnmappableFeature(feature: any, unmappableNames?: Set<string>): boolean {
  if (!feature) return false
  if (isValidPointGeometry(feature.geometry)) return false
  const props = feature.properties || {}
  const name = cleanWs(String(props.name || ''))
  const lower = name.toLowerCase()
  if (unmappableNames && name && unmappableNames.has(lower)) return true
  if (String(props.geocode_status || '').toUpperCase() === 'UNMAPPABLE') return true
  return (
    lower.startsWith('nepoznata') ||
    lower.startsWith('nahodište dubrovnik') ||
    lower.startsWith('nahodiste dubrovnik') ||
    lower.startsWith('razne,') ||
    lower === 'razne'
  )
}

function getUnmappableNameSet(slug: string): Set<string> {
  const set = new Set<string>()
  try {
    const db = getKartaDb()
    const row = db
      .prepare('SELECT unmappable_json FROM map_layers WHERE slug = ? LIMIT 1')
      .get(slug) as { unmappable_json?: string } | undefined
    if (row?.unmappable_json) {
      const arr = JSON.parse(row.unmappable_json)
      if (Array.isArray(arr)) {
        for (const item of arr) {
          const n = cleanWs(String(item?.name || '')).toLowerCase()
          if (n) set.add(n)
        }
      }
    }
  } catch {}
  return set
}

export function getLayerGeoJsonPath(slug: string): string {
  const cleanSlug = String(slug || '').trim().toLowerCase()
  if (!/^[a-z0-9_]+$/.test(cleanSlug)) {
    throw new Error('Neispravan naziv sloja.')
  }
  return path.join(getKartaLayersDir(), `${cleanSlug}.geojson`)
}

export function readLayerGeoJson(slug: string): GeoJsonFeatureCollection {
  const filePath = getLayerGeoJsonPath(slug)
  if (!fs.existsSync(filePath)) {
    throw new Error(`GeoJSON datoteka za sloj '${slug}' nije pronađena.`)
  }
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'))
  const features = Array.isArray(raw?.features) ? raw.features : []
  return { type: 'FeatureCollection', features }
}

export function recalculateAndSaveLayerGeoJson(
  slug: string,
  fc: GeoJsonFeatureCollection
): { featureCount: number; coordsCount: number; needsGeocoding: number; unmappableCount: number } {
  const filePath = getLayerGeoJsonPath(slug)
  const features = Array.isArray(fc?.features) ? fc.features : []
  const unmappableSet = getUnmappableNameSet(slug)

  let coordsCount = 0
  let needsGeocoding = 0
  let unmappableCount = 0

  for (const f of features) {
    if (isValidPointGeometry(f?.geometry)) {
      coordsCount++
    } else if (isGenericUnmappableFeature(f, unmappableSet)) {
      unmappableCount++
    } else {
      needsGeocoding++
    }
  }

  fs.writeFileSync(filePath, JSON.stringify({ type: 'FeatureCollection', features }, null, 2), 'utf8')

  const db = getKartaDb()
  db.prepare(
    `UPDATE map_layers
     SET feature_count = ?, coords_count = ?, needs_geocoding = ?, updated_at = datetime('now')
     WHERE slug = ?`
  ).run(features.length, coordsCount, needsGeocoding, slug)

  return {
    featureCount: features.length,
    coordsCount,
    needsGeocoding,
    unmappableCount,
  }
}

export function toLayerFeatureItem(feature: any, index: number, unmappableSet?: Set<string>): LayerFeatureItem {
  const props = feature?.properties || {}
  const hasPoint = isValidPointGeometry(feature?.geometry)
  const lat = hasPoint ? Number(feature.geometry.coordinates[1]) : null
  const lng = hasPoint ? Number(feature.geometry.coordinates[0]) : null
  const name = cleanWs(String(props.name || props.place || `Točka #${index + 1}`))
  const place = cleanWs(String(props.place || name))
  const country = cleanWs(String(props.country || ''))
  const query = cleanWs(String(props.geocode_query || (country ? `${place}, ${country}` : place)))
  const unmappable = isGenericUnmappableFeature(feature, unmappableSet)

  return {
    index,
    name,
    place,
    country,
    geocode_query: query,
    geocode_status: String(props.geocode_status || (hasPoint ? 'KMZ_POINT' : unmappable ? 'UNMAPPABLE' : 'NEEDS_GEOCODING')),
    familysearch_url: String(props.familysearch_url || ''),
    latitude: lat,
    longitude: lng,
    is_unmappable: unmappable,
  }
}

export function listLayerFeatures(
  slug: string,
  options?: { filter?: string | null; q?: string | null }
) {
  const db = getKartaDb()
  const layerRow = db
    .prepare('SELECT slug, label_hr, color_hex, feature_count, coords_count, needs_geocoding, updated_at FROM map_layers WHERE slug = ? LIMIT 1')
    .get(slug) as any
  if (!layerRow) {
    throw new Error(`Sloj '${slug}' nije pronađen.`)
  }

  const fc = readLayerGeoJson(slug)
  const unmappableSet = getUnmappableNameSet(slug)
  const items = fc.features.map((f, idx) => toLayerFeatureItem(f, idx, unmappableSet))

  let withCoords = 0
  let missing = 0
  let unmappable = 0
  for (const it of items) {
    if (it.latitude !== null && it.longitude !== null) withCoords++
    else if (it.is_unmappable) unmappable++
    else missing++
  }

  const filter = String(options?.filter || 'all').toLowerCase()
  const qNorm = normalizeHr(options?.q || '')

  const filtered = items.filter((it) => {
    if (filter === 'missing' && (it.latitude !== null || it.is_unmappable)) return false
    if (filter === 'with_coords' && it.latitude === null) return false
    if (filter === 'unmappable' && !it.is_unmappable) return false
    if (qNorm) {
      const hay = normalizeHr(`${it.name} ${it.place} ${it.country} ${it.geocode_query}`)
      if (!hay.includes(qNorm)) return false
    }
    return true
  })

  return {
    layer: layerRow,
    counts: {
      total: items.length,
      withCoords,
      missing,
      unmappable,
    },
    features: filtered,
  }
}

export function updateLayerFeatureCoordinates(
  slug: string,
  index: number,
  payload: {
    latitude: number | null
    longitude: number | null
    expectedName?: string
    geocodeQuery?: string
  }
) {
  const fc = readLayerGeoJson(slug)
  if (!Number.isInteger(index) || index < 0 || index >= fc.features.length) {
    throw new Error('Neispravan indeks točke u sloju.')
  }

  const feature = fc.features[index]
  if (!feature.properties || typeof feature.properties !== 'object') {
    feature.properties = {}
  }

  if (payload.expectedName) {
    const currName = cleanWs(String(feature.properties.name || '')).toLowerCase()
    const expName = cleanWs(payload.expectedName).toLowerCase()
    if (currName && expName && currName !== expName) {
      throw new Error('Sloj je u međuvremenu promijenjen. Osvježite popis i pokušajte ponovno.')
    }
  }

  if (payload.geocodeQuery !== undefined) {
    const cleanQ = cleanWs(payload.geocodeQuery)
    if (cleanQ) feature.properties.geocode_query = cleanQ
  }

  if (payload.latitude === null || payload.longitude === null) {
    feature.geometry = null
    feature.properties.geocode_status = 'NEEDS_GEOCODING'
  } else {
    const lat = Math.round(Number(payload.latitude) * 1e7) / 1e7
    const lng = Math.round(Number(payload.longitude) * 1e7) / 1e7
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      throw new Error('Koordinate nisu u valjanom rasponu (-90..90, -180..180).')
    }
    feature.geometry = {
      type: 'Point',
      coordinates: [lng, lat],
    }
    feature.properties.geocode_status = 'MANUAL_PIN'
  }

  const stats = recalculateAndSaveLayerGeoJson(slug, fc)
  const unmappableSet = getUnmappableNameSet(slug)
  return {
    feature: toLayerFeatureItem(feature, index, unmappableSet),
    layerStats: stats,
  }
}
