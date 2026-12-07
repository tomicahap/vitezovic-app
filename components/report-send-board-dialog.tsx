"use client"

import React, { useEffect, useMemo, useState } from "react"
import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CloseActionButton, ModalActionFooter } from "@/components/ui/action-bar"
import { buildBoardAnnouncementEmail } from "@/lib/hrd-email-system"
import { useMembers } from "@/contexts/members-context"
import { useSettings } from "@/contexts/settings-context"
import { useAuth } from "@/contexts/auth-context"
import {
  formatDateDMY,
  formatDateTimeDMY,
  getMemberActiveFunctions,
  isBoardMember,
} from "@/lib/utils"
import type { ReportSectionKey, ReportTemplateId } from "@/lib/report-config"
import { resolveTemplateLabel } from "@/lib/report-config"
import {
  AlertTriangle,
  Eye,
  FileText,
  FlaskConical,
  Loader2,
  Mail,
  Send,
  Users,
} from "lucide-react"

interface ReportSendBoardDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  startDate: string
  endDate: string
  reportType: "summary" | "detailed"
  reportData: any
  selectedSections: ReportSectionKey[]
  narrativeText: string
  templateId: ReportTemplateId
  onSentSuccess?: () => void
}

export function ReportSendBoardDialog({
  open,
  onOpenChange,
  startDate,
  endDate,
  reportType,
  reportData,
  selectedSections,
  narrativeText,
  templateId,
  onSentSuccess,
}: ReportSendBoardDialogProps) {
  const { members } = useMembers()
  const { settings } = useSettings()
  const { user } = useAuth()

  const templateLabel = resolveTemplateLabel(templateId)

  const boardCandidates = useMemo(() => {
    const seen = new Set<string>()
    const eligible: Array<{
      id: number
      name: string
      email: string
      functionsLabel: string
    }> = []
    let skippedDnc = 0

    for (const m of members || []) {
      if (!m || m.deceased || m.expelled) continue
      if (!isBoardMember(m)) continue
      if (m.doNotContact) {
        skippedDnc++
        continue
      }
      const email = String(m.email || "").trim()
      if (!email || !email.includes("@")) continue
      const key = email.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      eligible.push({
        id: Number(m.id),
        name: m.name || email,
        email,
        functionsLabel: getMemberActiveFunctions(m).join(", "),
      })
    }
    return { eligible, skippedDnc }
  }, [members])

  const defaultSubject = useMemo(
    () =>
      `Izvješće o radu HRD-a (${formatDateDMY(startDate)} – ${formatDateDMY(endDate)})`,
    [startDate, endDate]
  )

  const defaultMessage = useMemo(() => {
    const typeText = reportType === "summary" ? "sumarno" : "detaljno"
    const s = reportData?.summary || {}
    return `Poštovani članovi tijela Društva,

u privitku Vam dostavljamo službeno ${typeText} izvješće o radu Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović” za razdoblje od ${formatDateDMY(
      startDate
    )} do ${formatDateDMY(endDate)} (${templateLabel}).

Kratki financijski i radni pokazatelji razdoblja:
- Novi članovi: ${s.newMembersCount || 0} (reaktivirani: ${s.reactivatedMembersCount || 0})
- Članarine: ${Number(s.paymentsTotalAmount || 0).toFixed(2)} EUR (${s.paymentsCount || 0} uplata, naplativost ${s.collectionRatePct || 0}%)
- Donacije: ${Number(s.donationsTotalAmount || 0).toFixed(2)} EUR (${s.donationsCount || 0} donacija)
- Sjednice i predavanja: ${s.meetingsCount || 0} sjednica / ${s.lecturesCount || 0} predavanja (${s.eventsTotalAttendees || 0} sudionika)
- Istraživački upiti: ${s.inquiriesCount || 0} zaprimljenih / ${s.inquiriesClosedInPeriodCount || 0} zatvorenih

Cjeloviti PDF dokument nalazi se u privitku ove poruke.`
  }, [startDate, endDate, reportType, templateLabel, reportData])

  const [subject, setSubject] = useState(defaultSubject)
  const [message, setMessage] = useState(defaultMessage)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [testEmail, setTestEmail] = useState("")
  const [activeTab, setActiveTab] = useState<"compose" | "preview">("compose")
  const [sendingTest, setSendingTest] = useState(false)
  const [sendingReal, setSendingReal] = useState(false)
  const [testNotice, setTestNotice] = useState("")
  const [errorMsg, setErrorMsg] = useState("")

  useEffect(() => {
    if (!open) return
    setSubject(defaultSubject)
    setMessage(defaultMessage)
    setSelectedIds(boardCandidates.eligible.map((r) => r.id))
    setTestEmail(
      (user?.email && user.email.includes("@") ? user.email : "") ||
        settings?.smtpFrom ||
        ""
    )
    setTestNotice("")
    setErrorMsg("")
    setActiveTab("compose")
  }, [open, defaultSubject, defaultMessage, boardCandidates.eligible, user?.email, settings?.smtpFrom])

  const pdfFileName = `Izvjesce_HRD_${
    reportType === "summary" ? "Sumarno" : "Detaljno"
  }_${startDate}_do_${endDate}.pdf`

  const previewHtml = useMemo(() => {
    try {
      const built = buildBoardAnnouncementEmail({
        subject: subject || defaultSubject,
        message: message || defaultMessage,
        senderName: user?.name || settings?.adminName || "Administrator",
        sentDate: new Date(),
        formattedDateTime: formatDateTimeDMY(new Date()),
        ctaUrl: typeof window !== "undefined" ? window.location.origin : "https://cms.rodoslovlje.hr",
        settings,
        forBrowserPreview: true,
        attachments: [
          {
            name: pdfFileName,
            size: 120 * 1024,
          },
        ],
        sender: {
          userId: user?.id,
          userName: user?.name,
          userEmail: user?.email,
          userRole: user?.role,
        },
      })
      return built.html
    } catch {
      return "<p>Pregled nije dostupan.</p>"
    }
  }, [subject, message, defaultSubject, defaultMessage, user, settings, pdfFileName])

  const toggleRecipient = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  const handleSendTest = async () => {
    if (!testEmail.trim() || !testEmail.includes("@")) {
      setErrorMsg("Unesite valjanu testnu e-mail adresu.")
      return
    }
    setSendingTest(true)
    setErrorMsg("")
    setTestNotice("")
    try {
      const res = await fetch("/api/reports/send-board", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate,
          endDate,
          reportType,
          reportData,
          selectedSections,
          narrativeText,
          templateId,
          templateLabel,
          subject,
          message,
          testOnly: true,
          testEmail: testEmail.trim(),
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Greška pri slanju testnog maila.")
      setTestNotice(`Testni e-mail s PDF privitkom poslan je na ${data.sentTo}.`)
      toast.success(`Testni e-mail poslan na ${data.sentTo}`)
    } catch (e: any) {
      setErrorMsg(e.message || "Greška pri slanju testnog maila.")
    } finally {
      setSendingTest(false)
    }
  }

  const handleSendOfficial = async () => {
    if (selectedIds.length === 0) {
      setErrorMsg("Odaberite barem jednog člana tijela društva.")
      return
    }
    setSendingReal(true)
    setErrorMsg("")
    try {
      const res = await fetch("/api/reports/send-board", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate,
          endDate,
          reportType,
          reportData,
          selectedSections,
          narrativeText,
          templateId,
          templateLabel,
          subject,
          message,
          testOnly: false,
          recipientIds: selectedIds,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Greška pri slanju izvješća tijelima društva.")
      toast.success(
        `Izvješće uspješno poslano (${data.sentCount}/${data.totalRecipients} primatelja).`
      )
      onSentSuccess?.()
      onOpenChange(false)
    } catch (e: any) {
      setErrorMsg(e.message || "Greška pri slanju izvješća tijelima društva.")
    } finally {
      setSendingReal(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden gap-0">
        <DialogHeader className="bg-[#1E3A5F] border-b-2 border-[#D97706] text-white px-6 py-4 shrink-0">
          <DialogTitle className="flex items-center gap-2 text-lg font-serif text-white">
            <Mail className="h-5 w-5 text-[#D97706]" />
            Pošalji izvješće tijelima društva (PDF u privitku)
          </DialogTitle>
          <DialogDescription className="text-slate-200 text-xs">
            Službena HRD e-mail obavijest aktivnom sastavu Upravnog odbora i tijela društva s priloženim PDF izvješćem.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-amber-50/60 border-amber-200 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 text-slate-800">
              <FileText className="h-4 w-4 text-[#D97706]" />
              <span>
                Priloženi PDF: <strong className="font-mono">{pdfFileName}</strong> ({selectedSections.length} sekcija)
              </span>
            </div>
            <Badge variant="outline" className="bg-white border-amber-300 text-slate-700">
              {templateLabel}
            </Badge>
          </div>

          {boardCandidates.skippedDnc > 0 && (
            <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50/70 px-3 py-2 text-xs text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              <span>
                {boardCandidates.skippedDnc} član(a) tijela s oznakom „Ne kontaktirati” automatski je isključeno iz slanja.
              </span>
            </div>
          )}

          <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "compose" | "preview")}>
            <TabsList className="grid w-full grid-cols-2 max-w-sm">
              <TabsTrigger value="compose">Sastavi poruku i primatelje</TabsTrigger>
              <TabsTrigger value="preview" className="gap-1.5">
                <Eye className="h-3.5 w-3.5" />
                Vizualni pregled
              </TabsTrigger>
            </TabsList>

            <TabsContent value="compose" className="space-y-4 pt-3">
              <div className="space-y-1.5">
                <Label htmlFor="board-report-subject" className="text-xs font-semibold">
                  Predmet poruke
                </Label>
                <Input
                  id="board-report-subject"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="board-report-msg" className="text-xs font-semibold">
                  Popratni tekst e-maila
                </Label>
                <Textarea
                  id="board-report-msg"
                  rows={8}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  className="text-sm"
                />
              </div>

              <div className="space-y-2 rounded-lg border p-3.5 bg-slate-50/70">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                    <Users className="h-4 w-4 text-[#1E3A5F]" />
                    Primatelji iz aktivnog sastava tijela ({selectedIds.length}/{boardCandidates.eligible.length})
                  </div>
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => setSelectedIds(boardCandidates.eligible.map((r) => r.id))}
                    >
                      Odaberi sve
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs"
                      onClick={() => setSelectedIds([])}
                    >
                      Poništi sve
                    </Button>
                  </div>
                </div>

                {boardCandidates.eligible.length === 0 ? (
                  <p className="text-xs text-red-600">
                    Nema aktivnih članova tijela društva s upisanom e-mail adresom.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto pt-1">
                    {boardCandidates.eligible.map((r) => {
                      const checked = selectedIds.includes(r.id)
                      return (
                        <label
                          key={r.id}
                          className="flex items-start gap-2 rounded-md border bg-white px-2.5 py-1.5 text-xs cursor-pointer hover:bg-slate-50"
                        >
                          <Checkbox
                            checked={checked}
                            onCheckedChange={() => toggleRecipient(r.id)}
                            className="mt-0.5"
                          />
                          <div className="min-w-0">
                            <div className="font-medium text-slate-900 truncate">{r.name}</div>
                            <div className="text-[11px] text-muted-foreground truncate">
                              {r.functionsLabel} • {r.email}
                            </div>
                          </div>
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3 space-y-2">
                <Label className="text-xs font-semibold flex items-center gap-1.5 text-[#1E3A5F]">
                  <FlaskConical className="h-3.5 w-3.5 text-[#D97706]" />
                  Pošalji testni e-mail (s prefiksom [TEST], bez upisa u evidenciju)
                </Label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <Input
                    type="email"
                    placeholder="test@primjer.hr"
                    value={testEmail}
                    onChange={(e) => setTestEmail(e.target.value)}
                    className="h-9 text-sm bg-white"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={sendingTest || sendingReal}
                    onClick={handleSendTest}
                    className="border-[#D97706] text-[#1E3A5F] hover:bg-amber-50 shrink-0 h-9"
                  >
                    {sendingTest ? (
                      <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                    ) : (
                      <FlaskConical className="h-4 w-4 mr-1.5 text-[#D97706]" />
                    )}
                    Pošalji [TEST]
                  </Button>
                </div>
                {testNotice && (
                  <p className="text-xs text-emerald-700 font-medium">{testNotice}</p>
                )}
              </div>
            </TabsContent>

            <TabsContent value="preview" className="pt-3">
              <div className="rounded-lg border overflow-hidden bg-slate-100">
                <iframe
                  title="Pregled e-mail obavijesti"
                  srcDoc={previewHtml}
                  className="w-full h-[460px] bg-white border-0"
                />
              </div>
            </TabsContent>
          </Tabs>

          {errorMsg && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {errorMsg}
            </div>
          )}
        </div>

        <ModalActionFooter
          left={
            <span className="text-xs text-muted-foreground">
              Službeno slanje za {selectedIds.length} primatelja
            </span>
          }
          right={
            <>
              <CloseActionButton
                label="Zatvori prozor"
                onClick={() => onOpenChange(false)}
                disabled={sendingReal}
              />
              <Button
                type="button"
                disabled={sendingReal || sendingTest || selectedIds.length === 0}
                onClick={handleSendOfficial}
                className="rounded-full h-10 px-6 font-bold bg-[#1E3A5F] hover:bg-[#1E3A5F]/90 text-white border border-[#D97706] shadow-md gap-2"
              >
                {sendingReal ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4 text-[#D97706]" />
                )}
                {sendingReal ? "Slanje u tijeku…" : "Pošalji izvješće tijelima"}
              </Button>
            </>
          }
        />
      </DialogContent>
    </Dialog>
  )
}
