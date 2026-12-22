import 'server-only'
import { getKartaDb } from './db'
import { geocodeQueryWithCache } from './geocoder'
import { cleanWs } from './normalize'

export interface GeocodeJobStatus {
  running: boolean
  stopRequested: boolean
  totalQueries: number
  processedQueries: number
  foundCount: number
  notFoundCount: number
  errorCount: number
  updatedEntries: number
  currentQuery: string | null
  startedAt: string | null
  finishedAt: string | null
  lastError: string | null
}

const globalForJob = globalThis as unknown as {
  __hrdKartaGeocodeJob?: GeocodeJobStatus
}

function getOrInitStatus(): GeocodeJobStatus {
  if (!globalForJob.__hrdKartaGeocodeJob) {
    globalForJob.__hrdKartaGeocodeJob = {
      running: false,
      stopRequested: false,
      totalQueries: 0,
      processedQueries: 0,
      foundCount: 0,
      notFoundCount: 0,
      errorCount: 0,
      updatedEntries: 0,
      currentQuery: null,
      startedAt: null,
      finishedAt: null,
      lastError: null,
    }
  }
  return globalForJob.__hrdKartaGeocodeJob
}

export function getGeocodeJobStatus(): GeocodeJobStatus & { missingEntriesCount: number; uniqueMissingQueries: number } {
  const db = getKartaDb()
  const rows = db
    .prepare(
      `SELECT place_name, country, geocode_query
       FROM map_research_entries
       WHERE latitude IS NULL OR longitude IS NULL`
    )
    .all() as Array<{ place_name: string; country: string; geocode_query: string | null }>

  const uniq = new Set<string>()
  for (const r of rows) {
    const q = cleanWs(r.geocode_query || `${r.place_name}, ${r.country}`).toLowerCase()
    if (q) uniq.add(q)
  }

  return {
    ...getOrInitStatus(),
    missingEntriesCount: rows.length,
    uniqueMissingQueries: uniq.size,
  }
}

export function stopGeocodeJob(): GeocodeJobStatus {
  const st = getOrInitStatus()
  if (st.running) {
    st.stopRequested = true
  }
  return { ...st }
}

export function startGeocodeJob(limit = 0): GeocodeJobStatus {
  const st = getOrInitStatus()
  if (st.running) return { ...st }

  const db = getKartaDb()
  const rows = db
    .prepare(
      `SELECT id, place_name, country, geocode_query
       FROM map_research_entries
       WHERE latitude IS NULL OR longitude IS NULL`
    )
    .all() as Array<{ id: number; place_name: string; country: string; geocode_query: string | null }>

  const queryMap = new Map<string, string>()
  for (const r of rows) {
    const q = cleanWs(r.geocode_query || `${r.place_name}, ${r.country}`)
    const key = q.toLowerCase()
    if (key && !queryMap.has(key)) {
      queryMap.set(key, q)
    }
  }
  let queries = Array.from(queryMap.values()).sort()
  if (limit > 0) queries = queries.slice(0, limit)

  st.running = true
  st.stopRequested = false
  st.totalQueries = queries.length
  st.processedQueries = 0
  st.foundCount = 0
  st.notFoundCount = 0
  st.errorCount = 0
  st.updatedEntries = 0
  st.currentQuery = null
  st.startedAt = new Date().toISOString()
  st.finishedAt = null
  st.lastError = null

  // Pokreni asinkrono bez blokiranja HTTP odgovora
  setImmediate(async () => {
    try {
      const updateStmt = db.prepare(`
        UPDATE map_research_entries
        SET latitude = ?, longitude = ?, coord_source = 'NOMINATIM',
            geocode_precision = CASE WHEN geocode_precision = 'MISSING' THEN 'APPROX' ELSE geocode_precision END,
            updated_at = datetime('now')
        WHERE (latitude IS NULL OR longitude IS NULL)
          AND lower(trim(COALESCE(geocode_query, place_name || ', ' || country))) = ?
      `)

      for (const q of queries) {
        if (st.stopRequested) break
        st.currentQuery = q
        const res = await geocodeQueryWithCache(q)
        st.processedQueries++
        if (res.status === 'OK' && res.latitude !== null && res.longitude !== null) {
          st.foundCount++
          const info = updateStmt.run(res.latitude, res.longitude, cleanWs(q).toLowerCase())
          st.updatedEntries += info.changes
        } else if (res.status === 'NOT_FOUND') {
          st.notFoundCount++
        } else {
          st.errorCount++
          st.lastError = res.displayName
        }
      }
    } catch (err: any) {
      st.lastError = String(err?.message || err)
    } finally {
      st.running = false
      st.currentQuery = null
      st.finishedAt = new Date().toISOString()
    }
  })

  return { ...st }
}
