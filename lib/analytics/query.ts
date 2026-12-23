import 'server-only'
import { getAnalyticsDb } from './db'
import { ANALYTICS_PROJECTS, type AnalyticsProjectSpec } from './registry'
import {
  getDigitalLibraryDomainStats,
  getKartaDomainStats,
  getIndeksDomainStats,
  getTreeLabDomainStats,
  type DigitalLibraryDomainStats,
  type KartaDomainStats,
  type IndeksDomainStats,
  type TreeLabDomainStats,
} from './domain-stats'

export interface MetricsQueryParams {
  project?: string | null
  preset?: string | null
  from?: string | null
  to?: string | null
}

function toIsoDate(d: Date): string {
  return d.toISOString().slice(0, 10)
}

function formatDMYShort(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  return m ? `${m[3]}/${m[2]}/${m[1]}` : isoDate
}

function monthLabel(ym: string): string {
  const m = ym.match(/^(\d{4})-(\d{2})$/)
  return m ? `${m[2]}/${m[1]}` : ym
}

function calcChangePct(curr: number, prev: number): number | null {
  if (prev <= 0) return curr > 0 ? 100 : null
  return Math.round(((curr - prev) / prev) * 100)
}

function resolveRange(preset?: string | null, from?: string | null, to?: string | null): {
  preset: string
  fromDate: string | null
  toDate: string | null
  prevFromDate: string | null
  prevToDate: string | null
} {
  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  const todayIso = toIsoDate(today)

  if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
    const endIso = to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : todayIso
    const startMs = Date.parse(from + 'T00:00:00Z')
    const endMs = Date.parse(endIso + 'T00:00:00Z')
    const spanDays = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1)
    const prevEnd = new Date(startMs - 86400000)
    const prevStart = new Date(startMs - spanDays * 86400000)
    return {
      preset: 'custom',
      fromDate: from,
      toDate: endIso,
      prevFromDate: toIsoDate(prevStart),
      prevToDate: toIsoDate(prevEnd),
    }
  }

  const p = String(preset || '30d').toLowerCase()
  if (p === 'all') {
    return { preset: 'all', fromDate: null, toDate: null, prevFromDate: null, prevToDate: null }
  }
  if (p === 'year') {
    const start = `${today.getUTCFullYear()}-01-01`
    const prevStart = `${today.getUTCFullYear() - 1}-01-01`
    const prevEnd = `${today.getUTCFullYear() - 1}-${todayIso.slice(5)}`
    return { preset: 'year', fromDate: start, toDate: todayIso, prevFromDate: prevStart, prevToDate: prevEnd }
  }
  const days = p === '7d' ? 7 : p === '90d' ? 90 : p === '12m' ? 365 : 30
  const startDate = new Date(today.getTime() - (days - 1) * 86400000)
  const prevEnd = new Date(startDate.getTime() - 86400000)
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * 86400000)
  return {
    preset: p === '7d' || p === '90d' || p === '12m' ? p : '30d',
    fromDate: toIsoDate(startDate),
    toDate: todayIso,
    prevFromDate: toIsoDate(prevStart),
    prevToDate: toIsoDate(prevEnd),
  }
}

export interface UnifiedMetricsResponse {
  range: {
    preset: string
    fromDate: string | null
    toDate: string | null
    project: string
  }
  kpi: {
    totalVisits: number
    uniqueVisitors: number
    totalSessions: number
    avgPagesPerSession: number
    todayVisits: number
    currentMonthVisits: number
    authenticatedVisits: number
    anonymousVisits: number
    totalEvents: number
    prevTotalVisits: number
    prevUniqueVisitors: number
    visitsChangePct: number | null
    visitorsChangePct: number | null
  }
  projects: AnalyticsProjectSpec[]
  byProject: Array<{
    slug: string
    label: string
    shortLabel: string
    colorHex: string
    publicUrl: string
    adminUrl?: string
    visits: number
    uniqueVisitors: number
    sessions: number
    events: number
    todayVisits: number
    currentMonthVisits: number
    sharePct: number
  }>
  monthly: Array<{
    month: string
    label: string
    visits: number
    uniqueVisitors: number
    sessions: number
    byProject: Record<string, number>
  }>
  daily: Array<{
    date: string
    label: string
    visits: number
    uniqueVisitors: number
    sessions: number
  }>
  devices: Array<{ name: string; count: number; pct: number }>
  browsers: Array<{ name: string; count: number }>
  os: Array<{ name: string; count: number }>
  referrers: Array<{ name: string; count: number }>
  byHour: Array<{ hour: string; count: number }>
  topPages: Array<{ project_slug: string; path: string; visits: number; uniqueVisitors: number }>
  topEvents: Array<{ project_slug: string; event_type: string; event_label: string; count: number }>
  recentVisits: Array<{
    id: number
    project_slug: string
    path: string
    query_summary: string | null
    visitor_short: string
    is_authenticated: boolean
    user_name: string | null
    device_type: string
    browser: string
    os: string
    referrer_host: string | null
    visited_at: string
  }>
  domainStats: {
    digitalna_knjiznica: DigitalLibraryDomainStats
    karta_istrazivanja: KartaDomainStats
    rodoslovni_indeks: IndeksDomainStats
    treelab: TreeLabDomainStats
  }
}

export function queryUnifiedMetrics(params: MetricsQueryParams = {}): UnifiedMetricsResponse {
  const db = getAnalyticsDb()
  const range = resolveRange(params.preset, params.from, params.to)
  const selectedProject =
    params.project && params.project !== 'all' && ANALYTICS_PROJECTS.some((p) => p.slug === params.project)
      ? params.project
      : 'all'

  const todayIso = toIsoDate(new Date())
  const currentMonth = todayIso.slice(0, 7)

  const buildWhere = (proj: string, fromD: string | null, toD: string | null, dateCol = 'visit_date') => {
    const conds: string[] = []
    const args: any[] = []
    if (proj !== 'all') { conds.push('project_slug = ?'); args.push(proj) }
    if (fromD) { conds.push(`${dateCol} >= ?`); args.push(fromD) }
    if (toD) { conds.push(`${dateCol} <= ?`); args.push(toD) }
    return { sql: conds.length ? `WHERE ${conds.join(' AND ')}` : '', args }
  }

  const w = buildWhere(selectedProject, range.fromDate, range.toDate)
  const kpiRow = db
    .prepare(
      `SELECT COUNT(*) as total,
              COUNT(DISTINCT visitor_hash) as uniq,
              COUNT(DISTINCT session_id) as sess,
              SUM(CASE WHEN is_authenticated = 1 THEN 1 ELSE 0 END) as auth_cnt
       FROM analytics_visits ${w.sql}`
    )
    .get(...w.args) as any

  const totalVisits = Number(kpiRow?.total || 0)
  const uniqueVisitors = Number(kpiRow?.uniq || 0)
  const totalSessions = Number(kpiRow?.sess || 0)
  const authenticatedVisits = Number(kpiRow?.auth_cnt || 0)

  const wEv = buildWhere(selectedProject, range.fromDate, range.toDate, 'event_date')
  const totalEvents = Number(
    (db.prepare(`SELECT COUNT(*) as c FROM analytics_events ${wEv.sql}`).get(...wEv.args) as any)?.c || 0
  )

  const wToday = buildWhere(selectedProject, todayIso, todayIso)
  const todayVisits = Number(
    (db.prepare(`SELECT COUNT(*) as c FROM analytics_visits ${wToday.sql}`).get(...wToday.args) as any)?.c || 0
  )

  const wMonth = buildWhere(selectedProject, `${currentMonth}-01`, `${currentMonth}-31`)
  const currentMonthVisits = Number(
    (db.prepare(`SELECT COUNT(*) as c FROM analytics_visits ${wMonth.sql}`).get(...wMonth.args) as any)?.c || 0
  )

  let prevTotalVisits = 0
  let prevUniqueVisitors = 0
  if (range.prevFromDate && range.prevToDate) {
    const wp = buildWhere(selectedProject, range.prevFromDate, range.prevToDate)
    const pr = db
      .prepare(`SELECT COUNT(*) as total, COUNT(DISTINCT visitor_hash) as uniq FROM analytics_visits ${wp.sql}`)
      .get(...wp.args) as any
    prevTotalVisits = Number(pr?.total || 0)
    prevUniqueVisitors = Number(pr?.uniq || 0)
  }

  // Po projektima (uvijek za sve projekte iz registra)
  const wAllProjPeriod = buildWhere('all', range.fromDate, range.toDate)
  const projRows = db
    .prepare(
      `SELECT project_slug,
              COUNT(*) as visits,
              COUNT(DISTINCT visitor_hash) as uniq,
              COUNT(DISTINCT session_id) as sess
       FROM analytics_visits ${wAllProjPeriod.sql}
       GROUP BY project_slug`
    )
    .all(...wAllProjPeriod.args) as Array<{ project_slug: string; visits: number; uniq: number; sess: number }>

  const wAllProjEv = buildWhere('all', range.fromDate, range.toDate, 'event_date')
  const projEvRows = db
    .prepare(`SELECT project_slug, COUNT(*) as cnt FROM analytics_events ${wAllProjEv.sql} GROUP BY project_slug`)
    .all(...wAllProjEv.args) as Array<{ project_slug: string; cnt: number }>

  const projTodayRows = db
    .prepare(`SELECT project_slug, COUNT(*) as cnt FROM analytics_visits WHERE visit_date = ? GROUP BY project_slug`)
    .all(todayIso) as Array<{ project_slug: string; cnt: number }>

  const projMonthRows = db
    .prepare(`SELECT project_slug, COUNT(*) as cnt FROM analytics_visits WHERE visit_month = ? GROUP BY project_slug`)
    .all(currentMonth) as Array<{ project_slug: string; cnt: number }>

  const allProjectsVisitsSum = projRows.reduce((s, r) => s + Number(r.visits || 0), 0)
  const byProject = ANALYTICS_PROJECTS.map((spec) => {
    const pr = projRows.find((r) => r.project_slug === spec.slug)
    const ev = projEvRows.find((r) => r.project_slug === spec.slug)
    const td = projTodayRows.find((r) => r.project_slug === spec.slug)
    const mo = projMonthRows.find((r) => r.project_slug === spec.slug)
    const visits = Number(pr?.visits || 0)
    return {
      slug: spec.slug,
      label: spec.label,
      shortLabel: spec.shortLabel,
      colorHex: spec.colorHex,
      publicUrl: spec.publicUrl,
      adminUrl: spec.adminUrl,
      visits,
      uniqueVisitors: Number(pr?.uniq || 0),
      sessions: Number(pr?.sess || 0),
      events: Number(ev?.cnt || 0),
      todayVisits: Number(td?.cnt || 0),
      currentMonthVisits: Number(mo?.cnt || 0),
      sharePct: allProjectsVisitsSum > 0 ? Math.round((visits / allProjectsVisitsSum) * 100) : 0,
    }
  })

  // Mjesečna serija (zadnjih 12 mjeseci, popunjeno s 0 za uredne grafikone)
  const now = new Date()
  const monthsList: string[] = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    monthsList.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`)
  }

  const wm = selectedProject !== 'all' ? 'WHERE project_slug = ?' : ''
  const wmArgs = selectedProject !== 'all' ? [selectedProject] : []
  const monthRows = db
    .prepare(
      `SELECT visit_month as m,
              COUNT(*) as visits,
              COUNT(DISTINCT visitor_hash) as uniq,
              COUNT(DISTINCT session_id) as sess
       FROM analytics_visits ${wm}
       GROUP BY visit_month`
    )
    .all(...wmArgs) as Array<{ m: string; visits: number; uniq: number; sess: number }>

  const monthByProjRows = db
    .prepare(`SELECT visit_month as m, project_slug, COUNT(*) as visits FROM analytics_visits GROUP BY visit_month, project_slug`)
    .all() as Array<{ m: string; project_slug: string; visits: number }>

  const allMonthsSet = new Set([...monthsList, ...monthRows.map((r) => r.m)])
  const sortedMonths = Array.from(allMonthsSet).filter(Boolean).sort()

  const monthly = sortedMonths.map((m) => {
    const mr = monthRows.find((r) => r.m === m)
    const bp: Record<string, number> = {}
    for (const p of ANALYTICS_PROJECTS) {
      const hit = monthByProjRows.find((x) => x.m === m && x.project_slug === p.slug)
      bp[p.slug] = Number(hit?.visits || 0)
    }
    return {
      month: m,
      label: monthLabel(m),
      visits: Number(mr?.visits || 0),
      uniqueVisitors: Number(mr?.uniq || 0),
      sessions: Number(mr?.sess || 0),
      byProject: bp,
    }
  })

  // Dnevna serija u odabranom periodu
  const dailyRows = db
    .prepare(
      `SELECT visit_date as d,
              COUNT(*) as visits,
              COUNT(DISTINCT visitor_hash) as uniq,
              COUNT(DISTINCT session_id) as sess
       FROM analytics_visits ${w.sql}
       GROUP BY visit_date
       ORDER BY visit_date ASC`
    )
    .all(...w.args) as Array<{ d: string; visits: number; uniq: number; sess: number }>

  const dailyMap = new Map(dailyRows.map((r) => [r.d, r]))
  const daily: UnifiedMetricsResponse['daily'] = []
  if (range.fromDate && range.toDate) {
    const startMs = Date.parse(range.fromDate + 'T00:00:00Z')
    const endMs = Date.parse(range.toDate + 'T00:00:00Z')
    const daysSpan = Math.round((endMs - startMs) / 86400000)
    if (daysSpan <= 95) {
      for (let t = startMs; t <= endMs; t += 86400000) {
        const dIso = toIsoDate(new Date(t))
        const hit = dailyMap.get(dIso)
        daily.push({
          date: dIso,
          label: formatDMYShort(dIso),
          visits: Number(hit?.visits || 0),
          uniqueVisitors: Number(hit?.uniq || 0),
          sessions: Number(hit?.sess || 0),
        })
      }
    } else {
      for (const r of dailyRows) {
        daily.push({
          date: r.d,
          label: formatDMYShort(r.d),
          visits: Number(r.visits),
          uniqueVisitors: Number(r.uniq),
          sessions: Number(r.sess),
        })
      }
    }
  } else {
    for (const r of dailyRows) {
      daily.push({
        date: r.d,
        label: formatDMYShort(r.d),
        visits: Number(r.visits),
        uniqueVisitors: Number(r.uniq),
        sessions: Number(r.sess),
      })
    }
  }

  const deviceLabels: Record<string, string> = {
    desktop: 'Računalo',
    mobile: 'Mobitel',
    tablet: 'Tablet',
  }
  const devicesRaw = db
    .prepare(`SELECT device_type as name, COUNT(*) as count FROM analytics_visits ${w.sql} GROUP BY device_type ORDER BY count DESC`)
    .all(...w.args) as Array<{ name: string; count: number }>
  const devices = devicesRaw.map((r) => ({
    name: deviceLabels[r.name] || r.name,
    count: Number(r.count),
    pct: totalVisits > 0 ? Math.round((Number(r.count) / totalVisits) * 100) : 0,
  }))

  const browsers = (
    db
      .prepare(`SELECT browser as name, COUNT(*) as count FROM analytics_visits ${w.sql} GROUP BY browser ORDER BY count DESC LIMIT 8`)
      .all(...w.args) as Array<{ name: string; count: number }>
  ).map((r) => ({ name: r.name, count: Number(r.count) }))

  const os = (
    db
      .prepare(`SELECT os as name, COUNT(*) as count FROM analytics_visits ${w.sql} GROUP BY os ORDER BY count DESC LIMIT 8`)
      .all(...w.args) as Array<{ name: string; count: number }>
  ).map((r) => ({ name: r.name, count: Number(r.count) }))

  const referrers = (
    db
      .prepare(
        `SELECT COALESCE(NULLIF(referrer_host, ''), 'Izravno (Direct)') as name, COUNT(*) as count
         FROM analytics_visits ${w.sql}
         GROUP BY name
         ORDER BY count DESC
         LIMIT 10`
      )
      .all(...w.args) as Array<{ name: string; count: number }>
  ).map((r) => ({ name: r.name, count: Number(r.count) }))

  const hourRows = db
    .prepare(`SELECT strftime('%H', visited_at) as h, COUNT(*) as count FROM analytics_visits ${w.sql} GROUP BY h`)
    .all(...w.args) as Array<{ h: string; count: number }>
  const hourMap = new Map(hourRows.map((r) => [r.h, Number(r.count)]))
  const byHour = Array.from({ length: 24 }, (_, h) => {
    const key = String(h).padStart(2, '0')
    return { hour: `${key}h`, count: hourMap.get(key) || 0 }
  })

  const topPages = (
    db
      .prepare(
        `SELECT project_slug, path, COUNT(*) as visits, COUNT(DISTINCT visitor_hash) as uniq
         FROM analytics_visits ${w.sql}
         GROUP BY project_slug, path
         ORDER BY visits DESC
         LIMIT 20`
      )
      .all(...w.args) as Array<{ project_slug: string; path: string; visits: number; uniq: number }>
  ).map((r) => ({
    project_slug: r.project_slug,
    path: r.path,
    visits: Number(r.visits),
    uniqueVisitors: Number(r.uniq),
  }))

  const topEvents = (
    db
      .prepare(
        `SELECT project_slug, event_type, COALESCE(event_label, '') as event_label, COUNT(*) as count
         FROM analytics_events ${wEv.sql}
         GROUP BY project_slug, event_type, event_label
         ORDER BY count DESC
         LIMIT 20`
      )
      .all(...wEv.args) as Array<{ project_slug: string; event_type: string; event_label: string; count: number }>
  ).map((r) => ({
    project_slug: r.project_slug,
    event_type: r.event_type,
    event_label: r.event_label,
    count: Number(r.count),
  }))

  const recentVisits = (
    db
      .prepare(
        `SELECT id, project_slug, path, query_summary, visitor_hash, is_authenticated,
                user_name, device_type, browser, os, referrer_host, visited_at
         FROM analytics_visits ${w.sql}
         ORDER BY visited_at DESC
         LIMIT 50`
      )
      .all(...w.args) as any[]
  ).map((r) => ({
    id: Number(r.id),
    project_slug: r.project_slug,
    path: r.path,
    query_summary: r.query_summary || null,
    visitor_short: `#${String(r.visitor_hash || '').slice(0, 6)}`,
    is_authenticated: Boolean(r.is_authenticated),
    user_name: r.user_name || null,
    device_type: r.device_type,
    browser: r.browser,
    os: r.os,
    referrer_host: r.referrer_host || null,
    visited_at: r.visited_at,
  }))

  return {
    range: {
      preset: range.preset,
      fromDate: range.fromDate,
      toDate: range.toDate,
      project: selectedProject,
    },
    kpi: {
      totalVisits,
      uniqueVisitors,
      totalSessions,
      avgPagesPerSession: totalSessions > 0 ? Math.round((totalVisits / totalSessions) * 10) / 10 : 0,
      todayVisits,
      currentMonthVisits,
      authenticatedVisits,
      anonymousVisits: Math.max(0, totalVisits - authenticatedVisits),
      totalEvents,
      prevTotalVisits,
      prevUniqueVisitors,
      visitsChangePct: calcChangePct(totalVisits, prevTotalVisits),
      visitorsChangePct: calcChangePct(uniqueVisitors, prevUniqueVisitors),
    },
    projects: ANALYTICS_PROJECTS,
    byProject,
    monthly,
    daily,
    devices,
    browsers,
    os,
    referrers,
    byHour,
    topPages,
    topEvents,
    recentVisits,
    domainStats: {
      digitalna_knjiznica: getDigitalLibraryDomainStats(range.fromDate, range.toDate),
      karta_istrazivanja: getKartaDomainStats(range.fromDate, range.toDate),
      rodoslovni_indeks: getIndeksDomainStats(range.fromDate, range.toDate),
      treelab: getTreeLabDomainStats(range.fromDate, range.toDate),
    },
  }
}
