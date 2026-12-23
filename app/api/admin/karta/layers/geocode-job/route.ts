import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import {
  getLayerGeocodeJobStatus,
  startLayerGeocodeJob,
  stopLayerGeocodeJob,
} from '@/lib/karta/layer-geocode-job'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  return NextResponse.json(getLayerGeocodeJobStatus(), { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const body = await request.json().catch(() => ({}))
  const action = String(body?.action || 'start').toLowerCase()
  if (action === 'stop') {
    return NextResponse.json(stopLayerGeocodeJob())
  }
  const slug = String(body?.slug || 'all').trim().toLowerCase()
  if (slug !== 'all' && !/^[a-z0-9_]+$/.test(slug)) {
    return NextResponse.json({ error: 'Neispravan naziv sloja.' }, { status: 400 })
  }
  const limit = Number(body?.limit) || 0
  return NextResponse.json(startLayerGeocodeJob(slug, limit))
}
