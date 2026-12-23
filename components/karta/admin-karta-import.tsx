"use client"

import React, { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Globe,
  History,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  Square,
  Upload,
} from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { formatDateTimeDMY } from "@/lib/utils"

export function AdminKartaImport() {
  const [file, setFile] = useState<File | null>(null)
  const [strategy, setStrategy] = useState<"SKIP" | "UPDATE" | "IMPORT_REVIEW">("SKIP")
  const [preview, setPreview] = useState<any | null>(null)
  const [onlyIssues, setOnlyIssues] = useState(false)
  const [loadingPreview, setLoadingPreview] = useState(false)
  const [committing, setCommitting] = useState(false)
  const [customMap, setCustomMap] = useState<Record<string, string>>({})

  const [batches, setBatches] = useState<any[]>([])
  const [layers, setLayers] = useState<any[]>([])
  const [layerSlug, setLayerSlug] = useState("all")
  const [layerFile, setLayerFile] = useState<File | null>(null)
  const [uploadingLayer, setUploadingLayer] = useState(false)
  const [layerResult, setLayerResult] = useState<{
    ok: boolean
    message: string
    updatedLayers?: Array<{ slug: string; label_hr: string; featureCount: number; coordsCount: number; needsGeocoding: number; unmappableCount: number }>
    extractedIcons?: number
  } | null>(null)
  const layerInputRef = useRef<HTMLInputElement>(null)

  const [geoJob, setGeoJob] = useState<any>(null)
  const [layerGeoJob, setLayerGeoJob] = useState<any>(null)

  const loadMeta = useCallback(async () => {
    const [bRes, lRes, gRes, lgRes] = await Promise.all([
      fetch("/api/admin/karta/import/batches", { cache: "no-store" }),
      fetch("/api/admin/karta/layers", { cache: "no-store" }),
      fetch("/api/admin/karta/geocode-job", { cache: "no-store" }),
      fetch("/api/admin/karta/layers/geocode-job", { cache: "no-store" }),
    ])
    if (bRes.ok) setBatches((await bRes.json()).batches || [])
    if (lRes.ok) setLayers((await lRes.json()).layers || [])
    if (gRes.ok) setGeoJob(await gRes.json())
    if (lgRes.ok) setLayerGeoJob(await lgRes.json())
  }, [])

  useEffect(() => {
    loadMeta()
  }, [loadMeta])

  useEffect(() => {
    if (!geoJob?.running && !layerGeoJob?.running) return
    const t = setInterval(async () => {
      if (geoJob?.running) {
        const res = await fetch("/api/admin/karta/geocode-job", { cache: "no-store" })
        if (res.ok) setGeoJob(await res.json())
      }
      if (layerGeoJob?.running) {
        const res = await fetch("/api/admin/karta/layers/geocode-job", { cache: "no-store" })
        if (res.ok) {
          const next = await res.json()
          setLayerGeoJob(next)
          if (!next.running) loadMeta()
        }
      }
    }, 2000)
    return () => clearInterval(t)
  }, [geoJob?.running, layerGeoJob?.running, loadMeta])

  const triggerLayerGeocode = async (action: "start" | "stop") => {
    const res = await fetch("/api/admin/karta/layers/geocode-job", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, slug: "all" }),
    })
    if (res.ok) {
      setLayerGeoJob(await res.json())
      toast.success(
        action === "start"
          ? "Pozadinsko geokodiranje referentnih slojeva pokrenuto."
          : "Zaustavljanje geokodiranja slojeva zatraženo."
      )
    } else {
      const d = await res.json().catch(() => ({}))
      toast.error(d?.error || "Greška pri pokretanju geokodiranja slojeva.")
    }
  }

  const runPreview = async (f?: File | null, strat = strategy, mappingObj = customMap) => {
    const target = f ?? file
    if (!target) {
      toast.error("Odaberite .xlsx, .xls ili .csv datoteku.")
      return
    }
    setLoadingPreview(true)
    try {
      const fd = new FormData()
      fd.append("file", target)
      fd.append("duplicate_strategy", strat)
      if (Object.keys(mappingObj).length > 0) fd.append("mapping", JSON.stringify(mappingObj))
      const res = await fetch("/api/admin/karta/import/preview", { method: "POST", body: fd })
      const d = await res.json()
      if (!res.ok) {
        toast.error(d?.error || "Analiza datoteke nije uspjela.")
        return
      }
      setPreview(d)
      setCustomMap(d.parsed?.mapping || {})
    } finally {
      setLoadingPreview(false)
    }
  }

  const handleCommit = async () => {
    if (!file) return
    setCommitting(true)
    try {
      const fd = new FormData()
      fd.append("file", file)
      fd.append("duplicate_strategy", strategy)
      if (Object.keys(customMap).length > 0) fd.append("mapping", JSON.stringify(customMap))
      const res = await fetch("/api/admin/karta/import/commit", { method: "POST", body: fd })
      const d = await res.json()
      if (!res.ok) {
        toast.error(d?.error || "Uvoz nije uspio.")
        return
      }
      toast.success(
        `Uvoz završen (batch #${d.batchId}): +${d.insertedResearchers} istraživača, +${d.insertedEntries} upisa, ažurirano ${d.updatedEntries}, preskočeno ${d.skippedRows}.`
      )
      setPreview(null)
      setFile(null)
      loadMeta()
    } finally {
      setCommitting(false)
    }
  }

  const handleRollback = async (batchId: number) => {
    if (!window.confirm(`Poništiti uvoz #${batchId}? Svi upisi i novi istraživači iz tog uvoza bit će obrisani.`)) return
    const res = await fetch(`/api/admin/karta/import/${batchId}/rollback`, { method: "POST" })
    const d = await res.json()
    if (!res.ok) {
      toast.error(d?.error || "Rollback nije uspio.")
      return
    }
    toast.success(`Batch #${batchId} poništen (obrisano ${d.deletedEntries} upisa, ${d.deletedResearchers} istraživača).`)
    loadMeta()
  }

  const handleLayerUpload = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!layerFile) {
      toast.error("Odaberite .kmz, .kml ili .geojson datoteku.")
      return
    }
    setUploadingLayer(true)
    setLayerResult(null)
    try {
      const fd = new FormData()
      fd.append("slug", layerSlug)
      fd.append("file", layerFile)
      const res = await fetch("/api/admin/karta/layers", { method: "POST", body: fd })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        const errMsg = d?.error || `Osvježavanje sloja nije uspjelo (HTTP ${res.status}).`
        setLayerResult({ ok: false, message: errMsg })
        toast.error(errMsg)
        return
      }
      const msg =
        d.mode === "all"
          ? `Uspješno osvježeno ${d.updatedLayers?.length || 0} slojeva (${d.totalWithCoords}/${d.totalFeatures} s koordinatama${d.extractedIcons ? `, izvučeno ${d.extractedIcons} ikona` : ""}).`
          : `Sloj ${d.label_hr || d.slug} uspješno osvježen (${d.coordsCount}/${d.featureCount} s koordinatama).`
      setLayerResult({
        ok: true,
        message: msg,
        updatedLayers: d.updatedLayers || [],
        extractedIcons: d.extractedIcons || 0,
      })
      toast.success(msg)
      setLayerFile(null)
      if (layerInputRef.current) layerInputRef.current.value = ""
      await loadMeta()
    } catch (err: any) {
      const errMsg = err?.message || "Mrežna pogreška pri učitavanju sloja."
      setLayerResult({ ok: false, message: errMsg })
      toast.error(errMsg)
    } finally {
      setUploadingLayer(false)
    }
  }

  const triggerGeocode = async (action: "start" | "stop") => {
    const res = await fetch("/api/admin/karta/geocode-job", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    })
    if (res.ok) setGeoJob(await res.json())
  }

  const shownRows = (preview?.preview_rows || []).filter((r: any) =>
    onlyIssues ? r.row_issues?.length > 0 || r.action === "ERROR" : true
  )

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#1B2B36]">Skupni uvoz, slojevi i geokodiranje</h1>
          <p className="text-sm text-muted-foreground">Uvoz iz .xlsx, .xls i .csv (do 10 MB) s obveznim dry-run pretpregledom i poništavanjem (Rollback).</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href="/api/admin/karta/import/template">
            <Button variant="outline" className="rounded-full bg-white border-[#CEA369] font-semibold">
              <Download className="h-4 w-4 mr-1.5" />
              Preuzmi prazan Excel predložak
            </Button>
          </a>
          <Link href="/admin/karta">
            <Button variant="outline" className="rounded-full bg-white">
              <ArrowLeft className="h-4 w-4 mr-1.5" />
              Administracija
            </Button>
          </Link>
        </div>
      </div>

      {/* Korak 1: Upload i strategija */}
      <Card className="bg-white">
        <CardHeader className="pb-3 border-b border-border/60">
          <CardTitle className="font-serif text-base flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-[#CEA369]" />
            1. Uvoz tablice istraživanja (.xlsx / .xls / .csv)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-5 space-y-4">
          <div className="grid sm:grid-cols-3 gap-4 items-end">
            <div className="sm:col-span-2 space-y-1.5">
              <Label>Datoteka (automatski prepoznaje HDA ODBOR i Cisti_Podaci)</Label>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null
                  setFile(f)
                  setPreview(null)
                }}
                className="block w-full text-sm file:mr-4 file:rounded-full file:border-0 file:bg-[#1E3A5F] file:px-4 file:py-2 file:text-xs file:font-bold file:text-white hover:file:bg-[#162C49]"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Strategija za duplikate</Label>
              <select
                value={strategy}
                onChange={(e) => setStrategy(e.target.value as any)}
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-xs"
              >
                <option value="SKIP">SKIP — Preskoči duplikate (zadano)</option>
                <option value="UPDATE">UPDATE — Ažuriraj (čuva koordinate)</option>
                <option value="IMPORT_REVIEW">IMPORT_REVIEW — Uvezi kao NEEDS_REVIEW</option>
              </select>
            </div>
          </div>

          <Button
            type="button"
            disabled={!file || loadingPreview}
            onClick={() => runPreview(file, strategy)}
            className="rounded-full bg-[#1E3A5F] text-white border border-[#D97706] font-bold"
          >
            {loadingPreview ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Upload className="h-4 w-4 mr-2" />}
            Pokreni dry-run pretpregled
          </Button>
        </CardContent>
      </Card>

      {/* Korak 2 & 3: Mapper + Dry-run pretpregled */}
      {preview && (
        <Card className="bg-white border-2 border-[#CEA369]">
          <CardHeader className="bg-[#FBF9F6] border-b border-border/60 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
            <CardTitle className="font-serif text-base">
              2. Dry-Run pretpregled ({preview.filename} — list: {preview.parsed?.sheet})
            </CardTitle>
            <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
              <input type="checkbox" checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} />
              Samo greške / upozorenja
            </label>
          </CardHeader>
          <CardContent className="p-5 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-center text-xs">
              {[
                ["Ukupno", preview.summary.total_rows, "text-[#1B2B36]"],
                ["Novi istraž.", preview.summary.new_researchers, "text-blue-700"],
                ["Postojeći", preview.summary.existing_researchers, "text-slate-700"],
                ["Novi upisi", preview.summary.new_entries, "text-emerald-700"],
                ["Duplikati", preview.summary.duplicates, "text-amber-700"],
                ["Upozorenja", preview.summary.warnings, "text-amber-600"],
                ["Greške", preview.summary.errors, "text-red-700"],
              ].map(([lbl, val, cls]) => (
                <div key={String(lbl)} className="rounded-lg border border-border bg-[#FBF9F6] p-2">
                  <div className={`text-xl font-bold ${cls}`}>{val}</div>
                  <div className="text-[10px] text-muted-foreground">{lbl}</div>
                </div>
              ))}
            </div>

            <div className="overflow-x-auto max-h-96 border rounded-xl">
              <table className="w-full text-[11px] text-left">
                <thead className="bg-[#1B2B36] text-white sticky top-0">
                  <tr>
                    <th className="px-2 py-2">Red</th>
                    <th className="px-2 py-2">Radnja</th>
                    <th className="px-2 py-2">IR</th>
                    <th className="px-2 py-2">Istraživač</th>
                    <th className="px-2 py-2">Mjesto / Država</th>
                    <th className="px-2 py-2">Upozorenja / Greške</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {shownRows.slice(0, 150).map((r: any) => (
                    <tr key={r.row_number} className={r.action === "ERROR" ? "bg-red-50" : r.row_issues?.length ? "bg-amber-50/40" : ""}>
                      <td className="px-2 py-1.5 font-mono">{r.row_number}</td>
                      <td className="px-2 py-1.5 font-mono text-[10px]">{r.action}</td>
                      <td className="px-2 py-1.5 font-mono">{r.matched_ir_code || r.ir_code || "novi IR"}</td>
                      <td className="px-2 py-1.5">{r.first_name} {r.last_name} <span className="text-muted-foreground">({r.email})</span></td>
                      <td className="px-2 py-1.5">{r.place_name}, {r.country}</td>
                      <td className="px-2 py-1.5 text-amber-900">
                        {(r.row_issues || []).map((i: any) => i.message).join("; ") || "OK"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end gap-2">
              <Button variant="outline" className="rounded-full" onClick={() => setPreview(null)}>Odustani</Button>
              <Button
                disabled={committing || !preview.parsed?.ok}
                onClick={handleCommit}
                className="rounded-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold px-6"
              >
                {committing ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <CheckCircle2 className="h-4 w-4 mr-2" />}
                Potvrdi uvoz u bazu
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Pozadinsko geokodiranje */}
      <Card className="bg-white">
        <CardHeader className="pb-3 border-b border-border/60">
          <CardTitle className="font-serif text-base flex items-center gap-2">
            <Globe className="h-5 w-5 text-[#0288D1]" />
            Pozadinsko geokodiranje (Nominatim, max 1 req/s)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
          <div className="space-y-1">
            <div>
              Upisa bez koordinata: <strong>{geoJob?.missingEntriesCount ?? "—"}</strong>{" "}
              ({geoJob?.uniqueMissingQueries ?? "—"} jedinstvenih upita)
            </div>
            {geoJob && (geoJob.running || geoJob.processedQueries > 0) && (
              <div className="font-mono text-[11px] text-muted-foreground">
                Status: {geoJob.running ? "U TIJEKU" : "ZAUSTAVLJENO/GOTOVO"} • {geoJob.processedQueries}/{geoJob.totalQueries} •
                Pronađeno: {geoJob.foundCount} • Ažurirano upisa: {geoJob.updatedEntries}
                {geoJob.currentQuery ? ` • Trenutno: ${geoJob.currentQuery}` : ""}
              </div>
            )}
          </div>
          <div className="flex gap-2">
            {geoJob?.running ? (
              <Button size="sm" variant="outline" className="rounded-full border-red-300 text-red-700" onClick={() => triggerGeocode("stop")}>
                <Square className="h-3.5 w-3.5 mr-1" /> Zaustavi
              </Button>
            ) : (
              <Button size="sm" className="rounded-full bg-[#1E3A5F] text-white border border-[#D97706]" onClick={() => triggerGeocode("start")}>
                <Play className="h-3.5 w-3.5 mr-1" /> Pokreni geokodiranje
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Osvježavanje referentnih slojeva */}
      <Card className="bg-white">
        <CardHeader className="pb-3 border-b border-border/60">
          <CardTitle className="font-serif text-base flex items-center gap-2">
            <Layers className="h-5 w-5 text-[#CEA369]" />
            Osvježi referentne slojeve (KMZ / KML / GeoJSON)
          </CardTitle>
        </CardHeader>
        <CardContent className="p-5 space-y-4">
          <p className="text-xs text-muted-foreground">
            Možete učitati <strong>cjeloviti Google My Maps <code>.kmz</code>/<code>.kml</code></strong> (automatski prepoznaje i osvježava svih 8 FamilySearch slojeva odjednom, uz čuvanje 4 općenite stavke bez pina i ikona) ili odabrati pojedinačni sloj za ciljanu zamjenu.
          </p>
          <form onSubmit={handleLayerUpload} className="grid sm:grid-cols-4 gap-3 items-end">
            <div className="space-y-1">
              <Label className="text-xs">Sloj</Label>
              <select
                value={layerSlug}
                onChange={(e) => setLayerSlug(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
              >
                <option value="all">Svi slojevi automatski (cjeloviti KMZ/KML)</option>
                {(layers.length > 0
                  ? layers
                  : [
                      { slug: "civil", label_hr: "Građanski matični uredi (Civil)" },
                      { slug: "evangelical", label_hr: "Evangelička crkva" },
                      { slug: "greek_catholic", label_hr: "Grkokatolička crkva" },
                      { slug: "jewish", label_hr: "Židovska općina / matice" },
                      { slug: "military", label_hr: "Vojni matični uredi" },
                      { slug: "orthodox", label_hr: "Pravoslavna crkva" },
                      { slug: "reformed_christian", label_hr: "Reformska crkva" },
                      { slug: "roman_catholic", label_hr: "Rimokatolička crkva" },
                    ]
                ).map((l) => (
                  <option key={l.slug} value={l.slug}>{l.label_hr}</option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 space-y-1">
              <Label className="text-xs">Datoteka (.kmz, .kml ili .geojson — do 10 MB)</Label>
              <input
                ref={layerInputRef}
                type="file"
                accept=".kmz,.kml,.geojson,.json"
                onChange={(e) => {
                  setLayerFile(e.target.files?.[0] || null)
                  setLayerResult(null)
                }}
                className="block w-full text-xs file:mr-3 file:rounded-full file:border-0 file:bg-[#1E3A5F] file:px-3.5 file:py-1.5 file:text-xs file:font-bold file:text-white hover:file:bg-[#162C49]"
              />
            </div>
            <Button type="submit" disabled={!layerFile || uploadingLayer} className="rounded-full bg-[#1B2B36] text-white border border-[#CEA369] font-bold">
              {uploadingLayer ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Upload className="h-4 w-4 mr-1.5" />}
              {layerSlug === "all" ? "Osvježi sve slojeve" : "Osvježi sloj"}
            </Button>
          </form>

          {layerResult && (
            <div
              className={`rounded-xl border-2 p-4 text-xs space-y-2 ${
                layerResult.ok
                  ? "border-emerald-300 bg-emerald-50/70 text-emerald-950"
                  : "border-red-300 bg-red-50/70 text-red-900"
              }`}
            >
              <div className="flex items-start gap-2 font-bold">
                {layerResult.ok ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700 mt-0.5" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 text-red-700 mt-0.5" />
                )}
                <span>{layerResult.message}</span>
              </div>
              {layerResult.ok && layerResult.updatedLayers && layerResult.updatedLayers.length > 0 && (
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-1">
                  {layerResult.updatedLayers.map((ul) => (
                    <div key={ul.slug} className="rounded-lg bg-white border border-emerald-200 px-2.5 py-1.5">
                      <div className="font-bold text-[#1B2B36] truncate">{ul.label_hr}</div>
                      <div className="text-[10px] text-muted-foreground font-mono">
                        {ul.coordsCount}/{ul.featureCount} pinova
                        {ul.unmappableCount > 0 ? ` • ${ul.unmappableCount} bez pina` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Geokodiranje uvezenih slojeva i poveznica na ručni pin */}
          <div className="rounded-xl border border-[#0288D1]/30 bg-sky-50/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="space-y-1">
              <div className="font-bold text-[#1B2B36] flex items-center gap-1.5">
                <Globe className="h-4 w-4 text-[#0288D1]" />
                Geokodiranje uvezenih referentnih slojeva
              </div>
              <div>
                Točaka bez koordinata u slojevima:{" "}
                <strong>{layerGeoJob?.totalMissingAcrossLayers ?? layers.reduce((s, l) => s + Number(l.needs_geocoding || 0), 0)}</strong>
                {" "}(preskače generičke stavke bez pina).
              </div>
              {layerGeoJob && (layerGeoJob.running || layerGeoJob.processedItems > 0) && (
                <div className="font-mono text-[11px] text-muted-foreground">
                  Status: {layerGeoJob.running ? "U TIJEKU" : "ZAVRŠENO/ZAUSTAVLJENO"} •{" "}
                  {layerGeoJob.processedItems}/{layerGeoJob.totalItems} • Pronađeno: {layerGeoJob.foundCount} • Ažurirano: {layerGeoJob.updatedFeatures}
                  {layerGeoJob.currentQuery ? ` • Trenutno: ${layerGeoJob.currentQuery}` : ""}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {layerGeoJob?.running ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-full border-red-300 text-red-700 bg-white"
                  onClick={() => triggerLayerGeocode("stop")}
                >
                  <Square className="h-3.5 w-3.5 mr-1" /> Zaustavi
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  className="rounded-full bg-[#1E3A5F] text-white border border-[#D97706]"
                  onClick={() => triggerLayerGeocode("start")}
                >
                  <Play className="h-3.5 w-3.5 mr-1" /> Geokodiraj slojeve
                </Button>
              )}
              <Link href="/admin/karta">
                <Button type="button" size="sm" variant="outline" className="rounded-full bg-white">
                  Ručni pin (Slojevi)
                </Button>
              </Link>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Povijest uvoza i Rollback */}
      <Card className="bg-white overflow-hidden">
        <CardHeader className="pb-3 border-b border-border/60">
          <CardTitle className="font-serif text-base flex items-center gap-2">
            <History className="h-5 w-5 text-[#CEA369]" />
            Povijest uvoza i poništavanje (Rollback)
          </CardTitle>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#1B2B36] text-[#F2EFE9]">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Tip</th>
                <th className="px-3 py-2">Datoteka</th>
                <th className="px-3 py-2">Statistika</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Korisnik / Datum</th>
                <th className="px-3 py-2 text-right">Radnja</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {batches.length === 0 ? (
                <tr><td colSpan={7} className="p-6 text-center text-muted-foreground">Još nema evidentiranih uvoza.</td></tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-3 py-2 font-mono">{b.id}</td>
                    <td className="px-3 py-2 font-mono text-[10px]">{b.import_type}</td>
                    <td className="px-3 py-2">{b.filename || "—"}</td>
                    <td className="px-3 py-2">
                      +{b.inserted_researchers} istr. / +{b.inserted_entries} up. / ažur. {b.updated_entries} / presk. {b.skipped_rows}
                    </td>
                    <td className="px-3 py-2">
                      <Badge variant="outline" className={b.status === "ROLLED_BACK" ? "text-red-700 border-red-300" : "text-emerald-700 border-emerald-300"}>
                        {b.status}
                      </Badge>
                    </td>
                    <td className="px-3 py-2 text-[11px]">
                      {b.imported_by || "—"}<br />
                      <span className="text-muted-foreground">{formatDateTimeDMY(b.created_at)}</span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {b.status === "COMMITTED" && b.import_type !== "KMZ_LAYERS" && (
                        <Button size="sm" variant="outline" className="h-7 rounded-full border-red-300 text-red-700 text-[11px]" onClick={() => handleRollback(b.id)}>
                          <RotateCcw className="h-3 w-3 mr-1" />
                          Poništi ovaj uvoz
                        </Button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
