"use client"

import { useRef, useState } from "react"
import { toast } from "sonner"
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Globe,
  Loader2,
  Sparkles,
  Square,
  Trash2,
  X,
  AlertTriangle,
  ZoomIn,
} from "lucide-react"
import { Book, useLibrary } from "@/contexts/library-context"
import { CoverLightbox } from "./library-cover-lightbox"
import { useAuth } from "@/contexts/auth-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  CloseActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"

interface EnrichProposalField {
  field: string
  label: string
  currentValue: string
  proposedValue: string
  isMissing: boolean
}

interface CoverCandidateOption {
  url: string
  source: string
  previewDataUrl?: string
  title?: string
}

interface BatchBookItem {
  book: Book
  customTitle: string
  customSourceUrl: string
}

interface MatchCriterion {
  field: string
  label: string
  catalogValue: string
  onlineValue: string
  matchType: "exact" | "partial" | "source_url"
}

interface MatchDiscrepancy {
  field: string
  label: string
  catalogValue: string
  onlineValue: string
  note?: string
}

interface BatchBookReview {
  book: Book
  customTitle: string
  customSourceUrl: string
  status: "ok" | "empty" | "error"
  errorMessage?: string
  found: boolean
  matchConfidence: string
  sourceSummary: string
  resultSourceUrl: string
  matchReasoning: string
  matchedCriteria: MatchCriterion[]
  discrepancies: MatchDiscrepancy[]
  proposals: EnrichProposalField[]
  coverProposal: {
    proposedUrl: string
    previewDataUrl?: string
    source?: string
    currentUrl: string
    isMissing: boolean
  } | null
  coverCandidates: CoverCandidateOption[]
  includeBook: boolean
  selectedFields: Record<string, boolean>
  acceptCover: boolean
  selectedCoverUrl: string
}

export function BatchLibraryEnrichDialog({
  books,
  onClose,
  onCompleted,
}: {
  books: Book[]
  onClose: () => void
  onCompleted?: (updatedCount: number) => void
}) {
  const { updateBook } = useLibrary()
  const { user } = useAuth()
  const { addLog } = useActivityLog()

  const initialItems: BatchBookItem[] = books.slice(0, 15).map((b) => ({
    book: b,
    customTitle: String(b.naslov || "").trim(),
    customSourceUrl: String(b.source_url || "").trim(),
  }))

  const [phase, setPhase] = useState<"prepare" | "running" | "review">("prepare")
  const [items, setItems] = useState<BatchBookItem[]>(initialItems)
  const [onlyMissing, setOnlyMissing] = useState(true)
  const [includeCoverIfMissing, setIncludeCoverIfMissing] = useState(true)

  const [progressIndex, setProgressIndex] = useState(0)
  const [currentTitle, setCurrentTitle] = useState("")
  const [activeModel, setActiveModel] = useState<string | null>(null)
  const [reviews, setReviews] = useState<BatchBookReview[]>([])
  const [saving, setSaving] = useState(false)
  const [quotaStopped, setQuotaStopped] = useState(false)
  const [previewCover, setPreviewCover] = useState<{
    url: string
    name: string
    subtitle?: string
  } | null>(null)

  const cancelRef = useRef(false)

  const truncatedCount = Math.max(0, books.length - 15)

  function removePrepareItem(bookId: number) {
    setItems((prev) => prev.filter((it) => it.book.id !== bookId))
  }

  function updatePrepareTitle(bookId: number, value: string) {
    setItems((prev) =>
      prev.map((it) => (it.book.id === bookId ? { ...it, customTitle: value } : it))
    )
  }

  function updatePrepareUrl(bookId: number, value: string) {
    setItems((prev) =>
      prev.map((it) => (it.book.id === bookId ? { ...it, customSourceUrl: value } : it))
    )
  }

  async function handleStartEnrich() {
    if (items.length === 0) {
      toast.warning("Dodajte barem jednu knjigu za skupnu dopunu.")
      return
    }
    cancelRef.current = false
    setQuotaStopped(false)
    setReviews([])
    setProgressIndex(0)
    setActiveModel(null)
    setPhase("running")

    const collected: BatchBookReview[] = []

    for (let i = 0; i < items.length; i++) {
      if (cancelRef.current) break
      const item = items[i]
      const effectiveTitle = item.customTitle.trim() || item.book.naslov
      const effectiveBook: Book = { ...item.book, naslov: effectiveTitle }
      setProgressIndex(i + 1)
      setCurrentTitle(effectiveTitle)

      try {
        const res = await fetch("/api/ai/library-assist", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "enrich_online",
            bookId: item.book.id,
            book: effectiveBook,
            sourceUrl: item.customSourceUrl.trim() || undefined,
          }),
        })
        const data = await res.json().catch(() => ({}))
        const modelFromResp = String(data?.usedModel || data?.model || "").trim()
        if (modelFromResp) setActiveModel(modelFromResp)

        if (res.status === 429) {
          setQuotaStopped(true)
          toast.error(
            data?.error ||
              "Dosegnuta je dnevna Gemini kvota. Prikazujem dosad prikupljene prijedloge."
          )
          collected.push({
            book: item.book,
            customTitle: effectiveTitle,
            customSourceUrl: item.customSourceUrl.trim(),
            status: "error",
            errorMessage: data?.error || "Dosegnuta kvota (HTTP 429).",
            found: false,
            matchConfidence: "none",
            sourceSummary: "",
            resultSourceUrl: item.customSourceUrl.trim(),
            matchReasoning: "",
            matchedCriteria: [],
            discrepancies: [],
            proposals: [],
            coverProposal: null,
            coverCandidates: [],
            includeBook: false,
            selectedFields: {},
            acceptCover: false,
            selectedCoverUrl: "",
          })
          break
        }

        if (!res.ok) {
          collected.push({
            book: item.book,
            customTitle: effectiveTitle,
            customSourceUrl: item.customSourceUrl.trim(),
            status: "error",
            errorMessage: data?.error || `Greška (${res.status})`,
            found: false,
            matchConfidence: "none",
            sourceSummary: "",
            resultSourceUrl: item.customSourceUrl.trim(),
            matchReasoning: "",
            matchedCriteria: [],
            discrepancies: [],
            proposals: [],
            coverProposal: null,
            coverCandidates: [],
            includeBook: false,
            selectedFields: {},
            acceptCover: false,
            selectedCoverUrl: "",
          })
          continue
        }

        const rawProposals: EnrichProposalField[] = Array.isArray(data.proposals)
          ? data.proposals
          : []
        const proposals = onlyMissing
          ? rawProposals.filter((p) => p.isMissing)
          : rawProposals

        const coverProp = data.coverProposal || null
        const coverCands: CoverCandidateOption[] = Array.isArray(data.coverCandidates)
          ? data.coverCandidates
          : []

        const selectedFields: Record<string, boolean> = {}
        for (const p of proposals) {
          selectedFields[p.field] = Boolean(p.isMissing)
        }

        const wantCoverDefault = Boolean(
          coverProp && (coverProp.isMissing || !includeCoverIfMissing)
        )
        const hasAnySuggestion = proposals.length > 0 || Boolean(coverProp)
        const hasTitleEdit = effectiveTitle !== String(item.book.naslov || "").trim()
        const hasSourceUrlUpdate = Boolean(
          item.customSourceUrl.trim() &&
            item.customSourceUrl.trim() !== String(item.book.source_url || "").trim()
        )

        collected.push({
          book: item.book,
          customTitle: effectiveTitle,
          customSourceUrl: item.customSourceUrl.trim(),
          status: data.found && (hasAnySuggestion || hasSourceUrlUpdate || hasTitleEdit) ? "ok" : "empty",
          found: Boolean(data.found),
          matchConfidence: String(data.matchConfidence || "none"),
          sourceSummary: String(data.sourceSummary || ""),
          resultSourceUrl: String(data.sourceUrl || item.customSourceUrl.trim() || ""),
          matchReasoning: String(data.matchReasoning || ""),
          matchedCriteria: Array.isArray(data.matchedCriteria) ? data.matchedCriteria : [],
          discrepancies: Array.isArray(data.discrepancies) ? data.discrepancies : [],
          proposals,
          coverProposal: coverProp,
          coverCandidates: coverCands,
          includeBook: Boolean(
            (data.found && hasAnySuggestion) || hasSourceUrlUpdate || hasTitleEdit
          ),
          selectedFields,
          acceptCover: wantCoverDefault,
          selectedCoverUrl: String(coverProp?.proposedUrl || ""),
        })
      } catch {
        collected.push({
          book: item.book,
          customTitle: effectiveTitle,
          customSourceUrl: item.customSourceUrl.trim(),
          status: "error",
          errorMessage: "Mrežna greška pri komunikaciji sa poslužiteljem.",
          found: false,
          matchConfidence: "none",
          sourceSummary: "",
          resultSourceUrl: item.customSourceUrl.trim(),
          matchReasoning: "",
          matchedCriteria: [],
          discrepancies: [],
          proposals: [],
          coverProposal: null,
          coverCandidates: [],
          includeBook: false,
          selectedFields: {},
          acceptCover: false,
          selectedCoverUrl: "",
        })
      }
    }

    setReviews(collected)
    setPhase("review")
  }

  function updateReview(
    bookId: number,
    updater: (r: BatchBookReview) => BatchBookReview
  ) {
    setReviews((prev) =>
      prev.map((r) => (r.book.id === bookId ? updater(r) : r))
    )
  }

  const readyToSaveCount = reviews.filter((r) => {
    if (!r.includeBook) return false
    const anyField = r.proposals.some((p) => r.selectedFields[p.field])
    const anyCover = Boolean(r.acceptCover && (r.selectedCoverUrl || r.coverProposal?.proposedUrl))
    const hasTitleEdit = Boolean(r.customTitle && r.customTitle !== String(r.book.naslov || "").trim())
    const newSourceUrl = Boolean(
      (r.customSourceUrl && r.customSourceUrl !== String(r.book.source_url || "").trim()) ||
        (r.resultSourceUrl && !String(r.book.source_url || "").trim())
    )
    return anyField || anyCover || newSourceUrl || hasTitleEdit
  }).length

  async function handleSaveApproved() {
    const targets = reviews.filter((r) => r.includeBook)
    if (targets.length === 0) {
      toast.warning("Nema označenih knjiga za spremanje.")
      return
    }

    setSaving(true)
    let savedCount = 0
    let coverErrors = 0

    try {
      for (const rev of targets) {
        const chosenProposals = rev.proposals.filter((p) => rev.selectedFields[p.field])
        const targetCoverUrl =
          rev.selectedCoverUrl || rev.coverProposal?.proposedUrl || ""
        const wantCover = Boolean(rev.acceptCover && targetCoverUrl)

        const hasTitleEdit = Boolean(
          rev.customTitle && rev.customTitle !== String(rev.book.naslov || "").trim()
        )
        const newSourceUrl = rev.customSourceUrl
          ? rev.customSourceUrl !== String(rev.book.source_url || "").trim()
            ? rev.customSourceUrl
            : ""
          : !String(rev.book.source_url || "").trim() && rev.resultSourceUrl
          ? rev.resultSourceUrl
          : ""

        if (chosenProposals.length === 0 && !wantCover && !newSourceUrl && !hasTitleEdit) {
          continue
        }

        const existingAiFields = Array.isArray(rev.book.ai_enriched_fields)
          ? rev.book.ai_enriched_fields
          : []
        const aiSet = new Set<string>(existingAiFields)
        const updates: Partial<Book> = {}

        if (hasTitleEdit) {
          updates.naslov = rev.customTitle
          aiSet.delete("naslov")
        }

        for (const prop of chosenProposals) {
          if (prop.field === "stranice") {
            const parsedNum = parseInt(prop.proposedValue, 10)
            if (Number.isFinite(parsedNum) && parsedNum > 0) {
              updates.stranice = parsedNum
              aiSet.add("stranice")
            }
          } else {
            ;(updates as any)[prop.field] = prop.proposedValue
            aiSet.add(prop.field)
          }
        }

        if (wantCover && targetCoverUrl) {
          try {
            const coverRes = await fetch("/api/ai/library-assist", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                action: "download_cover",
                bookId: rev.book.id,
                imageUrl: targetCoverUrl,
              }),
            })
            const coverData = await coverRes.json().catch(() => ({}))
            if (coverRes.ok && coverData.url) {
              updates.cover_url = coverData.url
              aiSet.add("cover_url")
            } else {
              coverErrors++
            }
          } catch {
            coverErrors++
          }
        }

        if (newSourceUrl) {
          updates.source_url = newSourceUrl
        }

        if (Object.keys(updates).length === 0) continue

        if (chosenProposals.length > 0 || updates.cover_url) {
          updates.ai_enriched_fields = Array.from(aiSet)
          updates.ai_enriched_at = new Date().toISOString()
          updates.ai_enriched_source =
            rev.sourceSummary || "Skupna online AI provjera"
        }

        await updateBook(rev.book.id, updates)
        savedCount++
      }

      if (savedCount > 0 && user) {
        addLog({
          userId: user.id.toString(),
          userName: user.name,
          userRole: user.role,
          action: "Skupna AI dopuna knjižnice",
          details: `Korisnik ${user.name} je skupno dopunio podatke/naslovnice za ${savedCount} knjiga.`,
        })
      }

      if (savedCount === 0) {
        toast.warning("Nijedna promjena nije imala odabranih polja ili naslovnica.")
        return
      }

      if (coverErrors > 0) {
        toast.warning(
          `Spremljeno ${savedCount} knjiga, ali za ${coverErrors} knjigu slika naslovnice se nije mogla preuzeti.`
        )
      } else {
        toast.success(
          `Uspješno spremljena AI dopuna za ${savedCount} ${
            savedCount === 1 ? "knjigu" : savedCount < 5 ? "knjige" : "knjiga"
          }.`
        )
      }

      onCompleted?.(savedCount)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {previewCover && (
        <CoverLightbox
          url={previewCover.url}
          name={previewCover.name}
          subtitle={previewCover.subtitle}
          onClose={() => setPreviewCover(null)}
        />
      )}
      <div
        className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm"
        onClick={() => {
          if (phase !== "running" && !saving) onClose()
        }}
      />
      <div className="fixed left-1/2 top-1/2 z-50 w-[96vw] max-w-4xl max-h-[90vh] flex flex-col -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-background shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border bg-card px-5 py-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-serif text-lg sm:text-xl font-bold text-[#1B2B36] flex items-center gap-2">
              <Sparkles className="h-5 w-5 text-[#D97706] shrink-0" />
              Skupna online AI dopuna knjiga
            </h2>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              {phase === "prepare" &&
                "Pregledajte odabrane knjige, po želji upišite web stranicu izvora za pojedinu knjigu i pokrenite AI provjeru."}
              {phase === "running" &&
                "Sekvencijalna provjera knjiga u tijeku. Svaki prijedlog ćete pregledati prije spremanja."}
              {phase === "review" &&
                "Pregledajte i potvrdite predložene podatke i naslovnice. Sva AI polja ostat će označena oznakom ✨ AI radi kontrole."}
            </p>
          </div>
          <button
            type="button"
            disabled={phase === "running" || saving}
            onClick={onClose}
            aria-label="Zatvori prozor"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {phase === "prepare" && (
            <>
              {truncatedCount > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-[#D97706]" />
                  Skupna obrada ograničena je na najviše 15 knjiga odjednom radi stabilnosti i Gemini kvote (prikazano prvih 15 od {books.length}).
                </div>
              )}

              <div className="rounded-xl border border-[#CEA369]/60 bg-[#FBF9F6] p-3.5 flex flex-wrap items-center gap-4">
                <label className="flex items-center gap-2 text-xs font-medium text-[#1B2B36] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyMissing}
                    onChange={(e) => setOnlyMissing(e.target.checked)}
                    className="h-4 w-4 accent-emerald-700"
                  />
                  Dopuni samo polja koja nedostaju (preporučeno)
                </label>
                <label className="flex items-center gap-2 text-xs font-medium text-[#1B2B36] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeCoverIfMissing}
                    onChange={(e) => setIncludeCoverIfMissing(e.target.checked)}
                    className="h-4 w-4 accent-emerald-700"
                  />
                  Preuzmi naslovnicu samo ako nedostaje
                </label>
              </div>

              {items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
                  Nema preostalih knjiga na popisu za obradu.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {items.map((item) => (
                    <div
                      key={item.book.id}
                      className="rounded-xl border border-border bg-card p-3 flex flex-col sm:flex-row sm:items-center gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {item.book.cover_url ? (
                          <img
                            src={item.book.cover_url}
                            alt={item.book.naslov}
                            referrerPolicy="no-referrer"
                            className="h-14 w-10 rounded border border-border object-cover shrink-0 bg-white"
                          />
                        ) : (
                          <div className="h-14 w-10 rounded border border-[#CEA369]/50 bg-[#1B2B36] text-[#CEA369] flex items-center justify-center shrink-0">
                            <BookOpen className="h-4 w-4" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
                            <span>#{item.book.broj ?? "—"}</span>
                            {item.book.isbn && <span>· ISBN: {item.book.isbn}</span>}
                            {!item.book.cover_url && (
                              <Badge variant="outline" className="text-[9px] bg-amber-50 text-amber-800 border-amber-200">
                                Bez naslovnice
                              </Badge>
                            )}
                          </div>
                          <input
                            type="text"
                            value={item.customTitle}
                            onChange={(e) => updatePrepareTitle(item.book.id, e.target.value)}
                            placeholder="Naslov knjige..."
                            title="Možete ispraviti naslov knjige prije pokretanja AI provjere"
                            className="w-full rounded-md border border-border bg-background px-2 py-1 font-semibold text-sm text-foreground focus:outline-none focus:ring-1 focus:ring-[#CEA369]"
                          />
                          <p className="text-xs text-muted-foreground truncate">
                            {item.book.autor || "Autor nije upisan"}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 sm:w-80">
                        <div className="relative flex-1">
                          <Globe className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                          <input
                            type="url"
                            value={item.customSourceUrl}
                            onChange={(e) => updatePrepareUrl(item.book.id, e.target.value)}
                            placeholder="Web stranica izvora (opcionalno)..."
                            className="w-full rounded-lg border border-border bg-background pl-8 pr-2.5 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-accent"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => removePrepareItem(item.book.id)}
                          title="Ukloni s popisa"
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground hover:bg-red-50 hover:text-red-600 hover:border-red-200"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {phase === "running" && (
            <div className="py-10 px-4 flex flex-col items-center justify-center text-center space-y-4">
              <Loader2 className="h-10 w-10 animate-spin text-[#D97706]" />
              <div className="space-y-1">
                <p className="font-serif text-base font-bold text-[#1B2B36]">
                  Obrađujem knjigu {progressIndex} od {items.length}
                </p>
                <p className="text-sm text-muted-foreground max-w-md truncate">
                  „{currentTitle}”
                </p>
                {activeModel && (
                  <p className="text-[11px] font-mono text-muted-foreground">
                    Aktivni model: <span className="font-semibold text-[#1B2B36]">{activeModel}</span>
                  </p>
                )}
              </div>
              <div className="w-full max-w-md h-2.5 rounded-full bg-secondary overflow-hidden">
                <div
                  className="h-full bg-[#1B2B36] transition-all duration-300"
                  style={{
                    width: `${Math.round((progressIndex / Math.max(1, items.length)) * 100)}%`,
                  }}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  cancelRef.current = true
                  toast.info("Zaustavljam nakon trenutne knjige...")
                }}
                className="gap-1.5 rounded-full border-red-300 text-red-700 hover:bg-red-50"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                Zaustavi obradu
              </Button>
            </div>
          )}

          {phase === "review" && (
            <div className="space-y-4">
              {quotaStopped && (
                <div className="rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                  Obrada je prekinuta zbog dosegnute dnevne Gemini kvote. Niže možete pregledati i spremiti dosad pronađene prijedloge.
                </div>
              )}

              {reviews.map((rev) => {
                const coverOptions =
                  rev.coverCandidates.length > 0
                    ? rev.coverCandidates
                    : rev.coverProposal
                    ? [
                        {
                          url: rev.coverProposal.proposedUrl,
                          previewDataUrl: rev.coverProposal.previewDataUrl,
                          source: rev.coverProposal.source || "Online izvor",
                        },
                      ]
                    : []
                const activeCover =
                  coverOptions.find((c) => c.url === rev.selectedCoverUrl) ||
                  coverOptions[0] ||
                  null

                return (
                  <div
                    key={rev.book.id}
                    className={`rounded-xl border p-4 space-y-3 ${
                      rev.includeBook
                        ? "border-[#CEA369] bg-amber-50/25"
                        : "border-border bg-card/70 opacity-85"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-border/70 pb-2.5">
                      <label className="flex items-start gap-2.5 cursor-pointer min-w-0 flex-1">
                        <input
                          type="checkbox"
                          checked={rev.includeBook}
                          onChange={(e) =>
                            updateReview(rev.book.id, (prev) => ({
                              ...prev,
                              includeBook: e.target.checked,
                            }))
                          }
                          className="mt-1 h-4 w-4 accent-emerald-700 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-mono text-muted-foreground">
                              #{rev.book.broj ?? "—"}
                            </span>
                            <span className="font-serif font-bold text-sm text-[#1B2B36]">
                              {rev.book.naslov}
                            </span>
                            {rev.status === "ok" && (
                              <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px]">
                                Pronađeno ({rev.proposals.length} polja
                                {rev.coverProposal ? " + naslovnica" : ""})
                              </Badge>
                            )}
                            {rev.status === "empty" && (
                              <Badge variant="outline" className="text-[10px]">
                                Bez novih prijedloga
                              </Badge>
                            )}
                            {rev.status === "error" && (
                              <Badge className="bg-red-100 text-red-800 border-red-200 text-[10px]">
                                Greška
                              </Badge>
                            )}
                          </div>
                          {rev.sourceSummary && (
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              {rev.sourceSummary}
                            </p>
                          )}
                          {rev.errorMessage && (
                            <p className="text-[11px] text-red-700 mt-0.5">
                              {rev.errorMessage}
                            </p>
                          )}
                        </div>
                      </label>

                      {rev.resultSourceUrl && (
                        <a
                          href={rev.resultSourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline shrink-0"
                        >
                          Izvor <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>

                    {(rev.matchReasoning || rev.matchedCriteria.length > 0 || rev.discrepancies.length > 0) && (
                      <div className="rounded-lg border border-emerald-200/80 bg-white/95 p-2.5 space-y-1.5 text-[11px]">
                        <p className="font-bold text-[#1B2B36] flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                          Po čemu je AI prepoznao ovu knjigu
                        </p>
                        {rev.matchReasoning && (
                          <p className="text-slate-700 leading-relaxed">{rev.matchReasoning}</p>
                        )}
                        {rev.matchedCriteria.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {rev.matchedCriteria.map((mc, idx) => (
                              <span
                                key={`${mc.field}-${idx}`}
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] ${
                                  mc.matchType === "exact"
                                    ? "bg-emerald-50 text-emerald-900 border-emerald-200"
                                    : mc.matchType === "source_url"
                                    ? "bg-amber-50 text-amber-900 border-amber-300"
                                    : "bg-blue-50 text-blue-900 border-blue-200"
                                }`}
                                title={`Katalog: ${mc.catalogValue} | Online: ${mc.onlineValue}`}
                              >
                                <strong className="font-semibold">
                                  {mc.matchType === "exact"
                                    ? "Točno"
                                    : mc.matchType === "source_url"
                                    ? "URL"
                                    : "Djelomično"}
                                  :
                                </strong>{" "}
                                {mc.label} ({mc.catalogValue} ↔ {mc.onlineValue})
                              </span>
                            ))}
                          </div>
                        )}
                        {rev.discrepancies.length > 0 && (
                          <div className="rounded border border-amber-300 bg-amber-50/70 px-2 py-1 text-[10px] text-amber-950">
                            <span className="font-bold">Razlike: </span>
                            {rev.discrepancies
                              .map((d) => `${d.label}: „${d.catalogValue}” ≠ „${d.onlineValue}”`)
                              .join(" · ")}
                          </div>
                        )}
                      </div>
                    )}

                    {rev.coverProposal && activeCover && (() => {
                      const activePreviewSrc = activeCover.previewDataUrl || activeCover.url
                      return (
                        <div className="rounded-lg border border-amber-200 bg-white p-2.5 space-y-2">
                          <div className="flex items-start gap-3">
                            <input
                              type="checkbox"
                              checked={rev.acceptCover}
                              onChange={(e) =>
                                updateReview(rev.book.id, (prev) => ({
                                  ...prev,
                                  acceptCover: e.target.checked,
                                  includeBook: e.target.checked ? true : prev.includeBook,
                                }))
                              }
                              aria-label="Preuzmi naslovnicu knjige"
                              className="mt-1 h-4 w-4 accent-emerald-700 shrink-0 cursor-pointer"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewCover({
                                  url: activePreviewSrc,
                                  name: rev.customTitle || rev.book.naslov,
                                  subtitle: activeCover.source || "AI prijedlog naslovnice",
                                })
                              }
                              title="Povećaj sliku naslovnice u popup prozoru"
                              className="group relative h-28 w-20 rounded-md border border-border overflow-hidden shrink-0 bg-slate-100 shadow-xs hover:ring-2 hover:ring-[#CEA369] cursor-zoom-in"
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
                                onClick={() =>
                                  updateReview(rev.book.id, (prev) => ({
                                    ...prev,
                                    acceptCover: !prev.acceptCover,
                                    includeBook: !prev.acceptCover ? true : prev.includeBook,
                                  }))
                                }
                                className="font-semibold text-[#1B2B36] block cursor-pointer"
                              >
                                Preuzmi naslovnicu knjige
                                {rev.coverProposal.isMissing
                                  ? " (nedostaje)"
                                  : " (zamijeni postojeću)"}
                              </label>
                              {activeCover.source && (
                                <p className="text-[11px] text-amber-800">
                                  Izvor: {activeCover.source}
                                </p>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setPreviewCover({
                                    url: activePreviewSrc,
                                    name: rev.customTitle || rev.book.naslov,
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
                          {coverOptions.length > 1 && (
                            <div className="flex flex-wrap items-center gap-2 pt-1.5 pl-7 border-t border-amber-100">
                              <span className="text-[10px] font-medium text-muted-foreground">
                                Kandidati (klikni za odabir ili povećalo):
                              </span>
                              {coverOptions.map((cand, idx) => {
                                const candSrc = cand.previewDataUrl || cand.url
                                return (
                                  <div key={`${cand.url}-${idx}`} className="relative">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateReview(rev.book.id, (prev) => ({
                                          ...prev,
                                          selectedCoverUrl: cand.url,
                                          acceptCover: true,
                                          includeBook: true,
                                        }))
                                      }
                                      title={`Odaberi (${cand.source})`}
                                      className={`h-14 w-10 overflow-hidden rounded border-2 bg-slate-100 ${
                                        activeCover.url === cand.url
                                          ? "border-[#1B2B36] ring-2 ring-[#CEA369]"
                                          : "border-border opacity-75 hover:opacity-100"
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
                                        setPreviewCover({
                                          url: candSrc,
                                          name: rev.customTitle || rev.book.naslov,
                                          subtitle: cand.source,
                                        })
                                      }}
                                      title="Povećaj ovog kandidata"
                                      className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#1B2B36] text-white border border-white shadow-xs hover:bg-[#D97706]"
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

                    {rev.proposals.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {rev.proposals.map((prop) => (
                          <label
                            key={prop.field}
                            className="flex items-start gap-2 rounded-lg border border-border bg-white p-2 cursor-pointer text-xs hover:bg-slate-50"
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(rev.selectedFields[prop.field])}
                              onChange={(e) =>
                                updateReview(rev.book.id, (prev) => ({
                                  ...prev,
                                  includeBook: e.target.checked ? true : prev.includeBook,
                                  selectedFields: {
                                    ...prev.selectedFields,
                                    [prop.field]: e.target.checked,
                                  },
                                }))
                              }
                              className="mt-0.5 h-3.5 w-3.5 accent-emerald-700 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <span className="font-bold text-[#1B2B36]">{prop.label}: </span>
                              {prop.currentValue && (
                                <span className="text-muted-foreground line-through mr-1">
                                  {prop.currentValue}
                                </span>
                              )}
                              <span className="text-emerald-900 font-medium break-words">
                                {prop.proposedValue}
                              </span>
                            </div>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <ModalActionFooter
          className="shrink-0"
          left={
            phase === "prepare" ? (
              <span className="text-xs font-medium text-muted-foreground">
                Odabrano za provjeru: <strong className="text-foreground">{items.length}</strong> knjiga
              </span>
            ) : phase === "review" ? (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => setPhase("prepare")}
                  className="rounded-full text-xs"
                >
                  Natrag na popis
                </Button>
                <span className="text-xs text-muted-foreground hidden sm:inline">
                  Spremno za upis: <strong>{readyToSaveCount}</strong>
                </span>
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">
                AI analiza u tijeku...
              </span>
            )
          }
          right={
            phase === "prepare" ? (
              <>
                <CloseActionButton label="Odustani" onClick={onClose} />
                <Button
                  type="button"
                  disabled={items.length === 0}
                  onClick={handleStartEnrich}
                  className="gap-1.5 rounded-full min-h-10 bg-[#1B2B36] text-[#F2EFE9] border-2 border-[#CEA369] hover:bg-[#1B2B36]/90 font-semibold px-4"
                >
                  <Sparkles className="h-4 w-4 text-[#CEA369]" />
                  Pokreni AI dopunu ({items.length})
                </Button>
              </>
            ) : phase === "running" ? (
              <CloseActionButton
                label="Zatvori"
                disabled
                onClick={onClose}
              />
            ) : (
              <>
                <CloseActionButton
                  label="Odustani"
                  disabled={saving}
                  onClick={onClose}
                />
                <SaveActionButton
                  label={`Spremi odobrene dopune (${readyToSaveCount})`}
                  loading={saving}
                  disabled={saving || readyToSaveCount === 0}
                  onClick={handleSaveApproved}
                />
              </>
            )
          }
        />
      </div>
    </>
  )
}
