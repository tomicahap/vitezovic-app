import { NextRequest, NextResponse } from 'next/server'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { queryUnifiedMetrics } from '@/lib/analytics/query'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireModuleAccess(request, 'metrics')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const sp = request.nextUrl.searchParams
    const data = queryUnifiedMetrics({
      project: sp.get('project'),
      preset: sp.get('preset'),
      from: sp.get('from'),
      to: sp.get('to'),
    })
    return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err: any) {
    console.error('[GET /api/metrics] Greška:', err)
    return NextResponse.json({ error: 'Greška pri izračunu metrike.' }, { status: 500 })
  }
}
