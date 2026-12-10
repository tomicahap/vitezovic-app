import { NextRequest, NextResponse } from 'next/server'
import { fetchBookIndexBooks } from '@/lib/book-index-server'
import { requireModuleAccess } from '@/lib/module-auth-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireModuleAccess(request, 'ai_library')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  const data = await fetchBookIndexBooks({ autoSync: true })
  return NextResponse.json(data, {
    headers: { 'Cache-Control': 'no-store' },
  })
}
