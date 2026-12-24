"use client"

import React, { useCallback, useEffect, useRef, useState } from "react"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import { Loader2, MapPin, Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cleanCountry, cleanWs, normalizePlaceName } from "@/lib/karta/normalize"

interface MiniPinPickerMapProps {
  latitude: number | null
  longitude: number | null
  searchQuery?: string
  placeName?: string
  country?: string
  autoLocate?: boolean
  placeInvalid?: boolean
  onChange: (lat: number | null, lng: number | null) => void
  height?: number
}

const DEFAULT_CENTER: [number, number] = [45.1, 15.8]

function normQueryKey(q: string): string {
  return cleanWs(q).toLocaleLowerCase("hr-HR")
}

function buildEffectiveQuery(placeName?: string, country?: string, searchQuery?: string): {
  query: string
  placeOnly: string
} {
  if (placeName !== undefined) {
    const cleanPlace = normalizePlaceName(placeName)
    const cleanCountryVal = cleanCountry(country || "")
    if (!cleanPlace) return { query: "", placeOnly: "" }
    const query =
      cleanCountryVal && cleanCountryVal.toLowerCase() !== "ostale zemlje"
        ? `${cleanPlace}, ${cleanCountryVal}`
        : cleanPlace
    return { query, placeOnly: cleanPlace }
  }
  const sq = cleanWs(searchQuery || "")
  return { query: sq, placeOnly: sq }
}

function createPinIcon() {
  return L.divIcon({
    className: "karta-picker-pin",
    html: `<div style="width:26px;height:26px;border-radius:9999px;background:#0288D1;border:3px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.35);display:flex;align-items:center;justify-content:center;"><div style="width:8px;height:8px;border-radius:9999px;background:#CEA369;"></div></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  })
}

export default function MiniPinPickerMap({
  latitude,
  longitude,
  searchQuery,
  placeName,
  country,
  autoLocate = false,
  placeInvalid = false,
  onChange,
  height = 220,
}: MiniPinPickerMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.Marker | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const { query: effectiveQuery, placeOnly } = buildEffectiveQuery(placeName, country, searchQuery)
  const effectiveQueryKey = normQueryKey(effectiveQuery)
  const effectiveQueryKeyRef = useRef(effectiveQueryKey)
  effectiveQueryKeyRef.current = effectiveQueryKey

  const initializedRef = useRef(false)
  const lastLocatedQueryRef = useRef("")
  const abortRef = useRef<AbortController | null>(null)

  const [searching, setSearching] = useState(false)
  const [searchStatus, setSearchStatus] = useState<"idle" | "ok" | "not_found" | "error">("idle")
  const [searchMessage, setSearchMessage] = useState<string | null>(null)

  // Na prvom mountu, ako pin već postoji, zapamti trenutni upit kako ga autoLocate ne bi prepisao
  if (!initializedRef.current) {
    initializedRef.current = true
    if (latitude !== null && longitude !== null && effectiveQueryKey) {
      lastLocatedQueryRef.current = effectiveQueryKey
    }
  }

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return
    const initialCenter: [number, number] =
      latitude !== null && longitude !== null ? [latitude, longitude] : DEFAULT_CENTER
    const initialZoom = latitude !== null && longitude !== null ? 11 : 6

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: initialZoom,
      scrollWheelZoom: false,
    })

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap suradnici",
      maxZoom: 18,
    }).addTo(map)

    map.on("click", (e: L.LeafletMouseEvent) => {
      const lat = Math.round(e.latlng.lat * 1e7) / 1e7
      const lng = Math.round(e.latlng.lng * 1e7) / 1e7
      lastLocatedQueryRef.current = effectiveQueryKeyRef.current
      onChangeRef.current(lat, lng)
    })

    mapRef.current = map
    setTimeout(() => map.invalidateSize(), 150)

    return () => {
      abortRef.current?.abort()
      map.remove()
      mapRef.current = null
      markerRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    if (latitude !== null && longitude !== null && Number.isFinite(latitude) && Number.isFinite(longitude)) {
      if (!markerRef.current) {
        const m = L.marker([latitude, longitude], {
          draggable: true,
          icon: createPinIcon(),
        }).addTo(map)
        m.on("dragend", () => {
          const pos = m.getLatLng()
          lastLocatedQueryRef.current = effectiveQueryKeyRef.current
          onChangeRef.current(
            Math.round(pos.lat * 1e7) / 1e7,
            Math.round(pos.lng * 1e7) / 1e7
          )
        })
        markerRef.current = m
      } else {
        markerRef.current.setLatLng([latitude, longitude])
      }
      map.setView([latitude, longitude], Math.max(map.getZoom(), 10), { animate: true })
    } else if (markerRef.current) {
      map.removeLayer(markerRef.current)
      markerRef.current = null
    }
  }, [latitude, longitude])

  const executeGeocode = useCallback(async (q: string, isAuto: boolean) => {
    const key = normQueryKey(q)
    if (q.length < 2) {
      if (!isAuto) {
        setSearchStatus("error")
        setSearchMessage("Prvo upišite naziv mjesta i odaberite državu.")
      }
      return
    }

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller

    setSearching(true)
    setSearchStatus("idle")
    setSearchMessage(isAuto ? `Tražim mjesto „${q}” na karti…` : null)
    try {
      const res = await fetch(`/api/karta/geocode?q=${encodeURIComponent(q)}`, {
        signal: controller.signal,
      })
      const data = await res.json()
      if (controller.signal.aborted) return

      if (!res.ok) {
        setSearchStatus("error")
        setSearchMessage(data?.error || "Greška pri traženju lokacije.")
        return
      }
      lastLocatedQueryRef.current = key
      if (data.status === "OK" && data.latitude !== null && data.longitude !== null) {
        onChangeRef.current(Number(data.latitude), Number(data.longitude))
        setSearchStatus("ok")
        setSearchMessage(
          isAuto
            ? `Automatski pronađeno: ${data.displayName || q} (pin možete ručno povući).`
            : `Pronađeno: ${data.displayName || q} (pin možete ručno povući).`
        )
      } else {
        setSearchStatus("not_found")
        setSearchMessage(
          isAuto
            ? `Mjesto „${q}” nije automatski pronađeno — kliknite na kartu za ručni odabir pina.`
            : "Lokacija nije pronađena automatski — kliknite na kartu za ručni odabir."
        )
      }
    } catch (err: any) {
      if (err?.name === "AbortError") return
      setSearchStatus("error")
      setSearchMessage("Greška pri spajanju na geokoder.")
    } finally {
      if (!controller.signal.aborted) {
        setSearching(false)
      }
    }
  }, [])

  // Automatsko lociranje upisanog mjesta uz debounce
  useEffect(() => {
    if (!autoLocate) return
    if (placeInvalid) {
      abortRef.current?.abort()
      setSearching(false)
      setSearchStatus("idle")
      setSearchMessage(null)
      return
    }
    if (placeOnly.length < 2 || !effectiveQueryKey) {
      return
    }
    if (effectiveQueryKey === lastLocatedQueryRef.current) {
      return
    }

    const timer = setTimeout(() => {
      executeGeocode(effectiveQuery, true)
    }, 650)

    return () => {
      clearTimeout(timer)
    }
  }, [autoLocate, placeInvalid, placeOnly, effectiveQuery, effectiveQueryKey, executeGeocode])

  const handleFindOnMap = async () => {
    if (placeInvalid) {
      setSearchStatus("error")
      setSearchMessage("Prvo ispravite polje „Mjesto” tako da sadrži samo jedan naziv mjesta.")
      return
    }
    await executeGeocode(effectiveQuery, false)
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {searching ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0288D1]" />
          ) : (
            <MapPin className="h-3.5 w-3.5 text-[#0288D1]" />
          )}
          {searching ? (
            <span className="text-[#1E3A5F] font-medium">Tražim mjesto na karti…</span>
          ) : latitude !== null && longitude !== null ? (
            <span className="font-mono text-[11px] text-foreground">
              {latitude.toFixed(6)}, {longitude.toFixed(6)}
            </span>
          ) : (
            <span>Upišite mjesto za automatsko lociranje ili kliknite na kartu</span>
          )}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={searching}
            onClick={handleFindOnMap}
            className="h-8 text-xs border-[#1B2B36]/30 bg-white hover:bg-slate-50"
          >
            {searching ? (
              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
            ) : (
              <Search className="h-3.5 w-3.5 mr-1" />
            )}
            Pronađi na karti
          </Button>
          {latitude !== null && longitude !== null && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                lastLocatedQueryRef.current = effectiveQueryKeyRef.current
                onChange(null, null)
              }}
              className="h-8 px-2 text-xs border-red-200 text-red-700 hover:bg-red-50"
              title="Ukloni pin"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>

      <div
        ref={containerRef}
        style={{ height }}
        className="w-full rounded-xl border border-border overflow-hidden bg-slate-100 z-0"
      />

      {searchMessage && (
        <p
          className={`text-[11px] ${
            searchStatus === "ok"
              ? "text-emerald-700 font-medium"
              : searchStatus === "not_found"
                ? "text-amber-700"
                : searchStatus === "error"
                  ? "text-red-700"
                  : "text-muted-foreground"
          }`}
        >
          {searchMessage}
        </p>
      )}
    </div>
  )
}
