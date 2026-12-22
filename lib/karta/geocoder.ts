import 'server-only'
import { getKartaDb } from './db'
import { cleanWs } from './normalize'

export interface GeocodeResult {
  status: 'OK' | 'NOT_FOUND' | 'ERROR'
  latitude: number | null
  longitude: number | null
  displayName: string | null
  fromCache: boolean
  query: string
}

const globalForGeocoder = globalThis as unknown as {
  __hrdKartaGeocodeChain?: Promise<void>
  __hrdKartaLastNominatimMs?: number
}

const MIN_INTERVAL_MS = 1100

function getContactEmail(): string {
  return (
    process.env.NOMINATIM_CONTACT_EMAIL?.trim() ||
    process.env.KARTA_ADMIN_EMAIL?.trim() ||
    'rodoslovlje@rodoslovlje.hr'
  )
}

function normCacheKey(query: string): string {
  return cleanWs(query).toLowerCase()
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function runSerializedNominatim<T>(fn: () => Promise<T>): Promise<T> {
  const prev = globalForGeocoder.__hrdKartaGeocodeChain || Promise.resolve()
  let release!: () => void
  const next = new Promise<void>((resolve) => {
    release = resolve
  })
  globalForGeocoder.__hrdKartaGeocodeChain = prev.then(() => next)

  await prev
  try {
    const last = globalForGeocoder.__hrdKartaLastNominatimMs || 0
    const waitMs = MIN_INTERVAL_MS - (Date.now() - last)
    if (waitMs > 0) await sleep(waitMs)
    const result = await fn()
    globalForGeocoder.__hrdKartaLastNominatimMs = Date.now()
    return result
  } finally {
    release()
  }
}

export async function geocodeQueryWithCache(rawQuery: string): Promise<GeocodeResult> {
  const query = cleanWs(rawQuery)
  if (!query) {
    return { status: 'NOT_FOUND', latitude: null, longitude: null, displayName: null, fromCache: true, query: '' }
  }
  const key = normCacheKey(query)
  const db = getKartaDb()

  const cached = db
    .prepare(
      `SELECT latitude, longitude, display_name, status
       FROM map_geocode_cache
       WHERE query_norm = ?
       LIMIT 1`
    )
    .get(key) as { latitude: number | null; longitude: number | null; display_name: string | null; status: string } | undefined

  if (cached && (cached.status === 'OK' || cached.status === 'NOT_FOUND')) {
    return {
      status: cached.status as 'OK' | 'NOT_FOUND',
      latitude: cached.latitude,
      longitude: cached.longitude,
      displayName: cached.display_name,
      fromCache: true,
      query,
    }
  }

  return runSerializedNominatim(async () => {
    // Ponovna provjera cachea nakon čekanja u redu
    const cachedAgain = db
      .prepare('SELECT latitude, longitude, display_name, status FROM map_geocode_cache WHERE query_norm = ? LIMIT 1')
      .get(key) as { latitude: number | null; longitude: number | null; display_name: string | null; status: string } | undefined
    if (cachedAgain && (cachedAgain.status === 'OK' || cachedAgain.status === 'NOT_FOUND')) {
      return {
        status: cachedAgain.status as 'OK' | 'NOT_FOUND',
        latitude: cachedAgain.latitude,
        longitude: cachedAgain.longitude,
        displayName: cachedAgain.display_name,
        fromCache: true,
        query,
      }
    }

    const email = getContactEmail()
    try {
      const params = new URLSearchParams({
        q: query,
        format: 'jsonv2',
        limit: '1',
        email,
        'accept-language': 'hr',
      })
      const res = await fetch(`https://nominatim.openstreetmap.org/search?${params}`, {
        headers: {
          'User-Agent': `RodoslovacKartaGeocoder/1.0 (${email})`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(12000),
      })
      if (!res.ok) {
        throw new Error(`Nominatim HTTP ${res.status}`)
      }
      const data = (await res.json()) as any[]
      let status: 'OK' | 'NOT_FOUND' = 'NOT_FOUND'
      let lat: number | null = null
      let lon: number | null = null
      let displayName: string | null = null

      if (Array.isArray(data) && data.length > 0 && data[0]?.lat && data[0]?.lon) {
        lat = Math.round(Number(data[0].lat) * 1e7) / 1e7
        lon = Math.round(Number(data[0].lon) * 1e7) / 1e7
        displayName = String(data[0].display_name || '')
        status = Number.isFinite(lat) && Number.isFinite(lon) ? 'OK' : 'NOT_FOUND'
      }

      db.prepare(
        `INSERT INTO map_geocode_cache (query_norm, latitude, longitude, display_name, provider, status, fetched_at)
         VALUES (?, ?, ?, ?, 'nominatim', ?, datetime('now'))
         ON CONFLICT(query_norm) DO UPDATE SET
           latitude = excluded.latitude,
           longitude = excluded.longitude,
           display_name = excluded.display_name,
           status = excluded.status,
           fetched_at = datetime('now')`
      ).run(key, lat, lon, displayName, status)

      return { status, latitude: lat, longitude: lon, displayName, fromCache: false, query }
    } catch (err: any) {
      const msg = String(err?.message || err)
      db.prepare(
        `INSERT INTO map_geocode_cache (query_norm, latitude, longitude, display_name, provider, status, fetched_at)
         VALUES (?, NULL, NULL, ?, 'nominatim', 'ERROR', datetime('now'))
         ON CONFLICT(query_norm) DO UPDATE SET
           display_name = excluded.display_name,
           status = 'ERROR',
           fetched_at = datetime('now')`
      ).run(key, msg)
      return { status: 'ERROR', latitude: null, longitude: null, displayName: msg, fromCache: false, query }
    }
  })
}
