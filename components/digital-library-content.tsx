"use client"

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import {
  BookOpen,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Download,
  ExternalLink,
  File,
  FileText,
  FileType2,
  Globe,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Link2,
  List,
  Loader2,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react"
import { DesktopHeaderNav } from "@/components/desktop-header-nav"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { confirmAction } from "@/components/ui/confirm-dialog"
import { CoverLightbox } from "./library-cover-lightbox"
import { UnsavedChangesGuard } from "@/components/unsaved-changes-guard"
import {
  CloseActionButton,
  DeleteActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"
import { SectionTabsBar } from "@/components/ui/section-tabs"
import { useAuth } from "@/contexts/auth-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import {
  getDigitalLibraryPermissions,
  getPhysicalLibraryPermissions,
} from "@/lib/inquiry-permissions"
import { generateId } from "@/lib/utils"

const PAGE_SIZE = 18

export interface DigitalBook {
  id: number
  physical_book_id?: number | null
  broj?: number | null
  autor?: string | null
  naslov: string
  podnaslov?: string | null
  izdavac?: string | null
  mjesto?: string | null
  godina?: string | null
  isbn?: string | null
  stranice?: number | null
  jezik?: string | null
  signatura?: string | null
  udk?: string | null
  napomena?: string | null
  cover_url?: string | null
  source_url?: string | null
  attachments?: { id: string; name: string; url: string; fileType: string; size?: number }[]
  local_book_id?: string | null
  google_file_search_doc_name?: string | null
  digital_page_count?: number | null
  indexed_pages_count?: number
  digital_metadata?: {
    udk?: string
    inventory_number?: string
    summary?: string
    keywords?: string[]
    surnames?: string[]
    places?: string[]
    source_pages?: number
    ocr_pages?: number
    indexed_pages_count?: number
    synced_at?: string
    synced_from_physical_at?: string
    [key: string]: any
  } | null
  ai_enriched_fields?: string[]
  ai_enriched_at?: string | null
  ai_enriched_source?: string | null
  is_scanned?: number
  is_digitized?: number
  in_ai_index?: number
  ai_book_code?: string | null
}

interface DigitalBookPageRow {
  id: number
  book_id: number
  pdf_page?: number
  printed_page_label: string
  content: string
  updated_at?: string
}

interface InstantSearchBook {
  id: number
  physical_book_id?: number | null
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
}

function parseListInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,;\n]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  )
}

function FileIcon({ fileType }: { fileType: string }) {
  if (fileType === "image") return <ImageIcon className="h-5 w-5 text-blue-500" />
  if (fileType === "pdf") return <FileType2 className="h-5 w-5 text-red-500" />
  return <File className="h-5 w-5 text-indigo-500" />
}

function formatBytes(bytes?: number): string {
  if (!bytes) return ""
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function DigitalBookDetailDialog({
  book: initial,
  canEdit,
  canViewPhysical,
  onSaved,
  onDeleted,
  onClose,
}: {
  book: DigitalBook
  canEdit: boolean
  canViewPhysical: boolean
  onSaved: (updated: DigitalBook) => void
  onDeleted: (deletedId: number) => void
  onClose: () => void
}) {
  const { user } = useAuth()
  const { addLog } = useActivityLog()

  const [book, setBook] = useState<DigitalBook>(initial)
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [tab, setTab] = useState<"info" | "metadata" | "pages" | "attachments">("info")
  const [uploading, setUploading] = useState(false)
  const [lightbox, setLightbox] = useState<{ url: string; name: string; subtitle?: string } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const [summaryDraft, setSummaryDraft] = useState(String(initial.digital_metadata?.summary || ""))
  const [keywordsDraft, setKeywordsDraft] = useState(
    Array.isArray(initial.digital_metadata?.keywords) ? initial.digital_metadata!.keywords!.join(", ") : ""
  )
  const [surnamesDraft, setSurnamesDraft] = useState(
    Array.isArray(initial.digital_metadata?.surnames) ? initial.digital_metadata!.surnames!.join(", ") : ""
  )
  const [placesDraft, setPlacesDraft] = useState(
    Array.isArray(initial.digital_metadata?.places) ? initial.digital_metadata!.places!.join(", ") : ""
  )

  const [enrichingOnline, setEnrichingOnline] = useState(false)
  const [onlineProposals, setOnlineProposals] = useState<Array<{
    field: string
    label: string
    currentValue: string
    proposedValue: string
    isMissing: boolean
  }>>([])
  const [selectedProposalFields, setSelectedProposalFields] = useState<Record<string, boolean>>({})

  // OCR Pages state
  const [pages, setPages] = useState<DigitalBookPageRow[]>([])
  const [pagesTotal, setPagesTotal] = useState(0)
  const [pagesLoading, setPagesLoading] = useState(false)
  const [pagesSearch, setPagesSearch] = useState("")
  const [canSeeFullText, setCanSeeFullText] = useState(false)
  const [editingPage, setEditingPage] = useState<{
    pdf_page: string
    printed_page_label: string
    content: string
  } | null>(null)
  const [savingPage, setSavingPage] = useState(false)

  const loadPages = useCallback(async (searchQuery = "") => {
    setPagesLoading(true)
    try {
      const qs = new URLSearchParams({ limit: "100" })
      if (searchQuery.trim()) qs.set("search", searchQuery.trim())
      const res = await fetch(`/api/digital-library/${initial.id}/pages?${qs.toString()}`, {
        cache: "no-store",
      })
      if (!res.ok) return
      const data = await res.json().catch(() => ({}))
      setPages(Array.isArray(data.pages) ? data.pages : [])
      setPagesTotal(Number(data.total || 0))
      setCanSeeFullText(Boolean(data.canSeeFullText))
    } finally {
      setPagesLoading(false)
    }
  }, [initial.id])

  useEffect(() => {
    if (tab === "pages") {
      loadPages(pagesSearch)
    }
  }, [tab, loadPages, pagesSearch])

  function patch(u: Partial<DigitalBook>) {
    setBook((prev) => ({ ...prev, ...u }))
    setIsDirty(true)
  }

  async function handleSave() {
    if (!book.naslov?.trim()) {
      toast.error("Naslov digitalne knjige je obavezan.")
      return
    }
    setIsSaving(true)
    try {
      const mergedMeta = {
        ...(book.digital_metadata || {}),
        summary: summaryDraft.trim() || undefined,
        keywords: parseListInput(keywordsDraft),
        surnames: parseListInput(surnamesDraft),
        places: parseListInput(placesDraft),
      }
      const payload = {
        action: "update",
        id: book.id,
        broj: book.broj !== undefined && book.broj !== null && String(book.broj) !== "" ? Number(book.broj) : null,
        naslov: book.naslov.trim(),
        podnaslov: book.podnaslov || null,
        autor: book.autor || null,
        izdavac: book.izdavac || null,
        mjesto: book.mjesto || null,
        godina: book.godina || null,
        isbn: book.isbn || null,
        stranice: book.stranice ? Number(book.stranice) : null,
        digital_page_count: book.digital_page_count ? Number(book.digital_page_count) : null,
        jezik: book.jezik || "Hrvatski",
        signatura: book.signatura || null,
        udk: book.udk || null,
        napomena: book.napomena || null,
        cover_url: book.cover_url || null,
        source_url: book.source_url || null,
        local_book_id: book.local_book_id || null,
        google_file_search_doc_name: book.google_file_search_doc_name || null,
        attachments: book.attachments || [],
        digital_metadata: mergedMeta,
      }
      const res = await fetch("/api/digital-library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Spremanje promjena nije uspjelo.")
        return
      }
      setBook(data.book)
      setIsDirty(false)
      onSaved(data.book)
      toast.success("Promjene u Digitalnoj knjižnici su spremljene.")
    } catch {
      toast.error("Mrežna greška pri spremanju digitalne knjige.")
    } finally {
      setIsSaving(false)
    }
  }

  async function handleSafeClose() {
    if (isDirty && !(await confirmAction("Promjene na digitalnoj knjizi nisu spremljene. Zatvoriti bez spremanja?"))) {
      return
    }
    onClose()
  }

  async function handleDelete() {
    if (!(await confirmAction(`Jeste li sigurni da želite obrisati digitalnu knjigu „${book.naslov}”? (Bit će premještena u Smeće)`))) {
      return
    }
    try {
      const res = await fetch("/api/digital-library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", id: book.id }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        toast.error(err.error || "Brisanje nije uspjelo.")
        return
      }
      toast.success("Digitalna knjiga je premještena u Smeće.")
      onDeleted(book.id)
      onClose()
    } catch {
      toast.error("Mrežna greška pri brisanju.")
    }
  }

  async function handleUploadCover(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setUploading(true)
    try {
      const form = new FormData()
      form.append("file", file)
      const res = await fetch("/api/meetings/upload", { method: "POST", body: form })
      if (res.ok) {
        const data = await res.json()
        patch({ cover_url: data.url })
        toast.success("Naslovnica je učitana. Kliknite Spremi promjene.")
      }
    } finally {
      setUploading(false)
      e.target.value = ""
    }
  }

  async function handleUploadAttachments(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files
    if (!files || !files.length) return
    setUploading(true)
    try {
      const next = [...(book.attachments || [])]
      for (let i = 0; i < files.length; i++) {
        const form = new FormData()
        form.append("file", files[i])
        const res = await fetch("/api/meetings/upload", { method: "POST", body: form })
        if (res.ok) {
          const d = await res.json()
          next.push({ id: generateId(), ...d })
        }
      }
      patch({ attachments: next })
    } finally {
      setUploading(false)
      e.target.value = ""
    }
  }

  async function handleEnrichOnline() {
    if (!book.naslov?.trim() && !book.isbn?.trim() && !book.source_url?.trim()) {
      toast.error("Unesite barem naslov, ISBN ili poveznicu izvora prije AI provjere.")
      return
    }
    setEnrichingOnline(true)
    setOnlineProposals([])
    try {
      const res = await fetch("/api/ai/library-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "enrich_online",
          bookId: book.id,
          book,
          sourceUrl: book.source_url?.trim() || undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Online AI provjera nije uspjela.")
        return
      }
      const props = Array.isArray(data.proposals) ? data.proposals : []
      setOnlineProposals(props)
      const sel: Record<string, boolean> = {}
      for (const p of props) sel[p.field] = Boolean(p.isMissing)
      setSelectedProposalFields(sel)
      if (props.length === 0) {
        toast.info("Nisu pronađeni novi podaci za dopunu.")
      } else {
        toast.success(`Pronađeno ${props.length} prijedloga dopune.`)
      }
    } catch {
      toast.error("Mrežna greška pri online AI provjeri.")
    } finally {
      setEnrichingOnline(false)
    }
  }

  function applySelectedProposals() {
    const chosen = onlineProposals.filter((p) => selectedProposalFields[p.field])
    if (chosen.length === 0) return
    const updates: Partial<DigitalBook> = {}
    for (const p of chosen) {
      if (p.field === "stranice") {
        const n = parseInt(p.proposedValue, 10)
        if (Number.isFinite(n) && n > 0) updates.stranice = n
      } else {
        ;(updates as any)[p.field] = p.proposedValue
      }
    }
    patch(updates)
    setOnlineProposals([])
    toast.success("Odabrani podaci su umetnuti. Kliknite Spremi promjene.")
  }

  async function handleSaveOcrPage(e: React.FormEvent) {
    e.preventDefault()
    if (!editingPage) return
    const pdfNum = Number(editingPage.pdf_page)
    if (!Number.isFinite(pdfNum) || pdfNum < 1) {
      toast.error("Broj PDF stranice mora biti pozitivan cijeli broj.")
      return
    }
    setSavingPage(true)
    try {
      const res = await fetch(`/api/digital-library/${book.id}/pages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upsert",
          pdf_page: pdfNum,
          printed_page_label: editingPage.printed_page_label,
          content: editingPage.content,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Spremanje stranice nije uspjelo.")
        return
      }
      toast.success("OCR stranica spremljena u indeks pretrage.")
      setEditingPage(null)
      await loadPages(pagesSearch)
      const nextCount = Number(data.totalPages || pagesTotal)
      const updated = { ...book, indexed_pages_count: nextCount }
      setBook(updated)
      onSaved(updated)
    } finally {
      setSavingPage(false)
    }
  }

  async function handleDeleteOcrPage(pdfPage: number) {
    if (!(await confirmAction(`Obrisati indeksiranu PDF stranicu ${pdfPage}?`))) return
    const res = await fetch(`/api/digital-library/${book.id}/pages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "delete", pdf_page: pdfPage }),
    })
    if (res.ok) {
      const data = await res.json().catch(() => ({}))
      toast.success(`Stranica ${pdfPage} uklonjena iz indeksa.`)
      await loadPages(pagesSearch)
      const updated = { ...book, indexed_pages_count: Number(data.totalPages || 0) }
      setBook(updated)
      onSaved(updated)
    }
  }

  useEffect(() => {
    if (user) {
      addLog({
        userId: user.id.toString(),
        userName: user.name,
        userRole: user.role,
        action: "Pregled digitalne knjige",
        details: `Pregledana digitalna knjiga #${initial.id}: „${initial.naslov}”`,
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial.id])

  const attachCount = (book.attachments || []).length
  const indexedCount = Number(book.indexed_pages_count ?? pagesTotal ?? 0)

  return (
    <>
      {lightbox && (
        <CoverLightbox
          url={lightbox.url}
          name={lightbox.name}
          subtitle={lightbox.subtitle}
          onClose={() => setLightbox(null)}
        />
      )}
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
        <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
          {/* Header */}
          <div className="flex items-start justify-between gap-4 border-b border-border p-5 sm:p-6 bg-card">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                {book.broj !== null && book.broj !== undefined && (
                  <span className="rounded bg-secondary px-2 py-0.5 font-mono text-xs text-muted-foreground">
                    #{book.broj}
                  </span>
                )}
                <Badge className="bg-sky-700 text-white text-[10px] gap-1">
                  <Cloud className="h-3 w-3" /> Digitalna knjižnica
                </Badge>
                {book.physical_book_id ? (
                  <Badge variant="outline" className="text-[10px] border-emerald-300 bg-emerald-50 text-emerald-900 gap-1">
                    <Link2 className="h-3 w-3" /> Povezano s fizičkom knjigom #{book.physical_book_id}
                  </Badge>
                ) : (
                  <Badge variant="outline" className="text-[10px] border-sky-200 bg-sky-50 text-sky-900">
                    Samo digitalno izdanje
                  </Badge>
                )}
              </div>
              <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#1B2B36] leading-snug">
                {book.naslov}
              </h2>
              {book.autor && <p className="text-sm text-muted-foreground">{book.autor}</p>}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {book.physical_book_id && canViewPhysical && (
                <Link
                  href={`/library?bookId=${book.physical_book_id}`}
                  className="inline-flex items-center gap-1 rounded-full border border-[#CEA369] bg-[#FBF9F6] px-3 py-1.5 text-xs font-semibold text-[#1B2B36] hover:bg-amber-50"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[#CEA369]" />
                  Fizička knjiga
                </Link>
              )}
              <button
                type="button"
                onClick={handleSafeClose}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground border border-border"
                aria-label="Zatvori prozor"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* Section Tabs */}
          <SectionTabsBar
            variant="detail"
            value={tab}
            onValueChange={(id) => setTab(id as any)}
            ariaLabel="Sekcije digitalne knjige"
            tabs={[
              { id: "info", label: "Podaci i katalog", shortLabel: "Podaci", icon: BookOpen },
              { id: "metadata", label: "Digitalni metapodaci", shortLabel: "Metapodaci", icon: Sparkles },
              { id: "pages", label: "OCR stranice", shortLabel: "Stranice", icon: Layers, count: indexedCount },
              { id: "attachments", label: "Prilozi", icon: Paperclip, count: attachCount },
            ]}
          />

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            {tab === "info" && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row gap-4 rounded-xl border border-border bg-[#FBF9F6] p-4">
                  <div className="shrink-0 flex flex-col items-center gap-2">
                    {book.cover_url ? (
                      <div className="relative h-36 w-24 overflow-hidden rounded-xl border border-border bg-white shadow-sm">
                        <img
                          src={book.cover_url}
                          alt={book.naslov}
                          className="h-full w-full object-cover cursor-pointer"
                          onClick={() => setLightbox({ url: book.cover_url!, name: book.naslov })}
                        />
                      </div>
                    ) : (
                      <div className="flex h-36 w-24 flex-col items-center justify-center rounded-xl border border-[#CEA369]/50 bg-[#1B2B36] text-[#CEA369]">
                        <BookOpen className="h-6 w-6" />
                        <span className="mt-1 text-[9px] text-[#F2EFE9]/70">Bez naslovnice</span>
                      </div>
                    )}
                    {canEdit && (
                      <label className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-border bg-white px-2.5 py-1 text-[11px] font-semibold hover:bg-secondary">
                        <Camera className="h-3 w-3" />
                        {uploading ? "Slanje..." : "Promijeni sliku"}
                        <input type="file" accept="image/*" className="hidden" onChange={handleUploadCover} />
                      </label>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 space-y-2.5">
                    {canEdit && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs text-muted-foreground">
                          Uredite bibliografske podatke ili dopunite knjigu putem AI pretrage.
                        </p>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={enrichingOnline}
                          onClick={handleEnrichOnline}
                          className="h-8 rounded-full border-[#CEA369] bg-white text-xs font-semibold gap-1.5"
                        >
                          {enrichingOnline ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-[#D97706]" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5 text-[#D97706]" />
                          )}
                          Dopuni podatke (AI)
                        </Button>
                      </div>
                    )}
                    <div>
                      <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Web izvor / poveznica
                      </Label>
                      {canEdit ? (
                        <Input
                          value={book.source_url ?? ""}
                          onChange={(e) => patch({ source_url: e.target.value })}
                          placeholder="https://..."
                          className="mt-1 bg-white text-xs"
                        />
                      ) : (
                        <p className="text-xs text-muted-foreground mt-1 break-all">
                          {book.source_url || "—"}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {onlineProposals.length > 0 && (
                  <div className="rounded-xl border border-amber-300 bg-amber-50/60 p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#7C2D12]">AI prijedlozi dopune</span>
                      <div className="flex gap-1.5">
                        <CloseActionButton label="Zatvori" size="sm" onClick={() => setOnlineProposals([])} />
                        <SaveActionButton label="Primijeni" size="sm" onClick={applySelectedProposals} />
                      </div>
                    </div>
                    <div className="space-y-1.5">
                      {onlineProposals.map((p) => (
                        <label key={p.field} className="flex items-start gap-2 rounded-lg bg-white p-2 border border-border text-xs cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(selectedProposalFields[p.field])}
                            onChange={(e) =>
                              setSelectedProposalFields((prev) => ({ ...prev, [p.field]: e.target.checked }))
                            }
                            className="mt-0.5 accent-emerald-700"
                          />
                          <div>
                            <span className="font-bold">{p.label}: </span>
                            <span className="text-emerald-900 font-medium">{p.proposedValue}</span>
                          </div>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    { label: "Naslov", key: "naslov", full: true },
                    { label: "Podnaslov", key: "podnaslov", full: true },
                    { label: "Autor(i)", key: "autor", full: true },
                    { label: "Izdavač", key: "izdavac" },
                    { label: "Mjesto izdanja", key: "mjesto" },
                    { label: "Godina", key: "godina" },
                    { label: "ISBN", key: "isbn" },
                    { label: "Signatura", key: "signatura" },
                    { label: "UDK", key: "udk" },
                    { label: "Inventarni br.", key: "broj" },
                    { label: "Digitalne stranice", key: "digital_page_count" },
                    { label: "Jezik", key: "jezik" },
                  ].map(({ label, key, full }) => (
                    <div key={key} className={full ? "sm:col-span-2" : ""}>
                      <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        {label}
                      </Label>
                      {canEdit ? (
                        <Input
                          value={(book as any)[key] ?? ""}
                          onChange={(e) => patch({ [key]: e.target.value } as Partial<DigitalBook>)}
                          className="mt-1 bg-background"
                        />
                      ) : (
                        <p className="mt-1 text-sm text-foreground">
                          {(book as any)[key] || <span className="text-muted-foreground/60 italic">—</span>}
                        </p>
                      )}
                    </div>
                  ))}
                  <div className="sm:col-span-2">
                    <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                      Napomena / opis
                    </Label>
                    {canEdit ? (
                      <textarea
                        rows={3}
                        value={book.napomena ?? ""}
                        onChange={(e) => patch({ napomena: e.target.value })}
                        className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:border-[#CEA369]"
                      />
                    ) : (
                      <p className="mt-1 text-sm text-muted-foreground whitespace-pre-wrap">
                        {book.napomena || <span className="italic">Bez napomene.</span>}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            {tab === "metadata" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl border border-sky-200 bg-sky-50/40 p-4">
                  <div>
                    <Label className="text-[10px] font-bold uppercase tracking-wider text-sky-900">
                      Local Book ID
                    </Label>
                    {canEdit ? (
                      <Input
                        value={book.local_book_id ?? ""}
                        onChange={(e) => patch({ local_book_id: e.target.value })}
                        placeholder="npr. knjiga_001"
                        className="mt-1 bg-white font-mono text-xs"
                      />
                    ) : (
                      <p className="mt-1 font-mono text-xs">{book.local_book_id || "—"}</p>
                    )}
                  </div>
                  <div>
                    <Label className="text-[10px] font-bold uppercase tracking-wider text-sky-900">
                      Google File Search Doc Name
                    </Label>
                    {canEdit ? (
                      <Input
                        value={book.google_file_search_doc_name ?? ""}
                        onChange={(e) => patch({ google_file_search_doc_name: e.target.value })}
                        placeholder="fileSearchStores/.../documents/..."
                        className="mt-1 bg-white font-mono text-xs"
                      />
                    ) : (
                      <p className="mt-1 font-mono text-xs break-all">
                        {book.google_file_search_doc_name || "—"}
                      </p>
                    )}
                  </div>
                </div>

                <div>
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Sažetak za pretragu
                  </Label>
                  {canEdit ? (
                    <textarea
                      rows={3}
                      value={summaryDraft}
                      onChange={(e) => {
                        setSummaryDraft(e.target.value)
                        setIsDirty(true)
                      }}
                      placeholder="Kratki opis sadržaja knjige koji se pretražuje u katalogu..."
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:border-[#CEA369]"
                    />
                  ) : (
                    <p className="mt-1 text-sm text-muted-foreground whitespace-pre-wrap">
                      {summaryDraft || "—"}
                    </p>
                  )}
                </div>

                <div>
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Prezimena u knjizi (odvojeno zarezom)
                  </Label>
                  {canEdit ? (
                    <textarea
                      rows={2}
                      value={surnamesDraft}
                      onChange={(e) => {
                        setSurnamesDraft(e.target.value)
                        setIsDirty(true)
                      }}
                      placeholder="npr. Kovačević, Horvat, Babić..."
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:border-[#CEA369]"
                    />
                  ) : (
                    <p className="mt-1 text-sm">{surnamesDraft || "—"}</p>
                  )}
                </div>

                <div>
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Mjesta i područja (odvojeno zarezom)
                  </Label>
                  {canEdit ? (
                    <textarea
                      rows={2}
                      value={placesDraft}
                      onChange={(e) => {
                        setPlacesDraft(e.target.value)
                        setIsDirty(true)
                      }}
                      placeholder="npr. Zagreb, Antunovac, Varaždin..."
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:border-[#CEA369]"
                    />
                  ) : (
                    <p className="mt-1 text-sm">{placesDraft || "—"}</p>
                  )}
                </div>

                <div>
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    Ključne riječi (odvojeno zarezom)
                  </Label>
                  {canEdit ? (
                    <textarea
                      rows={2}
                      value={keywordsDraft}
                      onChange={(e) => {
                        setKeywordsDraft(e.target.value)
                        setIsDirty(true)
                      }}
                      placeholder="npr. rodoslovlje, matične knjige, župa..."
                      className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:border-[#CEA369]"
                    />
                  ) : (
                    <p className="mt-1 text-sm">{keywordsDraft || "—"}</p>
                  )}
                </div>
              </div>
            )}

            {tab === "pages" && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      value={pagesSearch}
                      onChange={(e) => setPagesSearch(e.target.value)}
                      placeholder="Filtriraj indeksirane stranice po pojmu ili broju stranice..."
                      className="pl-9 text-xs bg-background"
                    />
                  </div>
                  {canEdit && (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() =>
                        setEditingPage({
                          pdf_page: String(pagesTotal + 1),
                          printed_page_label: "",
                          content: "",
                        })
                      }
                      className="rounded-full bg-[#1B2B36] text-[#F2EFE9] border border-[#CEA369] gap-1.5 text-xs"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#CEA369]" /> Dodaj / uredi stranicu
                    </Button>
                  )}
                </div>

                {editingPage && canEdit && (
                  <form
                    onSubmit={handleSaveOcrPage}
                    className="rounded-xl border-2 border-[#CEA369]/60 bg-[#FBF9F6] p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#1B2B36]">
                        Uređivanje OCR stranice (automatski ažurira FTS5 indeks)
                      </span>
                      <button
                        type="button"
                        onClick={() => setEditingPage(null)}
                        className="text-xs text-muted-foreground hover:text-foreground"
                      >
                        Zatvori
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label className="text-[10px] font-bold uppercase">PDF stranica *</Label>
                        <Input
                          type="number"
                          min={1}
                          required
                          value={editingPage.pdf_page}
                          onChange={(e) =>
                            setEditingPage((prev) => (prev ? { ...prev, pdf_page: e.target.value } : prev))
                          }
                          className="mt-1 bg-white text-xs"
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] font-bold uppercase">Oznaka str. u knjizi</Label>
                        <Input
                          value={editingPage.printed_page_label}
                          onChange={(e) =>
                            setEditingPage((prev) =>
                              prev ? { ...prev, printed_page_label: e.target.value } : prev
                            )
                          }
                          placeholder="npr. 42 ili XII"
                          className="mt-1 bg-white text-xs"
                        />
                      </div>
                    </div>
                    <div>
                      <Label className="text-[10px] font-bold uppercase">OCR tekst stranice</Label>
                      <textarea
                        rows={5}
                        value={editingPage.content}
                        onChange={(e) =>
                          setEditingPage((prev) => (prev ? { ...prev, content: e.target.value } : prev))
                        }
                        placeholder="Tekst ove stranice knjige za pretraživanje..."
                        className="mt-1 w-full rounded-lg border border-border bg-white p-2.5 text-xs focus:outline-none focus:border-[#CEA369]"
                      />
                    </div>
                    <div className="flex justify-end gap-2">
                      <CloseActionButton label="Odustani" size="sm" onClick={() => setEditingPage(null)} />
                      <SaveActionButton type="submit" label="Spremi stranicu" size="sm" loading={savingPage} />
                    </div>
                  </form>
                )}

                {pagesLoading ? (
                  <div className="flex items-center justify-center py-10 text-xs text-muted-foreground gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Učitavanje indeksiranih stranica...
                  </div>
                ) : pages.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
                    {pagesSearch
                      ? `Nema stranica koje odgovaraju upitu „${pagesSearch}”.`
                      : "Ova knjiga još nema učitanih OCR stranica u lokalnom FTS5 indeksu."}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {pages.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-xl border border-border bg-[#FBF9F6] p-3 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs font-semibold text-[#1B2B36]">
                            {p.pdf_page !== undefined && (
                              <span className="rounded bg-white border border-border px-2 py-0.5 font-mono text-[11px]">
                                PDF str. {p.pdf_page}
                              </span>
                            )}
                            {p.printed_page_label && (
                              <span className="text-[#7C2D12]">
                                Stranica u knjizi: {p.printed_page_label}
                              </span>
                            )}
                          </div>
                          {canEdit && p.pdf_page !== undefined && (
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px] bg-white"
                                onClick={() =>
                                  setEditingPage({
                                    pdf_page: String(p.pdf_page),
                                    printed_page_label: p.printed_page_label || "",
                                    content: p.content || "",
                                  })
                                }
                              >
                                Uredi
                              </Button>
                              <button
                                type="button"
                                onClick={() => handleDeleteOcrPage(p.pdf_page!)}
                                className="rounded p-1 text-red-600 hover:bg-red-50"
                                title="Obriši stranicu"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                        {canSeeFullText ? (
                          <p className="text-xs text-muted-foreground whitespace-pre-wrap line-clamp-4">
                            {p.content || <span className="italic">Prazna stranica</span>}
                          </p>
                        ) : (
                          <p className="text-[11px] text-muted-foreground italic">
                            Puni tekst stranice vidljiv je urednicima Digitalne knjižnice i članovima tijela.
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "attachments" && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold">Digitalni prilozi</h3>
                    <p className="text-xs text-muted-foreground">PDF datoteke, slike ili dokumenti uz izdanje.</p>
                  </div>
                  {canEdit && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => fileRef.current?.click()}
                      disabled={uploading}
                    >
                      {uploading ? "Slanje..." : <><Plus className="h-4 w-4" /> Dodaj datoteku</>}
                    </Button>
                  )}
                  <input
                    ref={fileRef}
                    type="file"
                    className="hidden"
                    accept="image/*,.pdf,.doc,.docx"
                    multiple
                    onChange={handleUploadAttachments}
                  />
                </div>

                {attachCount === 0 ? (
                  <div
                    className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border py-10 text-center hover:border-[#CEA369]"
                    onClick={() => canEdit && fileRef.current?.click()}
                  >
                    <Paperclip className="mb-2 h-7 w-7 text-muted-foreground/40" />
                    <p className="text-xs text-muted-foreground">
                      {canEdit ? "Kliknite za dodavanje priloga" : "Nema priloga."}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {(book.attachments || []).map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center gap-3 rounded-lg border border-border bg-card p-3"
                      >
                        <FileIcon fileType={att.fileType} />
                        <div className="flex-1 min-w-0">
                          <p className="truncate text-sm font-medium">{att.name}</p>
                          {att.size && (
                            <p className="text-[10px] text-muted-foreground">{formatBytes(att.size)}</p>
                          )}
                        </div>
                        <a
                          href={att.url}
                          download
                          target="_blank"
                          rel="noreferrer"
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"
                        >
                          <Download className="h-4 w-4" />
                        </a>
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() =>
                              patch({ attachments: (book.attachments || []).filter((a) => a.id !== att.id) })
                            }
                            className="rounded-lg p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <ModalActionFooter
            className="rounded-b-2xl"
            left={
              canEdit ? (
                <DeleteActionButton label="Obriši" size="sm" onClick={handleDelete} />
              ) : undefined
            }
            right={
              <>
                <CloseActionButton label="Zatvori" onClick={handleSafeClose} />
                {canEdit && (
                  <SaveActionButton
                    label="Spremi promjene"
                    loading={isSaving}
                    isDirty={isDirty}
                    disabled={isSaving || !isDirty}
                    onClick={handleSave}
                  />
                )}
              </>
            }
          />
        </div>
      </div>

      <UnsavedChangesGuard
        when={isDirty}
        description={`Promjene na digitalnoj knjizi „${book.naslov}” još nisu spremljene.`}
        onDiscard={() => setIsDirty(false)}
        onSaveAndLeave={async () => {
          await handleSave()
          return true
        }}
      />
    </>
  )
}

function AddDigitalBookDialog({
  onCreated,
  onClose,
}: {
  onCreated: (book: DigitalBook) => void
  onClose: () => void
}) {
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    naslov: "",
    autor: "",
    godina: "",
    izdavac: "",
    mjesto: "",
    signatura: "",
    udk: "",
    local_book_id: "",
    digital_page_count: "",
    napomena: "",
    summary: "",
    surnames: "",
    places: "",
    keywords: "",
  })

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.naslov.trim()) {
      toast.error("Naslov digitalne knjige je obavezan.")
      return
    }
    setSaving(true)
    try {
      const res = await fetch("/api/digital-library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "add",
          naslov: form.naslov.trim(),
          autor: form.autor.trim() || null,
          godina: form.godina.trim() || null,
          izdavac: form.izdavac.trim() || null,
          mjesto: form.mjesto.trim() || null,
          signatura: form.signatura.trim() || null,
          udk: form.udk.trim() || null,
          local_book_id: form.local_book_id.trim() || null,
          digital_page_count: form.digital_page_count ? Number(form.digital_page_count) : null,
          stranice: form.digital_page_count ? Number(form.digital_page_count) : null,
          napomena: form.napomena.trim() || null,
          digital_metadata: {
            summary: form.summary.trim() || undefined,
            surnames: parseListInput(form.surnames),
            places: parseListInput(form.places),
            keywords: parseListInput(form.keywords),
          },
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Dodavanje digitalne knjige nije uspjelo.")
        return
      }
      toast.success("Nova digitalna knjiga dodana je u Digitalnu knjižnicu.")
      onCreated(data.book)
      onClose()
    } catch {
      toast.error("Mrežna greška pri dodavanju digitalne knjige.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <form
        onSubmit={handleSubmit}
        className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-border p-5">
          <div>
            <h2 className="font-serif text-xl font-bold text-[#1B2B36]">Nova digitalna knjiga</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Unos izravno u odvojenu bazu Digitalne knjižnice (sažetak, prezimena, mjesta, OCR).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary border border-border"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Naslov *
              </Label>
              <Input
                required
                value={form.naslov}
                onChange={(e) => setForm({ ...form, naslov: e.target.value })}
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-2">
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Autor(i)
              </Label>
              <Input
                value={form.autor}
                onChange={(e) => setForm({ ...form, autor: e.target.value })}
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Godina
              </Label>
              <Input
                value={form.godina}
                onChange={(e) => setForm({ ...form, godina: e.target.value })}
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Broj stranica
              </Label>
              <Input
                type="number"
                min={1}
                value={form.digital_page_count}
                onChange={(e) => setForm({ ...form, digital_page_count: e.target.value })}
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Izdavač
              </Label>
              <Input
                value={form.izdavac}
                onChange={(e) => setForm({ ...form, izdavac: e.target.value })}
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Mjesto izdanja
              </Label>
              <Input
                value={form.mjesto}
                onChange={(e) => setForm({ ...form, mjesto: e.target.value })}
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Signatura
              </Label>
              <Input
                value={form.signatura}
                onChange={(e) => setForm({ ...form, signatura: e.target.value })}
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Local Book ID
              </Label>
              <Input
                value={form.local_book_id}
                onChange={(e) => setForm({ ...form, local_book_id: e.target.value })}
                className="mt-1 font-mono text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Prezimena (odvojeno zarezom)
              </Label>
              <Input
                value={form.surnames}
                onChange={(e) => setForm({ ...form, surnames: e.target.value })}
                placeholder="npr. Kovačević, Horvat..."
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-2">
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Mjesta i ključne riječi
              </Label>
              <Input
                value={form.places}
                onChange={(e) => setForm({ ...form, places: e.target.value })}
                placeholder="npr. Zagreb, Slavonija..."
                className="mt-1"
              />
            </div>
            <div className="sm:col-span-2">
              <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                Sažetak / napomena
              </Label>
              <textarea
                rows={3}
                value={form.summary}
                onChange={(e) => setForm({ ...form, summary: e.target.value })}
                className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        <ModalActionFooter
          className="rounded-b-2xl"
          right={
            <>
              <CloseActionButton label="Odustani" onClick={onClose} />
              <SaveActionButton type="submit" label="Spremi u bazu" loading={saving} />
            </>
          }
        />
      </form>
    </div>
  )
}

export function DigitalLibraryContent() {
  const { user } = useAuth()
  const digitalPerms = useMemo(() => getDigitalLibraryPermissions(user), [user])
  const physicalPerms = useMemo(() => getPhysicalLibraryPermissions(user), [user])
  const canEdit = digitalPerms.edit
  const canViewPhysical = physicalPerms.view

  const [books, setBooks] = useState<DigitalBook[]>([])
  const [loading, setLoading] = useState(true)
  const [stats, setStats] = useState<{
    totalBooks: number
    totalSourcePages: number
    totalOcrPages: number
    indexedPagesCount: number
  } | null>(null)

  const [query, setQuery] = useState("")
  const [instantResults, setInstantResults] = useState<InstantSearchBook[]>([])
  const [instantTotal, setInstantTotal] = useState(0)
  const [instantDurationMs, setInstantDurationMs] = useState<number | null>(null)
  const [instantLoading, setInstantLoading] = useState(false)
  const [canSeePdfPages, setCanSeePdfPages] = useState(false)

  const [listFilter, setListFilter] = useState("")
  const [scopeFilter, setScopeFilter] = useState<"all" | "linked" | "digital_only" | "with_ocr">("all")
  const [viewMode, setViewMode] = useState<"cards" | "table">("cards")
  const [page, setPage] = useState(1)

  const [selectedBook, setSelectedBook] = useState<DigitalBook | null>(null)
  const [showAddDialog, setShowAddDialog] = useState(false)
  const [syncingGoogle, setSyncingGoogle] = useState(false)
  const [coverLightbox, setCoverLightbox] = useState<{ url: string; name: string; subtitle?: string } | null>(null)

  const instantAbortRef = useRef<AbortController | null>(null)
  const handledUrlBookRef = useRef(false)

  const loadBooks = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/digital-library", { cache: "no-store" })
      if (res.ok) {
        const data = await res.json().catch(() => ({}))
        setBooks(Array.isArray(data.books) ? data.books : [])
        if (data.stats) setStats(data.stats)
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadBooks()
  }, [loadBooks])

  useEffect(() => {
    if (handledUrlBookRef.current || books.length === 0 || typeof window === "undefined") return
    const rawId = new URLSearchParams(window.location.search).get("bookId")
    if (!rawId) return
    const numId = Number(rawId)
    if (!Number.isFinite(numId) || numId <= 0) return
    const found = books.find((b) => b.id === numId)
    if (found) {
      handledUrlBookRef.current = true
      setSelectedBook(found)
    }
  }, [books])

  const runInstantSearch = useCallback(async (q: string, log = false) => {
    const trimmed = q.trim()
    instantAbortRef.current?.abort()
    if (trimmed.length < 2) {
      setInstantResults([])
      setInstantTotal(0)
      setInstantDurationMs(null)
      setInstantLoading(false)
      return
    }
    const controller = new AbortController()
    instantAbortRef.current = controller
    setInstantLoading(true)
    try {
      const params = new URLSearchParams({ q: trimmed, limit: "100" })
      if (log) params.set("log", "1")
      const res = await fetch(`/api/knjiznica/instant-search?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      })
      if (!res.ok) return
      const data = await res.json().catch(() => ({}))
      if (!controller.signal.aborted) {
        setInstantResults(Array.isArray(data.books) ? data.books : [])
        setInstantTotal(Number(data.totalMatches || 0))
        setInstantDurationMs(typeof data.duration_ms === "number" ? data.duration_ms : null)
        setCanSeePdfPages(Boolean(data.canSeePdfPages))
      }
    } catch (err: any) {
      if (err?.name !== "AbortError") {
        setInstantResults([])
      }
    } finally {
      if (!controller.signal.aborted) setInstantLoading(false)
    }
  }, [])

  useEffect(() => {
    const trimmed = query.trim()
    if (trimmed.length < 2) {
      instantAbortRef.current?.abort()
      setInstantResults([])
      setInstantTotal(0)
      setInstantDurationMs(null)
      setInstantLoading(false)
      return
    }
    const t = window.setTimeout(() => runInstantSearch(trimmed, false), 120)
    return () => window.clearTimeout(t)
  }, [query, runInstantSearch])

  async function handleSyncFromGoogle() {
    setSyncingGoogle(true)
    try {
      const res = await fetch("/api/knjiznica/sync-from-google", { method: "POST" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Sinkronizacija iz Google File Searcha nije uspjela.")
        return
      }
      await loadBooks()
      toast.success(
        `Google File Search sinkroniziran: ${data.totalInGoogleStore || 0} dokumenata (${data.createdCount || 0} novih, ${data.linkedExistingCount || 0} povezanih).`
      )
    } catch {
      toast.error("Mrežna greška pri sinkronizaciji.")
    } finally {
      setSyncingGoogle(false)
    }
  }

  const filteredBooks = useMemo(() => {
    const q = listFilter.trim().toLowerCase()
    return books.filter((b) => {
      const matchesScope =
        scopeFilter === "all"
          ? true
          : scopeFilter === "linked"
            ? Boolean(b.physical_book_id)
            : scopeFilter === "digital_only"
              ? !b.physical_book_id
              : Number(b.indexed_pages_count || 0) > 0
      if (!matchesScope) return false
      if (!q) return true
      return (
        b.naslov.toLowerCase().includes(q) ||
        (b.autor ?? "").toLowerCase().includes(q) ||
        (b.signatura ?? "").toLowerCase().includes(q) ||
        (b.local_book_id ?? "").toLowerCase().includes(q) ||
        (b.godina ?? "").toLowerCase().includes(q)
      )
    })
  }, [books, listFilter, scopeFilter])

  const totalPages = Math.max(1, Math.ceil(filteredBooks.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const pagedBooks = filteredBooks.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const linkedCount = books.filter((b) => Boolean(b.physical_book_id)).length
  const digitalOnlyCount = books.filter((b) => !b.physical_book_id).length
  const indexedTotalPages = books.reduce((sum, b) => sum + Number(b.indexed_pages_count || 0), 0)

  return (
    <main className="flex-1 min-w-0 overflow-auto">
      {coverLightbox && (
        <CoverLightbox
          url={coverLightbox.url}
          name={coverLightbox.name}
          subtitle={coverLightbox.subtitle}
          onClose={() => setCoverLightbox(null)}
        />
      )}

      <DesktopHeaderNav activeItem="digital_library" showBar />

      <div className="p-4 md:p-8 space-y-6">
        {/* Title & KPI */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-serif text-2xl font-bold md:text-4xl text-[#1B2B36]">
                Digitalna knjižnica
              </h2>
              {canEdit && (
                <Badge className="bg-emerald-700 text-white text-[10px]">
                  Ovlast uređivanja aktivna
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground max-w-2xl">
              Odvojena baza digitaliziranih i obrađenih knjiga s trenutačnom pretragom punog teksta (FTS5), metapodataka i OCR stranica.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href="/knjiznica"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-[#CEA369] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1B2B36] hover:bg-amber-50 transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#CEA369]" />
                Samostalni članski portal (/knjiznica)
              </a>
              {canViewPhysical && (
                <Link
                  href="/library"
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1B2B36] hover:bg-secondary/60 transition-colors"
                >
                  <BookOpen className="h-3.5 w-3.5 text-muted-foreground" />
                  Otvori Fizičku knjižnicu
                </Link>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 shrink-0">
            <div className="rounded-xl border border-border bg-card p-3.5 text-center">
              <p className="text-xl sm:text-2xl font-bold text-[#1B2B36]">{books.length}</p>
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground">Digitalnih knjiga</p>
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 text-center">
              <p className="text-xl sm:text-2xl font-bold text-emerald-800">{linkedCount}</p>
              <p className="text-[10px] uppercase tracking-wider text-emerald-900/75">Iz fizičke baze</p>
            </div>
            <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-3.5 text-center">
              <p className="text-xl sm:text-2xl font-bold text-sky-800">{digitalOnlyCount}</p>
              <p className="text-[10px] uppercase tracking-wider text-sky-900/75">Samo digitalno</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3.5 text-center">
              <p className="text-xl sm:text-2xl font-bold text-[#7C2D12]">
                {(stats?.indexedPagesCount ?? indexedTotalPages).toLocaleString("hr-HR")}
              </p>
              <p className="text-[10px] uppercase tracking-wider text-[#7C2D12]/80">Indeksiranih str.</p>
            </div>
          </div>
        </div>

        {/* Search box */}
        <section className="rounded-2xl border-2 border-[#CEA369]/60 bg-card shadow-sm overflow-hidden">
          <div className="bg-[#1B2B36] text-[#F2EFE9] px-5 py-4 border-b-2 border-[#CEA369] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2">
                <Search className="h-4 w-4 text-[#CEA369]" />
                <h3 className="font-serif text-lg font-bold">
                  Pretraga digitalnih knjiga i punog teksta stranica
                </h3>
              </div>
              <p className="text-xs text-[#F2EFE9]/80">
                Pretražuje naslove, prezimena, mjesta, ključne riječi i svaku pojedinu indeksiranu stranicu u odvojenoj bazi.
              </p>
            </div>

            {canEdit && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={syncingGoogle}
                  onClick={handleSyncFromGoogle}
                  className="h-9 rounded-full bg-white/10 hover:bg-white/20 text-[#F2EFE9] border border-[#CEA369]/70 px-3.5 text-xs font-semibold gap-1.5"
                >
                  {syncingGoogle ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#CEA369]" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5 text-[#CEA369]" />
                  )}
                  {syncingGoogle ? "Sinkroniziram..." : "Sinkroniziraj iz Google File Searcha"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setShowAddDialog(true)}
                  className="h-9 rounded-full bg-[#CEA369] hover:bg-[#CEA369]/90 text-[#1B2B36] px-4 text-xs font-bold gap-1.5"
                >
                  <Plus className="h-4 w-4" /> Nova digitalna knjiga
                </Button>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (query.trim().length < 2) {
                toast.error("Unesite barem 2 znaka za pretragu.")
                return
              }
              runInstantSearch(query, true)
            }}
            className="p-4 sm:p-5 bg-[#FBF9F6] flex flex-col sm:flex-row gap-3"
          >
            <div className="relative flex-1">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder='Pretraži prezime, mjesto, pojam ili naslov (npr. "Kovačević", "Antunovac")...'
                className="w-full h-11 rounded-xl border-2 border-border bg-white pl-10 pr-9 text-sm text-[#1B2B36] focus:outline-none focus:border-[#CEA369]"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <Button
              type="submit"
              disabled={instantLoading}
              className="h-11 rounded-full bg-[#1B2B36] text-[#F2EFE9] border-2 border-[#CEA369] hover:bg-[#1B2B36]/90 px-6 font-bold gap-2"
            >
              {instantLoading ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#CEA369]" />
              ) : (
                <Search className="h-4 w-4 text-[#CEA369]" />
              )}
              Pretraži sadržaj
            </Button>
          </form>
        </section>

        {/* Instant FTS5 results */}
        {query.trim().length >= 2 && (
          <section className="rounded-2xl border border-[#CEA369]/60 bg-white p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
              <h4 className="font-serif text-base font-bold text-[#1B2B36]">
                Rezultati pretrage ({instantTotal})
              </h4>
              <span className="text-[11px] font-mono text-muted-foreground">
                {instantLoading ? "Tražim…" : instantDurationMs !== null ? `${instantDurationMs} ms` : ""}
              </span>
            </div>

            {instantResults.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {instantResults.map((ib) => (
                  <div
                    key={`hit-${ib.id}`}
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
                            {ib.pageMatches
                              .map((pm) => {
                                const phys = pm.printed_page_label ? `str. ${pm.printed_page_label}` : ""
                                const pdf = canSeePdfPages && pm.pdf_page ? `PDF ${pm.pdf_page}` : ""
                                return [phys, pdf].filter(Boolean).join(" · ")
                              })
                              .filter(Boolean)
                              .join(", ") || `${ib.matchedPageCount || ib.pageMatches.length} podudarnih stranica`}
                          </p>
                          {canSeePdfPages && ib.pageMatches[0]?.snippet && (
                            <p className="text-[10px] text-muted-foreground line-clamp-2 italic">
                              {ib.pageMatches[0].snippet}
                            </p>
                          )}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const found = books.find((b) => b.id === ib.id)
                          if (found) setSelectedBook(found)
                        }}
                        className="text-[11px] font-semibold text-blue-700 hover:underline"
                      >
                        Otvori digitalnu knjigu
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : !instantLoading ? (
              <p className="text-xs text-muted-foreground py-2">
                Nema pronađenih knjiga za upit „{query.trim()}”.
              </p>
            ) : null}
          </section>
        )}

        {/* Catalog toolbar & list */}
        <section className="space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-card p-1">
              {[
                { id: "all", label: `Sve (${books.length})` },
                { id: "linked", label: `Iz fizičke (${linkedCount})` },
                { id: "digital_only", label: `Samo digitalno (${digitalOnlyCount})` },
                { id: "with_ocr", label: "S OCR stranicama" },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    setScopeFilter(f.id as any)
                    setPage(1)
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    scopeFilter === f.id
                      ? "bg-[#1B2B36] text-[#F2EFE9]"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-full sm:w-72">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={listFilter}
                  onChange={(e) => {
                    setListFilter(e.target.value)
                    setPage(1)
                  }}
                  placeholder="Filtriraj popis digitalnih knjiga..."
                  className="pl-8 bg-card text-xs"
                />
              </div>

              <div className="flex rounded-lg border border-border bg-card p-1 gap-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode("cards")}
                  className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                    viewMode === "cards"
                      ? "bg-[#1B2B36] text-[#F2EFE9]"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" /> Kartice
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("table")}
                  className={`flex items-center gap-1 rounded px-2.5 py-1 text-xs font-medium ${
                    viewMode === "table"
                      ? "bg-[#1B2B36] text-[#F2EFE9]"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  <List className="h-3.5 w-3.5" /> Tablica
                </button>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
              <Loader2 className="h-7 w-7 animate-spin mb-2" />
              <p className="text-sm">Učitavanje Digitalne knjižnice…</p>
            </div>
          ) : pagedBooks.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card p-12 text-center space-y-2">
              <BookOpen className="mx-auto h-8 w-8 text-muted-foreground/40" />
              <p className="text-sm font-semibold text-[#1B2B36]">
                Nema digitalnih knjiga u odabranom prikazu
              </p>
              <p className="text-xs text-muted-foreground max-w-md mx-auto">
                Knjige možete dodati izravno ovdje, sinkronizirati iz Google File Searcha ili u Fizičkoj knjižnici označiti da je knjiga obrađena za pretragu.
              </p>
            </div>
          ) : viewMode === "cards" ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {pagedBooks.map((book) => (
                <div
                  key={`dig-${book.id}`}
                  onClick={() => setSelectedBook(book)}
                  className="group cursor-pointer rounded-2xl border border-border bg-card p-4 flex gap-3.5 hover:border-[#CEA369] hover:shadow-md transition-all"
                >
                  <div className="shrink-0">
                    {book.cover_url ? (
                      <div className="relative h-36 w-24 overflow-hidden rounded-xl border border-border bg-white shadow-xs">
                        <img
                          src={book.cover_url}
                          alt={book.naslov}
                          className="h-full w-full object-cover group-hover:scale-[1.03] transition-transform"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            setCoverLightbox({
                              url: book.cover_url!,
                              name: book.naslov,
                              subtitle: book.autor || undefined,
                            })
                          }}
                          className="absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100"
                        >
                          <ZoomIn className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex h-36 w-24 flex-col items-center justify-center rounded-xl border border-[#CEA369]/45 bg-[#1B2B36] text-[#CEA369] px-2 text-center">
                        <BookOpen className="h-6 w-6" />
                        <span className="mt-1 text-[9px] text-[#F2EFE9]/70">Digitalno</span>
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {book.physical_book_id ? (
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-emerald-300 bg-emerald-50 px-1.5 py-0.2 text-[9px] font-bold text-emerald-900">
                            <Link2 className="h-2.5 w-2.5" /> Fizička #{book.physical_book_id}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-0.5 rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.2 text-[9px] font-bold text-sky-900">
                            <Cloud className="h-2.5 w-2.5" /> Samo digitalno
                          </span>
                        )}
                        {Number(book.indexed_pages_count || 0) > 0 && (
                          <span className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.2 text-[9px] font-bold text-[#7C2D12]">
                            {book.indexed_pages_count} OCR str.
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

                    <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/50">
                      <span className="truncate font-mono">
                        {book.signatura || book.local_book_id || `#${book.id}`}
                      </span>
                      {(book.digital_page_count || book.stranice) && (
                        <span className="shrink-0 font-mono">
                          {book.digital_page_count || book.stranice} str.
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-border bg-card overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/20 text-[10px] uppercase font-bold text-muted-foreground">
                    <th className="p-3">Naslov</th>
                    <th className="p-3">Autor</th>
                    <th className="p-3">Godina</th>
                    <th className="p-3">Izvor</th>
                    <th className="p-3 text-right">OCR str.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pagedBooks.map((book) => (
                    <tr
                      key={`tbl-${book.id}`}
                      onClick={() => setSelectedBook(book)}
                      className="cursor-pointer hover:bg-muted/25"
                    >
                      <td className="p-3 font-semibold text-[#1B2B36]">{book.naslov}</td>
                      <td className="p-3 text-muted-foreground">{book.autor || "—"}</td>
                      <td className="p-3 font-mono">{book.godina || "—"}</td>
                      <td className="p-3">
                        {book.physical_book_id ? (
                          <Badge variant="outline" className="text-[10px] border-emerald-300 bg-emerald-50 text-emerald-900">
                            Fizička #{book.physical_book_id}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-[10px] border-sky-200 bg-sky-50 text-sky-900">
                            Samo digitalno
                          </Badge>
                        )}
                      </td>
                      <td className="p-3 text-right font-mono">{book.indexed_pages_count || 0}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-muted-foreground">
              <span>
                {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredBooks.length)} od {filteredBooks.length}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="h-8 w-8 p-0"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <span className="px-2 font-mono">{safePage} / {totalPages}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="h-8 w-8 p-0"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>

      {selectedBook && (
        <DigitalBookDetailDialog
          book={selectedBook}
          canEdit={canEdit}
          canViewPhysical={canViewPhysical}
          onSaved={(updated) => {
            setBooks((prev) => prev.map((b) => (b.id === updated.id ? updated : b)))
            setSelectedBook(updated)
          }}
          onDeleted={(deletedId) => {
            setBooks((prev) => prev.filter((b) => b.id !== deletedId))
            setSelectedBook(null)
          }}
          onClose={() => setSelectedBook(null)}
        />
      )}

      {showAddDialog && (
        <AddDigitalBookDialog
          onCreated={(created) => {
            setBooks((prev) => [created, ...prev])
            setSelectedBook(created)
          }}
          onClose={() => setShowAddDialog(false)}
        />
      )}
    </main>
  )
}
