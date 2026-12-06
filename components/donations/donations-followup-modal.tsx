"use client"

import * as React from "react"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"
import {
  ACTION_BUTTON_STYLES,
  CloseActionButton,
  SaveActionButton,
} from "@/components/ui/action-bar"
import {
  AlertTriangle,
  Bot,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  Mail,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  ShieldBan,
  ShieldCheck,
  Sparkles,
  User,
} from "lucide-react"
import { toast } from "sonner"
import { cn, formatDateDMY, formatDateTimeDMY } from "@/lib/utils"
import { buildGreeting, capitalizeRespectfulPronouns } from "@/lib/mailcrawl/text-helpers"
import {
  evaluateReminderEligibilityPure,
  getReminderStageLabel,
} from "@/lib/mailcrawl/followup-rules"
import type { CampaignSettings, SentRegistryItem } from "@/lib/mailcrawl/types"

interface DonationsFollowUpModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  item: SentRegistryItem | null
  itemsList: SentRegistryItem[]
  settings: Partial<CampaignSettings> | null
  defaultTestEmail: string
  onSelectItem: (item: SentRegistryItem) => void
  onUpdated: () => void
  onOptOutItem: (payload: {
    email?: string
    website?: string
    oib?: string
    companyName?: string
    reason?: string
  }) => Promise<boolean>
  onLogActivity?: (action: string, details: string) => void
}

export function DonationsFollowUpModal({
  open,
  onOpenChange,
  item,
  itemsList,
  settings,
  defaultTestEmail,
  onSelectItem,
  onUpdated,
  onOptOutItem,
  onLogActivity,
}: DonationsFollowUpModalProps) {
  const [editRecipient, setEditRecipient] = React.useState("")
  const [editContact, setEditContact] = React.useState("")
  const [editSubject, setEditSubject] = React.useState("")
  const [editBody, setEditBody] = React.useState("")
  const [editAiNote, setEditAiNote] = React.useState("")
  const [customAiPrompt, setCustomAiPrompt] = React.useState("")
  const [forceOverridePolicy, setForceOverridePolicy] = React.useState(false)
  const [showOriginalContext, setShowOriginalContext] = React.useState(false)

  const [testEmailAddress, setTestEmailAddress] = React.useState(defaultTestEmail || "")
  const [sendingTest, setSendingTest] = React.useState(false)
  const [generatingAi, setGeneratingAi] = React.useState(false)
  const [savingDraft, setSavingDraft] = React.useState(false)
  const [sendingMail, setSendingMail] = React.useState(false)

  const [previewData, setPreviewData] = React.useState<{
    html: string
    from?: string
    to?: string
    subject?: string
  } | null>(null)
  const [loadingPreview, setLoadingPreview] = React.useState(false)
  const previewTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  React.useEffect(() => {
    if (defaultTestEmail && !testEmailAddress) {
      setTestEmailAddress(defaultTestEmail)
    }
  }, [defaultTestEmail, testEmailAddress])

  const fetchPreviewNow = React.useCallback(
    async (
      targetId: number,
      payload: {
        recipient_email?: string
        contact_person?: string
        subject?: string
        body?: string
      }
    ) => {
      setLoadingPreview(true)
      try {
        const res = await fetch(`/api/admin/mailcrawl/sent-registry/${targetId}/preview-followup`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        })
        const data = await res.json().catch(() => null)
        if (res.ok && data?.ok) {
          setPreviewData({
            html: data.html,
            from: data.from,
            to: data.to,
            subject: data.subject,
          })
          // If editor didn't have subject/body yet (no saved draft), seed from preview fallback
          if (!payload.subject && data.subject && !editSubject) {
            setEditSubject(data.subject)
          }
        }
      } catch {
      } finally {
        setLoadingPreview(false)
      }
    },
    [editSubject]
  )

  const schedulePreviewRefresh = React.useCallback(
    (
      overrides?: Partial<{
        recipient_email: string
        contact_person: string
        subject: string
        body: string
        immediate: boolean
      }>
    ) => {
      if (!item?.id) return
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
      const payload = {
        recipient_email: overrides?.recipient_email ?? editRecipient,
        contact_person: overrides?.contact_person ?? editContact,
        subject: overrides?.subject ?? editSubject,
        body: overrides?.body ?? editBody,
      }
      if (overrides?.immediate) {
        fetchPreviewNow(Number(item.id), payload)
        return
      }
      previewTimerRef.current = setTimeout(() => {
        fetchPreviewNow(Number(item.id), payload)
      }, 420)
    },
    [item?.id, editRecipient, editContact, editSubject, editBody, fetchPreviewNow]
  )

  React.useEffect(() => {
    return () => {
      if (previewTimerRef.current) clearTimeout(previewTimerRef.current)
    }
  }, [])

  // Sync editor state when opened item changes
  React.useEffect(() => {
    if (!open || !item?.id) return
    const nextRecipient = String(item.recipient_email || item.email_norm || "").trim()
    const nextContact = String(item.contact_person || "").trim()
    const savedSubj = String(item.followup_subject || "").trim()
    const savedBody = String(item.followup_body || "").trim()
    const savedNote = String(item.followup_ai_note || "").trim()

    setEditRecipient(nextRecipient)
    setEditContact(nextContact)
    setEditAiNote(savedNote)
    setCustomAiPrompt("")
    setForceOverridePolicy(false)
    setPreviewData(null)

    if (savedSubj && savedBody) {
      setEditSubject(savedSubj)
      setEditBody(savedBody)
      fetchPreviewNow(Number(item.id), {
        recipient_email: nextRecipient,
        contact_person: nextContact,
        subject: savedSubj,
        body: savedBody,
      })
    } else {
      // Seed clean template immediately without saving to DB or calling AI yet
      setEditSubject("")
      setEditBody("")
      ;(async () => {
        setLoadingPreview(true)
        try {
          const res = await fetch(`/api/admin/mailcrawl/sent-registry/${item.id}/preview-followup`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              recipient_email: nextRecipient,
              contact_person: nextContact,
            }),
          })
          const data = await res.json().catch(() => null)
          if (res.ok && data?.ok) {
            setPreviewData({
              html: data.html,
              from: data.from,
              to: data.to,
              subject: data.subject,
            })
            if (data.subject) setEditSubject(data.subject)
            if (data.body) {
              setEditBody(String(data.body).trim())
            } else if (data.plainText) {
              const plain = String(data.plainText || "")
              const splitIdx = plain.indexOf("PODACI ZA UPLATU")
              const cleanDraftBody = (splitIdx > 0 ? plain.slice(0, splitIdx) : plain).trim()
              setEditBody(cleanDraftBody)
            }
          }
        } catch {
        } finally {
          setLoadingPreview(false)
        }
      })()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, item?.id])

  const currentIndex = React.useMemo(() => {
    if (!item?.id) return -1
    return itemsList.findIndex((x) => Number(x.id) === Number(item.id))
  }, [itemsList, item?.id])

  const handleNavigate = React.useCallback(
    (delta: -1 | 1) => {
      if (currentIndex < 0) return
      const nextIdx = currentIndex + delta
      if (nextIdx >= 0 && nextIdx < itemsList.length) {
        onSelectItem(itemsList[nextIdx])
      }
    },
    [currentIndex, itemsList, onSelectItem]
  )

  React.useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault()
        handleNavigate(-1)
      } else if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault()
        handleNavigate(1)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, handleNavigate])

  if (!item) return null

  const eligibility = evaluateReminderEligibilityPure(
    {
      ...item,
      recipient_email: editRecipient || item.recipient_email,
      followup_subject: editSubject || item.followup_subject,
      followup_body: editBody || item.followup_body,
    },
    settings,
    {
      ignoreCooldown: forceOverridePolicy,
      ignoreMaxResends: forceOverridePolicy,
      ignoreReplied: forceOverridePolicy,
    }
  )

  const strictEligibility = evaluateReminderEligibilityPure(
    {
      ...item,
      recipient_email: editRecipient || item.recipient_email,
    },
    settings
  )

  const stageLabel = getReminderStageLabel(eligibility.nextStage, eligibility.maxResends)
  const wordCount = editBody.trim() ? editBody.trim().split(/\s+/).filter(Boolean).length : 0

  const handleContactChange = (newContact: string) => {
    setEditContact(newContact)
    const newGreeting = buildGreeting({
      name: item.company_name,
      contact_person: newContact,
    })
    let updatedBody = editBody
    if (updatedBody.trim()) {
      const lines = updatedBody.split("\n")
      if (lines.length > 0 && lines[0].trim().startsWith("Poštovan")) {
        lines[0] = newGreeting
        updatedBody = lines.join("\n")
      } else {
        updatedBody = `${newGreeting}\n\n${updatedBody}`
      }
    } else {
      updatedBody = newGreeting
    }
    setEditBody(updatedBody)
    schedulePreviewRefresh({ contact_person: newContact, body: updatedBody })
  }

  const handleGenerateFollowUp = async (mode: "ai" | "template") => {
    if (!item?.id) return
    if (strictEligibility.isHardBlocked) {
      toast.error(strictEligibility.blockReason)
      return
    }
    setGeneratingAi(true)
    try {
      const res = await fetch(`/api/admin/mailcrawl/sent-registry/${item.id}/generate-followup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          customInstruction: customAiPrompt.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.ok && data.draft) {
        setEditSubject(data.draft.subject)
        setEditBody(data.draft.body)
        setEditAiNote(data.draft.personalization_note || "")
        schedulePreviewRefresh({
          subject: data.draft.subject,
          body: data.draft.body,
          immediate: true,
        })
        onUpdated()
        toast.success(
          mode === "template"
            ? "Brzi osobni predložak podsjetnika primijenjen i spremljen."
            : data.draft.fromFallback
            ? "Generiran osobni podsjetnik (sigurni predložak bez AI)."
            : `Gemini AI pripremio osobni podsjetnik (${data.draft.used_model || "AI"}).`
        )
      } else {
        toast.error(data.error || "Greška pri generiranju podsjetnika.")
      }
    } catch {
      toast.error("Greška pri spajanju s poslužiteljem.")
    } finally {
      setGeneratingAi(false)
    }
  }

  const handleSaveDraft = async (): Promise<boolean> => {
    if (!item?.id) return false
    setSavingDraft(true)
    try {
      const res = await fetch("/api/admin/mailcrawl/sent-registry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_followup_draft",
          sentId: item.id,
          followupSubject: editSubject.trim(),
          followupBody: capitalizeRespectfulPronouns(editBody.trim()),
          followupAiNote: editAiNote.trim(),
          followupStatus: editSubject.trim() && editBody.trim() ? "draft_ready" : "",
          contactPerson: editContact.trim(),
          recipientEmail: editRecipient.trim(),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.ok) {
        toast.success("Nacrt podsjetnika spremljen (nije poslan).")
        onUpdated()
        return true
      }
      toast.error(data.error || "Greška pri spremanju nacrta.")
      return false
    } catch {
      toast.error("Greška pri spremanju nacrta.")
      return false
    } finally {
      setSavingDraft(false)
    }
  }

  const handleSaveAndNext = async () => {
    const ok = await handleSaveDraft()
    if (ok && currentIndex >= 0 && currentIndex + 1 < itemsList.length) {
      onSelectItem(itemsList[currentIndex + 1])
    }
  }

  const handleSendTest = async () => {
    if (!item?.id) return
    const target = testEmailAddress.trim()
    if (!target || !target.includes("@")) {
      toast.error("Unesite valjanu e-mail adresu za primanje testnog podsjetnika.")
      return
    }
    setSendingTest(true)
    try {
      const res = await fetch(`/api/admin/mailcrawl/sent-registry/${item.id}/send-test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          testEmail: target,
          recipient_email: editRecipient.trim(),
          contact_person: editContact.trim(),
          subject: editSubject.trim(),
          body: capitalizeRespectfulPronouns(editBody.trim()),
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.ok) {
        toast.success(data.message || `[TEST] Podsjetnik poslan na ${target}!`)
        onLogActivity?.(
          "Testni podsjetnik za donaciju",
          `Poslan [TEST] podsjetnik za "${item.company_name || editRecipient}" na ${target}.`
        )
      } else {
        toast.error(data.error || "Slanje testnog podsjetnika nije uspjelo.")
      }
    } catch {
      toast.error("Greška pri slanju testnog podsjetnika.")
    } finally {
      setSendingTest(false)
    }
  }

  const executeRealSend = async (goNext: boolean) => {
    if (!item?.id) return
    if (!editRecipient.trim() || !editRecipient.includes("@")) {
      toast.error("Unesite ispravnu e-mail adresu primatelja.")
      return
    }
    if (!editSubject.trim() || !editBody.trim()) {
      toast.error("Predmet i tekst podsjetnika ne smiju biti prazni.")
      return
    }
    if (!eligibility.eligible) {
      toast.error(eligibility.blockReason || "Primatelj ne ispunjava pravila za slanje podsjetnika.")
      return
    }

    setSendingMail(true)
    try {
      const cleanBody = capitalizeRespectfulPronouns(editBody.trim())
      const res = await fetch(`/api/admin/mailcrawl/sent-registry/${item.id}/resend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipient: editRecipient.trim(),
          contact_person: editContact.trim(),
          subject: editSubject.trim(),
          emailBody: cleanBody,
          forceOverridePolicy,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.ok) {
        toast.success(data.message || `Osobni podsjetnik poslan na ${editRecipient}!`)
        onLogActivity?.(
          "Poslan podsjetnik za donaciju",
          `Poslan ${eligibility.nextStage}. podsjetnik ne-donatoru "${item.company_name}" na ${editRecipient}.`
        )
        onUpdated()
        if (goNext && currentIndex >= 0 && currentIndex + 1 < itemsList.length) {
          onSelectItem(itemsList[currentIndex + 1])
        } else {
          onOpenChange(false)
        }
      } else {
        toast.error(data.error || "Slanje podsjetnika nije uspjelo.")
      }
    } catch {
      toast.error("Greška pri spajanju s poslužiteljem.")
    } finally {
      setSendingMail(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[1400px] w-[98vw] h-[95vh] max-h-[95vh] p-0 gap-0 flex flex-col overflow-hidden rounded-2xl">
        {/* ZAGLAVLJE PO HRD STANDARDU */}
        <DialogHeader className="px-6 pr-14 py-4 bg-[#1E3A5F] border-b-2 border-[#D97706] text-white shrink-0">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="h-10 w-10 rounded-lg bg-white/10 border border-[#D97706]/50 flex items-center justify-center shrink-0">
                <RotateCcw className="h-5 w-5 text-[#D97706]" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-base md:text-lg font-bold leading-tight truncate text-white flex items-center gap-2 flex-wrap">
                  <span>{item.company_name || editRecipient}</span>
                  <Badge className="bg-[#D97706] text-white border-0 text-[11px] font-semibold">
                    {stageLabel}
                  </Badge>
                  {item.followup_status === "draft_ready" && (
                    <Badge className="bg-emerald-500/20 text-emerald-100 border border-emerald-300/40 text-[11px]">
                      Nacrt podsjetnika spreman
                    </Badge>
                  )}
                </DialogTitle>
                <DialogDescription className="text-xs text-[#F8FAFC]/85 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>Split-View Studio osobnog podsjetnika (isključivo ne-donatori)</span>
                  <span>· Poslano puta: {item.send_count || 1}x</span>
                  {item.sent_at && <span>· Zadnje slanje: {formatDateTimeDMY(item.last_sent_at_iso || item.sent_at)}</span>}
                </DialogDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {itemsList.length > 1 && currentIndex >= 0 && (
                <div className="flex items-center gap-1 rounded-lg border border-white/20 bg-white/10 px-1.5 py-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-white hover:bg-white/15 hover:text-white"
                    disabled={currentIndex <= 0}
                    onClick={() => handleNavigate(-1)}
                  >
                    <ChevronLeft className="h-3.5 w-3.5 mr-0.5" />
                    Prethodni
                  </Button>
                  <span className="text-[11px] font-mono px-1.5 text-white/80">
                    {currentIndex + 1} / {itemsList.length}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-white hover:bg-white/15 hover:text-white"
                    disabled={currentIndex >= itemsList.length - 1}
                    onClick={() => handleNavigate(1)}
                  >
                    Sljedeći
                    <ChevronRight className="h-3.5 w-3.5 ml-0.5" />
                  </Button>
                </div>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 bg-white text-rose-700 hover:bg-rose-50 border-rose-300 font-semibold"
                onClick={async () => {
                  const ok = await onOptOutItem({
                    email: editRecipient || item.email_norm,
                    website: item.domain_norm ? `https://${item.domain_norm}` : undefined,
                    oib: item.oib,
                    companyName: item.company_name,
                    reason: "Označeno kao Ne kontaktirati iz Studija podsjetnika",
                  })
                  if (ok) onOpenChange(false)
                }}
              >
                <ShieldBan className="h-4 w-4 mr-1.5" />
                Ne kontaktirati
              </Button>

              <SaveActionButton
                label="Spremi nacrt"
                size="sm"
                loading={savingDraft}
                onClick={handleSaveDraft}
              />

              {currentIndex >= 0 && currentIndex + 1 < itemsList.length && (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleSaveAndNext}
                  disabled={savingDraft}
                  className={ACTION_BUTTON_STYLES.finishSm}
                >
                  Spremi i sljedeći
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        </DialogHeader>

        {/* TRAKA STATUSA PRAVILA PODSJETNIKA */}
        <div
          className={cn(
            "px-6 py-2.5 border-b text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 shrink-0",
            strictEligibility.isHardBlocked
              ? "bg-rose-50 border-rose-200 text-rose-900"
              : !strictEligibility.eligible
              ? "bg-amber-50 border-amber-200 text-amber-900"
              : "bg-emerald-50/80 border-emerald-200 text-emerald-900"
          )}
        >
          <div className="flex items-center gap-2 font-medium">
            {strictEligibility.isHardBlocked ? (
              <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0" />
            ) : !strictEligibility.eligible ? (
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            ) : (
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
            )}
            <span>
              {strictEligibility.eligible
                ? `Pravila ispunjena: Spreman za ${stageLabel} (prošlo ${strictEligibility.daysSinceLastSend ?? 0} d. · pravilo hlađenja ${strictEligibility.cooldownDays} d. · maks. ${strictEligibility.maxResends} podsjetnika).`
                : `${strictEligibility.blockReason}${
                    strictEligibility.nextEligibleDateIso
                      ? ` Sljedeći dopušteni datum: ${formatDateDMY(strictEligibility.nextEligibleDateIso)}.`
                      : ""
                  }`}
            </span>
          </div>

          {!strictEligibility.isHardBlocked && !strictEligibility.eligible && strictEligibility.blockCode !== "daily_limit" && (
            <label className="inline-flex items-center gap-2 text-[11px] font-semibold text-amber-950 bg-white/80 px-2.5 py-1 rounded-full border border-amber-300 cursor-pointer shrink-0">
              <Switch
                checked={forceOverridePolicy}
                onCheckedChange={setForceOverridePolicy}
              />
              <span>Iznimno dopusti ovaj pojedinačni podsjetnik</span>
            </label>
          )}
        </div>

        {/* TIJELO: SPLIT VIEW */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(430px,5fr)_7fr] overflow-y-auto lg:overflow-hidden">
          {/* LIJEVI STUPAC */}
          <div className="lg:overflow-y-auto p-5 space-y-4 border-b lg:border-b-0 lg:border-r bg-background">
            <section className="space-y-3">
              <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                1. Primatelj i oslovljavanje
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-medium flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 text-primary" />
                    Kontakt osoba
                  </label>
                  <Input
                    placeholder="Ime i prezime (mijenja pozdrav)"
                    value={editContact}
                    onChange={(e) => handleContactChange(e.target.value)}
                    className="h-9 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-primary" />
                    E-mail primatelja
                  </label>
                  <Input
                    type="email"
                    value={editRecipient}
                    onChange={(e) => {
                      setEditRecipient(e.target.value)
                      schedulePreviewRefresh({ recipient_email: e.target.value })
                    }}
                    className="h-9 text-xs font-mono"
                  />
                </div>
              </div>
            </section>

            {/* AI BLOK */}
            <section className="space-y-2.5 p-4 rounded-xl border border-[#D97706]/40 bg-[#FEFCE8]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold flex items-center gap-1.5 text-[#7C2D12]">
                  <Bot className="h-4 w-4 text-[#D97706]" />
                  AI osobni ljudski podsjetnik ({eligibility.nextStage}. faza)
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 text-[11px] bg-white border-slate-300"
                    onClick={() => handleGenerateFollowUp("template")}
                    disabled={generatingAi || strictEligibility.isHardBlocked}
                  >
                    Brzi predložak
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 text-[11px] bg-[#1E3A5F] hover:bg-[#1E3A5F]/90 text-white border border-[#D97706]"
                    onClick={() => handleGenerateFollowUp("ai")}
                    disabled={generatingAi || strictEligibility.isHardBlocked}
                  >
                    {generatingAi ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 mr-1.5 text-[#D97706]" />
                    )}
                    Generiraj AI podsjetnik
                  </Button>
                </div>
              </div>
              <Input
                placeholder="Dodatna AI uputa (npr. 'spomeni da nam fali još 600 EUR do skenera', 'još kraće')..."
                className="h-8 text-xs bg-white"
                value={customAiPrompt}
                onChange={(e) => setCustomAiPrompt(e.target.value)}
                disabled={generatingAi || strictEligibility.isHardBlocked}
              />
              {editAiNote && (
                <p className="text-[11px] text-[#7C2D12]/90 bg-white/80 rounded-md px-2.5 py-1.5 border border-[#D97706]/20">
                  <strong>AI bilješka:</strong> {editAiNote}
                </p>
              )}
            </section>

            {/* SADRŽAJ PODSJETNIKA */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                  2. Tekst osobnog podsjetnika
                </h4>
                <Badge
                  variant="outline"
                  className={cn(
                    "text-[10px]",
                    wordCount >= 40 && wordCount <= 115
                      ? "border-emerald-300 bg-emerald-50 text-emerald-800"
                      : "border-amber-300 bg-amber-50 text-amber-800"
                  )}
                >
                  {wordCount} riječi (preporučeno 50–105)
                </Badge>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium">Predmet podsjetnika</label>
                <Input
                  value={editSubject}
                  onChange={(e) => {
                    setEditSubject(e.target.value)
                    schedulePreviewRefresh({ subject: e.target.value })
                  }}
                  className="h-9 text-xs font-medium"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-medium">Poruka (osobni ljudski ton)</label>
                  <button
                    type="button"
                    onClick={() => handleContactChange(editContact)}
                    className="text-[11px] text-primary hover:underline flex items-center gap-1"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Uskladi pozdrav
                  </button>
                </div>
                <Textarea
                  value={editBody}
                  onChange={(e) => {
                    setEditBody(e.target.value)
                    schedulePreviewRefresh({ body: e.target.value })
                  }}
                  className="font-sans text-sm leading-relaxed min-h-[240px] resize-y"
                  placeholder="Poštovani..."
                />
                <p className="text-[11px] text-muted-foreground">
                  Podaci za uplatu, HUB-3A 2D barkod, SEPA QR, osobni potpis i poveznica za odjavu automatski se dodaju ispod poruke.
                </p>
              </div>
            </section>

            {/* KONTEKST PRETHODNOG MAILA */}
            <section className="rounded-xl border bg-muted/20 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowOriginalContext((v) => !v)}
                className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold text-foreground hover:bg-muted/40"
              >
                <span>Prethodni poslani mail (kontekst)</span>
                {showOriginalContext ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
              </button>
              {showOriginalContext && (
                <div className="px-3.5 pb-3 pt-1 border-t text-xs space-y-1.5">
                  <div className="text-muted-foreground">
                    <strong>Prethodni predmet:</strong> {item.subject || "—"}
                  </div>
                  <div className="text-muted-foreground">
                    <strong>Poslano:</strong> {formatDateTimeDMY(item.last_sent_at_iso || item.sent_at)}
                  </div>
                  <div className="rounded-md border bg-white p-2.5 text-[11px] whitespace-pre-wrap max-h-40 overflow-y-auto text-slate-700">
                    {item.body || "(Nema spremljenog prethodnog teksta.)"}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* DESNI STUPAC: ŽIVI PRETPREGLED */}
          <div className="flex flex-col min-h-[540px] lg:min-h-0 bg-muted/40 p-5 gap-3">
            <div className="flex items-center justify-between shrink-0">
              <span className="text-xs font-bold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                <Eye className="h-4 w-4" />
                Pretpregled podsjetnika (izgled kod primatelja)
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => schedulePreviewRefresh({ immediate: true })}
                className="h-7 text-xs"
              >
                <RefreshCw className={`h-3 w-3 mr-1 ${loadingPreview ? "animate-spin" : ""}`} />
                Osvježi
              </Button>
            </div>

            <div className="flex-1 min-h-0 rounded-xl border bg-white shadow-sm flex flex-col overflow-hidden">
              <div className="px-4 py-3 border-b bg-slate-50 text-[13px] text-slate-700 space-y-1 shrink-0">
                <div className="flex gap-2">
                  <span className="w-16 shrink-0 text-slate-500">Od:</span>
                  <span className="truncate">
                    {previewData?.from || `${settings?.sender_name || "HRD"} <${settings?.sender_email || ""}>`}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="w-16 shrink-0 text-slate-500">Za:</span>
                  <span className="truncate">
                    {previewData?.to || editRecipient || "(nema e-maila)"}
                  </span>
                </div>
                <div className="flex gap-2">
                  <span className="w-16 shrink-0 text-slate-500">Predmet:</span>
                  <span className="truncate font-semibold text-slate-900">
                    {editSubject || previewData?.subject || "—"}
                  </span>
                </div>
              </div>
              {previewData?.html ? (
                <iframe
                  srcDoc={previewData.html}
                  title="Pregled osobnog podsjetnika"
                  className="w-full flex-1 min-h-0 border-0 bg-white"
                />
              ) : (
                <div className="flex-1 flex items-center justify-center text-sm text-muted-foreground bg-slate-50">
                  <RefreshCw className="h-4 w-4 animate-spin mr-2" />
                  Učitavanje pretpregleda...
                </div>
              )}
            </div>
          </div>
        </div>

        {/* FIKSIRANO DONJE PODNOŽJE */}
        <div className="px-5 py-3.5 border-t-2 border-border bg-[#FBF9F6] shrink-0 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3 shadow-[0_-4px_12px_rgba(27,43,54,0.06)]">
          <div className="flex items-center gap-2 flex-1 max-w-lg">
            <span className="text-xs font-semibold whitespace-nowrap text-[#1E3A5F]">
              [TEST] na moj mail:
            </span>
            <Input
              type="email"
              placeholder={defaultTestEmail ? `npr. ${defaultTestEmail}` : "vase.ime@rodoslovlje.hr"}
              value={testEmailAddress}
              onChange={(e) => setTestEmailAddress(e.target.value)}
              className="h-10 text-sm font-mono bg-white"
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={sendingTest}
              className="h-10 rounded-full px-4 shrink-0 font-semibold border-2 border-[#D97706] text-[#1E3A5F] hover:bg-amber-50"
              onClick={handleSendTest}
            >
              {sendingTest ? <RefreshCw className="h-3.5 w-3.5 animate-spin mr-1.5" /> : null}
              Pošalji test
            </Button>
          </div>

          <div className="flex items-center gap-2.5 justify-end flex-wrap">
            <CloseActionButton label="Zatvori prozor" onClick={() => onOpenChange(false)} />
            <SaveActionButton
              label="Spremi nacrt"
              loading={savingDraft}
              onClick={handleSaveDraft}
            />
            <Button
              type="button"
              onClick={() => executeRealSend(false)}
              disabled={sendingMail || !eligibility.eligible}
              className="rounded-full h-10 px-6 bg-[#1E3A5F] hover:bg-[#1E3A5F]/90 border border-[#D97706] text-white font-bold shadow-md gap-2"
            >
              {sendingMail ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  Slanje u tijeku...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 text-[#D97706]" />
                  Odobri i pošalji podsjetnik
                </>
              )}
            </Button>
            {currentIndex >= 0 && currentIndex + 1 < itemsList.length && (
              <Button
                type="button"
                onClick={() => executeRealSend(true)}
                disabled={sendingMail || !eligibility.eligible}
                className={ACTION_BUTTON_STYLES.finish}
                title="Pošalji ovaj podsjetnik i odmah otvori sljedeći kontakt (prečac: Alt + strelice)"
              >
                Pošalji i sljedeći
                <ChevronRight className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
