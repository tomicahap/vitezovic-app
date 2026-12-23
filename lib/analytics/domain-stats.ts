import 'server-only'
import { getDigitalLibraryDb } from '@/lib/digital-library-db'
import { getKartaDb } from '@/lib/karta/db'
import { getAppDb } from '@/lib/database'
import { getAnalyticsDb } from './db'
import { cleanSurnameForStats } from '@/lib/karta/normalize'

export interface DigitalLibraryDomainStats {
  available: boolean
  totalBooks: number
  totalOcrPages: number
  onlineNow: number
  totalSearchesAllTime: number
  searchesInPeriod: number
  uniqueSearchUsersAllTime: number
  uniqueSearchUsersInPeriod: number
  avgSearchMs: number
  monthlySearches: Array<{ month: string; label: string; count: number; uniqueUsers: number }>
  topQueries: Array<{ query: string; count: number }>
  topUsers: Array<{ name: string; email: string; count: number }>
}

export interface KartaDomainStats {
  available: boolean
  totalResearchers: number
  totalEntries: number
  entriesWithCoords: number
  coordsCoveragePct: number
  needsReviewEntries: number
  needsReviewResearchers: number
  layersCount: number
  layersTotalFeatures: number
  layersWithCoords: number
  submissionsTotal: number
  submissionsInPeriod: number
  submissionsPending: number
  submissionsApproved: number
  submissionsRejected: number
  contactRequestsTotal: number
  contactRequestsInPeriod: number
  contactAwaiting: number
  contactApproved: number
  contactRejected: number
  contactExpired: number
  contactApprovalRatePct: number
  topCountries: Array<{ name: string; count: number }>
  topSurnames: Array<{ name: string; count: number }>
  monthlyEntries: Array<{ month: string; label: string; count: number }>
  monthlyContactRequests: Array<{ month: string; label: string; count: number }>
}

function monthLabel(ym: string): string {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/)
  return m ? `${m[2]}/${m[1]}` : ym
}

export function getDigitalLibraryDomainStats(fromDate?: string | null, toDate?: string | null): DigitalLibraryDomainStats {
  const empty: DigitalLibraryDomainStats = {
    available: false,
    totalBooks: 0,
    totalOcrPages: 0,
    onlineNow: 0,
    totalSearchesAllTime: 0,
    searchesInPeriod: 0,
    uniqueSearchUsersAllTime: 0,
    uniqueSearchUsersInPeriod: 0,
    avgSearchMs: 0,
    monthlySearches: [],
    topQueries: [],
    topUsers: [],
  }

  try {
    const db = getDigitalLibraryDb()
    const totalBooks = Number((db.prepare('SELECT COUNT(*) as c FROM digital_books').get() as any)?.c || 0)
    const totalOcrPages = Number((db.prepare('SELECT COUNT(*) as c FROM digital_book_pages').get() as any)?.c || 0)

    // Provjeri digital_library_stats postavku (stvarni broj skeniranih stranica ako postoji)
    let reportedPages = totalOcrPages
    try {
      const stRow = db
        .prepare("SELECT value FROM digital_library_settings WHERE key = 'digital_library_stats' LIMIT 1")
        .get() as { value?: string } | undefined
      if (stRow?.value) {
        const parsed = JSON.parse(stRow.value)
        const ocr = Number(parsed?.ocrPages || parsed?.scannedPages || 0)
        if (ocr > reportedPages) reportedPages = ocr
      }
    } catch {}

    const cutoffPresence = new Date(Date.now() - 90 * 1000).toISOString().replace('T', ' ').slice(0, 19)
    const onlineNow = Number(
      (
        db
          .prepare('SELECT COUNT(DISTINCT user_id) as c FROM digital_library_presence WHERE last_seen_at >= ?')
          .get(cutoffPresence) as any
      )?.c || 0
    )

    const totalSearchesAllTime = Number(
      (db.prepare('SELECT COUNT(*) as c FROM digital_library_search_history').get() as any)?.c || 0
    )
    const uniqueSearchUsersAllTime = Number(
      (
        db
          .prepare('SELECT COUNT(DISTINCT COALESCE(NULLIF(user_id,\'\'), user_email, user_name)) as c FROM digital_library_search_history')
          .get() as any
      )?.c || 0
    )

    const periodWhere: string[] = []
    const periodParams: any[] = []
    if (fromDate) {
      periodWhere.push('date(created_at) >= ?')
      periodParams.push(fromDate)
    }
    if (toDate) {
      periodWhere.push('date(created_at) <= ?')
      periodParams.push(toDate)
    }
    const whereSql = periodWhere.length ? `WHERE ${periodWhere.join(' AND ')}` : ''

    const periodRow = db
      .prepare(
        `SELECT COUNT(*) as c,
                COUNT(DISTINCT COALESCE(NULLIF(user_id,''), user_email, user_name)) as u,
                AVG(CASE WHEN took_ms > 0 THEN took_ms END) as avg_ms
         FROM digital_library_search_history ${whereSql}`
      )
      .get(...periodParams) as any

    const monthlySearches = (
      db
        .prepare(
          `SELECT strftime('%Y-%m', created_at) as m,
                  COUNT(*) as c,
                  COUNT(DISTINCT COALESCE(NULLIF(user_id,''), user_email, user_name)) as u
           FROM digital_library_search_history
           WHERE created_at IS NOT NULL
           GROUP BY m
           ORDER BY m ASC`
        )
        .all() as Array<{ m: string; c: number; u: number }>
    )
      .filter((r) => Boolean(r.m))
      .map((r) => ({ month: r.m, label: monthLabel(r.m), count: Number(r.c), uniqueUsers: Number(r.u) }))

    const topQueries = (
      db
        .prepare(
          `SELECT lower(trim(query)) as q, COUNT(*) as c
           FROM digital_library_search_history
           ${whereSql ? whereSql + " AND trim(query) != ''" : "WHERE trim(query) != ''"}
           GROUP BY q
           ORDER BY c DESC
           LIMIT 15`
        )
        .all(...periodParams) as Array<{ q: string; c: number }>
    ).map((r) => ({ query: r.q, count: Number(r.c) }))

    const topUsers = (
      db
        .prepare(
          `SELECT user_name, COALESCE(user_email, '') as user_email, COUNT(*) as c
           FROM digital_library_search_history
           ${whereSql}
           GROUP BY COALESCE(NULLIF(user_id,''), user_email, user_name)
           ORDER BY c DESC
           LIMIT 10`
        )
        .all(...periodParams) as Array<{ user_name: string; user_email: string; c: number }>
    ).map((r) => ({ name: r.user_name || 'Nepoznat', email: r.user_email || '', count: Number(r.c) }))

    return {
      available: true,
      totalBooks,
      totalOcrPages: reportedPages,
      onlineNow,
      totalSearchesAllTime,
      searchesInPeriod: Number(periodRow?.c || 0),
      uniqueSearchUsersAllTime,
      uniqueSearchUsersInPeriod: Number(periodRow?.u || 0),
      avgSearchMs: Math.round(Number(periodRow?.avg_ms || 0)),
      monthlySearches,
      topQueries,
      topUsers,
    }
  } catch (err) {
    console.warn('[Analytics] Digitalna knjižnica stats upozorenje:', err)
    return empty
  }
}

export function getKartaDomainStats(fromDate?: string | null, toDate?: string | null): KartaDomainStats {
  const empty: KartaDomainStats = {
    available: false,
    totalResearchers: 0,
    totalEntries: 0,
    entriesWithCoords: 0,
    coordsCoveragePct: 0,
    needsReviewEntries: 0,
    needsReviewResearchers: 0,
    layersCount: 0,
    layersTotalFeatures: 0,
    layersWithCoords: 0,
    submissionsTotal: 0,
    submissionsInPeriod: 0,
    submissionsPending: 0,
    submissionsApproved: 0,
    submissionsRejected: 0,
    contactRequestsTotal: 0,
    contactRequestsInPeriod: 0,
    contactAwaiting: 0,
    contactApproved: 0,
    contactRejected: 0,
    contactExpired: 0,
    contactApprovalRatePct: 0,
    topCountries: [],
    topSurnames: [],
    monthlyEntries: [],
    monthlyContactRequests: [],
  }

  try {
    const db = getKartaDb()
    const num = (sql: string, ...args: any[]) => Number((db.prepare(sql).get(...args) as any)?.c || 0)

    const totalResearchers = num('SELECT COUNT(*) as c FROM map_researchers')
    const totalEntries = num('SELECT COUNT(*) as c FROM map_research_entries')
    const entriesWithCoords = num(
      'SELECT COUNT(*) as c FROM map_research_entries WHERE latitude IS NOT NULL AND longitude IS NOT NULL'
    )
    const needsReviewEntries = num("SELECT COUNT(*) as c FROM map_research_entries WHERE status = 'NEEDS_REVIEW'")
    const needsReviewResearchers = num("SELECT COUNT(*) as c FROM map_researchers WHERE status = 'NEEDS_REVIEW'")

    const layerAgg = db
      .prepare('SELECT COUNT(*) as cnt, COALESCE(SUM(feature_count),0) as feats, COALESCE(SUM(coords_count),0) as coords FROM map_layers')
      .get() as any

    const subPeriodWhere: string[] = []
    const subPeriodParams: any[] = []
    if (fromDate) { subPeriodWhere.push('date(created_at) >= ?'); subPeriodParams.push(fromDate) }
    if (toDate) { subPeriodWhere.push('date(created_at) <= ?'); subPeriodParams.push(toDate) }
    const subWhereSql = subPeriodWhere.length ? `WHERE ${subPeriodWhere.join(' AND ')}` : ''

    const submissionsTotal = num('SELECT COUNT(*) as c FROM map_submissions')
    const submissionsInPeriod = num(`SELECT COUNT(*) as c FROM map_submissions ${subWhereSql}`, ...subPeriodParams)
    const submissionsPending = num("SELECT COUNT(*) as c FROM map_submissions WHERE status = 'PENDING'")
    const submissionsApproved = num("SELECT COUNT(*) as c FROM map_submissions WHERE status = 'APPROVED'")
    const submissionsRejected = num("SELECT COUNT(*) as c FROM map_submissions WHERE status = 'REJECTED'")

    const contactRequestsTotal = num('SELECT COUNT(*) as c FROM map_contact_requests')
    const contactRequestsInPeriod = num(`SELECT COUNT(*) as c FROM map_contact_requests ${subWhereSql}`, ...subPeriodParams)
    const contactAwaiting = num("SELECT COUNT(*) as c FROM map_contact_requests WHERE status IN ('AWAITING_RESEARCHER','AWAITING_ADMIN')")
    const contactApproved = num("SELECT COUNT(*) as c FROM map_contact_requests WHERE status = 'APPROVED_SENT'")
    const contactRejected = num("SELECT COUNT(*) as c FROM map_contact_requests WHERE status = 'REJECTED'")
    const contactExpired = num("SELECT COUNT(*) as c FROM map_contact_requests WHERE status = 'EXPIRED'")
    const decided = contactApproved + contactRejected
    const contactApprovalRatePct = decided > 0 ? Math.round((contactApproved / decided) * 100) : 0

    const topCountries = (
      db
        .prepare('SELECT country as name, COUNT(*) as count FROM map_research_entries GROUP BY country ORDER BY count DESC LIMIT 12')
        .all() as Array<{ name: string; count: number }>
    ).map((r) => ({ name: r.name, count: Number(r.count) }))

    const surnameRows = db
      .prepare('SELECT surname_display, surname_norm FROM map_entry_surnames')
      .all() as Array<{ surname_display: string; surname_norm: string }>
    const sMap = new Map<string, { name: string; count: number }>()
    for (const sr of surnameRows) {
      const cleaned = cleanSurnameForStats(sr.surname_display, sr.surname_norm)
      if (!cleaned) continue
      const prev = sMap.get(cleaned.norm)
      if (prev) prev.count++
      else sMap.set(cleaned.norm, { name: cleaned.display, count: 1 })
    }
    const topSurnames = Array.from(sMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 15)

    const monthlyEntries = (
      db
        .prepare(
          `SELECT strftime('%Y-%m', entry_date) as m, COUNT(*) as c
           FROM map_research_entries
           WHERE entry_date IS NOT NULL
           GROUP BY m
           ORDER BY m ASC`
        )
        .all() as Array<{ m: string; c: number }>
    )
      .filter((r) => Boolean(r.m))
      .map((r) => ({ month: r.m, label: monthLabel(r.m), count: Number(r.c) }))

    const monthlyContactRequests = (
      db
        .prepare(
          `SELECT strftime('%Y-%m', created_at) as m, COUNT(*) as c
           FROM map_contact_requests
           WHERE created_at IS NOT NULL
           GROUP BY m
           ORDER BY m ASC`
        )
        .all() as Array<{ m: string; c: number }>
    )
      .filter((r) => Boolean(r.m))
      .map((r) => ({ month: r.m, label: monthLabel(r.m), count: Number(r.c) }))

    return {
      available: true,
      totalResearchers,
      totalEntries,
      entriesWithCoords,
      coordsCoveragePct: totalEntries > 0 ? Math.round((entriesWithCoords / totalEntries) * 100) : 0,
      needsReviewEntries,
      needsReviewResearchers,
      layersCount: Number(layerAgg?.cnt || 0),
      layersTotalFeatures: Number(layerAgg?.feats || 0),
      layersWithCoords: Number(layerAgg?.coords || 0),
      submissionsTotal,
      submissionsInPeriod,
      submissionsPending,
      submissionsApproved,
      submissionsRejected,
      contactRequestsTotal,
      contactRequestsInPeriod,
      contactAwaiting,
      contactApproved,
      contactRejected,
      contactExpired,
      contactApprovalRatePct,
      topCountries,
      topSurnames,
      monthlyEntries,
      monthlyContactRequests,
    }
  } catch (err) {
    console.warn('[Analytics] Karta stats upozorenje:', err)
    return empty
  }
}

export interface IndeksDomainStats {
  available: boolean
  totalSubmissions: number
  submissionsInPeriod: number
  receivedCount: number
  forwardedCount: number
  importedCount: number
  archivedCount: number
  withFileCount: number
  totalFileBytes: number
  mailSentCount: number
}

export function getIndeksDomainStats(fromDate?: string | null, toDate?: string | null): IndeksDomainStats {
  const empty: IndeksDomainStats = {
    available: false,
    totalSubmissions: 0,
    submissionsInPeriod: 0,
    receivedCount: 0,
    forwardedCount: 0,
    importedCount: 0,
    archivedCount: 0,
    withFileCount: 0,
    totalFileBytes: 0,
    mailSentCount: 0,
  }
  try {
    const db = getAppDb()
    const row = db
      .prepare(
        `SELECT
          COUNT(*) as total,
          SUM(CASE WHEN status = 'received' THEN 1 ELSE 0 END) as received,
          SUM(CASE WHEN status = 'forwarded' THEN 1 ELSE 0 END) as forwarded,
          SUM(CASE WHEN status = 'imported' THEN 1 ELSE 0 END) as imported,
          SUM(CASE WHEN status = 'archived' THEN 1 ELSE 0 END) as archived,
          SUM(CASE WHEN stored_filename != '' THEN 1 ELSE 0 END) as withFile,
          COALESCE(SUM(file_size), 0) as totalBytes,
          SUM(CASE WHEN mail_sent = 1 THEN 1 ELSE 0 END) as mailSent
         FROM indeks_submissions`
      )
      .get() as any

    const where: string[] = []
    const args: any[] = []
    if (fromDate) {
      where.push('date(created_at) >= ?')
      args.push(fromDate)
    }
    if (toDate) {
      where.push('date(created_at) <= ?')
      args.push(toDate)
    }
    const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
    const periodRow = db
      .prepare(`SELECT COUNT(*) as c FROM indeks_submissions ${whereSql}`)
      .get(...args) as any

    return {
      available: true,
      totalSubmissions: Number(row?.total || 0),
      submissionsInPeriod: Number(periodRow?.c || 0),
      receivedCount: Number(row?.received || 0),
      forwardedCount: Number(row?.forwarded || 0),
      importedCount: Number(row?.imported || 0),
      archivedCount: Number(row?.archived || 0),
      withFileCount: Number(row?.withFile || 0),
      totalFileBytes: Number(row?.totalBytes || 0),
      mailSentCount: Number(row?.mailSent || 0),
    }
  } catch (err) {
    console.warn('[Analytics] Rodoslovni indeks stats upozorenje:', err)
    return empty
  }
}

export interface TreeLabDomainStats {
  available: boolean
  visitsInPeriod: number
  uniqueVisitorsInPeriod: number
  outboundClicksInPeriod: number
  uniqueClickersInPeriod: number
  ctrVisitsPct: number
  ctrVisitorsPct: number
  visitsAllTime: number
  uniqueVisitorsAllTime: number
  outboundClicksAllTime: number
  uniqueClickersAllTime: number
  byPlacement: Array<{ placement: string; count: number }>
}

export function getTreeLabDomainStats(fromDate?: string | null, toDate?: string | null): TreeLabDomainStats {
  const empty: TreeLabDomainStats = {
    available: false,
    visitsInPeriod: 0,
    uniqueVisitorsInPeriod: 0,
    outboundClicksInPeriod: 0,
    uniqueClickersInPeriod: 0,
    ctrVisitsPct: 0,
    ctrVisitorsPct: 0,
    visitsAllTime: 0,
    uniqueVisitorsAllTime: 0,
    outboundClicksAllTime: 0,
    uniqueClickersAllTime: 0,
    byPlacement: [],
  }
  try {
    const db = getAnalyticsDb()

    const vWhere: string[] = ["project_slug = 'treelab'"]
    const vArgs: any[] = []
    if (fromDate) {
      vWhere.push('visit_date >= ?')
      vArgs.push(fromDate)
    }
    if (toDate) {
      vWhere.push('visit_date <= ?')
      vArgs.push(toDate)
    }
    const vPeriod = db
      .prepare(
        `SELECT COUNT(*) as c, COUNT(DISTINCT visitor_hash) as u
         FROM analytics_visits WHERE ${vWhere.join(' AND ')}`
      )
      .get(...vArgs) as any

    const vAll = db
      .prepare(
        `SELECT COUNT(*) as c, COUNT(DISTINCT visitor_hash) as u
         FROM analytics_visits WHERE project_slug = 'treelab'`
      )
      .get() as any

    const eWhere: string[] = ["project_slug = 'treelab'", "event_type = 'outbound_click'"]
    const eArgs: any[] = []
    if (fromDate) {
      eWhere.push('event_date >= ?')
      eArgs.push(fromDate)
    }
    if (toDate) {
      eWhere.push('event_date <= ?')
      eArgs.push(toDate)
    }
    const ePeriod = db
      .prepare(
        `SELECT COUNT(*) as c, COUNT(DISTINCT COALESCE(NULLIF(session_id,''), CAST(id AS TEXT))) as u
         FROM analytics_events WHERE ${eWhere.join(' AND ')}`
      )
      .get(...eArgs) as any

    const eAll = db
      .prepare(
        `SELECT COUNT(*) as c, COUNT(DISTINCT COALESCE(NULLIF(session_id,''), CAST(id AS TEXT))) as u
         FROM analytics_events WHERE project_slug = 'treelab' AND event_type = 'outbound_click'`
      )
      .get() as any

    const byPlacement = (
      db
        .prepare(
          `SELECT COALESCE(NULLIF(event_label, ''), 'ostalo') as placement, COUNT(*) as count
           FROM analytics_events
           WHERE ${eWhere.join(' AND ')}
           GROUP BY placement
           ORDER BY count DESC`
        )
        .all(...eArgs) as Array<{ placement: string; count: number }>
    ).map((r) => ({ placement: r.placement, count: Number(r.count) }))

    const visitsInPeriod = Number(vPeriod?.c || 0)
    const uniqueVisitorsInPeriod = Number(vPeriod?.u || 0)
    const outboundClicksInPeriod = Number(ePeriod?.c || 0)
    const uniqueClickersInPeriod = Number(ePeriod?.u || 0)

    return {
      available: true,
      visitsInPeriod,
      uniqueVisitorsInPeriod,
      outboundClicksInPeriod,
      uniqueClickersInPeriod,
      ctrVisitsPct: visitsInPeriod > 0 ? Math.round((outboundClicksInPeriod / visitsInPeriod) * 100) : 0,
      ctrVisitorsPct:
        uniqueVisitorsInPeriod > 0
          ? Math.min(100, Math.round((uniqueClickersInPeriod / uniqueVisitorsInPeriod) * 100))
          : 0,
      visitsAllTime: Number(vAll?.c || 0),
      uniqueVisitorsAllTime: Number(vAll?.u || 0),
      outboundClicksAllTime: Number(eAll?.c || 0),
      uniqueClickersAllTime: Number(eAll?.u || 0),
      byPlacement,
    }
  } catch (err) {
    console.warn('[Analytics] TreeLab stats upozorenje:', err)
    return empty
  }
}
