"use client"

import { DesktopHeaderNav } from "@/components/desktop-header-nav"

import { useState, useMemo, useRef, useEffect, useDeferredValue } from "react"
import { toast } from "sonner"
import {
  Search, Plus, BookOpen, X, ChevronLeft, ChevronRight,
  Loader2, BookMarked, Newspaper, Edit3, Trash2, Save,
  User, BookCopy, ArrowLeftRight, Check, Filter, Download, 
  Paperclip, Image, File, FileType2, ZoomIn, Lock, 
  Mail, MessageSquare, ScanLine, HardDrive, Landmark,
  FileSpreadsheet, FileText, ChevronDown, Sparkles, Camera, Copy,
  Globe, CheckCircle2, ExternalLink, AlertTriangle, LayoutGrid, List,
  RefreshCw, Cloud
} from "lucide-react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { useLibrary, Book, Journal } from "@/contexts/library-context"
import { useMembers } from "@/contexts/members-context"
import { useAuth } from "@/contexts/auth-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import { generateId, formatDateDMY } from "@/lib/utils"
import {
  buildLibraryExportFileName,
  buildLibraryFilterDescription,
  exportLibraryBooksToCsv,
  exportLibraryBooksToExcel,
} from "@/lib/library-export"
import { confirmAction } from "@/components/ui/confirm-dialog"
import { Linkify } from "./linkify"
import { ExternalLibrariesContent } from "./external-libraries-content"
import { LibraryContactLogsDialog } from "./library-contact-logs-dialog"
import { BatchLibraryEnrichDialog } from "./library-batch-enrich-dialog"
import { CoverLightbox } from "./library-cover-lightbox"
import { DigitalLibraryAiSearch } from "./digital-library-ai-search"
import { ExternalLibrary } from "@/types/external-library"
import { UnsavedChangesGuard } from "@/components/unsaved-changes-guard"
import {
  CloseActionButton,
  DeleteActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"
import { SectionTabsBar } from "@/components/ui/section-tabs"

// ─── Helpers ──────────────────────────────────────────────────────────────────
function FileIcon({ fileType }: { fileType: string }) {
  if (fileType === "image") return <Image className="h-5 w-5 text-blue-500" />
  if (fileType === "pdf") return <FileType2 className="h-5 w-5 text-red-500" />
  return <File className="h-5 w-5 text-indigo-500" />
}

function formatBytes(bytes?: number): string {
  if (!bytes) return ""
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

// ─── Constants ────────────────────────────────────────────────────────────────
const PAGE_SIZE = 18

// ─── Book Detail Dialog ───────────────────────────────────────────────────────

function BookDetailDialog({
  book: initial,
  onClose,
  onSearchDigitalBook,
}: {
  book: Book
  onClose: () => void
  onSearchDigitalBook?: (docName: string) => void
}) {
  const { updateBook, deleteBook } = useLibrary()
  const { members } = useMembers()
  const { user } = useAuth()
  const { addLog } = useActivityLog()
  const hasLoggedRef = useRef(false)

  useEffect(() => {
    if (user && !hasLoggedRef.current) {
      hasLoggedRef.current = true
      addLog({
        userId: user.id.toString(),
        userName: user.name,
        userRole: user.role,
        action: 'Pregled knjige',
        details: `Korisnik ${user.name} je pregledao knjigu: "${initial.naslov}" (Autor: ${initial.autor || 'Nepoznat'})`
      })
    }
  }, [user?.id, initial.id])
  const canEdit = user?.role === "admin" || user?.accessRights?.library?.edit === true

  const [book, setBook] = useState<Book>(initial)
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [loanSearch, setLoanSearch] = useState("")
  const [tab, setTab] = useState<"info" | "loan" | "rights" | "attachments">("info")
  const [uploading, setUploading] = useState(false)
  const [lightbox, setLightbox] = useState<{ url: string; name: string; subtitle?: string } | null>(null)
  const [editingHeaderTitle, setEditingHeaderTitle] = useState(false)
  const [headerTitleDraft, setHeaderTitleDraft] = useState(initial.naslov)
  const [savingHeaderTitle, setSavingHeaderTitle] = useState(false)
  const [aiLetter, setAiLetter] = useState<{ subject: string; body: string; usedFallback?: boolean } | null>(null)
  const [generatingLetter, setGeneratingLetter] = useState(false)
  const [enrichingOnline, setEnrichingOnline] = useState(false)
  const [applyingProposals, setApplyingProposals] = useState(false)
  const [onlineEnrichResult, setOnlineEnrichResult] = useState<{
    found: boolean
    matchConfidence: string
    sourceSummary: string
    sourceUrl: string
    matchReasoning: string
    matchedCriteria: Array<{
      field: string
      label: string
      catalogValue: string
      onlineValue: string
      matchType: "exact" | "partial" | "source_url"
    }>
    discrepancies: Array<{
      field: string
      label: string
      catalogValue: string
      onlineValue: string
      note?: string
    }>
    proposals: Array<{
      field: string
      label: string
      currentValue: string
      proposedValue: string
      isMissing: boolean
    }>
    coverProposal: {
      proposedUrl: string
      previewDataUrl?: string
      source?: string
      currentUrl: string
      isMissing: boolean
    } | null
    coverCandidates?: Array<{
      url: string
      source: string
      previewDataUrl?: string
      title?: string
    }>
  } | null>(null)
  const [selectedProposalFields, setSelectedProposalFields] = useState<Record<string, boolean>>({})
  const [acceptCoverProposal, setAcceptCoverProposal] = useState(false)
  const [selectedCoverUrl, setSelectedCoverUrl] = useState("")
  const fileRef = useRef<HTMLInputElement>(null)

  const aiFieldsList: string[] = Array.isArray(book.ai_enriched_fields) ? book.ai_enriched_fields : []

  function patchManualField(fieldKey: string, value: any) {
    const nextAiFields = aiFieldsList.filter((f) => f !== fieldKey)
    patch({
      [fieldKey]: value,
      ...(nextAiFields.length !== aiFieldsList.length ? { ai_enriched_fields: nextAiFields } : {}),
    } as Partial<Book>)
  }

  function confirmAiField(fieldKey: string) {
    const nextAiFields = aiFieldsList.filter((f) => f !== fieldKey)
    patch({ ai_enriched_fields: nextAiFields })
    toast.success("Podatak označen kao ručno potvrđen.")
  }

  async function handleEnrichOnline() {
    if (!book.naslov?.trim() && !book.isbn?.trim() && !book.source_url?.trim()) {
      toast.error("Unesite barem naslov, ISBN ili web stranicu izvora prije provjere.")
      return
    }
    setEnrichingOnline(true)
    setOnlineEnrichResult(null)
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
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error || "Online provjera knjige trenutno nije uspjela.")
        return
      }
      setOnlineEnrichResult({
        found: Boolean(data.found),
        matchConfidence: data.matchConfidence || "none",
        sourceSummary: data.sourceSummary || "",
        sourceUrl: data.sourceUrl || "",
        matchReasoning: String(data.matchReasoning || ""),
        matchedCriteria: Array.isArray(data.matchedCriteria) ? data.matchedCriteria : [],
        discrepancies: Array.isArray(data.discrepancies) ? data.discrepancies : [],
        proposals: Array.isArray(data.proposals) ? data.proposals : [],
        coverProposal: data.coverProposal || null,
        coverCandidates: Array.isArray(data.coverCandidates) ? data.coverCandidates : [],
      })
      const initialSelected: Record<string, boolean> = {}
      for (const p of data.proposals || []) {
        initialSelected[p.field] = Boolean(p.isMissing)
      }
      setSelectedProposalFields(initialSelected)
      setAcceptCoverProposal(Boolean(data.coverProposal?.isMissing))
      setSelectedCoverUrl(String(data.coverProposal?.proposedUrl || ""))

      if (!data.found || ((data.proposals || []).length === 0 && !data.coverProposal)) {
        toast.info(data.sourceSummary || "Nisu pronađeni dodatni podaci na internetu.")
      } else {
        toast.success(`Pronađeno ${data.proposals?.length || 0} prijedloga dopune${data.coverProposal ? " + naslovnica" : ""}.`)
      }
    } catch {
      toast.error("Mrežna greška pri online provjeri knjige.")
    } finally {
      setEnrichingOnline(false)
    }
  }

  async function handleApplyOnlineProposals() {
    if (!onlineEnrichResult) return
    const chosenProposals = onlineEnrichResult.proposals.filter((p) => selectedProposalFields[p.field])
    const targetCoverUrl = selectedCoverUrl || onlineEnrichResult.coverProposal?.proposedUrl || ""
    const wantCover = Boolean(acceptCoverProposal && targetCoverUrl)

    if (chosenProposals.length === 0 && !wantCover) {
      toast.warning("Odaberite barem jedan predloženi podatak ili naslovnicu.")
      return
    }

    setApplyingProposals(true)
    try {
      const updates: Partial<Book> = {}
      const newlyEnrichedKeys = new Set<string>(aiFieldsList)

      for (const prop of chosenProposals) {
        if (prop.field === "stranice") {
          const parsedNum = parseInt(prop.proposedValue, 10)
          if (Number.isFinite(parsedNum) && parsedNum > 0) {
            updates.stranice = parsedNum
            newlyEnrichedKeys.add("stranice")
          }
        } else {
          ;(updates as any)[prop.field] = prop.proposedValue
          newlyEnrichedKeys.add(prop.field)
        }
      }

      let coverDownloaded = false
      let coverDownloadError = ""
      if (wantCover && targetCoverUrl) {
        const coverRes = await fetch("/api/ai/library-assist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "download_cover",
            bookId: book.id,
            imageUrl: targetCoverUrl,
          }),
        })
        const coverData = await coverRes.json().catch(() => ({}))
        if (coverRes.ok && coverData.url) {
          updates.cover_url = coverData.url
          newlyEnrichedKeys.add("cover_url")
          coverDownloaded = true
        } else {
          coverDownloadError = coverData?.error || "Slika naslovnice se nije mogla preuzeti."
        }
      }

      if (chosenProposals.length === 0 && wantCover && !coverDownloaded) {
        toast.error(coverDownloadError || "Slika naslovnice se nije mogla preuzeti. Pokušajte s drugim kandidatom ako postoji.")
        return
      }

      if (coverDownloadError) {
        toast.warning(`${coverDownloadError} Ostala odabrana polja su primijenjena.`)
      }

      updates.ai_enriched_fields = Array.from(newlyEnrichedKeys)
      updates.ai_enriched_at = new Date().toISOString()
      updates.ai_enriched_source = onlineEnrichResult.sourceSummary || "Online AI provjera"
      if (!String(book.source_url || "").trim() && onlineEnrichResult.sourceUrl) {
        updates.source_url = onlineEnrichResult.sourceUrl
      }

      patch(updates)
      setOnlineEnrichResult(null)
      toast.success("Odabrani AI podaci su umetnuti i označeni oznakom ✨ AI. Provjerite ih i kliknite Spremi.")
    } finally {
      setApplyingProposals(false)
    }
  }

  async function handleGenerateCopyrightLetter(forceRefresh = false) {
    setGeneratingLetter(true)
    try {
      const res = await fetch("/api/ai/library-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "copyright_letter",
          bookId: book.id,
          title: book.naslov,
          author: book.autor,
          publisher: book.izdavac,
          year: book.godina,
          isbn: book.isbn,
          forceRefresh,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error || "Greška pri pripremi dopisa.")
        return
      }
      setAiLetter({
        subject: data.draft?.subject || "",
        body: data.draft?.body || "",
        usedFallback: Boolean(data.usedFallback),
      })
      toast.success(data.usedFallback ? "Pripremljen standardni predložak dopisa." : "AI dopis za autorska prava je pripremljen.")
    } catch {
      toast.error("Mrežna greška pri generiranju dopisa.")
    } finally {
      setGeneratingLetter(false)
    }
  }

  function patch(u: Partial<Book>) { setBook(prev => ({ ...prev, ...u })); setIsDirty(true) }

  async function handleSave() {
    if (!book.naslov?.trim()) {
      toast.error("Naslov knjige ne može biti prazan.")
      return
    }
    setIsSaving(true)
    const ok = await updateBook(book.id, book)
    setIsSaving(false)
    if (ok) {
      setIsDirty(false)
      toast.success("Promjene na knjizi su spremljene.")
    } else {
      toast.error("Spremanje promjena nije uspjelo.")
    }
  }

  async function handleSaveHeaderTitle() {
    const trimmed = headerTitleDraft.trim()
    if (!trimmed) {
      toast.error("Naslov knjige ne može biti prazan.")
      return
    }
    if (trimmed === book.naslov) {
      setEditingHeaderTitle(false)
      return
    }
    setSavingHeaderTitle(true)
    const nextAiFields = aiFieldsList.filter((f) => f !== "naslov")
    const payload: Partial<Book> = {
      naslov: trimmed,
      ...(nextAiFields.length !== aiFieldsList.length ? { ai_enriched_fields: nextAiFields } : {}),
    }
    const ok = await updateBook(book.id, payload)
    setSavingHeaderTitle(false)
    if (ok) {
      setBook((prev) => ({ ...prev, ...payload }))
      setEditingHeaderTitle(false)
      toast.success("Naslov knjige je ažuriran.")
    } else {
      toast.error("Spremanje naslova nije uspjelo.")
    }
  }

  async function handleSafeClose() {
    if (isDirty && !(await confirmAction("Promjene na knjizi nisu spremljene. Želite li zatvoriti bez spremanja?"))) {
      return
    }
    onClose()
  }

  async function handleDelete() {
    if (!(await confirmAction("Sigurno obrišeš ovu knjigu iz evidencije?"))) return
    await deleteBook(book.id)
    onClose()
  }

  function returnBook() {
    patch({ loan_member_id: undefined, loan_member_name: "", loan_date: "", loan_return_date: "", loan_notes: "" })
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const newAttachments = [...(book.attachments || [])]
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const form = new FormData()
        form.append("file", file)
        const res = await fetch("/api/meetings/upload", { method: "POST", body: form })
        if (res.ok) {
          const { url, name, fileType, size } = await res.json()
          newAttachments.push({ id: generateId(), name, url, fileType, size })
        }
      }
      patch({ attachments: newAttachments })
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const isLoaned = !!(book.loan_member_name)
  const filteredMembers = loanSearch
    ? members.filter(m => m.name.toLowerCase().includes(loanSearch.toLowerCase()))
    : members.filter(m => m.status === "active").slice(0, 10)

  const attachCount = (book.attachments || []).length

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
      <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" onClick={handleSafeClose} />
      <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-2xl flex-col bg-background shadow-2xl">
        {/* Header */}
        <div className="flex items-start gap-3 sm:gap-4 border-b border-border bg-card p-4 sm:p-6">
          {book.cover_url ? (
            <div className="relative shrink-0 group">
              <button
                type="button"
                onClick={() => setLightbox({ url: book.cover_url!, name: book.naslov })}
                className="relative block h-28 w-20 sm:h-36 sm:w-24 overflow-hidden rounded-xl border border-border bg-white shadow-md hover:ring-2 hover:ring-accent transition-all"
                title="Klikni za povećani prikaz naslovnice"
              >
                <img src={book.cover_url} alt={book.naslov} referrerPolicy="no-referrer" className="h-full w-full object-cover" />
                <span className="absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-white opacity-0 group-hover:opacity-100 transition-opacity">
                  <ZoomIn className="h-3.5 w-3.5" />
                </span>
              </button>
              {aiFieldsList.includes("cover_url") && (
                <span
                  className="absolute -top-1.5 -right-1.5 inline-flex items-center gap-0.5 rounded-full bg-amber-100 border border-amber-400 px-1.5 py-0.5 text-[9px] font-bold text-amber-900 shadow-2xs"
                  title="Naslovnicu preuzeo AI — provjerite je li točna"
                >
                  AI
                </span>
              )}
              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    patch({
                      cover_url: "",
                      ai_enriched_fields: aiFieldsList.filter((f) => f !== "cover_url"),
                    })
                  }}
                  title="Ukloni naslovnicu"
                  className="absolute -bottom-1.5 -left-1.5 hidden group-hover:flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-white shadow-xs"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
          ) : (
            <div className="relative flex h-28 w-20 sm:h-36 sm:w-24 flex-shrink-0 flex-col items-center justify-center rounded-xl border border-[#CEA369]/50 bg-[#1B2B36] text-[#CEA369] shadow-sm overflow-hidden">
              <div className="absolute inset-y-0 left-0 w-1.5 bg-[#CEA369]/80" />
              <BookOpen className="h-6 w-6 opacity-85" />
              {book.broj && <span className="mt-1 text-[10px] font-mono text-[#F2EFE9]/80">#{book.broj}</span>}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              {book.broj && <span className="text-xs font-mono text-muted-foreground">#{book.broj}</span>}
              {book.is_digital === 1 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-900">
                  <Cloud className="h-2.5 w-2.5" /> DIGITALNO
                </span>
              )}
              {book.is_digital_only === 1 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-bold text-sky-800">
                  <Cloud className="h-2.5 w-2.5" /> SAMO DIGITALNO
                </span>
              )}
              {book.in_ai_index === 1 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  <Sparkles className="h-2.5 w-2.5 text-emerald-700" /> U AI BAZI
                </span>
              )}
              {book.missing_from_collection === 1 && (
                <span
                  className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800"
                  title={book.missing_location_note ? `Lokacija: ${book.missing_location_note}` : "Knjige više nema u fondu Društva"}
                >
                  <AlertTriangle className="h-2.5 w-2.5" /> NIJE U FONDU
                </span>
              )}
              {isLoaned && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700">POSUDBA</span>}
              {aiFieldsList.length > 0 && (
                <span
                  className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900"
                  title={`Polja popunjena AI provjerom (${aiFieldsList.length}). Označena su radi ručne kontrole.`}
                >
                  <Sparkles className="h-2.5 w-2.5 text-[#D97706]" />
                  AI dopuna ({aiFieldsList.length})
                </span>
              )}
            </div>
            {editingHeaderTitle && canEdit ? (
              <div className="space-y-1.5 mt-0.5">
                <input
                  autoFocus
                  value={headerTitleDraft}
                  onChange={(e) => setHeaderTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault()
                      handleSaveHeaderTitle()
                    } else if (e.key === "Escape") {
                      setEditingHeaderTitle(false)
                      setHeaderTitleDraft(book.naslov)
                    }
                  }}
                  placeholder="Unesite ispravan naslov knjige..."
                  className="w-full rounded-lg border-2 border-[#CEA369] bg-white px-2.5 py-1.5 font-serif text-base font-bold text-[#1B2B36] focus:outline-none"
                />
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    disabled={savingHeaderTitle || !headerTitleDraft.trim()}
                    onClick={handleSaveHeaderTitle}
                    className="h-7 gap-1 rounded-full bg-[#1B2B36] text-[#F2EFE9] border border-[#CEA369] px-3 text-xs hover:bg-[#1B2B36]/90"
                  >
                    {savingHeaderTitle ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                    Spremi naslov
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={savingHeaderTitle}
                    onClick={() => {
                      setEditingHeaderTitle(false)
                      setHeaderTitleDraft(book.naslov)
                    }}
                    className="h-7 rounded-full px-3 text-xs"
                  >
                    Odustani
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2">
                <h2
                  onDoubleClick={() => {
                    if (!canEdit) return
                    setHeaderTitleDraft(book.naslov)
                    setEditingHeaderTitle(true)
                  }}
                  title={canEdit ? "Kliknite olovku ili dvokliknite za brzi ispravak naslova" : undefined}
                  className="font-serif text-lg sm:text-xl font-bold leading-tight"
                >
                  {book.naslov}
                </h2>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderTitleDraft(book.naslov)
                      setEditingHeaderTitle(true)
                    }}
                    title="Ispravi naslov knjige"
                    className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-border bg-white text-muted-foreground hover:border-[#CEA369] hover:text-[#1B2B36] transition-colors"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
            {book.autor && <p className="mt-0.5 text-sm text-muted-foreground">{book.autor}</p>}
          </div>
          <button
            onClick={handleSafeClose}
            aria-label="Zatvori prozor"
            title="Zatvori prozor"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-950 shadow-2xs transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <SectionTabsBar
          variant="detail"
          value={tab}
          onValueChange={v => setTab(v as any)}
          ariaLabel="Sekcije knjige"
          tabs={[
            { id: "info", label: "Bibliografski podaci", shortLabel: "Podaci", icon: BookMarked },
            {
              id: "loan",
              label: "Posudba",
              icon: ArrowLeftRight,
              hasDot: isLoaned,
              badgeTone: isLoaned ? "warning" : "default",
            },
            { id: "rights", label: "Prava korištenja", shortLabel: "Prava", icon: Lock },
            { id: "attachments", label: "Prilozi", icon: Paperclip, count: attachCount },
          ]}
        />

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {tab === "info" && (
            <div className="space-y-4">
              {canEdit && (
                <div className="rounded-xl border border-[#CEA369]/60 bg-[#FBF9F6] p-3.5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs font-bold text-[#1B2B36] flex items-center gap-1.5">
                        <Globe className="h-3.5 w-3.5 text-[#D97706]" />
                        Internetska AI provjera i dopuna knjige
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        Pretražuje online kataloge i web (ili izravno zadanu web stranicu ispod) te predlaže podatke i naslovnicu.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={enrichingOnline}
                      onClick={handleEnrichOnline}
                      className="shrink-0 gap-1.5 rounded-full border-[#CEA369] bg-white text-[#1B2B36] hover:bg-amber-50"
                    >
                      {enrichingOnline ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-[#D97706]" />}
                      {enrichingOnline
                        ? "Pretražujem..."
                        : book.source_url?.trim()
                        ? "Povuci podatke s weba (AI)"
                        : "Provjeri i dopuni online (AI)"}
                    </Button>
                  </div>

                  <div className="space-y-1 border-t border-[#CEA369]/25 pt-2.5">
                    <label className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Web stranica izvora za povlačenje podataka (opcionalno)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="url"
                        value={book.source_url ?? ""}
                        onChange={e => patch({ source_url: e.target.value })}
                        placeholder="https://www.superknjizara.hr/... ili drugi katalog/knjižara"
                        className="w-full rounded-lg border border-border bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-accent"
                      />
                      {book.source_url?.trim() && /^https?:\/\//i.test(book.source_url.trim()) && (
                        <a
                          href={book.source_url.trim()}
                          target="_blank"
                          rel="noreferrer"
                          title="Otvori web stranicu u novoj kartici"
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-white text-blue-700 hover:bg-slate-50"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {!canEdit && book.source_url?.trim() && (
                <div className="rounded-xl border border-border bg-card/60 p-3 flex items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5 text-[#D97706]" />
                    Web izvor knjige:
                  </span>
                  <a
                    href={book.source_url.trim()}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline truncate max-w-xs"
                  >
                    {book.source_url.trim()} <ExternalLink className="h-3 w-3 shrink-0" />
                  </a>
                </div>
              )}

              {onlineEnrichResult && (
                <div className="rounded-xl border-2 border-[#CEA369] bg-amber-50/40 p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-amber-200/80 pb-2.5">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-bold text-[#1B2B36] flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-[#D97706]" />
                          Prijedlog online dopune
                        </span>
                        <Badge variant="outline" className="text-[10px] bg-white">
                          Pouzdanost:{" "}
                          {onlineEnrichResult.matchConfidence === "high"
                            ? "Visoka"
                            : onlineEnrichResult.matchConfidence === "medium"
                            ? "Srednja"
                            : onlineEnrichResult.matchConfidence === "low"
                            ? "Niska"
                            : "Bez podudaranja"}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground">{onlineEnrichResult.sourceSummary}</p>
                      {onlineEnrichResult.sourceUrl && (
                        <a
                          href={onlineEnrichResult.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline"
                        >
                          Otvori izvor <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                    <Button type="button" size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setOnlineEnrichResult(null)}>
                      Zatvori prijedlog
                    </Button>
                  </div>

                  {/* Objašnjenje podudaranja i usporedba kriterija */}
                  <div className="rounded-lg border border-emerald-200/80 bg-white/95 p-3 space-y-2.5 text-xs">
                    <div className="space-y-1">
                      <p className="font-bold text-[#1B2B36] flex items-center gap-1.5">
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                        Po čemu je AI zaključio da je to ova knjiga
                      </p>
                      <p className="text-[11px] leading-relaxed text-slate-700">
                        {onlineEnrichResult.matchReasoning || "Podaci su uspoređeni s pronađenim bibliografskim izvorima."}
                      </p>
                    </div>

                    {onlineEnrichResult.matchedCriteria.length > 0 && (
                      <div className="space-y-1.5 border-t border-slate-100 pt-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Podudarajući podaci ({onlineEnrichResult.matchedCriteria.length})
                        </p>
                        <div className="space-y-1">
                          {onlineEnrichResult.matchedCriteria.map((mc, idx) => (
                            <div
                              key={`${mc.field}-${idx}`}
                              className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 rounded-md border border-slate-200/80 bg-slate-50/70 px-2.5 py-1.5 text-[11px]"
                            >
                              <div className="flex items-center gap-1.5 shrink-0">
                                <span
                                  className={`rounded-full px-1.5 py-0.2 text-[9px] font-bold border ${
                                    mc.matchType === "exact"
                                      ? "bg-emerald-100 text-emerald-800 border-emerald-200"
                                      : mc.matchType === "source_url"
                                      ? "bg-amber-100 text-amber-900 border-amber-300"
                                      : "bg-blue-100 text-blue-800 border-blue-200"
                                  }`}
                                >
                                  {mc.matchType === "exact"
                                    ? "Točno podudaranje"
                                    : mc.matchType === "source_url"
                                    ? "Zadani URL"
                                    : "Djelomično"}
                                </span>
                                <span className="font-semibold text-[#1B2B36]">{mc.label}:</span>
                              </div>
                              <div className="min-w-0 flex-1 sm:text-right text-slate-700 break-words">
                                <span>Katalog: „{mc.catalogValue}”</span>
                                <span className="mx-1.5 text-muted-foreground">↔</span>
                                <span className="font-medium text-emerald-900">Online: „{mc.onlineValue}”</span>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {onlineEnrichResult.discrepancies.length > 0 && (
                      <div className="space-y-1.5 rounded-md border border-amber-300 bg-amber-50/70 p-2.5">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-amber-900 flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3 text-[#D97706]" />
                          Uočene razlike (provjerite radi li se o istom izdanju)
                        </p>
                        <div className="space-y-1">
                          {onlineEnrichResult.discrepancies.map((d, idx) => (
                            <div key={`${d.field}-${idx}`} className="text-[11px] text-amber-950">
                              <span className="font-semibold">{d.label}: </span>
                              <span>Katalog „{d.catalogValue}”</span>
                              <span className="mx-1">≠</span>
                              <span>Online „{d.onlineValue}”</span>
                              {d.note && <span className="text-amber-800"> ({d.note})</span>}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {onlineEnrichResult.coverProposal && (() => {
                    const coverOptions =
                      onlineEnrichResult.coverCandidates && onlineEnrichResult.coverCandidates.length > 0
                        ? onlineEnrichResult.coverCandidates
                        : [
                            {
                              url: onlineEnrichResult.coverProposal.proposedUrl,
                              previewDataUrl: onlineEnrichResult.coverProposal.previewDataUrl,
                              source: onlineEnrichResult.coverProposal.source || "Online izvor",
                            },
                          ]
                    const activeCover =
                      coverOptions.find((c) => c.url === selectedCoverUrl) || coverOptions[0]
                    const activePreviewSrc = activeCover.previewDataUrl || activeCover.url

                    return (
                      <div className="rounded-lg border border-amber-200 bg-white p-2.5 space-y-2">
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={acceptCoverProposal}
                            onChange={(e) => setAcceptCoverProposal(e.target.checked)}
                            aria-label="Preuzmi i spremi predloženu naslovnicu"
                            className="mt-1 h-4 w-4 accent-emerald-700 shrink-0 cursor-pointer"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setLightbox({
                                url: activePreviewSrc,
                                name: book.naslov,
                                subtitle: activeCover.source || "AI prijedlog naslovnice",
                              })
                            }
                            title="Povećaj predloženu naslovnicu u popup prozoru"
                            className="group relative h-28 w-20 rounded-md border border-border overflow-hidden shrink-0 bg-slate-100 shadow-xs hover:ring-2 hover:ring-[#CEA369] transition-all cursor-zoom-in"
                          >
                            <img
                              src={activePreviewSrc}
                              alt="Predložena naslovnica"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                            <span className="absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/70 text-white shadow-xs group-hover:scale-110 transition-transform">
                              <ZoomIn className="h-3.5 w-3.5" />
                            </span>
                          </button>
                          <div className="min-w-0 text-xs space-y-1 flex-1">
                            <label
                              onClick={() => setAcceptCoverProposal((v) => !v)}
                              className="font-semibold text-[#1B2B36] block cursor-pointer"
                            >
                              Preuzmi i spremi naslovnicu knjige
                              {onlineEnrichResult.coverProposal.isMissing ? " (nedostaje)" : " (zamijeni postojeću)"}
                            </label>
                            <p className="text-[11px] text-muted-foreground">
                              Slika će biti lokalno preuzeta u mapu privitaka i označena kao ✨ AI.
                            </p>
                            {activeCover.source && (
                              <p className="text-[10px] font-medium text-amber-800 truncate">
                                Izvor naslovnice: {activeCover.source}
                              </p>
                            )}
                            <div className="pt-0.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setLightbox({
                                    url: activePreviewSrc,
                                    name: book.naslov,
                                    subtitle: activeCover.source || "AI prijedlog naslovnice",
                                  })
                                }
                                className="h-7 gap-1.5 rounded-full border-[#CEA369] px-2.5 text-[11px] text-[#1B2B36] hover:bg-amber-50"
                              >
                                <ZoomIn className="h-3 w-3 text-[#D97706]" />
                                Povećaj sliku
                              </Button>
                            </div>
                          </div>
                        </div>
                        {coverOptions.length > 1 && (
                          <div className="flex flex-wrap items-center gap-2 pt-1.5 pl-7 border-t border-amber-100">
                            <span className="text-[10px] font-semibold text-muted-foreground">
                              Odaberi ili povećaj kandidata:
                            </span>
                            {coverOptions.map((cand, idx) => {
                              const isSelected = activeCover.url === cand.url
                              const candSrc = cand.previewDataUrl || cand.url
                              return (
                                <div key={`${cand.url}-${idx}`} className="relative group/cand">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedCoverUrl(cand.url)
                                      setAcceptCoverProposal(true)
                                    }}
                                    title={`Odaberi (${cand.source})`}
                                    className={`relative h-16 w-12 overflow-hidden rounded border-2 transition-all bg-slate-100 ${
                                      isSelected
                                        ? "border-[#1B2B36] ring-2 ring-[#CEA369]"
                                        : "border-border opacity-80 hover:opacity-100"
                                    }`}
                                  >
                                    <img
                                      src={candSrc}
                                      alt={`Kandidat ${idx + 1}`}
                                      referrerPolicy="no-referrer"
                                      className="h-full w-full object-cover"
                                    />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      setLightbox({
                                        url: candSrc,
                                        name: book.naslov,
                                        subtitle: cand.source,
                                      })
                                    }}
                                    title="Povećaj ovog kandidata u popup prozoru"
                                    className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#1B2B36] text-white border border-white shadow-xs hover:bg-[#D97706] transition-colors"
                                  >
                                    <ZoomIn className="h-2.5 w-2.5" />
                                  </button>
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })()}

                  {onlineEnrichResult.proposals.length > 0 ? (
                    <div className="space-y-1.5">
                      {onlineEnrichResult.proposals.map((prop) => (
                        <label
                          key={prop.field}
                          className="flex items-start gap-2.5 rounded-lg border border-border bg-white p-2.5 cursor-pointer hover:bg-slate-50"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(selectedProposalFields[prop.field])}
                            onChange={(e) =>
                              setSelectedProposalFields((prev) => ({
                                ...prev,
                                [prop.field]: e.target.checked,
                              }))
                            }
                            className="mt-0.5 h-4 w-4 accent-emerald-700 shrink-0"
                          />
                          <div className="min-w-0 flex-1 text-xs space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-[#1B2B36]">{prop.label}</span>
                              <Badge
                                variant="outline"
                                className={`text-[9px] ${
                                  prop.isMissing
                                    ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                                    : "bg-amber-50 text-amber-800 border-amber-200"
                                }`}
                              >
                                {prop.isMissing ? "Novo (nedostaje)" : "Prijedlog izmjene"}
                              </Badge>
                            </div>
                            {prop.currentValue && (
                              <p className="text-[11px] text-muted-foreground line-through">
                                Trenutno: {prop.currentValue}
                              </p>
                            )}
                            <p className="text-xs font-medium text-emerald-900 break-words">
                              AI prijedlog: {prop.proposedValue}
                            </p>
                          </div>
                        </label>
                      ))}
                    </div>
                  ) : (
                    !onlineEnrichResult.coverProposal && (
                      <p className="text-xs text-muted-foreground italic">
                        Svi dostupni podaci već su popunjeni ili nije pronađeno pouzdano proširenje.
                      </p>
                    )
                  )}

                  {(onlineEnrichResult.proposals.length > 0 || onlineEnrichResult.coverProposal) && (
                    <div className="flex flex-wrap justify-end gap-2 pt-1">
                      <CloseActionButton label="Odustani" size="sm" onClick={() => setOnlineEnrichResult(null)} />
                      <SaveActionButton
                        label="Primijeni odabrane prijedloge"
                        size="sm"
                        loading={applyingProposals}
                        onClick={handleApplyOnlineProposals}
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: "Naslov", key: "naslov", full: true },
                  { label: "Podnaslov", key: "podnaslov", full: true },
                  { label: "Autor(i)", key: "autor", full: true },
                  { label: "Izdavač", key: "izdavac" },
                  { label: "Mjesto izdanja", key: "mjesto" },
                  { label: "Godina", key: "godina" },
                  { label: "ISBN", key: "isbn" },
                  { label: "Uvez", key: "uvez" },
                  { label: "Stranice", key: "stranice" },
                  { label: "Jezik", key: "jezik" },
                  { label: "Signatura", key: "signatura" },
                  { label: "Polica", key: "polica" },
                  { label: "UDK", key: "udk" },
                ].map(({ label, key, full }) => {
                  const isAiFilled = aiFieldsList.includes(key)
                  return (
                    <div key={key} className={full ? "col-span-2" : ""}>
                      <div className="mb-1 flex items-center justify-between gap-1.5">
                        <label className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <span>{label}</span>
                          {isAiFilled && (
                            <span
                              className="inline-flex items-center gap-0.5 rounded-full border border-amber-300 bg-amber-100 px-1.5 py-0.2 text-[9px] font-bold text-amber-900 normal-case"
                              title="Ovaj podatak popunio je AI. Ručnom izmjenom ili potvrdom oznaka se uklanja."
                            >
                              <Sparkles className="h-2.5 w-2.5 text-[#D97706]" />
                              AI
                            </span>
                          )}
                        </label>
                        {isAiFilled && canEdit && (
                          <button
                            type="button"
                            onClick={() => confirmAiField(key)}
                            className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 hover:underline"
                            title="Potvrdi podatak kao točan i ukloni AI oznaku"
                          >
                            <CheckCircle2 className="h-2.5 w-2.5" /> Potvrdi
                          </button>
                        )}
                      </div>
                      {canEdit ? (
                        <input
                          value={(book as any)[key] ?? ""}
                          onChange={e => patchManualField(key, e.target.value)}
                          className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent ${
                            isAiFilled ? "border-amber-300 bg-amber-50/40" : "border-border bg-background"
                          }`}
                        />
                      ) : (
                        <p className="text-sm text-foreground">{(book as any)[key] || <span className="text-muted-foreground/50 italic">—</span>}</p>
                      )}
                    </div>
                  )
                })}
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-1.5">
                  <label className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                    <span>Napomena</span>
                    {aiFieldsList.includes("napomena") && (
                      <span
                        className="inline-flex items-center gap-0.5 rounded-full border border-amber-300 bg-amber-100 px-1.5 py-0.2 text-[9px] font-bold text-amber-900 normal-case"
                        title="Ovaj podatak popunio je AI. Ručnom izmjenom ili potvrdom oznaka se uklanja."
                      >
                        <Sparkles className="h-2.5 w-2.5 text-[#D97706]" />
                        AI
                      </span>
                    )}
                  </label>
                  {aiFieldsList.includes("napomena") && canEdit && (
                    <button
                      type="button"
                      onClick={() => confirmAiField("napomena")}
                      className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 hover:underline"
                    >
                      <CheckCircle2 className="h-2.5 w-2.5" /> Potvrdi
                    </button>
                  )}
                </div>
                {canEdit ? (
                  <textarea
                    value={book.napomena ?? ""}
                    onChange={e => patchManualField("napomena", e.target.value)}
                    rows={3}
                    className={`w-full resize-none rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent ${
                      aiFieldsList.includes("napomena") ? "border-amber-300 bg-amber-50/40" : "border-border bg-background"
                    }`}
                  />
                ) : (
                  <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                    {book.napomena ? <Linkify text={book.napomena} /> : <span className="italic">Bez napomene.</span>}
                  </p>
                )}
              </div>

              {/* Status knjige u fondu Društva */}
              {canEdit ? (
                <div
                  className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                    book.missing_from_collection === 1
                      ? "border-red-200 bg-red-50/50"
                      : "border-border bg-card/50"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <label className="flex items-start gap-2.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={book.missing_from_collection === 1}
                        onChange={(e) => {
                          const checked = e.target.checked
                          patch({
                            missing_from_collection: checked ? 1 : 0,
                            ...(!checked ? { missing_location_note: "" } : {}),
                          })
                        }}
                        className="mt-0.5 h-4 w-4 accent-red-600 rounded shrink-0"
                      />
                      <div>
                        <span className="text-xs font-bold text-[#1B2B36] flex items-center gap-1.5">
                          <AlertTriangle
                            className={`h-3.5 w-3.5 ${
                              book.missing_from_collection === 1 ? "text-red-600" : "text-muted-foreground"
                            }`}
                          />
                          Knjige više nema u fondu Društva
                        </span>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          Označite ako je knjiga trajno nestala, otpisana ili predana drugamo.
                        </p>
                      </div>
                    </label>
                  </div>

                  {book.missing_from_collection === 1 && (
                    <div className="space-y-1.5 pt-2 border-t border-red-200/70">
                      <label className="block text-[10px] font-semibold uppercase tracking-wider text-red-900">
                        Gdje se knjiga nalazi (opcionalno)
                      </label>
                      <textarea
                        rows={2}
                        value={book.missing_location_note ?? ""}
                        onChange={(e) => patch({ missing_location_note: e.target.value })}
                        placeholder="Npr. predano drugom fondu, kod člana, izgubljeno — ostavite prazno ako nije poznato"
                        className="w-full resize-none rounded-lg border border-red-200 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-red-400"
                      />
                      <p className="text-[11px] text-red-800/80">
                        Ako znate gdje se knjiga nalazi, upišite napomenu; ako ne znate, ostavite polje prazno.
                      </p>
                    </div>
                  )}
                </div>
              ) : (
                book.missing_from_collection === 1 && (
                  <div className="rounded-xl border border-red-200 bg-red-50/60 p-3.5 space-y-1">
                    <p className="text-xs font-bold text-red-800 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Ove knjige više nema u fondu Društva.
                    </p>
                    <p className="text-xs text-red-900/90">
                      {book.missing_location_note?.trim()
                        ? `Gdje se nalazi: ${book.missing_location_note}`
                        : "Lokacija nije poznata."}
                    </p>
                  </div>
                )
              )}
            </div>
          )}


          {tab === "loan" && (
            <div className="space-y-4">
              {isLoaned ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <div className="mb-3 flex items-center gap-2">
                    <ArrowLeftRight className="h-4 w-4 text-amber-600" />
                    <p className="font-medium text-amber-800">Knjiga je trenutno posuđena</p>
                  </div>
                  <div className="space-y-1 text-sm">
                    <p><span className="text-muted-foreground">Posudba:</span> <span className="font-medium">{book.loan_member_name}</span></p>
                    {book.loan_date && <p><span className="text-muted-foreground">Datum posudbe:</span> {formatDateDMY(book.loan_date, "—")}</p>}
                    {book.loan_return_date && <p><span className="text-muted-foreground">Rok povrata:</span> {formatDateDMY(book.loan_return_date, "—")}</p>}
                    {book.loan_notes && <p><span className="text-muted-foreground">Napomena:</span> {book.loan_notes}</p>}
                  </div>
                  {canEdit && (
                    <Button variant="outline" size="sm" className="mt-3 gap-2 border-amber-300 text-amber-700 hover:bg-amber-100" onClick={returnBook}>
                      <Check className="h-3.5 w-3.5" /> Označi kao vraćeno
                    </Button>
                  )}
                </div>
              ) : book.missing_from_collection === 1 ? (
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-4 text-center space-y-1">
                  <AlertTriangle className="mx-auto mb-1 h-7 w-7 text-red-600" />
                  <p className="text-sm font-semibold text-red-800">Ove knjige više nema u fondu Društva</p>
                  <p className="text-xs text-red-900/80">
                    {book.missing_location_note?.trim()
                      ? `Gdje se nalazi: ${book.missing_location_note}`
                      : "Lokacija nije poznata."}
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-border p-4 text-center">
                  <BookCopy className="mx-auto mb-2 h-8 w-8 text-muted-foreground/30" />
                  <p className="text-sm text-muted-foreground">Knjiga je dostupna za posudbu</p>
                </div>
              )}

              {canEdit && (
                <div className="space-y-3">
                  <p className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                    {isLoaned ? "Promjena posuditelja" : "Evidentirati posudbu"}
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="col-span-2">
                      <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Posuditelj</label>
                      <div className="relative">
                        <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <input value={loanSearch || book.loan_member_name || ""}
                          onChange={e => { setLoanSearch(e.target.value); patch({ loan_member_name: e.target.value }) }}
                          placeholder="Pretraži ili upiši ime..."
                          className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                      </div>
                      {loanSearch && filteredMembers.length > 0 && (
                        <div className="mt-1 max-h-32 overflow-y-auto rounded-lg border border-border bg-background shadow">
                          {filteredMembers.map(m => (
                            <button key={m.id} type="button" onMouseDown={() => { patch({ loan_member_id: m.id, loan_member_name: m.name }); setLoanSearch("") }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-secondary">
                              <span className="font-medium">{m.name}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Datum posudbe</label>
                      <input type="date" value={book.loan_date ?? ""} onChange={e => patch({ loan_date: e.target.value })}
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                    </div>
                    <div>
                      <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Rok povrata</label>
                      <input type="date" value={book.loan_return_date ?? ""} onChange={e => patch({ loan_return_date: e.target.value })}
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                    </div>
                    <div className="col-span-2">
                      <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Napomena posudbe</label>
                      <input value={book.loan_notes ?? ""} onChange={e => patch({ loan_notes: e.target.value })}
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "rights" && (
            <div className="space-y-6">
              <div className="rounded-xl bg-accent/5 p-4 border border-accent/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold mb-1">Evidencija autorskih prava</h3>
                  <p className="text-xs text-muted-foreground">Pratite komunikaciju s autorima i izdavačima za potrebe posudbe unutar društva.</p>
                </div>
                {canEdit && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={generatingLetter}
                    onClick={() => handleGenerateCopyrightLetter(Boolean(aiLetter))}
                    className="shrink-0 gap-1.5 rounded-full border-[#CEA369] bg-white text-[#1B2B36] hover:bg-[#FBF9F6]"
                  >
                    {generatingLetter ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5 text-[#D97706]" />}
                    {aiLetter ? "Osvježi AI dopis" : "Pripremi dopis za suglasnost (AI)"}
                  </Button>
                )}
              </div>

              {aiLetter && (
                <div className="rounded-xl border border-[#CEA369]/60 bg-[#FBF9F6] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Sparkles className="h-4 w-4 text-[#D97706]" />
                      <span className="text-xs font-semibold text-[#1B2B36]">Nacrt dopisa za suglasnost nositelja prava</span>
                      {aiLetter.usedFallback && (
                        <Badge variant="outline" className="text-[10px]">Standardni predložak</Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs gap-1"
                        onClick={() => {
                          navigator.clipboard?.writeText(`${aiLetter.subject}\n\n${aiLetter.body}`)
                          toast.success("Predmet i tekst dopisa kopirani u međuspremnik.")
                        }}
                      >
                        <Copy className="h-3 w-3" /> Kopiraj sve
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs"
                        onClick={() => setAiLetter(null)}
                      >
                        Sakrij
                      </Button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Predmet poruke</Label>
                    <Input
                      value={aiLetter.subject}
                      onChange={(e) => setAiLetter(prev => prev ? { ...prev, subject: e.target.value } : prev)}
                      className="bg-white text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Tekst zamolbe</Label>
                    <textarea
                      rows={9}
                      value={aiLetter.body}
                      onChange={(e) => setAiLetter(prev => prev ? { ...prev, body: e.target.value } : prev)}
                      className="w-full rounded-lg border border-border bg-white p-2.5 text-xs leading-relaxed focus:outline-none focus:ring-1 focus:ring-accent"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="col-span-2 space-y-3 p-4 rounded-lg border border-border bg-card/40">
                  <div className="flex items-center justify-between">
                    <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Kontaktiran autor/izdavač</Label>
                    <button onClick={() => patch({ rights_contacted: book.rights_contacted === 1 ? 0 : 1 })}
                      className={`h-5 w-10 rounded-full transition-colors relative ${book.rights_contacted === 1 ? "bg-accent" : "bg-muted"}`}>
                      <div className={`absolute top-1 h-3 w-3 rounded-full bg-white transition-all ${book.rights_contacted === 1 ? "left-6" : "left-1"}`} />
                    </button>
                  </div>
                  {book.rights_contacted === 1 && (
                    <div className="animate-in fade-in slide-in-from-top-1">
                      <Label className="text-xs mb-1 block">Datum prvog kontakta</Label>
                      <Input type="date" value={book.rights_contact_date || ""} onChange={e => patch({ rights_contact_date: e.target.value })} />
                    </div>
                  )}
                </div>

                <div className="col-span-2 space-y-3 p-4 rounded-lg border border-border bg-card/40">
                  <div className="flex items-center justify-between">
                    <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Odgovor zaprimljen</Label>
                    <button onClick={() => patch({ rights_responded: book.rights_responded === 1 ? 0 : 1 })}
                      className={`h-5 w-10 rounded-full transition-colors relative ${book.rights_responded === 1 ? "bg-accent" : "bg-muted"}`}>
                      <div className={`absolute top-1 h-3 w-3 rounded-full bg-white transition-all ${book.rights_responded === 1 ? "left-6" : "left-1"}`} />
                    </button>
                  </div>
                  {book.rights_responded === 1 && (
                    <div className="animate-in fade-in slide-in-from-top-1">
                      <Label className="text-xs mb-1 block">Datum odgovora</Label>
                      <Input type="date" value={book.rights_response_date || ""} onChange={e => patch({ rights_response_date: e.target.value })} />
                    </div>
                  )}
                </div>

                <div className={`col-span-2 p-4 rounded-lg border transition-colors ${book.rights_consent === 1 ? "border-green-200 bg-green-50" : "border-border bg-card/40"}`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">DOZVOLA ZA POSUDBU</Label>
                      <p className="text-xs text-muted-foreground mt-0.5">Pristanak autora za korištenje unutar društva</p>
                    </div>
                    <button onClick={() => patch({ rights_consent: book.rights_consent === 1 ? 0 : 1 })}
                      className={`h-6 w-12 rounded-full transition-colors relative ${book.rights_consent === 1 ? "bg-green-600" : "bg-muted"}`}>
                      <div className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${book.rights_consent === 1 ? "left-7" : "left-1"}`} />
                    </button>
                  </div>
                </div>

                <div className="col-span-1 p-4 rounded-lg border border-border bg-card/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">SKENIRANO</Label>
                      <p className="text-[10px] text-muted-foreground">Fizički skenirano</p>
                    </div>
                    <button onClick={() => patch({ is_scanned: book.is_scanned === 1 ? 0 : 1 })}
                      className={`h-5 w-10 rounded-full transition-colors relative ${book.is_scanned === 1 ? "bg-orange-500" : "bg-muted"}`}>
                      <div className={`absolute top-1 h-3 w-3 rounded-full bg-white transition-all ${book.is_scanned === 1 ? "left-6" : "left-1"}`} />
                    </button>
                  </div>
                </div>

                <div className="col-span-1 p-4 rounded-lg border border-border bg-card/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">DIGITALIZIRANO</Label>
                      <p className="text-[10px] text-muted-foreground">Obogaćeno OCR-om</p>
                    </div>
                    <button onClick={() => patch({ is_digitized: book.is_digitized === 1 ? 0 : 1 })}
                      className={`h-5 w-10 rounded-full transition-colors relative ${book.is_digitized === 1 ? "bg-teal-500" : "bg-muted"}`}>
                      <div className={`absolute top-1 h-3 w-3 rounded-full bg-white transition-all ${book.is_digitized === 1 ? "left-6" : "left-1"}`} />
                    </button>
                  </div>
                </div>

                <div className="col-span-1 p-4 rounded-lg border border-sky-200 bg-sky-50/50 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-[10px] font-bold uppercase tracking-wider text-sky-900">DIGITALNO</Label>
                      <p className="text-[10px] text-sky-800/80">Digitalno izdanje / sinkronizirano</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next = book.is_digital === 1 ? 0 : 1
                        patch({
                          is_digital: next,
                          ...(next === 1 ? { is_digitized: 1 } : {}),
                        })
                      }}
                      className={`h-5 w-10 rounded-full transition-colors relative ${book.is_digital === 1 ? "bg-sky-700" : "bg-muted"}`}
                    >
                      <div className={`absolute top-1 h-3 w-3 rounded-full bg-white transition-all ${book.is_digital === 1 ? "left-6" : "left-1"}`} />
                    </button>
                  </div>
                </div>

                <div className="col-span-1 p-4 rounded-lg border border-sky-200 bg-sky-50/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-[10px] font-bold uppercase tracking-wider text-sky-900">SAMO DIGITALNO</Label>
                      <p className="text-[10px] text-sky-800/80">Nema fizičkog primjerka</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next = book.is_digital_only === 1 ? 0 : 1
                        patch({
                          is_digital_only: next,
                          ...(next === 1 ? { is_digitized: 1 } : {}),
                        })
                      }}
                      className={`h-5 w-10 rounded-full transition-colors relative ${book.is_digital_only === 1 ? "bg-sky-600" : "bg-muted"}`}
                    >
                      <div className={`absolute top-1 h-3 w-3 rounded-full bg-white transition-all ${book.is_digital_only === 1 ? "left-6" : "left-1"}`} />
                    </button>
                  </div>
                </div>

                <div className="col-span-1 p-4 rounded-lg border border-emerald-200 bg-emerald-50/40 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <Label className="text-[10px] font-bold uppercase tracking-wider text-emerald-900">UVRŠTENO U AI</Label>
                      <p className="text-[10px] text-emerald-800/80">U AI Knjižnici za pretragu</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const next = book.in_ai_index === 1 ? 0 : 1
                        patch({
                          in_ai_index: next,
                          ...(next === 1 ? { is_digitized: 1 } : {}),
                        })
                      }}
                      className={`h-5 w-10 rounded-full transition-colors relative ${book.in_ai_index === 1 ? "bg-emerald-600" : "bg-muted"}`}
                    >
                      <div className={`absolute top-1 h-3 w-3 rounded-full bg-white transition-all ${book.in_ai_index === 1 ? "left-6" : "left-1"}`} />
                    </button>
                  </div>
                </div>

                {(book.in_ai_index === 1 || book.is_digital_only === 1) && (
                  <div className="col-span-2 space-y-1.5 rounded-lg border border-emerald-200/80 bg-emerald-50/30 p-3">
                    <Label className="text-[10px] font-bold uppercase tracking-wider text-emerald-900">
                      AI šifra knjige (opcionalno — za uparivanje s AI indeksom)
                    </Label>
                    <input
                      value={book.ai_book_code || ""}
                      onChange={e => patch({ ai_book_code: e.target.value })}
                      placeholder="npr. KNJ-001"
                      className="w-full rounded-lg border border-border bg-white px-3 py-1.5 text-sm font-mono focus:outline-none focus:ring-1 focus:ring-emerald-600"
                    />
                  </div>
                )}

                {(book.is_digital === 1 || book.local_book_id || book.google_file_search_doc_name || book.digital_metadata) && (
                  <div className="col-span-2 rounded-xl border border-sky-200 bg-sky-50/40 p-3.5 space-y-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-sky-950 flex items-center gap-1.5">
                        <Cloud className="h-3.5 w-3.5 text-sky-700" />
                        Podaci digitalne knjižnice (Gemini File Search)
                      </span>
                      {book.google_file_search_doc_name && onSearchDigitalBook && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            const doc = book.google_file_search_doc_name!
                            onClose()
                            onSearchDigitalBook(doc)
                          }}
                          className="h-7 rounded-full bg-[#1B2B36] text-[#F2EFE9] border border-[#CEA369] hover:bg-[#1B2B36]/90 text-[11px] px-3 gap-1"
                        >
                          <Sparkles className="h-3 w-3 text-[#CEA369]" />
                          Pretraži sadržaj ove knjige
                        </Button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-slate-700">
                      {book.local_book_id && (
                        <p><span className="font-semibold">Local Book ID:</span> <code className="font-mono">{book.local_book_id}</code></p>
                      )}
                      {(book.digital_page_count || book.stranice) && (
                        <p><span className="font-semibold">Broj digitalnih stranica:</span> {book.digital_page_count || book.stranice}</p>
                      )}
                      {book.google_file_search_doc_name && (
                        <p className="sm:col-span-2 truncate" title={book.google_file_search_doc_name}>
                          <span className="font-semibold">Google File Search Doc:</span>{" "}
                          <code className="font-mono text-[10px]">{book.google_file_search_doc_name}</code>
                        </p>
                      )}
                      {book.digital_metadata?.keywords && book.digital_metadata.keywords.length > 0 && (
                        <p className="sm:col-span-2">
                          <span className="font-semibold">Ključne riječi:</span> {book.digital_metadata.keywords.join(", ")}
                        </p>
                      )}
                      {book.digital_metadata?.surnames && book.digital_metadata.surnames.length > 0 && (
                        <p className="sm:col-span-2">
                          <span className="font-semibold">Prezimena:</span> {book.digital_metadata.surnames.join(", ")}
                        </p>
                      )}
                      {book.digital_metadata?.places && book.digital_metadata.places.length > 0 && (
                        <p className="sm:col-span-2">
                          <span className="font-semibold">Mjesta:</span> {book.digital_metadata.places.join(", ")}
                        </p>
                      )}
                    </div>
                  </div>
                )}

                <div className="col-span-2 space-y-2">
                  <Label className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Skenirani pristanak / Dokumentacija</Label>
                  {book.rights_attachment ? (
                    <div className="flex items-center justify-between p-3 rounded-lg border border-border bg-background">
                       <div className="flex items-center gap-2">
                         <File className="h-4 w-4 text-accent" />
                         <span className="text-sm font-medium truncate max-w-[200px]">{JSON.parse(book.rights_attachment).name}</span>
                       </div>
                       <div className="flex gap-2">
                         <a href={JSON.parse(book.rights_attachment).url} target="_blank" rel="noreferrer" className="p-1.5 hover:bg-secondary rounded"><Download className="h-4 w-4" /></a>
                         {canEdit && <button onClick={() => patch({ rights_attachment: "" })} className="p-1.5 hover:bg-red-50 text-red-600 rounded"><Trash2 className="h-4 w-4" /></button>}
                       </div>
                    </div>
                  ) : (
                    <button onClick={async () => {
                      const input = document.createElement('input')
                      input.type = 'file'
                      input.onchange = async (e: any) => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        setUploading(true)
                        try {
                          const form = new FormData()
                          form.append("file", file)
                          const res = await fetch("/api/meetings/upload", { method: "POST", body: form })
                          if (res.ok) {
                            const data = await res.json()
                            patch({ rights_attachment: JSON.stringify(data) })
                          }
                        } finally { setUploading(false) }
                      }
                      input.click()
                    }} disabled={uploading}
                    className="w-full flex flex-col items-center justify-center py-8 border-2 border-dashed border-border rounded-xl hover:border-accent hover:bg-accent/5 transition-all">
                      <Paperclip className="h-6 w-6 text-muted-foreground mb-2" />
                      <span className="text-xs font-medium">{uploading ? "Slanje..." : "Priloži dokaz o dozvoli"}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === "attachments" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Digitalni prilozi</h3>
                  <p className="text-xs text-muted-foreground">Slike korica, PDF sažeci ili dokumenti.</p>
                </div>
                {canEdit && (
                  <Button variant="outline" size="sm" className="gap-2" onClick={() => fileRef.current?.click()} disabled={uploading}>
                    {uploading ? "Slanje..." : <><Plus className="h-4 w-4" /> Dodaj datoteku</>}
                  </Button>
                )}
                <input ref={fileRef} type="file" className="hidden" accept="image/*,.pdf,.doc,.docx" multiple onChange={handleFileUpload} />
              </div>

              {attachCount === 0 ? (
                <div className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border py-12 text-center hover:border-accent"
                  onClick={() => canEdit && fileRef.current?.click()}>
                  <Paperclip className="mb-3 h-8 w-8 text-muted-foreground/30" />
                  <p className="text-sm text-muted-foreground">{canEdit ? "Klikni za upload datoteke" : "Nema priloga."}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Image Grid */}
                  {book.attachments?.some(a => a.fileType === "image") && (
                    <div className="grid grid-cols-2 gap-2">
                      {book.attachments.filter(a => a.fileType === "image").map(att => (
                        <div key={att.id} className="group relative aspect-video overflow-hidden rounded-lg border border-border bg-secondary">
                          <img src={att.url} alt={att.name} className="h-full w-full object-cover cursor-pointer" onClick={() => setLightbox({ url: att.url, name: att.name })} />
                          <div className="absolute inset-0 flex items-center justify-center gap-2 opacity-0 group-hover:opacity-100 bg-black/40 transition-opacity">
                            <button onClick={() => setLightbox({ url: att.url, name: att.name })} className="rounded-full bg-white p-1.5 shadow-lg hover:scale-110 transiton-transform"><ZoomIn className="h-3.5 w-3.5" /></button>
                            {canEdit && <button onClick={() => patch({ attachments: book.attachments?.filter(a => a.id !== att.id) })} className="rounded-full bg-red-500 p-1.5 text-white shadow-lg hover:bg-red-600"><Trash2 className="h-3.5 w-3.5" /></button>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Document List */}
                  {book.attachments?.filter(a => a.fileType !== "image").map(att => (
                    <div key={att.id} className="flex items-center gap-3 rounded-lg border border-border bg-card p-3 shadow-sm hover:shadow transition-shadow">
                      <FileIcon fileType={att.fileType} />
                      <div className="flex-1 min-w-0">
                        <p className="truncate text-sm font-medium">{att.name}</p>
                        {att.size && <p className="text-[10px] text-muted-foreground">{formatBytes(att.size)}</p>}
                      </div>
                      <a href={att.url} download target="_blank" rel="noreferrer" className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"><Download className="h-4 w-4" /></a>
                      {canEdit && <button onClick={() => patch({ attachments: book.attachments?.filter(a => a.id !== att.id) })} className="rounded-lg p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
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
      <UnsavedChangesGuard
        when={isDirty}
        description={`Promjene na knjizi "${book.naslov}" još nisu spremljene.`}
        onDiscard={() => setIsDirty(false)}
        onSaveAndLeave={async () => { await handleSave(); return true }}
      />
    </>
  )
}

// ─── Journal Detail Dialog ────────────────────────────────────────────────────

function JournalDetailDialog({ journal: initial, onClose }: { journal: Journal; onClose: () => void }) {
  const { updateJournal, deleteJournal } = useLibrary()
  const { user } = useAuth()
  const { addLog } = useActivityLog()
  const hasLoggedRef = useRef(false)

  useEffect(() => {
    if (user && !hasLoggedRef.current) {
      hasLoggedRef.current = true
      addLog({
        userId: user.id.toString(),
        userName: user.name,
        userRole: user.role,
        action: 'Pregled časopisa',
        details: `Korisnik ${user.name} je pregledao časopis: "${initial.naslov}"`
      })
    }
  }, [user?.id, initial.id])
  const canEdit = user?.role === "admin" || user?.accessRights?.library?.edit === true
  const [journal, setJournal] = useState<Journal>(initial)
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [tab, setTab] = useState<"info" | "attachments">("info")
  const [lightbox, setLightbox] = useState<{ url: string; name: string; subtitle?: string } | null>(null)
  const [editingHeaderTitle, setEditingHeaderTitle] = useState(false)
  const [headerTitleDraft, setHeaderTitleDraft] = useState(initial.naslov)
  const [savingHeaderTitle, setSavingHeaderTitle] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  function patch(updates: Partial<Journal>) {
    setJournal(prev => ({ ...prev, ...updates }))
    setIsDirty(true)
  }

  async function handleSaveJournal() {
    setIsSaving(true)
    await updateJournal(journal.id, journal)
    setIsSaving(false)
    setIsDirty(false)
  }

  async function handleSafeClose() {
    if (isDirty && !(await confirmAction("Promjene na časopisu nisu spremljene. Želite li zatvoriti bez spremanja?"))) {
      return
    }
    onClose()
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      const newAttachments = [...(journal.attachments || [])]
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const form = new FormData()
        form.append("file", file)
        const res = await fetch("/api/meetings/upload", { method: "POST", body: form })
        if (res.ok) {
          const { url, name, fileType, size } = await res.json()
          newAttachments.push({ id: generateId(), name, url, fileType, size })
        }
      }
      patch({ attachments: newAttachments })
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const attachCount = (journal.attachments || []).length

  return (
    <>
      {lightbox && <CoverLightbox url={lightbox.url} name={lightbox.name} onClose={() => setLightbox(null)} />}
      <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" onClick={handleSafeClose} />
      <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col bg-background shadow-2xl">
        <div className="flex items-start gap-3 sm:gap-4 border-b border-border bg-card p-4 sm:p-6">
          <div className="flex h-11 w-9 sm:h-12 sm:w-10 flex-shrink-0 items-center justify-center rounded bg-accent/10 text-accent"><Newspaper className="h-5 w-5" /></div>
          <div className="flex-1 min-w-0">
            {journal.broj && <span className="mb-1 block text-xs font-mono text-muted-foreground">#{journal.broj}</span>}
            <h2 className="font-serif text-lg sm:text-xl font-bold leading-tight">{journal.naslov}</h2>
            {journal.svesci && <p className="mt-0.5 text-sm text-muted-foreground">{journal.svesci}</p>}
          </div>
          <button
            onClick={handleSafeClose}
            aria-label="Zatvori prozor"
            title="Zatvori prozor"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-950 shadow-2xs transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <SectionTabsBar
          variant="detail"
          value={tab}
          onValueChange={v => setTab(v as any)}
          ariaLabel="Sekcije časopisa"
          tabs={[
            { id: "info", label: "Podaci", icon: BookMarked },
            { id: "attachments", label: "Prilozi", icon: Paperclip, count: attachCount },
          ]}
        />

        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {tab === "info" && (
            <div className="space-y-4">
              {[
                { label: "Naziv časopisa", key: "naslov", full: true },
                { label: "Svesci / Godišta", key: "svesci", full: true },
                { label: "Područje", key: "podrucje" },
                { label: "Izdavač", key: "izdavac" },
                { label: "ISSN", key: "issn" },
              ].map(({ label, key, full }) => (
                <div key={key} className={full ? "" : "inline-block w-1/2 pr-2"}>
                  <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</label>
                  {canEdit ? (
                    <input value={(journal as any)[key] ?? ""} onChange={e => patch({ [key]: e.target.value } as any)}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                  ) : (
                    <p className="text-sm">{(journal as any)[key] || <span className="italic text-muted-foreground">—</span>}</p>
                  )}
                </div>
              ))}
              <div>
                <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Napomena</label>
                {canEdit ? (
                  <textarea value={journal.napomena ?? ""} onChange={e => patch({ napomena: e.target.value })} rows={3}
                    className="w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                ) : (
                  <p className="text-sm text-muted-foreground whitespace-pre-wrap">
                    {journal.napomena ? <Linkify text={journal.napomena} /> : <span className="italic">Bez napomene.</span>}
                  </p>
                )}
              </div>
            </div>
          )}

          {tab === "attachments" && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-semibold">Digitalni prilozi</h3>
                  <p className="text-xs text-muted-foreground">PDF i dokumenti časopisa.</p>
                </div>
                {canEdit && (
                  <Button variant="outline" size="sm" className="gap-2" onClick={() => fileRef.current?.click()} disabled={uploading}>
                    {uploading ? "Slanje..." : <><Plus className="h-4 w-4" /> Dodaj datoteku</>}
                  </Button>
                )}
                <input ref={fileRef} type="file" className="hidden" accept="image/*,.pdf,.doc,.docx" multiple onChange={handleFileUpload} />
              </div>

              {attachCount === 0 ? (
                <div className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border py-12 text-center hover:border-accent"
                  onClick={() => canEdit && fileRef.current?.click()}>
                  <Paperclip className="mb-3 h-8 w-8 text-muted-foreground/30" />
                  <p className="text-sm text-muted-foreground text-center px-4">{canEdit ? "Klikni za upload PDF-a ili dokumenta" : "Nema priloga."}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {journal.attachments?.map(att => (
                    <div key={att.id} className="flex items-center gap-3 rounded-lg border border-border bg-card p-3 shadow-sm hover:shadow transition-shadow">
                      <FileIcon fileType={att.fileType} />
                      <div className="flex-1 min-w-0">
                        <p className="truncate text-sm font-medium">{att.name}</p>
                        {att.size && <p className="text-[10px] text-muted-foreground">{formatBytes(att.size)}</p>}
                      </div>
                      <a href={att.url} download target="_blank" rel="noreferrer" className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary"><Download className="h-4 w-4" /></a>
                      {canEdit && <button onClick={() => patch({ attachments: journal.attachments?.filter(a => a.id !== att.id) })} className="rounded-lg p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>}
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
              <DeleteActionButton
                label="Obriši"
                size="sm"
                onClick={async () => { if (!(await confirmAction("Obriši časopis iz evidencije?"))) return; await deleteJournal(journal.id); onClose() }}
              />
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
                  onClick={handleSaveJournal}
                />
              )}
            </>
          }
        />
      </div>
      <UnsavedChangesGuard
        when={isDirty}
        description={`Promjene na časopisu "${journal.naslov}" još nisu spremljene.`}
        onDiscard={() => setIsDirty(false)}
        onSaveAndLeave={async () => { await handleSaveJournal(); return true }}
      />
    </>
  )
}

// ─── Add Book Dialog ──────────────────────────────────────────────────────────

function AddBookDialog({ onClose }: { onClose: () => void }) {
  const { addBook, books } = useLibrary()
  const [form, setForm] = useState({
    broj: (Math.max(0, ...books.map(b => b.broj ?? 0)) + 1).toString(),
    naslov: "",
    podnaslov: "",
    autor: "",
    izdavac: "",
    mjesto: "",
    godina: "",
    isbn: "",
    stranice: "",
    jezik: "",
    udk: "",
    source_url: "",
    napomena: "",
    is_digitized: 0,
    is_digital: 0,
    is_digital_only: 0,
    in_ai_index: 0,
  })
  const [submitting, setSubmitting] = useState(false)
  const [scanningImage, setScanningImage] = useState(false)
  const scanInputRef = useRef<HTMLInputElement>(null)
  function patch(u: any) { setForm(prev => ({ ...prev, ...u })) }

  async function handleImageScan(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    setScanningImage(true)
    try {
      const dataUrl: string = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || ""))
        reader.onerror = () => reject(new Error("Neuspješno čitanje slike"))
        reader.readAsDataURL(file)
      })
      const res = await fetch("/api/ai/library-assist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "catalog_image",
          imageBase64: dataUrl,
          mimeType: file.type || "image/jpeg",
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error || "AI nije uspio očitati fotografiju.")
        return
      }
      const m = data.metadata || {}
      setForm(prev => ({
        ...prev,
        naslov: m.naslov || prev.naslov,
        podnaslov: m.podnaslov || prev.podnaslov,
        autor: m.autor || prev.autor,
        izdavac: m.izdavac || prev.izdavac,
        mjesto: m.mjesto || prev.mjesto,
        godina: m.godina || prev.godina,
        isbn: m.isbn || prev.isbn,
        stranice: m.stranice ? String(m.stranice).replace(/\D+/g, "") : prev.stranice,
        jezik: m.jezik || prev.jezik,
        napomena: m.napomena || prev.napomena,
      }))
      toast.success("AI je očitao podatke s korica! Provjerite ih prije spremanja.")
    } catch {
      toast.error("Greška pri učitavanju ili analizi fotografije.")
    } finally {
      setScanningImage(false)
      if (scanInputRef.current) scanInputRef.current.value = ""
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-50 w-full max-w-lg max-h-[90vh] flex flex-col -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-background shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-border px-6 py-4 bg-card shrink-0">
          <div><h2 className="font-serif text-xl font-bold">Dodaj novu knjigu</h2><p className="text-sm text-muted-foreground">Ručni unos ili skeniranje korica / impresuma</p></div>
          <button onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3 p-6 overflow-y-auto flex-1">
          <div className="rounded-xl border border-[#CEA369]/60 bg-[#FBF9F6] p-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#1B2B36] flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[#D97706]" />
                AI Katalogizator iz fotografije (Gemini Vision)
              </p>
              <p className="text-[11px] text-muted-foreground">Učitajte sliku korica ili impresuma — polja se popune za provjeru.</p>
            </div>
            <input ref={scanInputRef} type="file" accept="image/*" className="hidden" onChange={handleImageScan} />
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={scanningImage}
              onClick={() => scanInputRef.current?.click()}
              className="shrink-0 gap-1.5 rounded-full border-[#CEA369] bg-white text-[#1B2B36]"
            >
              {scanningImage ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5 text-[#D97706]" />}
              {scanningImage ? "Analiza..." : "Skeniraj sliku"}
            </Button>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div><label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Br. *</label>
              <input type="number" value={form.broj} onChange={e => patch({ broj: e.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" /></div>
            <div className="col-span-2"><label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">ISBN / ISSN</label>
              <input value={form.isbn} onChange={e => patch({ isbn: e.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" /></div>
          </div>
          {[
            { label: "Naslov *", key: "naslov" },
            { label: "Podnaslov", key: "podnaslov" },
            { label: "Autor(i)", key: "autor" },
            { label: "Izdavač", key: "izdavac" },
          ].map(({ label, key }) => (
            <div key={key}><label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</label>
              <input autoFocus={key === "naslov"} value={(form as any)[key]} onChange={e => patch({ [key]: e.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" /></div>
          ))}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div><label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Mjesto</label>
              <input value={form.mjesto} onChange={e => patch({ mjesto: e.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" /></div>
            <div><label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Godina</label>
              <input value={form.godina} onChange={e => patch({ godina: e.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" /></div>
            <div><label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Stranice</label>
              <input type="number" value={form.stranice} onChange={e => patch({ stranice: e.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" /></div>
            <div><label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Jezik</label>
              <input value={form.jezik} onChange={e => patch({ jezik: e.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" /></div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">UDK (opcionalno)</label>
              <input value={form.udk} onChange={e => patch({ udk: e.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
            </div>
            <div>
              <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Web stranica izvora (URL — opcionalno)</label>
              <input type="url" value={form.source_url} onChange={e => patch({ source_url: e.target.value })} placeholder="https://www.superknjizara.hr/..." className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Napomena</label>
            <textarea rows={2} value={form.napomena} onChange={e => patch({ napomena: e.target.value })} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-border bg-[#FBF9F6] p-3">
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.is_digital === 1}
                onChange={e => patch({
                  is_digital: e.target.checked ? 1 : 0,
                  ...(e.target.checked ? { is_digitized: 1 } : {}),
                })}
                className="h-4 w-4 accent-sky-700"
              />
              <span>Digitalno (Digitalna knjižnica)</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.is_digital_only === 1}
                onChange={e => patch({
                  is_digital_only: e.target.checked ? 1 : 0,
                  ...(e.target.checked ? { is_digitized: 1, is_digital: 1 } : {}),
                })}
                className="h-4 w-4 accent-sky-600"
              />
              <span>Samo digitalno</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.is_digitized === 1}
                onChange={e => patch({ is_digitized: e.target.checked ? 1 : 0 })}
                className="h-4 w-4 accent-teal-600"
              />
              <span>Digitalizirano (OCR)</span>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer select-none">
              <input
                type="checkbox"
                checked={form.in_ai_index === 1}
                onChange={e => patch({
                  in_ai_index: e.target.checked ? 1 : 0,
                  ...(e.target.checked ? { is_digitized: 1 } : {}),
                })}
                className="h-4 w-4 accent-emerald-600"
              />
              <span>Uvršteno u AI bazu</span>
            </label>
          </div>
        </div>
        <ModalActionFooter
          className="rounded-b-2xl shrink-0"
          right={
            <>
              <CloseActionButton label="Odustani" onClick={onClose} />
              <SaveActionButton
                label="Dodaj knjigu"
                loading={submitting}
                disabled={submitting || !form.naslov.trim()}
                onClick={async () => {
                  if (!form.naslov.trim()) return
                  setSubmitting(true)
                  await addBook({
                    broj: parseInt(form.broj) || undefined,
                    naslov: form.naslov.trim(),
                    podnaslov: form.podnaslov.trim() || undefined,
                    autor: form.autor.trim() || undefined,
                    izdavac: form.izdavac.trim() || undefined,
                    mjesto: form.mjesto.trim() || undefined,
                    godina: form.godina.trim() || undefined,
                    isbn: form.isbn.trim() || undefined,
                    stranice: form.stranice ? parseInt(form.stranice, 10) || undefined : undefined,
                    jezik: form.jezik.trim() || undefined,
                    udk: form.udk.trim() || undefined,
                    source_url: form.source_url.trim() || undefined,
                    napomena: form.napomena.trim() || undefined,
                    is_digitized: form.is_digitized,
                    is_digital: form.is_digital,
                    is_digital_only: form.is_digital_only,
                    in_ai_index: form.in_ai_index,
                  })
                  setSubmitting(false)
                  onClose()
                }}
              />
            </>
          }
        />
      </div>
    </>
  )
}

// ─── Add Journal Dialog ───────────────────────────────────────────────────────

function AddJournalDialog({ onClose }: { onClose: () => void }) {
  const { addJournal, journals } = useLibrary()
  const [form, setForm] = useState({ broj: (Math.max(0, ...journals.map(j => j.broj ?? 0)) + 1).toString(), naslov: "", svesci: "", izdavac: "" })
  const [submitting, setSubmitting] = useState(false)
  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-50 w-full max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-background shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-6 py-5">
          <div><h2 className="font-serif text-xl font-bold">Dodaj novi časopis</h2></div>
          <button onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-4 p-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div><label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Br.</label>
              <input type="number" value={form.broj} onChange={e => setForm(p => ({ ...p, broj: e.target.value }))} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" /></div>
            <div className="col-span-3"><label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Naziv *</label>
              <input autoFocus value={form.naslov} onChange={e => setForm(p => ({ ...p, naslov: e.target.value }))} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" /></div>
          </div>
          {[{ label: "Svesci / Godišta", key: "svesci" }, { label: "Izdavač", key: "izdavac" }].map(({ label, key }) => (
            <div key={key}><label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{label}</label>
              <input value={(form as any)[key]} onChange={e => setForm(p => ({ ...p, [key]: e.target.value }))} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" /></div>
          ))}
          <ModalActionFooter
            className="-mx-6 -mb-6 mt-4 rounded-b-2xl"
            right={
              <>
                <CloseActionButton label="Odustani" onClick={onClose} />
                <SaveActionButton
                  label="Dodaj časopis"
                  loading={submitting}
                  disabled={submitting || !form.naslov.trim()}
                  onClick={async () => { setSubmitting(true); await addJournal({ broj: parseInt(form.broj) || undefined, naslov: form.naslov.trim(), svesci: form.svesci || undefined, izdavac: form.izdavac || undefined }); setSubmitting(false); onClose() }}
                />
              </>
            }
          />
        </div>
      </div>
    </>
  )
}

// ─── Main Component ───────────────────────────────────────────────────────────

export function LibraryContent() {
  const { books, journals, isLoadingBooks, isLoadingJournals, updateBook, refreshBooks } = useLibrary()
  const { user } = useAuth()
  const { addLog } = useActivityLog()
  const hasLoggedRef = useRef(false)

  useEffect(() => {
    if (user && !hasLoggedRef.current) {
      hasLoggedRef.current = true
      addLog({
        userId: user.id.toString(),
        userName: user.name,
        userRole: user.role,
        action: 'Pregled knjižnice',
        details: `Korisnik ${user.name} je otvorio katalog knjižnice`
      })
    }
  }, [user?.id])
  const canEdit = user?.role === "admin" || user?.accessRights?.library?.edit === true

  const [activeTab, setActiveTab] = useState<"books" | "digital" | "journals" | "external">("books")
  const [preselectedDigitalDoc, setPreselectedDigitalDoc] = useState<string | null>(null)
  const [selectedExternalLib, setSelectedExternalLib] = useState<ExternalLibrary | null>(null)
  const [search, setSearch] = useState("")
  const deferredSearch = useDeferredValue(search)
  const [loanedOnly, setLoanedOnly] = useState(false)
  const [page, setPage] = useState(1)
  const [selectedBook, setSelectedBook] = useState<Book | null>(null)
  const [selectedJournal, setSelectedJournal] = useState<Journal | null>(null)
  const [showAddBook, setShowAddBook] = useState(false)
  const [showAddJournal, setShowAddJournal] = useState(false)
  const [rightsFilter, setRightsFilter] = useState<'all' | 'with' | 'without' | 'scanned' | 'digitized' | 'digital' | 'digital_only' | 'in_ai' | 'missing'>('all')
  const [booksViewMode, setBooksViewMode] = useState<"cards" | "table">("cards")
  const [selectedBookIds, setSelectedBookIds] = useState<number[]>([])
  const [showBatchEnrich, setShowBatchEnrich] = useState(false)
  const [syncingAiBooks, setSyncingAiBooks] = useState(false)
  const handledUrlBookIdRef = useRef(false)
  const [coverLightbox, setCoverLightbox] = useState<{ url: string; name: string; subtitle?: string } | null>(null)
  const [quickEditTitleBook, setQuickEditTitleBook] = useState<Book | null>(null)
  const [quickTitleValue, setQuickTitleValue] = useState("")
  const [savingQuickTitle, setSavingQuickTitle] = useState(false)
  const [exportingFormat, setExportingFormat] = useState<null | "xlsx" | "csv" | "pdf">(null)

  useEffect(() => {
    if (typeof window === "undefined") return
    const tabParam = new URLSearchParams(window.location.search).get("tab")
    if (tabParam === "digital") setActiveTab("digital")
  }, [])

  useEffect(() => {
    if (handledUrlBookIdRef.current || books.length === 0 || typeof window === "undefined") return
    const rawId = new URLSearchParams(window.location.search).get("bookId")
    if (!rawId) return
    const numId = Number(rawId)
    if (!Number.isFinite(numId) || numId <= 0) return
    const found = books.find((b) => b.id === numId)
    if (found) {
      handledUrlBookIdRef.current = true
      setActiveTab("books")
      setSelectedBook(found)
    }
  }, [books])

  async function handleSyncAiBooks() {
    setSyncingAiBooks(true)
    try {
      const res = await fetch("/api/book-index/books/sync", { method: "POST" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(json?.error || "Sinkronizacija AI baze nije uspjela.")
        return
      }
      await refreshBooks()
      toast.success(
        `AI baza sinkronizirana: ${json.insertedCount || 0} novih digitalnih knjiga dodano u Knjižnicu, ${json.linkedCount || 0} postojećih označeno kao uvršteno u AI.`
      )
    } catch {
      toast.error("Mrežna greška pri sinkronizaciji AI baze.")
    } finally {
      setSyncingAiBooks(false)
    }
  }

  const filteredBooks = useMemo(() => books.filter(b => {
    const q = deferredSearch.toLowerCase()
    const s = !q || b.naslov.toLowerCase().includes(q) ||
      (b.autor ?? "").toLowerCase().includes(q) ||
      (b.isbn ?? "").toLowerCase().includes(q) ||
      (b.signatura ?? "").toLowerCase().includes(q) ||
      (b.udk ?? "").toLowerCase().includes(q) ||
      (b.local_book_id ?? "").toLowerCase().includes(q) ||
      (b.missing_location_note ?? "").toLowerCase().includes(q) ||
      (b.broj?.toString() ?? "").includes(q)
    const l = !loanedOnly || !!b.loan_member_name
    const r = rightsFilter === 'all' ? true : 
              rightsFilter === 'with' ? b.rights_consent === 1 : 
              rightsFilter === 'scanned' ? b.is_scanned === 1 :
              rightsFilter === 'digitized' ? b.is_digitized === 1 :
              rightsFilter === 'digital' ? (b.is_digital === 1 || Boolean(b.google_file_search_doc_name?.trim())) :
              rightsFilter === 'digital_only' ? b.is_digital_only === 1 :
              rightsFilter === 'in_ai' ? b.in_ai_index === 1 :
              rightsFilter === 'missing' ? b.missing_from_collection === 1 :
              b.rights_consent !== 1
    return s && l && r
  }), [books, deferredSearch, loanedOnly, rightsFilter])

  const filteredJournals = useMemo(() => {
    const q = deferredSearch.toLowerCase()
    return journals.filter(j =>
      !q ||
      j.naslov.toLowerCase().includes(q) ||
      (j.svesci ?? "").toLowerCase().includes(q) ||
      (j.podrucje ?? "").toLowerCase().includes(q) ||
      (j.izdavac ?? "").toLowerCase().includes(q) ||
      (j.issn ?? "").toLowerCase().includes(q) ||
      (j.broj?.toString() ?? "").includes(q)
    )
  }, [journals, deferredSearch])

  const pagedBooks = filteredBooks.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const pagedJournals = filteredJournals.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const totalBookPages = Math.ceil(filteredBooks.length / PAGE_SIZE)
  const totalJournalPages = Math.ceil(filteredJournals.length / PAGE_SIZE)

  const loanedCount = books.filter(b => !!b.loan_member_name).length
  const digitalCount = books.filter(b => b.is_digital === 1 || Boolean(b.google_file_search_doc_name?.trim())).length
  const missingCount = books.filter(b => b.missing_from_collection === 1).length
  const hasActiveBookFilter = filteredBooks.length !== books.length

  const toggleBookSelection = (bookId: number) => {
    setSelectedBookIds(prev =>
      prev.includes(bookId) ? prev.filter(id => id !== bookId) : [...prev, bookId]
    )
  }

  const batchTargetBooks = useMemo(() => {
    if (selectedBookIds.length > 0) {
      return books.filter(b => selectedBookIds.includes(b.id)).slice(0, 15)
    }
    const incomplete = filteredBooks.filter(
      b => !b.cover_url || !b.izdavac || !b.godina || !b.isbn || !b.napomena
    )
    return (incomplete.length > 0 ? incomplete : filteredBooks).slice(0, 15)
  }, [books, filteredBooks, selectedBookIds])

  const handleExportBooks = async (format: "xlsx" | "csv" | "pdf", scope: "filtered" | "all") => {
    const targetBooks = scope === "filtered" ? filteredBooks : books
    if (targetBooks.length === 0) {
      toast.error("Nema knjiga za izvoz.")
      return
    }
    const isFiltered = scope === "filtered" && filteredBooks.length !== books.length
    const filterLabel = isFiltered
      ? buildLibraryFilterDescription({ search: deferredSearch, loanedOnly, rightsFilter })
      : "Cijeli katalog knjiga"

    setExportingFormat(format)
    try {
      if (format === "xlsx") {
        await exportLibraryBooksToExcel(targetBooks, isFiltered)
        if (user) {
          addLog({
            userId: user.id.toString(),
            userName: user.name,
            userRole: user.role,
            action: "Izvoz knjiga (Excel)",
            details: `Izvezeno ${targetBooks.length} knjiga u Excel (.xlsx) — ${filterLabel}`,
          })
        }
        toast.success(`Izvezeno ${targetBooks.length} knjiga u Excel tablicu (.xlsx).`)
      } else if (format === "csv") {
        exportLibraryBooksToCsv(targetBooks, isFiltered)
        if (user) {
          addLog({
            userId: user.id.toString(),
            userName: user.name,
            userRole: user.role,
            action: "Izvoz knjiga (CSV)",
            details: `Izvezeno ${targetBooks.length} knjiga u CSV (.csv) — ${filterLabel}`,
          })
        }
        toast.success(`Izvezeno ${targetBooks.length} knjiga u CSV datoteku (.csv).`)
      } else {
        const res = await fetch("/api/library/export/pdf", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(user
              ? {
                  "x-user-id": String(user.id ?? ""),
                  "x-user-role": String(user.role ?? ""),
                  "x-user-email": String(user.email ?? ""),
                }
              : {}),
          },
          body: JSON.stringify({
            scope: isFiltered ? "filtered" : "all",
            bookIds: isFiltered ? targetBooks.map((b) => b.id) : undefined,
            filterLabel,
            actor: user
              ? { id: user.id, name: user.name, role: user.role, email: user.email }
              : undefined,
          }),
        })
        if (!res.ok) {
          const err = await res.json().catch(() => ({}))
          throw new Error(err.error || "Greška pri generiranju PDF kataloga knjiga.")
        }
        const blob = await res.blob()
        const url = window.URL.createObjectURL(blob)
        const a = document.createElement("a")
        a.href = url
        a.download = buildLibraryExportFileName("pdf", isFiltered)
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
        window.URL.revokeObjectURL(url)
        toast.success(`Preuzet službeni PDF katalog (${targetBooks.length} knjiga).`)
      }
    } catch (e: any) {
      toast.error(e?.message || "Greška pri izvozu knjiga.")
    } finally {
      setExportingFormat(null)
    }
  }

  // Sync selected book/journal with live data
  const liveBook = selectedBook ? books.find(b => b.id === selectedBook.id) ?? selectedBook : null
  const liveJournal = selectedJournal ? journals.find(j => j.id === selectedJournal.id) ?? selectedJournal : null

  return (
    <main className="flex-1 min-w-0 overflow-auto">
      {/* Header */}
            <DesktopHeaderNav activeItem="library" showBar />
      <header className="border-b border-border bg-background/95 backdrop-blur md:sticky md:top-0 md:z-10">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 md:flex-nowrap md:px-8 md:py-4">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Pretraži po naslovu, autoru, ISBN, broju..."
              className="border-border bg-card pl-10" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1) }} />
          </div>
          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            {search && (
              <Button variant="ghost" size="sm" onClick={() => { setSearch(""); setPage(1) }} className="gap-1.5 text-muted-foreground">
                <X className="h-3.5 w-3.5" /> Očisti
              </Button>
            )}
            {activeTab === "books" && books.length > 0 && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={exportingFormat !== null}
                    className="gap-2 bg-card border-border hover:border-[#CEA369] font-semibold"
                    title="Izvoz knjiga u Excel (.xlsx), CSV ili službeni A4 PDF katalog"
                  >
                    {exportingFormat !== null ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#CEA369]" />
                    ) : (
                      <Download className="h-4 w-4 text-[#CEA369]" />
                    )}
                    <span className="hidden sm:inline">
                      {exportingFormat ? "Izvoz..." : "Izvezi knjige"}
                    </span>
                    <span className="sm:hidden">Izvoz</span>
                    <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                  {hasActiveBookFilter ? (
                    <>
                      <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                        Trenutni prikaz ({filteredBooks.length} knjiga)
                      </DropdownMenuLabel>
                      <DropdownMenuItem
                        disabled={filteredBooks.length === 0}
                        onClick={() => handleExportBooks("xlsx", "filtered")}
                      >
                        <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                        <span>Excel tablica (.xlsx)</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={filteredBooks.length === 0}
                        onClick={() => handleExportBooks("csv", "filtered")}
                      >
                        <File className="h-4 w-4 text-blue-700" />
                        <span>CSV datoteka (.csv)</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={filteredBooks.length === 0}
                        onClick={() => handleExportBooks("pdf", "filtered")}
                      >
                        <FileText className="h-4 w-4 text-red-700" />
                        <span>PDF katalog (A4)</span>
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                        Cijeli katalog ({books.length} knjiga)
                      </DropdownMenuLabel>
                      <DropdownMenuItem onClick={() => handleExportBooks("xlsx", "all")}>
                        <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                        <span>Sve knjige — Excel (.xlsx)</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleExportBooks("csv", "all")}>
                        <File className="h-4 w-4 text-blue-700" />
                        <span>Sve knjige — CSV (.csv)</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleExportBooks("pdf", "all")}>
                        <FileText className="h-4 w-4 text-red-700" />
                        <span>Sve knjige — PDF katalog (A4)</span>
                      </DropdownMenuItem>
                    </>
                  ) : (
                    <>
                      <DropdownMenuLabel className="text-[11px] uppercase tracking-wider text-muted-foreground">
                        Izvoz kataloga ({books.length} knjiga)
                      </DropdownMenuLabel>
                      <DropdownMenuItem onClick={() => handleExportBooks("xlsx", "all")}>
                        <FileSpreadsheet className="h-4 w-4 text-emerald-700" />
                        <span>Excel tablica (.xlsx)</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleExportBooks("csv", "all")}>
                        <File className="h-4 w-4 text-blue-700" />
                        <span>CSV datoteka (.csv)</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => handleExportBooks("pdf", "all")}>
                        <FileText className="h-4 w-4 text-red-700" />
                        <span>PDF katalog (A4)</span>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            {canEdit && activeTab === "books" && books.length > 0 && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setShowBatchEnrich(true)}
                className="gap-1.5 border-[#CEA369] bg-card text-[#1B2B36] hover:bg-amber-50 font-semibold"
                title="Odaberi više knjiga i dopuni podatke te naslovnice jednim potezom putem AI"
              >
                <Sparkles className="h-4 w-4 text-[#D97706]" />
                <span className="hidden sm:inline">
                  {selectedBookIds.length > 0
                    ? `Skupna AI dopuna (${selectedBookIds.length})`
                    : "Skupna AI dopuna"}
                </span>
                <span className="sm:hidden">
                  AI ({selectedBookIds.length > 0 ? selectedBookIds.length : "skupno"})
                </span>
              </Button>
            )}
            {canEdit && activeTab === "books" && (
              <Button
                type="button"
                variant="outline"
                disabled={syncingAiBooks}
                onClick={handleSyncAiBooks}
                className="gap-1.5 border-emerald-300 bg-card text-emerald-900 hover:bg-emerald-50 font-semibold"
                title="Upiši nove digitalne knjige iz AI baze i poveži postojeće fizičke knjige"
              >
                {syncingAiBooks ? (
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-700" />
                ) : (
                  <RefreshCw className="h-4 w-4 text-emerald-700" />
                )}
                <span className="hidden lg:inline">Sinkroniziraj AI bazu</span>
                <span className="lg:hidden">Sinkr. AI</span>
              </Button>
            )}
            {canEdit && (
              <Button className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
                onClick={() => (activeTab === "journals" ? setShowAddJournal(true) : setShowAddBook(true))}>
                <Plus className="h-4 w-4" /> {activeTab === "journals" ? "Novi časopis" : "Nova knjiga"}
              </Button>
            )}
          </div>
        </div>
      </header>

      <div className="p-4 md:p-8">
        {/* Title + stats */}
        <div className="mb-6 flex flex-col gap-4 md:mb-8 md:flex-row md:items-start md:justify-between">
          <div>
            <h2 className="font-serif text-2xl font-bold md:text-4xl">Knjižnica društva</h2>
            <p className="mt-2 text-muted-foreground">Katalog knjiga i periodike u vlasništvu društva.</p>
          </div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-8">
            {[
              { value: books.length, label: "Knjiga" },
              { value: digitalCount, label: "Digitalno" },
              { value: books.filter(b => b.is_scanned === 1).length, label: "Skenirano" },
              { value: books.filter(b => b.is_digitized === 1).length, label: "Digitalizirano" },
              { value: books.filter(b => b.is_digital_only === 1).length, label: "Samo digitalno" },
              { value: books.filter(b => b.in_ai_index === 1).length, label: "U AI bazi" },
              { value: loanedCount, label: "Posuđeno" },
              { value: missingCount, label: "Nije u fondu" },
            ].map(s => (
              <div key={s.label} className="rounded-lg border border-border bg-card p-3.5 text-center">
                <p className={`text-xl sm:text-2xl font-bold ${
                  s.label === "Nije u fondu" && s.value > 0
                    ? "text-red-600"
                    : s.label === "Digitalno"
                    ? "text-sky-800"
                    : s.label === "U AI bazi"
                    ? "text-emerald-700"
                    : s.label === "Samo digitalno"
                    ? "text-sky-700"
                    : "text-accent"
                }`}>{s.value}</p>
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{s.label}</p>
              </div>
            ))}
          </div>
        </div>

        {/* Tabs */}
        <div className="mb-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <SectionTabsBar
            variant="page"
            className="mb-0"
            value={activeTab}
            onValueChange={id => {
              setActiveTab(id as any)
              setPage(1)
              setSearch("")
            }}
            ariaLabel="Sekcije knjižnice"
            tabs={[
              { id: "books", label: "Knjige", icon: BookOpen, count: books.length },
              { id: "digital", label: "Digitalna knjižnica", shortLabel: "Digitalno", icon: Sparkles, count: digitalCount },
              { id: "journals", label: "Časopisi", icon: Newspaper, count: journals.length },
              { id: "external", label: "Knjižnice i ustanove", shortLabel: "Ustanove", icon: Landmark },
            ]}
          />
          {activeTab === "books" && (
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <button onClick={() => { setLoanedOnly(v => !v); setPage(1) }}
                className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs sm:text-sm transition-colors ${loanedOnly ? "border-accent bg-accent/10 text-accent" : "border-border text-muted-foreground hover:border-accent/30"}`}>
                <ArrowLeftRight className="h-3.5 w-3.5" />
                {loanedOnly ? "Dostupno za posudbu" : "Filtriraj posuđene"}
              </button>
              <div className="flex flex-wrap rounded-lg border border-border bg-card p-1 gap-0.5">
                {[
                  { id: 'all', label: 'Sva prava' },
                  { id: 'digital', label: 'Digitalno', icon: Cloud },
                  { id: 'with', label: 'S pravima', icon: Check },
                  { id: 'scanned', label: 'Skenirano', icon: ScanLine },
                  { id: 'digitized', label: 'Digitalizirano', icon: HardDrive },
                  { id: 'digital_only', label: 'Samo digitalne', icon: Cloud },
                  { id: 'in_ai', label: 'U AI bazi', icon: Sparkles },
                  { id: 'missing', label: 'Nije u fondu', icon: AlertTriangle }
                ].map(f => (
                  <button key={f.id} onClick={() => { setRightsFilter(f.id as any); setPage(1) }}
                    className={`flex items-center gap-1.5 rounded px-2.5 sm:px-3 py-1 text-xs font-medium transition-all ${rightsFilter === f.id ? "bg-accent text-accent-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>
                    {f.icon && <f.icon className="h-3 w-3" />}
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="flex rounded-lg border border-border bg-card p-1 gap-0.5" title="Način prikaza knjiga">
                <button
                  type="button"
                  onClick={() => setBooksViewMode("cards")}
                  className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-all ${
                    booksViewMode === "cards"
                      ? "bg-[#1B2B36] text-[#F2EFE9] shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  title="Kartični prikaz s većim naslovnicama"
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Kartice</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBooksViewMode("table")}
                  className={`flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-all ${
                    booksViewMode === "table"
                      ? "bg-[#1B2B36] text-[#F2EFE9] shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                  title="Tablični prikaz"
                >
                  <List className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Tablica</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ── BOOKS ── */}
        {activeTab === "books" && (
          <>
            {isLoadingBooks ? (
              <div className="flex flex-col items-center justify-center py-24">
                <Loader2 className="mb-4 h-8 w-8 animate-spin text-muted-foreground" />
                <p className="text-sm text-muted-foreground">Učitavanje kataloga ({books.length} knjiga)…</p>
              </div>
            ) : (
              <>
                {/* Traka za skupni odabir knjiga (AI dopuna) */}
                {canEdit && filteredBooks.length > 0 && (
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#CEA369]/40 bg-[#FBF9F6] px-3.5 py-2.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      {selectedBookIds.length > 0 ? (
                        <span className="font-semibold text-[#1B2B36]">
                          Odabrano: <span className="text-[#D97706]">{selectedBookIds.length}</span> knjiga
                        </span>
                      ) : (
                        <span className="text-muted-foreground">
                          Označite knjige za skupnu AI dopunu podataka i naslovnica:
                        </span>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-xs bg-white"
                        onClick={() => {
                          const pageIds = pagedBooks.map(b => b.id)
                          setSelectedBookIds(prev => Array.from(new Set([...prev, ...pageIds])).slice(0, 15))
                        }}
                      >
                        Odaberi sve na stranici
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 px-2.5 text-xs bg-white"
                        onClick={() => {
                          const noCoverIds = filteredBooks.filter(b => !b.cover_url).slice(0, 15).map(b => b.id)
                          if (noCoverIds.length === 0) {
                            toast.info("Sve knjige u ovom filtru već imaju naslovnicu.")
                            return
                          }
                          setSelectedBookIds(noCoverIds)
                        }}
                      >
                        Odaberi bez naslovnice (do 15)
                      </Button>
                      {selectedBookIds.length > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          className="h-7 px-2 text-xs text-muted-foreground"
                          onClick={() => setSelectedBookIds([])}
                        >
                          Poništi odabir
                        </Button>
                      )}
                    </div>

                    {selectedBookIds.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setShowBatchEnrich(true)}
                        className="h-8 gap-1.5 rounded-full bg-[#1B2B36] text-[#F2EFE9] border border-[#CEA369] hover:bg-[#1B2B36]/90 px-3.5 text-xs font-semibold"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[#CEA369]" />
                        AI dopuni odabrane ({Math.min(selectedBookIds.length, 15)})
                      </Button>
                    )}
                  </div>
                )}

                {/* Kartični prikaz s većim naslovnicama (zadano) */}
                {booksViewMode === "cards" && (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {pagedBooks.length === 0 ? (
                      <div className="col-span-full rounded-xl border border-border py-16 text-center text-muted-foreground">
                        <BookOpen className="mx-auto mb-2 h-8 w-8 opacity-30" />
                        <p className="text-sm">Nema rezultata</p>
                      </div>
                    ) : pagedBooks.map(book => {
                      const isSelected = selectedBookIds.includes(book.id)
                      const isMissing = book.missing_from_collection === 1
                      const imgCount = (book.attachments || []).filter(a => a.fileType === 'image').length
                      const docCount = (book.attachments || []).filter(a => a.fileType !== 'image').length

                      return (
                        <div
                          key={`card-${book.id}`}
                          onClick={() => setSelectedBook(book)}
                          className={`group relative rounded-2xl border p-3.5 sm:p-4 shadow-2xs transition-all cursor-pointer flex gap-3.5 sm:gap-4 ${
                            isMissing
                              ? "border-red-200 bg-red-50/40 hover:border-red-300 hover:bg-red-50/70"
                              : isSelected
                              ? "border-[#CEA369] bg-amber-50/35 ring-1 ring-[#CEA369]/60"
                              : "border-border bg-card hover:border-[#CEA369]/80 hover:shadow-md"
                          }`}
                        >
                          {canEdit && (
                            <div
                              onClick={e => e.stopPropagation()}
                              className="absolute top-2.5 left-2.5 z-10"
                            >
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => toggleBookSelection(book.id)}
                                title="Označi knjigu za skupnu AI dopunu"
                                className="h-4 w-4 rounded border-slate-300 bg-white/95 accent-[#1B2B36] shadow-xs cursor-pointer"
                              />
                            </div>
                          )}

                          {/* Velika naslovnica knjige */}
                          <div className="relative shrink-0">
                            {book.cover_url ? (
                              <div className="relative h-36 w-24 sm:h-40 sm:w-28 overflow-hidden rounded-xl border border-border bg-white shadow-sm">
                                <img
                                  src={book.cover_url}
                                  alt={book.naslov}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                                />
                                <button
                                  type="button"
                                  onClick={e => {
                                    e.stopPropagation()
                                    setCoverLightbox({ url: book.cover_url!, name: book.naslov })
                                  }}
                                  title="Povećaj naslovnicu"
                                  className="absolute bottom-1.5 right-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity hover:bg-black"
                                >
                                  <ZoomIn className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="relative flex h-36 w-24 sm:h-40 sm:w-28 flex-col items-center justify-center rounded-xl border border-[#CEA369]/45 bg-[#1B2B36] text-[#CEA369] shadow-sm overflow-hidden px-2 text-center">
                                <div className="absolute inset-y-0 left-0 w-1.5 bg-[#CEA369]/80" />
                                <BookOpen className="h-7 w-7 opacity-85" />
                                <span className="mt-1.5 text-[10px] font-mono text-[#F2EFE9]/80">
                                  #{book.broj ?? "—"}
                                </span>
                                <span className="mt-0.5 text-[9px] text-[#F2EFE9]/50">
                                  Bez naslovnice
                                </span>
                              </div>
                            )}
                          </div>

                          {/* Detalji knjige */}
                          <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-[11px] font-mono font-semibold text-muted-foreground">
                                    #{book.broj ?? "—"}
                                  </span>
                                  {book.is_digital === 1 && (
                                    <span
                                      className="inline-flex items-center gap-0.5 rounded-full border border-sky-300 bg-sky-100/80 px-1.5 py-0.2 text-[9px] font-bold text-sky-900"
                                      title="Digitalno izdanje u Digitalnoj knjižnici"
                                    >
                                      <Cloud className="h-2.5 w-2.5" />
                                      Digitalno
                                    </span>
                                  )}
                                  {book.is_digital_only === 1 && (
                                    <span
                                      className="inline-flex items-center gap-0.5 rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.2 text-[9px] font-bold text-sky-800"
                                      title="Knjiga postoji samo u digitalnom obliku"
                                    >
                                      <Cloud className="h-2.5 w-2.5" />
                                      Samo digitalno
                                    </span>
                                  )}
                                  {book.in_ai_index === 1 && (
                                    <span
                                      className="inline-flex items-center gap-0.5 rounded-full border border-emerald-300 bg-emerald-50 px-1.5 py-0.2 text-[9px] font-bold text-emerald-800"
                                      title="Digitalizirano i uvršteno u AI Knjižnicu"
                                    >
                                      <Sparkles className="h-2.5 w-2.5 text-emerald-700" />
                                      U AI
                                    </span>
                                  )}
                                  {Array.isArray(book.ai_enriched_fields) && book.ai_enriched_fields.length > 0 && (
                                    <span
                                      className="inline-flex items-center gap-0.5 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.2 text-[9px] font-bold text-amber-900"
                                      title={`AI dopunio ${book.ai_enriched_fields.length} polja`}
                                    >
                                      <Sparkles className="h-2.5 w-2.5 text-[#D97706]" />
                                      AI
                                    </span>
                                  )}
                                  {book.source_url?.trim() && (
                                    <span title={`Web izvor: ${book.source_url}`} className="text-blue-600">
                                      <Globe className="h-3 w-3" />
                                    </span>
                                  )}
                                </div>
                                {book.loan_member_name ? (
                                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 shrink-0">
                                    <ArrowLeftRight className="h-2.5 w-2.5" /> {book.loan_member_name.split(" ")[0]}
                                  </span>
                                ) : isMissing ? (
                                  <span
                                    className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-800 shrink-0"
                                    title={book.missing_location_note || "Knjige više nema u fondu Društva"}
                                  >
                                    <AlertTriangle className="h-2.5 w-2.5" /> Nije u fondu
                                  </span>
                                ) : book.is_digital_only === 1 ? (
                                  <span className="rounded-full bg-sky-50 border border-sky-200 px-2 py-0.5 text-[10px] font-medium text-sky-800 shrink-0">
                                    Digitalno izdanje
                                  </span>
                                ) : (
                                  <span className="rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-medium text-emerald-700 shrink-0">
                                    Dostupno
                                  </span>
                                )}
                              </div>

                              <div className="flex items-start justify-between gap-1.5">
                                <h3 className="font-serif text-sm sm:text-base font-bold text-[#1B2B36] leading-snug line-clamp-2 flex-1">
                                  {book.naslov}
                                </h3>
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={e => {
                                      e.stopPropagation()
                                      setQuickEditTitleBook(book)
                                      setQuickTitleValue(book.naslov)
                                    }}
                                    title="Brzo ispravi naslov knjige"
                                    className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-transparent text-muted-foreground/75 hover:border-[#CEA369] hover:bg-amber-50 hover:text-[#1B2B36] transition-colors"
                                  >
                                    <Edit3 className="h-3 w-3" />
                                  </button>
                                )}
                              </div>
                              {book.autor && (
                                <p className="text-xs font-medium text-muted-foreground truncate">
                                  {book.autor}
                                </p>
                              )}
                              {(book.izdavac || book.godina) && (
                                <p className="text-[11px] text-muted-foreground/85 truncate">
                                  {[book.izdavac, book.godina].filter(Boolean).join(" · ")}
                                </p>
                              )}
                              {book.isbn && (
                                <p className="text-[10px] font-mono text-muted-foreground/75 truncate">
                                  ISBN: {book.isbn}
                                </p>
                              )}
                              {isMissing && book.missing_location_note?.trim() && (
                                <p className="text-[11px] text-red-800 line-clamp-1 font-medium">
                                  Gdje je: {book.missing_location_note}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-2">
                              <div className="flex items-center gap-1">
                                <span title={book.rights_contacted === 1 ? `Kontaktiran: ${book.rights_contact_date || '?'}` : "Nije kontaktiran"}
                                  className={`flex h-5 w-5 items-center justify-center rounded border ${book.rights_contacted === 1 ? "border-blue-200 bg-blue-50 text-blue-600" : "border-slate-100 bg-slate-50 text-slate-300"}`}>
                                  <Mail className="h-3 w-3" />
                                </span>
                                <span title={book.rights_responded === 1 ? `Odgovoreno: ${book.rights_response_date || '?'}` : "Nema odgovora"}
                                  className={`flex h-5 w-5 items-center justify-center rounded border ${book.rights_responded === 1 ? "border-purple-200 bg-purple-50 text-purple-600" : "border-slate-100 bg-slate-50 text-slate-300"}`}>
                                  <MessageSquare className="h-3 w-3" />
                                </span>
                                <span title={book.rights_consent === 1 ? "Dopuštena posudba" : "Nema dozvole"}
                                  className={`flex h-5 w-5 items-center justify-center rounded border ${book.rights_consent === 1 ? "border-green-200 bg-green-50 text-green-600" : "border-red-50 bg-red-50/50 text-red-200"}`}>
                                  {book.rights_consent === 1 ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
                                </span>
                                <span title={book.is_scanned === 1 ? "Skenirano" : "Nije skenirano"}
                                  className={`flex h-5 w-5 items-center justify-center rounded border ${book.is_scanned === 1 ? "border-orange-200 bg-orange-50 text-orange-600" : "border-slate-100 bg-slate-50 text-slate-300"}`}>
                                  <ScanLine className="h-3 w-3" />
                                </span>
                                <span title={book.is_digitized === 1 ? "Digitalizirano" : "Nije digitalizirano"}
                                  className={`flex h-5 w-5 items-center justify-center rounded border ${book.is_digitized === 1 ? "border-teal-200 bg-teal-50 text-teal-600" : "border-slate-100 bg-slate-50 text-slate-300"}`}>
                                  <HardDrive className="h-3 w-3" />
                                </span>
                              </div>
                              {(imgCount > 0 || docCount > 0) && (
                                <div className="flex items-center gap-1.5">
                                  {imgCount > 0 && (
                                    <span className="flex items-center gap-0.5 text-[9px] font-bold text-blue-600 bg-blue-50 border border-blue-100 px-1 rounded">
                                      <Image className="h-2.5 w-2.5" /> {imgCount}
                                    </span>
                                  )}
                                  {docCount > 0 && (
                                    <span className="flex items-center gap-0.5 text-[9px] font-bold text-amber-600 bg-amber-50 border border-amber-100 px-1 rounded">
                                      <Paperclip className="h-2.5 w-2.5" /> {docCount}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Tablični prikaz knjiga (sekundarni prikaz sa sličicama naslovnica) */}
                {booksViewMode === "table" && (
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border bg-muted/50 text-left">
                          {canEdit && (
                            <th className="px-3 py-3 w-9">
                              <input
                                type="checkbox"
                                checked={pagedBooks.length > 0 && pagedBooks.every(b => selectedBookIds.includes(b.id))}
                                onChange={e => {
                                  const pageIds = pagedBooks.map(b => b.id)
                                  if (e.target.checked) {
                                    setSelectedBookIds(prev => Array.from(new Set([...prev, ...pageIds])).slice(0, 15))
                                  } else {
                                    setSelectedBookIds(prev => prev.filter(id => !pageIds.includes(id)))
                                  }
                                }}
                                title="Odaberi stranicu za skupnu AI dopunu"
                                className="h-4 w-4 accent-[#1B2B36]"
                              />
                            </th>
                          )}
                          <th className="px-4 py-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground w-12">Br.</th>
                          <th className="px-4 py-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Naslov</th>
                          <th className="hidden px-4 py-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground md:table-cell">Autor(i)</th>
                          <th className="hidden px-4 py-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:table-cell">Izdavač</th>
                          <th className="px-4 py-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground w-40 text-center">Status / Prava</th>
                          <th className="px-4 py-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground w-24">Posudba</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {pagedBooks.length === 0 ? (
                          <tr><td colSpan={canEdit ? 7 : 6} className="py-16 text-center text-muted-foreground">
                            <BookOpen className="mx-auto mb-2 h-8 w-8 opacity-30" />
                            <p>Nema rezultata</p>
                          </td></tr>
                        ) : pagedBooks.map(book => (
                          <tr
                            key={book.id}
                            onClick={() => setSelectedBook(book)}
                            className={`cursor-pointer transition-colors ${
                              book.missing_from_collection === 1
                                ? "bg-red-50/40 hover:bg-red-50/70"
                                : "hover:bg-secondary/30"
                            }`}
                          >
                            {canEdit && (
                              <td className="px-3 py-3" onClick={e => e.stopPropagation()}>
                                <input
                                  type="checkbox"
                                  checked={selectedBookIds.includes(book.id)}
                                  onChange={() => toggleBookSelection(book.id)}
                                  className="h-4 w-4 accent-[#1B2B36]"
                                />
                              </td>
                            )}
                            <td className="px-4 py-3 text-xs font-mono text-muted-foreground">{book.broj ?? "—"}</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-between gap-2.5">
                                <div className="flex items-center gap-3 min-w-0">
                                  {book.cover_url ? (
                                    <img
                                      src={book.cover_url}
                                      alt={book.naslov}
                                      referrerPolicy="no-referrer"
                                      onClick={e => {
                                        e.stopPropagation()
                                        setCoverLightbox({ url: book.cover_url!, name: book.naslov })
                                      }}
                                      className="h-16 w-11 rounded border border-border object-cover shrink-0 bg-white shadow-2xs hover:ring-2 hover:ring-[#CEA369]"
                                      title="Klikni za povećanje naslovnice"
                                    />
                                  ) : (
                                    <div className="h-16 w-11 rounded border border-[#CEA369]/40 bg-[#1B2B36] text-[#CEA369] flex items-center justify-center shrink-0">
                                      <BookOpen className="h-4 w-4" />
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <p className="font-medium text-foreground line-clamp-1 flex items-center gap-1.5">
                                      <span className="truncate">{book.naslov}</span>
                                      {canEdit && (
                                        <button
                                          type="button"
                                          onClick={e => {
                                            e.stopPropagation()
                                            setQuickEditTitleBook(book)
                                            setQuickTitleValue(book.naslov)
                                          }}
                                          title="Brzo ispravi naslov knjige"
                                          className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-amber-50 hover:text-[#1B2B36]"
                                        >
                                          <Edit3 className="h-3 w-3" />
                                        </button>
                                      )}
                                      {book.is_digital === 1 && (
                                        <span
                                          className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-sky-300 bg-sky-100/80 px-1.5 py-0.2 text-[9px] font-bold text-sky-900"
                                          title="Digitalno izdanje u Digitalnoj knjižnici"
                                        >
                                          Digitalno
                                        </span>
                                      )}
                                      {book.is_digital_only === 1 && (
                                        <span
                                          className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.2 text-[9px] font-bold text-sky-800"
                                          title="Samo digitalno izdanje"
                                        >
                                          Samo digitalno
                                        </span>
                                      )}
                                      {book.in_ai_index === 1 && (
                                        <span
                                          className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-emerald-300 bg-emerald-50 px-1.5 py-0.2 text-[9px] font-bold text-emerald-800"
                                          title="Digitalizirano i uvršteno u AI Knjižnicu"
                                        >
                                          U AI
                                        </span>
                                      )}
                                      {Array.isArray(book.ai_enriched_fields) && book.ai_enriched_fields.length > 0 && (
                                        <span
                                          className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.2 text-[9px] font-bold text-amber-900"
                                          title={`Sadrži podatke koje je dopunio AI (${book.ai_enriched_fields.length})`}
                                        >
                                          AI
                                        </span>
                                      )}
                                      {book.source_url?.trim() && (
                                        <span title={`Web izvor: ${book.source_url}`} className="text-blue-600 shrink-0">
                                          <Globe className="h-3 w-3" />
                                        </span>
                                      )}
                                    </p>
                                    {book.isbn && <p className="text-xs text-muted-foreground/70">ISBN: {book.isbn}</p>}
                                    {book.missing_from_collection === 1 && book.missing_location_note?.trim() && (
                                      <p className="text-[11px] text-red-800/90 mt-0.5 line-clamp-1">
                                        Gdje je: {book.missing_location_note}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {(book.attachments || []).length > 0 && (
                                  <div className="flex items-center gap-2 pr-2 shrink-0">
                                    {(book.attachments || []).filter(a => a.fileType === 'image').length > 0 && (
                                      <span className="flex items-center gap-1 text-[9px] font-bold text-blue-600 bg-blue-50 border border-blue-100 px-1 rounded" title="Slike">
                                        <Image className="h-2.5 w-2.5" /> {(book.attachments || []).filter(a => a.fileType === 'image').length}
                                      </span>
                                    )}
                                    {(book.attachments || []).filter(a => a.fileType !== 'image').length > 0 && (
                                      <span className="flex items-center gap-1 text-[9px] font-bold text-amber-600 bg-amber-50 border border-amber-100 px-1 rounded" title="Dokumenti">
                                        <Paperclip className="h-2.5 w-2.5" /> {(book.attachments || []).filter(a => a.fileType !== 'image').length}
                                      </span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </td>
                            <td className="hidden px-4 py-3 text-muted-foreground md:table-cell">{book.autor ?? "—"}</td>
                            <td className="hidden px-4 py-3 text-muted-foreground lg:table-cell">{book.izdavac ?? "—"}</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-center gap-2">
                                <div title={book.rights_contacted === 1 ? `Kontaktiran: ${book.rights_contact_date || '?'}` : "Nije kontaktiran"}
                                  className={`flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${book.rights_contacted === 1 ? "border-blue-200 bg-blue-50 text-blue-600" : "border-slate-100 bg-slate-50 text-slate-300"}`}>
                                  <Mail className="h-3.5 w-3.5" />
                                </div>
                                <div title={book.rights_responded === 1 ? `Odgovoreno: ${book.rights_response_date || '?'}` : "Nema odgovora"}
                                  className={`flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${book.rights_responded === 1 ? "border-purple-200 bg-purple-50 text-purple-600" : "border-slate-100 bg-slate-50 text-slate-300"}`}>
                                  <MessageSquare className="h-3.5 w-3.5" />
                                </div>
                                <div title={book.rights_consent === 1 ? "Dopuštena posudba" : "Nema dozvole"}
                                  className={`flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${book.rights_consent === 1 ? "border-green-200 bg-green-50 text-green-600" : "border-red-50 bg-red-50/50 text-red-200"}`}>
                                  {book.rights_consent === 1 ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
                                </div>
                                <div title={book.is_scanned === 1 ? "Skenirano" : "Nije skenirano"}
                                  className={`flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${book.is_scanned === 1 ? "border-orange-200 bg-orange-50 text-orange-600" : "border-slate-100 bg-slate-50 text-slate-300"}`}>
                                  <ScanLine className="h-3.5 w-3.5" />
                                </div>
                                <div title={book.is_digitized === 1 ? "Digitalizirano" : "Nije digitalizirano"}
                                  className={`flex h-6 w-6 items-center justify-center rounded-md border transition-colors ${book.is_digitized === 1 ? "border-teal-200 bg-teal-50 text-teal-600" : "border-slate-100 bg-slate-50 text-slate-300"}`}>
                                  <HardDrive className="h-3.5 w-3.5" />
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-3">
                              {book.loan_member_name ? (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-700">
                                  <ArrowLeftRight className="h-2.5 w-2.5" /> {book.loan_member_name.split(" ")[0]}
                                </span>
                              ) : book.missing_from_collection === 1 ? (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-800 whitespace-nowrap"
                                  title={book.missing_location_note || "Knjige više nema u fondu Društva"}
                                >
                                  <AlertTriangle className="h-2.5 w-2.5" /> Nije u fondu
                                </span>
                              ) : book.is_digital_only === 1 ? (
                                <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800 whitespace-nowrap">
                                  Samo digitalno
                                </span>
                              ) : (
                                <span className="text-[10px] text-green-600">Dostupno</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* Pagination books */}
                {totalBookPages > 1 && (
                  <div className="mt-6 flex items-center justify-between">
                    <p className="text-sm text-muted-foreground">
                      <span className="font-medium">{(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredBooks.length)}</span> od <span className="font-medium">{filteredBooks.length}</span>
                    </p>
                    <div className="flex items-center gap-1">
                      <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="rounded p-2 hover:bg-secondary disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
                      {Array.from({ length: Math.min(totalBookPages, 7) }, (_, i) => {
                        const p = i + Math.max(1, Math.min(page - 3, totalBookPages - 6))
                        return <button key={p} onClick={() => setPage(p)} className={`h-8 w-8 rounded text-sm ${page === p ? "bg-primary text-primary-foreground font-medium" : "hover:bg-secondary"}`}>{p}</button>
                      })}
                      <button disabled={page === totalBookPages} onClick={() => setPage(p => p + 1)} className="rounded p-2 hover:bg-secondary disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ── DIGITAL LIBRARY & AI SEARCH ── */}
        {activeTab === "digital" && (
          <DigitalLibraryAiSearch
            books={books}
            preselectedDocName={preselectedDigitalDoc}
            onOpenBook={(book) => setSelectedBook(book)}
            onOpenCover={(info) => setCoverLightbox(info)}
          />
        )}

        {/* ── JOURNALS ── */}
        {activeTab === "journals" && (
          <>
            {isLoadingJournals ? (
              <div className="flex flex-col items-center justify-center py-24">
                <Loader2 className="mb-4 h-8 w-8 animate-spin text-muted-foreground" />
                <p className="text-sm text-muted-foreground">Učitavanje časopisa…</p>
              </div>
            ) : (
              <>
                {/* Mobilne kartice časopisa */}
                <div className="md:hidden space-y-2.5">
                  {pagedJournals.length === 0 ? (
                    <div className="rounded-xl border border-border py-12 text-center text-muted-foreground">
                      <Newspaper className="mx-auto mb-2 h-8 w-8 opacity-30" />
                      <p className="text-sm">Nema rezultata</p>
                    </div>
                  ) : pagedJournals.map(journal => (
                    <div
                      key={`mj-${journal.id}`}
                      onClick={() => setSelectedJournal(journal)}
                      className="rounded-xl border border-border bg-card p-3.5 shadow-2xs active:bg-secondary/40 cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
                            <span>#{journal.broj ?? "—"}</span>
                            {journal.issn && <span>· ISSN: {journal.issn}</span>}
                          </div>
                          <p className="font-semibold text-sm text-foreground leading-snug">{journal.naslov}</p>
                        </div>
                      </div>
                      {(journal.svesci || journal.izdavac) && (
                        <p className="text-xs text-muted-foreground line-clamp-2">
                          {[journal.svesci, journal.izdavac].filter(Boolean).join(" · ")}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {/* Desktop tablica časopisa */}
                <div className="hidden md:block overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border bg-muted/50 text-left">
                        <th className="px-4 py-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground w-12">Br.</th>
                        <th className="px-4 py-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Naslov</th>
                        <th className="hidden px-4 py-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground md:table-cell">Svesci / Godišta</th>
                        <th className="hidden px-4 py-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground md:table-cell">Područje</th>
                        <th className="hidden px-4 py-3 text-[10px] font-medium uppercase tracking-wider text-muted-foreground lg:table-cell">Izdavač</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {pagedJournals.length === 0 ? (
                        <tr><td colSpan={5} className="py-16 text-center text-muted-foreground">
                          <Newspaper className="mx-auto mb-2 h-8 w-8 opacity-30" />
                          <p>Nema rezultata</p>
                        </td></tr>
                      ) : pagedJournals.map(journal => (
                        <tr key={journal.id} onClick={() => setSelectedJournal(journal)}
                          className="cursor-pointer transition-colors hover:bg-secondary/30">
                          <td className="px-4 py-3 text-xs font-mono text-muted-foreground">{journal.broj ?? "—"}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-between gap-2">
                              <div>
                                <p className="font-medium text-foreground line-clamp-1">{journal.naslov}</p>
                                {journal.issn && <p className="text-xs text-muted-foreground/70">ISSN: {journal.issn}</p>}
                              </div>

                              {/* Attachments Indicators */}
                              {(journal.attachments || []).length > 0 && (
                                <div className="flex items-center gap-2 pr-2">
                                  {(journal.attachments || []).filter(a => a.fileType === 'image').length > 0 && (
                                    <span className="flex items-center gap-1 text-[9px] font-bold text-blue-600 bg-blue-50 border border-blue-100 px-1 rounded" title="Slike">
                                      <Image className="h-2.5 w-2.5" /> {(journal.attachments || []).filter(a => a.fileType === 'image').length}
                                    </span>
                                  )}
                                  {(journal.attachments || []).filter(a => a.fileType !== 'image').length > 0 && (
                                    <span className="flex items-center gap-1 text-[9px] font-bold text-amber-600 bg-amber-50 border border-amber-100 px-1 rounded" title="Dokumenti">
                                      <Paperclip className="h-2.5 w-2.5" /> {(journal.attachments || []).filter(a => a.fileType !== 'image').length}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="hidden px-4 py-3 text-muted-foreground md:table-cell">{journal.svesci ?? "—"}</td>
                          <td className="hidden px-4 py-3 text-muted-foreground md:table-cell">{journal.podrucje ?? "—"}</td>
                          <td className="hidden px-4 py-3 text-muted-foreground lg:table-cell">{journal.izdavac ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Pagination journals */}
                {totalJournalPages > 1 && (
                  <div className="mt-6 flex items-center justify-between">
                    <p className="text-sm text-muted-foreground">
                      <span className="font-medium">{(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, filteredJournals.length)}</span> od <span className="font-medium">{filteredJournals.length}</span>
                    </p>
                    <div className="flex items-center gap-1">
                      <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="rounded p-2 hover:bg-secondary disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
                      {Array.from({ length: Math.min(totalJournalPages, 7) }, (_, i) => {
                        const p = i + Math.max(1, Math.min(page - 3, totalJournalPages - 6))
                        return <button key={p} onClick={() => setPage(p)} className={`h-8 w-8 rounded text-sm ${page === p ? "bg-primary text-primary-foreground font-medium" : "hover:bg-secondary"}`}>{p}</button>
                      })}
                      <button disabled={page === totalJournalPages} onClick={() => setPage(p => p + 1)} className="rounded p-2 hover:bg-secondary disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* ── EXTERNAL LIBRARIES ── */}
        {activeTab === "external" && (
          <div className="-mx-4 -my-4 md:-mx-8 md:-my-8">
            <ExternalLibrariesContent search={search} onSelect={setSelectedExternalLib} />
          </div>
        )}
      </div>

      {/* Dialogs */}
      {coverLightbox && (
        <CoverLightbox
          url={coverLightbox.url}
          name={coverLightbox.name}
          subtitle={coverLightbox.subtitle}
          onClose={() => setCoverLightbox(null)}
        />
      )}
      {quickEditTitleBook && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm"
            onClick={() => {
              if (!savingQuickTitle) setQuickEditTitleBook(null)
            }}
          />
          <div className="fixed left-1/2 top-1/2 z-50 w-[94vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-background shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-border bg-card px-5 py-4">
              <div>
                <h2 className="font-serif text-lg font-bold text-[#1B2B36]">Ispravi naslov knjige</h2>
                {quickEditTitleBook.broj && (
                  <p className="text-xs font-mono text-muted-foreground">Knjiga #{quickEditTitleBook.broj}</p>
                )}
              </div>
              <button
                type="button"
                disabled={savingQuickTitle}
                onClick={() => setQuickEditTitleBook(null)}
                aria-label="Zatvori prozor"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-2">
              <label className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Naslov knjige *
              </label>
              <input
                autoFocus
                value={quickTitleValue}
                onChange={e => setQuickTitleValue(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Escape" && !savingQuickTitle) {
                    setQuickEditTitleBook(null)
                  }
                }}
                placeholder="Unesite ispravan naslov knjige..."
                className="w-full rounded-lg border border-border bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#CEA369]"
              />
            </div>
            <ModalActionFooter
              right={
                <>
                  <CloseActionButton
                    label="Odustani"
                    disabled={savingQuickTitle}
                    onClick={() => setQuickEditTitleBook(null)}
                  />
                  <SaveActionButton
                    label="Spremi naslov"
                    loading={savingQuickTitle}
                    disabled={savingQuickTitle || !quickTitleValue.trim()}
                    onClick={async () => {
                      const trimmed = quickTitleValue.trim()
                      if (!trimmed) {
                        toast.error("Naslov knjige ne može biti prazan.")
                        return
                      }
                      setSavingQuickTitle(true)
                      const existingAi = Array.isArray(quickEditTitleBook.ai_enriched_fields)
                        ? quickEditTitleBook.ai_enriched_fields
                        : []
                      const nextAi = existingAi.filter(f => f !== "naslov")
                      const ok = await updateBook(quickEditTitleBook.id, {
                        naslov: trimmed,
                        ...(nextAi.length !== existingAi.length ? { ai_enriched_fields: nextAi } : {}),
                      })
                      setSavingQuickTitle(false)
                      if (ok) {
                        toast.success("Naslov knjige je ažuriran.")
                        setQuickEditTitleBook(null)
                      } else {
                        toast.error("Spremanje naslova nije uspjelo.")
                      }
                    }}
                  />
                </>
              }
            />
          </div>
        </>
      )}
      {showBatchEnrich && (
        <BatchLibraryEnrichDialog
          books={batchTargetBooks}
          onClose={() => setShowBatchEnrich(false)}
          onCompleted={() => setSelectedBookIds([])}
        />
      )}
      {liveBook && (
        <BookDetailDialog
          book={liveBook}
          onClose={() => setSelectedBook(null)}
          onSearchDigitalBook={(docName) => {
            setPreselectedDigitalDoc(docName)
            setActiveTab("digital")
          }}
        />
      )}
      {liveJournal && <JournalDetailDialog journal={liveJournal} onClose={() => setSelectedJournal(null)} />}
      {showAddBook && <AddBookDialog onClose={() => setShowAddBook(false)} />}
      {showAddJournal && <AddJournalDialog onClose={() => setShowAddJournal(false)} />}
      {selectedExternalLib && (
        <LibraryContactLogsDialog library={selectedExternalLib} onClose={() => setSelectedExternalLib(null)} />
      )}
    </main>
  )
}
