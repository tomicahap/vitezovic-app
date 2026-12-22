import 'server-only'
import AdmZip from 'adm-zip'
import { load } from 'cheerio'
import { cleanWs } from './normalize'

export interface ParsedLayerFeature {
  type: 'Feature'
  geometry: { type: 'Point'; coordinates: [number, number] } | null
  properties: {
    layer_slug: string
    name: string
    place: string
    country: string
    geocode_query: string
    geocode_status: string
    familysearch_url: string
    color: string
  }
}

export interface ParsedLayerGeoJson {
  type: 'FeatureCollection'
  features: ParsedLayerFeature[]
  featureCount: number
  coordsCount: number
  needsGeocoding: number
}

function extractFirstUrl(text: string): string {
  const m = text.match(/https?:\/\/[^\s"'<>]+/i)
  return m ? m[0].replace(/&amp;/g, '&') : ''
}

function splitPlaceCountry(name: string): { place: string; country: string } {
  const parts = name.split(',').map((p) => cleanWs(p)).filter(Boolean)
  if (parts.length <= 1) return { place: cleanWs(name), country: 'Hrvatska' }
  const last = parts[parts.length - 1]
  const country = last.toLowerCase() === 'croatia' ? 'Hrvatska' : last
  return { place: parts.slice(0, -1).join(', '), country }
}

/**
 * Parsira .geojson, .kml ili .kmz (podržava i <ExtendedData> i <description> format kao u sloju Evangelical).
 */
export function parseLayerUploadBuffer(
  buffer: Buffer,
  filename: string,
  layerSlug: string,
  colorHex: string
): ParsedLayerGeoJson {
  const lower = filename.toLowerCase()

  if (lower.endsWith('.geojson') || lower.endsWith('.json')) {
    const parsed = JSON.parse(buffer.toString('utf8'))
    const rawFeatures: any[] = Array.isArray(parsed?.features) ? parsed.features : []
    const features: ParsedLayerFeature[] = rawFeatures.map((f) => {
      const p = f.properties || {}
      const name = cleanWs(p.name || p.place || '')
      const { place, country } = p.place && p.country
        ? { place: cleanWs(p.place), country: cleanWs(p.country) }
        : splitPlaceCountry(name)
      const geom =
        f.geometry &&
        f.geometry.type === 'Point' &&
        Array.isArray(f.geometry.coordinates) &&
        f.geometry.coordinates.length >= 2 &&
        Number.isFinite(Number(f.geometry.coordinates[0])) &&
        Number.isFinite(Number(f.geometry.coordinates[1]))
          ? {
              type: 'Point' as const,
              coordinates: [Number(f.geometry.coordinates[0]), Number(f.geometry.coordinates[1])] as [number, number],
            }
          : null

      return {
        type: 'Feature',
        geometry: geom,
        properties: {
          layer_slug: layerSlug,
          name,
          place,
          country,
          geocode_query: cleanWs(p.geocode_query || name),
          geocode_status: String(p.geocode_status || (geom ? 'KMZ_POINT' : 'NEEDS_GEOCODING')),
          familysearch_url: String(p.familysearch_url || p.url || ''),
          color: colorHex,
        },
      }
    })

    const coordsCount = features.filter((f) => f.geometry !== null).length
    const needsGeocoding = features.filter(
      (f) => f.geometry === null && f.properties.geocode_status !== 'UNMAPPABLE_GENERIC'
    ).length
    return {
      type: 'FeatureCollection',
      features,
      featureCount: features.length,
      coordsCount,
      needsGeocoding,
    }
  }

  let kmlText = ''
  if (lower.endsWith('.kmz')) {
    const zip = new AdmZip(buffer)
    const entry = zip.getEntries().find((e) => e.entryName.toLowerCase().endsWith('.kml'))
    if (!entry) {
      throw new Error('KMZ arhiva ne sadrži .kml datoteku.')
    }
    kmlText = entry.getData().toString('utf8')
  } else if (lower.endsWith('.kml')) {
    kmlText = buffer.toString('utf8')
  } else {
    throw new Error('Nepodržani format sloja. Dopušteno: .geojson, .kml, .kmz')
  }

  const $ = load(kmlText, { xmlMode: true })
  const features: ParsedLayerFeature[] = []

  $('Placemark').each((_, el) => {
    const pm = $(el)
    const name = cleanWs(pm.find('name').first().text())
    const desc = pm.find('description').first().text() || ''

    // Podrška za <ExtendedData><Data name="..."><value>...</value></Data>
    const extData: Record<string, string> = {}
    pm.find('ExtendedData Data, ExtendedData SimpleData').each((__, d) => {
      const k = cleanWs($(d).attr('name') || '').toLowerCase()
      const val = cleanWs($(d).find('value').first().text() || $(d).text())
      if (k && val) extData[k] = val
    })

    // FamilySearch URL iz ExtendedData ili description (npr. Evangelical)
    let fsUrl = ''
    for (const [k, v] of Object.entries(extData)) {
      if (v.includes('familysearch.org') || k.includes('link') || k.includes('url')) {
        if (v.startsWith('http')) {
          fsUrl = v
          break
        }
      }
    }
    if (!fsUrl && desc) {
      fsUrl = extractFirstUrl(desc)
    }

    // Koordinate iz <Point><coordinates>lon,lat[,alt]</coordinates></Point>
    let geom: { type: 'Point'; coordinates: [number, number] } | null = null
    const coordStr = cleanWs(pm.find('Point coordinates').first().text())
    if (coordStr) {
      const parts = coordStr.split(',').map((s) => Number(s.trim()))
      if (parts.length >= 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
        geom = { type: 'Point', coordinates: [parts[0], parts[1]] }
      }
    }

    const { place, country } = splitPlaceCountry(name || extData.place || '')
    const finalName = name || cleanWs(`${place}, ${country}`)
    if (!finalName && !fsUrl) return

    features.push({
      type: 'Feature',
      geometry: geom,
      properties: {
        layer_slug: layerSlug,
        name: finalName,
        place,
        country,
        geocode_query: finalName,
        geocode_status: geom ? 'KMZ_POINT' : 'NEEDS_GEOCODING',
        familysearch_url: fsUrl,
        color: colorHex,
      },
    })
  })

  const coordsCount = features.filter((f) => f.geometry !== null).length
  const needsGeocoding = features.filter((f) => f.geometry === null).length

  return {
    type: 'FeatureCollection',
    features,
    featureCount: features.length,
    coordsCount,
    needsGeocoding,
  }
}
