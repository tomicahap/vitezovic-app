"use client"

import React, { useCallback, useEffect, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  MapPin,
  Play,
  RefreshCw,
  Search,
  Square,
  Upload,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  CloseActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"
import type { PublicLayerDto } from "@/lib/karta/public-dto"

const MiniPinPickerMap = dynamic(() => import("./mini-pin-picker-map"), { ssr: false })

interface LayerFeatureItem {
  index: number
  name: string
  place: string
  country: string
  geocode_query: string
  geocode_status: string
  familysearch_url: string
  latitude: number | null
  longitude: number | null
  is_unmappable: boolean
}

interface LayerGeocodeJobStatus {
  running: boolean
  stopRequested: boolean
  targetSlug: string
  currentLayerSlug: string | null
  currentLayerLabel: string | null
  currentQuery: string | null
  totalItems: number
  processedItems: number
  foundCount: number
  notFoundCount: number
  errorCount: number
  updatedFeatures: number
  lastError: string | null
  totalMissingAcrossLayers: number
  perLayerMissing: Record<string, number>
}

interface AdminKartaLayersPanelProps {
  layers: PublicLayerDto[]
  onLayersChanged: () => void | Promise<void>
}

const PAGE_SIZE = 50

export function AdminKartaLayersPanel({ layers, onLayersChanged }: AdminKartaLayersPanelProps) {
  const [job, setJob] = useState<LayerGeocodeJobStatus | null>(null)
  const [activeSlug, setActiveSlug] = useState<string | null>(null)
  const [featureFilter, setFeatureFilter] = useState<"missing" | "all" | "with_coords" | "unmappable">("missing")
  const [featureQuery, setFeatureQuery] = useState("")
  const [features, setFeatures] = useState<LayerFeatureItem[]>([])
  const [featureCounts, setFeatureCounts] = useState<{ total: number; withCoords: number; missing: number; unmappable: number } | null>(null)
  const [loadingFeatures, setLoadingFeatures] = useState(false)
  const [page, setPage] = useState(1)

  // Modal za ručni pin
  const [editFeature, setEditFeature] = useState<{
    slug: string
    layerLabel: string
    item: LayerFeatureItem
    lat: number | null
    lng: number | null
    latInput: string
    lngInput: string
    searchQuery: string
  } | null>(null)
  const [savingPin, setSavingPin] = useState(false)

  const loadJob = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/karta/layers/geocode-job", { cache: "no-store" })
      if (res.ok) setJob(await res.json())
    } catch {}
  }, [])

  const loadFeatures = useCallback(async (slug: string, filter: string, q: string) => {
    setLoadingFeatures(true)
    try {
      const sp = new URLSearchParams()
      sp.set("filter", filter)
      if (q.trim()) sp.set("q", q.trim())
      const res = await fetch(`/api/admin/karta/layers/${encodeURIComponent(slug)}/features?${sp}`, {
        cache: "no-store",
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(d?.error || "Greška pri učitavanju mjesta sloja.")
        return
      }
      setFeatures(Array.isArray(d.features) ? d.features : [])
      setFeatureCounts(d.counts || null)
      setPage(1)
    } finally {
      setLoadingFeatures(false)
    }
  }, [])

  useEffect(() => {
    loadJob()
  }, [loadJob])

  // Polling dok pozadinsko geokodiranje traje
  useEffect(() => {
    if (!job?.running) return
    const timer = setInterval(async () => {
      try {
        const res = await fetch("/api/admin/karta/layers/geocode-job", { cache: "no-store" })
        if (!res.ok) return
        const next: LayerGeocodeJobStatus = await res.json()
        const wasRunning = job.running
        setJob(next)
        if (wasRunning && !next.running) {
          toast.success(
            `Geokodiranje slojeva završeno: pronađeno ${next.foundCount}/${next.processedItems}, ažurirano ${next.updatedFeatures} točaka.`
          )
          await onLayersChanged()
          if (activeSlug) {
            await loadFeatures(activeSlug, featureFilter, featureQuery)
          }
        }
      } catch {}
    }, 2500)
    return () => clearInterval(timer)
  }, [job?.running, activeSlug, featureFilter, featureQuery, onLayersChanged, loadFeatures])

  useEffect(() => {
    if (activeSlug) {
      loadFeatures(activeSlug, featureFilter, featureQuery)
    }
  }, [activeSlug, featureFilter, featureQuery, loadFeatures])

  const triggerLayerGeocode = async (action: "start" | "stop", slug = "all") => {
    try {
      const res = await fetch("/api/admin/karta/layers/geocode-job", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, slug }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(d?.error || "Pokretanje geokodiranja nije uspjelo.")
        return
      }
      if (action === "start") {
        toast.success(
          slug === "all"
            ? "Pozadinsko geokodiranje svih slojeva je pokrenuto (1 req/s)."
            : `Pokrenuto geokodiranje sloja „${slug}”.`
        )
      } else {
        toast.info("Zaustavljanje geokodiranja je zatraženo…")
      }
      await loadJob()
    } catch {
      toast.error("Mrežna pogreška pri upravljanju geokodiranjem.")
    }
  }

  const openFeaturesForLayer = (layer: PublicLayerDto) => {
    setActiveSlug(layer.slug)
    setFeatureFilter(layer.needs_geocoding > 0 ? "missing" : "all")
    setFeatureQuery("")
  }

  const openPinModal = (layerSlug: string, item: LayerFeatureItem) => {
    const lObj = layers.find((x) => x.slug === layerSlug)
    setEditFeature({
      slug: layerSlug,
      layerLabel: lObj?.label_hr || layerSlug,
      item,
      lat: item.latitude,
      lng: item.longitude,
      latInput: item.latitude !== null ? String(item.latitude) : "",
      lngInput: item.longitude !== null ? String(item.longitude) : "",
      searchQuery: item.geocode_query || (item.country ? `${item.place}, ${item.country}` : item.place),
    })
  }

  const savePin = async () => {
    if (!editFeature) return
    setSavingPin(true)
    try {
      const hasCoords = editFeature.lat !== null && editFeature.lng !== null
      const res = await fetch(
        `/api/admin/karta/layers/${encodeURIComponent(editFeature.slug)}/features`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            index: editFeature.item.index,
            expectedName: editFeature.item.name,
            latitude: hasCoords ? editFeature.lat : null,
            longitude: hasCoords ? editFeature.lng : null,
            geocode_query: editFeature.searchQuery.trim() || undefined,
          }),
        }
      )
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(d?.error || "Spremanje lokacije nije uspjelo.")
        return
      }
      toast.success(
        hasCoords
          ? `Pin za „${editFeature.item.name}” je spremljen (${editFeature.lat!.toFixed(5)}, ${editFeature.lng!.toFixed(5)}).`
          : `Koordinate za „${editFeature.item.name}” su uklonjene.`
      )
      setEditFeature(null)
      await Promise.all([
        onLayersChanged(),
        loadJob(),
        loadFeatures(editFeature.slug, featureFilter, featureQuery),
      ])
    } finally {
      setSavingPin(false)
    }
  }

  const totalMissing = job?.totalMissingAcrossLayers ?? layers.reduce((s, l) => s + (l.needs_geocoding || 0), 0)
  const totalPages = Math.max(1, Math.ceil(features.length / PAGE_SIZE))
  const pageFeatures = features.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const activeLayerObj = layers.find((l) => l.slug === activeSlug) || null

  return (
    <div className="space-y-5">
      {/* Kontrolna kartica za pozadinsko geokodiranje slojeva */}
      <Card className="bg-white border-l-4 border-l-[#0288D1]">
        <CardContent className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <h3 className="font-serif text-base font-bold text-[#1B2B36] flex items-center gap-2">
              <Globe className="h-5 w-5 text-[#0288D1]" />
              Geokodiranje uvezenih slojeva (Nominatim, max 1 req/s)
            </h3>
            <p className="text-xs text-muted-foreground">
              Mjesta bez koordinata u referentnim slojevima:{" "}
              <strong className="text-[#1B2B36]">{totalMissing}</strong>
              {" "}(generičke stavke bez pina poput <em>Nepoznata</em> i <em>Razne</em> automatski se preskaču).
              Pronađene koordinate spremaju se izravno u GeoJSON i trajni <code className="font-mono">map_geocode_cache</code>.
            </p>
            {job && (job.running || job.processedItems > 0) && (
              <div className="rounded-lg bg-[#FBF9F6] border border-border px-3 py-2 text-[11px] font-mono text-[#1B2B36] space-y-0.5">
                <div>
                  Status:{" "}
                  <strong className={job.running ? "text-[#0288D1]" : "text-emerald-700"}>
                    {job.running ? "U TIJEKU" : "ZAVRŠENO / ZAUSTAVLJENO"}
                  </strong>
                  {" • "}
                  {job.processedItems}/{job.totalItems} obrađeno
                  {" • "}Pronađeno: <strong>{job.foundCount}</strong>
                  {" • "}Nije pronađeno: <strong>{job.notFoundCount}</strong>
                  {" • "}Ažurirano: <strong>{job.updatedFeatures}</strong>
                  {job.errorCount > 0 && <span className="text-red-700"> • Greške: {job.errorCount}</span>}
                </div>
                {job.running && (job.currentLayerLabel || job.currentQuery) && (
                  <div className="text-muted-foreground truncate">
                    Trenutno: {job.currentLayerLabel || job.currentLayerSlug} — {job.currentQuery}
                  </div>
                )}
                {job.lastError && (
                  <div className="text-red-700 truncate">Zadnja greška: {job.lastError}</div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="outline"
              className="rounded-full bg-white text-xs"
              onClick={async () => {
                await Promise.all([loadJob(), onLayersChanged()])
                if (activeSlug) await loadFeatures(activeSlug, featureFilter, featureQuery)
              }}
            >
              <RefreshCw className="h-3.5 w-3.5 mr-1" />
              Osvježi
            </Button>
            {job?.running ? (
              <Button
                size="sm"
                variant="outline"
                className="rounded-full border-2 border-red-300 text-red-700 bg-red-50/70 font-bold text-xs"
                onClick={() => triggerLayerGeocode("stop")}
              >
                <Square className="h-3.5 w-3.5 mr-1" />
                Zaustavi
              </Button>
            ) : (
              <Button
                size="sm"
                disabled={totalMissing === 0}
                className="rounded-full bg-[#1E3A5F] hover:bg-[#162C49] text-white border border-[#D97706] font-bold text-xs"
                onClick={() => triggerLayerGeocode("start", "all")}
              >
                <Play className="h-3.5 w-3.5 mr-1 text-[#CEA369]" />
                Geokodiraj sve slojeve ({totalMissing})
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Kartice svih 8 slojeva */}
      <div className="grid md:grid-cols-2 gap-4">
        {layers.map((l) => {
          const isActive = activeSlug === l.slug
          const isRunningThis = Boolean(job?.running && job.currentLayerSlug === l.slug)
          return (
            <Card
              key={l.slug}
              className={`bg-white transition-all ${
                isActive ? "border-2 border-[#1E3A5F] ring-2 ring-[#CEA369]/30 shadow-md" : "border-border"
              }`}
            >
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className="h-4 w-4 rounded-full mt-1 shrink-0 border border-black/20"
                      style={{ backgroundColor: l.color_hex }}
                    />
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-[#1B2B36] flex flex-wrap items-center gap-1.5">
                        <span>{l.label_hr}</span>
                        {isRunningThis && (
                          <Badge className="bg-sky-100 text-sky-900 text-[10px]">
                            <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                            Geokodiranje…
                          </Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground font-mono">{l.slug}</div>
                      <div className="text-xs mt-1 flex flex-wrap gap-x-2 gap-y-0.5">
                        <span>Ukupno: <strong>{l.feature_count}</strong></span>
                        <span>• Pinova: <strong className="text-emerald-700">{l.coords_count}</strong></span>
                        <span>
                          • Bez koordinata:{" "}
                          <strong className={l.needs_geocoding > 0 ? "text-amber-700" : "text-muted-foreground"}>
                            {l.needs_geocoding}
                          </strong>
                        </span>
                        {l.unmappable_generic_items?.length > 0 && (
                          <span className="text-muted-foreground">
                            • Generičke: {l.unmappable_generic_items.length}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60">
                  <Button
                    size="sm"
                    variant={isActive ? "default" : "outline"}
                    className={`rounded-full h-8 text-xs font-semibold ${
                      isActive ? "bg-[#1B2B36] text-white border border-[#CEA369]" : "border-[#1E3A5F]/30 bg-white"
                    }`}
                    onClick={() => openFeaturesForLayer(l)}
                  >
                    <MapPin className="h-3.5 w-3.5 mr-1 text-[#CEA369]" />
                    Mjesta / Ručni pin
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={Boolean(job?.running) || l.needs_geocoding <= 0}
                    className="rounded-full h-8 text-xs border-[#0288D1]/40 text-[#1E3A5F] bg-white"
                    onClick={() => triggerLayerGeocode("start", l.slug)}
                  >
                    <Globe className="h-3.5 w-3.5 mr-1 text-[#0288D1]" />
                    Geokodiraj sloj
                  </Button>

                  <Link href="/admin/karta/uvoz" className="ml-auto">
                    <Button size="sm" variant="outline" className="rounded-full h-8 text-xs bg-white">
                      <Upload className="h-3 w-3 mr-1" />
                      Osvježi KMZ
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {/* Tablica točaka odabranog sloja za pregled i ručno označavanje */}
      {activeSlug && (
        <Card className="bg-white overflow-hidden border-2 border-[#1E3A5F]/25">
          <CardHeader className="p-4 bg-[#FBF9F6] border-b border-border flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div>
              <CardTitle className="font-serif text-base text-[#1B2B36] flex items-center gap-2">
                <Layers className="h-4 w-4 text-[#CEA369]" />
                Mjesta sloja: {activeLayerObj?.label_hr || activeSlug}
              </CardTitle>
              {featureCounts && (
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Ukupno {featureCounts.total} • S koordinatama {featureCounts.withCoords} • Za geokodiranje/pin{" "}
                  <strong>{featureCounts.missing}</strong> • Generičke bez pina {featureCounts.unmappable}
                </p>
              )}
            </div>
            <Button
              size="sm"
              variant="outline"
              className="rounded-full bg-white text-xs self-start lg:self-auto"
              onClick={() => setActiveSlug(null)}
            >
              <X className="h-3.5 w-3.5 mr-1" />
              Sakrij popis
            </Button>
          </CardHeader>

          <div className="p-4 border-b border-border/70 flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px] max-w-sm">
              <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={featureQuery}
                onChange={(e) => setFeatureQuery(e.target.value)}
                placeholder="Pretraži mjesto u sloju..."
                className="pl-8 h-9 text-xs"
              />
            </div>

            <select
              value={featureFilter}
              onChange={(e) => setFeatureFilter(e.target.value as any)}
              className="h-9 rounded-md border border-input bg-white px-3 text-xs font-semibold text-[#1B2B36]"
            >
              <option value="missing">Bez koordinata ({featureCounts?.missing ?? 0})</option>
              <option value="all">Sve točke ({featureCounts?.total ?? 0})</option>
              <option value="with_coords">S koordinatama ({featureCounts?.withCoords ?? 0})</option>
              <option value="unmappable">Generičke bez pina ({featureCounts?.unmappable ?? 0})</option>
            </select>

            <span className="text-xs text-muted-foreground ml-auto">
              Prikazano: <strong className="text-foreground">{features.length}</strong>
            </span>
          </div>

          <div className="overflow-x-auto">
            {loadingFeatures ? (
              <div className="p-10 text-center text-xs text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin inline mr-2 text-[#CEA369]" />
                Učitavanje mjesta sloja…
              </div>
            ) : pageFeatures.length === 0 ? (
              <div className="p-8 text-center text-xs text-muted-foreground">
                Nema stavki za odabrani filter.
              </div>
            ) : (
              <table className="w-full text-xs text-left">
                <thead className="bg-[#1B2B36] text-[#F2EFE9]">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Naziv mjesta</th>
                    <th className="px-3 py-2">Država</th>
                    <th className="px-3 py-2">Status / Koordinate</th>
                    <th className="px-3 py-2">FamilySearch</th>
                    <th className="px-3 py-2 text-right">Radnja</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {pageFeatures.map((it) => (
                    <tr key={it.index} className="hover:bg-[#FBF9F6]">
                      <td className="px-3 py-2 font-mono text-[11px] text-muted-foreground">{it.index + 1}</td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#1B2B36]">{it.name}</div>
                        {it.geocode_query && it.geocode_query !== it.name && (
                          <div className="text-[10px] text-muted-foreground">Upit: {it.geocode_query}</div>
                        )}
                      </td>
                      <td className="px-3 py-2">{it.country || "—"}</td>
                      <td className="px-3 py-2">
                        {it.latitude !== null && it.longitude !== null ? (
                          <div className="space-y-0.5">
                            <Badge className="bg-emerald-100 text-emerald-800 text-[10px]">
                              <CheckCircle2 className="h-3 w-3 mr-1" />
                              {it.geocode_status}
                            </Badge>
                            <div className="font-mono text-[10px] text-muted-foreground">
                              {it.latitude.toFixed(5)}, {it.longitude.toFixed(5)}
                            </div>
                          </div>
                        ) : it.is_unmappable ? (
                          <Badge variant="outline" className="bg-slate-100 text-slate-700 text-[10px]">
                            Generička (bez pina)
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className={
                              it.geocode_status === "NOT_FOUND"
                                ? "bg-red-50 text-red-700 border-red-300 text-[10px]"
                                : "bg-amber-50 text-amber-800 border-amber-300 text-[10px]"
                            }
                          >
                            {it.geocode_status === "NOT_FOUND" ? "Nije pronađeno" : "Čeka geokodiranje"}
                          </Badge>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {it.familysearch_url ? (
                          <a
                            href={it.familysearch_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[#1F77C5] hover:underline text-[11px]"
                          >
                            Otvori <ExternalLink className="h-3 w-3" />
                          </a>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 rounded-full text-[11px] border-[#CEA369] bg-white font-semibold"
                          onClick={() => openPinModal(activeSlug, it)}
                        >
                          <MapPin className="h-3 w-3 mr-1 text-[#0288D1]" />
                          {it.latitude !== null ? "Pomakni pin" : "Označi na karti"}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {totalPages > 1 && (
            <div className="p-3 bg-[#FBF9F6] border-t border-border flex items-center justify-between text-xs">
              <span className="text-muted-foreground">
                Stranica <strong>{page}</strong> / {totalPages}
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 rounded-full text-xs bg-white"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Prethodna
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 rounded-full text-xs bg-white"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Sljedeća
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Modal za ručno označavanje mjesta (Pin Picker) */}
      <Dialog open={Boolean(editFeature)} onOpenChange={(o) => !o && setEditFeature(null)}>
        <DialogContent className="max-w-2xl p-0 overflow-hidden gap-0">
          <DialogHeader className="p-5 bg-[#1B2B36] text-white border-b-2 border-[#CEA369]">
            <DialogTitle className="font-serif text-white flex flex-wrap items-center gap-2">
              <MapPin className="h-5 w-5 text-[#CEA369]" />
              <span>Ručno označavanje mjesta</span>
            </DialogTitle>
            {editFeature && (
              <p className="text-xs text-white/80 mt-1">
                Sloj: <strong>{editFeature.layerLabel}</strong> • {editFeature.item.name}
              </p>
            )}
          </DialogHeader>

          {editFeature && (
            <>
              <div className="p-5 space-y-4 max-h-[72vh] overflow-y-auto">
                <div className="rounded-xl bg-[#FBF9F6] border border-border p-3 text-xs flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-[#1B2B36]">{editFeature.item.name}</div>
                    <div className="text-muted-foreground">
                      Država: {editFeature.item.country || "—"} • Trenutni status: {editFeature.item.geocode_status}
                    </div>
                  </div>
                  {editFeature.item.familysearch_url && (
                    <a
                      href={editFeature.item.familysearch_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#1F77C5] font-semibold hover:underline"
                    >
                      FamilySearch <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Upit za pretragu na karti (gumb „Pronađi na karti”)</Label>
                  <Input
                    value={editFeature.searchQuery}
                    onChange={(e) => setEditFeature({ ...editFeature, searchQuery: e.target.value })}
                    placeholder="npr. Batina, Hrvatska"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Latitude (širina)</Label>
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={editFeature.latInput}
                      onChange={(e) => {
                        const v = e.target.value
                        const num = v.trim() === "" ? null : Number(v.replace(",", "."))
                        setEditFeature({
                          ...editFeature,
                          latInput: v,
                          lat: num !== null && Number.isFinite(num) ? num : null,
                        })
                      }}
                      placeholder="npr. 45.8150"
                      className="font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Longitude (dužina)</Label>
                    <Input
                      type="text"
                      inputMode="decimal"
                      value={editFeature.lngInput}
                      onChange={(e) => {
                        const v = e.target.value
                        const num = v.trim() === "" ? null : Number(v.replace(",", "."))
                        setEditFeature({
                          ...editFeature,
                          lngInput: v,
                          lng: num !== null && Number.isFinite(num) ? num : null,
                        })
                      }}
                      placeholder="npr. 15.9819"
                      className="font-mono text-xs"
                    />
                  </div>
                </div>

                <MiniPinPickerMap
                  latitude={editFeature.lat}
                  longitude={editFeature.lng}
                  searchQuery={editFeature.searchQuery}
                  height={280}
                  onChange={(lat, lng) =>
                    setEditFeature((prev) =>
                      prev
                        ? {
                            ...prev,
                            lat,
                            lng,
                            latInput: lat !== null ? String(lat) : "",
                            lngInput: lng !== null ? String(lng) : "",
                          }
                        : null
                    )
                  }
                />
              </div>

              <ModalActionFooter
                right={
                  <>
                    <CloseActionButton label="Zatvori prozor" onClick={() => setEditFeature(null)} />
                    <SaveActionButton
                      label={savingPin ? "Spremanje…" : "Spremi pin"}
                      disabled={savingPin}
                      onClick={savePin}
                    />
                  </>
                }
              />
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
