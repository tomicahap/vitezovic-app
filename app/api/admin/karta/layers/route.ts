import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaLayersDir } from '@/lib/db-path'
import { getKartaDb } from '@/lib/karta/db'
import { getPublicLayers } from '@/lib/karta/public-dto'
import { validateUploadFile } from '@/lib/karta/security'
import { parseLayerUploadBuffer } from '@/lib/karta/kmz-parser'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  return NextResponse.json({ layers: getPublicLayers() })
}

export async function POST(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  try {
    const formData = await request.formData()
    const slug = String(formData.get('slug') || '').trim().toLowerCase()
    const file = formData.get('file')
    if (!/^[a-z0-9_]+$/.test(slug)) {
      return NextResponse.json({ error: 'Odaberite valjani sloj.' }, { status: 400 })
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Učitajte .kmz, .kml ili .geojson datoteku.' }, { status: 400 })
    }

    const check = validateUploadFile(file, ['.kmz', '.kml', '.geojson', '.json'], ['zip', 'kml', 'xml', 'json', 'geo+json'])
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 })
    }

    const db = getKartaDb()
    const existing = db.prepare('SELECT * FROM map_layers WHERE slug = ? LIMIT 1').get(slug) as any
    if (!existing) {
      return NextResponse.json({ error: `Sloj '${slug}' nije pronađen.` }, { status: 404 })
    }

    const buf = Buffer.from(await file.arrayBuffer())
    const parsed = parseLayerUploadBuffer(buf, check.safeName, slug, existing.color_hex || '#64748b')
    const outFile = `${slug}.geojson`
    const outPath = path.join(getKartaLayersDir(), outFile)
    fs.writeFileSync(
      outPath,
      JSON.stringify({ type: 'FeatureCollection', features: parsed.features }, null, 2),
      'utf8'
    )

    db.prepare(
      `UPDATE map_layers
       SET geojson_path = ?, feature_count = ?, coords_count = ?, needs_geocoding = ?, updated_at = datetime('now')
       WHERE slug = ?`
    ).run(outFile, parsed.featureCount, parsed.coordsCount, parsed.needsGeocoding, slug)

    db.prepare(
      `INSERT INTO map_import_batches (import_type, filename, total_rows, inserted_entries, status, imported_by)
       VALUES ('KMZ_LAYERS', ?, ?, ?, 'COMMITTED', ?)`
    ).run(check.safeName, parsed.featureCount, parsed.coordsCount, auth.actor.name)

    return NextResponse.json({
      ok: true,
      slug,
      featureCount: parsed.featureCount,
      coordsCount: parsed.coordsCount,
      needsGeocoding: parsed.needsGeocoding,
    })
  } catch (err: any) {
    console.error('[POST /api/admin/karta/layers] Greška:', err)
    return NextResponse.json({ error: err?.message || 'Greška pri osvježavanju sloja.' }, { status: 500 })
  }
}
