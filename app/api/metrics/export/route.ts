import { NextRequest, NextResponse } from 'next/server'
import * as XLSX from 'xlsx'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { queryUnifiedMetrics } from '@/lib/analytics/query'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireModuleAccess(request, 'metrics')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  const sp = request.nextUrl.searchParams
  const format = sp.get('format') === 'csv' ? 'csv' : 'xlsx'
  const data = queryUnifiedMetrics({
    project: sp.get('project'),
    preset: sp.get('preset'),
    from: sp.get('from'),
    to: sp.get('to'),
  })

  const wb = XLSX.utils.book_new()
  const summaryRows = [
    { Pokazatelj: 'Odabrani projekt', Vrijednost: data.range.project },
    { Pokazatelj: 'Period od', Vrijednost: data.range.fromDate || 'Početak' },
    { Pokazatelj: 'Period do', Vrijednost: data.range.toDate || 'Danas' },
    { Pokazatelj: 'Ukupno posjeta', Vrijednost: data.kpi.totalVisits },
    { Pokazatelj: 'Jedinstveni posjetitelji', Vrijednost: data.kpi.uniqueVisitors },
    { Pokazatelj: 'Sesije', Vrijednost: data.kpi.totalSessions },
    { Pokazatelj: 'Prosjek stranica / sesija', Vrijednost: data.kpi.avgPagesPerSession },
    { Pokazatelj: 'Posjeti danas', Vrijednost: data.kpi.todayVisits },
    { Pokazatelj: 'Posjeti ovaj mjesec', Vrijednost: data.kpi.currentMonthVisits },
    { Pokazatelj: 'Prijavljeni posjeti', Vrijednost: data.kpi.authenticatedVisits },
    { Pokazatelj: 'Anonimni posjeti', Vrijednost: data.kpi.anonymousVisits },
    { Pokazatelj: 'Ukupno akcija/događaja', Vrijednost: data.kpi.totalEvents },
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(summaryRows), 'Sazetak')

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.byProject.map((p) => ({
        Projekt: p.label,
        Posjeti: p.visits,
        'Jedinstveni posjetitelji': p.uniqueVisitors,
        Sesije: p.sessions,
        Događaji: p.events,
        Danas: p.todayVisits,
        'Ovaj mjesec': p.currentMonthVisits,
        'Udio %': p.sharePct,
      }))
    ),
    'Po_Projektima'
  )

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.monthly.map((m) => ({
        Mjesec: m.label,
        Posjeti: m.visits,
        'Jedinstveni posjetitelji': m.uniqueVisitors,
        Sesije: m.sessions,
        ...Object.fromEntries(data.projects.map((p) => [p.label, m.byProject[p.slug] || 0])),
      }))
    ),
    'Mjesecno'
  )

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.daily.map((d) => ({
        Datum: d.label,
        Posjeti: d.visits,
        'Jedinstveni posjetitelji': d.uniqueVisitors,
        Sesije: d.sessions,
      }))
    ),
    'Dnevno'
  )

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      data.topPages.map((p) => ({
        Projekt: p.project_slug,
        Putanja: p.path,
        Posjeti: p.visits,
        'Jedinstveni posjetitelji': p.uniqueVisitors,
      }))
    ),
    'Najposjecenije_Stranice'
  )

  const dl = data.domainStats.digitalna_knjiznica
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(dl.topQueries.map((q) => ({ Pojam: q.query, 'Broj pretraga': q.count }))),
    'DigKnjiznica_Pojmovi'
  )

  const kt = data.domainStats.karta_istrazivanja
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet([
      { Pokazatelj: 'Istraživača ukupno', Vrijednost: kt.totalResearchers },
      { Pokazatelj: 'Upisa mjesta ukupno', Vrijednost: kt.totalEntries },
      { Pokazatelj: 'Upisa s koordinatama', Vrijednost: kt.entriesWithCoords },
      { Pokazatelj: 'Pokrivenost koordinata %', Vrijednost: kt.coordsCoveragePct },
      { Pokazatelj: 'Prijave (ukupno / period)', Vrijednost: `${kt.submissionsTotal} / ${kt.submissionsInPeriod}` },
      { Pokazatelj: 'Zahtjevi za kontakt (ukupno / period)', Vrijednost: `${kt.contactRequestsTotal} / ${kt.contactRequestsInPeriod}` },
      { Pokazatelj: 'Stopa odobrenja kontakta %', Vrijednost: kt.contactApprovalRatePct },
    ]),
    'Karta_Statistika'
  )

  const stamp = new Date().toISOString().slice(0, 10)
  if (format === 'csv') {
    const csv = '\uFEFF' + XLSX.utils.sheet_to_csv(wb.Sheets['Mjesecno'], { FS: ';' })
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="rodoslovac_metrika_${stamp}.csv"`,
      },
    })
  }

  const buf = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))
  return new NextResponse(buf, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="rodoslovac_metrika_${stamp}.xlsx"`,
    },
  })
}
