"use client"

import React, { useState } from "react"
import { toast } from "sonner"
import { useRouter } from "next/navigation"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { CloseActionButton, ModalActionFooter } from "@/components/ui/action-bar"
import type { GmailTriageCategory, GmailTriageResult } from "@/app/api/ai/gmail-triage/route"
import {
  FileSearch,
  Loader2,
  MapPin,
  RefreshCw,
  Sparkles,
  UserCheck,
  Users,
  ExternalLink,
} from "lucide-react"

interface GmailAiTriageDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mailbox: string
  messages: Array<{ id: string; from: string; subject: string; date: string; snippet: string }>
  triageMap: Record<string, GmailTriageResult>
  loading: boolean
  stats?: { usedAiCalls: number; cachedCount: number; deterministicCount: number; remainingOps?: number; dailyLimit?: number } | null
  onReanalyze: (forceRefresh: boolean) => void
  onInquiryCreated: () => void
}

const CAT_BADGE_CLASS: Record<GmailTriageCategory, string> = {
  new_research_inquiry: "bg-indigo-50 text-indigo-800 border-indigo-300",
  existing_inquiry: "bg-emerald-50 text-emerald-800 border-emerald-300",
  membership_payment: "bg-amber-50 text-amber-800 border-amber-300",
  donation_reply: "bg-purple-50 text-purple-800 border-purple-300",
  general_correspondence: "bg-slate-100 text-slate-700 border-slate-300",
  system_newsletter: "bg-zinc-100 text-zinc-500 border-zinc-200",
}

export function GmailAiTriageDialog({
  open,
  onOpenChange,
  mailbox,
  messages,
  triageMap,
  loading,
  stats,
  onReanalyze,
  onInquiryCreated,
}: GmailAiTriageDialogProps) {
  const router = useRouter()
  const [creatingId, setCreatingId] = useState<string | null>(null)
  const [filterCat, setFilterCat] = useState<GmailTriageCategory | "all">("all")

  const items = messages
    .map((m) => ({ msg: m, triage: triageMap[m.id] }))
    .filter((row) => Boolean(row.triage))
    .filter((row) => filterCat === "all" || row.triage.category === filterCat)

  const inquiryCandidatesCount = messages.filter(
    (m) => triageMap[m.id]?.category === "new_research_inquiry"
  ).length

  const handleCreateInquiryFromEmail = async (
    triage: GmailTriageResult,
    suggestedResearcher?: { id: number; name: string }
  ) => {
    setCreatingId(triage.messageId)
    try {
      const res = await fetch("/api/projects/inquiries", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "from-gmail",
          gmailMessageId: triage.messageId,
          mailbox,
          ...(suggestedResearcher
            ? {
                assigned_to_id: suggestedResearcher.id,
                assigned_to_name: suggestedResearcher.name,
              }
            : {}),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || "Otvaranje predmeta nije uspjelo.")
      }
      const inqId = data.inquiry?.id
      toast.success(
        data.alreadyExisted
          ? `Poruka je već povezana s predmetom #${inqId}.`
          : `Predmet #${inqId} uspješno otvoren u modulu Istraživanja.`
      )
      onInquiryCreated()
      if (inqId) {
        onOpenChange(false)
        router.push(`/research?inquiryId=${inqId}&from=gmail`)
      }
    } catch (e: any) {
      toast.error(e?.message || "Greška pri otvaranju predmeta.")
    } finally {
      setCreatingId(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0 overflow-hidden gap-0">
        <DialogHeader className="bg-[#1B2B36] border-b-2 border-[#CEA369] text-white px-6 py-4 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg font-serif text-white">
            <Sparkles className="h-5 w-5 text-[#CEA369]" />
            AI Trijaža Gmail sandučića ({messages.length} poruka)
          </DialogTitle>
          <DialogDescription className="text-slate-200 text-xs">
            Automatsko razvrstavanje ulazne pošte i prepoznavanje prezimena/mjesta uz 1-klik otvaranje predmeta u Istraživanjima (nikakve poruke se ne šalju automatski).
          </DialogDescription>
        </DialogHeader>

        <div className="px-6 py-3 bg-slate-50 border-b flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={filterCat === "all" ? "default" : "outline"}
              className="h-7 text-xs"
              onClick={() => setFilterCat("all")}
            >
              Sve ({Object.keys(triageMap).length})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filterCat === "new_research_inquiry" ? "default" : "outline"}
              className="h-7 text-xs"
              onClick={() => setFilterCat("new_research_inquiry")}
            >
              Novi rodoslovni upiti ({inquiryCandidatesCount})
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filterCat === "membership_payment" ? "default" : "outline"}
              className="h-7 text-xs"
              onClick={() => setFilterCat("membership_payment")}
            >
              Članarine
            </Button>
            <Button
              type="button"
              size="sm"
              variant={filterCat === "donation_reply" ? "default" : "outline"}
              className="h-7 text-xs"
              onClick={() => setFilterCat("donation_reply")}
            >
              Donacije
            </Button>
          </div>

          <div className="flex items-center gap-2">
            {stats && (
              <span className="text-[11px] text-muted-foreground font-mono">
                AI poziva: {stats.usedAiCalls} • Cache: {stats.cachedCount} • 0-kr: {stats.deterministicCount}
                {typeof stats.remainingOps === "number" && ` • Preostalo: ${stats.remainingOps}/${stats.dailyLimit || 250}`}
              </span>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loading}
              onClick={() => onReanalyze(true)}
              className="h-7 text-xs gap-1"
            >
              <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
              Osvježi analizu
            </Button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="h-6 w-6 animate-spin text-[#CEA369]" />
              Analiziram pristigle poruke (poznate poruke i predmemorija troše 0 kredita)…
            </div>
          ) : items.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              Nema poruka za odabrani filtar trijaže.
            </div>
          ) : (
            items.map(({ msg, triage }) => (
              <div
                key={msg.id}
                className="rounded-xl border border-border bg-white p-4 shadow-2xs space-y-2.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant="outline"
                        className={`text-[11px] font-semibold ${CAT_BADGE_CLASS[triage.category]}`}
                      >
                        {triage.categoryLabel}
                      </Badge>
                      {triage.fromCache && (
                        <Badge variant="outline" className="text-[10px] bg-slate-50 text-slate-500">
                          Iz predmemorije (0 kr.)
                        </Badge>
                      )}
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {triage.requesterName}
                      </span>
                      {triage.requesterEmail && (
                        <span className="text-[11px] text-muted-foreground font-mono">
                          &lt;{triage.requesterEmail}&gt;
                        </span>
                      )}
                    </div>
                    <div className="font-semibold text-sm text-[#1B2B36]">
                      {msg.subject || triage.suggestedSubject}
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {triage.shortSummary || msg.snippet}
                    </p>
                  </div>

                  <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
                    {triage.existingInquiryId ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs gap-1.5 border-emerald-300 text-emerald-800"
                        onClick={() => {
                          onOpenChange(false)
                          router.push(`/research?inquiryId=${triage.existingInquiryId}&from=gmail`)
                        }}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Otvori predmet #{triage.existingInquiryId}
                      </Button>
                    ) : triage.category === "new_research_inquiry" ? (
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          disabled={creatingId === msg.id}
                          onClick={() => handleCreateInquiryFromEmail(triage)}
                          className="h-8 text-xs gap-1.5 bg-[#1B2B36] hover:bg-[#1B2B36]/90 text-white border border-[#CEA369]"
                        >
                          {creatingId === msg.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <FileSearch className="h-3.5 w-3.5 text-[#CEA369]" />
                          )}
                          Otvori u Istraživanjima
                        </Button>
                        {triage.suggestedResearchers[0] && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={creatingId === msg.id}
                            onClick={() =>
                              handleCreateInquiryFromEmail(triage, triage.suggestedResearchers[0])
                            }
                            className="h-8 text-xs gap-1.5 border-indigo-300 text-indigo-800 hover:bg-indigo-50"
                          >
                            <UserCheck className="h-3.5 w-3.5" />
                            Otvori + dodijeli ({triage.suggestedResearchers[0].name.split(" ")[0]})
                          </Button>
                        )}
                      </div>
                    ) : null}
                  </div>
                </div>

                {(triage.surnames.length > 0 ||
                  triage.places.length > 0 ||
                  triage.timePeriod ||
                  triage.suggestedResearchers.length > 0) && (
                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-[11px]">
                    {triage.surnames.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 text-blue-900 border border-blue-200 px-2 py-0.5">
                        <Users className="h-3 w-3" /> Prezimena: <strong>{triage.surnames.join(", ")}</strong>
                      </span>
                    )}
                    {triage.places.length > 0 && (
                      <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 text-amber-900 border border-amber-200 px-2 py-0.5">
                        <MapPin className="h-3 w-3" /> Mjesta: <strong>{triage.places.join(", ")}</strong>
                      </span>
                    )}
                    {triage.timePeriod && (
                      <span className="rounded-md bg-slate-100 text-slate-700 px-2 py-0.5">
                        Razdoblje: {triage.timePeriod}
                      </span>
                    )}
                    {triage.suggestedResearchers.map((sr) => (
                      <span
                        key={sr.id}
                        className="inline-flex items-center gap-1 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 px-2 py-0.5"
                      >
                        <UserCheck className="h-3 w-3" /> Predloženi istraživač: <strong>{sr.name}</strong> ({sr.matchedKeywords.join(", ")})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        <ModalActionFooter
          left={
            <span className="text-xs text-muted-foreground">
              Ljudska potvrda obavezna prije svakog kreiranja predmeta
            </span>
          }
          right={<CloseActionButton label="Zatvori prozor" onClick={() => onOpenChange(false)} />}
        />
      </DialogContent>
    </Dialog>
  )
}
