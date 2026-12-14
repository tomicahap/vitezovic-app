"use client"

import React, { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import {
  AlertCircle,
  BookOpen,
  Cloud,
  Copy,
  ExternalLink,
  FileText,
  Loader2,
  Search,
  Sparkles,
  ZoomIn,
} from "lucide-react"
import type { Book } from "@/contexts/library-context"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"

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
  storeName: string
  tookMs: number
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
  const pattern = /(Fizička\s+knjiga:\s*str\.\s*[^|\n;)]+\|\s*PDF:\s*str\.\s*\d+|\bstr\.\s*\d+(?:\s*[-–]\s*\d+)?)/gi
  const parts = text.split(pattern)
  if (parts.length === 1) return text

  return parts.map((part, idx) => {
    if (!part) return null
    const isPageCitation =
      /^Fizička\s+knjiga:/i.test(part) || /^str\.\s*\d+/i.test(part)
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
  preselectedDocName,
  onOpenBook,
  onOpenCover,
}: {
  books: Book[]
  preselectedDocName?: string | null
  onOpenBook: (book: Book) => void
  onOpenCover?: (info: { url: string; name: string; subtitle?: string }) => void
}) {
  const [query, setQuery] = useState("")
  const [selectedDocName, setSelectedDocName] = useState<string>(preselectedDocName || "")
  const [searching, setSearching] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [result, setResult] = useState<AiSearchResponse | null>(null)
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (preselectedDocName !== undefined && preselectedDocName !== null) {
      setSelectedDocName(preselectedDocName)
    }
  }, [preselectedDocName])

  useEffect(() => {
    let active = true
    fetch("/api/knjiznica/ai-search")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setStatus(data)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [])

  const digitalBooks = useMemo(() => {
    return books
      .filter((b) => b.is_digital === 1 || Boolean(b.google_file_search_doc_name?.trim()))
      .sort((a, b) => a.naslov.localeCompare(b.naslov, "hr"))
  }, [books])

  const searchableBooks = useMemo(() => {
    return digitalBooks.filter((b) => Boolean(b.google_file_search_doc_name?.trim()))
  }, [digitalBooks])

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
        <div className="bg-[#1B2B36] text-[#F2EFE9] px-5 py-4 border-b-2 border-[#CEA369] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#CEA369]" />
              <h3 className="font-serif text-lg font-bold tracking-tight">
                AI pretraga sadržaja digitalnih knjiga
              </h3>
              <Badge className="bg-[#CEA369]/20 text-[#F3D19C] border border-[#CEA369]/50 text-[10px] font-mono">
                Gemini File Search
              </Badge>
            </div>
            <p className="text-xs text-[#F2EFE9]/80">
              Postavite pitanje prirodnim jezikom ili pretražite prezimena, mjesta i pojmove kroz cijelu digitaliziranu građu uz točne brojeve stranica.
            </p>
          </div>
          {status && (
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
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
            </div>
          )}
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
                  Sve digitalne knjige ({searchableBooks.length > 0 ? searchableBooks.length : digitalBooks.length})
                </option>
                {searchableBooks.map((b) => (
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
              Model odgovara isključivo na temelju indeksiranog teksta i navodi oznake stranica{" "}
              <span className="font-mono text-[#1B2B36] font-semibold">
                Fizička knjiga: str. X | PDF: str. Y
              </span>
              .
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
              {searching ? "Pretražujem digitalne knjige..." : "Pretraži sadržaj knjiga"}
            </Button>
          </div>
        </form>
      </section>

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
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                <span className="font-mono">{result.model}</span>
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

          {/* Citirani odlomci iz groundingMetadata */}
          {result.sources.length > 0 && (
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

      {/* Katalog digitalnih knjiga */}
      <section className="space-y-3 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-serif text-lg font-bold text-[#1B2B36] flex items-center gap-2">
              <Cloud className="h-4 w-4 text-sky-700" />
              Sinkronizirane digitalne knjige ({digitalBooks.length})
            </h3>
            <p className="text-xs text-muted-foreground">
              Knjige s oznakom „Digitalno” spremne za pregled u katalogu i AI pretragu sadržaja.
            </p>
          </div>
        </div>

        {digitalBooks.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center space-y-2">
            <BookOpen className="mx-auto h-8 w-8 text-muted-foreground/40" />
            <p className="text-sm font-semibold text-[#1B2B36]">
              Još nema digitalnih knjiga u katalogu
            </p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Kada lokalna aplikacija sinkronizira digitaliziranu knjigu putem rute{" "}
              <code className="font-mono">/api/knjiznica/sync-digital-book</code> ili označite knjigu kao{" "}
              <strong>Digitalno</strong>, prikazat će se ovdje.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {digitalBooks.map((book) => {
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
        )}
      </section>
    </div>
  )
}
