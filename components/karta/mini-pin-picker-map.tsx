"use client"

import React, { useEffect, useRef, useState } from "react"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import { Loader2, MapPin, Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"

interface MiniPinPickerMapProps {
  latitude: number | null
  longitude: number | null
  searchQuery?: string
  onChange: (lat: number | null, lng: number | null) => void
  height?: number
}

const DEFAULT_CENTER: [number, number] = [45.1, 15.8]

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
  onChange,
  height = 220,
}: MiniPinPickerMapProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const markerRef = useRef<L.Marker | null>(null)
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const [searching, setSearching] = useState(false)
  const [searchMessage, setSearchMessage] = useState<string | null>(null)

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
      onChangeRef.current(lat, lng)
    })

    mapRef.current = map
    setTimeout(() => map.invalidateSize(), 150)

    return () => {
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

  const handleFindOnMap = async () => {
    const q = String(searchQuery || "").trim()
    if (q.length < 2) {
      setSearchMessage("Prvo upišite naziv mjesta i državu.")
      return
    }
    setSearching(true)
    setSearchMessage(null)
    try {
      const res = await fetch(`/api/karta/geocode?q=${encodeURIComponent(q)}`)
      const data = await res.json()
      if (!res.ok) {
        setSearchMessage(data?.error || "Greška pri traženju lokacije.")
        return
      }
      if (data.status === "OK" && data.latitude !== null && data.longitude !== null) {
        onChange(Number(data.latitude), Number(data.longitude))
        setSearchMessage(`Pronađeno: ${data.displayName || q} (pin možete ručno povući).`)
      } else {
        setSearchMessage("Lokacija nije pronađena automatski — kliknite na kartu za ručni odabir.")
      }
    } catch {
      setSearchMessage("Greška pri spajanju na geokoder.")
    } finally {
      setSearching(false)
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <MapPin className="h-3.5 w-3.5 text-[#0288D1]" />
          {latitude !== null && longitude !== null ? (
            <span className="font-mono text-[11px] text-foreground">
              {latitude.toFixed(6)}, {longitude.toFixed(6)}
            </span>
          ) : (
            <span>Kliknite na kartu ili potražite mjesto za postavljanje pina</span>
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
              onClick={() => onChange(null, null)}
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
        <p className="text-[11px] text-muted-foreground">{searchMessage}</p>
      )}
    </div>
  )
}
