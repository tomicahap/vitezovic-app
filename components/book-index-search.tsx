"use client"

import React, { FormEvent, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Cloud,
  Coins,
  Copy,
  ExternalLink,
  FileSearch,
  History,
  Info,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  StickyNote,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { useAuth } from "@/contexts/auth-context"
import { formatDateTimeDMY } from "@/lib/utils"
import {
  CloseActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"

type SearchMode = "auto" | "exact" | "descriptive"

interface SearchResultItem {
  book_code: string | null
  book_title: string
  author: string
  year: number | null
  book_page: number
  pages?: number[]
  book_section?: string | null
  ai_summary: string
  kwic_excerpt?: string | null
  raw_excerpt?: string | null
  buy_or_borrow_url: string | null
  relevance_score: number
  match_percent: number
  match_type: string
  catalog_book_id?: number | null
  catalog_broj?: number | null
  is_digital_only?: boolean
  loan_member_name?: string | null
  missing_from_collection?: boolean
}

interface BookOccurrenceSummary {
  key: string
  book_code: string | null
  book_title: string
  author: string
  year: number | null
  pages: number[]
  sections: string[]
  hit_count: number
  best_match_percent: number
  catalog_book_id: number | null
  catalog_broj: number | null
  is_digital_only: boolean
}

interface SearchResponse {
  query: string
  mode: SearchMode
  requested_mode?: SearchMode
  min_similarity: number
  requested_min_similarity?: number
  filtered_out_count: number
  ai_enabled: boolean
  model_used: string | null
  took_ms: number
  fallback_applied?: boolean
  fallback_note?: string | null
  ai_overview?: {
    summary: string
    model: string
    cached: boolean
    usage?: { inputTokens: number; outputTokens: number; totalTokens: number }
  } | null
  occurrences?: BookOccurrenceSummary[]
  results: SearchResultItem[]
}

interface RecentQueryItem {
  query_text: string
  search_mode: SearchMode
  min_similarity: number
}

interface StatusInfo {
  configured: boolean
  enabled: boolean
  defaultMode: SearchMode
  defaultMinSimilarity: number
  online: boolean
  totalBooks: number
  totalPages: number
  totalChunks?: number
  userQuota?: {
    allowed: boolean
    usedToday: number
    dailyLimit: number
    remaining: number | null
    isAdmin: boolean
  }
  recentUserQueries?: RecentQueryItem[]
}

interface IndexedBook {
  id: string
  book_code: string | null
  book_title: string
  author: string
  year: number | null
  page_count: number | null
  chunk_count: number | null
  buy_or_borrow_url: string | null
  indexed_at: string | null
  catalog_book_id?: number | null
  catalog_broj?: number | null
  is_digital_only?: boolean
  is_digitized?: boolean
  in_ai_index?: boolean
  loan_member_name?: string | null
  missing_from_collection?: boolean
  source?: "ai_service" | "catalog"
}

interface BooksListResponse {
  configured: boolean
  enabled: boolean
  online: boolean
  supported: boolean
  totalBooks: number
  totalPages: number
  totalChunks: number
  books: IndexedBook[]
}

interface AdminTelemetryResponse {
  config: {
    enabled: boolean
    apiUrl: string
    serviceTokenConfigured: boolean
    serviceTokenMasked: string | null
    adminTokenConfigured: boolean
    adminTokenMasked: string | null
    defaultMode: SearchMode
    defaultMinSimilarity: number
    dailyUserQueryLimit: number
    dailyTokenWarningThreshold: number
    source: "database" | "env" | "none"
  }
  status: {
    online: boolean
    totalBooks: number
    totalPages: number
    totalChunks: number
  } | null
  localUsage: {
    searchesToday: number
    searches30d: number
    searchesTotal: number
    tokensToday: number
    inputTokensToday: number
    outputTokensToday: number
    tokens30d: number
    tokensTotal: number
    exactCount: number
    estimatedCount: number
    totalCostUsd: number
    dailyUserQueryLimit: number
    dailyTokenWarningThreshold: number
    tokenWarningExceeded: boolean
    byModel: Array<{ model: string; searches: number; totalTokens: number }>
    byUser: Array<{
      userRef: string
      searchesToday: number
      searchesTotal: number
      tokensToday: number
      tokensTotal: number
    }>
    recentLogs: Array<{
      id: number
      user_ref: string
      query_text: string
      search_mode: string
      min_similarity: number
      results_count: number
      filtered_out_count: number
      model_used: string
      took_ms: number
      input_tokens: number
      output_tokens: number
      total_tokens: number
      is_estimated: boolean
      estimated_cost_usd: number | null
      created_at: string
    }>
  }
  upstreamUsage: Record<string, any> | null
  upstreamSearchLogs: {
    total_searches_today: number
    total_searches_all_time: number
    logs: Array<{
      id: string
      query_text: string
      search_mode: string
      min_similarity: number
      results_count: number
      filtered_out_count: number
      model_used: string | null
      took_ms: number
      caller_user_ref: string | null
      created_at: string | null
    }>
  } | null
  geminiSystem: {
    usedToday: number
    dailyLimit: number
    remainingTotal: number
    reservedForOperational: number
    configuredModel: string
    inputTokensToday: number
    outputTokensToday: number
    totalTokensToday: number
    requestsMonth: number
    inputTokensMonth: number
    outputTokensMonth: number
    totalTokensMonth: number
  }
}

interface EditableInquiryOption {
  id: number
  subject: string
  requester_name: string
  status: string
  inquiry_date: string
}

const MODE_OPTIONS: Array<{ value: SearchMode; label: string }> = [
  { value: "auto", label: "Automatski" },
  { value: "exact", label: "Točan podatak" },
  { value: "descriptive", label: "Opisno" },
]

const SIMILARITY_PRESETS = [50, 65, 80]

const MATCH_TYPE_LABELS: Record<string, string> = {
  exact: "Točan pojam",
  hybrid: "Hibridno",
  descriptive: "Opisno",
}

function similarityBadgeClass(pct: number): string {
  if (pct >= 80) return "bg-emerald-50 border-emerald-200 text-emerald-800"
  if (pct >= 65) return "bg-blue-50 border-blue-200 text-blue-800"
  return "bg-amber-50 border-amber-200 text-amber-800"
}

function formatNum(n: number): string {
  return Number(n || 0).toLocaleString("hr-HR")
}

function stripDiacriticsClient(str: string): string {
  return str
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
}

function renderHighlightedText(text: string, query: string): React.ReactNode {
  const cleanText = String(text || "")
  if (!cleanText) return null
  const tokens = Array.from(
    new Set(
      String(query || "")
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 3)
    )
  )
  if (tokens.length === 0) return cleanText

  const normTokens = tokens.map(stripDiacriticsClient).filter(Boolean)
  if (normTokens.length === 0) return cleanText

  // Map each character index in normalized text back to original string index
  const normChars: string[] = []
  const origIndices: number[] = []
  for (let i = 0; i < cleanText.length; i++) {
    const stripped = stripDiacriticsClient(cleanText[i])
    for (let j = 0; j < stripped.length; j++) {
      normChars.push(stripped[j])
      origIndices.push(i)
    }
  }
  const normText = normChars.join("")
  const ranges: Array<[number, number]> = []

  for (const tok of normTokens) {
    let start = 0
    while (start < normText.length) {
      const idx = normText.indexOf(tok, start)
      if (idx === -1) break
      const origStart = origIndices[idx]
      const origEnd = origIndices[Math.min(idx + tok.length - 1, origIndices.length - 1)] + 1
      ranges.push([origStart, origEnd])
      start = idx + tok.length
    }
  }

  if (ranges.length === 0) return cleanText
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const merged: Array<[number, number]> = []
  for (const r of ranges) {
    const prev = merged[merged.length - 1]
    if (prev && r[0] <= prev[1]) {
      prev[1] = Math.max(prev[1], r[1])
    } else {
      merged.push([r[0], r[1]])
    }
  }

  const nodes: React.ReactNode[] = []
  let cursor = 0
  merged.forEach(([s, e], i) => {
    if (s > cursor) nodes.push(cleanText.slice(cursor, s))
    nodes.push(
      <mark
        key={`hl-${i}`}
        className="rounded bg-amber-200/70 px-0.5 text-foreground font-semibold"
      >
        {cleanText.slice(s, e)}
      </mark>
    )
    cursor = e
  })
  if (cursor < cleanText.length) nodes.push(cleanText.slice(cursor))
  return nodes
}

function formatCitationText(item: SearchResultItem): string {
  const authorPart = item.author ? `${item.author}: ` : ""
  const yearPart = item.year ? ` (${item.year})` : ""
  const sectionPart = item.book_section ? `, dio: ${item.book_section}` : ""
  return `${authorPart}„${item.book_title}”${yearPart}, str. ${item.book_page}${sectionPart}\n${item.ai_summary}`
}

export function BookIndexSearch() {
  const { user } = useAuth()
  const isAdmin = user?.role === "admin"
  const canSyncLibrary =
    isAdmin || user?.role === "moderator" || user?.accessRights?.library?.edit === true

  const [status, setStatus] = useState<StatusInfo | null>(null)
  const [booksData, setBooksData] = useState<BooksListResponse | null>(null)
  const [booksLoading, setBooksLoading] = useState(true)
  const [syncingBooks, setSyncingBooks] = useState(false)
  const [bookFilter, setBookFilter] = useState("")
  const [selectedBooks, setSelectedBooks] = useState<IndexedBook[]>([])

  const [query, setQuery] = useState("")
  const [mode, setMode] = useState<SearchMode>("auto")
  const [minSimilarity, setMinSimilarity] = useState<number>(60)
  const [loading, setLoading] = useState(false)
  const [progressPct, setProgressPct] = useState(0)
  const [progressMsg, setProgressMsg] = useState("")
  const [elapsedSec, setElapsedSec] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<SearchResponse | null>(null)

  const [telemetry, setTelemetry] = useState<AdminTelemetryResponse | null>(null)
  const [telemetryLoading, setTelemetryLoading] = useState(false)

  // Modal za spremanje citata u Istraživanje
  const [citationModalItem, setCitationModalItem] = useState<SearchResultItem | null>(null)
  const [editableInquiries, setEditableInquiries] = useState<EditableInquiryOption[]>([])
  const [loadingInquiries, setLoadingInquiries] = useState(false)
  const [selectedInquiryId, setSelectedInquiryId] = useState<number | "">("")
  const [selectedInquiryField, setSelectedInquiryField] = useState<
    "actions_taken" | "research_result"
  >("actions_taken")
  const [savingCitation, setSavingCitation] = useState(false)

  const [overviewLoading, setOverviewLoading] = useState(false)
  const [singleExplanations, setSingleExplanations] = useState<
    Record<string, { explanation: string; cached: boolean; totalTokens: number }>
  >({})
  const [singleExplainLoading, setSingleExplainLoading] = useState<Record<string, boolean>>({})

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/book-index/status", { cache: "no-store" })
      if (!res.ok) return
      const json = (await res.json()) as StatusInfo
      setStatus(json)
      return json
    } catch {
      return null
    }
  }, [])

  const loadBooks = useCallback(async () => {
    setBooksLoading(true)
    try {
      const res = await fetch("/api/book-index/books", { cache: "no-store" })
      if (!res.ok) return
      const json = (await res.json()) as BooksListResponse
      setBooksData(json)
    } catch {
      // Ignoriraj tihu mrežnu grešku pri učitavanju popisa
    } finally {
      setBooksLoading(false)
    }
  }, [])

  const loadAdminTelemetry = useCallback(async () => {
    if (!isAdmin) return
    setTelemetryLoading(true)
    try {
      const res = await fetch("/api/book-index/admin-telemetry", { cache: "no-store" })
      if (!res.ok) return
      const json = (await res.json()) as AdminTelemetryResponse
      setTelemetry(json)
    } catch {
      // Ignoriraj tihu grešku telemetrije
    } finally {
      setTelemetryLoading(false)
    }
  }, [isAdmin])

  useEffect(() => {
    let active = true
    async function init() {
      const st = await loadStatus()
      if (st && active) {
        if (st.defaultMode) setMode(st.defaultMode)
        if (st.defaultMinSimilarity) setMinSimilarity(st.defaultMinSimilarity)
      }
    }
    init()
    loadBooks()
    if (isAdmin) {
      loadAdminTelemetry()
    }
    return () => {
      active = false
    }
  }, [user?.id, isAdmin, loadStatus, loadBooks, loadAdminTelemetry])

  useEffect(() => {
    if (!loading) {
      setElapsedSec(0)
      return
    }
    const startedAt = Date.now()
    const timer = setInterval(() => {
      setElapsedSec((Date.now() - startedAt) / 1000)
    }, 100)
    return () => clearInterval(timer)
  }, [loading])

  async function runSearch(
    searchTerm: string,
    selectedMode: SearchMode = mode,
    selectedMinSimilarity: number = minSimilarity,
    bookScope: IndexedBook[] = selectedBooks
  ) {
    const trimmed = searchTerm.trim()
    if (trimmed.length < 2) {
      setError("Upišite najmanje 2 znaka za pretragu.")
      return
    }

    setLoading(true)
    setError(null)
    setSingleExplanations({})
    setSingleExplainLoading({})
    setProgressPct(10)
    setProgressMsg("Pripremam pretragu...")

    try {
      const res = await fetch("/api/book-index/search/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: trimmed,
          mode: selectedMode,
          min_similarity: selectedMinSimilarity,
          limit: 10,
          book_codes: bookScope.map((b) => b.book_code).filter(Boolean),
          book_titles: bookScope.map((b) => b.book_title).filter(Boolean),
        }),
      })

      if (!res.ok) {
        const rawErr = await res.text()
        let detail = `Poslužitelj je vratio grešku (${res.status}).`
        try {
          const parsed = JSON.parse(rawErr)
          if (parsed?.detail) detail = String(parsed.detail)
        } catch {
          if (rawErr.trim()) detail = rawErr.slice(0, 200)
        }
        throw new Error(detail)
      }

      if (!res.body) {
        throw new Error("Preglednik ne podržava streaming odgovor.")
      }

      const reader = res.body.getReader()
      const decoder = new TextDecoder("utf-8")
      let buffer = ""
      let gotResult = false

      const handleLine = (line: string) => {
        const clean = line.trim()
        if (!clean) return
        let event: {
          type?: string
          percent?: number
          message?: string
          detail?: string
          data?: SearchResponse
        }
        try {
          event = JSON.parse(clean)
        } catch {
          return
        }

        if (event.type === "progress") {
          setProgressPct(Number(event.percent ?? 25))
          setProgressMsg(String(event.message ?? "Pretražujem..."))
        } else if (event.type === "result" && event.data) {
          setProgressPct(100)
          setProgressMsg("Gotovo.")
          setData(event.data)
          gotResult = true
        } else if (event.type === "error") {
          throw new Error(event.detail || "Greška prilikom pretrage.")
        }
      }

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split("\n")
        buffer = lines.pop() ?? ""
        for (const line of lines) handleLine(line)
      }

      if (buffer.trim()) handleLine(buffer)
      if (!gotResult) {
        throw new Error("Veza je prekinuta prije dovršetka pretrage. Pokušajte ponovno.")
      }

      loadStatus()
      if (isAdmin) {
        loadAdminTelemetry()
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pretraga nije uspjela.")
    } finally {
      setLoading(false)
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault()
    runSearch(query, mode, minSimilarity, selectedBooks)
  }

  function toggleBookScope(book: IndexedBook) {
    const exists = selectedBooks.some((b) => b.id === book.id)
    const next = exists
      ? selectedBooks.filter((b) => b.id !== book.id)
      : [...selectedBooks, book]
    setSelectedBooks(next)
    if (data && query.trim().length >= 2 && !loading) {
      runSearch(query, mode, minSimilarity, next)
    }
  }

  async function handleSyncToLibrary() {
    setSyncingBooks(true)
    try {
      const res = await fetch("/api/book-index/books/sync", { method: "POST" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(json?.error || "Sinkronizacija s Knjižnicom nije uspjela.")
        return
      }
      await loadBooks()
      toast.success(
        `Knjižnica usklađena: ${json.insertedCount || 0} novih digitalnih knjiga dodano, ${json.linkedCount || 0} postojećih označeno kao uvršteno u AI.`
      )
    } catch {
      toast.error("Mrežna greška pri sinkronizaciji s Knjižnicom.")
    } finally {
      setSyncingBooks(false)
    }
  }

  async function handleCopyCitation(item: SearchResultItem) {
    const txt = formatCitationText(item)
    try {
      await navigator.clipboard.writeText(txt)
      toast.success("Citat je kopiran u međuspremnik.")
    } catch {
      toast.error("Nije moguće kopirati u međuspremnik.")
    }
  }

  async function handleSaveToPersonal(item: SearchResultItem) {
    try {
      const res = await fetch("/api/book-index/save-citation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: "personal",
          citationText: formatCitationText(item),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(json?.error || "Spremanje u Moj kutak nije uspjelo.")
        return
      }
      toast.success("Citat je spremljen u bilješke (Moj kutak).")
    } catch {
      toast.error("Mrežna greška pri spremanju citata.")
    }
  }

  async function openInquiryCitationModal(item: SearchResultItem) {
    setCitationModalItem(item)
    setSelectedInquiryId("")
    setSelectedInquiryField("actions_taken")
    setLoadingInquiries(true)
    try {
      const res = await fetch("/api/book-index/save-citation", { cache: "no-store" })
      const json = await res.json().catch(() => ({}))
      const list = Array.isArray(json?.inquiries) ? json.inquiries : []
      setEditableInquiries(list)
      if (list.length > 0) setSelectedInquiryId(list[0].id)
    } catch {
      setEditableInquiries([])
    } finally {
      setLoadingInquiries(false)
    }
  }

  async function handleConfirmSaveToInquiry() {
    if (!citationModalItem || !selectedInquiryId) return
    setSavingCitation(true)
    try {
      const res = await fetch("/api/book-index/save-citation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target: "inquiry",
          inquiryId: Number(selectedInquiryId),
          inquiryField: selectedInquiryField,
          citationText: formatCitationText(citationModalItem),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(json?.error || "Spremanje u istraživanje nije uspjelo.")
        return
      }
      toast.success("Citat je dodan u odabrani predmet istraživanja.")
      setCitationModalItem(null)
    } catch {
      toast.error("Mrežna greška pri spremanju citata.")
    } finally {
      setSavingCitation(false)
    }
  }

  async function handleGenerateOverview() {
    if (!data || data.results.length === 0 || overviewLoading) return
    setOverviewLoading(true)
    try {
      const res = await fetch("/api/book-index/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "overview",
          query: data.query,
          mode: data.mode,
          results: data.results.slice(0, 5),
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.summary) {
        toast.error(json?.error || "AI sažetak konteksta nije uspio.")
        return
      }
      setData((prev) =>
        prev
          ? {
              ...prev,
              ai_overview: {
                summary: json.summary,
                model: json.model || "gemini",
                cached: Boolean(json.cached),
                usage: json.usage,
              },
            }
          : prev
      )
      if (isAdmin && !json.cached) {
        loadAdminTelemetry()
      }
    } catch {
      toast.error("Mrežna greška pri pripremi AI pregleda.")
    } finally {
      setOverviewLoading(false)
    }
  }

  async function handleExplainSingle(item: SearchResultItem, itemKey: string) {
    if (!data || singleExplainLoading[itemKey]) return
    setSingleExplainLoading((prev) => ({ ...prev, [itemKey]: true }))
    try {
      const res = await fetch("/api/book-index/explain", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: "single",
          query: data.query,
          item,
        }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.explanation) {
        toast.error(json?.error || "AI objašnjenje odlomka nije uspjelo.")
        return
      }
      setSingleExplanations((prev) => ({
        ...prev,
        [itemKey]: {
          explanation: String(json.explanation),
          cached: Boolean(json.cached),
          totalTokens: Number(json?.usage?.totalTokens || 0),
        },
      }))
      if (isAdmin && !json.cached) {
        loadAdminTelemetry()
      }
    } catch {
      toast.error("Mrežna greška pri analizi odlomka.")
    } finally {
      setSingleExplainLoading((prev) => ({ ...prev, [itemKey]: false }))
    }
  }

  const paramsDirty =
    Boolean(data) &&
    !loading &&
    (data?.min_similarity !== minSimilarity) &&
    query.trim().length >= 2

  const filteredBooks = useMemo(() => {
    const list = booksData?.books || []
    const needle = bookFilter.trim().toLowerCase()
    if (!needle) return list
    return list.filter((b) =>
      [b.book_title, b.author, b.book_code || "", b.year ? String(b.year) : ""]
        .join(" ")
        .toLowerCase()
        .includes(needle)
    )
  }, [booksData?.books, bookFilter])

  const totalBooksDisplay = booksData?.totalBooks || status?.totalBooks || 0
  const totalPagesDisplay = booksData?.totalPages || status?.totalPages || 0

  const combinedLogs = useMemo(() => {
    const local = telemetry?.localUsage?.recentLogs || []
    if (local.length > 0) {
      return local.map((row) => ({
        key: `local-${row.id}`,
        created_at: row.created_at,
        user_ref: row.user_ref || "—",
        query_text: row.query_text,
        search_mode: row.search_mode,
        min_similarity: row.min_similarity,
        model_used: row.model_used || "—",
        total_tokens: row.total_tokens,
        is_estimated: row.is_estimated,
        results_count: row.results_count,
        took_ms: row.took_ms,
      }))
    }
    const upstream = telemetry?.upstreamSearchLogs?.logs || []
    return upstream.map((row) => ({
      key: `up-${row.id}`,
      created_at: row.created_at || "",
      user_ref: row.caller_user_ref || "—",
      query_text: row.query_text,
      search_mode: row.search_mode,
      min_similarity: row.min_similarity,
      model_used: row.model_used || "—",
      total_tokens: 0,
      is_estimated: true,
      results_count: row.results_count,
      took_ms: row.took_ms,
    }))
  }, [telemetry])

  const recentQueries = status?.recentUserQueries || []
  const userQuota = status?.userQuota

  return (
    <div className="space-y-6">
      {status && (!status.enabled || !status.configured || !status.online) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/85 px-4 py-3 text-xs sm:text-sm text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" />
            <span>
              {!status.enabled
                ? "AI Knjižnica trenutno je isključena u postavkama sustava."
                : !status.configured
                  ? "Servis za AI pretragu knjiga još nije povezan."
                  : "Servis za AI pretragu knjiga trenutno ne odgovara."}
            </span>
          </div>
          {isAdmin && (
            <Link
              href="/settings?tab=integrations"
              className="font-semibold text-amber-900 underline hover:no-underline"
            >
              Otvori Postavke → Integracije
            </Link>
          )}
        </div>
      )}

      {/* Glavni dvodijelni prikaz: lijevo čista tražilica, desno popis knjiga u AI bazi */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_350px] gap-6 items-start">
        {/* Lijevo: Tražilica i rezultati */}
        <div className="space-y-5 min-w-0">
          <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-xs space-y-4">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Pretražite knjige po imenu, prezimenu, mjestu, godini ili opisnom pitanju..."
                    className="pl-10 pr-9 h-11 bg-background"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label="Očisti upit"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <Button
                  type="submit"
                  disabled={loading}
                  className="h-11 px-6 gap-2 shrink-0 rounded-xl bg-[#1B2B36] text-[#F2EFE9] hover:bg-[#1B2B36]/90 border border-[#CEA369]/60"
                >
                  {loading ? (
                    <Loader2 className="h-4 w-4 animate-spin text-[#CEA369]" />
                  ) : (
                    <Sparkles className="h-4 w-4 text-[#CEA369]" />
                  )}
                  {loading ? "Pretražujem..." : "Pretraži"}
                </Button>
              </div>

              {/* Oznake filtriranih knjiga iz desnog stupca */}
              {selectedBooks.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-muted-foreground font-medium">Pretraga ograničena na:</span>
                  {selectedBooks.map((b) => (
                    <span
                      key={b.id}
                      className="inline-flex items-center gap-1 rounded-full border border-[#CEA369] bg-amber-50 px-2.5 py-0.5 font-medium text-[#1B2B36]"
                    >
                      <span className="max-w-[200px] truncate">{b.book_title}</span>
                      <button
                        type="button"
                        onClick={() => toggleBookScope(b)}
                        aria-label={`Ukloni filter za ${b.book_title}`}
                        className="rounded-full p-0.5 hover:bg-amber-200/70"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedBooks([])
                      if (data && query.trim().length >= 2 && !loading) {
                        runSearch(query, mode, minSimilarity, [])
                      }
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground underline ml-1"
                  >
                    Očisti filter knjiga
                  </button>
                </div>
              )}

              {/* Minimum postavki potrebnih za pretraživanje */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
                <div className="inline-flex rounded-xl bg-muted p-1 self-start">
                  {MODE_OPTIONS.map((opt) => {
                    const active = mode === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setMode(opt.value)
                          if (query.trim().length >= 2 && !loading) {
                            runSearch(query, opt.value, minSimilarity, selectedBooks)
                          }
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors ${
                          active
                            ? "bg-card text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {opt.label}
                      </button>
                    )
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <label
                    htmlFor="rodoslovacSimilaritySlider"
                    className="text-xs sm:text-sm font-medium text-foreground whitespace-nowrap"
                  >
                    Sličnost: <strong className="text-accent">≥ {minSimilarity}%</strong>
                  </label>
                  <input
                    id="rodoslovacSimilaritySlider"
                    type="range"
                    min={35}
                    max={95}
                    step={5}
                    value={minSimilarity}
                    onChange={(e) => setMinSimilarity(Number(e.target.value))}
                    className="w-28 sm:w-36 accent-primary cursor-pointer"
                  />
                  <div className="flex items-center gap-1">
                    {SIMILARITY_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setMinSimilarity(preset)}
                        className={`px-2 py-0.5 rounded-md text-xs font-medium transition-colors ${
                          minSimilarity === preset
                            ? "bg-[#1B2B36] text-[#F2EFE9]"
                            : "bg-muted text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {preset}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Diskretni zadnji upiti korisnika + dnevna kvota */}
              {(recentQueries.length > 0 || (userQuota && !userQuota.isAdmin && userQuota.dailyLimit > 0)) && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-border/60 text-xs">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    {recentQueries.length > 0 && (
                      <>
                        <span className="inline-flex items-center gap-1 text-muted-foreground shrink-0">
                          <History className="h-3 w-3" /> Nedavno:
                        </span>
                        {recentQueries.map((rq, i) => (
                          <button
                            key={`${rq.query_text}-${i}`}
                            type="button"
                            onClick={() => {
                              setQuery(rq.query_text)
                              setMode(rq.search_mode)
                              setMinSimilarity(rq.min_similarity)
                              runSearch(rq.query_text, rq.search_mode, rq.min_similarity, selectedBooks)
                            }}
                            className="rounded-full border border-border bg-background px-2.5 py-0.5 text-[11px] text-foreground hover:border-[#CEA369] hover:bg-amber-50/50 transition-colors max-w-[180px] truncate"
                          >
                            {rq.query_text}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                  {userQuota && !userQuota.isAdmin && userQuota.dailyLimit > 0 && (
                    <span className="text-[11px] font-mono text-muted-foreground shrink-0">
                      Danas upita: {userQuota.usedToday} / {userQuota.dailyLimit}
                    </span>
                  )}
                </div>
              )}

              {paramsDirty && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => runSearch(query, mode, minSimilarity, selectedBooks)}
                  >
                    Ažuriraj rezultate (≥ {minSimilarity}%)
                  </Button>
                </div>
              )}
            </form>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
                {error}
              </div>
            )}
          </div>

          {loading && (
            <div className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2 text-sm">
                <div className="flex items-center gap-2 font-medium text-foreground">
                  <Loader2 className="h-4 w-4 animate-spin text-accent" />
                  <span>{progressMsg || "Pretražujem..."}</span>
                </div>
                <span className="text-xs font-mono text-muted-foreground">
                  {progressPct}% • {elapsedSec.toFixed(1)}s
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-muted overflow-hidden">
                <div
                  className="h-full bg-[#1B2B36] transition-all duration-300"
                  style={{ width: `${Math.max(8, progressPct)}%` }}
                />
              </div>
            </div>
          )}

          {!loading && data && (
            <div className="space-y-4">
              {data.fallback_note && (
                <div className="rounded-xl border border-blue-200 bg-blue-50/75 px-4 py-2.5 text-xs sm:text-sm text-blue-950 flex items-start gap-2">
                  <Info className="h-4 w-4 text-blue-700 shrink-0 mt-0.5" />
                  <span>{data.fallback_note}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-muted-foreground px-1">
                <div>
                  Pronađeno <strong className="text-foreground">{data.results.length}</strong> rezultata (prag ≥ {data.min_similarity}%)
                  {data.filtered_out_count > 0 && (
                    <span> • šire ispod praga: {data.filtered_out_count}</span>
                  )}
                </div>
                <div className="flex items-center gap-2.5">
                  {data.results.length > 0 && !data.ai_overview && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={overviewLoading}
                      onClick={handleGenerateOverview}
                      className="h-7 px-3 text-xs gap-1.5 border-[#CEA369] bg-white text-[#1B2B36] hover:bg-amber-50"
                    >
                      {overviewLoading ? (
                        <Loader2 className="h-3 w-3 animate-spin text-[#D97706]" />
                      ) : (
                        <Sparkles className="h-3 w-3 text-[#D97706]" />
                      )}
                      {overviewLoading ? "Sažimam..." : "Sažmi kontekst kroz knjige (AI)"}
                    </Button>
                  )}
                  <span className="font-mono text-xs">{data.took_ms} ms</span>
                </div>
              </div>

              {/* Skupni AI pregled konteksta kroz top 5 odlomaka */}
              {data.ai_overview?.summary && (
                <div className="rounded-2xl border border-[#CEA369]/60 bg-white p-4 sm:p-5 shadow-xs space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-serif text-sm sm:text-base font-bold text-[#1B2B36] flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-[#D97706]" />
                      AI pregled konteksta kroz knjige
                    </h4>
                    <div className="flex items-center gap-2">
                      {data.ai_overview.cached ? (
                        <Badge variant="outline" className="text-[10px] bg-emerald-50 border-emerald-200 text-emerald-800">
                          Predmemorija (0 tok.)
                        </Badge>
                      ) : isAdmin && (data.ai_overview.usage?.totalTokens ?? 0) > 0 ? (
                        <Badge variant="outline" className="text-[10px] font-mono bg-amber-50 border-amber-200 text-amber-900">
                          {formatNum(data.ai_overview.usage?.totalTokens || 0)} tok.
                        </Badge>
                      ) : null}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(data.ai_overview?.summary || "")
                            toast.success("AI pregled je kopiran.")
                          } catch {}
                        }}
                        className="h-7 px-2 text-xs gap-1 text-muted-foreground hover:text-foreground"
                      >
                        <Copy className="h-3 w-3" /> Kopiraj
                      </Button>
                    </div>
                  </div>
                  <p className="text-sm text-foreground/90 leading-relaxed">
                    {renderHighlightedText(data.ai_overview.summary, data.query)}
                  </p>
                </div>
              )}

              {/* Sažetak pojavljivanja po knjigama (stranice i dijelovi) */}
              {data.occurrences && data.occurrences.length > 0 && (
                <div className="rounded-2xl border border-[#CEA369]/40 bg-[#FBF9F6] p-4 space-y-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-[#1B2B36]">
                    Gdje se pojam spominje (knjige, stranice i dijelovi):
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {data.occurrences.map((occ) => (
                      <div
                        key={occ.key}
                        className="rounded-xl border border-border bg-white px-3 py-2 text-xs space-y-1"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-semibold text-foreground leading-snug">
                            {occ.book_title}
                          </span>
                          <Badge variant="outline" className="font-mono text-[10px] shrink-0">
                            {occ.hit_count}×
                          </Badge>
                        </div>
                        <p className="text-[11px] text-blue-800 font-medium">
                          Stranice: {occ.pages.join(", ")}
                        </p>
                        {occ.sections.length > 0 && (
                          <p className="text-[11px] text-muted-foreground truncate">
                            Dijelovi: {occ.sections.join(" · ")}
                          </p>
                        )}
                        {occ.catalog_book_id && (
                          <Link
                            href={`/library?bookId=${occ.catalog_book_id}`}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline"
                          >
                            {occ.is_digital_only ? "Digitalno u Knjižnici" : `Karton knjige #${occ.catalog_broj ?? occ.catalog_book_id}`} →
                          </Link>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {data.results.length === 0 ? (
                <div className="rounded-2xl border border-border bg-card p-8 text-center text-muted-foreground space-y-3">
                  {data.filtered_out_count > 0 ? (
                    <>
                      <p className="font-medium text-foreground">
                        Nema rezultata iznad {data.min_similarity}% sličnosti (postoji {data.filtered_out_count} širih podudaranja).
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          const lower = Math.max(35, data.min_similarity - 15)
                          setMinSimilarity(lower)
                          runSearch(data.query, mode, lower, selectedBooks)
                        }}
                      >
                        Snizi prag na {Math.max(35, data.min_similarity - 15)}% i ponovi
                      </Button>
                    </>
                  ) : (
                    <p className="font-medium text-foreground">Nema pronađenih rezultata za traženi upit.</p>
                  )}
                </div>
              ) : (
                <div className="grid gap-3.5">
                  {data.results.map((item, idx) => {
                    const itemKey = `${item.book_title}-${item.book_page}-${idx}`
                    const singleExp = singleExplanations[itemKey]
                    const singleLoading = Boolean(singleExplainLoading[itemKey])
                    const displayExcerpt = item.kwic_excerpt || item.ai_summary
                    return (
                    <article
                      key={itemKey}
                      className="rounded-2xl border border-border bg-card p-5 shadow-xs space-y-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            {item.book_code && (
                              <Badge variant="secondary" className="font-mono text-xs">
                                {item.book_code}
                              </Badge>
                            )}
                            <h4 className="font-serif text-base sm:text-lg font-bold text-foreground">
                              {item.book_title}
                            </h4>
                            {item.is_digital_only && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800">
                                <Cloud className="h-2.5 w-2.5" /> Samo digitalno
                              </span>
                            )}
                          </div>
                          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                            {item.author || "Nepoznat autor"}
                            {item.year ? ` (${item.year})` : ""}
                            {item.loan_member_name && ` · Posuđeno: ${item.loan_member_name}`}
                            {item.missing_from_collection && " · Nije u fizičkom fondu"}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <span className="inline-flex items-center rounded-xl bg-blue-50 border border-blue-200 px-3 py-1 text-xs sm:text-sm font-bold text-blue-800">
                            Str. {item.book_page}
                          </span>
                          {item.book_section && (
                            <span className="inline-flex items-center rounded-xl bg-slate-100 border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-800 max-w-[200px] truncate">
                              {item.book_section}
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center rounded-xl border px-2.5 py-1 text-xs font-bold ${similarityBadgeClass(item.match_percent)}`}
                          >
                            {item.match_percent}% • {MATCH_TYPE_LABELS[item.match_type] || item.match_type}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm sm:text-base text-foreground/90 leading-relaxed">
                        {renderHighlightedText(displayExcerpt, data.query)}
                      </p>

                      {singleExp && (
                        <div className="rounded-xl border border-amber-200/80 bg-[#FBF9F6] p-3 text-xs sm:text-sm space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[#1B2B36] flex items-center gap-1.5 text-xs">
                              <Sparkles className="h-3.5 w-3.5 text-[#D97706]" />
                              AI objašnjenje odlomka
                            </span>
                            {singleExp.cached ? (
                              <span className="text-[10px] text-emerald-700 font-medium">
                                Predmemorija (0 tok.)
                              </span>
                            ) : isAdmin && singleExp.totalTokens > 0 ? (
                              <span className="text-[10px] font-mono text-muted-foreground">
                                {formatNum(singleExp.totalTokens)} tok.
                              </span>
                            ) : null}
                          </div>
                          <p className="text-foreground/90 leading-relaxed">
                            {renderHighlightedText(singleExp.explanation, data.query)}
                          </p>
                        </div>
                      )}

                      <div className="pt-2.5 border-t border-border flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!singleExp && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={singleLoading}
                              onClick={() => handleExplainSingle(item, itemKey)}
                              className="h-7 px-2.5 text-xs gap-1 border-[#CEA369]/70 bg-amber-50/50 text-[#1B2B36] hover:bg-amber-50"
                            >
                              {singleLoading ? (
                                <Loader2 className="h-3 w-3 animate-spin text-[#D97706]" />
                              ) : (
                                <Sparkles className="h-3 w-3 text-[#D97706]" />
                              )}
                              {singleLoading ? "Analiza..." : "Objasni odlomak (AI)"}
                            </Button>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleCopyCitation(item)}
                            className="h-7 px-2.5 text-xs gap-1 bg-white"
                          >
                            <Copy className="h-3 w-3" /> Kopiraj citat
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => handleSaveToPersonal(item)}
                            className="h-7 px-2.5 text-xs gap-1 bg-white"
                          >
                            <StickyNote className="h-3 w-3 text-[#CEA369]" /> U Moj kutak
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => openInquiryCitationModal(item)}
                            className="h-7 px-2.5 text-xs gap-1 bg-white"
                          >
                            <FileSearch className="h-3 w-3 text-[#1B2B36]" /> U Istraživanje
                          </Button>
                        </div>

                        <div className="flex items-center gap-3 ml-auto">
                          {item.catalog_book_id && (
                            <Link
                              href={`/library?bookId=${item.catalog_book_id}`}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1B2B36] hover:underline"
                            >
                              Karton knjige →
                            </Link>
                          )}
                          {item.buy_or_borrow_url && (
                            <a
                              href={item.buy_or_borrow_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:underline"
                            >
                              Kupi / Posudi <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    </article>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Desno: Popis knjiga obuhvaćenih AI bazom (vidljivo svim korisnicima) */}
        <aside className="rounded-2xl border border-border bg-card p-4 sm:p-5 shadow-xs lg:sticky lg:top-20 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-serif text-base sm:text-lg font-bold text-foreground flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-accent shrink-0" />
                Knjige u AI bazi
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {totalBooksDisplay > 0
                  ? `${formatNum(totalBooksDisplay)} knjiga · ${formatNum(totalPagesDisplay)} str.`
                  : "Knjige uključene u AI pretragu"}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {canSyncLibrary && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSyncToLibrary}
                  disabled={syncingBooks}
                  title="Sinkroniziraj digitalne i fizičke knjige s Knjižnicom"
                  className="h-8 px-2 text-[11px] gap-1"
                >
                  {syncingBooks ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3 w-3" />
                  )}
                  Sinkr.
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={loadBooks}
                disabled={booksLoading}
                title="Osvježi popis knjiga"
                className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${booksLoading ? "animate-spin" : ""}`} />
              </Button>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground">
            Klikom na knjigu možete ograničiti pretragu samo na odabrane knjige.
          </p>

          {booksData && booksData.books.length > 5 && (
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="text"
                value={bookFilter}
                onChange={(e) => setBookFilter(e.target.value)}
                placeholder="Filtriraj knjige..."
                className="h-8 pl-8 pr-7 text-xs bg-background"
              />
              {bookFilter && (
                <button
                  type="button"
                  onClick={() => setBookFilter("")}
                  aria-label="Očisti filter knjiga"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          )}

          {booksLoading && !booksData ? (
            <div className="flex items-center gap-2 py-8 justify-center text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Učitavanje popisa knjiga…</span>
            </div>
          ) : !booksData?.online && (!booksData?.books || booksData.books.length === 0) ? (
            <p className="text-xs text-muted-foreground py-3 leading-relaxed">
              Popis knjiga bit će vidljiv čim se AI servis poveže.
            </p>
          ) : booksData.books.length === 0 ? (
            <div className="rounded-xl border border-border/70 bg-muted/30 p-3.5 text-xs text-muted-foreground space-y-1.5">
              <p className="font-medium text-foreground">
                {totalBooksDisplay > 0
                  ? `U AI bazi je indeksirano ${formatNum(totalBooksDisplay)} knjiga (${formatNum(totalPagesDisplay)} str.).`
                  : "Trenutno nema indeksiranih knjiga u AI bazi."}
              </p>
              {!booksData.supported && totalBooksDisplay > 0 && (
                <p className="leading-relaxed">
                  Povezani pozadinski servis trenutno ne vraća pojedinačni popis naslova knjiga (endpoint <code className="font-mono text-[11px]">/api/books</code>).
                </p>
              )}
            </div>
          ) : filteredBooks.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4 text-center">
              Nema knjiga koje odgovaraju filtru „{bookFilter}”.
            </p>
          ) : (
            <ul className="max-h-[540px] overflow-y-auto space-y-1.5 pr-1">
              {filteredBooks.map((book) => {
                const isSelected = selectedBooks.some((b) => b.id === book.id)
                return (
                  <li
                    key={book.id}
                    onClick={() => toggleBookScope(book)}
                    className={`cursor-pointer rounded-xl border p-2.5 transition-colors space-y-1 ${
                      isSelected
                        ? "border-[#CEA369] bg-amber-50/70 ring-1 ring-[#CEA369]/50"
                        : "border-border/70 bg-background/60 hover:bg-muted/40"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs sm:text-sm font-semibold text-foreground leading-snug">
                        {book.book_title}
                      </p>
                      {book.book_code && (
                        <Badge
                          variant="outline"
                          className="font-mono text-[10px] shrink-0 bg-background"
                        >
                          {book.book_code}
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] text-muted-foreground">
                      <span className="truncate">
                        {book.author || "Nepoznat autor"}
                        {book.year ? ` (${book.year})` : ""}
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {book.page_count !== null && (
                          <span className="font-mono">{formatNum(book.page_count)} str.</span>
                        )}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1 pt-0.5">
                      <div className="flex items-center gap-1">
                        {book.is_digital_only ? (
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.2 text-[9px] font-bold text-sky-800">
                            <Cloud className="h-2.5 w-2.5" /> Samo digitalno
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.2 text-[9px] font-bold text-emerald-800">
                            Fizička + AI
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        {book.catalog_book_id && (
                          <Link
                            href={`/library?bookId=${book.catalog_book_id}`}
                            className="text-[10px] font-semibold text-[#1B2B36] hover:underline"
                          >
                            Karton →
                          </Link>
                        )}
                        {book.buy_or_borrow_url && (
                          <a
                            href={book.buy_or_borrow_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="Kupi / Posudi"
                            className="text-accent hover:underline inline-flex items-center"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </aside>
      </div>

      {/* Administratorski blok: Tokeni i potrošnja tokena */}
      {isAdmin && (
        <section className="rounded-2xl border border-[#CEA369]/50 bg-[#FBF9F6] p-5 sm:p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-serif text-lg font-bold text-[#1B2B36] flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#CEA369]" />
                Administratorski pregled: Tokeni i potrošnja
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Pregled potrošnje tokena AI Knjižnice, statusa pristupnih tokena servisa i sustavne Gemini kvote.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={loadAdminTelemetry}
                disabled={telemetryLoading}
                className="gap-1.5 bg-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${telemetryLoading ? "animate-spin" : ""}`} />
                Osvježi
              </Button>
              <Link
                href="/settings?tab=integrations"
                className="inline-flex items-center rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-[#1B2B36] hover:border-[#CEA369]"
              >
                Postavke servisa →
              </Link>
            </div>
          </div>

          {telemetry ? (
            <>
              {telemetry.localUsage.tokenWarningExceeded && (
                <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-2.5 text-xs sm:text-sm text-red-900 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-red-700 shrink-0" />
                  <span>
                    Upozorenje: današnja potrošnja tokena AI Knjižnice ({formatNum(telemetry.localUsage.tokensToday)}) dosegla je postavljeni prag ({formatNum(telemetry.localUsage.dailyTokenWarningThreshold)}).
                  </span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                <div className="rounded-xl border border-border bg-card p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <span>AI Knjižnica danas</span>
                    <Coins className="h-3.5 w-3.5 text-[#CEA369]" />
                  </div>
                  <p className="text-xl font-bold text-foreground">
                    {formatNum(telemetry.localUsage.tokensToday)}{" "}
                    <span className="text-xs font-normal text-muted-foreground">tokena</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Upita danas: <strong className="text-foreground">{formatNum(telemetry.localUsage.searchesToday)}</strong>
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Ulaz: {formatNum(telemetry.localUsage.inputTokensToday)} · Izlaz: {formatNum(telemetry.localUsage.outputTokensToday)}
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-card p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <span>AI Knjižnica ukupno</span>
                    <Sparkles className="h-3.5 w-3.5 text-[#CEA369]" />
                  </div>
                  <p className="text-xl font-bold text-foreground">
                    {formatNum(telemetry.localUsage.tokensTotal)}{" "}
                    <span className="text-xs font-normal text-muted-foreground">tokena</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    30 dana: {formatNum(telemetry.localUsage.tokens30d)} ({formatNum(telemetry.localUsage.searches30d)} upita)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Točno: {telemetry.localUsage.exactCount} · Procjena: {telemetry.localUsage.estimatedCount}
                    {telemetry.localUsage.totalCostUsd > 0
                      ? ` · $${telemetry.localUsage.totalCostUsd.toFixed(4)}`
                      : ""}
                  </p>
                </div>

                <div className="rounded-xl border border-border bg-card p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <span>Tokeni i veza servisa</span>
                    <KeyRound className="h-3.5 w-3.5 text-[#CEA369]" />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      variant="outline"
                      className={
                        telemetry.status?.online
                          ? "border-emerald-200 bg-emerald-50 text-emerald-800 text-[10px]"
                          : "border-amber-200 bg-amber-50 text-amber-800 text-[10px]"
                      }
                    >
                      {telemetry.status?.online ? "Online" : "Offline"}
                    </Badge>
                    <span className="text-[11px] text-muted-foreground">
                      Limit/član: {telemetry.config.dailyUserQueryLimit > 0 ? `${telemetry.config.dailyUserQueryLimit}/dan` : "neograničeno"}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-foreground truncate">
                    Service: {telemetry.config.serviceTokenMasked || "nije postavljen"}
                  </p>
                  <p className="text-[11px] font-mono text-foreground truncate">
                    Admin: {telemetry.config.adminTokenMasked || "nije postavljen"}
                  </p>
                  {telemetry.status?.online && (
                    <p className="text-[11px] text-muted-foreground">
                      Odlomaka (chunks): {formatNum(telemetry.status.totalChunks)}
                    </p>
                  )}
                </div>

                <div className="rounded-xl border border-border bg-card p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                    <span>Sustavna Gemini kvota</span>
                    <ShieldCheck className="h-3.5 w-3.5 text-[#1B2B36]" />
                  </div>
                  <p className="text-xl font-bold text-foreground">
                    {formatNum(telemetry.geminiSystem.usedToday)} / {formatNum(telemetry.geminiSystem.dailyLimit)}{" "}
                    <span className="text-xs font-normal text-muted-foreground">upita/dan</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Tokeni danas: <strong className="text-foreground">{formatNum(telemetry.geminiSystem.totalTokensToday)}</strong>
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate" title={telemetry.geminiSystem.configuredModel}>
                    Mjesec: {formatNum(telemetry.geminiSystem.totalTokensMonth)} tok. ({telemetry.geminiSystem.configuredModel})
                  </p>
                </div>
              </div>

              {telemetry.upstreamUsage && (
                <div className="rounded-xl border border-border bg-card px-4 py-3 text-xs flex flex-wrap items-center gap-x-5 gap-y-1">
                  <span className="font-semibold text-[#1B2B36]">Podaci s Book Index servisa:</span>
                  {Object.entries(telemetry.upstreamUsage)
                    .filter(([, v]) => typeof v === "string" || typeof v === "number")
                    .slice(0, 6)
                    .map(([k, v]) => (
                      <span key={k} className="text-muted-foreground">
                        {k}: <strong className="text-foreground font-mono">{String(v)}</strong>
                      </span>
                    ))}
                </div>
              )}

              {telemetry.localUsage.byModel.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-muted-foreground">Po modelu:</span>
                  {telemetry.localUsage.byModel.map((m) => (
                    <Badge key={m.model} variant="outline" className="bg-white font-mono text-[11px]">
                      {m.model}: {formatNum(m.searches)} upita ({formatNum(m.totalTokens)} tok.)
                    </Badge>
                  ))}
                </div>
              )}

              {telemetry.localUsage.byUser && telemetry.localUsage.byUser.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-muted-foreground">Po korisniku:</span>
                  {telemetry.localUsage.byUser.map((u) => (
                    <Badge key={u.userRef} variant="outline" className="bg-white text-[11px]">
                      {u.userRef}: danas {formatNum(u.searchesToday)} ({formatNum(u.tokensToday)} tok.) · ukupno {formatNum(u.searchesTotal)}
                    </Badge>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Zadnje pretrage i potrošnja tokena
                  </p>
                  <span className="text-[11px] text-muted-foreground">
                    ~ označava procjenu kad servis ne vrati točan broj tokena
                  </span>
                </div>

                {combinedLogs.length === 0 ? (
                  <p className="text-xs text-muted-foreground italic py-2">
                    Još nema zabilježenih pretraga u AI Knjižnici.
                  </p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-border bg-card">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-muted/50 text-muted-foreground uppercase text-[10px]">
                        <tr>
                          <th className="px-3 py-2">Vrijeme</th>
                          <th className="px-3 py-2">Korisnik</th>
                          <th className="px-3 py-2">Upit</th>
                          <th className="px-3 py-2">Mod / Prag</th>
                          <th className="px-3 py-2">Model</th>
                          <th className="px-3 py-2 text-right">Tokeni</th>
                          <th className="px-3 py-2 text-right">Rezultati</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {combinedLogs.slice(0, 15).map((row) => (
                          <tr key={row.key}>
                            <td className="px-3 py-2 whitespace-nowrap text-muted-foreground font-mono text-[11px]">
                              {row.created_at ? formatDateTimeDMY(row.created_at) : "—"}
                            </td>
                            <td className="px-3 py-2 max-w-[160px] truncate">{row.user_ref}</td>
                            <td className="px-3 py-2 font-medium max-w-[240px] truncate">{row.query_text}</td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              {row.search_mode} (≥{row.min_similarity}%)
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap font-mono text-[11px]">
                              {row.model_used}
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap font-mono text-[11px]">
                              {row.total_tokens > 0
                                ? `${row.is_estimated ? "~" : ""}${formatNum(row.total_tokens)}`
                                : "—"}
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              {row.results_count} ({row.took_ms} ms)
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Učitavanje podataka o tokenima i potrošnji…</span>
            </div>
          )}
        </section>
      )}

      {/* Modal za spremanje citata u predmet Istraživanja */}
      {citationModalItem && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm"
            onClick={() => !savingCitation && setCitationModalItem(null)}
          />
          <div className="fixed left-1/2 top-1/2 z-50 w-[94vw] max-w-lg max-h-[88vh] flex flex-col -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-background shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-border bg-card px-5 py-4 shrink-0">
              <div>
                <h2 className="font-serif text-lg font-bold text-[#1B2B36]">
                  Spremi citat u Istraživanje
                </h2>
                <p className="text-xs text-muted-foreground">
                  {citationModalItem.book_title} · Str. {citationModalItem.book_page}
                </p>
              </div>
              <button
                type="button"
                disabled={savingCitation}
                onClick={() => setCitationModalItem(null)}
                aria-label="Zatvori prozor"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto flex-1">
              <div className="rounded-xl border border-border bg-[#FBF9F6] p-3 text-xs text-foreground whitespace-pre-line">
                {formatCitationText(citationModalItem)}
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Predmet istraživanja *
                </label>
                {loadingInquiries ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Učitavanje otvorenih predmeta…</span>
                  </div>
                ) : editableInquiries.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Trenutno nemate otvorenih predmeta istraživanja za uređivanje.
                  </p>
                ) : (
                  <select
                    value={selectedInquiryId}
                    onChange={(e) => setSelectedInquiryId(Number(e.target.value))}
                    className="w-full h-10 rounded-lg border border-border bg-white px-3 text-sm"
                  >
                    {editableInquiries.map((inq) => (
                      <option key={inq.id} value={inq.id}>
                        #{inq.id} — {inq.subject} ({inq.requester_name})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="space-y-1.5">
                <label className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Polje u predmetu
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedInquiryField("actions_taken")}
                    className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                      selectedInquiryField === "actions_taken"
                        ? "border-[#CEA369] bg-amber-50 text-[#1B2B36]"
                        : "border-border bg-white text-muted-foreground"
                    }`}
                  >
                    Poduzete radnje
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedInquiryField("research_result")}
                    className={`flex-1 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                      selectedInquiryField === "research_result"
                        ? "border-[#CEA369] bg-amber-50 text-[#1B2B36]"
                        : "border-border bg-white text-muted-foreground"
                    }`}
                  >
                    Rezultat istraživanja
                  </button>
                </div>
              </div>
            </div>

            <ModalActionFooter
              right={
                <>
                  <CloseActionButton
                    label="Odustani"
                    disabled={savingCitation}
                    onClick={() => setCitationModalItem(null)}
                  />
                  <SaveActionButton
                    label="Spremi citat"
                    loading={savingCitation}
                    disabled={savingCitation || !selectedInquiryId || editableInquiries.length === 0}
                    onClick={handleConfirmSaveToInquiry}
                  />
                </>
              }
            />
          </div>
        </>
      )}
    </div>
  )
}
