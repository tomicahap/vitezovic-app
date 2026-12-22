import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { getKartaIconsDir } from '@/lib/db-path'
import { ensureKartaAssetsPresent } from '@/lib/karta/seed'

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ filename: string }> }
) {
  try {
    ensureKartaAssetsPresent()
    const { filename } = await params
    const clean = String(filename || '').trim().toLowerCase()
    if (!/^icon-[1-9]\.png$/.test(clean)) {
      return NextResponse.json({ error: 'Neispravna ikona.' }, { status: 400 })
    }

    const filePath = path.join(getKartaIconsDir(), clean)
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: 'Ikona nije pronađena.' }, { status: 404 })
    }

    const buf = fs.readFileSync(filePath)
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=86400, immutable',
      },
    })
  } catch (err: any) {
    console.error('[GET /api/karta/icons] Greška:', err)
    return NextResponse.json({ error: 'Greška pri čitanju ikone.' }, { status: 500 })
  }
}
