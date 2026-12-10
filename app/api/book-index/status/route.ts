import { NextRequest, NextResponse } from 'next/server'
import {
  fetchBookIndexLibraryStatus,
  getBookIndexConfig,
} from '@/lib/book-index-server'
import { requireModuleAccess } from '@/lib/module-auth-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireModuleAccess(request, 'ai_library')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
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
      totalChunks: remote?.totalChunks ?? 0,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
