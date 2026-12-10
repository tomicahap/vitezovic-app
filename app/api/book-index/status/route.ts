import { NextRequest, NextResponse } from 'next/server'
import {
  fetchBookIndexLibraryStatus,
  getBookIndexConfig,
  resolveBookIndexActor,
} from '@/lib/book-index-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const actor = resolveBookIndexActor(request)
  if (!actor.authenticated) {
    return NextResponse.json({ error: 'Neautoriziran pristup.' }, { status: 401 })
  }

  const cfg = getBookIndexConfig()
  const remote = cfg.enabled && cfg.apiUrl ? await fetchBookIndexLibraryStatus() : null

  return NextResponse.json(
    {
      configured: Boolean(cfg.apiUrl),
      enabled: cfg.enabled,
      defaultMode: cfg.defaultMode,
      defaultMinSimilarity: cfg.defaultMinSimilarity,
      online: Boolean(remote?.online),
      totalBooks: remote?.totalBooks ?? 0,
      totalPages: remote?.totalPages ?? 0,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
