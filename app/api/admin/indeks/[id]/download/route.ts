import { NextRequest, NextResponse } from 'next/server'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { getIndeksSubmissionById, readIndeksStoredFileBuffer } from '@/lib/indeks/service'

export const dynamic = 'force-dynamic'

function buildAsciiFallback(name: string): string {
  return (
    name
      .replace(/[čć]/gi, 'c')
      .replace(/ž/gi, 'z')
      .replace(/š/gi, 's')
      .replace(/đ/gi, 'd')
      .replace(/["\\\r\n]/g, '')
      .replace(/[^\x20-\x7E]/g, '_') || 'datoteka'
  )
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireModuleAccess(request, 'indeks')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  const { id: idStr } = await params
  const id = Number(idStr)
  if (!Number.isFinite(id) || id <= 0) {
    return NextResponse.json({ error: 'Neispravan ID prijave.' }, { status: 400 })
  }

  const submission = getIndeksSubmissionById(id)
  if (!submission || !submission.stored_filename) {
    return NextResponse.json({ error: 'Datoteka nije pronađena.' }, { status: 404 })
  }

  const buf = readIndeksStoredFileBuffer(submission.stored_filename)
  if (!buf) {
    return NextResponse.json({ error: 'Datoteka nije dostupna na poslužitelju.' }, { status: 404 })
  }

  const safeName = (submission.original_filename || submission.stored_filename).replace(/[\r\n]/g, '')
  const asciiFallback = buildAsciiFallback(safeName)

  return new NextResponse(new Uint8Array(buf), {
    headers: {
      'Content-Type': submission.file_mime || 'application/octet-stream',
      'Content-Length': String(buf.length),
      'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(safeName)}`,
      'Cache-Control': 'private, no-store',
    },
  })
}
