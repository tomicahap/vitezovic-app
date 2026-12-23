"use client"

import { useEffect, useRef } from "react"
import { usePathname } from "next/navigation"
import { matchProjectByPath } from "@/lib/analytics/registry"
import { trackAnalyticsVisit } from "@/lib/analytics/client"

/**
 * Globalni automatski sakupljač posjeta.
 * Prema pravilu AGENTS.md (Sekcija 11), svaki projekt registriran u lib/analytics/registry.ts
 * automatski dobiva evidenciju posjeta, jedinstvenih posjetitelja, sesija, uređaja i izvora.
 */
export function GlobalAnalyticsTracker() {
  const pathname = usePathname()
  const lastSentRef = useRef<{ key: string; ts: number } | null>(null)

  useEffect(() => {
    if (!pathname) return
    const project = matchProjectByPath(pathname)
    if (!project) return

    let querySummary: string | null = null
    if (typeof window !== "undefined" && window.location.search) {
      const sp = new URLSearchParams(window.location.search)
      const ir = sp.get("ir")
      const tab = sp.get("tab")
      if (ir) querySummary = `ir=${ir.toUpperCase()}`
      else if (tab) querySummary = `tab=${tab}`
    }

    const dedupKey = `${project.slug}|${pathname}|${querySummary || ""}`
    const now = Date.now()
    if (lastSentRef.current && lastSentRef.current.key === dedupKey && now - lastSentRef.current.ts < 15000) {
      return
    }
    lastSentRef.current = { key: dedupKey, ts: now }
    trackAnalyticsVisit(project.slug, pathname, querySummary)
  }, [pathname])

  return null
}
