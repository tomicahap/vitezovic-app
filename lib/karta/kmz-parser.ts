import 'server-only'
import AdmZip from 'adm-zip'
import { load } from 'cheerio'
import type Database from 'better-sqlite3'
import { cleanWs } from './normalize'

export interface CanonicalLayerSpec {
  slug: string
  label_hr: string
  label_kml: string
  icon_file: string
  color_hex: string
  sort_order: number
}

export const DEFAULT_AUXILIARY_LAYERS: CanonicalLayerSpec[] = [
  {
    slug: 'civil',
    label_hr: 'Građanski matični uredi (Civil)',
    label_kml: 'Civil (Građanski)',
    icon_file: 'icon-1.png',
    color_hex: '#E65100',
    sort_order: 1,
  },
  {
    slug: 'evangelical',
    label_hr: 'Evangelička crkva',
    label_kml: 'Evangelical (Evangelička crkva)',
    icon_file: 'icon-2.png',
    color_hex: '#097138',
    sort_order: 2,
  },
  {
    slug: 'greek_catholic',
    label_hr: 'Grkokatolička crkva',
    label_kml: 'Greek Catholic (Grkokatolička crkva)',
    icon_file: 'icon-3.png',
    color_hex: '#FFEA00',
    sort_order: 3,
  },
  {
    slug: 'jewish',
    label_hr: 'Židovska općina / matice',
    label_kml: 'Jewish (Židovska)',
    icon_file: 'icon-4.png',
    color_hex: '#A52714',
    sort_order: 4,
  },
  {
    slug: 'military',
    label_hr: 'Vojni matični uredi',
    label_kml: 'Military (Vojni)',
    icon_file: 'icon-5.png',
    color_hex: '#795548',
    sort_order: 5,
  },
  {
    slug: 'orthodox',
    label_hr: 'Pravoslavna crkva',
    label_kml: 'Orthodox (Pravoslavna crkva)',
    icon_file: 'icon-6.png',
    color_hex: '#757575',
    sort_order: 6,
  },
  {
    slug: 'reformed_christian',
    label_hr: 'Reformska crkva',
    label_kml: 'Reformed Christian (Reformska crkva)',
    icon_file: 'icon-7.png',
    color_hex: '#880E4F',
    sort_order: 7,
  },
  {
    slug: 'roman_catholic',
    label_hr: 'Rimokatolička crkva',
    label_kml: 'Roman Catholic (Rimokatolička crkva)',
    icon_file: 'icon-8.png',
    color_hex: '#0097A7',
    sort_order: 8,
  },
]

export function ensureDefaultLayersInDb(db: Database.Database): void {
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO map_layers (
      slug, label_hr, label_kml, geojson_path, icon_path, color_hex,
      default_visible, sort_order, feature_count, coords_count, needs_geocoding, unmappable_json
    ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, 0, 0, '[]')
  `)
  for (const l of DEFAULT_AUXILIARY_LAYERS) {
    stmt.run(l.slug, l.label_hr, l.label_kml, `${l.slug}.geojson`, l.icon_file, l.color_hex, l.sort_order)
  }
}

export function matchFolderNameToSlug(folderName: string): string | null {
  const n = cleanWs(folderName).toLowerCase()
  if (!n) return null
  if (n.includes('istraživanj') || n.includes('istrazivanj')) return null
  if (n.includes('greek catholic') || n.includes('grkokatolič') || n.includes('grkokatolic')) return 'greek_catholic'
  if (n.includes('roman catholic') || n.includes('rimokatolič') || n.includes('rimokatolic')) return 'roman_catholic'
  if (n.includes('reformed') || n.includes('reformsk')) return 'reformed_christian'
  if (n.includes('evangelical') || n.includes('evangelič') || n.includes('evangelic')) return 'evangelical'
  if (n.includes('jewish') || n.includes('židovsk') || n.includes('zidovsk')) return 'jewish'
  if (n.includes('military') || n.includes('vojni')) return 'military'
  if (n.includes('orthodox') || n.includes('pravoslavn')) return 'orthodox'
  if (n.includes('civil') || n.includes('građansk') || n.includes('gradjansk')) return 'civil'
  return null
}

function isUnmappableGeneric(name: string, hasGeom: boolean): boolean {
  if (hasGeom) return false
  const lower = cleanWs(name).toLowerCase()
  return (
    lower.startsWith('nepoznata') ||
    lower.startsWith('nahodište dubrovnik') ||
    lower.startsWith('nahodiste dubrovnik') ||
    lower.startsWith('razne,') ||
    lower === 'razne'
  )
}

export interface UnmappableGenericItem {
  name: string
  place: string
  country: string
  url: string
}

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
  unmappableItems: UnmappableGenericItem[]
}

export interface ParsedFullKmzResult {
  layers: Array<ParsedLayerGeoJson & { slug: string; label_hr: string; folder_name: string }>
  icons: Array<{ filename: string; buffer: Buffer }>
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

function extractPlacemarkFeatures(
  $: ReturnType<typeof load>,
  container: any,
  layerSlug: string,
  colorHex: string
): ParsedLayerGeoJson {
  const features: ParsedLayerFeature[] = []
  const unmappableItems: UnmappableGenericItem[] = []

  $(container)
    .find('Placemark')
    .each((_, el) => {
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

      const unmappable = isUnmappableGeneric(finalName, geom !== null)
      if (unmappable) {
        unmappableItems.push({
          name: finalName,
          place,
          country,
          url: fsUrl,
        })
      }

      features.push({
        type: 'Feature',
        geometry: geom,
        properties: {
          layer_slug: layerSlug,
          name: finalName,
          place,
          country,
          geocode_query: finalName,
          geocode_status: geom ? 'KMZ_POINT' : unmappable ? 'UNMAPPABLE_GENERIC' : 'NEEDS_GEOCODING',
          familysearch_url: fsUrl,
          color: colorHex,
        },
      })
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
    unmappableItems,
  }
}

function readKmlFromBuffer(buffer: Buffer, filename: string): {
  kmlText: string
  icons: Array<{ filename: string; buffer: Buffer }>
} {
  const lower = filename.toLowerCase()
  const icons: Array<{ filename: string; buffer: Buffer }> = []

  if (lower.endsWith('.kmz')) {
    const zip = new AdmZip(buffer)
    const entries = zip.getEntries()
    const kmlEntry = entries.find((e) => e.entryName.toLowerCase().endsWith('.kml'))
    if (!kmlEntry) {
      throw new Error('KMZ arhiva ne sadrži .kml datoteku.')
    }
    for (const e of entries) {
      if (e.isDirectory) continue
      const base = e.entryName.split('/').pop()?.toLowerCase() || ''
      if (/^icon-[1-9]\.png$/.test(base)) {
        icons.push({ filename: base, buffer: e.getData() })
      }
    }
    return { kmlText: kmlEntry.getData().toString('utf8'), icons }
  }

  if (lower.endsWith('.kml')) {
    return { kmlText: buffer.toString('utf8'), icons }
  }

  throw new Error('Nepodržani format sloja. Dopušteno: .geojson, .kml, .kmz')
}

/**
 * Parsira cjeloviti Google My Maps .kmz/.kml sa svih 8 referentnih FamilySearch slojeva
 * (preskače glavni sloj "Mjesta rodoslovnih istraživanja") i izvlači icon-1..icon-9.png.
 */
export function parseFullKmzAllLayers(
  buffer: Buffer,
  filename: string,
  colorBySlug?: Record<string, string>
): ParsedFullKmzResult {
  const { kmlText, icons } = readKmlFromBuffer(buffer, filename)
  const $ = load(kmlText, { xmlMode: true })
  const layers: Array<ParsedLayerGeoJson & { slug: string; label_hr: string; folder_name: string }> = []

  $('Folder').each((_, el) => {
    const folderName = cleanWs($(el).children('name').first().text())
    const slug = matchFolderNameToSlug(folderName)
    if (!slug) return
    const spec = DEFAULT_AUXILIARY_LAYERS.find((s) => s.slug === slug)
    const color = colorBySlug?.[slug] || spec?.color_hex || '#64748b'
    const parsed = extractPlacemarkFeatures($, el, slug, color)
    layers.push({
      ...parsed,
      slug,
      label_hr: spec?.label_hr || folderName,
      folder_name: folderName,
    })
  })

  return { layers, icons }
}

/**
 * Parsira .geojson, .kml ili .kmz za jedan zadani sloj.
 * Ako KMZ/KML sadrži više <Folder> elemenata i jedan odgovara `layerSlug`, uzima ISKLJUČIVO taj folder!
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
    const unmappableItems: UnmappableGenericItem[] = []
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

      const fsUrl = String(p.familysearch_url || p.url || '')
      const unmappable =
        p.geocode_status === 'UNMAPPABLE_GENERIC' || isUnmappableGeneric(name, geom !== null)
      if (unmappable) {
        unmappableItems.push({ name, place, country, url: fsUrl })
      }

      return {
        type: 'Feature',
        geometry: geom,
        properties: {
          layer_slug: layerSlug,
          name,
          place,
          country,
          geocode_query: cleanWs(p.geocode_query || name),
          geocode_status: String(
            p.geocode_status || (geom ? 'KMZ_POINT' : unmappable ? 'UNMAPPABLE_GENERIC' : 'NEEDS_GEOCODING')
          ),
          familysearch_url: fsUrl,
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
      unmappableItems,
    }
  }

  const { kmlText } = readKmlFromBuffer(buffer, filename)
  const $ = load(kmlText, { xmlMode: true })

  // Ako KMZ/KML sadrži više foldera, pronađi točno odgovarajući folder za zadani sloj
  const folders = $('Folder')
  if (folders.length > 0) {
    let matchedFolder: any = null
    folders.each((_, el) => {
      const fName = cleanWs($(el).children('name').first().text())
      if (matchFolderNameToSlug(fName) === layerSlug) {
        matchedFolder = el
      }
    })
    if (matchedFolder) {
      return extractPlacemarkFeatures($, matchedFolder, layerSlug, colorHex)
    }
  }

  return extractPlacemarkFeatures($, $.root(), layerSlug, colorHex)
}
