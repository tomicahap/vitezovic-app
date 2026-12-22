import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { getKartaLayersDir } from '@/lib/db-path'
import { ensureKartaAssetsPresent } from '@/lib/karta/seed'

export const dynamic = 'force-dynamic'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    ensureKartaAssetsPresent()
    const { slug } = await params
    const cleanSlug = String(slug || '').trim().toLowerCase()
    if (!/^[a-z0-9_]+$/.test(cleanSlug)) {
      return NextResponse.json({ error: 'Neispravan naziv sloja.' }, { status: 400 })
    }

    const filePath = path.join(getKartaLayersDir(), `${cleanSlug}.geojson`)
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: 'Sloj nije pronađen.' }, { status: 404 })
    }

    const content = fs.readFileSync(filePath, 'utf8')
    return new NextResponse(content, {
      status: 200,
      headers: {
        'Content-Type': 'application/geo+json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      },
    })
  } catch (err: any) {
    console.error('[GET /api/karta/layers] Greška:', err)
    return NextResponse.json({ error: 'Greška pri čitanju sloja.' }, { status: 500 })
  }
}
