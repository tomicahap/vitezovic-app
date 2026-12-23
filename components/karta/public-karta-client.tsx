"use client"

import React, { useCallback, useEffect, useMemo, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Compass,
  ExternalLink,
  Filter,
  GitBranch,
  Globe,
  Layers,
  Loader2,
  Mail,
  Map as MapIcon,
  MapPin,
  PencilLine,
  PlusCircle,
  RotateCcw,
  ShieldCheck,
  Table as TableIcon,
  UserCheck,
  X,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatIsoDateToDMY } from "@/lib/karta/normalize"
import { trackAnalyticsEvent } from "@/lib/analytics/client"
import type { PublicKartaStats, PublicLayerDto, PublicMapEntryDto } from "@/lib/karta/public-dto"
import { ContactRequestModal } from "./contact-request-modal"

const LeafletMapCanvas = dynamic(() => import("./leaflet-map-canvas"), {
  ssr: false,
  loading: () => (
    <div className="w-full h-full min-h-[480px] rounded-2xl border border-border bg-slate-100 flex items-center justify-center text-sm text-muted-foreground">
      <Loader2 className="h-5 w-5 mr-2 animate-spin" />
      Učitavanje karte…
    </div>
  ),
})

interface PublicApiPayload {
  entries: PublicMapEntryDto[]
  allEntriesCount: number
  layers: PublicLayerDto[]
  stats: PublicKartaStats
  filterOptions: {
    countries: string[]
    religions: string[]
    sources: string[]
    irCodes: string[]
  }
  turnstileSiteKey: string | null
}

interface PublicKartaClientProps {
  initialIr?: string | null
}

export function PublicKartaClient({ initialIr }: PublicKartaClientProps) {
  const [data, setData] = useState<PublicApiPayload | null>(null)
  const [allEntries, setAllEntries] = useState<PublicMapEntryDto[]>([])
  const [loading, setLoading] = useState(true)
  const [viewMode, setViewMode] = useState<"map" | "table">("map")
  const [baseMap, setBaseMap] = useState<"osm" | "positron">("osm")

  // Filteri
  const [fSurname, setFSurname] = useState("")
  const [fIr, setFIr] = useState(initialIr ? initialIr.toUpperCase() : "")
  const [fCountry, setFCountry] = useState("")
  const [fPlace, setFPlace] = useState("")
  const [fParish, setFParish] = useState("")
  const [fReligion, setFReligion] = useState("")
  const [fSource, setFSource] = useState("")

  // Fokus na jednog istraživača (?ir=IR-xxxx ili klik)
  const [selectedIr, setSelectedIr] = useState<string | null>(
    initialIr ? initialIr.toUpperCase() : null
  )
  const [showOnlySelectedIr, setShowOnlySelectedIr] = useState(false)

  // Slojevi
  const [primaryLayerVisible, setPrimaryLayerVisible] = useState(true)
  const [visibleLayerSlugs, setVisibleLayerSlugs] = useState<Record<string, boolean>>({})
  const [layersOpen, setLayersOpen] = useState(true)
  const [statsOpen, setStatsOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(true)

  // Okidači kamere karte
  const [worldViewTrigger, setWorldViewTrigger] = useState(0)
  const [croatiaViewTrigger, setCroatiaViewTrigger] = useState(0)

  // Bočni panel s upisima odabranog mjesta
  const [selectedPlaceEntries, setSelectedPlaceEntries] = useState<PublicMapEntryDto[]>([])
  const [selectedPlaceLabel, setSelectedPlaceLabel] = useState<string>("")

  // Modal za zahtjev za kontakt
  const [contactOpen, setContactOpen] = useState(false)
  const [contactTarget, setContactTarget] = useState<{
    irCode: string
    entryId: number | null
    placeName: string | null
  } | null>(null)

  const fetchAllOnce = useCallback(async () => {
    try {
      const res = await fetch("/api/karta/public", { cache: "no-store" })
      if (!res.ok) return
      const payload = (await res.json()) as PublicApiPayload
      setAllEntries(payload.entries)
      setData(payload)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchAllOnce()
  }, [fetchAllOnce])

  const fetchFiltered = useCallback(async () => {
    const sp = new URLSearchParams()
    if (fSurname.trim()) sp.set("surname", fSurname.trim())
    if (fIr.trim()) sp.set("ir", fIr.trim())
    if (fCountry) sp.set("country", fCountry)
    if (fPlace.trim()) sp.set("place", fPlace.trim())
    if (fParish.trim()) sp.set("parish", fParish.trim())
    if (fReligion) sp.set("religion", fReligion)
    if (fSource) sp.set("source", fSource)

    const res = await fetch(`/api/karta/public?${sp.toString()}`, { cache: "no-store" })
    if (res.ok) {
      const payload = (await res.json()) as PublicApiPayload
      setData(payload)
    }
  }, [fSurname, fIr, fCountry, fPlace, fParish, fReligion, fSource])

  useEffect(() => {
    if (loading) return
    const timer = setTimeout(() => {
      fetchFiltered()
    }, 220)
    return () => clearTimeout(timer)
  }, [fSurname, fIr, fCountry, fPlace, fParish, fReligion, fSource, fetchFiltered, loading])

  const resetFilters = () => {
    setFSurname("")
    setFIr("")
    setFCountry("")
    setFPlace("")
    setFParish("")
    setFReligion("")
    setFSource("")
    setSelectedIr(null)
    setShowOnlySelectedIr(false)
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href)
      url.searchParams.delete("ir")
      window.history.replaceState({}, "", url.toString())
    }
  }

  const focusOnIr = (irCode: string) => {
    const upper = irCode.toUpperCase()
    setSelectedIr(upper)
    setFIr(upper)
    setViewMode("map")
    trackAnalyticsEvent("karta_istrazivanja", "ir_focus", upper)
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href)
      url.searchParams.set("ir", upper)
      window.history.replaceState({}, "", url.toString())
    }
  }

  const clearSelectedIr = () => {
    setSelectedIr(null)
    setShowOnlySelectedIr(false)
    setFIr("")
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href)
      url.searchParams.delete("ir")
      window.history.replaceState({}, "", url.toString())
    }
  }

  const openContactModal = (irCode: string, entryId?: number | null, placeName?: string | null) => {
    const isDeceased = allEntries.some(
      (e) => e.ir_code.toUpperCase() === irCode.toUpperCase() && e.is_deceased
    )
    if (isDeceased) return
    trackAnalyticsEvent("karta_istrazivanja", "contact_modal_open", irCode)
    setContactTarget({
      irCode,
      entryId: entryId ?? null,
      placeName: placeName ?? null,
    })
    setContactOpen(true)
  }

  // Sažetak odabranog IR-
  const selectedIrSummary = useMemo(() => {
    if (!selectedIr) return null
    const list = allEntries.filter((e) => e.ir_code.toUpperCase() === selectedIr.toUpperCase())
    if (list.length === 0) return null
    const countries = Array.from(new Set(list.map((e) => e.country)))
    const surnames = Array.from(
      new Set(list.flatMap((e) => e.surnames_tokens.map((t) => t.display)))
    )
    return {
      irCode: selectedIr.toUpperCase(),
      count: list.length,
      withCoords: list.filter((e) => e.latitude !== null && e.longitude !== null).length,
      countries,
      startYear: list[0].start_year,
      surnamesPreview: surnames.slice(0, 12),
      totalSurnames: surnames.length,
      isDeceased: list.some((e) => e.is_deceased),
    }
  }, [selectedIr, allEntries])

  const entries = data?.entries || []
  const layers = data?.layers || []
  const stats = data?.stats

  return (
    <div className="min-h-screen bg-[#F2EFE9] text-[#1B2B36] flex flex-col">
      {/* Zaglavlje */}
      <header className="bg-[#1B2B36] text-[#F2EFE9] border-b-4 border-[#CEA369]">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="h-11 w-11 rounded-full bg-[#CEA369]/20 border-2 border-[#CEA369] flex items-center justify-center shrink-0">
              <MapIcon className="h-5 w-5 text-[#CEA369]" />
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-[0.18em] text-[#F3D19C] font-semibold">
                Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”
              </p>
              <h1 className="font-serif text-xl sm:text-2xl font-bold text-white leading-tight">
                Karta rodoslovnih istraživanja
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link href="/karta/prijava">
              <Button className="min-h-10 rounded-full bg-[#D97706] hover:bg-[#B45309] text-white font-bold px-4 border border-[#F3D19C]/50">
                <PlusCircle className="h-4 w-4 mr-1.5" />
                Prijavi svoje istraživanje
              </Button>
            </Link>
            <Link href="/karta/izmjena">
              <Button
                variant="outline"
                className="min-h-10 rounded-full bg-white/10 hover:bg-white/20 text-white border-white/40 font-semibold px-4"
              >
                <PencilLine className="h-4 w-4 mr-1.5" />
                Ažuriraj moje podatke
              </Button>
            </Link>
            <Link href="/treelab">
              <Button
                variant="outline"
                className="min-h-10 rounded-full bg-white/10 hover:bg-white/20 text-white border-white/40 font-semibold px-4"
              >
                <GitBranch className="h-4 w-4 mr-1.5" />
                TreeLab
              </Button>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-[1440px] px-4 sm:px-6 py-5 space-y-4">
        {/* Traka sažetka kada je odabran jedan IR- istraživač */}
        {selectedIr && (
          <div className="rounded-2xl border-2 border-[#D97706] bg-[#FEFCE8] px-4 py-3 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="bg-[#1E3A5F] text-white border border-[#D97706] font-mono text-xs px-2.5 py-0.5">
                  <UserCheck className="h-3.5 w-3.5 mr-1 text-[#F3D19C]" />
                  Fokus: {selectedIr}
                </Badge>
                {selectedIrSummary ? (
                  <>
                    <span className="text-sm font-bold text-[#1B2B36]">
                      {selectedIrSummary.count} {selectedIrSummary.count === 1 ? "mjesto" : "mjesta"}
                      <span className="font-normal text-muted-foreground">
                        {" "}({selectedIrSummary.withCoords} na karti)
                      </span>
                    </span>
                    <span className="text-xs text-[#7C2D12] font-semibold">
                      • {selectedIrSummary.countries.join(", ")}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      • Istražuje od {selectedIrSummary.startYear}.
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">Nema javnih upisa za ovu oznaku.</span>
                )}
              </div>
              {selectedIrSummary && selectedIrSummary.surnamesPreview.length > 0 && (
                <p className="text-xs text-[#1F2937]">
                  <span className="font-semibold">Prezimena:</span>{" "}
                  {selectedIrSummary.surnamesPreview.join(", ")}
                  {selectedIrSummary.totalSurnames > selectedIrSummary.surnamesPreview.length
                    ? ` (+${selectedIrSummary.totalSurnames - selectedIrSummary.surnamesPreview.length})`
                    : ""}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1B2B36] bg-white border border-amber-300 rounded-full px-3 py-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showOnlySelectedIr}
                  onChange={(e) => setShowOnlySelectedIr(e.target.checked)}
                  className="accent-[#1E3A5F]"
                />
                Prikaži samo odabranog
              </label>
              {selectedIrSummary?.isDeceased ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-200 border border-slate-400 text-slate-800 px-3 py-1.5 text-xs font-semibold">
                  † Istraživač preminuo — kontakt nije moguć
                </span>
              ) : (
                <Button
                  size="sm"
                  onClick={() => openContactModal(selectedIr, null, null)}
                  className="rounded-full bg-[#1E3A5F] hover:bg-[#162C49] text-white border border-[#D97706] font-semibold"
                >
                  <Mail className="h-3.5 w-3.5 mr-1.5" />
                  Zatraži kontakt
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={clearSelectedIr}
                className="rounded-full bg-white border-2 border-slate-300 text-slate-800 hover:bg-slate-100 font-semibold"
              >
                <X className="h-3.5 w-3.5 mr-1" />
                Poništi odabir
              </Button>
            </div>
          </div>
        )}

        {/* Filter traka + kontrole prikaza */}
        <Card className="border-border bg-white shadow-sm">
          <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b border-border/70">
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              className="inline-flex items-center gap-2 text-sm font-bold text-[#1B2B36]"
            >
              <Filter className="h-4 w-4 text-[#CEA369]" />
              Pretraga i filteri
              <Badge variant="outline" className="font-mono text-[11px] bg-[#FBF9F6]">
                {entries.length} / {data?.allEntriesCount ?? 0} upisa
              </Badge>
              {filtersOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-full bg-[#ECE9E3] p-1 border border-[#1E3A5F]/15">
                <button
                  type="button"
                  onClick={() => setViewMode("map")}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold transition-all ${
                    viewMode === "map"
                      ? "bg-[#1E3A5F] text-white border border-[#CEA369]"
                      : "text-[#1E3A5F] hover:bg-white/70"
                  }`}
                >
                  <MapIcon className="h-3.5 w-3.5" />
                  Karta
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-bold transition-all ${
                    viewMode === "table"
                      ? "bg-[#1E3A5F] text-white border border-[#CEA369]"
                      : "text-[#1E3A5F] hover:bg-white/70"
                  }`}
                >
                  <TableIcon className="h-3.5 w-3.5" />
                  Tablica
                </button>
              </div>

              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setCroatiaViewTrigger((c) => c + 1)}
                className="rounded-full text-xs bg-white border-slate-300"
              >
                <Compass className="h-3.5 w-3.5 mr-1" />
                Hrvatska
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setWorldViewTrigger((c) => c + 1)}
                className="rounded-full text-xs bg-white border-slate-300"
              >
                <Globe className="h-3.5 w-3.5 mr-1" />
                Prikaži sve (cijeli svijet)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setBaseMap((m) => (m === "osm" ? "positron" : "osm"))}
                className="rounded-full text-xs bg-white border-slate-300"
              >
                Podloga: {baseMap === "osm" ? "OSM" : "Svijetla"}
              </Button>
            </div>
          </div>

          {filtersOpen && (
            <CardContent className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold uppercase text-muted-foreground">
                    Prezime (bez dijakritike)
                  </Label>
                  <Input
                    value={fSurname}
                    onChange={(e) => setFSurname(e.target.value)}
                    placeholder="npr. sikic, kovac, baxa…"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold uppercase text-muted-foreground">
                    Oznaka istraživača (IR-)
                  </Label>
                  <div className="flex gap-1.5">
                    <Input
                      value={fIr}
                      onChange={(e) => setFIr(e.target.value)}
                      placeholder="npr. IR-0006"
                      className="font-mono uppercase"
                    />
                    {fIr.trim() && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => focusOnIr(fIr.trim())}
                        title="Fokusiraj na ovog istraživača"
                        className="shrink-0"
                      >
                        Fokus
                      </Button>
                    )}
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold uppercase text-muted-foreground">
                    Država
                  </Label>
                  <select
                    value={fCountry}
                    onChange={(e) => setFCountry(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="">Sve države</option>
                    {data?.filterOptions.countries.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold uppercase text-muted-foreground">
                    Mjesto
                  </Label>
                  <Input
                    value={fPlace}
                    onChange={(e) => setFPlace(e.target.value)}
                    placeholder="npr. Fužine, Split…"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold uppercase text-muted-foreground">
                    Župa
                  </Label>
                  <Input
                    value={fParish}
                    onChange={(e) => setFParish(e.target.value)}
                    placeholder="npr. Lindar, Gaj…"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold uppercase text-muted-foreground">
                    Vjera
                  </Label>
                  <select
                    value={fReligion}
                    onChange={(e) => setFReligion(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="">Sve vjere</option>
                    {data?.filterOptions.religions.map((r) => (
                      <option key={r} value={r}>{r}</option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] font-bold uppercase text-muted-foreground">
                    Izvor podataka
                  </Label>
                  <select
                    value={fSource}
                    onChange={(e) => setFSource(e.target.value)}
                    className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="">Svi izvori</option>
                    {data?.filterOptions.sources.map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={resetFilters}
                    className="w-full h-9 rounded-md border-slate-300 text-xs font-semibold"
                  >
                    <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                    Očisti sve filtere
                  </Button>
                </div>
              </div>
            </CardContent>
          )}
        </Card>

        {/* Glavni prikaz: Karta + Slojevi / Detalji mjesta ili Tablica */}
        {viewMode === "map" ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-9 h-[620px] relative">
              {loading ? (
                <div className="w-full h-full rounded-2xl border border-border bg-white flex items-center justify-center text-muted-foreground">
                  <Loader2 className="h-6 w-6 mr-2 animate-spin" />
                  Učitavanje podataka karte…
                </div>
              ) : (
                <LeafletMapCanvas
                  entries={entries}
                  allEntries={allEntries}
                  layers={layers}
                  visibleLayerSlugs={visibleLayerSlugs}
                  primaryLayerVisible={primaryLayerVisible}
                  baseMap={baseMap}
                  selectedIr={selectedIr}
                  showOnlySelectedIr={showOnlySelectedIr}
                  worldViewTrigger={worldViewTrigger}
                  croatiaViewTrigger={croatiaViewTrigger}
                  onSelectPlaceEntries={(group, label) => {
                    setSelectedPlaceEntries(group)
                    setSelectedPlaceLabel(label)
                  }}
                />
              )}
            </div>

            <div className="lg:col-span-3 space-y-4">
              {/* Odabrano mjesto / kartice s točnim redoslijedom 9 javnih polja */}
              {selectedPlaceEntries.length > 0 && (
                <Card className="border-2 border-[#CEA369] bg-white shadow-md max-h-[420px] flex flex-col">
                  <CardHeader className="p-3.5 border-b border-border flex flex-row items-center justify-between space-y-0 bg-[#FBF9F6] rounded-t-xl">
                    <div className="min-w-0">
                      <CardTitle className="font-serif text-sm font-bold text-[#1B2B36] truncate">
                        {selectedPlaceLabel}
                      </CardTitle>
                      <p className="text-[11px] text-muted-foreground">
                        {selectedPlaceEntries.length}{" "}
                        {selectedPlaceEntries.length === 1 ? "istraživanje" : "istraživanja"} na ovoj lokaciji
                      </p>
                    </div>
                    <Button
                      size="icon"
                      variant="outline"
                      className="h-7 w-7 shrink-0"
                      onClick={() => setSelectedPlaceEntries([])}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </CardHeader>
                  <CardContent className="p-3 space-y-3 overflow-y-auto">
                    {selectedPlaceEntries.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-xl border border-border bg-[#FBF9F6]/70 p-3 space-y-1.5 text-xs"
                      >
                        {/* TOČAN REDOSLIJED 9 JAVNIH POLJA */}
                        <div><span className="font-bold text-[#1B2B36]">Mjesto:</span> {item.place_name}</div>
                        <div>
                          <span className="font-bold text-[#1B2B36]">Oznaka istraživača:</span>{" "}
                          <span className="font-mono font-bold text-[#1E3A5F]">{item.ir_code}</span>
                        </div>
                        <div><span className="font-bold text-[#1B2B36]">Datum upisa:</span> {formatIsoDateToDMY(item.entry_date)}</div>
                        <div><span className="font-bold text-[#1B2B36]">Od kada se bavite rodoslovljem?:</span> {item.start_year}.</div>
                        <div><span className="font-bold text-[#1B2B36]">Država:</span> {item.country}</div>
                        <div><span className="font-bold text-[#1B2B36]">Župa:</span> {item.parish || "—"}</div>
                        <div><span className="font-bold text-[#1B2B36]">Vjera:</span> {item.religions.join(", ") || "—"}</div>
                        <div><span className="font-bold text-[#1B2B36]">Prezimena:</span> {item.surnames_raw || "—"}</div>
                        <div>
                          <span className="font-bold text-[#1B2B36]">Izvori podataka:</span>
                          {item.sources.length > 0 ? (
                            <ul className="list-disc list-inside mt-0.5 space-y-0.5 text-muted-foreground">
                              {item.sources.map((src) => (
                                <li key={src}>{src}</li>
                              ))}
                            </ul>
                          ) : (
                            <span> —</span>
                          )}
                        </div>

                        <div className="pt-2 flex flex-col gap-1.5 border-t border-border/60">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => focusOnIr(item.ir_code)}
                            className="w-full h-8 text-[11px] rounded-full border-[#1E3A5F]/40 bg-white font-semibold"
                          >
                            <MapPin className="h-3.5 w-3.5 mr-1 text-[#D97706]" />
                            Prikaži sva istraživanja ovog istraživača
                          </Button>
                          {item.is_deceased ? (
                            <div className="w-full py-1.5 px-3 rounded-full bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-semibold text-center">
                              † Istraživač preminuo — kontakt nije moguć
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() => openContactModal(item.ir_code, item.id, item.place_name)}
                              className="w-full h-8 text-[11px] rounded-full bg-[#1E3A5F] hover:bg-[#162C49] text-white border border-[#D97706] font-semibold"
                            >
                              <Mail className="h-3.5 w-3.5 mr-1" />
                              Zatraži kontakt
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}

              {/* Legenda i prekidači 9 slojeva */}
              <Card className="border-border bg-white shadow-sm">
                <button
                  type="button"
                  onClick={() => setLayersOpen((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between text-sm font-bold text-[#1B2B36] border-b border-border/60"
                >
                  <span className="inline-flex items-center gap-2">
                    <Layers className="h-4 w-4 text-[#CEA369]" />
                    Slojevi karte (9)
                  </span>
                  {layersOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </button>
                {layersOpen && (
                  <CardContent className="p-3 space-y-2.5 text-xs">
                    {/* Glavni sloj (zadano uključen) */}
                    <label className="flex items-start gap-2.5 p-2 rounded-lg border border-sky-200 bg-sky-50/70 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={primaryLayerVisible}
                        onChange={(e) => setPrimaryLayerVisible(e.target.checked)}
                        className="mt-0.5 accent-[#0288D1]"
                      />
                      <img src="/api/karta/icons/icon-9.png" alt="" className="h-4 w-4 mt-0.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-[#1B2B36]">Mjesta rodoslovnih istraživanja</div>
                        <div className="text-[11px] text-muted-foreground">
                          {entries.filter((e) => e.latitude !== null && e.longitude !== null).length} pinova na karti (od {entries.length} filtriranih)
                        </div>
                      </div>
                    </label>

                    <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground pt-1 px-1">
                      FamilySearch matične knjige (cc=2040054)
                    </div>

                    {layers.map((layer) => {
                      const checked = Boolean(visibleLayerSlugs[layer.slug])
                      return (
                        <div key={layer.slug} className="rounded-lg border border-border/70 p-2 space-y-1.5">
                          <label className="flex items-start gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) =>
                                setVisibleLayerSlugs((prev) => ({
                                  ...prev,
                                  [layer.slug]: e.target.checked,
                                }))
                              }
                              className="mt-0.5 accent-[#1E3A5F]"
                            />
                            <span
                              className="h-3 w-3 rounded-full mt-0.5 shrink-0 border border-black/15"
                              style={{ backgroundColor: layer.color_hex }}
                            />
                            {layer.icon_url && (
                              <img src={layer.icon_url} alt="" className="h-4 w-4 mt-0.5 shrink-0" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-[#1B2B36] leading-tight">
                                {layer.label_hr}
                              </div>
                              <div className="text-[10px] text-muted-foreground">
                                {layer.coords_count} / {layer.feature_count} na karti
                              </div>
                            </div>
                          </label>

                          {/* 4 generičke stavke bez pina */}
                          {layer.unmappable_generic_items.length > 0 && (
                            <div className="ml-5 pl-2 border-l-2 border-amber-300 space-y-1">
                              <p className="text-[10px] font-semibold text-amber-800">
                                Općenite zbirke bez fiksnog pina:
                              </p>
                              {layer.unmappable_generic_items.map((u) => (
                                <a
                                  key={u.name}
                                  href={u.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="flex items-center gap-1 text-[10px] text-[#1F77C5] hover:underline"
                                >
                                  <span className="truncate">{u.name}</span>
                                  <ExternalLink className="h-2.5 w-2.5 shrink-0" />
                                </a>
                              ))}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </CardContent>
                )}
              </Card>
            </div>
          </div>
        ) : (
          /* Javna tablica s istim filtriranim rezultatima (bez osobnih podataka) */
          <Card className="border-border bg-white shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#1B2B36] text-[#F2EFE9]">
                  <tr>
                    <th className="px-3 py-2.5">Mjesto</th>
                    <th className="px-3 py-2.5">Oznaka</th>
                    <th className="px-3 py-2.5">Datum upisa</th>
                    <th className="px-3 py-2.5">Od god.</th>
                    <th className="px-3 py-2.5">Država</th>
                    <th className="px-3 py-2.5">Župa</th>
                    <th className="px-3 py-2.5">Vjera</th>
                    <th className="px-3 py-2.5">Prezimena</th>
                    <th className="px-3 py-2.5">Izvori</th>
                    <th className="px-3 py-2.5 text-right">Radnje</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {entries.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-4 py-8 text-center text-muted-foreground">
                        Nema upisa za zadane filtere.
                      </td>
                    </tr>
                  ) : (
                    entries.map((item) => (
                      <tr key={item.id} className="hover:bg-[#FBF9F6]">
                        <td className="px-3 py-2 font-semibold text-[#1B2B36]">{item.place_name}</td>
                        <td className="px-3 py-2 font-mono font-bold text-[#1E3A5F]">
                          <button
                            type="button"
                            onClick={() => focusOnIr(item.ir_code)}
                            className="hover:underline"
                          >
                            {item.ir_code}
                          </button>
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatIsoDateToDMY(item.entry_date)}</td>
                        <td className="px-3 py-2">{item.start_year}.</td>
                        <td className="px-3 py-2">{item.country}</td>
                        <td className="px-3 py-2">{item.parish || "—"}</td>
                        <td className="px-3 py-2">{item.religions.join(", ") || "—"}</td>
                        <td className="px-3 py-2 max-w-[260px]">{item.surnames_raw || "—"}</td>
                        <td className="px-3 py-2 max-w-[200px]">{item.sources.join(", ") || "—"}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {item.is_deceased ? (
                            <span className="inline-flex items-center rounded-full bg-slate-100 border border-slate-300 text-slate-700 px-2.5 py-1 text-[11px] font-semibold">
                              † Preminuo
                            </span>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => openContactModal(item.ir_code, item.id, item.place_name)}
                              className="h-7 rounded-full text-[11px] border-[#D97706] text-[#1E3A5F]"
                            >
                              <Mail className="h-3 w-3 mr-1" />
                              Kontakt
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
        )}

        {/* Sklopivi panel javne statistike */}
        {stats && (
          <Card className="border-border bg-white shadow-sm">
            <button
              type="button"
              onClick={() => setStatsOpen((v) => !v)}
              className="w-full px-5 py-3.5 flex items-center justify-between text-sm font-bold text-[#1B2B36]"
            >
              <span className="inline-flex items-center gap-2">
                <BarChart3 className="h-4 w-4 text-[#CEA369]" />
                Javna statistika Karte rodoslovnih istraživanja
                <Badge variant="outline" className="font-mono text-[11px] bg-[#FBF9F6]">
                  {stats.totalResearchers} istraživača • {stats.totalEntries} upisa • {stats.uniquePlaces} mjesta
                </Badge>
              </span>
              {statsOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            {statsOpen && (
              <CardContent className="p-5 pt-2 space-y-6 border-t border-border/60">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="rounded-xl bg-[#FBF9F6] border border-border p-3 text-center">
                    <div className="text-2xl font-serif font-bold text-[#1B2B36]">{stats.totalResearchers}</div>
                    <div className="text-xs text-muted-foreground">Istraživača</div>
                  </div>
                  <div className="rounded-xl bg-[#FBF9F6] border border-border p-3 text-center">
                    <div className="text-2xl font-serif font-bold text-[#1B2B36]">{stats.totalEntries}</div>
                    <div className="text-xs text-muted-foreground">Istraživačkih upisa</div>
                  </div>
                  <div className="rounded-xl bg-[#FBF9F6] border border-border p-3 text-center">
                    <div className="text-2xl font-serif font-bold text-[#1B2B36]">{stats.uniquePlaces}</div>
                    <div className="text-xs text-muted-foreground">Jedinstvenih mjesta</div>
                  </div>
                  <div className="rounded-xl bg-[#FBF9F6] border border-border p-3 text-center">
                    <div className="text-2xl font-serif font-bold text-[#1B2B36]">{stats.uniqueCountries}</div>
                    <div className="text-xs text-muted-foreground">Država</div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
                  <div className="space-y-2">
                    <h4 className="font-bold uppercase tracking-wider text-[#1E3A5F]">Distribucija po državama</h4>
                    {stats.byCountry.map((c) => {
                      const pct = Math.max(2, Math.round((c.count / Math.max(1, stats.totalEntries)) * 100))
                      return (
                        <div key={c.name} className="space-y-0.5">
                          <div className="flex justify-between">
                            <span>{c.name}</span>
                            <span className="font-mono font-bold">{c.count}</span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full bg-[#1E3A5F]" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-bold uppercase tracking-wider text-[#1E3A5F]">Najčešći izvori podataka</h4>
                    {stats.topSources.map((s) => {
                      const max = Math.max(1, stats.topSources[0]?.count || 1)
                      const pct = Math.max(2, Math.round((s.count / max) * 100))
                      return (
                        <div key={s.name} className="space-y-0.5">
                          <div className="flex justify-between">
                            <span>{s.name}</span>
                            <span className="font-mono font-bold">{s.count}</span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full bg-[#CEA369]" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-bold uppercase tracking-wider text-[#1E3A5F]">Najčešća prezimena (Top 20)</h4>
                    <div className="flex flex-wrap gap-1.5">
                      {stats.topSurnames.map((sn) => (
                        <button
                          key={sn.name}
                          type="button"
                          onClick={() => {
                            setFSurname(sn.name)
                            setFiltersOpen(true)
                          }}
                          className="rounded-full border border-[#CEA369]/60 bg-[#FBF9F6] hover:bg-amber-50 px-2.5 py-1 text-[11px] font-medium"
                        >
                          {sn.name} <span className="font-mono text-muted-foreground">({sn.count})</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <h4 className="font-bold uppercase tracking-wider text-[#1E3A5F]">Početak bavljenja rodoslovljem (po desetljeću)</h4>
                    {stats.byDecade.map((d) => {
                      const max = Math.max(1, ...stats.byDecade.map((x) => x.count))
                      const pct = Math.max(2, Math.round((d.count / max) * 100))
                      return (
                        <div key={d.decade} className="space-y-0.5">
                          <div className="flex justify-between">
                            <span>{d.decade}</span>
                            <span className="font-mono font-bold">{d.count}</span>
                          </div>
                          <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full bg-[#0288D1]" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              </CardContent>
            )}
          </Card>
        )}

        {/* Opis karte i ograda odgovornosti */}
        <Card className="border-border bg-[#FBF9F6]">
          <CardContent className="p-5 text-xs sm:text-sm text-[#1F2937] space-y-3 leading-relaxed">
            <div className="flex items-center gap-2 font-serif font-bold text-[#1B2B36]">
              <ShieldCheck className="h-4 w-4 text-[#D97706]" />
              O Karti rodoslovnih istraživanja i zaštiti privatnosti
            </div>
            <p>
              <strong>Karta rodoslovnih istraživanja</strong> okuplja mjesta, župe i prezimena koja istražuju članovi i prijatelji Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”. Radi zaštite osobnih podataka na karti se javno prikazuje isključivo oznaka istraživača (npr. <code>IR-0133</code>) i podaci o samom istraživanju — <strong>ime, prezime, e-mail i telefon nisu javno vidljivi</strong>. Povezivanje s istraživačem ostvaruje se putem gumba <em>„Zatraži kontakt“</em> uz izričito odobrenje samog istraživača.
            </p>
            <p>
              Uključenjem dodatnih slojeva na karti: možete pregledati poveznice na digitalizirane matične knjige na portalu FamilySearch prema vjeroispovijesti i vrsti matice.
            </p>
            <p className="text-xs text-muted-foreground">
              Ograda odgovornosti: HRD „Pavao Ritter Vitezović” ne odgovara za točnost i potpunost podataka koje su unijeli pojedini istraživači niti za sadržaj vanjskih poveznica (OpenStreetMap, FamilySearch).
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Link href="/karta/prijava">
                <Button size="sm" className="rounded-full bg-[#1E3A5F] text-white border border-[#D97706]">
                  <PlusCircle className="h-3.5 w-3.5 mr-1.5" />
                  Upišite svoje istraživanje
                </Button>
              </Link>
              <Link href="/karta/izmjena">
                <Button size="sm" variant="outline" className="rounded-full bg-white border-slate-300">
                  <PencilLine className="h-3.5 w-3.5 mr-1.5" />
                  Ažuriraj moje podatke
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </main>

      <ContactRequestModal
        open={contactOpen}
        onOpenChange={setContactOpen}
        irCode={contactTarget?.irCode || null}
        entryId={contactTarget?.entryId}
        placeName={contactTarget?.placeName}
        turnstileSiteKey={data?.turnstileSiteKey}
      />
    </div>
  )
}
