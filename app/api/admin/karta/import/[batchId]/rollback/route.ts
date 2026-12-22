import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { rollbackImportBatch } from '@/lib/karta/import-parser'

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ batchId: string }> }
) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const { batchId } = await params
  const id = Number(batchId)
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: 'Neispravan ID batcha.' }, { status: 400 })
  }

  try {
    const res = rollbackImportBatch(id, auth.actor.name)
    return NextResponse.json({ ok: true, ...res })
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'Rollback nije uspio.' }, { status: 400 })
  }
}
