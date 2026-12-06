"use client"

import * as React from "react"
import Link from "next/link"
import {
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Heart,
  HeartHandshake,
  Mail,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldBan,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react"
import { cn, formatDateDMY, formatDateTimeDMY } from "@/lib/utils"
import { evaluateReminderEligibilityPure } from "@/lib/mailcrawl/followup-rules"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { EmailSendProgressBanner } from "@/components/email-send-progress-banner"
import type { BulkEmailProgressState } from "@/lib/bulk-email-stream"
import type { BulkSendJobState, SentRegistryItem } from "@/lib/mailcrawl/types"
import type { DonationThankYouTarget } from "@/components/donation-thank-you-dialog"

export type SentFilterMode = "all" | "waiting" | "followup" | "bounced" | "opted_out" | "replied" | "donors"

interface DonationsSentPanelProps {
  sentRegistry: SentRegistryItem[]
  sentFilter: string
  onSentFilterChange: (q: string) => void
  statusMode: SentFilterMode
  onStatusModeChange: (m: SentFilterMode) => void
  cooldownDays: number
  maxResends: number
  selectedSentIds: number[]
  onSelectedSentIdsChange: React.Dispatch<React.SetStateAction<number[]>>
  bulkSendJob: BulkSendJobState | null
  bulkSendProgress: BulkEmailProgressState
  cancellingBulkSend: boolean
  onCancelBulkSend: () => void
  followUpGenProgress?: BulkEmailProgressState
  onCancelFollowUpGen?: () => void
  onBatchGenerateFollowUps?: (ids: number[], mode: "ai" | "template") => void
  onOpenSettingsTab?: () => void
  onOpenBulkResend: (ids: number[]) => void
  onOpenDirectDonor: () => void
  scanningBounces: boolean
  onScanBounces: () => void
  onOpenHistory: (item: SentRegistryItem) => void
  onOpenDonorDialog: (item: SentRegistryItem) => void
  onOpenThankYou: (target: DonationThankYouTarget) => void
  onOpenResend: (item: SentRegistryItem) => void
  onMarkInvalid: (item: SentRegistryItem) => void
  onUnmarkInvalid: (item: SentRegistryItem) => void
  onOpenEditEmail: (item: SentRegistryItem) => void
  onUpdateDeliveryStatus: (item: SentRegistryItem, nextStatus: "sent" | "replied") => void
  onOptOutItem: (payload: {
    email?: string
    website?: string
    oib?: string
    companyName?: string
    reason?: string
  }) => void
}

function daysSinceIso(iso?: string): number | null {
  if (!iso) return null
  const t = new Date(iso).getTime()
  if (!Number.isFinite(t)) return null
  return Math.max(0, Math.floor((Date.now() - t) / (24 * 60 * 60 * 1000)))
}

export function DonationsSentPanel({
  sentRegistry,
  sentFilter,
  onSentFilterChange,
  statusMode,
  onStatusModeChange,
  cooldownDays,
  maxResends,
  selectedSentIds,
  onSelectedSentIdsChange,
  bulkSendJob,
  bulkSendProgress,
  cancellingBulkSend,
  onCancelBulkSend,
  followUpGenProgress,
  onCancelFollowUpGen,
  onBatchGenerateFollowUps,
  onOpenSettingsTab,
  onOpenBulkResend,
  onOpenDirectDonor,
  scanningBounces,
  onScanBounces,
  onOpenHistory,
  onOpenDonorDialog,
  onOpenThankYou,
  onOpenResend,
  onMarkInvalid,
  onUnmarkInvalid,
  onOpenEditEmail,
  onUpdateDeliveryStatus,
  onOptOutItem,
}: DonationsSentPanelProps) {
  const [expandedId, setExpandedId] = React.useState<number | null>(null)
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(25)

  const counts = React.useMemo(() => {
    let waiting = 0
    let followup = 0
    let bounced = 0
    let optedOut = 0
    let replied = 0
    let donors = 0

    for (const s of sentRegistry) {
      const elig = evaluateReminderEligibilityPure(s, {
        resend_cooldown_days: String(cooldownDays),
        resend_max_count: String(maxResends),
      })
      const isDonor = elig.blockCode === "donor"
      const isBounced = elig.blockCode === "bounced"
      const isOptedOut = elig.blockCode === "opted_out"
      const isReplied = s.delivery_status === "replied"

      if (isDonor) {
        donors++
      } else if (isBounced) {
        bounced++
      } else if (isOptedOut) {
        optedOut++
      } else {
        waiting++
        if (isReplied) replied++
        if (elig.eligible) {
          followup++
        }
      }
    }
    return { all: sentRegistry.length, waiting, followup, bounced, optedOut, replied, donors }
  }, [sentRegistry, cooldownDays, maxResends])

  const filtered = React.useMemo(() => {
    return sentRegistry.filter((s) => {
      const elig = evaluateReminderEligibilityPure(s, {
        resend_cooldown_days: String(cooldownDays),
        resend_max_count: String(maxResends),
      })
      const isDonor = elig.blockCode === "donor"
      const isBounced = elig.blockCode === "bounced"
      const isOptedOut = elig.blockCode === "opted_out"
      const isReplied = s.delivery_status === "replied"
      const canFollowUp = elig.eligible

      if (statusMode === "waiting" && (isDonor || isBounced || isOptedOut)) return false
      if (statusMode === "followup" && !canFollowUp) return false
      if (statusMode === "bounced" && !isBounced) return false
      if (statusMode === "opted_out" && !isOptedOut) return false
      if (statusMode === "replied" && !isReplied) return false
      if (statusMode === "donors" && !isDonor) return false

      if (sentFilter.trim()) {
        const term = sentFilter.trim().toLowerCase()
        const hay = `${s.company_name || ""} ${s.email_norm || ""} ${s.recipient_email || ""} ${s.oib || ""} ${s.subject || ""} ${s.contact_person || ""}`.toLowerCase()
        if (!hay.includes(term)) return false
      }
      return true
    })
  }, [sentRegistry, statusMode, sentFilter, cooldownDays, maxResends])

  React.useEffect(() => {
    setPage(1)
  }, [statusMode, sentFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const paginated = React.useMemo(() => {
    const start = (safePage - 1) * pageSize
    return filtered.slice(start, start + pageSize)
  }, [filtered, safePage, pageSize])

  const filterChips: Array<{ id: SentFilterMode; label: string; count: number; tone?: string }> = [
    { id: "all", label: "Svi zapisi", count: counts.all },
    { id: "waiting", label: "Čekaju odgovor", count: counts.waiting },
    { id: "followup", label: "Spremni za podsjetnik", count: counts.followup, tone: "amber" },
    { id: "replied", label: "Odgovorili", count: counts.replied, tone: "blue" },
    { id: "bounced", label: "Bounce / Neispravni", count: counts.bounced, tone: "rose" },
    { id: "opted_out", label: "Odjavljeni", count: counts.optedOut, tone: "rose" },
    { id: "donors", label: "Uplatili", count: counts.donors, tone: "emerald" },
  ]

  return (
    <div className="space-y-4">
      {bulkSendJob?.mode === "resend" && (
        <EmailSendProgressBanner
          progress={bulkSendProgress}
          onCancel={bulkSendJob?.running ? onCancelBulkSend : undefined}
          cancelling={cancellingBulkSend}
        />
      )}

      {followUpGenProgress && (followUpGenProgress.active || followUpGenProgress.status !== "idle") && (
        <EmailSendProgressBanner
          mode="prepare"
          progress={followUpGenProgress}
          onCancel={followUpGenProgress.active ? onCancelFollowUpGen : undefined}
        />
      )}

      <div className="rounded-xl border bg-card p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 border-b pb-3">
          <div>
            <h3 className="font-serif font-bold text-base text-[#1E3A5F] flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Poslani donacijski mailovi & sustav osobnih podsjetnika
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Vremenska crta slanja, otkrivanje bounce adresa, priprema AI ljudskih podsjetnika za ne-donatore i pregled prije slanja.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {selectedSentIds.length > 0 && onBatchGenerateFollowUps && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={Boolean(followUpGenProgress?.active) || Boolean(bulkSendJob?.running)}
                  className="h-9 text-xs border-[#D97706] bg-[#FEFCE8] text-[#7C2D12] hover:bg-amber-100"
                  onClick={() => onBatchGenerateFollowUps(selectedSentIds, "ai")}
                  title="Priprema osobne AI nacrte podsjetnika (6× po pozivu) BEZ slanja e-maila"
                >
                  <Sparkles className="h-3.5 w-3.5 mr-1.5 text-[#D97706]" />
                  AI pripremi podsjetnike ({selectedSentIds.length})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={Boolean(followUpGenProgress?.active) || Boolean(bulkSendJob?.running)}
                  className="h-9 text-xs"
                  onClick={() => onBatchGenerateFollowUps(selectedSentIds, "template")}
                  title="Brzo priprema nacrte podsjetnika predloškom BEZ slanja e-maila"
                >
                  Predložak ({selectedSentIds.length})
                </Button>
              </>
            )}
            {selectedSentIds.length > 0 && (
              <Button
                size="sm"
                disabled={Boolean(bulkSendJob?.running)}
                className="h-9 text-xs bg-[#1E3A5F] hover:bg-[#1E3A5F]/90 text-white border border-[#D97706]"
                onClick={() => onOpenBulkResend(selectedSentIds)}
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
                Pošalji podsjetnik ({selectedSentIds.length})
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-9 text-xs"
              disabled={scanningBounces}
              onClick={onScanBounces}
              title="Automatski pronađi obavijesti o neisporuci (bounce) u Gmail sandučiću"
            >
              <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${scanningBounces ? "animate-spin" : ""}`} />
              {scanningBounces ? "Skeniram Gmail..." : "Skeniraj Gmail za bounce"}
            </Button>
            <Button
              size="sm"
              className="bg-rose-600 hover:bg-rose-700 text-white h-9 text-xs"
              onClick={onOpenDirectDonor}
            >
              <Heart className="h-3.5 w-3.5 mr-1.5 fill-current" />
              + Ručni upis donatora
            </Button>
            <div className="relative w-60">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Pretraži poslane..."
                className="pl-8 text-xs h-9"
                value={sentFilter}
                onChange={(e) => onSentFilterChange(e.target.value)}
              />
            </div>
          </div>
        </div>

        {/* Aktivna pravila podsjetnika sažetak */}
        <div className="rounded-lg border border-[#CEA369]/40 bg-[#FBF9F6] px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-700">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-bold text-[#1E3A5F]">Pravila podsjetnika:</span>
            <span>✓ Samo ne-donatori</span>
            <span>· Hlađenje: <strong>{cooldownDays} dana</strong></span>
            <span>· Maks. podsjetnika: <strong>{maxResends}</strong></span>
            <span>· Automatsko preskakanje: Odgovorili / Bounce / Odjavljeni / Ne kontaktirati</span>
          </div>
          {onOpenSettingsTab && (
            <button
              type="button"
              onClick={onOpenSettingsTab}
              className="text-[#1E3A5F] font-semibold hover:underline shrink-0"
            >
              Uredi pravila ↗
            </button>
          )}
        </div>

        {/* Status filter pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {filterChips.map((c) => {
            const active = statusMode === c.id
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => onStatusModeChange(c.id)}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-all",
                  active
                    ? "bg-[#1E3A5F] text-white border-[#CEA369] shadow-xs font-semibold"
                    : "bg-[#FBF9F6] text-foreground border-border hover:bg-muted/60"
                )}
              >
                <span>{c.label}</span>
                <span
                  className={cn(
                    "px-1.5 py-0.2 rounded-full text-[10px] font-bold",
                    active ? "bg-[#CEA369] text-[#1E3A5F]" : "bg-muted text-muted-foreground"
                  )}
                >
                  {c.count}
                </span>
              </button>
            )
          })}
          {counts.followup > 0 && statusMode === "followup" && (
            <Button
              size="sm"
              variant="outline"
              className="h-7 text-[11px] ml-auto border-[#D97706] text-[#7C2D12]"
              onClick={() => {
                const eligibleIds = filtered
                  .filter((s) => s.id && s.status !== "donor" && s.is_invalid_email !== 1)
                  .map((s) => Number(s.id))
                onSelectedSentIdsChange(eligibleIds)
              }}
            >
              Označi sve spremne za podsjetnik ({filtered.length})
            </Button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/50 border-b text-muted-foreground font-medium">
              <tr>
                <th className="py-2.5 px-3 w-10">
                  <Checkbox
                    aria-label="Odaberi sve aktivne na stranici"
                    checked={
                      paginated.some(
                        (s) =>
                          !(s.status === "donor" || Boolean(s.donated_amount)) &&
                          s.is_invalid_email !== 1 &&
                          s.delivery_status !== "opted_out" &&
                          s.id
                      ) &&
                      paginated
                        .filter(
                          (s) =>
                            !(s.status === "donor" || Boolean(s.donated_amount)) &&
                            s.is_invalid_email !== 1 &&
                            s.delivery_status !== "opted_out" &&
                            s.id
                        )
                        .every((s) => selectedSentIds.includes(Number(s.id)))
                    }
                    onCheckedChange={(checked) => {
                      const eligiblePageIds = paginated
                        .filter(
                          (s) =>
                            !(s.status === "donor" || Boolean(s.donated_amount)) &&
                            s.is_invalid_email !== 1 &&
                            s.delivery_status !== "opted_out" &&
                            s.id
                        )
                        .map((s) => Number(s.id))
                      if (checked) {
                        onSelectedSentIdsChange((prev) => Array.from(new Set([...prev, ...eligiblePageIds])))
                      } else {
                        const pageSet = new Set(eligiblePageIds)
                        onSelectedSentIdsChange((prev) => prev.filter((id) => !pageSet.has(id)))
                      }
                    }}
                  />
                </th>
                <th className="py-2.5 px-4">Subjekt & OIB</th>
                <th className="py-2.5 px-4">Kontakt & E-mail</th>
                <th className="py-2.5 px-4">Status isporuke & Slanja</th>
                <th className="py-2.5 px-4">Status uplate</th>
                <th className="py-2.5 px-4 text-right">Akcije</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-muted-foreground">
                    Nema poslanih zapisa koji odgovaraju odabranom filtru.
                  </td>
                </tr>
              ) : (
                paginated.map((s) => {
                  const isDonor = s.status === "donor" || Boolean(s.donated_amount)
                  const sendCount = s.send_count || 1
                  const isInvalid = s.is_invalid_email === 1 || s.delivery_status === "bounced"
                  const isOptedOut = s.delivery_status === "opted_out"
                  const isReplied = s.delivery_status === "replied"
                  const sentIdNum = Number(s.id || 0)
                  const elig = evaluateReminderEligibilityPure(s, {
                    resend_cooldown_days: String(cooldownDays),
                    resend_max_count: String(maxResends),
                  })
                  const canBulkResend = sentIdNum > 0 && !elig.isHardBlocked
                  const isChecked = canBulkResend && selectedSentIds.includes(sentIdNum)
                  const daysAgo = elig.daysSinceLastSend ?? daysSinceIso(s.last_sent_at_iso || s.sent_at_iso)
                  const readyForFollowUp = elig.eligible
                  const isExpanded = expandedId === sentIdNum

                  return (
                    <React.Fragment key={s.id}>
                      <tr
                        className={cn(
                          "transition-colors",
                          isInvalid || isOptedOut
                            ? "bg-rose-50/60 dark:bg-rose-950/20 border-l-4 border-l-rose-500"
                            : isChecked
                            ? "bg-primary/5"
                            : "hover:bg-muted/30"
                        )}
                      >
                        <td className="py-3 px-3">
                          <Checkbox
                            aria-label={`Odaberi ${s.company_name}`}
                            disabled={!canBulkResend}
                            checked={isChecked}
                            onCheckedChange={(checked) => {
                              if (!canBulkResend) return
                              if (checked) {
                                onSelectedSentIdsChange((prev) => Array.from(new Set([...prev, sentIdNum])))
                              } else {
                                onSelectedSentIdsChange((prev) => prev.filter((id) => id !== sentIdNum))
                              }
                            }}
                          />
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-foreground flex flex-wrap items-center gap-1.5">
                            <span>{s.company_name}</span>
                            {s.member_id && (
                              <Link
                                href={`/members/${s.member_id}`}
                                className="inline-flex items-center rounded-full border border-[#CEA369] bg-[#FEFCE8] px-2 py-0.5 text-[10px] font-semibold text-[#1E3A5F] hover:bg-amber-100"
                              >
                                Član Društva ↗
                              </Link>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center gap-2">
                            <span>{s.oib ? `OIB: ${s.oib}` : "OIB nije naveden"}</span>
                            <button
                              type="button"
                              onClick={() => setExpandedId(isExpanded ? null : sentIdNum)}
                              className="inline-flex items-center gap-0.5 text-[#1E3A5F] hover:underline font-medium"
                            >
                              {isExpanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                              {isExpanded ? "Sakrij sadržaj" : "Vidi poslani tekst"}
                            </button>
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          {s.contact_person && (
                            <div className="font-medium text-foreground">{s.contact_person}</div>
                          )}
                          <div
                            className={cn(
                              "font-mono text-[11px]",
                              isInvalid ? "text-rose-600 font-semibold line-through" : "text-primary"
                            )}
                          >
                            {s.recipient_email || String(s.email_norm || "").replace(/#don-.*$/, "")}
                          </div>
                          {s.subject && !isInvalid && (
                            <div className="text-[10px] text-muted-foreground truncate max-w-xs mt-0.5" title={s.subject}>
                              {s.subject}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4">
                          <div className="flex flex-col gap-1 items-start">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge
                                variant="outline"
                                className={cn(
                                  "text-[11px] font-semibold",
                                  sendCount > 1 && "bg-purple-500/15 text-purple-700 border-purple-400/40"
                                )}
                              >
                                <Send className="h-3 w-3 mr-1" />
                                {sendCount}x
                              </Badge>
                              {isInvalid && (
                                <Badge className="bg-rose-600 text-white text-[10px]">Bounce</Badge>
                              )}
                              {isOptedOut && (
                                <Badge className="bg-rose-700 text-white text-[10px]">Odjavljen</Badge>
                              )}
                              {isReplied && !isDonor && (
                                <Badge className="bg-sky-600 text-white text-[10px]">Odgovorio (pauzirano)</Badge>
                              )}
                              {readyForFollowUp && (
                                <Badge variant="outline" className="border-emerald-400 bg-emerald-50 text-emerald-800 text-[10px]">
                                  Spreman za {elig.nextStage}. podsjetnik
                                </Badge>
                              )}
                              {!elig.isHardBlocked && !elig.eligible && elig.blockCode === "cooldown" && (
                                <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-800 text-[10px]">
                                  Hlađenje: još {elig.daysUntilEligible} d.
                                </Badge>
                              )}
                              {!elig.isHardBlocked && !elig.eligible && elig.blockCode === "max_resends" && (
                                <Badge variant="outline" className="text-[10px] text-muted-foreground">
                                  Završeno ({maxResends}/{maxResends})
                                </Badge>
                              )}
                              {elig.hasSavedDraft && !isDonor && !isInvalid && !isOptedOut && (
                                <Badge variant="outline" className="border-purple-400/60 bg-purple-50 text-purple-800 text-[10px]">
                                  <Sparkles className="h-2.5 w-2.5 mr-1" />
                                  AI nacrt spreman
                                </Badge>
                              )}
                              <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                                onClick={() => onOpenHistory(s)}
                              >
                                <Clock className="h-3 w-3 mr-1" />
                                Povijest
                              </Button>
                            </div>
                            <span className="text-[10px] text-muted-foreground">
                              Zadnje: {formatDateTimeDMY(s.last_sent_at_iso || s.sent_at)}
                              {daysAgo !== null ? ` (prije ${daysAgo} d.)` : ""}
                            </span>
                          </div>
                        </td>

                        <td className="py-3 px-4">
                          {isDonor ? (
                            <div className="flex flex-col gap-1 items-start">
                              <div className="flex items-center gap-1.5">
                                <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white font-medium border-0">
                                  <HeartHandshake className="h-3 w-3 mr-1" />
                                  {s.donated_amount ? `${s.donated_amount} EUR` : "Uplaćeno"}
                                </Badge>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 w-6 p-0 text-muted-foreground hover:text-emerald-600"
                                  onClick={() => onOpenDonorDialog(s)}
                                  title="Uredi podatke o uplati"
                                >
                                  <SlidersHorizontal className="h-3 w-3" />
                                </Button>
                              </div>
                              {s.thank_you_sent_at && (
                                <span className="text-[10px] font-medium text-emerald-700">
                                  ✓ Zahvala ({formatDateDMY(s.thank_you_sent_at)})
                                </span>
                              )}
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs border-emerald-500/40 text-emerald-700 hover:bg-emerald-50"
                              onClick={() => onOpenDonorDialog(s)}
                            >
                              <HeartHandshake className="h-3.5 w-3.5 mr-1" />
                              Zabilježi uplatu
                            </Button>
                          )}
                        </td>

                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5 flex-wrap">
                            {isInvalid ? (
                              <>
                                <Button
                                  size="sm"
                                  className="h-7 text-xs bg-rose-600 hover:bg-rose-700 text-white"
                                  onClick={() => onOpenEditEmail(s)}
                                >
                                  <Mail className="h-3 w-3 mr-1" />
                                  Ispravi e-mail
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-1.5 text-[10px]"
                                  onClick={() => onUnmarkInvalid(s)}
                                >
                                  Poništi
                                </Button>
                              </>
                            ) : (
                              <>
                                {isDonor && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className={cn(
                                      "h-7 text-xs px-2.5",
                                      s.thank_you_sent_at
                                        ? "border-emerald-500/40 text-emerald-700 bg-emerald-50/70"
                                        : "border-[#D97706] bg-[#FEFCE8] text-[#7C2D12] font-semibold"
                                    )}
                                    onClick={() =>
                                      onOpenThankYou({
                                        sentId: s.id,
                                        leadId: s.lead_id || undefined,
                                      })
                                    }
                                  >
                                    <HeartHandshake className="h-3.5 w-3.5 mr-1 text-[#D97706]" />
                                    {s.thank_you_sent_at ? "Zahvala ✓" : "Zahvala"}
                                  </Button>
                                )}
                                {!isDonor && !isOptedOut && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs border-[#1E3A5F]/40 text-[#1E3A5F] hover:bg-[#FEFCE8] hover:border-[#D97706]"
                                    onClick={() => onOpenResend(s)}
                                  >
                                    <RotateCcw className="h-3 w-3 mr-1 text-[#D97706]" />
                                    {elig.hasSavedDraft ? "Studio (nacrt ✓)" : "Podsjetnik / Studio"}
                                  </Button>
                                )}
                                {!isDonor && !isOptedOut && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    className={cn("h-7 px-2 text-[11px]", isReplied ? "text-sky-700 bg-sky-50" : "text-muted-foreground")}
                                    onClick={() => onUpdateDeliveryStatus(s, isReplied ? "sent" : "replied")}
                                    title="Označi ili ukloni oznaku da je subjekt odgovorio"
                                  >
                                    <MessageSquare className="h-3.5 w-3.5 mr-1" />
                                    {isReplied ? "Odgovorio ✓" : "Odgovor"}
                                  </Button>
                                )}
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-[11px] text-muted-foreground hover:text-rose-600"
                                  onClick={() => onMarkInvalid(s)}
                                  title="Označi kao neispravnu / bounced adresu"
                                >
                                  <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  className="h-7 px-2 text-[11px] text-muted-foreground hover:text-rose-700"
                                  onClick={() =>
                                    onOptOutItem({
                                      email: s.recipient_email || s.email_norm,
                                      website: s.domain_norm ? `https://${s.domain_norm}` : undefined,
                                      oib: s.oib,
                                      companyName: s.company_name,
                                      reason: "Označeno kao Ne kontaktirati iz registra poslanih mailova",
                                    })
                                  }
                                  title="Dodaj na trajnu listu odjava (Ne kontaktirati)"
                                >
                                  <ShieldBan className="h-3.5 w-3.5 text-rose-600" />
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-[#FBF9F6]">
                          <td colSpan={6} className="px-6 py-4 border-t border-dashed">
                            <div className="max-w-3xl space-y-2 text-xs">
                              <div className="font-semibold text-[#1E3A5F]">
                                Predmet: <span className="text-foreground">{s.subject || "—"}</span>
                              </div>
                              {s.invalid_reason && (
                                <div className="text-rose-700 bg-rose-50 border border-rose-200 rounded-md px-3 py-1.5">
                                  Razlog neisporuke: {s.invalid_reason}
                                </div>
                              )}
                              <div className="rounded-lg border bg-white p-3.5 whitespace-pre-wrap text-[12px] leading-relaxed text-slate-700 max-h-60 overflow-y-auto">
                                {s.body || "(Tekst poslanog maila nije spremljen.)"}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  )
                })
              )}
            </tbody>
          </table>
        </div>

        {filtered.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t text-xs">
            <div className="flex items-center gap-2 text-muted-foreground">
              <span>Po stranici:</span>
              <Select
                value={String(pageSize)}
                onValueChange={(v) => {
                  setPageSize(parseInt(v, 10) || 25)
                  setPage(1)
                }}
              >
                <SelectTrigger className="h-7 w-18 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="25">25</SelectItem>
                  <SelectItem value="50">50</SelectItem>
                  <SelectItem value="100">100</SelectItem>
                </SelectContent>
              </Select>
              <span>
                Stranica <strong className="text-foreground">{safePage}</strong> / {totalPages} · Ukupno {filtered.length}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs px-2"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1" />
                Prethodna
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs px-2"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Sljedeća
                <ChevronRight className="h-3.5 w-3.5 ml-1" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
