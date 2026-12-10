"use client"

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import {
  AlertCircle,
  BookOpen,
  Coins,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { useAuth } from "@/contexts/auth-context"
import { formatDateTimeDMY } from "@/lib/utils"

type SearchMode = "auto" | "exact" | "descriptive"

interface SearchResultItem {
  book_code: string | null
  book_title: string
  author: string
  year: number | null
  book_page: number
  ai_summary: string
  buy_or_borrow_url: string | null
  relevance_score: number
  match_percent: number
  match_type: string
}

interface SearchResponse {
  query: string
  mode: SearchMode
  min_similarity: number
  filtered_out_count: number
  ai_enabled: boolean
  model_used: string | null
  took_ms: number
  results: SearchResultItem[]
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
    byModel: Array<{ model: string; searches: number; totalTokens: number }>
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

export function BookIndexSearch() {
  const { user } = useAuth()
  const isAdmin = user?.role === "admin"

  const [status, setStatus] = useState<StatusInfo | null>(null)
  const [booksData, setBooksData] = useState<BooksListResponse | null>(null)
  const [booksLoading, setBooksLoading] = useState(true)
  const [bookFilter, setBookFilter] = useState("")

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
    async function loadInitial() {
      try {
        const res = await fetch("/api/book-index/status", { cache: "no-store" })
        if (res.ok && active) {
          const json = (await res.json()) as StatusInfo
          setStatus(json)
          if (json.defaultMode) setMode(json.defaultMode)
          if (json.defaultMinSimilarity) setMinSimilarity(json.defaultMinSimilarity)
        }
      } catch {}
    }
    loadInitial()
    loadBooks()
    if (isAdmin) {
      loadAdminTelemetry()
    }
    return () => {
      active = false
    }
  }, [user?.id, isAdmin, loadBooks, loadAdminTelemetry])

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
    selectedMinSimilarity: number = minSimilarity
  ) {
    const trimmed = searchTerm.trim()
    if (trimmed.length < 2) {
      setError("Upišite najmanje 2 znaka za pretragu.")
      return
    }

    setLoading(true)
    setError(null)
    setProgressPct(10)
    setProgressMsg("Pripremam pretragu...")

    try {
      const res = await fetch("/api/book-index/search/stream", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query: trimmed,
          mode: selectedMode,
          min_similarity: selectedMinSimilarity,
          limit: 10,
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
    runSearch(query, mode, minSimilarity)
  }

  const paramsDirty =
    Boolean(data) &&
    !loading &&
    (data?.mode !== mode || data?.min_similarity !== minSimilarity) &&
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
        input_tokens: row.input_tokens,
        output_tokens: row.output_tokens,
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
      input_tokens: 0,
      output_tokens: 0,
      total_tokens: 0,
      is_estimated: true,
      results_count: row.results_count,
      took_ms: row.took_ms,
    }))
  }, [telemetry])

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
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-6 items-start">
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

              {/* Minimum postavki potrebnih za pretraživanje */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
                <div className="inline-flex rounded-xl bg-muted p-1 self-start">
                  {MODE_OPTIONS.map((opt) => {
                    const active = mode === opt.value
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setMode(opt.value)}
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

              {paramsDirty && (
                <div className="flex justify-end">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => runSearch(query, mode, minSimilarity)}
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
            <div className="space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-muted-foreground px-1">
                <div>
                  Pronađeno <strong className="text-foreground">{data.results.length}</strong> rezultata (prag ≥ {data.min_similarity}%)
                  {data.filtered_out_count > 0 && (
                    <span> • filtrirano {data.filtered_out_count} ispod praga</span>
                  )}
                </div>
                <div className="font-mono text-xs">{data.took_ms} ms</div>
              </div>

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
                          runSearch(data.query, mode, lower)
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
                  {data.results.map((item, idx) => (
                    <article
                      key={`${item.book_title}-${item.book_page}-${idx}`}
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
                          </div>
                          <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
                            {item.author || "Nepoznat autor"}
                            {item.year ? ` (${item.year})` : ""}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <span className="inline-flex items-center rounded-xl bg-blue-50 border border-blue-200 px-3 py-1 text-xs sm:text-sm font-bold text-blue-800">
                            Str. {item.book_page}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-xl border px-2.5 py-1 text-xs font-bold ${similarityBadgeClass(item.match_percent)}`}
                          >
                            {item.match_percent}% • {MATCH_TYPE_LABELS[item.match_type] || item.match_type}
                          </span>
                        </div>
                      </div>

                      <p className="text-sm sm:text-base text-foreground/90 leading-relaxed">
                        {item.ai_summary}
                      </p>

                      {item.buy_or_borrow_url && (
                        <div className="pt-2 border-t border-border flex justify-end">
                          <a
                            href={item.buy_or_borrow_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-accent hover:underline"
                          >
                            Kupi / Posudi <ExternalLink className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      )}
                    </article>
                  ))}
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
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={loadBooks}
              disabled={booksLoading}
              title="Osvježi popis knjiga"
              className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground shrink-0"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${booksLoading ? "animate-spin" : ""}`} />
            </Button>
          </div>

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
          ) : !booksData?.online ? (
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
            <ul className="max-h-[540px] overflow-y-auto divide-y divide-border/70 pr-1">
              {filteredBooks.map((book) => (
                <li key={book.id} className="py-2.5 first:pt-1 last:pb-1 space-y-1">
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
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-muted-foreground">
                    <span className="truncate">
                      {book.author || "Nepoznat autor"}
                      {book.year ? ` (${book.year})` : ""}
                    </span>
                    <span className="flex items-center gap-2 shrink-0">
                      {book.page_count !== null && (
                        <span className="font-mono">{formatNum(book.page_count)} str.</span>
                      )}
                      {book.buy_or_borrow_url && (
                        <a
                          href={book.buy_or_borrow_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Kupi / Posudi"
                          className="text-accent hover:underline inline-flex items-center gap-0.5"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </span>
                  </div>
                </li>
              ))}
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
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                {/* 1. AI Knjižnica danas */}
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

                {/* 2. AI Knjižnica ukupno */}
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

                {/* 3. Pristupni tokeni servisa */}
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
                      Izvor: {telemetry.config.source === "database" ? "baza" : telemetry.config.source === "env" ? "env" : "nije postavljeno"}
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

                {/* 4. Sustavna Gemini kvota (HRD-CMS) */}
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
    </div>
  )
}
