import { NextRequest, NextResponse } from 'next/server'
import {
  fetchBookIndexLibraryStatus,
  fetchBookIndexSearchLogs,
  getMaskedBookIndexConfig,
  isBookIndexAdmin,
  saveBookIndexConfig,
} from '@/lib/book-index-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  if (!isBookIndexAdmin(request)) {
    return NextResponse.json(
      { error: 'Pristup postavkama dopušten je isključivo administratoru.' },
      { status: 403 }
    )
  }

  const settings = getMaskedBookIndexConfig()
  const [status, searchLogs] = await Promise.all([
    fetchBookIndexLibraryStatus(),
    fetchBookIndexSearchLogs(30),
  ])

  return NextResponse.json(
    { settings, status, searchLogs },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}

export async function PUT(request: NextRequest) {
  if (!isBookIndexAdmin(request)) {
    return NextResponse.json(
      { error: 'Izmjena postavki dopuštena je isključivo administratoru.' },
      { status: 403 }
    )
  }

  try {
    const body = await request.json()
    const updated = saveBookIndexConfig({
      enabled: typeof body?.enabled === 'boolean' ? body.enabled : undefined,
      apiUrl: typeof body?.apiUrl === 'string' ? body.apiUrl : undefined,
      serviceToken:
        typeof body?.serviceToken === 'string' ? body.serviceToken : undefined,
      adminToken:
        typeof body?.adminToken === 'string' ? body.adminToken : undefined,
      clearServiceToken: Boolean(body?.clearServiceToken),
      clearAdminToken: Boolean(body?.clearAdminToken),
      defaultMode:
        typeof body?.defaultMode === 'string' ? body.defaultMode : undefined,
      defaultMinSimilarity:
        body?.defaultMinSimilarity !== undefined
          ? Number(body.defaultMinSimilarity)
          : undefined,
      dailyUserQueryLimit:
        body?.dailyUserQueryLimit !== undefined
          ? Number(body.dailyUserQueryLimit)
          : undefined,
      dailyTokenWarningThreshold:
        body?.dailyTokenWarningThreshold !== undefined
          ? Number(body.dailyTokenWarningThreshold)
          : undefined,
    })

    return NextResponse.json({ ok: true, settings: updated })
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Spremanje postavki nije uspjelo.' },
      { status: 400 }
    )
  }
}
