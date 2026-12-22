import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaDb } from '@/lib/karta/db'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const db = getKartaDb()
  const batchIdParam = request.nextUrl.searchParams.get('batchId')
  if (batchIdParam) {
    const errors = db
      .prepare('SELECT * FROM map_import_errors WHERE batch_id = ? ORDER BY row_number ASC, id ASC LIMIT 500')
      .all(Number(batchIdParam))
    return NextResponse.json({ errors })
  }

  const batches = db
    .prepare('SELECT * FROM map_import_batches ORDER BY created_at DESC, id DESC LIMIT 100')
    .all()
  return NextResponse.json({ batches })
}
