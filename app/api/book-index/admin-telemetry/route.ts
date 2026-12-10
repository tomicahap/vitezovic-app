import { NextRequest, NextResponse } from 'next/server'
import {
  fetchBookIndexLibraryStatus,
  fetchBookIndexSearchLogs,
  fetchBookIndexUpstreamUsage,
  getLocalBookIndexUsageSummary,
  getMaskedBookIndexConfig,
  getSystemGeminiUsageSnapshot,
} from '@/lib/book-index-server'
import { requireModuleAccess } from '@/lib/module-auth-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireModuleAccess(request, 'ai_library')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  if (auth.actor.role !== 'admin') {
    return NextResponse.json(
      { error: 'Pregled tokena i potrošnje dopušten je isključivo administratoru.' },
      { status: 403 }
    )
  }

  const config = getMaskedBookIndexConfig()
  const [status, upstreamUsage, upstreamSearchLogs] = await Promise.all([
    config.enabled && config.apiUrl ? fetchBookIndexLibraryStatus() : Promise.resolve(null),
    config.enabled && config.apiUrl ? fetchBookIndexUpstreamUsage() : Promise.resolve(null),
    config.enabled && config.apiUrl ? fetchBookIndexSearchLogs(30) : Promise.resolve(null),
  ])

  const localUsage = getLocalBookIndexUsageSummary(30)
  const geminiSystem = getSystemGeminiUsageSnapshot()

  return NextResponse.json(
    {
      config,
      status,
      localUsage,
      upstreamUsage,
      upstreamSearchLogs,
      geminiSystem,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
