"use client"

import React, { useCallback, useEffect, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import {
  Activity,
  BarChart3,
  BookOpen,
  Calendar,
  Download,
  ExternalLink,
  Globe,
  Loader2,
  Map as MapIcon,
  Monitor,
  PlusCircle,
  RefreshCw,
  Search,
  TrendingUp,
  Users,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { SectionTabsBar, type SectionTabItem } from "@/components/ui/section-tabs"
import { formatDateTimeDMY } from "@/lib/utils"
import type { UnifiedMetricsResponse } from "@/lib/analytics/query"

const MonthlyVisitsChart = dynamic(
  () => import("./metrics-charts").then((m) => m.MonthlyVisitsChart),
  { ssr: false }
)
const DailyTrendChart = dynamic(
  () => import("./metrics-charts").then((m) => m.DailyTrendChart),
  { ssr: false }
)
const DevicesPieChart = dynamic(
  () => import("./metrics-charts").then((m) => m.DevicesPieChart),
  { ssr: false }
)
const HourlyVisitsChart = dynamic(
  () => import("./metrics-charts").then((m) => m.HourlyVisitsChart),
  { ssr: false }
)
const SimpleBarSeriesChart = dynamic(
  () => import("./metrics-charts").then((m) => m.SimpleBarSeriesChart),
  { ssr: false }
)

type MetricsTab = "pregled" | "knjiznica" | "karta" | "posjetitelji" | "pravilo"

const PRESETS = [
  { id: "7d", label: "7 dana" },
  { id: "30d", label: "30 dana" },
  { id: "90d", label: "90 dana" },
  { id: "12m", label: "12 mj." },
  { id: "year", label: "Ova godina" },
  { id: "all", label: "Sve" },
]

function TrendBadge({ pct }: { pct: number | null }) {
  if (pct === null) return null
  const positive = pct >= 0
  return (
    <span
      className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
        positive ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"
      }`}
    >
      {positive ? `+${pct}%` : `${pct}%`}
    </span>
  )
}

export function MetricsDashboard() {
  const [tab, setTab] = useState<MetricsTab>("pregled")
  const [preset, setPreset] = useState("30d")
  const [project, setProject] = useState("all")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")
  const [data, setData] = useState<UnifiedMetricsResponse | null>(null)
  const [loading, setLoading] = useState(true)

  const loadMetrics = useCallback(async () => {
    setLoading(true)
    try {
      const sp = new URLSearchParams()
      sp.set("project", project)
      if (fromDate) {
        sp.set("from", fromDate)
        if (toDate) sp.set("to", toDate)
      } else {
        sp.set("preset", preset)
      }
      const res = await fetch(`/api/metrics?${sp.toString()}`, { cache: "no-store" })
      if (res.ok) setData(await res.json())
    } finally {
      setLoading(false)
    }
  }, [project, preset, fromDate, toDate])

  useEffect(() => {
    loadMetrics()
  }, [loadMetrics])

  const exportUrl = (format: "xlsx" | "csv") => {
    const sp = new URLSearchParams()
    sp.set("project", project)
    sp.set("format", format)
    if (fromDate) {
      sp.set("from", fromDate)
      if (toDate) sp.set("to", toDate)
    } else {
      sp.set("preset", preset)
    }
    return `/api/metrics/export?${sp.toString()}`
  }

  const tabs: SectionTabItem<MetricsTab>[] = [
    { id: "pregled", label: "Pregled svih projekata", icon: BarChart3 },
    {
      id: "knjiznica",
      label: "Digitalna knjižnica",
      icon: BookOpen,
      count: data?.domainStats.digitalna_knjiznica.onlineNow || undefined,
      badgeTone: "success",
    },
    {
      id: "karta",
      label: "Karta istraživanja",
      icon: MapIcon,
      count: data?.domainStats.karta_istrazivanja.totalResearchers || undefined,
    },
    { id: "posjetitelji", label: "Posjetitelji i izvori", icon: Users },
    {
      id: "pravilo",
      label: "Registar i pravilo",
      icon: PlusCircle,
      count: data?.projects.length || 2,
      badgeTone: "accent",
    },
  ]

  const dl = data?.domainStats.digitalna_knjiznica
  const kt = data?.domainStats.karta_istrazivanja

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Zaglavlje */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#1B2B36] flex items-center gap-2.5">
            <BarChart3 className="h-7 w-7 text-[#CEA369]" />
            Metrika i statistika sustava
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Jedinstveni nadzor posjeta, jedinstvenih posjetitelja, mjesečnih trendova i domenske analitike za Digitalnu knjižnicu, Kartu istraživanja, Rodoslovni indeks, TreeLab i sve buduće projekte.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadMetrics} className="rounded-full bg-white">
            <RefreshCw className={`h-4 w-4 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Osvježi
          </Button>
          <a href={exportUrl("xlsx")}>
            <Button size="sm" className="rounded-full bg-[#1B2B36] text-[#F2EFE9] border-2 border-[#CEA369] font-bold">
              <Download className="h-4 w-4 mr-1.5" />
              Excel (.xlsx)
            </Button>
          </a>
          <a href={exportUrl("csv")}>
            <Button variant="outline" size="sm" className="rounded-full bg-white border-slate-300">
              CSV
            </Button>
          </a>
        </div>
      </div>

      {/* Filteri perioda i projekta */}
      <Card className="bg-white border-border">
        <CardContent className="p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Calendar className="h-4 w-4 text-[#CEA369] mr-1" />
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setFromDate("")
                  setToDate("")
                  setPreset(p.id)
                }}
                className={`rounded-full px-3 py-1 text-xs font-bold border transition-colors ${
                  !fromDate && preset === p.id
                    ? "bg-[#1E3A5F] text-white border-[#CEA369]"
                    : "bg-[#FBF9F6] text-[#1E3A5F] border-border hover:bg-slate-100"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <Input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="h-8 w-36 text-xs"
              aria-label="Od datuma"
            />
            <span className="text-muted-foreground">—</span>
            <Input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="h-8 w-36 text-xs"
              aria-label="Do datuma"
            />
            <select
              value={project}
              onChange={(e) => setProject(e.target.value)}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-semibold"
            >
              <option value="all">Svi projekti</option>
              {(data?.projects || []).map((p) => (
                <option key={p.slug} value={p.slug}>{p.label}</option>
              ))}
            </select>
          </div>
        </CardContent>
      </Card>

      <SectionTabsBar
        variant="page"
        mobileLayout="scroll"
        tabs={tabs}
        value={tab}
        onValueChange={(v) => setTab(v)}
      />

      {loading && !data ? (
        <div className="py-12 text-center text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin inline mr-2" />
          Učitavanje metrike…
        </div>
      ) : data ? (
        <>
          {/* TAB 1: PREGLED SVIH PROJEKATA */}
          {tab === "pregled" && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <Card className="bg-white">
                  <CardContent className="p-3.5 text-center space-y-1">
                    <div className="text-2xl font-serif font-bold text-[#1B2B36]">{data.kpi.totalVisits}</div>
                    <div className="text-[11px] text-muted-foreground flex items-center justify-center gap-1">
                      Posjeta <TrendBadge pct={data.kpi.visitsChangePct} />
                    </div>
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardContent className="p-3.5 text-center space-y-1">
                    <div className="text-2xl font-serif font-bold text-[#1E3A5F]">{data.kpi.uniqueVisitors}</div>
                    <div className="text-[11px] text-muted-foreground flex items-center justify-center gap-1">
                      Jedinstvenih <TrendBadge pct={data.kpi.visitorsChangePct} />
                    </div>
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardContent className="p-3.5 text-center space-y-1">
                    <div className="text-2xl font-serif font-bold text-[#0288D1]">{data.kpi.totalSessions}</div>
                    <div className="text-[11px] text-muted-foreground">Sesija</div>
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardContent className="p-3.5 text-center space-y-1">
                    <div className="text-2xl font-serif font-bold text-emerald-700">{data.kpi.todayVisits}</div>
                    <div className="text-[11px] text-muted-foreground">Danas</div>
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardContent className="p-3.5 text-center space-y-1">
                    <div className="text-2xl font-serif font-bold text-[#7C2D12]">{data.kpi.currentMonthVisits}</div>
                    <div className="text-[11px] text-muted-foreground">Ovaj mjesec</div>
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardContent className="p-3.5 text-center space-y-1">
                    <div className="text-2xl font-serif font-bold text-[#1B2B36]">{data.kpi.avgPagesPerSession}</div>
                    <div className="text-[11px] text-muted-foreground">Str. / sesija</div>
                  </CardContent>
                </Card>
              </div>

              {/* Kartice po projektima */}
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
                {data.byProject.map((p) => (
                  <Card key={p.slug} className="bg-white border-border overflow-hidden">
                    <div className="h-1.5 w-full" style={{ backgroundColor: p.colorHex }} />
                    <CardContent className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h3 className="font-serif font-bold text-[#1B2B36]">{p.label}</h3>
                          <span className="text-[11px] font-mono text-muted-foreground">{p.publicUrl}</span>
                        </div>
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {p.sharePct}% udio
                        </Badge>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center text-xs bg-[#FBF9F6] rounded-xl p-2.5 border border-border/70">
                        <div>
                          <div className="font-bold text-base text-[#1B2B36]">{p.visits}</div>
                          <div className="text-[10px] text-muted-foreground">Posjeta</div>
                        </div>
                        <div>
                          <div className="font-bold text-base text-[#1E3A5F]">{p.uniqueVisitors}</div>
                          <div className="text-[10px] text-muted-foreground">Jedinstv.</div>
                        </div>
                        <div>
                          <div className="font-bold text-base text-emerald-700">{p.currentMonthVisits}</div>
                          <div className="text-[10px] text-muted-foreground">Ovaj mj.</div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                        <span>Danas: <strong>{p.todayVisits}</strong> • Akcije: <strong>{p.events}</strong></span>
                        <div className="flex gap-2">
                          <Link href={p.publicUrl} target="_blank" className="text-[#1F77C5] hover:underline inline-flex items-center gap-0.5">
                            Otvori <ExternalLink className="h-3 w-3" />
                          </Link>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              {data.domainStats.rodoslovni_indeks?.available && (
                <Card className="bg-white border-l-4 border-l-[#7C2D12]">
                  <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <h3 className="font-serif font-bold text-[#1B2B36]">
                        Rodoslovni indeks — dostavljene datoteke
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Ukupno prijava: <strong>{data.domainStats.rodoslovni_indeks.totalSubmissions}</strong>
                        {" • "}U periodu: <strong>{data.domainStats.rodoslovni_indeks.submissionsInPeriod}</strong>
                        {" • "}S datotekom: <strong>{data.domainStats.rodoslovni_indeks.withFileCount}</strong>
                        {" • "}Novo zaprimljeno: <strong>{data.domainStats.rodoslovni_indeks.receivedCount}</strong>
                        {" • "}Uvršteno: <strong>{data.domainStats.rodoslovni_indeks.importedCount}</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs shrink-0">
                      <Link href="/indeks" target="_blank" className="text-[#1F77C5] hover:underline inline-flex items-center gap-1 font-semibold">
                        Javna stranica <ExternalLink className="h-3 w-3" />
                      </Link>
                      <Link href="/admin/indeks" className="text-[#7C2D12] hover:underline font-semibold">
                        Evidencija →
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              )}

              {data.domainStats.treelab?.available && (
                <Card className="bg-white border-l-4 border-l-[#0D9488]">
                  <CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="font-serif font-bold text-[#1B2B36]">
                        TreeLab — pristup stranici i odlasci na vanjski alat
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        Pristupilo <code>/treelab</code>: <strong>{data.domainStats.treelab.visitsInPeriod}</strong> posjeta
                        {" ("}<strong>{data.domainStats.treelab.uniqueVisitorsInPeriod}</strong> jedinstv.{")"}
                        {" • "}Otišlo linkom na TreeLab: <strong>{data.domainStats.treelab.outboundClicksInPeriod}</strong> klikova
                        {" ("}<strong>{data.domainStats.treelab.uniqueClickersInPeriod}</strong> jedinstv. sesija{")"}
                        {" • "}Stopa prelaska: <strong>{data.domainStats.treelab.ctrVisitsPct}%</strong>
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Ukupno od početka: <strong>{data.domainStats.treelab.visitsAllTime}</strong> posjeta stranici /{" "}
                        <strong>{data.domainStats.treelab.outboundClicksAllTime}</strong> odlazaka na{" "}
                        <code>treelab.jernealogy.com</code>
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-xs shrink-0">
                      <Link href="/treelab" target="_blank" className="text-[#0D9488] hover:underline inline-flex items-center gap-1 font-semibold">
                        Otvori /treelab <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              )}

              <div className="grid lg:grid-cols-2 gap-4">
                <Card className="bg-white">
                  <CardHeader className="pb-2">
                    <CardTitle className="font-serif text-base flex items-center gap-2">
                      <TrendingUp className="h-4 w-4 text-[#CEA369]" />
                      Mjesečni posjeti i jedinstveni posjetitelji
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <MonthlyVisitsChart data={data.monthly} />
                  </CardContent>
                </Card>

                <Card className="bg-white">
                  <CardHeader className="pb-2">
                    <CardTitle className="font-serif text-base flex items-center gap-2">
                      <Activity className="h-4 w-4 text-[#0288D1]" />
                      Dnevni trend u odabranom periodu
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <DailyTrendChart data={data.daily} />
                  </CardContent>
                </Card>
              </div>

              {/* Mjesečna tablica */}
              <Card className="bg-white overflow-hidden">
                <CardHeader className="pb-2 border-b border-border/60">
                  <CardTitle className="font-serif text-base">Mjesečni pregled (zadnjih 12+ mjeseci)</CardTitle>
                </CardHeader>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#1B2B36] text-[#F2EFE9]">
                      <tr>
                        <th className="px-3 py-2">Mjesec</th>
                        <th className="px-3 py-2 text-right">Ukupno posjeta</th>
                        <th className="px-3 py-2 text-right">Jedinstveni</th>
                        <th className="px-3 py-2 text-right">Sesije</th>
                        {data.projects.map((p) => (
                          <th key={p.slug} className="px-3 py-2 text-right">{p.shortLabel}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.monthly.slice().reverse().map((m) => (
                        <tr key={m.month} className="hover:bg-[#FBF9F6]">
                          <td className="px-3 py-2 font-mono font-bold">{m.label}</td>
                          <td className="px-3 py-2 text-right font-semibold">{m.visits}</td>
                          <td className="px-3 py-2 text-right">{m.uniqueVisitors}</td>
                          <td className="px-3 py-2 text-right">{m.sessions}</td>
                          {data.projects.map((p) => (
                            <td key={p.slug} className="px-3 py-2 text-right font-mono">{m.byProject[p.slug] || 0}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <div className="grid lg:grid-cols-2 gap-4">
                <Card className="bg-white overflow-hidden">
                  <CardHeader className="pb-2 border-b border-border/60">
                    <CardTitle className="font-serif text-base">Najposjećenije stranice</CardTitle>
                  </CardHeader>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#FBF9F6] border-b">
                        <tr>
                          <th className="px-3 py-2">Putanja</th>
                          <th className="px-3 py-2">Projekt</th>
                          <th className="px-3 py-2 text-right">Posjeti</th>
                          <th className="px-3 py-2 text-right">Jedinstv.</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {data.topPages.length === 0 ? (
                          <tr><td colSpan={4} className="p-4 text-center text-muted-foreground">Još nema zabilježenih posjeta.</td></tr>
                        ) : (
                          data.topPages.map((pg) => (
                            <tr key={`${pg.project_slug}:${pg.path}`}>
                              <td className="px-3 py-2 font-mono text-[11px]">{pg.path}</td>
                              <td className="px-3 py-2 text-[11px] text-muted-foreground">{pg.project_slug}</td>
                              <td className="px-3 py-2 text-right font-bold">{pg.visits}</td>
                              <td className="px-3 py-2 text-right">{pg.uniqueVisitors}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>

                <Card className="bg-white overflow-hidden">
                  <CardHeader className="pb-2 border-b border-border/60">
                    <CardTitle className="font-serif text-base">Zabilježeni događaji i akcije</CardTitle>
                  </CardHeader>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#FBF9F6] border-b">
                        <tr>
                          <th className="px-3 py-2">Akcija</th>
                          <th className="px-3 py-2">Detalj</th>
                          <th className="px-3 py-2 text-right">Broj</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {data.topEvents.length === 0 ? (
                          <tr><td colSpan={3} className="p-4 text-center text-muted-foreground">Još nema zabilježenih akcija.</td></tr>
                        ) : (
                          data.topEvents.map((ev, i) => (
                            <tr key={i}>
                              <td className="px-3 py-2 font-mono text-[11px] font-semibold">{ev.event_type}</td>
                              <td className="px-3 py-2 text-[11px] text-muted-foreground">{ev.event_label || "—"}</td>
                              <td className="px-3 py-2 text-right font-bold">{ev.count}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            </div>
          )}

          {/* TAB 2: DIGITALNA KNJIŽNICA */}
          {tab === "knjiznica" && dl && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <Card className="bg-emerald-50 border-emerald-200">
                  <CardContent className="p-3.5 text-center">
                    <div className="text-2xl font-serif font-bold text-emerald-800">{dl.onlineNow}</div>
                    <div className="text-[11px] text-emerald-900 font-semibold">Aktivno sada</div>
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardContent className="p-3.5 text-center">
                    <div className="text-2xl font-serif font-bold text-[#1B2B36]">{dl.totalBooks}</div>
                    <div className="text-[11px] text-muted-foreground">Digitalnih knjiga</div>
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardContent className="p-3.5 text-center">
                    <div className="text-2xl font-serif font-bold text-[#1E3A5F]">{dl.totalOcrPages.toLocaleString("hr-HR")}</div>
                    <div className="text-[11px] text-muted-foreground">OCR / sken. stranica</div>
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardContent className="p-3.5 text-center">
                    <div className="text-2xl font-serif font-bold text-[#0288D1]">{dl.searchesInPeriod}</div>
                    <div className="text-[11px] text-muted-foreground">Pretraga (period)</div>
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardContent className="p-3.5 text-center">
                    <div className="text-2xl font-serif font-bold text-[#7C2D12]">{dl.uniqueSearchUsersInPeriod}</div>
                    <div className="text-[11px] text-muted-foreground">Jedinstv. pretraživača</div>
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardContent className="p-3.5 text-center">
                    <div className="text-2xl font-serif font-bold text-[#1B2B36]">{dl.avgSearchMs} ms</div>
                    <div className="text-[11px] text-muted-foreground">Prosj. brzina</div>
                  </CardContent>
                </Card>
              </div>

              <Card className="bg-white">
                <CardHeader className="pb-2">
                  <CardTitle className="font-serif text-base flex items-center gap-2">
                    <Search className="h-4 w-4 text-[#CEA369]" />
                    Mjesečni broj pretraga (digital_library_search_history — ukupno {dl.totalSearchesAllTime})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <SimpleBarSeriesChart data={dl.monthlySearches} dataKey="count" labelKey="label" color="#1E3A5F" seriesName="Pretrage" />
                </CardContent>
              </Card>

              <div className="grid lg:grid-cols-2 gap-4">
                <Card className="bg-white overflow-hidden">
                  <CardHeader className="pb-2 border-b border-border/60">
                    <CardTitle className="font-serif text-base">Top 15 najtraženijih pojmova</CardTitle>
                  </CardHeader>
                  <CardContent className="p-4 flex flex-wrap gap-2">
                    {dl.topQueries.length === 0 ? (
                      <p className="text-xs text-muted-foreground">Nema zabilježenih pretraga u ovom periodu.</p>
                    ) : (
                      dl.topQueries.map((q) => (
                        <Badge key={q.query} variant="outline" className="bg-[#FBF9F6] border-[#CEA369]/60 text-xs px-3 py-1">
                          {q.query} <span className="ml-1.5 font-mono text-muted-foreground">({q.count})</span>
                        </Badge>
                      ))
                    )}
                  </CardContent>
                </Card>

                <Card className="bg-white overflow-hidden">
                  <CardHeader className="pb-2 border-b border-border/60">
                    <CardTitle className="font-serif text-base">Najaktivniji korisnici pretrage</CardTitle>
                  </CardHeader>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#FBF9F6] border-b">
                        <tr>
                          <th className="px-3 py-2">Korisnik</th>
                          <th className="px-3 py-2 text-right">Pretrage</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {dl.topUsers.length === 0 ? (
                          <tr><td colSpan={2} className="p-4 text-center text-muted-foreground">Nema podataka u ovom periodu.</td></tr>
                        ) : (
                          dl.topUsers.map((u, i) => (
                            <tr key={i}>
                              <td className="px-3 py-2">
                                <div className="font-semibold">{u.name}</div>
                                <div className="text-[10px] text-muted-foreground">{u.email}</div>
                              </td>
                              <td className="px-3 py-2 text-right font-mono font-bold">{u.count}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              </div>
            </div>
          )}

          {/* TAB 3: KARTA ISTRAŽIVANJA */}
          {tab === "karta" && kt && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <Card className="bg-white"><CardContent className="p-3.5 text-center"><div className="text-2xl font-serif font-bold text-[#1B2B36]">{kt.totalResearchers}</div><div className="text-[11px] text-muted-foreground">Istraživača</div></CardContent></Card>
                <Card className="bg-white"><CardContent className="p-3.5 text-center"><div className="text-2xl font-serif font-bold text-[#0288D1]">{kt.totalEntries}</div><div className="text-[11px] text-muted-foreground">Upisa mjesta</div></CardContent></Card>
                <Card className="bg-white"><CardContent className="p-3.5 text-center"><div className="text-2xl font-serif font-bold text-emerald-700">{kt.coordsCoveragePct}%</div><div className="text-[11px] text-muted-foreground">S pinom ({kt.entriesWithCoords})</div></CardContent></Card>
                <Card className="bg-white"><CardContent className="p-3.5 text-center"><div className="text-2xl font-serif font-bold text-[#7C2D12]">{kt.submissionsPending}</div><div className="text-[11px] text-muted-foreground">Prijava na čekanju</div></CardContent></Card>
                <Card className="bg-white"><CardContent className="p-3.5 text-center"><div className="text-2xl font-serif font-bold text-[#1E3A5F]">{kt.contactRequestsTotal}</div><div className="text-[11px] text-muted-foreground">Zahtjeva za kontakt</div></CardContent></Card>
                <Card className="bg-white"><CardContent className="p-3.5 text-center"><div className="text-2xl font-serif font-bold text-emerald-700">{kt.contactApprovalRatePct}%</div><div className="text-[11px] text-muted-foreground">Stopa odobrenja</div></CardContent></Card>
              </div>

              <div className="grid lg:grid-cols-2 gap-4">
                <Card className="bg-white">
                  <CardHeader className="pb-2"><CardTitle className="font-serif text-base">Upisi mjesta po mjesecima</CardTitle></CardHeader>
                  <CardContent><SimpleBarSeriesChart data={kt.monthlyEntries} color="#0288D1" seriesName="Upisi" /></CardContent>
                </Card>
                <Card className="bg-white">
                  <CardHeader className="pb-2"><CardTitle className="font-serif text-base">Zahtjevi za kontakt po mjesecima</CardTitle></CardHeader>
                  <CardContent><SimpleBarSeriesChart data={kt.monthlyContactRequests} color="#D97706" seriesName="Zahtjevi" /></CardContent>
                </Card>
              </div>

              <div className="grid lg:grid-cols-2 gap-4">
                <Card className="bg-white">
                  <CardHeader className="pb-2 border-b border-border/60"><CardTitle className="font-serif text-base">Države (najviše upisa)</CardTitle></CardHeader>
                  <CardContent className="p-4 space-y-2 text-xs">
                    {kt.topCountries.map((c) => (
                      <div key={c.name} className="space-y-0.5">
                        <div className="flex justify-between"><span>{c.name}</span><span className="font-mono font-bold">{c.count}</span></div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div className="h-full bg-[#1E3A5F]" style={{ width: `${Math.max(2, Math.round((c.count / Math.max(1, kt.totalEntries)) * 100))}%` }} />
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>

                <Card className="bg-white">
                  <CardHeader className="pb-2 border-b border-border/60"><CardTitle className="font-serif text-base">Najčešća prezimena (Top 15)</CardTitle></CardHeader>
                  <CardContent className="p-4 flex flex-wrap gap-1.5">
                    {kt.topSurnames.map((s) => (
                      <Badge key={s.name} variant="outline" className="bg-[#FBF9F6] border-[#CEA369]/60 text-xs px-2.5 py-1">
                        {s.name} <span className="ml-1 font-mono text-muted-foreground">({s.count})</span>
                      </Badge>
                    ))}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}

          {/* TAB 4: POSJETITELJI I IZVORI */}
          {tab === "posjetitelji" && (
            <div className="space-y-6">
              <div className="grid lg:grid-cols-2 gap-4">
                <Card className="bg-white">
                  <CardHeader className="pb-2"><CardTitle className="font-serif text-base flex items-center gap-2"><Monitor className="h-4 w-4 text-[#CEA369]" /> Uređaji</CardTitle></CardHeader>
                  <CardContent><DevicesPieChart data={data.devices} /></CardContent>
                </Card>
                <Card className="bg-white">
                  <CardHeader className="pb-2"><CardTitle className="font-serif text-base flex items-center gap-2"><Globe className="h-4 w-4 text-[#0288D1]" /> Distribucija posjeta po satima</CardTitle></CardHeader>
                  <CardContent><HourlyVisitsChart data={data.byHour} /></CardContent>
                </Card>
              </div>

              <div className="grid md:grid-cols-3 gap-4 text-xs">
                <Card className="bg-white">
                  <CardHeader className="pb-2 border-b"><CardTitle className="font-serif text-sm">Izvori prometa (Referrers)</CardTitle></CardHeader>
                  <CardContent className="p-4 space-y-1.5">
                    {data.referrers.length === 0 ? <p className="text-muted-foreground">Nema podataka.</p> : data.referrers.map((r) => (
                      <div key={r.name} className="flex justify-between"><span>{r.name}</span><span className="font-mono font-bold">{r.count}</span></div>
                    ))}
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardHeader className="pb-2 border-b"><CardTitle className="font-serif text-sm">Preglednici</CardTitle></CardHeader>
                  <CardContent className="p-4 space-y-1.5">
                    {data.browsers.length === 0 ? <p className="text-muted-foreground">Nema podataka.</p> : data.browsers.map((b) => (
                      <div key={b.name} className="flex justify-between"><span>{b.name}</span><span className="font-mono font-bold">{b.count}</span></div>
                    ))}
                  </CardContent>
                </Card>
                <Card className="bg-white">
                  <CardHeader className="pb-2 border-b"><CardTitle className="font-serif text-sm">Operacijski sustavi</CardTitle></CardHeader>
                  <CardContent className="p-4 space-y-1.5">
                    {data.os.length === 0 ? <p className="text-muted-foreground">Nema podataka.</p> : data.os.map((o) => (
                      <div key={o.name} className="flex justify-between"><span>{o.name}</span><span className="font-mono font-bold">{o.count}</span></div>
                    ))}
                  </CardContent>
                </Card>
              </div>

              <Card className="bg-white overflow-hidden">
                <CardHeader className="pb-2 border-b"><CardTitle className="font-serif text-base">Zadnjih 50 zabilježenih posjeta (GDPR anonimizirano)</CardTitle></CardHeader>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#1B2B36] text-[#F2EFE9]">
                      <tr>
                        <th className="px-3 py-2">Vrijeme</th>
                        <th className="px-3 py-2">Projekt</th>
                        <th className="px-3 py-2">Putanja</th>
                        <th className="px-3 py-2">Posjetitelj</th>
                        <th className="px-3 py-2">Uređaj / OS / Browser</th>
                        <th className="px-3 py-2">Izvor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {data.recentVisits.length === 0 ? (
                        <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">Još nema zabilježenih posjeta.</td></tr>
                      ) : (
                        data.recentVisits.map((v) => (
                          <tr key={v.id} className="hover:bg-[#FBF9F6]">
                            <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px]">{formatDateTimeDMY(v.visited_at)}</td>
                            <td className="px-3 py-2 text-[11px] font-semibold">{v.project_slug}</td>
                            <td className="px-3 py-2 font-mono text-[11px]">{v.path}{v.query_summary ? `?${v.query_summary}` : ""}</td>
                            <td className="px-3 py-2 text-[11px]">
                              {v.is_authenticated && v.user_name ? (
                                <Badge className="bg-emerald-100 text-emerald-900 text-[10px]">{v.user_name}</Badge>
                              ) : (
                                <span className="font-mono text-muted-foreground">Gost {v.visitor_short}</span>
                              )}
                            </td>
                            <td className="px-3 py-2 text-[11px] text-muted-foreground">{v.device_type} / {v.os} / {v.browser}</td>
                            <td className="px-3 py-2 text-[11px]">{v.referrer_host || "Izravno"}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          )}

          {/* TAB 5: REGISTAR I PRAVILO ZA BUDUĆE PROJEKTE */}
          {tab === "pravilo" && (
            <div className="space-y-4">
              <Card className="bg-white">
                <CardHeader className="pb-2 border-b">
                  <CardTitle className="font-serif text-base">Registrirani projekti u metrici ({data.projects.length})</CardTitle>
                </CardHeader>
                <CardContent className="p-4 grid md:grid-cols-2 gap-3">
                  {data.projects.map((p) => (
                    <div key={p.slug} className="rounded-xl border border-border bg-[#FBF9F6] p-4 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-serif font-bold text-sm text-[#1B2B36] flex items-center gap-2">
                          <span className="h-3 w-3 rounded-full" style={{ backgroundColor: p.colorHex }} />
                          {p.label}
                        </span>
                        <Badge className="bg-emerald-100 text-emerald-900 text-[10px]">Aktivno praćenje</Badge>
                      </div>
                      <p className="text-muted-foreground">{p.description}</p>
                      <div className="font-mono text-[11px]">Rute: {p.routePrefixes.join(", ")}</div>
                      <div className="font-mono text-[11px] text-muted-foreground">Slug: {p.slug}</div>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card className="bg-[#FEFCE8] border-2 border-[#D97706]/50">
                <CardHeader className="pb-2">
                  <CardTitle className="font-serif text-base text-[#7C2D12]">
                    Obavezno pravilo za uključivanje budućih projekata (AGENTS.md — Sekcija 11)
                  </CardTitle>
                </CardHeader>
                <CardContent className="text-xs text-[#1F2937] space-y-3 leading-relaxed">
                  <p>
                    Svaki budući javni projekt, modul ili portal koji se ugradi u Rodoslovac uključuje se u ovu jedinstvenu metriku u <strong>samo 1 obaveznom koraku</strong>:
                  </p>
                  <ol className="list-decimal list-inside space-y-1.5">
                    <li>
                      Dodajte novi unos u <code>ANALYTICS_PROJECTS</code> u datoteci <code>lib/analytics/registry.ts</code> (<code>slug</code>, <code>label</code>, <code>routePrefixes</code>, <code>colorHex</code>, <code>publicUrl</code>).
                    </li>
                    <li>
                      <strong>Sve ostalo radi automatski:</strong> <code>&lt;GlobalAnalyticsTracker /&gt;</code> u <code>app/layout.tsx</code> automatski bilježi posjete, jedinstvene anonimizirane posjetitelje, sesije, uređaje, preglednike, OS i izvore prometa u odvojenu bazu <code>analytics.db</code>, a projekt se odmah pojavljuje u filteru, grafikonima, tablicama i Excel izvozu na <code>/metrics</code>.
                    </li>
                    <li>
                      <em>(Opcionalno)</em> Za praćenje posebnih korisničkih akcija (npr. preuzimanje PDF-a, slanje forme) pozovite <code>trackAnalyticsEvent(&apos;slug&apos;, &apos;naziv_akcije&apos;, &apos;opis&apos;)</code> na klijentu ili <code>recordAnalyticsEvent(...)</code> na serveru te po potrebi dodajte domenski adapter u <code>lib/analytics/domain-stats.ts</code>.
                    </li>
                  </ol>
                </CardContent>
              </Card>
            </div>
          )}
        </>
      ) : null}
    </div>
  )
}
