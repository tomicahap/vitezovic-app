import { NextRequest, NextResponse } from 'next/server'
import {
  isBookIndexAdmin,
  testBookIndexConnection,
} from '@/lib/book-index-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  if (!isBookIndexAdmin(request)) {
    return NextResponse.json(
      { error: 'Testiranje veze dopušteno je isključivo administratoru.' },
      { status: 403 }
    )
  }

  const body = await request.json().catch(() => ({}))
  const result = await testBookIndexConnection(
    typeof body?.apiUrl === 'string' ? body.apiUrl : undefined,
    typeof body?.serviceToken === 'string' ? body.serviceToken : undefined
  )
  return NextResponse.json(result)
}
