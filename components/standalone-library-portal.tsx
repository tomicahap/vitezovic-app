"use client"

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import {
  Activity,
  AlertCircle,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  History,
  KeyRound,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Mail,
  Radio,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
} from "lucide-react"
import { useAuth } from "@/contexts/auth-context"
import { formatDateDMY, formatDateTimeDMY } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { DateOrYearInput } from "@/components/ui/date-or-year-input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  CloseActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"
import { MembershipApplicationForm } from "@/components/membership-application-form"

interface PublicStats {
  totalBooks: number
  totalScannedPages: number
  totalSourcePages?: number
  totalOcrPages?: number
  societyName: string
  logoUrl: string | null
}

interface BookOption {
  id: number
  naslov: string
  autor: string | null
  godina: string | null
  google_file_search_doc_name: string | null
  digital_page_count: number
  cover_url: string | null
}

interface SearchSource {
  index: number
  title: string
  text: string
  documentName: string | null
  uri: string | null
  pageNumber: number | null
  pageReferences: string[]
  book: {
    id: number
    naslov: string
    autor: string | null
    godina: string | null
    cover_url: string | null
    digital_page_count: number | null
  } | null
}

interface MatchedBook {
  id: number
  naslov: string
  autor: string | null
  godina: string | null
  cover_url: string | null
  digital_page_count: number | null
  chunkCount: number
  pageReferences: string[]
}

interface AiSearchResponse {
  query: string
  answer: string
  model: string
  model_used?: string
  failoverOccurred?: boolean
  failoverNote?: string | null
  tookMs: number
  duration_ms?: number
  canSeePdfPages?: boolean
  filteredDocName: string | null
  filteredBook: { id: number; naslov: string; autor: string | null; godina: string | null } | null
  sources: SearchSource[]
  matchedBooks: MatchedBook[]
}

interface InstantCatalogBook {
  id: number
  naslov: string
  autor: string | null
  godina: string | null
  izdavac: string | null
  signatura: string | null
  cover_url: string | null
  digital_page_count: number | null
  google_file_search_doc_name: string | null
  matchedIn: string[]
  matchedPageCount?: number
  pageMatches?: Array<{
    printed_page_label?: string | null
    pdf_page?: number
    snippet?: string
  }>
  summarySnippet: string | null
  catalogUrl: string
}

interface OnlineUserRow {
  session_key: string
  user_id: string
  user_name: string
  user_email: string | null
  user_role: string
  status: string
  current_query: string | null
  last_query: string | null
  connected_at: string
  last_seen_at: string
}

interface SearchHistoryRow {
  id: number
  user_id: string
  user_name: string
  user_email: string | null
  user_role: string
  query: string
  google_doc_name: string | null
  filtered_book_title: string | null
  sources_count: number
  took_ms: number
  model_used: string | null
  created_at: string
}

interface PendingApplicationRow {
  id: number
  name: string
  email: string
  phone: string
  address: string
  oib: string
  membershipNumber: string
  registryNumber: string
  joinDate: string
  statuteAccepted: boolean
  statuteAcceptedAt: string | null
  paymentsCount: number
  createdAt: string | null
}

interface AdminTelemetryData {
  stats: {
    totalBooks: number
    totalScannedPages: number
    totalSourcePages?: number
    totalOcrPages?: number
    catalogScannedPages?: number
    booksWithPageCount?: number
    booksMissingPageCount?: number
    totalSearches: number
    searchesToday: number
    uniqueSearchers: number
    onlineCount: number
    searchingCount: number
  }
  onlineUsers: OnlineUserRow[]
  searchHistory: SearchHistoryRow[]
  pendingApplications: PendingApplicationRow[]
}

function renderTextWithHighlightedPages(text: string): React.ReactNode {
  if (!text) return null
  const pattern =
    /(Fizička\s+knjiga:\s*str\.\s*[^|\n;)]+\|\s*PDF:\s*str\.\s*\d+|Stranica\s+u\s+knjizi:\s*str\.\s*[^|\n;).,]+|Knjiga:\s*str\.\s*[^|\n;).,]+|\bstr\.\s*\d+(?:\s*[-–]\s*\d+)?)/gi
  const parts = text.split(pattern)
  if (parts.length === 1) return text

  return parts.map((part, idx) => {
    if (!part) return null
    const isPageCitation =
      /^Fizička\s+knjiga:/i.test(part) ||
      /^Stranica\s+u\s+knjizi:/i.test(part) ||
      /^Knjiga:\s*str\./i.test(part) ||
      /^str\.\s*\d+/i.test(part)
    if (isPageCitation) {
      return (
        <span
          key={idx}
          className="inline-flex items-center rounded-md border border-[#CEA369] bg-amber-100/90 px-1.5 py-0.5 font-mono text-[11px] font-bold text-[#1B2B36] mx-0.5 align-baseline"
        >
          {part}
        </span>
      )
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>
  })
}

function getOrCreateTabSessionKey(): string {
  if (typeof window === "undefined") return ""
  try {
    const existing = sessionStorage.getItem("hrd_library_session_key")
    if (existing) return existing
    const next =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `lib_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
    sessionStorage.setItem("hrd_library_session_key", next)
    return next
  } catch {
    return `lib_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
  }
}

const EMPTY_APPLICATION_FORM = {
  name: "",
  maidenName: "",
  email: "",
  oib: "",
  birthDate: "",
  birthPlace: "",
  birthCountry: "Hrvatska",
  phone: "",
  landlinePhone: "",
  address: "",
  occupation: "",
  workExperience: "",
  hobbiesSkills: "",
  foreignLanguages: "",
  researchAreas: "",
  note: "",
  statuteAccepted: false,
}

export function StandaloneLibraryPortal() {
  const { user, isAuthenticated, isLoading: isAuthLoading, login, logout, loginError } = useAuth()

  const [stats, setStats] = useState<PublicStats>({
    totalBooks: 0,
    totalScannedPages: 0,
    totalSourcePages: 0,
    totalOcrPages: 0,
    societyName: "Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”",
    logoUrl: null,
  })

  // Login form state
  const [loginEmail, setLoginEmail] = useState("")
  const [loginPassword, setLoginPassword] = useState("")
  const [localLoginError, setLocalLoginError] = useState("")
  const [isLoggingIn, setIsLoggingIn] = useState(false)

  // Request access modal state
  const [showRequestAccessModal, setShowRequestAccessModal] = useState(false)
  const [requestEmail, setRequestEmail] = useState("")
  const [requestError, setRequestError] = useState("")
  const [requestSuccessMsg, setRequestSuccessMsg] = useState("")
  const [isRequestingAccess, setIsRequestingAccess] = useState(false)

  // Membership application modal state
  const [showApplyModal, setShowApplyModal] = useState(false)
  const [applySuccessBanner, setApplySuccessBanner] = useState("")

  // AI search & instant catalog search state
  const [query, setQuery] = useState("")
  const [searching, setSearching] = useState(false)
  const [searchElapsedMs, setSearchElapsedMs] = useState(0)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [searchResult, setSearchResult] = useState<AiSearchResponse | null>(null)
  const [instantResults, setInstantResults] = useState<InstantCatalogBook[]>([])
  const [instantTotalMatches, setInstantTotalMatches] = useState(0)
  const [instantDurationMs, setInstantDurationMs] = useState<number | null>(null)
  const [instantLoading, setInstantLoading] = useState(false)

  // Admin monitoring state
  const [telemetry, setTelemetry] = useState<AdminTelemetryData | null>(null)
  const [historyFilter, setHistoryFilter] = useState("")
  const [approvingMemberId, setApprovingMemberId] = useState<number | null>(null)
  const [syncingGoogle, setSyncingGoogle] = useState(false)
  const [sourcePagesDraft, setSourcePagesDraft] = useState("")
  const [ocrPagesDraft, setOcrPagesDraft] = useState("")
  const [savingScannerStats, setSavingScannerStats] = useState(false)

  const sessionKeyRef = useRef<string>("")
  const searchingRef = useRef<boolean>(false)
  const queryRef = useRef<string>("")
  const instantAbortRef = useRef<AbortController | null>(null)

  searchingRef.current = searching
  queryRef.current = query

  const isAdmin = Boolean(isAuthenticated && user?.role === "admin")

  const loadPublicStats = useCallback(async () => {
    try {
      const res = await fetch("/api/knjiznica/public-stats", { cache: "no-store" })
      if (res.ok) {
        const data = await res.json()
        setStats(data)
      }
    } catch {}
  }, [])

  const loadAdminTelemetry = useCallback(
    async (filterVal?: string) => {
      if (!isAdmin || user?.isTempPassword) return
      try {
        const qParam = typeof filterVal === "string" ? filterVal : historyFilter
        const url = `/api/knjiznica/admin-telemetry?historyLimit=150${
          qParam.trim() ? `&q=${encodeURIComponent(qParam.trim())}` : ""
        }`
        const res = await fetch(url, { cache: "no-store" })
        if (res.ok) {
          const data = (await res.json()) as AdminTelemetryData
          setTelemetry(data)
          setSourcePagesDraft((prev) =>
            prev === "" && data?.stats?.totalSourcePages !== undefined
              ? String(data.stats.totalSourcePages)
              : prev
          )
          setOcrPagesDraft((prev) =>
            prev === "" && data?.stats?.totalOcrPages !== undefined
              ? String(data.stats.totalOcrPages)
              : prev
          )
        }
      } catch {}
    },
    [isAdmin, user?.isTempPassword, historyFilter]
  )

  useEffect(() => {
    loadPublicStats()
  }, [loadPublicStats])

  useEffect(() => {
    if (isAuthenticated && !user?.isTempPassword) {
      loadPublicStats()
    }
  }, [isAuthenticated, user?.isTempPassword, loadPublicStats])

  // Real-time presence heartbeat for authenticated library users
  useEffect(() => {
    if (!isAuthenticated || user?.isTempPassword) return

    const key = getOrCreateTabSessionKey()
    sessionKeyRef.current = key
    if (!key) return

    const sendHeartbeat = () => {
      fetch("/api/knjiznica/presence", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sessionKey: key,
          status: searchingRef.current ? "searching" : "browsing",
          currentQuery: searchingRef.current ? queryRef.current.trim().slice(0, 240) : null,
        }),
      }).catch(() => {})
    }

    sendHeartbeat()
    const timer = window.setInterval(sendHeartbeat, 15000)

    const sendDisconnect = () => {
      try {
        const payload = JSON.stringify({ sessionKey: key, action: "disconnect" })
        if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
          navigator.sendBeacon(
            "/api/knjiznica/presence",
            new Blob([payload], { type: "application/json" })
          )
        }
      } catch {}
    }

    window.addEventListener("pagehide", sendDisconnect)
    window.addEventListener("beforeunload", sendDisconnect)

    return () => {
      window.clearInterval(timer)
      window.removeEventListener("pagehide", sendDisconnect)
      window.removeEventListener("beforeunload", sendDisconnect)
      sendDisconnect()
    }
  }, [isAuthenticated, user?.isTempPassword, user?.id])

  // Admin telemetry auto-refresh
  useEffect(() => {
    if (!isAdmin || user?.isTempPassword) return
    loadAdminTelemetry()
    const timer = window.setInterval(() => {
      loadAdminTelemetry()
    }, 10000)
    return () => window.clearInterval(timer)
  }, [isAdmin, user?.isTempPassword, loadAdminTelemetry])

  useEffect(() => {
    if (!searching) {
      setSearchElapsedMs(0)
      return
    }
    const start = Date.now()
    setSearchElapsedMs(0)
    const timer = window.setInterval(() => {
      setSearchElapsedMs(Date.now() - start)
    }, 100)
    return () => window.clearInterval(timer)
  }, [searching])

  const runInstantSearch = useCallback(
    async (rawQuery: string) => {
      if (!isAuthenticated || user?.isTempPassword) return
      const trimmed = rawQuery.trim()
      instantAbortRef.current?.abort()
      if (trimmed.length < 2) {
        setInstantResults([])
        setInstantTotalMatches(0)
        setInstantDurationMs(null)
        setInstantLoading(false)
        return
      }
      const controller = new AbortController()
      instantAbortRef.current = controller
      setInstantLoading(true)
      try {
        const res = await fetch(
          `/api/knjiznica/instant-search?q=${encodeURIComponent(trimmed)}&limit=8`,
          { cache: "no-store", signal: controller.signal }
        )
        if (!res.ok) return
        const data = await res.json().catch(() => ({}))
        if (!controller.signal.aborted) {
          setInstantResults(Array.isArray(data.books) ? data.books : [])
          setInstantTotalMatches(Number(data.totalMatches || 0))
          setInstantDurationMs(
            typeof data.duration_ms === "number" ? data.duration_ms : null
          )
        }
      } catch (err: any) {
        if (err?.name !== "AbortError") {
          setInstantResults([])
        }
      } finally {
        if (!controller.signal.aborted) {
          setInstantLoading(false)
        }
      }
    },
    [isAuthenticated, user?.isTempPassword]
  )

  useEffect(() => {
    if (!isAuthenticated || user?.isTempPassword) return
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      instantAbortRef.current?.abort()
      setInstantResults([])
      setInstantTotalMatches(0)
      setInstantDurationMs(null)
      setInstantLoading(false)
      return
    }
    const timer = window.setTimeout(() => {
      runInstantSearch(trimmed)
    }, 120)
    return () => window.clearTimeout(timer)
  }, [query, isAuthenticated, user?.isTempPassword, runInstantSearch])

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLocalLoginError("")
    setIsLoggingIn(true)
    try {
      const ok = await login(loginEmail.trim(), loginPassword, { redirectTo: "/knjiznica" })
      if (!ok) {
        setLocalLoginError("Neispravno korisničko ime (e-pošta) ili lozinka.")
      }
    } finally {
      setIsLoggingIn(false)
    }
  }

  const handleRequestAccessSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setRequestError("")
    setIsRequestingAccess(true)
    try {
      const res = await fetch("/api/knjiznica/request-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: requestEmail.trim() }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setRequestError(data?.error || "Zahtjev za pristup nije uspio.")
        return
      }
      setShowRequestAccessModal(false)
      setRequestEmail("")
      setRequestSuccessMsg(
        data?.message ||
          "Poveznica za pristup Digitalnoj knjižnici poslana je na Vašu adresu e-pošte."
      )
      toast.success("Poveznica za pristup poslana je na Vašu e-poštu.")
    } catch {
      setRequestError("Mrežna pogreška pri slanju zahtjeva. Pokušajte ponovno.")
    } finally {
      setIsRequestingAccess(false)
    }
  }

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = query.trim()
    if (!trimmed) {
      setSearchError("Unesite pitanje ili pojam za pretragu digitaliziranih knjiga.")
      return
    }

    setSearching(true)
    setSearchError(null)
    runInstantSearch(trimmed)
    try {
      const res = await fetch("/api/knjiznica/ai-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: trimmed,
          session_key: sessionKeyRef.current || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setSearchError(data?.error || "AI pretraga nije uspjela.")
        return
      }
      setSearchResult(data as AiSearchResponse)
      if (isAdmin) {
        loadAdminTelemetry()
      }
    } catch {
      setSearchError("Mrežna pogreška prilikom pretrage digitaliziranih knjiga.")
    } finally {
      setSearching(false)
    }
  }

  const handleApproveMember = async (memberId: number, memberName: string) => {
    setApprovingMemberId(memberId)
    try {
      const res = await fetch("/api/admin/members/approve-membership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data?.error || "Odobrenje članstva nije uspjelo.")
        return
      }
      toast.success(
        data?.message || `Članstvo je odobreno za ${memberName} i poslana je poveznica e-poštom.`
      )
      loadAdminTelemetry()
    } catch {
      toast.error("Mrežna pogreška pri odobravanju članstva.")
    } finally {
      setApprovingMemberId(null)
    }
  }

  const handleSyncGoogle = async () => {
    setSyncingGoogle(true)
    try {
      const res = await fetch("/api/knjiznica/sync-from-google", { method: "POST" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data?.error || "Sinkronizacija s Google spremištem nije uspjela.")
        return
      }
      toast.success(
        `Sinkronizacija završena: ukupno ${data.totalInGoogleStore || 0} knjiga u spremištu (novoupisanih: ${data.createdCount || 0}, povezanih s katalogom: ${data.linkedExistingCount || 0}, već sinkroniziranih: ${data.alreadySyncedCount || 0}).`
      )
      await Promise.all([loadPublicStats(), loadAdminTelemetry()])
    } catch {
      toast.error("Mrežna pogreška prilikom sinkronizacije.")
    } finally {
      setSyncingGoogle(false)
    }
  }

  const handleSaveScannerStats = async (e: React.FormEvent) => {
    e.preventDefault()
    const totalSourcePages = Number(sourcePagesDraft.replace(/\./g, "").trim())
    const totalOcrPages = Number(ocrPagesDraft.replace(/\./g, "").trim())
    if (!Number.isFinite(totalSourcePages) || totalSourcePages < 0 || !Number.isFinite(totalOcrPages) || totalOcrPages < 0) {
      toast.error("Unesite valjane brojeve izvornih i OCR stranica.")
      return
    }
    setSavingScannerStats(true)
    try {
      const res = await fetch("/api/knjiznica/admin-telemetry", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ totalSourcePages, totalOcrPages }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data?.error || "Spremanje broja skeniranih stranica nije uspjelo.")
        return
      }
      toast.success("Broj skeniranih i OCR stranica je ažuriran.")
      await Promise.all([loadPublicStats(), loadAdminTelemetry()])
    } catch {
      toast.error("Mrežna pogreška pri spremanju statistike.")
    } finally {
      setSavingScannerStats(false)
    }
  }

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-[#F2EFE9] flex items-center justify-center p-6">
        <div className="flex flex-col items-center gap-3 text-[#1B2B36]">
          <Loader2 className="h-8 w-8 animate-spin text-[#CEA369]" />
          <p className="text-sm font-medium">Učitavanje Digitalne knjižnice…</p>
        </div>
      </div>
    )
  }

  // ==================== NEPRIJAVLJENI KORISNIK ====================
  if (!isAuthenticated) {
    const displayedLoginError = loginError || localLoginError

    return (
      <div className="min-h-screen bg-[#F2EFE9] text-[#1B2B36] flex flex-col">
        <header className="border-b border-[#E8E4DE] bg-[#FBF9F6]">
          <div className="mx-auto max-w-5xl px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {stats.logoUrl ? (
                <img
                  src={stats.logoUrl}
                  alt="Grb HRD"
                  className="h-11 w-11 rounded-full object-cover border border-[#CEA369]"
                />
              ) : (
                <div className="h-11 w-11 rounded-full bg-[#1B2B36] text-[#CEA369] flex items-center justify-center border border-[#CEA369]">
                  <BookOpen className="h-5 w-5" />
                </div>
              )}
              <div>
                <h1 className="font-serif text-lg sm:text-xl font-bold text-[#1B2B36] leading-tight">
                  Digitalna knjižnica
                </h1>
                <p className="text-xs text-[#6B7280]">{stats.societyName}</p>
              </div>
            </div>
            <Badge
              variant="outline"
              className="hidden sm:inline-flex items-center gap-1.5 border-[#CEA369]/70 bg-white px-3 py-1 text-xs font-semibold text-[#1B2B36]"
            >
              <Lock className="h-3.5 w-3.5 text-[#CEA369]" />
              Samo za članove Društva
            </Badge>
          </div>
        </header>

        <main className="flex-1 flex flex-col items-center justify-center px-4 py-8 sm:py-12">
          <div className="w-full max-w-md space-y-5">
            {/* Minimalna statistika fonda */}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-[#E8E4DE] bg-white p-4 text-center shadow-xs">
                <p className="font-serif text-2xl sm:text-3xl font-bold text-[#1B2B36]">
                  {stats.totalBooks.toLocaleString("hr-HR")}
                </p>
                <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  Knjiga u bazi
                </p>
              </div>
              <div className="rounded-2xl border border-[#E8E4DE] bg-white p-4 text-center shadow-xs">
                <p className="font-serif text-2xl sm:text-3xl font-bold text-[#1B2B36]">
                  {stats.totalScannedPages.toLocaleString("hr-HR")}
                </p>
                <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  Skeniranih stranica
                </p>
                {Number(stats.totalOcrPages || 0) > 0 && (
                  <p className="mt-0.5 text-[10px] font-mono text-[#6B7280]">
                    OCR: {Number(stats.totalOcrPages).toLocaleString("hr-HR")}
                  </p>
                )}
              </div>
            </div>

            {requestSuccessMsg && (
              <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950 flex items-start gap-2.5 shadow-xs">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <p className="leading-relaxed font-medium">{requestSuccessMsg}</p>
              </div>
            )}

            {applySuccessBanner && (
              <div className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-xs text-emerald-950 flex items-start gap-2.5 shadow-xs">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                <p className="leading-relaxed font-medium">{applySuccessBanner}</p>
              </div>
            )}

            {/* Prijava */}
            <div className="rounded-3xl border border-[#E8E4DE] bg-white shadow-lg overflow-hidden">
              <div className="h-1.5 bg-gradient-to-r from-[#1B2B36] via-[#CEA369] to-[#1B2B36]" />
              <div className="p-6 sm:p-7 space-y-5">
                <div className="text-center space-y-1">
                  <h2 className="font-serif text-2xl font-bold text-[#1B2B36]">
                    Prijava u knjižnicu
                  </h2>
                  <p className="text-xs text-[#6B7280]">
                    Pristup pretraživanju digitaliziranih izdanja omogućen je isključivo članovima Društva.
                  </p>
                </div>

                {displayedLoginError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{displayedLoginError}</span>
                  </div>
                )}

                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="lib-login-email">E-pošta ili korisničko ime</Label>
                    <Input
                      id="lib-login-email"
                      type="text"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="ime.prezime@domena.hr"
                      className="h-10"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="lib-login-password">Lozinka</Label>
                    <Input
                      id="lib-login-password"
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Unesite svoju lozinku"
                      className="h-10"
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={isLoggingIn}
                    className="w-full h-11 rounded-full bg-[#1B2B36] hover:bg-[#1B2B36]/90 text-[#F2EFE9] border-2 border-[#CEA369] font-bold"
                  >
                    {isLoggingIn ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Prijava…
                      </>
                    ) : (
                      "Prijavi se u Digitalnu knjižnicu"
                    )}
                  </Button>
                </form>

                <div className="pt-4 border-t border-[#E8E4DE] grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setRequestError("")
                      setShowRequestAccessModal(true)
                    }}
                    className="h-10 rounded-full border-2 border-[#1B2B36]/30 bg-[#FBF9F6] hover:bg-[#F2EFE9] text-[#1B2B36] font-semibold gap-1.5 text-xs"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-[#CEA369]" />
                    Zatraži pristup
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setShowApplyModal(true)
                    }}
                    className="h-10 rounded-full border-2 border-[#CEA369] bg-amber-50/60 hover:bg-amber-100/70 text-[#1B2B36] font-semibold gap-1.5 text-xs"
                  >
                    <UserPlus className="h-3.5 w-3.5 text-[#1B2B36]" />
                    Želim postati član
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </main>

        {/* Modal: Zatraži pristup */}
        <Dialog open={showRequestAccessModal} onOpenChange={setShowRequestAccessModal}>
          <DialogContent className="sm:max-w-md p-0 overflow-hidden bg-white border-[#E8E4DE]">
            <DialogHeader className="px-6 pt-6 pb-3 border-b border-[#E8E4DE] bg-[#FBF9F6]">
              <DialogTitle className="font-serif text-xl text-[#1B2B36] flex items-center gap-2">
                <KeyRound className="h-5 w-5 text-[#CEA369]" />
                Zatraži pristup knjižnici
              </DialogTitle>
              <DialogDescription className="text-xs text-[#6B7280]">
                Ako ste već član Društva, upišite svoju e-mail adresu iz evidencije članova. Sustav će Vam odmah poslati poveznicu za aktivaciju i postavljanje lozinke.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleRequestAccessSubmit}>
              <div className="px-6 py-5 space-y-4">
                {requestError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{requestError}</span>
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="request-access-email">E-mail adresa člana *</Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#6B7280]" />
                    <Input
                      id="request-access-email"
                      type="email"
                      required
                      autoFocus
                      value={requestEmail}
                      onChange={(e) => setRequestEmail(e.target.value)}
                      placeholder="ime.prezime@domena.hr"
                      className="pl-10"
                    />
                  </div>
                  <p className="text-[11px] text-[#6B7280]">
                    Pri prvoj prijavi putem poveznice bit će obvezno postavljanje vlastite lozinke. Pristup obuhvaća isključivo Digitalnu knjižnicu.
                  </p>
                </div>
              </div>
              <ModalActionFooter
                right={
                  <>
                    <CloseActionButton
                      label="Odustani"
                      onClick={() => setShowRequestAccessModal(false)}
                    />
                    <SaveActionButton
                      type="submit"
                      label="Pošalji poveznicu"
                      loading={isRequestingAccess}
                      loadingLabel="Slanje…"
                    />
                  </>
                }
              />
            </form>
          </DialogContent>
        </Dialog>

        {/* Modal: Želim postati član */}
        <Dialog open={showApplyModal} onOpenChange={setShowApplyModal}>
          <DialogContent className="sm:max-w-3xl max-h-[90vh] flex flex-col p-0 overflow-hidden bg-white border-[#E8E4DE]">
            <DialogHeader className="px-6 pt-5 pb-3 border-b border-[#E8E4DE] bg-[#FBF9F6] shrink-0">
              <DialogTitle className="font-serif text-xl sm:text-2xl text-[#1B2B36] flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-[#CEA369]" />
                Pristupnica za članstvo — Želim postati član
              </DialogTitle>
              <DialogDescription className="text-xs text-[#6B7280]">
                Ispunite podatke za upis u Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”. Redni broj i broj u matici dodjeljuju se automatski i sljedni su, a nakon podnošenja na e-mail ćete dobiti upute za uplatu članarine s uplatnicom i QR kodom.
              </DialogDescription>
            </DialogHeader>

            <MembershipApplicationForm
              mode="modal"
              onCancel={() => setShowApplyModal(false)}
              onSuccess={(data) => {
                setShowApplyModal(false)
                setApplySuccessBanner(
                  data?.message ||
                    "Pristupnica je uspješno zaprimljena. Podaci za uplatu članarine poslani su na Vašu e-poštu."
                )
              }}
            />
          </DialogContent>
        </Dialog>
      </div>
    )
  }

  // ==================== PRIJAVLJENI KORISNIK ====================
  return (
    <div className="min-h-screen bg-[#F2EFE9] text-[#1B2B36] flex flex-col">
      {/* Minimalna traka zaglavlja bez CMS navigacije */}
      <header className="sticky top-0 z-30 border-b border-[#E8E4DE] bg-[#FBF9F6]/95 backdrop-blur-sm">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {stats.logoUrl ? (
              <img
                src={stats.logoUrl}
                alt="Grb HRD"
                className="h-10 w-10 rounded-full object-cover border border-[#CEA369]"
              />
            ) : (
              <div className="h-10 w-10 rounded-full bg-[#1B2B36] text-[#CEA369] flex items-center justify-center border border-[#CEA369]">
                <BookOpen className="h-5 w-5" />
              </div>
            )}
            <div>
              <h1 className="font-serif text-base sm:text-lg font-bold text-[#1B2B36] leading-tight">
                Digitalna knjižnica HRD
              </h1>
              <p className="text-[11px] text-[#6B7280]">{stats.societyName}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isAdmin && (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={syncingGoogle}
                  onClick={handleSyncGoogle}
                  className="h-9 rounded-full border-[#CEA369] bg-white text-[#1B2B36] text-xs font-semibold gap-1.5"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingGoogle ? "animate-spin" : ""}`} />
                  {syncingGoogle ? "Sinkronizacija…" : "Sinkroniziraj Google bazu"}
                </Button>
                <Link href="/library?tab=digital">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-9 rounded-full border-[#1B2B36]/30 bg-white text-[#1B2B36] text-xs font-semibold gap-1.5"
                  >
                    <LayoutDashboard className="h-3.5 w-3.5 text-[#CEA369]" />
                    Glavni CMS
                  </Button>
                </Link>
              </>
            )}

            <div className="hidden sm:flex items-center gap-2 rounded-full border border-[#E8E4DE] bg-white px-3 py-1 text-xs">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              <span className="font-semibold text-[#1B2B36]">{user?.name}</span>
            </div>

            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={logout}
              className="h-9 rounded-full border-slate-300 bg-white text-slate-800 hover:bg-slate-100 text-xs font-semibold gap-1.5"
            >
              <LogOut className="h-3.5 w-3.5" />
              Odjava
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 sm:px-6 py-6 sm:py-10 space-y-8">
        {/* Clean statistika za korisnika: isključivo broj knjiga i skeniranih stranica */}
        <div className="mx-auto max-w-4xl space-y-6">
          <div className="text-center space-y-2">
            <h2 className="font-serif text-2xl sm:text-4xl font-bold text-[#1B2B36]">
              Pretraživanje digitalizirane građe
            </h2>
            <p className="text-xs sm:text-sm text-[#6B7280] max-w-2xl mx-auto">
              Postavite pitanje ili upišite prezime, mjesto ili pojam — sustav pretražuje sve obrađene i skenirane knjige te vraća točne navode stranica.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:gap-4 max-w-lg mx-auto">
            <div className="rounded-2xl border border-[#E8E4DE] bg-white px-4 py-3.5 text-center shadow-xs">
              <p className="font-serif text-2xl sm:text-3xl font-bold text-[#1B2B36]">
                {stats.totalBooks.toLocaleString("hr-HR")}
              </p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280] mt-0.5">
                Knjiga u bazi
              </p>
            </div>
            <div className="rounded-2xl border border-[#E8E4DE] bg-white px-4 py-3.5 text-center shadow-xs">
              <p className="font-serif text-2xl sm:text-3xl font-bold text-[#1B2B36]">
                {stats.totalScannedPages.toLocaleString("hr-HR")}
              </p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#6B7280] mt-0.5">
                Skeniranih stranica
              </p>
              {Number(stats.totalOcrPages || 0) > 0 && (
                <p className="text-[10px] font-mono text-[#6B7280] mt-0.5">
                  OCR: {Number(stats.totalOcrPages).toLocaleString("hr-HR")}
                </p>
              )}
            </div>
          </div>

          {/* Polje za pretragu */}
          <form
            onSubmit={handleSearch}
            className="rounded-3xl border-2 border-[#CEA369]/60 bg-white p-4 sm:p-5 shadow-md space-y-3"
          >
            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#6B7280]" />
                <Input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="npr. Gdje se spominje prezime Happ u Antunovcu?"
                  className="pl-10 h-12 rounded-2xl border-[#E8E4DE] bg-[#FBF9F6] text-sm sm:text-base"
                />
              </div>
              <Button
                type="submit"
                disabled={searching}
                className="h-12 px-6 rounded-2xl bg-[#1B2B36] hover:bg-[#1B2B36]/90 text-[#F2EFE9] border-2 border-[#CEA369] font-bold gap-2 shrink-0"
              >
                {searching ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin text-[#CEA369]" />
                    AI pretražuje…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 text-[#CEA369]" />
                    AI pretraga sadržaja knjiga
                  </>
                )}
              </Button>
            </div>

            {searchError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                <span>{searchError}</span>
              </div>
            )}
          </form>

          {/* Trenutačni lokalni rezultati u katalogu (< 100 ms) */}
          {query.trim().length >= 2 && (instantLoading || instantResults.length > 0) && (
            <div className="rounded-3xl border border-[#CEA369]/60 bg-white p-4 sm:p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E4DE] pb-2.5">
                <div className="flex items-center gap-2">
                  <Search className="h-4 w-4 text-[#D97706]" />
                  <h3 className="font-serif text-sm sm:text-base font-bold text-[#1B2B36]">
                    Trenutačni rezultati iz kataloga ({instantTotalMatches})
                  </h3>
                </div>
                <span className="font-mono text-[11px] text-[#6B7280]">
                  {instantLoading
                    ? "Tražim…"
                    : instantDurationMs !== null
                      ? `${instantDurationMs} ms`
                      : ""}
                </span>
              </div>
              {instantResults.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {instantResults.map((ib) => (
                    <div
                      key={`instant-${ib.id}`}
                      className="rounded-2xl border border-[#E8E4DE] bg-[#FBF9F6] p-3 flex items-start gap-3"
                    >
                      {ib.cover_url ? (
                        <img
                          src={ib.cover_url}
                          alt={ib.naslov}
                          className="h-16 w-12 rounded-lg object-cover border border-[#E8E4DE] shrink-0"
                        />
                      ) : (
                        <div className="h-16 w-12 rounded-lg bg-[#1B2B36] text-[#CEA369] flex items-center justify-center shrink-0">
                          <BookOpen className="h-4 w-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="font-serif text-xs font-bold text-[#1B2B36] line-clamp-2">
                          {ib.naslov}
                        </p>
                        {(ib.autor || ib.godina) && (
                          <p className="text-[11px] text-[#6B7280] truncate">
                            {[ib.autor, ib.godina].filter(Boolean).join(" • ")}
                          </p>
                        )}
                        <div className="flex flex-wrap gap-1">
                          {ib.matchedIn.map((tag) => (
                            <span
                              key={tag}
                              className="rounded-full bg-amber-100 border border-[#CEA369]/60 px-1.5 py-0.2 text-[9px] font-bold text-[#7C2D12]"
                            >
                              {tag}
                            </span>
                          ))}
                        </div>
                        {Array.isArray(ib.pageMatches) && ib.pageMatches.length > 0 && (
                          <div className="text-[11px] text-[#7C2D12] font-medium space-y-0.5">
                            <p className="truncate">
                              {ib.pageMatches.some((pm) => pm.printed_page_label)
                                ? `Str. u knjizi: ${ib.pageMatches
                                    .map((pm) =>
                                      pm.printed_page_label
                                        ? pm.pdf_page
                                          ? `${pm.printed_page_label} (PDF ${pm.pdf_page})`
                                          : pm.printed_page_label
                                        : pm.pdf_page
                                          ? `PDF ${pm.pdf_page}`
                                          : ""
                                    )
                                    .filter(Boolean)
                                    .join(", ")}`
                                : ib.pageMatches.some((pm) => pm.pdf_page)
                                  ? `PDF str.: ${ib.pageMatches
                                      .map((pm) => pm.pdf_page)
                                      .filter(Boolean)
                                      .join(", ")}`
                                  : `${ib.matchedPageCount || ib.pageMatches.length} podudarnih stranica`}
                            </p>
                            {ib.pageMatches[0]?.snippet && (
                              <p className="text-[10px] text-[#6B7280] line-clamp-2 italic">
                                {ib.pageMatches[0].snippet}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Napredak AI pretrage */}
          {searching && (
            <div className="rounded-3xl border-2 border-[#CEA369]/70 bg-white p-4 sm:p-5 shadow-xs space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-[#1B2B36]">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-[#D97706]" />
                  Pretražujem sadržaj digitaliziranih knjiga putem Google File Searcha…
                </span>
                <span className="font-mono text-xs text-[#6B7280]">
                  {(searchElapsedMs / 1000).toFixed(1).replace(".", ",")} s (obično 2–4 s)
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E8E4DE]">
                <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-[#1B2B36] via-[#CEA369] to-[#1B2B36]" />
              </div>
            </div>
          )}

          {/* Rezultat pretrage */}
          {searchResult && (
            <div className="space-y-5">
              <div className="rounded-3xl border border-[#E8E4DE] bg-white p-5 sm:p-6 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8E4DE] pb-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[#CEA369]" />
                    <h3 className="font-serif text-lg font-bold text-[#1B2B36]">
                      Rezultat pretrage
                    </h3>
                  </div>
                  <Badge
                    variant="outline"
                    className={
                      searchResult.canSeePdfPages
                        ? "text-xs border-amber-400 bg-amber-50 text-amber-900"
                        : "text-xs border-[#E8E4DE] bg-[#FBF9F6] text-[#1B2B36]"
                    }
                  >
                    {searchResult.canSeePdfPages ? "Stranice: knjiga + PDF" : "Stranica u knjizi"}
                  </Badge>
                </div>

                <div className="whitespace-pre-wrap text-sm sm:text-[15px] leading-relaxed text-[#1B2B36]">
                  {renderTextWithHighlightedPages(searchResult.answer)}
                </div>

                {!searchResult.canSeePdfPages && (
                  <p className="text-xs italic text-[#6B7280]">
                    Prikazan je sažeti opis i broj stranice u knjizi. Za uvid u cjeloviti tekst ili presliku stranice obratite se knjižnici Društva.
                  </p>
                )}

                <div className="pt-2 border-t border-[#E8E4DE] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6B7280]">
                  <span>
                    Odgovor generiran za{" "}
                    {(((searchResult.duration_ms ?? searchResult.tookMs) || 0) / 1000)
                      .toFixed(1)
                      .replace(".", ",")}{" "}
                    s
                  </span>
                  {isAdmin && (
                    <span className="font-mono">
                      {searchResult.model_used || searchResult.model}
                    </span>
                  )}
                </div>
              </div>

              {/* Pronađene knjige */}
              {searchResult.matchedBooks.length > 0 && (
                <div className="space-y-3">
                  <h4 className="font-serif text-base font-bold text-[#1B2B36]">
                    Korištene knjige ({searchResult.matchedBooks.length})
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {searchResult.matchedBooks.map((mb) => (
                      <div
                        key={mb.id}
                        className="rounded-2xl border border-[#E8E4DE] bg-white p-3.5 flex items-start gap-3 shadow-xs"
                      >
                        {mb.cover_url ? (
                          <img
                            src={mb.cover_url}
                            alt={mb.naslov}
                            className="h-20 w-14 rounded-lg object-cover border border-[#E8E4DE] shrink-0"
                          />
                        ) : (
                          <div className="h-20 w-14 rounded-lg bg-[#F2EFE9] border border-[#E8E4DE] flex items-center justify-center shrink-0 text-[#6B7280]">
                            <BookOpen className="h-5 w-5" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="font-serif text-sm font-bold text-[#1B2B36] line-clamp-2">
                            {mb.naslov}
                          </p>
                          {(mb.autor || mb.godina) && (
                            <p className="text-xs text-[#6B7280] truncate">
                              {[mb.autor, mb.godina].filter(Boolean).join(" • ")}
                            </p>
                          )}
                          {mb.pageReferences.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-1">
                              {mb.pageReferences.slice(0, 6).map((ref, idx) => (
                                <span
                                  key={idx}
                                  className="rounded border border-[#CEA369]/70 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1B2B36]"
                                >
                                  {ref}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Citirani odlomci (vidljivo isključivo članovima tijela Društva / moderatorima / administratoru) */}
              {searchResult.canSeePdfPages && searchResult.sources.length > 0 && (
                <div className="space-y-3">
                  <h4 className="font-serif text-base font-bold text-[#1B2B36]">
                    Citirani odlomci iz građe ({searchResult.sources.length})
                  </h4>
                  <div className="space-y-3">
                    {searchResult.sources.map((src) => (
                      <div
                        key={src.index}
                        className="rounded-2xl border border-[#E8E4DE] bg-white p-4 space-y-2 shadow-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <FileText className="h-4 w-4 text-[#CEA369] shrink-0" />
                            <span className="text-xs font-bold text-[#1B2B36]">
                              {src.book?.naslov || src.title}
                            </span>
                          </div>
                          {src.pageReferences.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {src.pageReferences.map((ref, idx) => (
                                <span
                                  key={idx}
                                  className="rounded border border-[#CEA369] bg-amber-100/80 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1B2B36]"
                                >
                                  {ref}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <p className="text-xs text-[#1B2B36]/90 whitespace-pre-wrap leading-relaxed bg-[#FBF9F6] rounded-xl p-3 border border-[#E8E4DE]">
                          {renderTextWithHighlightedPages(src.text)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ==================== ADMINISTRATORSKI NADZOR I METRIKE ==================== */}
        {isAdmin && (
          <section className="pt-6 border-t-2 border-[#CEA369]/40 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#1B2B36] flex items-center gap-2">
                  <Activity className="h-5 w-5 text-[#CEA369]" />
                  Administratorski nadzor knjižnice u realnom vremenu
                </h2>
                <p className="text-xs text-[#6B7280]">
                  Vidljivo isključivo administratoru — praćenje aktivnih korisnika, povijest svih pretraga i pristupnice za članstvo.
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => loadAdminTelemetry()}
                className="h-9 rounded-full border-[#E8E4DE] bg-white text-xs font-semibold gap-1.5"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Osvježi nadzor
              </Button>
            </div>

            {/* Puna admin statistika */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: "Knjiga u bazi", value: telemetry?.stats.totalBooks ?? stats.totalBooks },
                {
                  label: "Skeniranih (izvorne)",
                  value: telemetry?.stats.totalScannedPages ?? stats.totalScannedPages,
                },
                {
                  label: "OCR stranice",
                  value: telemetry?.stats.totalOcrPages ?? stats.totalOcrPages ?? 0,
                },
                {
                  label: "Spojeni uživo",
                  value: telemetry?.stats.onlineCount ?? 0,
                  highlight: true,
                },
                {
                  label: "Pretražuju sada",
                  value: telemetry?.stats.searchingCount ?? 0,
                  highlight: true,
                },
                {
                  label: "Ukupno pretraga",
                  value: telemetry?.stats.totalSearches ?? 0,
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="rounded-2xl border border-[#E8E4DE] bg-white p-3.5 text-center shadow-xs"
                >
                  <p
                    className={`font-serif text-xl sm:text-2xl font-bold ${
                      item.highlight && Number(item.value) > 0
                        ? "text-emerald-700"
                        : "text-[#1B2B36]"
                    }`}
                  >
                    {Number(item.value).toLocaleString("hr-HR")}
                  </p>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280] mt-1">
                    {item.label}
                  </p>
                </div>
              ))}
            </div>

            {/* Usklađivanje broja skeniranih i OCR stranica iz alata za skeniranje */}
            <form
              onSubmit={handleSaveScannerStats}
              className="rounded-2xl border border-[#E8E4DE] bg-white p-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3 shadow-2xs"
            >
              <div className="space-y-1">
                <p className="text-xs font-bold text-[#1B2B36]">
                  Broj skeniranih stranica iz alata za obradu (katalog upisano:{" "}
                  <span className="font-mono">
                    {telemetry?.stats.booksWithPageCount ?? 0}/
                    {(telemetry?.stats.booksWithPageCount ?? 0) +
                      (telemetry?.stats.booksMissingPageCount ?? 0)}
                  </span>{" "}
                  knjiga, zbroj kataloga:{" "}
                  <span className="font-mono">
                    {Number(telemetry?.stats.catalogScannedPages ?? 0).toLocaleString("hr-HR")}
                  </span>
                  )
                </p>
                <p className="text-[11px] text-[#6B7280]">
                  Ako sve knjige u katalogu nemaju pojedinačni metapodatak stranica, ovdje su trajno pohranjeni zbirni brojači iz alata za skeniranje.
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-2 shrink-0">
                <div className="space-y-1">
                  <Label htmlFor="admin-source-pages" className="text-[10px] uppercase">
                    Izvorne str.
                  </Label>
                  <Input
                    id="admin-source-pages"
                    value={sourcePagesDraft}
                    onChange={(e) => setSourcePagesDraft(e.target.value)}
                    className="h-8 w-28 font-mono text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="admin-ocr-pages" className="text-[10px] uppercase">
                    OCR str.
                  </Label>
                  <Input
                    id="admin-ocr-pages"
                    value={ocrPagesDraft}
                    onChange={(e) => setOcrPagesDraft(e.target.value)}
                    className="h-8 w-28 font-mono text-xs"
                  />
                </div>
                <Button
                  type="submit"
                  size="sm"
                  disabled={savingScannerStats}
                  className="h-8 rounded-full bg-[#1B2B36] text-[#F2EFE9] border border-[#CEA369] hover:bg-[#1B2B36]/90 text-xs font-bold px-3.5"
                >
                  {savingScannerStats ? "Spremam…" : "Spremi brojač"}
                </Button>
              </div>
            </form>

            {/* Članstva na čekanju odobrenja */}
            {telemetry && telemetry.pendingApplications.length > 0 && (
              <div className="rounded-3xl border-2 border-amber-300 bg-amber-50/70 p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-serif text-lg font-bold text-[#1B2B36] flex items-center gap-2">
                    <UserCheck className="h-5 w-5 text-amber-700" />
                    Nove pristupnice koje čekaju uplatu i odobrenje ({telemetry.pendingApplications.length})
                  </h3>
                </div>
                <div className="space-y-2.5">
                  {telemetry.pendingApplications.map((app) => (
                    <div
                      key={app.id}
                      className="rounded-2xl border border-amber-200 bg-white p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Link
                            href={`/members/${app.id}`}
                            className="font-serif font-bold text-sm text-[#1B2B36] hover:underline"
                          >
                            {app.name}
                          </Link>
                          <Badge variant="outline" className="font-mono text-[10px]">
                            Br. {app.registryNumber || app.membershipNumber || "—"}
                          </Badge>
                          <Badge
                            className={
                              app.paymentsCount > 0
                                ? "bg-emerald-100 text-emerald-900 border border-emerald-300"
                                : "bg-amber-100 text-amber-900 border border-amber-300"
                            }
                          >
                            {app.paymentsCount > 0
                              ? `Evidentirana uplata (${app.paymentsCount})`
                              : "Čeka uplatu članarine"}
                          </Badge>
                        </div>
                        <p className="text-xs text-[#6B7280]">
                          {app.email}
                          {app.phone ? ` • ${app.phone}` : ""}
                          {app.createdAt
                            ? ` • Prijavljeno: ${formatDateTimeDMY(app.createdAt)}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Link href={`/members/${app.id}`}>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-9 rounded-full text-xs"
                          >
                            Karton člana
                          </Button>
                        </Link>
                        <Button
                          type="button"
                          size="sm"
                          disabled={approvingMemberId === app.id}
                          onClick={() => handleApproveMember(app.id, app.name)}
                          className="h-9 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold gap-1.5"
                        >
                          {approvingMemberId === app.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                          Odobri pristup i aktiviraj članstvo
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Korisnici spojeni u realnom vremenu */}
              <div className="rounded-3xl border border-[#E8E4DE] bg-white p-5 shadow-xs space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-serif text-lg font-bold text-[#1B2B36] flex items-center gap-2">
                    <Radio className="h-4 w-4 text-emerald-600" />
                    Spojeni na bazu uživo ({telemetry?.onlineUsers.length ?? 0})
                  </h3>
                  <span className="text-[11px] text-[#6B7280]">osvježava se svakih 10 s</span>
                </div>

                {!telemetry || telemetry.onlineUsers.length === 0 ? (
                  <p className="text-xs text-[#6B7280] py-6 text-center">
                    Trenutačno nema drugih aktivnih korisnika u knjižnici.
                  </p>
                ) : (
                  <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                    {telemetry.onlineUsers.map((u) => (
                      <div
                        key={u.session_key}
                        className="rounded-2xl border border-[#E8E4DE] bg-[#FBF9F6] p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-[#1B2B36] truncate">
                              {u.user_name}
                            </p>
                            {u.user_email && (
                              <p className="text-[11px] text-[#6B7280] truncate">
                                {u.user_email}
                              </p>
                            )}
                          </div>
                          <Badge
                            className={
                              u.status === "searching"
                                ? "bg-amber-100 text-amber-900 border border-amber-300 shrink-0"
                                : "bg-emerald-100 text-emerald-900 border border-emerald-300 shrink-0"
                            }
                          >
                            {u.status === "searching" ? "Pretražuje sada" : "Spojen"}
                          </Badge>
                        </div>
                        {(u.current_query || u.last_query) && (
                          <p className="text-xs text-[#1B2B36] bg-white rounded-lg px-2.5 py-1.5 border border-[#E8E4DE]">
                            <span className="font-semibold text-[#6B7280]">
                              {u.current_query ? "Trenutni upit: " : "Zadnji upit: "}
                            </span>
                            „{u.current_query || u.last_query}”
                          </p>
                        )}
                        <p className="text-[10px] text-[#6B7280] flex items-center gap-1">
                          <Clock className="h-3 w-3" />
                          Zadnja aktivnost: {formatDateTimeDMY(u.last_seen_at)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Povijest svih pretraga */}
              <div className="rounded-3xl border border-[#E8E4DE] bg-white p-5 shadow-xs space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-serif text-lg font-bold text-[#1B2B36] flex items-center gap-2">
                    <History className="h-4 w-4 text-[#CEA369]" />
                    Povijest pretraga
                  </h3>
                  <Input
                    value={historyFilter}
                    onChange={(e) => {
                      const val = e.target.value
                      setHistoryFilter(val)
                      loadAdminTelemetry(val)
                    }}
                    placeholder="Filtriraj po upitu ili korisniku…"
                    className="h-8 w-full sm:w-56 text-xs"
                  />
                </div>

                {!telemetry || telemetry.searchHistory.length === 0 ? (
                  <p className="text-xs text-[#6B7280] py-6 text-center">
                    Nema zabilježenih pretraga.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
                    {telemetry.searchHistory.map((h) => (
                      <div
                        key={h.id}
                        className="rounded-2xl border border-[#E8E4DE] bg-[#FBF9F6] p-3 space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-[#6B7280]">
                          <span className="font-bold text-[#1B2B36]">{h.user_name}</span>
                          <span className="font-mono">
                            {formatDateTimeDMY(h.created_at)}
                          </span>
                        </div>
                        <p className="text-xs font-medium text-[#1B2B36]">„{h.query}”</p>
                        <div className="flex flex-wrap items-center gap-2 text-[10px] text-[#6B7280]">
                          {h.filtered_book_title && (
                            <span>Knjiga: {h.filtered_book_title}</span>
                          )}
                          <span>Izvora: {h.sources_count}</span>
                          <span>{h.took_ms} ms</span>
                          {h.model_used && <span className="font-mono">{h.model_used}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
  )
}
