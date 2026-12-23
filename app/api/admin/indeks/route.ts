import { NextRequest, NextResponse } from 'next/server'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { getIndeksStats, INDEKS_EXTERNAL_URL, listIndeksSubmissions } from '@/lib/indeks/service'
import { resolveIndeksAdminEmail } from '@/lib/indeks/emails'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireModuleAccess(request, 'indeks')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const sp = request.nextUrl.searchParams
    const submissions = listIndeksSubmissions({
      status: sp.get('status'),
      search: sp.get('search'),
    })
    const stats = getIndeksStats()
    return NextResponse.json(
      {
        submissions,
        stats,
        adminEmail: resolveIndeksAdminEmail(),
        externalIndexUrl: INDEKS_EXTERNAL_URL,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (err: any) {
    console.error('[GET /api/admin/indeks] Greška:', err)
    return NextResponse.json({ error: 'Greška pri dohvaćanju evidencije.' }, { status: 500 })
  }
}
