import { NextRequest, NextResponse } from 'next/server'
import { fetchBookIndexBooks } from '@/lib/book-index-server'
import { DatabaseService } from '@/lib/database'
import { requireModuleAccess } from '@/lib/module-auth-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest) {
  const auth = requireModuleAccess(request, 'library', { requireEdit: true })
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error || 'Nemate ovlast za sinkronizaciju knjiga u Knjižnicu.' },
      { status: auth.status }
    )
  }

  const data = await fetchBookIndexBooks({ autoSync: true })
  const insertedCount = data.syncResult?.insertedCount ?? 0
  const linkedCount = data.syncResult?.linkedCount ?? 0

  try {
    DatabaseService.insertLog({
      userId: auth.actor.id,
      userName: auth.actor.name,
      userRole: auth.actor.role,
      action: 'Sinkronizacija AI Knjižnice',
      details: `Sinkronizirano iz AI baze: ${insertedCount} novih digitalnih knjiga dodano, ${linkedCount} postojećih označeno kao uvršteno u AI.`,
    })
  } catch {}

  return NextResponse.json({
    ok: true,
    online: data.online,
    totalBooks: data.totalBooks,
    insertedCount,
    linkedCount,
    books: data.books,
  })
}
