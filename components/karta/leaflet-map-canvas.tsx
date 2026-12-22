"use client"

import React, { useEffect, useRef } from "react"
import L from "leaflet"
import "leaflet/dist/leaflet.css"
import { MarkerClusterGroup } from "leaflet.markercluster"
import "leaflet.markercluster/dist/MarkerCluster.Default.css"
import { escapeHtmlText } from "@/lib/karta/normalize"
import type { PublicLayerDto, PublicMapEntryDto } from "@/lib/karta/public-dto"

interface LeafletMapCanvasProps {
  entries: PublicMapEntryDto[]
  allEntries: PublicMapEntryDto[]
  layers: PublicLayerDto[]
  visibleLayerSlugs: Record<string, boolean>
  primaryLayerVisible: boolean
  baseMap: "osm" | "positron"
  selectedIr: string | null
  showOnlySelectedIr: boolean
  worldViewTrigger: number
  croatiaViewTrigger: number
  onSelectPlaceEntries: (placeEntries: PublicMapEntryDto[], placeLabel: string) => void
}

const CROATIA_CENTER: [number, number] = [45.05, 16.0]
const CROATIA_ZOOM = 7

function createPrimaryMarkerIcon(count: number, highlighted: boolean, dimmed: boolean) {
  if (highlighted) {
    return L.divIcon({
      className: "karta-pin-highlighted",
      html: `<div style="position:relative;width:36px;height:36px;border-radius:9999px;background:#D97706;border:3px solid #1E3A5F;box-shadow:0 4px 14px rgba(30,58,95,0.45);display:flex;align-items:center;justify-content:center;color:#fff;font-weight:800;font-size:${count > 99 ? 10 : 12}px;">${count > 1 ? count : "★"}</div>`,
      iconSize: [36, 36],
      iconAnchor: [18, 18],
    })
  }
  if (dimmed) {
    return L.divIcon({
      className: "karta-pin-dimmed",
      html: `<div style="width:18px;height:18px;border-radius:9999px;background:#94a3b8;border:2px solid #fff;opacity:0.18;"></div>`,
      iconSize: [18, 18],
      iconAnchor: [9, 9],
    })
  }
  if (count > 1) {
    return L.divIcon({
      className: "karta-pin-multi",
      html: `<div style="width:32px;height:32px;border-radius:9999px;background:#0288D1;border:3px solid #CEA369;box-shadow:0 3px 10px rgba(2,136,209,0.45);display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:800;font-size:12px;">${count}</div>`,
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    })
  }
  return L.divIcon({
    className: "karta-pin-single",
    html: `<div style="width:26px;height:26px;border-radius:9999px;background:#0288D1;border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;"><img src="/api/karta/icons/icon-9.png" alt="" style="width:16px;height:16px;object-fit:contain;" /></div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  })
}

export default function LeafletMapCanvas({
  entries,
  allEntries,
  layers,
  visibleLayerSlugs,
  primaryLayerVisible,
  baseMap,
  selectedIr,
  showOnlySelectedIr,
  worldViewTrigger,
  croatiaViewTrigger,
  onSelectPlaceEntries,
}: LeafletMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const baseLayerRef = useRef<L.TileLayer | null>(null)
  const clusterGroupRef = useRef<any>(null)
  const highlightGroupRef = useRef<L.LayerGroup | null>(null)
  const dimmedGroupRef = useRef<L.LayerGroup | null>(null)
  const auxLayerGroupsRef = useRef<Record<string, L.LayerGroup>>({})
  const auxGeoJsonCacheRef = useRef<Record<string, any>>({})
  const onSelectRef = useRef(onSelectPlaceEntries)
  onSelectRef.current = onSelectPlaceEntries
  const lastFittedIrRef = useRef<string | null>(null)

  // Inicijalizacija karte
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return

    const map = L.map(containerRef.current, {
      center: CROATIA_CENTER,
      zoom: CROATIA_ZOOM,
      zoomControl: true,
      maxZoom: 18,
      minZoom: 2,
    })

    const tile = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap suradnici",
      maxZoom: 19,
    }).addTo(map)
    baseLayerRef.current = tile

    const cluster = new (MarkerClusterGroup as any)({
      showCoverageOnHover: false,
      maxClusterRadius: 42,
      spiderfyOnMaxZoom: true,
      iconCreateFunction: (cl: any) => {
        const markers = cl.getAllChildMarkers()
        const totalEntries = markers.reduce(
          (sum: number, m: any) => sum + (Number(m.options?.entryCount) || 1),
          0
        )
        const size = totalEntries >= 50 ? 44 : totalEntries >= 10 ? 38 : 34
        return L.divIcon({
          html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:#1E3A5F;border:3px solid #CEA369;color:#fff;font-weight:800;font-size:12px;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,0.3);">${totalEntries}</div>`,
          className: "karta-cluster-icon",
          iconSize: [size, size],
        })
      },
    })
    cluster.addTo(map)
    clusterGroupRef.current = cluster

    dimmedGroupRef.current = L.layerGroup().addTo(map)
    highlightGroupRef.current = L.layerGroup().addTo(map)

    mapRef.current = map
    setTimeout(() => map.invalidateSize(), 150)

    return () => {
      map.remove()
      mapRef.current = null
      clusterGroupRef.current = null
      highlightGroupRef.current = null
      dimmedGroupRef.current = null
      auxLayerGroupsRef.current = {}
    }
  }, [])

  // Promjena podloge (OSM / CartoDB Positron)
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (baseLayerRef.current) {
      map.removeLayer(baseLayerRef.current)
    }
    const url =
      baseMap === "positron"
        ? "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
        : "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
    const attribution =
      baseMap === "positron"
        ? "&copy; OpenStreetMap &copy; CARTO"
        : "&copy; OpenStreetMap suradnici"
    baseLayerRef.current = L.tileLayer(url, { attribution, maxZoom: 19 }).addTo(map)
  }, [baseMap])

  // Iscrtavanje primarnog sloja istraživanja (klasteri + fokus/zatamnjivanje po IR-)
  useEffect(() => {
    const map = mapRef.current
    const cluster = clusterGroupRef.current
    const dimmedGroup = dimmedGroupRef.current
    const highlightGroup = highlightGroupRef.current
    if (!map || !cluster || !dimmedGroup || !highlightGroup) return

    cluster.clearLayers()
    dimmedGroup.clearLayers()
    highlightGroup.clearLayers()

    if (!primaryLayerVisible) return

    const sourceList = selectedIr
      ? showOnlySelectedIr
        ? allEntries.filter((e) => e.ir_code.toUpperCase() === selectedIr.toUpperCase())
        : allEntries
      : entries

    const coordGroups = new Map<string, PublicMapEntryDto[]>()
    for (const e of sourceList) {
      if (e.latitude === null || e.longitude === null) continue
      const key = `${e.latitude.toFixed(5)},${e.longitude.toFixed(5)}`
      const arr = coordGroups.get(key)
      if (arr) arr.push(e)
      else coordGroups.set(key, [e])
    }

    const highlightBounds: L.LatLngExpression[] = []

    if (selectedIr) {
      const targetUpper = selectedIr.toUpperCase()
      for (const [, group] of coordGroups.entries()) {
        const lat = group[0].latitude!
        const lng = group[0].longitude!
        const matching = group.filter((e) => e.ir_code.toUpperCase() === targetUpper)
        const placeLabel = Array.from(new Set(group.map((g) => g.place_name))).join(" / ")

        if (matching.length > 0) {
          highlightBounds.push([lat, lng])
          const marker = L.marker([lat, lng], {
            icon: createPrimaryMarkerIcon(matching.length, true, false),
            zIndexOffset: 2000,
          })
          marker.bindTooltip(
            `${escapeHtmlText(selectedIr)} — ${escapeHtmlText(placeLabel)} (${matching.length})`,
            { direction: "top", offset: [0, -14] }
          )
          marker.on("click", () => {
            onSelectRef.current(group, placeLabel)
          })
          highlightGroup.addLayer(marker)
        } else if (!showOnlySelectedIr) {
          const marker = L.marker([lat, lng], {
            icon: createPrimaryMarkerIcon(group.length, false, true),
            zIndexOffset: -500,
            opacity: 0.18,
          })
          marker.on("click", () => {
            onSelectRef.current(group, placeLabel)
          })
          dimmedGroup.addLayer(marker)
        }
      }

      if (lastFittedIrRef.current !== targetUpper && highlightBounds.length > 0) {
        lastFittedIrRef.current = targetUpper
        if (highlightBounds.length === 1) {
          map.setView(highlightBounds[0], 11, { animate: true })
        } else {
          map.fitBounds(L.latLngBounds(highlightBounds), { padding: [60, 60], maxZoom: 12 })
        }
      }
    } else {
      lastFittedIrRef.current = null
      for (const [, group] of coordGroups.entries()) {
        const lat = group[0].latitude!
        const lng = group[0].longitude!
        const placeLabel = Array.from(new Set(group.map((g) => g.place_name))).join(" / ")
        const marker = L.marker([lat, lng], {
          icon: createPrimaryMarkerIcon(group.length, false, false),
          entryCount: group.length,
        } as any)
        const irPreview = Array.from(new Set(group.map((g) => g.ir_code))).slice(0, 4).join(", ")
        marker.bindTooltip(
          `<strong>${escapeHtmlText(placeLabel)}</strong><br/>${group.length} ${group.length === 1 ? "upis" : "upisa"} (${escapeHtmlText(irPreview)}${group.length > 4 ? "…" : ""})`,
          { direction: "top", offset: [0, -10] }
        )
        marker.on("click", () => {
          onSelectRef.current(group, placeLabel)
        })
        cluster.addLayer(marker)
      }
    }
  }, [entries, allEntries, primaryLayerVisible, selectedIr, showOnlySelectedIr])

  // Gumb: Prikaži sve (cijeli svijet)
  useEffect(() => {
    const map = mapRef.current
    if (!map || worldViewTrigger === 0) return
    const pts: L.LatLngExpression[] = []
    for (const e of entries) {
      if (e.latitude !== null && e.longitude !== null) pts.push([e.latitude, e.longitude])
    }
    if (pts.length > 0) {
      map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 12 })
    } else {
      map.setView([30, 15], 2)
    }
  }, [worldViewTrigger])

  // Gumb: Povratak na Hrvatsku i susjedstvo
  useEffect(() => {
    const map = mapRef.current
    if (!map || croatiaViewTrigger === 0) return
    map.setView(CROATIA_CENTER, CROATIA_ZOOM, { animate: true })
  }, [croatiaViewTrigger])

  // 8 pomoćnih FamilySearch GeoJSON slojeva
  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    for (const layer of layers) {
      const shouldShow = Boolean(visibleLayerSlugs[layer.slug])
      const existing = auxLayerGroupsRef.current[layer.slug]

      if (!shouldShow) {
        if (existing && map.hasLayer(existing)) {
          map.removeLayer(existing)
        }
        continue
      }

      if (existing) {
        if (!map.hasLayer(existing)) map.addLayer(existing)
        continue
      }

      // Lazy fetch GeoJSON sloja samo kad ga korisnik uključi
      const loadLayer = async () => {
        try {
          let gj = auxGeoJsonCacheRef.current[layer.slug]
          if (!gj) {
            const res = await fetch(layer.geojson_url)
            if (!res.ok) return
            gj = await res.json()
            auxGeoJsonCacheRef.current[layer.slug] = gj
          }
          const grp = L.layerGroup()
          for (const feat of gj?.features || []) {
            const coords = feat?.geometry?.coordinates
            if (!Array.isArray(coords) || coords.length < 2) continue
            const lng = Number(coords[0])
            const lat = Number(coords[1])
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue

            const props = feat.properties || {}
            const safeName = escapeHtmlText(props.name || props.place || "Bez naziva")
            const safeCat = escapeHtmlText(layer.label_hr)
            const fsUrl = String(props.familysearch_url || "")
            const safeUrl = fsUrl.startsWith("https://") || fsUrl.startsWith("http://") ? escapeHtmlText(fsUrl) : ""

            const m = L.circleMarker([lat, lng], {
              radius: 6,
              color: "#ffffff",
              weight: 1.5,
              fillColor: layer.color_hex || "#64748b",
              fillOpacity: 0.9,
            })

            const popupHtml =
              `<div style="min-width:200px;font-family:inherit;line-height:1.4;">` +
              `<div style="font-size:11px;font-weight:700;color:${escapeHtmlText(layer.color_hex)};text-transform:uppercase;margin-bottom:2px;">${safeCat}</div>` +
              `<div style="font-size:13px;font-weight:700;color:#1B2B36;margin-bottom:8px;">${safeName}</div>` +
              (safeUrl
                ? `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:6px 10px;border-radius:9999px;background:#1E3A5F;color:#fff;font-size:11px;font-weight:700;text-decoration:none;border:1px solid #D97706;">Otvori matične knjige na FamilySearchu ↗</a>`
                : `<span style="font-size:11px;color:#64748b;">Bez vanjske poveznice</span>`) +
              `</div>`

            m.bindPopup(popupHtml)
            grp.addLayer(m)
          }

          auxLayerGroupsRef.current[layer.slug] = grp
          if (visibleLayerSlugs[layer.slug] && mapRef.current) {
            grp.addTo(mapRef.current)
          }
        } catch (err) {
          console.warn(`[Karta] Greška pri učitavanju sloja ${layer.slug}:`, err)
        }
      }
      loadLayer()
    }
  }, [layers, visibleLayerSlugs])

  return (
    <div
      ref={containerRef}
      className="w-full h-full min-h-[480px] z-0 rounded-2xl border border-border overflow-hidden bg-slate-100"
    />
  )
}
