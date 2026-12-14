import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService, DigitalLibraryTelemetryDB, getAppDb } from '@/lib/database'
import { getVerifiedSession } from '@/lib/session-auth'
import { extractActor } from '@/lib/trash'
import { isAdminRecord } from '@/src/services/member-service'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function isAdminAuthorized(request: NextRequest): boolean {
  const session = getVerifiedSession(request)
  if (session && String(session.role || '').trim().toLowerCase() === 'admin') {
    return true
  }
  const actor = extractActor(request)
  return Boolean(session && String(actor.role || '').trim().toLowerCase() === 'admin')
}

export async function GET(request: NextRequest) {
  if (!isAdminAuthorized(request)) {
    return NextResponse.json(
      { error: 'Pristup odbijen. Nadzor knjižnice dostupan je isključivo administratoru.' },
      { status: 403 }
    )
  }

  try {
    const historyLimit = Number(request.nextUrl.searchParams.get('historyLimit') || 100)
    const q = request.nextUrl.searchParams.get('q') || ''

    const libraryStats = DigitalLibraryTelemetryDB.getPublicLibraryStats()
    const searchStats = DigitalLibraryTelemetryDB.getSearchStats()
    const onlineUsers = DigitalLibraryTelemetryDB.listActivePresence(75)
    const searchHistory = DigitalLibraryTelemetryDB.listSearchHistory({
      limit: historyLimit,
      search: q,
    })

    const db = getAppDb()
    const pendingRows = db
      .prepare(
        `SELECT
           id, name, email, phone, address, oib,
           membershipNumber, registryNumber, joinDate,
           payments, status, paymentStatus, status_clana,
           statute_accepted, statute_accepted_at,
           membership_application_status, created_at
         FROM members
         WHERE membership_application_status = 'pending_payment'
         ORDER BY datetime(created_at) DESC, id DESC`
      )
      .all() as any[]

    const pendingApplications = pendingRows
      .filter((r) => !isAdminRecord(r))
      .map((r) => {
        let paymentsList: any[] = []
        try {
          paymentsList = r.payments ? JSON.parse(r.payments) : []
        } catch {}
        const normalizedPaymentsCount = Array.isArray(paymentsList) ? paymentsList.length : 0
        const paidTableRow = db
          .prepare('SELECT COUNT(*) AS c FROM payments WHERE memberId = ?')
          .get(Number(r.id)) as any
        const paymentsCount = Math.max(normalizedPaymentsCount, Number(paidTableRow?.c || 0))
        return {
          id: Number(r.id),
          name: r.name,
          email: r.email,
          phone: r.phone || '',
          address: r.address || '',
          oib: r.oib || '',
          membershipNumber: r.membershipNumber || '',
          registryNumber: r.registryNumber || '',
          joinDate: r.joinDate || '',
          statuteAccepted: r.statute_accepted === 1,
          statuteAcceptedAt: r.statute_accepted_at || null,
          paymentsCount,
          createdAt: r.created_at || null,
        }
      })

    const recentLogs = DatabaseService.getLogs(40).filter((l: any) =>
      String(l.action || '').toLowerCase().includes('knjižnic') ||
      String(l.action || '').toLowerCase().includes('pristupnic') ||
      String(l.action || '').toLowerCase().includes('članstv')
    )

    return NextResponse.json(
      {
        stats: {
          totalBooks: libraryStats.totalBooks,
          totalScannedPages: libraryStats.totalScannedPages,
          totalSearches: searchStats.totalSearches,
          searchesToday: searchStats.searchesToday,
          uniqueSearchers: searchStats.uniqueSearchers,
          onlineCount: onlineUsers.length,
          searchingCount: onlineUsers.filter((u) => u.status === 'searching').length,
        },
        onlineUsers,
        searchHistory,
        pendingApplications,
        recentLibraryLogs: recentLogs.slice(0, 15),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    console.error('[Library Admin Telemetry GET Error]:', error)
    return NextResponse.json(
      { error: error?.message || 'Greška pri dohvaćanju podataka za nadzor knjižnice.' },
      { status: 500 }
    )
  }
}
