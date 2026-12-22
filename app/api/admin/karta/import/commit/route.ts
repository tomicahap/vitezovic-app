import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import path from 'path'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaImportsDir } from '@/lib/db-path'
import { validateUploadFile } from '@/lib/karta/security'
import {
  commitImportBatch,
  parseTabularBuffer,
  type DuplicateStrategy,
} from '@/lib/karta/import-parser'

const ALLOWED_EXTS = ['.xlsx', '.xls', '.csv']
const ALLOWED_MIMES = ['spreadsheet', 'excel', 'csv', 'text/plain']

export async function POST(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  let tempPath = ''
  try {
    const formData = await request.formData()
    const file = formData.get('file')
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Učitajte .xlsx, .xls ili .csv datoteku.' }, { status: 400 })
    }

    const check = validateUploadFile(file, ALLOWED_EXTS, ALLOWED_MIMES)
    if (!check.ok) {
      return NextResponse.json({ error: check.error }, { status: 400 })
    }

    const sheetName = String(formData.get('sheet') || '').trim() || null
    const strategyRaw = String(formData.get('duplicate_strategy') || 'SKIP').toUpperCase()
    const strategy: DuplicateStrategy =
      strategyRaw === 'UPDATE' || strategyRaw === 'IMPORT_REVIEW' ? strategyRaw : 'SKIP'
    let customMapping: Record<string, string> | null = null
    const rawMap = formData.get('mapping')
    if (typeof rawMap === 'string' && rawMap.trim()) {
      try { customMapping = JSON.parse(rawMap) } catch {}
    }

    const buffer = Buffer.from(await file.arrayBuffer())
    tempPath = path.join(getKartaImportsDir(), `commit_${Date.now()}_${check.safeName}`)
    fs.writeFileSync(tempPath, buffer)

    const parsed = parseTabularBuffer(buffer, check.safeName, { sheetName, customMapping })
    if (!parsed.ok) {
      return NextResponse.json(
        { error: 'Nedostaju obavezni stupci za uvoz.', issues: parsed.issues },
        { status: 400 }
      )
    }

    const result = commitImportBatch(parsed, strategy, auth.actor.name, check.safeName)
    return NextResponse.json({ ok: true, ...result })
  } catch (err: any) {
    console.error('[POST /api/admin/karta/import/commit] Greška:', err)
    return NextResponse.json({ error: err?.message || 'Greška pri uvozu datoteke.' }, { status: 500 })
  } finally {
    if (tempPath && fs.existsSync(tempPath)) {
      try { fs.unlinkSync(tempPath) } catch {}
    }
  }
}
