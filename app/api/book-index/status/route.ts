import { NextRequest, NextResponse } from 'next/server'
import {
  checkUserDailyBookIndexQuota,
  fetchBookIndexLibraryStatus,
  getBookIndexConfig,
  getUserRecentBookIndexQueries,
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
  const userRef = String(auth.actor.email || auth.actor.name || auth.actor.id || '')
  const userQuota = checkUserDailyBookIndexQuota(
    auth.actor.id,
    userRef,
    auth.actor.role === 'admin'
  )
  const recentUserQueries = getUserRecentBookIndexQueries(auth.actor.id, userRef, 5)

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
      userQuota,
      recentUserQueries,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
