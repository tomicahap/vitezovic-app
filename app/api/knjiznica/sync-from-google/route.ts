import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService } from '@/lib/database'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { syncBooksFromGoogleFileSearch } from '@/lib/digital-library-ai'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const auth = requireModuleAccess(request, 'digital_library', { requireEdit: true })
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error || 'Nemate ovlast za sinkronizaciju Digitalne knjižnice.' },
      { status: auth.status }
    )
  }

  try {
    const result = await syncBooksFromGoogleFileSearch()

    try {
      DatabaseService.insertLog({
        userId: auth.actor.id,
        userName: auth.actor.name,
        userRole: auth.actor.role,
        action: 'Sinkronizacija iz Google File Searcha',
        details: `Ukupno u Google bazi: ${result.totalInGoogleStore} | Novih: ${result.createdCount} | Povezanih postojećih: ${result.linkedExistingCount} | Već sinkronizirano: ${result.alreadySyncedCount}`,
      })
    } catch {}

    return NextResponse.json(result)
  } catch (error: any) {
    const statusCode =
      typeof error?.statusCode === 'number'
        ? error.statusCode
        : typeof error?.status === 'number'
          ? error.status
          : 502

    console.error('[Sync From Google File Search] Error:', error)
    return NextResponse.json(
      {
        error:
          error?.message ||
          'Greška pri dohvaćanju knjiga iz Google Gemini File Search spremišta.',
      },
      { status: statusCode >= 400 && statusCode < 600 ? statusCode : 500 }
    )
  }
}
