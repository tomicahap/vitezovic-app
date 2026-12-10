"use client"

import { FormEvent, useEffect, useState } from "react"
import Link from "next/link"
import { AlertCircle, BookOpen, ExternalLink, Loader2, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { useAuth } from "@/contexts/auth-context"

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

export function BookIndexSearch() {
  const { user } = useAuth()
  const [status, setStatus] = useState<StatusInfo | null>(null)
  const [query, setQuery] = useState("")
  const [mode, setMode] = useState<SearchMode>("auto")
  const [minSimilarity, setMinSimilarity] = useState<number>(60)
  const [loading, setLoading] = useState(false)
  const [progressPct, setProgressPct] = useState(0)
  const [progressMsg, setProgressMsg] = useState("")
  const [elapsedSec, setElapsedSec] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<SearchResponse | null>(null)

  function buildAuthHeaders(): Record<string, string> {
    if (!user) return {}
    return {
      "x-user-id": String(user.id ?? ""),
      "x-user-role": String(user.role ?? ""),
      "x-user-email": String(user.email ?? ""),
    }
  }

  useEffect(() => {
    let active = true
    async function loadInitialStatus() {
      try {
        const res = await fetch("/api/book-index/status", {
          cache: "no-store",
          headers: buildAuthHeaders(),
        })
        if (!res.ok) return
        const json = (await res.json()) as StatusInfo
        if (!active) return
        setStatus(json)
        if (json.defaultMode) setMode(json.defaultMode)
        if (json.defaultMinSimilarity) setMinSimilarity(json.defaultMinSimilarity)
      } catch {
        // Ignore silent status probe error
      }
    }
    loadInitialStatus()
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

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
          ...buildAuthHeaders(),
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

  return (
    <div className="space-y-5 max-w-4xl">
      {status && (!status.configured || !status.online) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/80 px-4 py-3 text-xs sm:text-sm text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-amber-700 shrink-0" />
            <span>
              {!status.configured
                ? "Servis za pretragu skeniranih knjiga još nije povezan."
                : "Servis za pretragu knjiga trenutno ne odgovara."}
            </span>
          </div>
          {user?.role === "admin" && (
            <Link
              href="/settings?tab=integrations"
              className="font-semibold text-amber-900 underline hover:no-underline"
            >
              Otvori Postavke → Integracije
            </Link>
          )}
        </div>
      )}

      <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-serif text-lg sm:text-xl font-bold text-foreground flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-accent" />
            Pretraga sadržaja knjiga
          </h3>
          {status?.online && (
            <span className="text-xs text-muted-foreground">
              Dostupno {status.totalBooks} knjiga ({status.totalPages} str.)
            </span>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ime, prezime, mjesto, godina ili opisno pitanje..."
                className="pl-10 h-11 bg-background"
              />
            </div>
            <Button type="submit" disabled={loading} className="h-11 px-6 gap-2 shrink-0">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
              {loading ? "Tražim..." : "Pretraži"}
            </Button>
          </div>

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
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

            <div className="flex flex-wrap items-center gap-3">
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
                className="w-32 sm:w-40 accent-primary cursor-pointer"
              />
              <div className="flex items-center gap-1">
                {SIMILARITY_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setMinSimilarity(preset)}
                    className={`px-2 py-0.5 rounded-md text-xs font-medium transition-colors ${
                      minSimilarity === preset
                        ? "bg-primary text-primary-foreground"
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
              className="h-full bg-primary transition-all duration-300"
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
            <div>{data.took_ms} ms</div>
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
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        {item.book_code && (
                          <Badge variant="secondary" className="font-mono text-xs">
                            {item.book_code}
                          </Badge>
                        )}
                        <h4 className="text-base sm:text-lg font-bold text-foreground">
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
  )
}
