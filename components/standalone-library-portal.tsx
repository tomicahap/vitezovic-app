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

interface PublicStats {
  totalBooks: number
  totalScannedPages: number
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
  failoverOccurred?: boolean
  failoverNote?: string | null
  tookMs: number
  filteredDocName: string | null
  filteredBook: { id: number; naslov: string; autor: string | null; godina: string | null } | null
  sources: SearchSource[]
  matchedBooks: MatchedBook[]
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
    /(Fizička\s+knjiga:\s*str\.\s*[^|\n;)]+\|\s*PDF:\s*str\.\s*\d+|\bstr\.\s*\d+(?:\s*[-–]\s*\d+)?)/gi
  const parts = text.split(pattern)
  if (parts.length === 1) return text

  return parts.map((part, idx) => {
    if (!part) return null
    const isPageCitation = /^Fizička\s+knjiga:/i.test(part) || /^str\.\s*\d+/i.test(part)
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
    societyName: "Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”",
    logoUrl: null,
  })
  const [books, setBooks] = useState<BookOption[]>([])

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
  const [applyForm, setApplyForm] = useState(EMPTY_APPLICATION_FORM)
  const [applyError, setApplyError] = useState("")
  const [applySuccessBanner, setApplySuccessBanner] = useState("")
  const [isApplying, setIsApplying] = useState(false)

  // AI search state
  const [query, setQuery] = useState("")
  const [selectedDocName, setSelectedDocName] = useState("")
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [searchResult, setSearchResult] = useState<AiSearchResponse | null>(null)

  // Admin monitoring state
  const [telemetry, setTelemetry] = useState<AdminTelemetryData | null>(null)
  const [historyFilter, setHistoryFilter] = useState("")
  const [approvingMemberId, setApprovingMemberId] = useState<number | null>(null)
  const [syncingGoogle, setSyncingGoogle] = useState(false)

  const sessionKeyRef = useRef<string>("")
  const searchingRef = useRef<boolean>(false)
  const queryRef = useRef<string>("")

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

  const loadBooks = useCallback(async () => {
    if (!isAuthenticated || user?.isTempPassword) return
    try {
      const res = await fetch("/api/knjiznica/books", { cache: "no-store" })
      if (res.ok) {
        const data = await res.json()
        setBooks(Array.isArray(data?.books) ? data.books : [])
      }
    } catch {}
  }, [isAuthenticated, user?.isTempPassword])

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
          setTelemetry(await res.json())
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
      loadBooks()
      loadPublicStats()
    }
  }, [isAuthenticated, user?.isTempPassword, loadBooks, loadPublicStats])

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

  const googleBooks = useMemo(
    () => books.filter((b) => Boolean(b.google_file_search_doc_name?.trim())),
    [books]
  )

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

  const handleApplyMembershipSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setApplyError("")

    if (!applyForm.name.trim() || !applyForm.email.trim()) {
      setApplyError("Ime i prezime te adresa e-pošte su obvezna polja.")
      return
    }
    if (!applyForm.statuteAccepted) {
      setApplyError(
        "Morate označiti da prihvaćate Statut, etički kodeks te prava i obveze člana Društva."
      )
      return
    }

    setIsApplying(true)
    try {
      const res = await fetch("/api/knjiznica/apply-membership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(applyForm),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setApplyError(data?.error || "Slanje pristupnice nije uspjelo.")
        return
      }
      setShowApplyModal(false)
      setApplyForm(EMPTY_APPLICATION_FORM)
      setApplySuccessBanner(
        data?.message ||
          "Pristupnica je uspješno zaprimljena. Podaci za uplatu članarine poslani su na Vašu e-poštu."
      )
      toast.success("Pristupnica je uspješno poslana!")
    } catch {
      setApplyError("Mrežna pogreška pri slanju pristupnice. Pokušajte ponovno.")
    } finally {
      setIsApplying(false)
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
    try {
      const res = await fetch("/api/knjiznica/ai-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: trimmed,
          google_doc_name: selectedDocName || null,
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
        `Sinkronizacija završena: ukupno ${data.totalInStore || 0} knjiga u spremištu (novoupisanih: ${data.created || 0}, ažuriranih: ${data.updated || 0}).`
      )
      await Promise.all([loadPublicStats(), loadBooks(), loadAdminTelemetry()])
    } catch {
      toast.error("Mrežna pogreška prilikom sinkronizacije.")
    } finally {
      setSyncingGoogle(false)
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
                      setApplyError("")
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

            <form onSubmit={handleApplyMembershipSubmit} className="flex flex-col flex-1 min-h-0">
              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
                {applyError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                    <span>{applyError}</span>
                  </div>
                )}

                <div className="rounded-xl border border-[#CEA369]/50 bg-amber-50/60 px-4 py-2.5 text-xs text-[#1B2B36]">
                  <strong>Automatsko numeriranje:</strong> Redni broj upisa i broj u matici automatski se nastavljaju na postojeći registar članova nakon predaje pristupnice.
                </div>

                {/* Osobni podaci */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="app-name">Ime i prezime *</Label>
                    <Input
                      id="app-name"
                      required
                      value={applyForm.name}
                      onChange={(e) => setApplyForm((p) => ({ ...p, name: e.target.value }))}
                      placeholder="npr. Ivan Horvat"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="app-maiden">Djevojačko prezime</Label>
                    <Input
                      id="app-maiden"
                      value={applyForm.maidenName}
                      onChange={(e) => setApplyForm((p) => ({ ...p, maidenName: e.target.value }))}
                      placeholder="ako je primjenjivo"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="app-email">E-mail adresa *</Label>
                    <Input
                      id="app-email"
                      type="email"
                      required
                      value={applyForm.email}
                      onChange={(e) => setApplyForm((p) => ({ ...p, email: e.target.value }))}
                      placeholder="ime.prezime@domena.hr"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="app-oib">OIB</Label>
                    <Input
                      id="app-oib"
                      value={applyForm.oib}
                      onChange={(e) => setApplyForm((p) => ({ ...p, oib: e.target.value }))}
                      placeholder="11 znamenki"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <DateOrYearInput
                      id="app-birthDate"
                      label="Datum rođenja (DD/MM/GGGG)"
                      value={applyForm.birthDate}
                      onChange={(val) => setApplyForm((p) => ({ ...p, birthDate: val }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="app-birthPlace">Mjesto rođenja</Label>
                    <Input
                      id="app-birthPlace"
                      value={applyForm.birthPlace}
                      onChange={(e) => setApplyForm((p) => ({ ...p, birthPlace: e.target.value }))}
                      placeholder="npr. Zagreb"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="app-birthCountry">Država rođenja</Label>
                    <Input
                      id="app-birthCountry"
                      value={applyForm.birthCountry}
                      onChange={(e) => setApplyForm((p) => ({ ...p, birthCountry: e.target.value }))}
                      placeholder="npr. Hrvatska"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="app-phone">Mobitel</Label>
                    <Input
                      id="app-phone"
                      value={applyForm.phone}
                      onChange={(e) => setApplyForm((p) => ({ ...p, phone: e.target.value }))}
                      placeholder="+385 9x xxx xxxx"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="app-landline">Fiksni telefon</Label>
                    <Input
                      id="app-landline"
                      value={applyForm.landlinePhone}
                      onChange={(e) =>
                        setApplyForm((p) => ({ ...p, landlinePhone: e.target.value }))
                      }
                      placeholder="+385 1 xxx xxxx"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="app-address">Adresa stanovanja (ulica, kućni broj, poštanski broj i grad)</Label>
                    <Input
                      id="app-address"
                      value={applyForm.address}
                      onChange={(e) => setApplyForm((p) => ({ ...p, address: e.target.value }))}
                      placeholder="npr. Ilica 1, 10000 Zagreb"
                    />
                  </div>
                </div>

                {/* Stručni i rodoslovni podaci */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E8E4DE]">
                  <div className="space-y-1.5">
                    <Label htmlFor="app-occupation">Zanimanje / struka</Label>
                    <Input
                      id="app-occupation"
                      value={applyForm.occupation}
                      onChange={(e) => setApplyForm((p) => ({ ...p, occupation: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="app-languages">Strani jezici</Label>
                    <Input
                      id="app-languages"
                      value={applyForm.foreignLanguages}
                      onChange={(e) =>
                        setApplyForm((p) => ({ ...p, foreignLanguages: e.target.value }))
                      }
                      placeholder="npr. engleski, njemački, latinski"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="app-workExp">Radno iskustvo</Label>
                    <Textarea
                      id="app-workExp"
                      rows={2}
                      value={applyForm.workExperience}
                      onChange={(e) =>
                        setApplyForm((p) => ({ ...p, workExperience: e.target.value }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="app-hobbies">Hobiji, interesi i vještine</Label>
                    <Textarea
                      id="app-hobbies"
                      rows={2}
                      value={applyForm.hobbiesSkills}
                      onChange={(e) =>
                        setApplyForm((p) => ({ ...p, hobbiesSkills: e.target.value }))
                      }
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="app-research">
                      Istraživačka područja (prezimena i zemljopisni krajevi, odvojeno zarezom)
                    </Label>
                    <Input
                      id="app-research"
                      value={applyForm.researchAreas}
                      onChange={(e) =>
                        setApplyForm((p) => ({ ...p, researchAreas: e.target.value }))
                      }
                      placeholder="npr. Kovačević (Lika), Horvat (Međimurje)"
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="app-note">Dodatna napomena</Label>
                    <Textarea
                      id="app-note"
                      rows={2}
                      value={applyForm.note}
                      onChange={(e) => setApplyForm((p) => ({ ...p, note: e.target.value }))}
                    />
                  </div>
                </div>

                {/* Obvezna suglasnost sa Statutom i etičkim kodeksom */}
                <div className="rounded-2xl border-2 border-[#1B2B36]/20 bg-[#FBF9F6] p-4 space-y-2">
                  <div className="flex items-start gap-3">
                    <Checkbox
                      id="app-statute"
                      checked={applyForm.statuteAccepted}
                      onCheckedChange={(checked) =>
                        setApplyForm((p) => ({ ...p, statuteAccepted: Boolean(checked) }))
                      }
                      className="mt-0.5 border-[#1B2B36]"
                    />
                    <Label
                      htmlFor="app-statute"
                      className="text-xs sm:text-sm font-semibold text-[#1B2B36] leading-relaxed cursor-pointer"
                    >
                      Prihvaćam Statut, etički kodeks te prava i obveze člana Hrvatskog rodoslovnog društva &quot;Pavao Ritter Vitezović&quot;.
                    </Label>
                  </div>
                  <p className="pl-7 text-[11px] text-[#6B7280] leading-relaxed">
                    Dokumente (Statut, etički kodeks te prava i obveze člana) možete pronaći i pročitati na službenim mrežnim stranicama Društva:{" "}
                    <a
                      href="https://www.rodoslovlje.hr"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-[#1F77C5] underline inline-flex items-center gap-0.5"
                    >
                      www.rodoslovlje.hr
                      <ExternalLink className="h-3 w-3" />
                    </a>
                    .
                  </p>
                </div>
              </div>

              <ModalActionFooter
                right={
                  <>
                    <CloseActionButton
                      label="Odustani"
                      onClick={() => setShowApplyModal(false)}
                    />
                    <SaveActionButton
                      type="submit"
                      label="Pošalji pristupnicu"
                      loading={isApplying}
                      loadingLabel="Slanje pristupnice…"
                    />
                  </>
                }
              />
            </form>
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
                    Pretraživanje…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 text-[#CEA369]" />
                    Pretraži sadržaj
                  </>
                )}
              </Button>
            </div>

            {googleBooks.length > 0 && (
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                <label
                  htmlFor="standalone-book-filter"
                  className="text-xs font-semibold text-[#6B7280] shrink-0"
                >
                  Ograniči na knjigu (opcionalno):
                </label>
                <select
                  id="standalone-book-filter"
                  value={selectedDocName}
                  onChange={(e) => setSelectedDocName(e.target.value)}
                  className="flex-1 h-9 rounded-xl border border-[#E8E4DE] bg-[#FBF9F6] px-3 text-xs text-[#1B2B36] focus:outline-none focus:ring-2 focus:ring-[#CEA369]"
                >
                  <option value="">Sve digitalne knjige ({googleBooks.length})</option>
                  {googleBooks.map((b) => (
                    <option
                      key={b.id}
                      value={b.google_file_search_doc_name || ""}
                    >
                      {b.naslov}
                      {b.autor ? ` — ${b.autor}` : ""}
                      {b.godina ? ` (${b.godina})` : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {searchError && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                <span>{searchError}</span>
              </div>
            )}
          </form>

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
                  {searchResult.filteredBook && (
                    <Badge variant="outline" className="text-xs border-[#CEA369]">
                      Knjiga: {searchResult.filteredBook.naslov}
                    </Badge>
                  )}
                </div>

                <div className="whitespace-pre-wrap text-sm sm:text-[15px] leading-relaxed text-[#1B2B36]">
                  {renderTextWithHighlightedPages(searchResult.answer)}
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

              {/* Citirani odlomci */}
              {searchResult.sources.length > 0 && (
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
                  label: "Skeniranih stranica",
                  value: telemetry?.stats.totalScannedPages ?? stats.totalScannedPages,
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
                  label: "Pretraga danas",
                  value: telemetry?.stats.searchesToday ?? 0,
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
