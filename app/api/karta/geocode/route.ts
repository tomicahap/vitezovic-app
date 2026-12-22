import { NextRequest, NextResponse } from 'next/server'
import { geocodeQueryWithCache } from '@/lib/karta/geocoder'
import { checkRateLimit, getClientIp } from '@/lib/karta/security'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const ip = getClientIp(request)
  const rl = checkRateLimit(`karta_geo:${ip}`, 30, 60 * 1000)
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Previše upita za geokodiranje. Pokušajte za ${rl.retryAfterSec} s.` },
      { status: 429 }
    )
  }

  const q = String(request.nextUrl.searchParams.get('q') || '').trim()
  if (q.length < 2 || q.length > 200) {
    return NextResponse.json({ error: 'Unesite naziv mjesta (2–200 znakova).' }, { status: 400 })
  }

  const res = await geocodeQueryWithCache(q)
  return NextResponse.json(res)
}
