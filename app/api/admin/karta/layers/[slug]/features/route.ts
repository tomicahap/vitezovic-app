import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { DatabaseService } from '@/lib/database'
import { listLayerFeatures, updateLayerFeatureCoordinates } from '@/lib/karta/layer-features'

export const dynamic = 'force-dynamic'

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  try {
    const { slug } = await params
    const cleanSlug = String(slug || '').trim().toLowerCase()
    if (!/^[a-z0-9_]+$/.test(cleanSlug)) {
      return NextResponse.json({ error: 'Neispravan naziv sloja.' }, { status: 400 })
    }
    const filter = request.nextUrl.searchParams.get('filter') || 'all'
    const q = request.nextUrl.searchParams.get('q') || ''
    const data = listLayerFeatures(cleanSlug, { filter, q })
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Greška pri dohvaćanju točaka sloja.' }, { status: 400 })
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  try {
    const { slug } = await params
    const cleanSlug = String(slug || '').trim().toLowerCase()
    if (!/^[a-z0-9_]+$/.test(cleanSlug)) {
      return NextResponse.json({ error: 'Neispravan naziv sloja.' }, { status: 400 })
    }

    const body = await request.json().catch(() => null)
    const index = Number(body?.index)
    if (!Number.isInteger(index) || index < 0) {
      return NextResponse.json({ error: 'Neispravan indeks točke.' }, { status: 400 })
    }

    const hasLat = body?.latitude !== null && body?.latitude !== undefined && body?.latitude !== ''
    const hasLng = body?.longitude !== null && body?.longitude !== undefined && body?.longitude !== ''
    const latitude = hasLat ? Number(body.latitude) : null
    const longitude = hasLng ? Number(body.longitude) : null

    const result = updateLayerFeatureCoordinates(cleanSlug, index, {
      latitude,
      longitude,
      expectedName: body?.expectedName ? String(body.expectedName) : undefined,
      geocodeQuery: body?.geocode_query !== undefined ? String(body.geocode_query) : undefined,
    })

    try {
      DatabaseService.insertLog({
        action: latitude !== null && longitude !== null
          ? 'Karta: Ručno označeno mjesto u sloju'
          : 'Karta: Uklonjene koordinate mjesta u sloju',
        user: auth.actor.name,
        userId: auth.actor.id,
        role: auth.actor.role,
        details: `Sloj ${cleanSlug}, točka #${index} (${result.feature.name}): ${
          latitude !== null && longitude !== null ? `${latitude}, ${longitude}` : 'uklonjeno'
        }`,
        timestamp: new Date().toISOString(),
      })
    } catch {}

    return NextResponse.json({ ok: true, ...result })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Greška pri spremanju koordinata.' }, { status: 400 })
  }
}
