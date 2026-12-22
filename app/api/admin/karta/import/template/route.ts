import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { buildEmptyImportTemplateBuffer } from '@/lib/karta/import-parser'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const buf = buildEmptyImportTemplateBuffer()
  return new NextResponse(buf, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="karta_predlozak_uvoz.xlsx"',
    },
  })
}
