import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getGeocodeJobStatus, startGeocodeJob, stopGeocodeJob } from '@/lib/karta/geocode-job'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })
  return NextResponse.json(getGeocodeJobStatus())
}

export async function POST(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const body = await request.json().catch(() => ({}))
  const action = String(body?.action || 'start').toLowerCase()
  if (action === 'stop') {
    return NextResponse.json(stopGeocodeJob())
  }
  const limit = Number(body?.limit) || 0
  return NextResponse.json(startGeocodeJob(limit))
}
