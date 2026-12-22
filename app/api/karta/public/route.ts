import { NextRequest, NextResponse } from 'next/server'
import { queryPublicKartaData } from '@/lib/karta/public-dto'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams
    const data = queryPublicKartaData({
      surname: sp.get('surname') || undefined,
      ir: sp.get('ir') || undefined,
      country: sp.get('country') || undefined,
      place: sp.get('place') || undefined,
      parish: sp.get('parish') || undefined,
      religion: sp.get('religion') || undefined,
      source: sp.get('source') || undefined,
    })

    return NextResponse.json(data, {
      headers: {
        'Cache-Control': 'no-store',
      },
    })
  } catch (err: any) {
    console.error('[GET /api/karta/public] Greška:', err)
    return NextResponse.json(
      { error: 'Nije moguće učitati javne podatke Karte.' },
      { status: 500 }
    )
  }
}
