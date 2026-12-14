"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import { toast } from "sonner"
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Loader2,
  RefreshCw,
  Search,
  ZoomIn,
} from "lucide-react"
import type { Book } from "@/contexts/library-context"
import { Button } from "@/components/ui/button"

const DIGITAL_BOOKS_PAGE_SIZE = 18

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
  surnames: string[]
  places: string[]
  keywords: string[]
  catalogUrl: string
}

export function DigitalLibraryAiSearch({
  books,
  canEdit = false,
  onOpenBook,
  onOpenCover,
  onBooksSynced,
}: {
  books: Book[]
  canEdit?: boolean
  onOpenBook: (book: Book) => void
  onOpenCover?: (info: { url: string; name: string; subtitle?: string }) => void
  onBooksSynced?: () => Promise<void> | void
}) {
  const [query, setQuery] = useState("")
  const [syncingGoogle, setSyncingGoogle] = useState(false)
  const [instantResults, setInstantResults] = useState<InstantCatalogBook[]>([])
  const [instantTotalMatches, setInstantTotalMatches] = useState(0)
  const [instantDurationMs, setInstantDurationMs] = useState<number | null>(null)
  const [instantLoading, setInstantLoading] = useState(false)
  const [bookListFilter, setBookListFilter] = useState("")
  const [bookListPage, setBookListPage] = useState(1)
  const inputRef = useRef<HTMLInputElement>(null)
  const instantAbortRef = useRef<AbortController | null>(null)

  const runInstantSearch = React.useCallback(async (q: string, opts?: { log?: boolean }) => {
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
      const params = new URLSearchParams({
        q: trimmed,
        limit: "100",
      })
      if (opts?.log) {
        params.set("log", "1")
      }
      const res = await fetch(
        `/api/knjiznica/instant-search?${params.toString()}`,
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
    try {
      const res = await fetch("/api/knjiznica/sync-from-google", { method: "POST" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        const msg = data?.error || "Sinkronizacija iz Google File Search spremišta nije uspjela."
        toast.error(msg)
        return
      }
      await onBooksSynced?.()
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
    if (trimmed.length < 2) {
      toast.error("Unesite barem 2 znaka (prezime, mjesto ili pojam) za pretragu digitalnih knjiga.")
      inputRef.current?.focus()
      return
    }

    await runInstantSearch(trimmed, { log: true })
  }

  function handleOpenBookById(bookId: number) {
    const found = books.find((b) => b.id === bookId)
    if (found) {
      onOpenBook(found)
    }
  }

  return (
    <div className="space-y-6">
      {/* Tražilica Digitalne knjižnice */}
      <section className="rounded-2xl border-2 border-[#CEA369]/60 bg-card shadow-sm overflow-hidden">
        <div className="bg-[#1B2B36] text-[#F2EFE9] px-5 py-4 border-b-2 border-[#CEA369] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Search className="h-4 w-4 text-[#CEA369]" />
              <h3 className="font-serif text-lg font-bold tracking-tight">
                Digitalna knjižnica — Pretraga knjiga i sadržaja
              </h3>
            </div>
            <p className="text-xs text-[#F2EFE9]/80">
              Trenutačna pretraga kataloga i punog teksta svih obrađenih i skeniranih knjiga uz prikaz pronađenih stranica.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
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
          <div className="space-y-1.5">
            <label
              htmlFor="digital-ai-query"
              className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground"
            >
              Upit za pretragu sadržaja (pretražuje sve knjige u bazi: {googleBooks.length})
            </label>
            <div className="relative">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                id="digital-ai-query"
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder='npr. "Kovačević" ili "Antunovac"'
                className="w-full h-11 rounded-xl border-2 border-border bg-white pl-10 pr-4 text-sm text-[#1B2B36] placeholder:text-muted-foreground/70 focus:outline-none focus:border-[#CEA369]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              Pretraga kataloga i OCR stranica je trenutačna i prikazuje pronađene knjige s brojevima stranica.
            </p>
            <Button
              type="submit"
              disabled={instantLoading}
              className="min-h-10 rounded-full bg-[#1B2B36] text-[#F2EFE9] border-2 border-[#CEA369] hover:bg-[#1B2B36]/90 px-5 font-bold gap-2 shadow-sm"
            >
              {instantLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#CEA369]" />
              ) : (
                <Search className="h-4 w-4 text-[#CEA369]" />
              )}
              {instantLoading ? "Pretražujem…" : "Pretraži katalog"}
            </Button>
          </div>
        </form>
      </section>

      {/* Trenutačni rezultati iz kataloga (< 50 ms) */}
      {query.trim().length >= 2 && (
        <section className="rounded-2xl border border-[#CEA369]/50 bg-white p-4 sm:p-5 shadow-xs space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-[#D97706]" />
              <h4 className="font-serif text-sm sm:text-base font-bold text-[#1B2B36]">
                Trenutačni rezultati iz kataloga ({instantTotalMatches})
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

          {instantResults.length > 0 ? (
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
                          <p className="text-[10px] text-muted-foreground line-clamp-2 italic">
                            {ib.pageMatches[0].snippet}
                          </p>
                        )}
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={() => handleOpenBookById(ib.id)}
                        className="text-[11px] font-semibold text-blue-700 hover:underline"
                      >
                        Detalji u katalogu
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : !instantLoading ? (
            <p className="text-xs text-muted-foreground py-2">
              Nema pronađenih knjiga za upit „{query.trim()}”. Pokušajte s drugim pojmom.
            </p>
          ) : null}
        </section>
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
                return (
                  <div
                    key={`digital-${book.id}`}
                    className="rounded-2xl border border-border hover:border-[#CEA369]/80 p-3.5 bg-white flex gap-3.5 shadow-2xs transition-all"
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
