import 'server-only'
import { getKartaDb } from './db'
import { geocodeQueryWithCache } from './geocoder'
import { cleanWs } from './normalize'
import {
  isGenericUnmappableFeature,
  isValidPointGeometry,
  readLayerGeoJson,
  recalculateAndSaveLayerGeoJson,
} from './layer-features'

export interface LayerGeocodeJobStatus {
  running: boolean
  stopRequested: boolean
  targetSlug: string
  currentLayerSlug: string | null
  currentLayerLabel: string | null
  currentQuery: string | null
  totalItems: number
  processedItems: number
  foundCount: number
  notFoundCount: number
  errorCount: number
  updatedFeatures: number
  startedAt: string | null
  finishedAt: string | null
  lastError: string | null
}

const globalForLayerJob = globalThis as unknown as {
  __hrdKartaLayerGeocodeJob?: LayerGeocodeJobStatus
}

function getOrInitStatus(): LayerGeocodeJobStatus {
  if (!globalForLayerJob.__hrdKartaLayerGeocodeJob) {
    globalForLayerJob.__hrdKartaLayerGeocodeJob = {
      running: false,
      stopRequested: false,
      targetSlug: 'all',
      currentLayerSlug: null,
      currentLayerLabel: null,
      currentQuery: null,
      totalItems: 0,
      processedItems: 0,
      foundCount: 0,
      notFoundCount: 0,
      errorCount: 0,
      updatedFeatures: 0,
      startedAt: null,
      finishedAt: null,
      lastError: null,
    }
  }
  return globalForLayerJob.__hrdKartaLayerGeocodeJob
}

function buildFallbackQuery(primary: string): string | null {
  if (!primary.includes('(') || !primary.includes(')')) return null
  const stripped = cleanWs(primary.replace(/\([^)]*\)/g, ' '))
  return stripped && stripped.toLowerCase() !== primary.toLowerCase() ? stripped : null
}

export function getLayerGeocodeJobStatus(): LayerGeocodeJobStatus & {
  totalMissingAcrossLayers: number
  perLayerMissing: Record<string, number>
} {
  const db = getKartaDb()
  const rows = db
    .prepare('SELECT slug, needs_geocoding FROM map_layers ORDER BY sort_order ASC')
    .all() as Array<{ slug: string; needs_geocoding: number }>

  let totalMissingAcrossLayers = 0
  const perLayerMissing: Record<string, number> = {}
  for (const r of rows) {
    const m = Math.max(0, Number(r.needs_geocoding || 0))
    perLayerMissing[r.slug] = m
    totalMissingAcrossLayers += m
  }

  return {
    ...getOrInitStatus(),
    totalMissingAcrossLayers,
    perLayerMissing,
  }
}

export function stopLayerGeocodeJob(): LayerGeocodeJobStatus {
  const st = getOrInitStatus()
  if (st.running) {
    st.stopRequested = true
  }
  return { ...st }
}

export function startLayerGeocodeJob(slug = 'all', limit = 0): LayerGeocodeJobStatus {
  const st = getOrInitStatus()
  if (st.running) return { ...st }

  const cleanSlug = String(slug || 'all').trim().toLowerCase()
  const db = getKartaDb()
  const targetLayers = (
    cleanSlug === 'all'
      ? db.prepare('SELECT slug, label_hr, unmappable_json FROM map_layers ORDER BY sort_order ASC').all()
      : db.prepare('SELECT slug, label_hr, unmappable_json FROM map_layers WHERE slug = ?').all(cleanSlug)
  ) as Array<{ slug: string; label_hr: string; unmappable_json?: string }>

  if (targetLayers.length === 0) {
    st.lastError = `Sloj '${cleanSlug}' nije pronađen.`
    return { ...st }
  }

  // Izračunaj ukupan broj stavki za geokodiranje
  const layerWork: Array<{
    slug: string
    label_hr: string
    fc: ReturnType<typeof readLayerGeoJson>
    pendingIndices: number[]
  }> = []
  let totalItems = 0

  for (const l of targetLayers) {
    let fc: ReturnType<typeof readLayerGeoJson>
    try {
      fc = readLayerGeoJson(l.slug)
    } catch {
      continue
    }
    const unmappableSet = new Set<string>()
    try {
      const arr = JSON.parse(l.unmappable_json || '[]')
      if (Array.isArray(arr)) {
        for (const u of arr) {
          const n = cleanWs(String(u?.name || '')).toLowerCase()
          if (n) unmappableSet.add(n)
        }
      }
    } catch {}

    const pendingIndices: number[] = []
    for (let i = 0; i < fc.features.length; i++) {
      const f = fc.features[i]
      if (isValidPointGeometry(f?.geometry)) continue
      if (isGenericUnmappableFeature(f, unmappableSet)) continue
      pendingIndices.push(i)
    }
    if (pendingIndices.length > 0) {
      layerWork.push({ slug: l.slug, label_hr: l.label_hr, fc, pendingIndices })
      totalItems += pendingIndices.length
    }
  }

  if (limit > 0 && totalItems > limit) {
    totalItems = limit
  }

  st.running = true
  st.stopRequested = false
  st.targetSlug = cleanSlug
  st.currentLayerSlug = null
  st.currentLayerLabel = null
  st.currentQuery = null
  st.totalItems = totalItems
  st.processedItems = 0
  st.foundCount = 0
  st.notFoundCount = 0
  st.errorCount = 0
  st.updatedFeatures = 0
  st.startedAt = new Date().toISOString()
  st.finishedAt = null
  st.lastError = null

  setImmediate(async () => {
    let remaining = limit > 0 ? limit : Number.POSITIVE_INFINITY
    try {
      for (const work of layerWork) {
        if (st.stopRequested || remaining <= 0) break
        st.currentLayerSlug = work.slug
        st.currentLayerLabel = work.label_hr
        let dirtySinceSave = 0

        try {
          for (const idx of work.pendingIndices) {
            if (st.stopRequested || remaining <= 0) break
            remaining--

            const f = work.fc.features[idx]
            if (!f.properties || typeof f.properties !== 'object') f.properties = {}
            const place = cleanWs(String(f.properties.place || f.properties.name || ''))
            const country = cleanWs(String(f.properties.country || ''))
            const primaryQuery = cleanWs(
              String(f.properties.geocode_query || (country ? `${place}, ${country}` : place))
            )

            st.currentQuery = primaryQuery || place
            if (!primaryQuery) {
              f.properties.geocode_status = 'NOT_FOUND'
              st.processedItems++
              st.notFoundCount++
              dirtySinceSave++
              continue
            }

            let res = await geocodeQueryWithCache(primaryQuery)
            if (res.status === 'NOT_FOUND') {
              const fallback = buildFallbackQuery(primaryQuery)
              if (fallback) {
                st.currentQuery = fallback
                const fbRes = await geocodeQueryWithCache(fallback)
                if (fbRes.status === 'OK') {
                  res = fbRes
                }
              }
            }

            st.processedItems++
            if (res.status === 'OK' && res.latitude !== null && res.longitude !== null) {
              f.geometry = {
                type: 'Point',
                coordinates: [res.longitude, res.latitude],
              }
              f.properties.geocode_status = 'NOMINATIM'
              st.foundCount++
              st.updatedFeatures++
              dirtySinceSave++
            } else if (res.status === 'NOT_FOUND') {
              f.properties.geocode_status = 'NOT_FOUND'
              st.notFoundCount++
              dirtySinceSave++
            } else {
              st.errorCount++
              st.lastError = res.displayName
            }

            if (dirtySinceSave >= 10) {
              recalculateAndSaveLayerGeoJson(work.slug, work.fc)
              dirtySinceSave = 0
            }
          }
        } finally {
          if (dirtySinceSave > 0) {
            try {
              recalculateAndSaveLayerGeoJson(work.slug, work.fc)
            } catch {}
          }
        }
      }
    } catch (err: any) {
      st.lastError = String(err?.message || err)
    } finally {
      st.running = false
      st.currentLayerSlug = null
      st.currentLayerLabel = null
      st.currentQuery = null
      st.finishedAt = new Date().toISOString()
    }
  })

  return { ...st }
}
