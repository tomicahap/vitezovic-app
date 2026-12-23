import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaIconsDir, getKartaLayersDir } from '@/lib/db-path'
import { getKartaDb } from '@/lib/karta/db'
import { getPublicLayers } from '@/lib/karta/public-dto'
import { validateUploadFile } from '@/lib/karta/security'
import {
  DEFAULT_AUXILIARY_LAYERS,
  ensureDefaultLayersInDb,
  parseFullKmzAllLayers,
  parseLayerUploadBuffer,
} from '@/lib/karta/kmz-parser'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  const db = getKartaDb()
  ensureDefaultLayersInDb(db)
  return NextResponse.json({ layers: getPublicLayers() })
}

export async function POST(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  try {
    const formData = await request.formData()
    const slug = String(formData.get('slug') || 'all').trim().toLowerCase()
    const file = formData.get('file')
    if (slug !== 'all' && !/^[a-z0-9_]+$/.test(slug)) {
      return NextResponse.json({ error: 'Odaberite valjani sloj.' }, { status: 400 })
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Učitajte .kmz, .kml ili .geojson datoteku.' }, { status: 400 })
    }

    const check = validateUploadFile(
      file,
      ['.kmz', '.kml', '.geojson', '.json'],
      ['zip', 'kmz', 'kml', 'google-earth', 'xml', 'json', 'geo+json']
    )
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 })
    }

    const db = getKartaDb()
    ensureDefaultLayersInDb(db)

    const buf = Buffer.from(await file.arrayBuffer())
    const layersDir = getKartaLayersDir()
    const iconsDir = getKartaIconsDir()

    // Automatsko prepoznavanje i osvježavanje svih 8 slojeva iz jednog KMZ/KML paketa
    if (slug === 'all') {
      if (check.ext !== '.kmz' && check.ext !== '.kml') {
        return NextResponse.json(
          { error: 'Za automatsko osvježavanje svih slojeva učitajte cjeloviti .kmz ili .kml. Za .geojson odaberite pojedinačni sloj.' },
          { status: 400 }
        )
      }

      const colorBySlug: Record<string, string> = {}
      for (const l of DEFAULT_AUXILIARY_LAYERS) colorBySlug[l.slug] = l.color_hex
      const existingRows = db.prepare('SELECT slug, color_hex FROM map_layers').all() as Array<{ slug: string; color_hex: string }>
      for (const r of existingRows) {
        if (r.color_hex) colorBySlug[r.slug] = r.color_hex
      }

      const full = parseFullKmzAllLayers(buf, check.safeName, colorBySlug)
      if (full.layers.length === 0) {
        return NextResponse.json(
          { error: 'U učitanoj KMZ/KML datoteci nije pronađen nijedan prepoznatljivi referentni sloj (Folder).' },
          { status: 400 }
        )
      }

      const updateStmt = db.prepare(`
        UPDATE map_layers
        SET geojson_path = ?, feature_count = ?, coords_count = ?, needs_geocoding = ?,
            unmappable_json = ?, updated_at = datetime('now')
        WHERE slug = ?
      `)

      const updatedLayers: Array<{
        slug: string
        label_hr: string
        featureCount: number
        coordsCount: number
        needsGeocoding: number
        unmappableCount: number
      }> = []

      let totalFeatures = 0
      let totalWithCoords = 0

      for (const l of full.layers) {
        const outFile = `${l.slug}.geojson`
        const outPath = path.join(layersDir, outFile)
        fs.writeFileSync(
          outPath,
          JSON.stringify({ type: 'FeatureCollection', features: l.features }, null, 2),
          'utf8'
        )
        updateStmt.run(
          outFile,
          l.featureCount,
          l.coordsCount,
          l.needsGeocoding,
          JSON.stringify(l.unmappableItems || []),
          l.slug
        )
        totalFeatures += l.featureCount
        totalWithCoords += l.coordsCount
        updatedLayers.push({
          slug: l.slug,
          label_hr: l.label_hr,
          featureCount: l.featureCount,
          coordsCount: l.coordsCount,
          needsGeocoding: l.needsGeocoding,
          unmappableCount: l.unmappableItems.length,
        })
      }

      let extractedIcons = 0
      for (const icon of full.icons) {
        try {
          fs.writeFileSync(path.join(iconsDir, icon.filename), icon.buffer)
          extractedIcons++
        } catch {}
      }

      db.prepare(
        `INSERT INTO map_import_batches (import_type, filename, total_rows, inserted_entries, status, summary_json, imported_by)
         VALUES ('KMZ_LAYERS', ?, ?, ?, 'COMMITTED', ?, ?)`
      ).run(
        check.safeName,
        totalFeatures,
        totalWithCoords,
        JSON.stringify({ mode: 'all', updatedLayers, extractedIcons }),
        auth.actor.name
      )

      return NextResponse.json({
        ok: true,
        mode: 'all',
        updatedLayers,
        totalFeatures,
        totalWithCoords,
        extractedIcons,
      })
    }

    // Pojedinačni sloj
    const existing = db.prepare('SELECT * FROM map_layers WHERE slug = ? LIMIT 1').get(slug) as any
    if (!existing) {
      return NextResponse.json({ error: `Sloj '${slug}' nije pronađen.` }, { status: 404 })
    }

    const parsed = parseLayerUploadBuffer(buf, check.safeName, slug, existing.color_hex || '#64748b')
    const outFile = `${slug}.geojson`
    const outPath = path.join(layersDir, outFile)
    fs.writeFileSync(
      outPath,
      JSON.stringify({ type: 'FeatureCollection', features: parsed.features }, null, 2),
      'utf8'
    )

    db.prepare(
      `UPDATE map_layers
       SET geojson_path = ?, feature_count = ?, coords_count = ?, needs_geocoding = ?,
           unmappable_json = ?, updated_at = datetime('now')
       WHERE slug = ?`
    ).run(
      outFile,
      parsed.featureCount,
      parsed.coordsCount,
      parsed.needsGeocoding,
      JSON.stringify(parsed.unmappableItems || []),
      slug
    )

    db.prepare(
      `INSERT INTO map_import_batches (import_type, filename, total_rows, inserted_entries, status, summary_json, imported_by)
       VALUES ('KMZ_LAYERS', ?, ?, ?, 'COMMITTED', ?, ?)`
    ).run(
      check.safeName,
      parsed.featureCount,
      parsed.coordsCount,
      JSON.stringify({ mode: 'single', slug }),
      auth.actor.name
    )

    return NextResponse.json({
      ok: true,
      mode: 'single',
      slug,
      label_hr: existing.label_hr,
      featureCount: parsed.featureCount,
      coordsCount: parsed.coordsCount,
      needsGeocoding: parsed.needsGeocoding,
      updatedLayers: [
        {
          slug,
          label_hr: existing.label_hr,
          featureCount: parsed.featureCount,
          coordsCount: parsed.coordsCount,
          needsGeocoding: parsed.needsGeocoding,
          unmappableCount: parsed.unmappableItems.length,
        },
      ],
      totalFeatures: parsed.featureCount,
      totalWithCoords: parsed.coordsCount,
      extractedIcons: 0,
    })
  } catch (err: any) {
    console.error('[POST /api/admin/karta/layers] Greška:', err)
    return NextResponse.json({ error: err?.message || 'Greška pri osvježavanju sloja.' }, { status: 500 })
  }
}
