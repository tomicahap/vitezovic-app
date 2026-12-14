"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import {
  AlertCircle,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  RefreshCw,
  Search,
  Sparkles,
  ZoomIn,
} from "lucide-react"
import type { Book } from "@/contexts/library-context"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"

const DIGITAL_BOOKS_PAGE_SIZE = 18

interface DigitalBookSummary {
  id: number
  broj: number | null
  naslov: string
  autor: string | null
  godina: string | null
  izdavac: string | null
  signatura: string | null
  cover_url: string | null
  digital_page_count: number | null
  google_file_search_doc_name: string | null
  local_book_id: string | null
  is_digital: number
  catalogUrl: string
}

interface SourceChunkItem {
  index: number
  title: string
  text: string
  documentName: string | null
  uri: string | null
  pageNumber: number | null
  pageReferences: string[]
  book: DigitalBookSummary | null
}

interface MatchedBookItem extends DigitalBookSummary {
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
  storeName: string
  tookMs: number
  duration_ms?: number
  canSeePdfPages?: boolean
  filteredDocName: string | null
  filteredBook: DigitalBookSummary | null
  sources: SourceChunkItem[]
  matchedBooks: MatchedBookItem[]
  usage: {
    inputTokens: number
    outputTokens: number
    totalTokens: number
  } | null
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
  summarySnippet: string | null
  surnames: string[]
  places: string[]
  keywords: string[]
  catalogUrl: string
}

interface StatusResponse {
  configured: boolean
  hasApiKey: boolean
  storeNameConfigured: boolean
  model: string
  digitalBooksCount: number
  syncedWithGoogleDocCount: number
}

function renderTextWithHighlightedPages(text: string): React.ReactNode {
  if (!text) return null
  const pattern = /(Fizička\s+knjiga:\s*str\.\s*[^|\n;)]+\|\s*PDF:\s*str\.\s*\d+|Knjiga:\s*str\.\s*[^|\n;).,]+|\bstr\.\s*\d+(?:\s*[-–]\s*\d+)?)/gi
  const parts = text.split(pattern)
  if (parts.length === 1) return text

  return parts.map((part, idx) => {
    if (!part) return null
    const isPageCitation =
      /^Fizička\s+knjiga:/i.test(part) ||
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

export function DigitalLibraryAiSearch({
  books,
  canEdit = false,
  preselectedDocName,
  onOpenBook,
  onOpenCover,
  onBooksSynced,
}: {
  books: Book[]
  canEdit?: boolean
  preselectedDocName?: string | null
  onOpenBook: (book: Book) => void
  onOpenCover?: (info: { url: string; name: string; subtitle?: string }) => void
  onBooksSynced?: () => Promise<void> | void
}) {
  const [query, setQuery] = useState("")
  const [selectedDocName, setSelectedDocName] = useState<string>(preselectedDocName || "")
  const [searching, setSearching] = useState(false)
  const [searchElapsedMs, setSearchElapsedMs] = useState(0)
  const [syncingGoogle, setSyncingGoogle] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [result, setResult] = useState<AiSearchResponse | null>(null)
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [instantResults, setInstantResults] = useState<InstantCatalogBook[]>([])
  const [instantTotalMatches, setInstantTotalMatches] = useState(0)
  const [instantDurationMs, setInstantDurationMs] = useState<number | null>(null)
  const [instantLoading, setInstantLoading] = useState(false)
  const [bookListFilter, setBookListFilter] = useState("")
  const [bookListPage, setBookListPage] = useState(1)
  const inputRef = useRef<HTMLInputElement>(null)
  const instantAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    if (preselectedDocName !== undefined && preselectedDocName !== null) {
      setSelectedDocName(preselectedDocName)
    }
  }, [preselectedDocName])

  useEffect(() => {
    if (!searching) {
      setSearchElapsedMs(0)
      return
    }
    const start = Date.now()
    setSearchElapsedMs(0)
    const id = window.setInterval(() => {
      setSearchElapsedMs(Date.now() - start)
    }, 100)
    return () => window.clearInterval(id)
  }, [searching])

  const runInstantSearch = React.useCallback(async (q: string) => {
    const trimmed = q.trim()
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
        `/api/knjiznica/instant-search?q=${encodeURIComponent(trimmed)}&limit=9`,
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
  }, [])

  useEffect(() => {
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
  }, [query, runInstantSearch])

  const loadStatus = React.useCallback(async () => {
    try {
      const res = await fetch("/api/knjiznica/ai-search", { cache: "no-store" })
      if (res.ok) {
        setStatus(await res.json())
      }
    } catch {}
  }, [])

  useEffect(() => {
    loadStatus()
  }, [loadStatus])

  // Isključivo knjige podignute u Google File Search spremište
  const googleBooks = useMemo(() => {
    return books
      .filter((b) => Boolean(b.google_file_search_doc_name?.trim()))
      .sort((a, b) => a.naslov.localeCompare(b.naslov, "hr"))
  }, [books])

  const filteredGoogleBooks = useMemo(() => {
    const q = bookListFilter.trim().toLowerCase()
    if (!q) return googleBooks
    return googleBooks.filter(
      (b) =>
        b.naslov.toLowerCase().includes(q) ||
        (b.autor ?? "").toLowerCase().includes(q) ||
        (b.signatura ?? "").toLowerCase().includes(q) ||
        (b.godina ?? "").toLowerCase().includes(q)
    )
  }, [googleBooks, bookListFilter])

  const totalBookPages = Math.max(1, Math.ceil(filteredGoogleBooks.length / DIGITAL_BOOKS_PAGE_SIZE))
  const safeBookPage = Math.min(bookListPage, totalBookPages)
  const pagedGoogleBooks = filteredGoogleBooks.slice(
    (safeBookPage - 1) * DIGITAL_BOOKS_PAGE_SIZE,
    safeBookPage * DIGITAL_BOOKS_PAGE_SIZE
  )

  async function handleSyncFromGoogle() {
    setSyncingGoogle(true)
    setErrorMsg(null)
    try {
      const res = await fetch("/api/knjiznica/sync-from-google", { method: "POST" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = data?.error || "Sinkronizacija iz Google File Search spremišta nije uspjela."
        toast.error(msg)
        return
      }
      await onBooksSynced?.()
      await loadStatus()
      toast.success(
        `Google File Search sinkroniziran: ukupno ${data.totalInGoogleStore || 0} knjiga (${data.createdCount || 0} novih, ${data.linkedExistingCount || 0} povezanih s postojećim katalogom, ${data.alreadySyncedCount || 0} već povezanih).`
      )
    } catch {
      toast.error("Mrežna greška pri sinkronizaciji iz Google File Searcha.")
    } finally {
      setSyncingGoogle(false)
    }
  }

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = query.trim()
    if (!trimmed) {
      toast.error("Unesite pitanje ili pojam za pretragu digitalnih knjiga.")
      inputRef.current?.focus()
      return
    }

    setSearching(true)
    setErrorMsg(null)
    runInstantSearch(trimmed)
    try {
      const res = await fetch("/api/knjiznica/ai-search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: trimmed,
          google_doc_name: selectedDocName.trim() || null,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = data?.error || "Pretraga digitalnih knjiga trenutno nije uspjela."
        setErrorMsg(msg)
        toast.error(msg)
        return
      }
      setResult(data as AiSearchResponse)
    } catch {
      const msg = "Mrežna greška pri komunikaciji s AI pretragom."
      setErrorMsg(msg)
      toast.error(msg)
    } finally {
      setSearching(false)
    }
  }

  function handleOpenBookById(bookId: number) {
    const found = books.find((b) => b.id === bookId)
    if (found) {
      onOpenBook(found)
    }
  }

  return (
    <div className="space-y-6">
      {/* AI Tražilica */}
      <section className="rounded-2xl border-2 border-[#CEA369]/60 bg-card shadow-sm overflow-hidden">
        <div className="bg-[#1B2B36] text-[#F2EFE9] px-5 py-4 border-b-2 border-[#CEA369] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#CEA369]" />
              <h3 className="font-serif text-lg font-bold tracking-tight">
                Digitalna knjižnica — AI pretraga knjiga
              </h3>
              <Badge className="bg-[#CEA369]/20 text-[#F3D19C] border border-[#CEA369]/50 text-[10px] font-mono">
                Google Gemini File Search
              </Badge>
            </div>
            <p className="text-xs text-[#F2EFE9]/80">
              Pretražujte sva skenirana i obrađena izdanja podignuta u Google File Search bazu uz točne reference stranica i citirane odlomke.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {status && (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold border ${
                  status.configured
                    ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                    : "border-amber-400/50 bg-amber-500/20 text-amber-200"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    status.configured ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                {status.configured ? `Povezano (${status.model})` : "Nedostaje GEMINI_API_KEY"}
              </span>
            )}
            {canEdit && (
              <Button
                type="button"
                size="sm"
                disabled={syncingGoogle}
                onClick={handleSyncFromGoogle}
                className="h-8 rounded-full bg-white/10 hover:bg-white/20 text-[#F2EFE9] border border-[#CEA369]/70 px-3 text-xs font-semibold gap-1.5"
                title="Povuci i upari sve knjige koje se već nalaze u Google File Search spremištu"
              >
                {syncingGoogle ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#CEA369]" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5 text-[#CEA369]" />
                )}
                {syncingGoogle ? "Sinkroniziram..." : "Sinkroniziraj iz Google File Searcha"}
              </Button>
            )}
          </div>
        </div>

        <form onSubmit={handleSearch} className="p-4 sm:p-6 space-y-4 bg-[#FBF9F6]">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            <div className="lg:col-span-7 space-y-1.5">
              <label
                htmlFor="digital-ai-query"
                className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Upit za pretragu sadržaja
              </label>
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <input
                  id="digital-ai-query"
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder='npr. "Gdje se spominje prezime Happ u Antunovcu?"'
                  className="w-full h-11 rounded-xl border-2 border-border bg-white pl-10 pr-4 text-sm text-[#1B2B36] placeholder:text-muted-foreground/70 focus:outline-none focus:border-[#CEA369]"
                />
              </div>
            </div>

            <div className="lg:col-span-5 space-y-1.5">
              <label
                htmlFor="digital-ai-book-filter"
                className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
              >
                Odabir knjige (opcionalno)
              </label>
              <select
                id="digital-ai-book-filter"
                value={selectedDocName}
                onChange={(e) => setSelectedDocName(e.target.value)}
                className="w-full h-11 rounded-xl border-2 border-border bg-white px-3 text-sm text-[#1B2B36] focus:outline-none focus:border-[#CEA369]"
              >
                <option value="">
                  Sve knjige u Google File Search bazi ({googleBooks.length})
                </option>
                {googleBooks.map((b) => (
                  <option key={b.id} value={b.google_file_search_doc_name || ""}>
                    {b.naslov}
                    {b.autor ? ` — ${b.autor}` : ""}
                    {b.godina ? ` (${b.godina})` : ""}
                    {b.digital_page_count ? ` [${b.digital_page_count} str.]` : ""}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              Lokalna pretraga kataloga je trenutačna, a AI daje kratki opisni odgovor s oznakom stranice u knjizi (članovi tijela Društva vide i PDF stranicu).
            </p>
            <Button
              type="submit"
              disabled={searching}
              className="min-h-10 rounded-full bg-[#1B2B36] text-[#F2EFE9] border-2 border-[#CEA369] hover:bg-[#1B2B36]/90 px-5 font-bold gap-2 shadow-sm"
            >
              {searching ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#CEA369]" />
              ) : (
                <Sparkles className="h-4 w-4 text-[#CEA369]" />
              )}
              {searching ? "AI pretražuje knjige..." : "AI pretraga sadržaja knjiga"}
            </Button>
          </div>
        </form>
      </section>

      {/* Trenutačni lokalni rezultati iz SQLite baze (< 100 ms) */}
      {query.trim().length >= 2 && (instantLoading || instantResults.length > 0) && (
        <section className="rounded-2xl border border-[#CEA369]/50 bg-white p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-[#D97706]" />
              <h4 className="font-serif text-sm sm:text-base font-bold text-[#1B2B36]">
                Trenutačni rezultati u katalogu ({instantTotalMatches})
              </h4>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground font-mono">
              {instantLoading ? (
                <span className="inline-flex items-center gap-1">
                  <Loader2 className="h-3 w-3 animate-spin" /> Tražim…
                </span>
              ) : (
                instantDurationMs !== null && <span>{instantDurationMs} ms</span>
              )}
            </div>
          </div>

          {instantResults.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {instantResults.map((ib) => (
                <div
                  key={`instant-${ib.id}`}
                  className="rounded-xl border border-border bg-[#FBF9F6] p-3 flex gap-3 hover:border-[#CEA369] transition-colors"
                >
                  {ib.cover_url ? (
                    <img
                      src={ib.cover_url}
                      alt={ib.naslov}
                      className="h-20 w-14 rounded-lg object-cover border border-border shrink-0"
                    />
                  ) : (
                    <div className="h-20 w-14 rounded-lg bg-[#1B2B36] text-[#CEA369] flex items-center justify-center shrink-0">
                      <BookOpen className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="font-serif text-xs font-bold text-[#1B2B36] line-clamp-2">
                      {ib.naslov}
                    </p>
                    {(ib.autor || ib.godina) && (
                      <p className="text-[11px] text-muted-foreground truncate">
                        {[ib.autor, ib.godina].filter(Boolean).join(" · ")}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-1">
                      {ib.matchedIn.map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-amber-100/90 border border-[#CEA369]/60 px-1.5 py-0.2 text-[9px] font-bold text-[#7C2D12]"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleOpenBookById(ib.id)}
                        className="text-[11px] font-semibold text-blue-700 hover:underline"
                      >
                        Detalji
                      </button>
                      {ib.google_file_search_doc_name && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDocName(ib.google_file_search_doc_name || "")
                            inputRef.current?.focus()
                          }}
                          className="text-[11px] font-semibold text-[#1B2B36] hover:underline"
                        >
                          Ograniči AI na ovu knjigu
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Status napretka AI pretrage (2-4 s) */}
      {searching && (
        <div className="rounded-2xl border-2 border-[#CEA369]/70 bg-[#FBF9F6] p-4 sm:p-5 shadow-xs space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-semibold text-[#1B2B36]">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin text-[#D97706]" />
              Pretražujem sadržaj digitaliziranih knjiga putem Google File Searcha…
            </span>
            <span className="font-mono text-xs text-muted-foreground">
              {(searchElapsedMs / 1000).toFixed(1).replace(".", ",")} s (obično 2–4 s)
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E8E4DE]">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-[#1B2B36] via-[#CEA369] to-[#1B2B36]" />
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Pretraga nije uspjela</p>
            <p className="text-xs text-red-800 mt-0.5">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Prikaz AI odgovora i izvora */}
      {result && (
        <div className="space-y-5">
          <article className="rounded-2xl border-2 border-[#CEA369] bg-white shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-[#FBF9F6] px-5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#D97706]" />
                <span className="font-serif text-base font-bold text-[#1B2B36]">
                  Odgovor iz digitalizirane građe
                </span>
                {result.filteredBook && (
                  <Badge className="bg-sky-50 text-sky-900 border border-sky-200 text-[10px]">
                    Knjiga: {result.filteredBook.naslov}
                  </Badge>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                <span className="font-mono" title="Model koji je uspješno obradio upit">
                  Aktivni model: <strong className="text-[#1B2B36]">{result.model}</strong>
                </span>
                {result.failoverOccurred && (
                  <Badge
                    variant="outline"
                    className="border-amber-300 bg-amber-50 text-amber-900 text-[10px]"
                    title={result.failoverNote || "Automatsko prebacivanje na slobodni model"}
                  >
                    Automatski prebačeno
                  </Badge>
                )}
                <span>·</span>
                <span>{(result.tookMs / 1000).toFixed(2)} s</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 gap-1 rounded-full text-xs bg-white"
                  onClick={() => {
                    navigator.clipboard?.writeText(result.answer)
                    toast.success("Odgovor kopiran u međuspremnik.")
                  }}
                >
                  <Copy className="h-3 w-3" /> Kopiraj
                </Button>
              </div>
            </div>

            <div className="p-5 sm:p-6 space-y-3">
              {result.answer.split(/\n{2,}/).map((para, idx) => (
                <p
                  key={idx}
                  className="text-sm leading-relaxed text-[#1B2B36] whitespace-pre-wrap"
                >
                  {renderTextWithHighlightedPages(para)}
                </p>
              ))}
              {!result.canSeePdfPages && (
                <p className="pt-1 text-xs italic text-muted-foreground">
                  Prikazan je sažeti opis i broj stranice u knjizi. Za uvid u cjeloviti tekst ili presliku stranice obratite se knjižnici Društva.
                </p>
              )}
              <div className="pt-2 border-t border-border/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>
                  Odgovor generiran za{" "}
                  {(((result.duration_ms ?? result.tookMs) || 0) / 1000)
                    .toFixed(1)
                    .replace(".", ",")}{" "}
                  s
                </span>
                <span className="font-mono opacity-80">
                  {result.model_used || result.model}
                </span>
              </div>
            </div>
          </article>

          {/* Korištene knjige */}
          {result.matchedBooks.length > 0 && (
            <div className="space-y-3">
              <h4 className="font-serif text-base font-bold text-[#1B2B36] flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#CEA369]" />
                Korištene knjige iz kataloga ({result.matchedBooks.length})
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {result.matchedBooks.map((mb) => (
                  <div
                    key={mb.id}
                    className="rounded-xl border border-border bg-white p-3.5 flex gap-3.5 shadow-2xs hover:border-[#CEA369] transition-colors"
                  >
                    <div className="shrink-0">
                      {mb.cover_url ? (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenCover?.({
                              url: mb.cover_url!,
                              name: mb.naslov,
                              subtitle: mb.autor || undefined,
                            })
                          }
                          className="group relative h-28 w-20 rounded-lg border border-border overflow-hidden bg-slate-50 shadow-xs"
                        >
                          <img
                            src={mb.cover_url}
                            alt={mb.naslov}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute bottom-1 right-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/65 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                            <ZoomIn className="h-3 w-3" />
                          </span>
                        </button>
                      ) : (
                        <div className="flex h-28 w-20 flex-col items-center justify-center rounded-lg border border-[#CEA369]/45 bg-[#1B2B36] text-[#CEA369] px-1 text-center">
                          <BookOpen className="h-5 w-5" />
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                            <Cloud className="h-2.5 w-2.5" /> Digitalno
                          </span>
                          {mb.broj && (
                            <span className="text-[11px] font-mono text-muted-foreground">
                              #{mb.broj}
                            </span>
                          )}
                          <span className="text-[11px] text-muted-foreground">
                            {mb.chunkCount}{" "}
                            {mb.chunkCount === 1 ? "citirani odlomak" : "citirana odlomka"}
                          </span>
                        </div>
                        <p className="font-serif text-sm font-bold text-[#1B2B36] line-clamp-2">
                          {mb.naslov}
                        </p>
                        {(mb.autor || mb.godina) && (
                          <p className="text-xs text-muted-foreground truncate">
                            {[mb.autor, mb.godina].filter(Boolean).join(" · ")}
                          </p>
                        )}
                        {mb.pageReferences.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {mb.pageReferences.map((ref, idx) => (
                              <span
                                key={idx}
                                className="rounded border border-[#CEA369]/70 bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#1B2B36]"
                              >
                                {ref}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => handleOpenBookById(mb.id)}
                          className="h-7 rounded-full border-[#CEA369] text-xs text-[#1B2B36] hover:bg-amber-50 gap-1"
                        >
                          <BookOpen className="h-3 w-3 text-[#D97706]" />
                          Detalji u katalogu
                        </Button>
                        <Link
                          href={mb.catalogUrl}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                        >
                          Otvori zapis <ExternalLink className="h-3 w-3" />
                        </Link>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Citirani odlomci iz groundingMetadata (samo za članove tijela Društva / moderatore / admina) */}
          {result.canSeePdfPages && result.sources.length > 0 && (
            <div className="space-y-3">
              <h4 className="font-serif text-base font-bold text-[#1B2B36] flex items-center gap-2">
                <FileText className="h-4 w-4 text-[#CEA369]" />
                Citirani odlomci iz dokumenata ({result.sources.length})
              </h4>
              <div className="space-y-2.5">
                {result.sources.map((src) => (
                  <div
                    key={src.index}
                    className="rounded-xl border border-border bg-white p-4 space-y-2 shadow-2xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#1B2B36] px-1.5 font-mono text-[10px] font-bold text-[#CEA369]">
                          {src.index}
                        </span>
                        <span className="font-semibold text-xs text-[#1B2B36]">
                          {src.book?.naslov || src.title}
                        </span>
                        {src.book?.autor && (
                          <span className="text-xs text-muted-foreground">
                            — {src.book.autor}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {src.pageReferences.map((ref, idx) => (
                          <span
                            key={idx}
                            className="rounded border border-[#CEA369] bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1B2B36]"
                          >
                            {ref}
                          </span>
                        ))}
                        {src.book && (
                          <button
                            type="button"
                            onClick={() => handleOpenBookById(src.book!.id)}
                            className="text-[11px] font-semibold text-blue-700 hover:underline ml-1"
                          >
                            Karton knjige
                          </button>
                        )}
                      </div>
                    </div>
                    {src.text ? (
                      <p className="text-xs leading-relaxed text-slate-700 whitespace-pre-wrap">
                        {renderTextWithHighlightedPages(src.text)}
                      </p>
                    ) : (
                      <p className="text-xs italic text-muted-foreground">
                        Odlomak je korišten kao kontekst bez vraćenog tekstualnog isječka.
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Katalog knjiga u Google File Search bazi */}
      <section className="space-y-3 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-bold text-[#1B2B36] flex items-center gap-2">
              <Cloud className="h-4 w-4 text-sky-700" />
              Knjige u Google File Search bazi ({googleBooks.length})
            </h3>
            <p className="text-xs text-muted-foreground">
              Prikazane su isključivo knjige obrađene i podignute u Google File Search spremište.
            </p>
          </div>
          {googleBooks.length > 0 && (
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="text"
                value={bookListFilter}
                onChange={(e) => {
                  setBookListFilter(e.target.value)
                  setBookListPage(1)
                }}
                placeholder="Filtriraj knjige po naslovu ili autoru..."
                className="w-full h-9 rounded-lg border border-border bg-white pl-8 pr-3 text-xs focus:outline-none focus:border-[#CEA369]"
              />
            </div>
          )}
        </div>

        {googleBooks.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center space-y-3">
            <BookOpen className="mx-auto h-8 w-8 text-muted-foreground/40" />
            <p className="text-sm font-semibold text-[#1B2B36]">
              U katalogu još nema povezanih knjiga iz Google File Searcha
            </p>
            <p className="text-xs text-muted-foreground max-w-lg mx-auto">
              Ako ste već podigli knjige u Google File Search spremište, kliknite gumb{" "}
              <strong>„Sinkroniziraj iz Google File Searcha”</strong> iznad da se sve automatski povuku u katalog s oznakom{" "}
              <strong>Digitalno</strong>. AI pretraga iznad već sada pretražuje cijelo Google File Search spremište.
            </p>
          </div>
        ) : filteredGoogleBooks.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-8 text-center text-xs text-muted-foreground">
            Nema knjiga koje odgovaraju filtru „{bookListFilter}”.
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {pagedGoogleBooks.map((book) => {
                const isSelectedForSearch =
                  Boolean(selectedDocName) &&
                  book.google_file_search_doc_name === selectedDocName

                return (
                  <div
                    key={`digital-${book.id}`}
                    className={`rounded-2xl border p-3.5 bg-white flex gap-3.5 shadow-2xs transition-all ${
                      isSelectedForSearch
                        ? "border-[#CEA369] ring-2 ring-[#CEA369]/40"
                        : "border-border hover:border-[#CEA369]/80"
                    }`}
                  >
                    <div className="shrink-0">
                      {book.cover_url ? (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenCover?.({
                              url: book.cover_url!,
                              name: book.naslov,
                              subtitle: book.autor || undefined,
                            })
                          }
                          className="group relative h-32 w-24 rounded-xl border border-border overflow-hidden bg-slate-50 shadow-xs"
                        >
                          <img
                            src={book.cover_url}
                            alt={book.naslov}
                            className="h-full w-full object-cover"
                          />
                          <span className="absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                            <ZoomIn className="h-3.5 w-3.5" />
                          </span>
                        </button>
                      ) : (
                        <div className="flex h-32 w-24 flex-col items-center justify-center rounded-xl border border-[#CEA369]/45 bg-[#1B2B36] text-[#CEA369] px-2 text-center">
                          <BookOpen className="h-6 w-6" />
                          <span className="mt-1 text-[9px] text-[#F2EFE9]/60">Digitalno</span>
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                            <Cloud className="h-2.5 w-2.5" /> Digitalno
                          </span>
                          {(book.digital_page_count || book.stranice) && (
                            <span className="text-[10px] font-mono text-muted-foreground">
                              {book.digital_page_count || book.stranice} str.
                            </span>
                          )}
                        </div>
                        <h4 className="font-serif text-sm font-bold text-[#1B2B36] line-clamp-2">
                          {book.naslov}
                        </h4>
                        {book.autor && (
                          <p className="text-xs text-muted-foreground truncate">{book.autor}</p>
                        )}
                        {(book.izdavac || book.godina) && (
                          <p className="text-[11px] text-muted-foreground/80 truncate">
                            {[book.izdavac, book.godina].filter(Boolean).join(" · ")}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => onOpenBook(book)}
                          className="h-7 rounded-full text-[11px] px-2.5"
                        >
                          Detalji
                        </Button>
                        {book.google_file_search_doc_name && (
                          <Button
                            type="button"
                            size="sm"
                            onClick={() => {
                              setSelectedDocName(book.google_file_search_doc_name || "")
                              inputRef.current?.focus()
                              window.scrollTo({ top: 0, behavior: "smooth" })
                            }}
                            className="h-7 rounded-full bg-[#1B2B36] text-[#F2EFE9] border border-[#CEA369] hover:bg-[#1B2B36]/90 text-[11px] px-2.5 gap-1"
                          >
                            <Search className="h-3 w-3 text-[#CEA369]" />
                            Pretraži knjigu
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>

            {totalBookPages > 1 && (
              <div className="pt-2 flex items-center justify-between text-xs text-muted-foreground">
                <span>
                  Prikazano {(safeBookPage - 1) * DIGITAL_BOOKS_PAGE_SIZE + 1}–
                  {Math.min(safeBookPage * DIGITAL_BOOKS_PAGE_SIZE, filteredGoogleBooks.length)} od{" "}
                  {filteredGoogleBooks.length} knjiga
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={safeBookPage <= 1}
                    onClick={() => setBookListPage((p) => Math.max(1, p - 1))}
                    className="h-7 w-7 p-0"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </Button>
                  <span className="px-2 font-mono">
                    {safeBookPage} / {totalBookPages}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={safeBookPage >= totalBookPages}
                    onClick={() => setBookListPage((p) => Math.min(totalBookPages, p + 1))}
                    className="h-7 w-7 p-0"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  )
}
