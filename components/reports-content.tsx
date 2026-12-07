"use client"

import React, { useState, useEffect, useMemo } from "react"
import Link from "next/link"
import dynamic from "next/dynamic"
import { toast } from "sonner"
import { useSettings } from "@/contexts/settings-context"
import { useAuth } from "@/contexts/auth-context"
import { useMeetings } from "@/contexts/meetings-context"
import { useLectures } from "@/contexts/lectures-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { formatDateDMY, formatDateTimeDMY, isBoardMember } from "@/lib/utils"
import { CloseActionButton, ACTION_BUTTON_STYLES } from "@/components/ui/action-bar"
import { SectionTabsBar } from "@/components/ui/section-tabs"
import { getMemberActionPermissions } from "@/lib/inquiry-permissions"
import {
  DEFAULT_REPORT_SECTIONS,
  REPORT_SECTIONS,
  REPORT_TEMPLATES,
  getReportDatePreset,
  isSectionEnabled,
  resolveTemplateLabel,
  type ReportCompareMode,
  type ReportDatePresetId,
  type ReportSectionKey,
  type ReportTemplateId,
} from "@/lib/report-config"
import { exportReportToExcel } from "@/lib/report-excel"
import { ReportSendBoardDialog } from "@/components/report-send-board-dialog"
import {
  FileText,
  Calendar,
  Download,
  Printer,
  Users,
  DollarSign,
  HeartHandshake,
  Mic,
  Mail,
  Activity,
  RefreshCw,
  Copy,
  Check,
  Inbox,
  Send,
  Paperclip,
  Search,
  CheckCircle2,
  FileDown,
  UserCheck,
  Star,
  FileSearch,
  FileSpreadsheet,
  Sparkles,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  BookOpen,
  FolderKanban,
  Vote,
  Archive,
  ShieldAlert,
  AlertTriangle,
  Bell,
} from "lucide-react"

const ReportsCharts = dynamic(() => import("@/components/reports-charts"), {
  ssr: false,
  loading: () => (
    <div className="h-[180px] rounded-xl border border-border bg-slate-50/70 flex items-center justify-center text-xs text-muted-foreground">
      Učitavanje grafikona i trendova…
    </div>
  ),
})

export function ReportsContent() {
  const { settings } = useSettings()
  const { user } = useAuth()
  const { meetings, reload: reloadMeetings } = useMeetings()
  const { lectures, refreshLectures } = useLectures()
  const { addLog } = useActivityLog()

  // Default: zadnjih mjesec dana do dana izrade izvješća
  const getInitialDates = () => {
    const now = new Date()
    const endY = now.getFullYear()
    const endM = String(now.getMonth() + 1).padStart(2, "0")
    const endD = String(now.getDate()).padStart(2, "0")
    const today = `${endY}-${endM}-${endD}`

    const oneMonthAgo = new Date(now)
    oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1)
    const startY = oneMonthAgo.getFullYear()
    const startM = String(oneMonthAgo.getMonth() + 1).padStart(2, "0")
    const startD = String(oneMonthAgo.getDate()).padStart(2, "0")
    const monthStart = `${startY}-${startM}-${startD}`

    return { monthStart, today }
  }

  const initialDates = getInitialDates()

  const [startDate, setStartDate] = useState(initialDates.monthStart)
  const [endDate, setEndDate] = useState(initialDates.today)
  const [loading, setLoading] = useState(false)
  const [reportData, setReportData] = useState<any | null>(null)
  const [error, setError] = useState("")
  const [copied, setCopied] = useState(false)
  const [viewMode, setViewMode] = useState<"document" | "rawText">("document")
  const [reportType, setReportType] = useState<"summary" | "detailed">("summary")

  // Predlošci, birač sekcija, usporedba i AI narativni sažetak
  const [compareMode, setCompareMode] = useState<ReportCompareMode>("previous")
  const [templateId, setTemplateId] = useState<ReportTemplateId>("assembly")
  const [selectedSections, setSelectedSections] = useState<ReportSectionKey[]>(DEFAULT_REPORT_SECTIONS)
  const [showSectionPicker, setShowSectionPicker] = useState(false)
  const [narrativeText, setNarrativeText] = useState("")
  const [generatingNarrative, setGeneratingNarrative] = useState(false)
  const [narrativeMeta, setNarrativeMeta] = useState<{ fromFallback?: boolean; usedModel?: string } | null>(null)
  const [showSendBoardDialog, setShowSendBoardDialog] = useState(false)

  const canSendToBoard = useMemo(() => {
    if (!user) return false
    const r = String(user.role || "").toLowerCase()
    if (r === "admin" || r === "moderator") return true
    if (getMemberActionPermissions(user).obavijest_tijelima) return true
    return Boolean(!(user as any).deceased && !(user as any).expelled && isBoardMember(user))
  }, [user])

  const showSec = (key: ReportSectionKey) => isSectionEnabled(selectedSections, key)
  const activeTemplateLabel = resolveTemplateLabel(templateId)

  // PDF Export & Prikvačivanje sjednici / predavanju
  const [generatingPdf, setGeneratingPdf] = useState(false)
  const [showAttachDialog, setShowAttachDialog] = useState(false)
  const [pdfJustGenerated, setPdfJustGenerated] = useState(false)
  const [attachTargetType, setAttachTargetType] = useState<"meeting" | "lecture">("meeting")
  const [selectedTargetId, setSelectedTargetId] = useState<number | null>(null)
  const [targetSearch, setTargetSearch] = useState("")
  const [documentName, setDocumentName] = useState("")
  const [attachingPdf, setAttachingPdf] = useState(false)
  const [attachSuccess, setAttachSuccess] = useState<{
    targetType: "meeting" | "lecture"
    targetTitle: string
    fileName: string
  } | null>(null)
  const [attachError, setAttachError] = useState("")

  const fetchReport = async (
    start = startDate,
    end = endDate,
    compare: ReportCompareMode = compareMode
  ) => {
    if (!start || !end) return
    setLoading(true)
    setError("")
    try {
      const res = await fetch(
        `/api/reports/period-summary?startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(
          end
        )}&compare=${encodeURIComponent(compare)}`
      )
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Greška pri dohvaćanju izvješća.")
      setReportData(data)
    } catch (e: any) {
      setError(e.message || "Neuspjelo učitavanje izvješća.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchReport(startDate, endDate, compareMode)
  }, [])

  const applyPreset = (preset: ReportDatePresetId) => {
    const { startDate: s, endDate: e } = getReportDatePreset(preset)
    setStartDate(s)
    setEndDate(e)
    fetchReport(s, e, compareMode)
  }

  const applyTemplate = (id: Exclude<ReportTemplateId, "custom">) => {
    const tpl = REPORT_TEMPLATES.find((t) => t.id === id)
    if (!tpl) return
    setTemplateId(id)
    setSelectedSections([...tpl.sections])
    setReportType(tpl.recommendedType)
  }

  const toggleSection = (key: ReportSectionKey) => {
    setTemplateId("custom")
    setSelectedSections((prev) => {
      const exists = prev.includes(key)
      if (exists) {
        if (prev.length <= 1) return prev
        return prev.filter((k) => k !== key)
      }
      return [...prev, key]
    })
  }

  const handleGenerateNarrative = async () => {
    if (!reportData) return
    setGeneratingNarrative(true)
    try {
      const res = await fetch("/api/reports/narrative", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startDate,
          endDate,
          reportData,
          templateLabel: activeTemplateLabel,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || "Greška pri generiranju sažetka.")
      setNarrativeText(data.narrative || "")
      setNarrativeMeta({ fromFallback: data.fromFallback, usedModel: data.usedModel })
      if (!selectedSections.includes("narrative")) {
        setSelectedSections((prev) => ["narrative", ...prev])
      }
      toast.success(
        data.fromFallback
          ? "Sažetak za zapisnik pripremljen iz provjerenih brojki."
          : "AI sažetak za zapisnik uspješno generiran."
      )
    } catch (e: any) {
      toast.error(e.message || "Neuspjelo generiranje sažetka.")
    } finally {
      setGeneratingNarrative(false)
    }
  }

  const handleExportExcel = () => {
    if (!reportData) return
    try {
      const fileName = exportReportToExcel({
        reportData,
        startDate,
        endDate,
        reportType,
        selectedSections,
        narrativeText,
        templateId,
        templateLabel: activeTemplateLabel,
      })
      toast.success(`Excel radna knjiga (${fileName}) uspješno preuzeta.`)
    } catch (e: any) {
      toast.error(e?.message || "Greška pri izvozu u Excel.")
    }
  }

  const openAttachModal = (fromPdfGeneration = false) => {
    setPdfJustGenerated(fromPdfGeneration)
    setAttachSuccess(null)
    setAttachError("")
    const typeLabel = reportType === "summary" ? "Sumarno izvješće" : "Detaljno izvješće"
    setDocumentName(`${typeLabel} o radu (${formatDateDMY(startDate)} - ${formatDateDMY(endDate)}).pdf`)
    if (!selectedTargetId) {
      if (meetings && meetings.length > 0) {
        const sorted = [...meetings].sort((a, b) => (b.date || "").localeCompare(a.date || ""))
        setSelectedTargetId(sorted[0].id)
        setAttachTargetType("meeting")
      } else if (lectures && lectures.length > 0) {
        const sorted = [...lectures].sort((a, b) => (b.date || "").localeCompare(a.date || ""))
        setSelectedTargetId(sorted[0].id)
        setAttachTargetType("lecture")
      }
    }
    setShowAttachDialog(true)
  }

  const handleGeneratePdf = async () => {
    if (!reportData) return
    setGeneratingPdf(true)
    setError("")
    try {
      const res = await fetch("/api/reports/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "download",
          startDate,
          endDate,
          generatedBy: user?.name || "Administrator",
          generatedByRole: user?.role || "admin",
          reportType,
          reportData,
          selectedSections,
          narrativeText,
          templateId,
          templateLabel: activeTemplateLabel,
        }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.error || "Greška pri generiranju PDF dokumenta.")
      }
      const blob = await res.blob()
      const url = window.URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `Izvjesce_HRD_${reportType === "summary" ? "Sumarno" : "Detaljno"}_${startDate}_do_${endDate}.pdf`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      window.URL.revokeObjectURL(url)

      // Nakon generiranja PDF-a ponudi opciju prikvačivanja sjednici ili predavanju
      openAttachModal(true)
    } catch (e: any) {
      setError(e.message || "Neuspjelo generiranje PDF-a.")
    } finally {
      setGeneratingPdf(false)
    }
  }

  const handleAttachPdfToEvent = async () => {
    if (!reportData || !selectedTargetId) {
      setAttachError("Molimo odaberite sjednicu ili predavanje s popisa.")
      return
    }
    setAttachingPdf(true)
    setAttachError("")
    setAttachSuccess(null)
    try {
      const res = await fetch("/api/reports/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "attach",
          targetType: attachTargetType,
          targetId: selectedTargetId,
          documentName:
            documentName.trim() ||
            `${reportType === "summary" ? "Sumarno" : "Detaljno"} izvješće o radu (${formatDateDMY(startDate)} - ${formatDateDMY(endDate)}).pdf`,
          startDate,
          endDate,
          generatedBy: user?.name || "Administrator",
          generatedByRole: user?.role || "admin",
          reportType,
          reportData,
          selectedSections,
          narrativeText,
          templateId,
          templateLabel: activeTemplateLabel,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || "Greška pri prikvačivanju PDF dokumenta.")
      }

      if (attachTargetType === "meeting") {
        await reloadMeetings()
      } else {
        await refreshLectures()
      }

      if (user) {
        addLog({
          userId: user.id.toString(),
          userName: user.name,
          userRole: user.role,
          action: attachTargetType === "meeting" ? "Ažuriranje sjednice" : "Ažuriranje predavanja",
          details: `Prikvačeno PDF izvješće (${data.attachment?.name || "Izvješće.pdf"}) na ${
            attachTargetType === "meeting" ? "sjednicu" : "predavanje"
          }: ${data.targetTitle}`,
        })
      }

      setAttachSuccess({
        targetType: attachTargetType,
        targetTitle: data.targetTitle,
        fileName: data.attachment?.name || documentName,
      })
    } catch (e: any) {
      setAttachError(e.message || "Greška pri prikvačivanju PDF dokumenta.")
    } finally {
      setAttachingPdf(false)
    }
  }

  const handlePrint = () => {
    if (viewMode !== "document") {
      setViewMode("document")
      setTimeout(() => {
        window.print()
        openAttachModal(true)
      }, 150)
    } else {
      window.print()
      openAttachModal(true)
    }
  }

  const filteredTargets = useMemo(() => {
    const q = targetSearch.trim().toLowerCase()
    if (attachTargetType === "meeting") {
      const sorted = [...(meetings || [])].sort((a, b) => (b.date || "").localeCompare(a.date || ""))
      if (!q) return sorted
      return sorted.filter(
        (m) =>
          (m.title || "").toLowerCase().includes(q) ||
          (m.type || "").toLowerCase().includes(q) ||
          formatDateDMY(m.date).toLowerCase().includes(q)
      )
    } else {
      const sorted = [...(lectures || [])].sort((a, b) => (b.date || "").localeCompare(a.date || ""))
      if (!q) return sorted
      return sorted.filter(
        (l) =>
          (l.title || "").toLowerCase().includes(q) ||
          (l.city || "").toLowerCase().includes(q) ||
          (l.location || "").toLowerCase().includes(q) ||
          formatDateDMY(l.date).toLowerCase().includes(q)
      )
    }
  }, [attachTargetType, meetings, lectures, targetSearch])

  // Generiranje cjelovitog čistog teksta izvješća za međuspremnik ili tekstualni prikaz
  const generateRawTextReport = () => {
    if (!reportData) return ""
    const s = reportData.summary
    const d = reportData.details
    const sep = "================================================================================"
    const subsep = "--------------------------------------------------------------------------------"
    const reactivatedList = Array.isArray(d.reactivatedMembers) ? d.reactivatedMembers : []

    let out = `${sep}\n`
    out += `HRVATSKO RODOSLOVNO DRUŠTVO "PAVAO RITTER VITEZOVIĆ" ZAGREB\n`
    out += reportType === "summary"
      ? `SLUŽBENO SUMARNO PERIODIČKO IZVJEŠĆE O RADU I POSLOVANJU\n`
      : `SLUŽBENO DETALJNO PERIODIČKO IZVJEŠĆE O RADU I POSLOVANJU\n`
    out += `Izvještajno razdoblje: ${formatDateDMY(startDate)} do ${formatDateDMY(endDate)}\n`
    out += `Datum izrade: ${formatDateTimeDMY(reportData.generatedAt)}\n`
    out += `Izradio/la: ${user?.name || "Administrator"} (${user?.role || "admin"})\n`
    out += `Predložak: ${activeTemplateLabel}\n`
    out += `${sep}\n\n`

    if (showSec("narrative") && narrativeText.trim()) {
      out += `UVODNI SAŽETAK ZA ZAPISNIK\n`
      out += `${subsep}\n`
      out += `${narrativeText.trim()}\n\n`
    }

    out += `I. SAŽETAK KLJUČNIH POKAZATELJA (STATISTIČKI PREGLED)\n`
    out += `${subsep}\n`
    out += `• Novi članovi učlanjeni u razdoblju: ${s.newMembersCount}\n`
    out += `• Ponovno aktivirani članovi (ranije neaktivni ili ispisani): ${s.reactivatedMembersCount || 0} (Iz ispisanih/neaktivnih: ${s.reactivatedFromInactiveCount || 0}, Iz duga članarine: ${s.reactivatedFromOverdueCount || 0})\n`
    out += `• Ukupno registriranih članova na kraju razdoblja: ${s.totalMembers} (Aktivni: ${s.activeMembers}, Dug članarine: ${s.overdueMembers}, Ispisani/neaktivni: ${s.inactiveExpelledMembers || 0}, Preminuli: ${s.deceasedMembers || 0})\n`
    out += `• Prikupljene članarine: ${Number(s.paymentsTotalAmount || 0).toFixed(2)} EUR (kroz ${s.paymentsCount} uplata od ${s.uniquePayingMembersCount ?? s.paymentsCount} članova)\n`
    out += `• Prikupljene donacije: ${Number(s.donationsTotalAmount || 0).toFixed(2)} EUR (kroz ${s.donationsCount} uplata; Članovi: ${s.memberDonationsCount || 0} / Vanjski: ${s.externalDonationsCount || 0})\n`
    out += `• UKUPNI OSTVARENI PRIHODI: ${Number(s.totalRevenue || 0).toFixed(2)} EUR\n`
    out += `• Održane sjednice Odbora i Skupštine: ${s.meetingsCount}\n`
    out += `• Održana predavanja i druženja: ${s.lecturesCount}\n`
    out += `• UKUPNO PRIMLJENIH E-MAILOVA: ${s.receivedEmailsCount}\n`
    out += `• UKUPNO POSLANIH E-MAILOVA: ${s.sentEmailsCount}\n`
    out += `• Poslanih podsjetnika i opomena za članarinu: ${s.paymentRemindersSent}\n\n`

    if (reportType === "summary") {
      out += `II. SAŽETAK ČLANSTVA I PONOVNIH AKTIVACIJA\n`
      out += `${subsep}\n`
      out += `• Aktivni članovi (podmireno / počasni / oslobođeni): ${s.activeMembers}\n`
      out += `• Članovi s dugom članarine: ${s.overdueMembers}\n`
      out += `• Ispisani / neaktivni članovi (bez preminulih): ${s.inactiveExpelledMembers || 0}\n`
      out += `• Novoupisani članovi u razdoblju: ${s.newMembersCount}\n`
      out += `• Ponovno aktivirani članovi u razdoblju: ${s.reactivatedMembersCount || 0}\n`
      if (reactivatedList.length > 0) {
        out += `  Popis ponovno aktiviranih:\n`
        reactivatedList.forEach((r: any, idx: number) => {
          out += `  ${idx + 1}. ${r.name} — ${r.previousStatus} → ${formatDateDMY(r.reactivatedAt)} (${r.method === "uplata" ? `${Number(r.paymentAmount || 0).toFixed(2)} EUR` : "Ručno"})\n`
        })
      }
      out += `\n`

      const byResearcher = Array.isArray(d.inquiriesByResearcher) ? d.inquiriesByResearcher : []
      const fb = d.inquiryFeedback || {}
      out += `III. SAŽETAK DJELOVANJA PO MODULIMA\n`
      out += `${subsep}\n`
      out += `• Rodoslovni upiti građana: zaprimljeno ${s.inquiriesCount || 0}, proslijeđeno istraživačima ${s.forwardedInquiriesCount || 0}, još u postupku ${s.inProgressInquiriesCount || 0} (u radu: ${s.activeInProgressInquiriesCount || 0}, čeka dodjelu: ${s.unassignedInquiriesCount || 0}), završeno ${s.completedInquiriesCount || 0}\n`
      if (byResearcher.length > 0) {
        out += `  Raspodjela proslijeđenih upita po istraživačima:\n`
        byResearcher.forEach((rg: any, idx: number) => {
          out += `  ${idx + 1}. ${rg.researcherName}: ukupno ${rg.totalAssigned} (u postupku: ${rg.inProgressCount}, završeno: ${rg.completedCount})\n`
        })
      }
      out += `• Anketa zadovoljstva korisnika (nakon istraživanja): poslano ${s.feedbackSentCount ?? fb.totalSent ?? 0}, ispunjeno ${s.feedbackSubmittedCount ?? fb.totalSubmitted ?? 0} (${s.feedbackResponseRatePct ?? fb.responseRatePct ?? 0}%), prosječna ocjena ${s.feedbackSubmittedCount ? `${Number(s.feedbackOverallAverage || 0).toFixed(2)}/5` : "—"}, spremno financijski podržati (Da): ${s.feedbackFinancialSupportYesCount ?? 0}\n`
      out += `• Projekti društva: ${s.projectsCount || 0} (Aktivno: ${s.activeProjectsCount ?? s.projectsCount ?? 0})\n`
      out += `• Knjižnica: ${s.newBooksCount || 0} novih knjiga, ${s.newJournalsCount || 0} časopisa\n`
      out += `• Elektronička glasovanja: ${s.votesCount || 0}\n`
      out += `• Online dopune podataka: zamolbe ${s.dataRequestsSentCount || 0}, predano ${s.submittedMemberFormsCount || 0}\n`
      out += `• Dnevnik rada sustava: ${d.totalLogsCount ?? 0} operacija | Nadogradnje aplikacije: ${s.appVersionsCount || 0}\n\n`

      out += `${sep}\n`
      out += `OVJERA I POTPIS:\n\n\n`
      out += `Za Hrvatsko rodoslovno društvo "Pavao Ritter Vitezović":\n\n`
      out += `____________________________        ____________________________\n`
      out += `Predsjednik društva                 Tajnik / Administrator (${user?.name || "Administrator"})\n`
      out += `${sep}\n`
      return out
    }

    out += `II. DETALJAN POPIS NOVIH ČLANOVA (${d.newMembers.length})\n`
    out += `${subsep}\n`
    if (d.newMembers.length === 0) {
      out += `U odabranom razdoblju nije bilo novih upisa članova.\n\n`
    } else {
      d.newMembers.forEach((m: any, idx: number) => {
        const join = formatDateDMY(m.joinDate || m.created_at)
        out += `${idx + 1}. ${m.name} | Matica: ${m.registryNumber || "—"} | Iskaznica: ${m.membershipNumber || "—"} | Email: ${m.email || "—"} | Tel: ${m.phone || "—"} | Datum: ${join} | Status: ${m.status_clana || "AKTIVAN"}\n`
      })
      out += `\n`
    }

    out += `II-B. PONOVNO AKTIVIRANI ČLANOVI (${reactivatedList.length})\n`
    out += `${subsep}\n`
    if (reactivatedList.length === 0) {
      out += `U odabranom razdoblju nije bilo ponovno aktiviranih članova iz neaktivnog ili ispisanog statusa.\n\n`
    } else {
      reactivatedList.forEach((r: any, idx: number) => {
        out += `${idx + 1}. ${r.name} | Matica: ${r.registryNumber || r.membershipNumber || "—"} | Raniji status: ${r.previousStatus} | Reaktiviran: ${formatDateDMY(r.reactivatedAt)} | ${r.reason} | ${r.method === "uplata" ? `${Number(r.paymentAmount || 0).toFixed(2)} EUR` : "Ručna reaktivacija"}\n`
      })
      out += `\n`
    }

    out += `III. EVIDENCIJA UPLATA ČLANARINA (${d.payments.length})\n`
    out += `${subsep}\n`
    if (d.payments.length === 0) {
      out += `U odabranom razdoblju nema evidentiranih uplata članarina.\n\n`
    } else {
      d.payments.forEach((p: any, idx: number) => {
        const dt = formatDateDMY(p.date || p.created_at)
        out += `${idx + 1}. Datum: ${dt} | Član: ${p.memberName || `Član #${p.memberId}`} | Matica: ${p.registryNumber || "—"} | Iznos: ${Number(p.amount).toFixed(2)} EUR | Napomena: ${p.note || "Godišnja članarina"}\n`
      })
      out += `UKUPAN ZBROJ UPLATA ČLANARINA: ${s.paymentsTotalAmount.toFixed(2)} EUR\n\n`
    }

    out += `IV. EVIDENCIJA DONACIJA (${d.donations.length})\n`
    out += `${subsep}\n`
    if (d.donations.length === 0) {
      out += `U odabranom razdoblju nema evidentiranih donacija.\n\n`
    } else {
      d.donations.forEach((dn: any, idx: number) => {
        const dt = formatDateDMY(dn.donated_at)
        out += `${idx + 1}. Datum: ${dt} | Donator: ${dn.name} | Grad: ${dn.city || "—"} | Email: ${dn.email || "—"} | Iznos: ${Number(dn.donated_amount).toFixed(2)} EUR | Bilješka: ${dn.donation_note || "Podrška radu"}\n`
      })
      out += `UKUPAN ZBROJ DONACIJA: ${s.donationsTotalAmount.toFixed(2)} EUR\n\n`
    }

    out += `V. ODRŽANE SJEDNICE I GLASOVANJA (${d.meetings.length})\n`
    out += `${subsep}\n`
    if (d.meetings.length === 0) {
      out += `U odabranom razdoblju nije bilo sjednica.\n\n`
    } else {
      d.meetings.forEach((m: any, idx: number) => {
        out += `${idx + 1}. Datum: ${formatDateDMY(m.date)} ${m.start_time || ""} | Naziv: ${m.title} | Tip: ${m.type || "redovna"} | Lokacija: ${m.location || "Sjedište društva"} | Status: ${m.status || "održano"}\n`
      })
      out += `\n`
    }

    out += `VI. ODRŽANA PREDAVANJA I DRUŽENJA (${d.lectures.length})\n`
    out += `${subsep}\n`
    if (d.lectures.length === 0) {
      out += `U odabranom razdoblju nije bilo predavanja.\n\n`
    } else {
      d.lectures.forEach((l: any, idx: number) => {
        out += `${idx + 1}. Datum: ${formatDateDMY(l.date)} ${l.start_time || ""} | Naslov: ${l.title} | Predavač/Domaćin: ${l.host || "—"} | Lokacija: ${l.location || "Sjedište društva"} | Status: ${l.status || "održano"}\n`
      })
      out += `\n`
    }

    out += `VII. E-MAIL KOMUNIKACIJA I KORESPONDENCIJA\n`
    out += `${subsep}\n`
    out += `• Službeni sandučić: ${s.gmailMailbox || "Google Workspace Gmail"}\n`
    out += `• Broj primljenih e-mailova u razdoblju: ${s.receivedEmailsCount}\n`
    out += `• Broj poslanih e-mailova u razdoblju: ${s.sentEmailsCount}\n`
    out += `• Poslane obavijesti i opomene za članarinu: ${s.paymentRemindersSent}\n`
    out += `• Poslane rođendanske čestitke: ${s.birthdayEmailsSentCount || 0}\n`
    out += `• Poslane pozivnice za sustav: ${s.invitationsSentCount || 0}\n`
    out += `• Poslane zamolbe za dopunu podataka (Link + PDF): ${s.dataRequestsSentCount || 0}\n`
    if (d.mailSendersStats && d.mailSendersStats.length > 0) {
      out += `• Pregled poslanih e-mailova po korisnicima aplikacije:\n`
      d.mailSendersStats.forEach((st: any) => {
        out += `  - ${st.user_name} (${st.user_role || "korisnik"}): ${st.count} mail(ova) [${st.action_type === "reply" ? "odgovori" : "nove poruke"}]\n`
      })
    }
    out += `\n`

    out += `VII-B. PRIKUPLJENI PODACI ČLANOVA, PROJEKTI, UPITI, KNJIŽNICA I GLASOVANJA\n`
    out += `${subsep}\n`
    out += `• Popunjene i predane online forme za dopunu podataka u razdoblju: ${s.submittedMemberFormsCount || 0} (pogledano: ${s.viewedMemberFormsCount || 0})\n`
    if (d.submittedMemberForms && d.submittedMemberForms.length > 0) {
      d.submittedMemberForms.forEach((f: any, idx: number) => {
        out += `  ${idx + 1}. ${f.name} — predano: ${formatDateTimeDMY(f.submittedAt)} | Dopunjena polja: ${(f.updatedFields || []).join(", ") || "potvrđeni podaci"}\n`
      })
    }
    if (d.completeness) {
      const c = d.completeness
      out += `• Stanje popunjenosti baze članova (od ukupno ${c.total} članova): OIB (${c.withOib}), Datum rođenja (${c.withBirthDate}), Mjesto rođenja (${c.withBirthPlace}), Telefon/Mobitel (${c.withPhone}), Zanimanje (${c.withOccupation}), Radno iskustvo (${c.withWorkExperience}), Vještine (${c.withHobbiesSkills}), Strani jezici (${c.withForeignLanguages}), Područja istraživanja (${c.withResearchAreas})\n`
    }
    out += `• Rodoslovni upiti građana u razdoblju: zaprimljeno ${s.inquiriesCount || 0}, proslijeđeno istraživačima ${s.forwardedInquiriesCount || 0}, još u postupku ${s.inProgressInquiriesCount || 0} (u radu: ${s.activeInProgressInquiriesCount || 0}, čeka dodjelu: ${s.unassignedInquiriesCount || 0}), završeno ${s.completedInquiriesCount || 0}\n`
    const detByResearcher = Array.isArray(d.inquiriesByResearcher) ? d.inquiriesByResearcher : []
    if (detByResearcher.length > 0) {
      out += `  Raspodjela proslijeđenih upita po istraživačima:\n`
      detByResearcher.forEach((rg: any, idx: number) => {
        out += `  - ${idx + 1}. ${rg.researcherName}: proslijeđeno ${rg.totalAssigned} (u postupku: ${rg.inProgressCount}, završeno: ${rg.completedCount})\n`
      })
    }
    if (d.inquiries && d.inquiries.length > 0) {
      out += `  Popis zaprimljenih upita:\n`
      d.inquiries.forEach((inq: any, idx: number) => {
        const fbTag = inq.feedback?.submitted_at
          ? ` | Anketa: ${Number(inq.feedback.average_rating || 0).toFixed(2)}/5`
          : inq.feedback?.sent_at
          ? ` | Anketa: poslana`
          : ""
        out += `  ${idx + 1}. #${inq.id} (${formatDateDMY(inq.inquiry_date || inq.created_at)}) ${inq.requester_name}: "${inq.subject}" | Status: ${inq.statusLabel || inq.status} | Istraživač: ${inq.assigned_to_name || "—"}${fbTag}\n`
      })
    }
    const detFb = d.inquiryFeedback || {}
    const detFin = detFb.financialSupport || {}
    out += `• Anketa zadovoljstva korisnika (nakon istraživanja): poslano ${detFb.totalSent ?? s.feedbackSentCount ?? 0}, otvoreno ${detFb.totalOpened ?? 0}, ispunjeno ${detFb.totalSubmitted ?? s.feedbackSubmittedCount ?? 0} (${detFb.responseRatePct ?? s.feedbackResponseRatePct ?? 0}%), prosječna ocjena: ${(detFb.totalSubmitted ?? s.feedbackSubmittedCount) ? `${Number(detFb.overallAverage ?? s.feedbackOverallAverage ?? 0).toFixed(2)}/5` : "—"}\n`
    if (Array.isArray(detFb.questionAverages) && (detFb.totalSubmitted || 0) > 0) {
      detFb.questionAverages.forEach((qa: any) => {
        out += `  - ${qa.shortTitle}: ${qa.count > 0 ? `${Number(qa.average || 0).toFixed(2)}/5 (${qa.count} ocj.)` : "—"}\n`
      })
      out += `  - Spremnost financijski podržati rad Društva: Da=${detFin.da ?? 0}, Možda=${detFin.mozda ?? 0}, Ne=${detFin.ne ?? 0}, Poslane upute za uplatu=${detFin.paymentInfoSentCount ?? 0}\n`
    }
    out += `• Aktivni projekti društva: ${s.activeProjectsCount ?? 0}/${s.projectsCount || 0} | Knjižnica: ${s.newBooksCount || 0} novih knjiga (${d.libraryStats?.digitizedBooksCount || 0} digitalizirano), ${s.newJournalsCount || 0} časopisa | Glasovanja: ${s.votesCount || 0}\n`
    out += `• Zatvoreni istraživački upiti u razdoblju: ${s.inquiriesClosedInPeriodCount || 0}${s.avgResolutionDays !== null && s.avgResolutionDays !== undefined ? ` (prosj. trajanje: ${s.avgResolutionDays} dana)` : ""}\n`
    out += `• Arhiv kontaktiranja članova: ${s.archiveContactedInPeriodCount || 0} u razdoblju | Obavijesti tijelima: ${s.boardAnnouncementsCount || 0}\n`
    out += `• Tijela društva: ${s.activeBoardMembersCount || 0} aktivnih članova | Mandati pred istekom (60 d.): ${s.expiringMandatesCount || 0} | Ne kontaktirati: ${s.doNotContactCount || 0} | Smeće: ${s.trashedInPeriodCount || 0}\n\n`

    out += `VII-C. PROMJENE I NADOGRADNJE U APLIKACIJI („SUSTAV RODOSLOVAC”) U TRAŽENOM RAZDOBLJU\n`
    out += `${subsep}\n`
    if (!d.appChangesInPeriod || d.appChangesInPeriod.length === 0) {
      out += `U odabranom razdoblju nema zabilježenih novih verzija u dnevniku promjena.\n\n`
    } else {
      d.appChangesInPeriod.forEach((ver: any) => {
        out += `• Verzija ${ver.version} (${ver.dateLabel}) — ${ver.title}:\n`
        ;(ver.changes || []).forEach((ch: any) => {
          out += `  - [${String(ch.type || "").toUpperCase()}] ${ch.text}\n`
        })
      })
      out += `\n`
    }

    const totalOps = d.totalLogsCount ?? (d.recentLogs?.length || 0)
    out += `VIII. SAŽETAK KLJUČNIH OPERACIJA I AKTIVNOSTI SUSTAVA (UKUPNO: ${totalOps} OPERACIJA)\n`
    out += `${subsep}\n`
    if (totalOps === 0) {
      out += `Nema zabilježenih zapisa aktivnosti u odabranom razdoblju.\n\n`
    } else {
      if (d.logsSummaryByUser && d.logsSummaryByUser.length > 0) {
        out += `A) Pregled rada po korisnicima / administratorima:\n`
        d.logsSummaryByUser.forEach((u: any, idx: number) => {
          const actionsText = (u.topActions || []).map((a: any) => `${a.action} (${a.count}×)`).join(", ")
          out += `  ${idx + 1}. ${u.userName} (${u.userRole || "korisnik"}) — Ukupno: ${u.totalCount} radnji | Zadnje: ${formatDateTimeDMY(u.lastTimestamp)}\n`
          out += `     Operacije: ${actionsText}\n`
        })
        out += `\n`
      }
      if (d.logsSummaryByAction && d.logsSummaryByAction.length > 0) {
        out += `B) Sažetak po vrstama operacija u sustavu:\n`
        d.logsSummaryByAction.forEach((act: any, idx: number) => {
          out += `  ${idx + 1}. ${act.action} [${act.category}]: ${act.count}× | Izvršitelji: ${(act.users || []).join(", ")} | Zadnje: ${formatDateTimeDMY(act.lastTimestamp)}\n`
        })
        out += `\n`
      }
    }

    out += `${sep}\n`
    out += `OVJERA I POTPIS:\n\n\n`
    out += `Za Hrvatsko rodoslovno društvo "Pavao Ritter Vitezović":\n\n`
    out += `____________________________        ____________________________\n`
    out += `Predsjednik društva                 Tajnik / Administrator (${user?.name || "Administrator"})\n`
    out += `${sep}\n`

    return out
  }

  const handleCopyText = async () => {
    const txt = generateRawTextReport()
    if (!txt) return
    try {
      await navigator.clipboard.writeText(txt)
      setCopied(true)
      setTimeout(() => setCopied(false), 3000)
    } catch (e) {
      console.error("Neuspjelo kopiranje:", e)
    }
  }

  const handleExportCsv = () => {
    if (!reportData) return
    const s = reportData.summary
    const d = reportData.details
    const reactivatedList = Array.isArray(d.reactivatedMembers) ? d.reactivatedMembers : []
    const byResearcherCsv = Array.isArray(d.inquiriesByResearcher) ? d.inquiriesByResearcher : []
    const fbCsv = d.inquiryFeedback || {}
    const fbFinCsv = fbCsv.financialSupport || {}

    const summaryRows = [
      ["HRVATSKO RODOSLOVNO DRUŠTVO 'PAVAO RITTER VITEZOVIĆ'"],
      [
        reportType === "summary"
          ? "SLUŽBENO SUMARNO IZVJEŠĆE O RADU I POSLOVANJU"
          : "SLUŽBENO DETALJNO IZVJEŠĆE O RADU I POSLOVANJU",
        `Period: ${formatDateDMY(startDate)} do ${formatDateDMY(endDate)}`,
      ],
      ["Generirano:", formatDateTimeDMY(reportData.generatedAt)],
      ["Izradio:", `${user?.name || "Administrator"} (${user?.role || "admin"})`],
      [],
      ["1. STATISTIČKI POKAZATELJI", "KOLIČINA / IZNOS"],
      ["Novi članovi učlanjeni u periodu", s.newMembersCount],
      ["Ponovno aktivirani članovi (ukupno)", s.reactivatedMembersCount || 0],
      ["— od toga bili ispisani / neaktivni", s.reactivatedFromInactiveCount || 0],
      ["— od toga bili s dugom članarine", s.reactivatedFromOverdueCount || 0],
      ["Ukupno članova u bazi", s.totalMembers],
      ["Aktivni članovi (podmireno)", s.activeMembers],
      ["Članovi s dugom članarine", s.overdueMembers],
      ["Ispisani / neaktivni članovi", s.inactiveExpelledMembers || 0],
      ["Preminuli članovi", s.deceasedMembers || 0],
      ["Broj uplata članarina", s.paymentsCount],
      ["Jedinstveni članovi koji su uplatili članarinu", s.uniquePayingMembersCount ?? s.paymentsCount],
      ["Ukupan iznos članarina (EUR)", Number(s.paymentsTotalAmount || 0).toFixed(2)],
      ["Broj donacija", s.donationsCount],
      ["Donacije članova Društva (EUR)", Number(s.memberDonationsTotalAmount || 0).toFixed(2)],
      ["Donacije vanjskih osoba/tvrtki (EUR)", Number(s.externalDonationsTotalAmount || 0).toFixed(2)],
      ["Ukupan iznos donacija (EUR)", Number(s.donationsTotalAmount || 0).toFixed(2)],
      ["UKUPAN PRIHOD (EUR)", Number(s.totalRevenue || 0).toFixed(2)],
      ["Održane sjednice", s.meetingsCount],
      ["Održana predavanja", s.lecturesCount],
      ["Rodoslovni upiti — zaprimljeno u razdoblju", s.inquiriesCount || 0],
      ["Rodoslovni upiti — zatvoreno u razdoblju", s.inquiriesClosedInPeriodCount || 0],
      ["Rodoslovni upiti — prosječno trajanje rješavanja (dani)", s.avgResolutionDays ?? "—"],
      ["Rodoslovni upiti — proslijeđeno istraživačima", s.forwardedInquiriesCount || 0],
      ["Rodoslovni upiti — još u postupku (u radu / čeka)", s.inProgressInquiriesCount || 0],
      ["Rodoslovni upiti — završeno / zatvoreno (iz zaprimljenih)", s.completedInquiriesCount || 0],
      ["Stopa naplativosti članarina (%)", s.collectionRatePct ?? 0],
      ["Podsjetnici za članarinu (1. opomena / 2. ljudski)", `${s.firstPaymentRemindersSent || 0} / ${s.secondPaymentRemindersSent || 0}`],
      ["Projekti (aktivni / ukupno)", `${s.activeProjectsCount || 0} / ${s.projectsCount || 0}`],
      ["Knjižnica — nove knjige / časopisi / digitalizirano ukupno", `${s.newBooksCount || 0} / ${s.newJournalsCount || 0} / ${d.libraryStats?.digitizedBooksCount || 0}`],
      ["Provedena glasovanja i ankete", s.votesCount || 0],
      ["Arhiv — kontaktirano članova u razdoblju", s.archiveContactedInPeriodCount || 0],
      ["Obavijesti tijelima društva poslane u razdoblju", s.boardAnnouncementsCount || 0],
      ["Mandati pred istekom (60 dana) / Ne kontaktirati", `${s.expiringMandatesCount || 0} / ${s.doNotContactCount || 0}`],
      ["Anketa zadovoljstva — poslano upita", s.feedbackSentCount ?? fbCsv.totalSent ?? 0],
      ["Anketa zadovoljstva — ispunjeno", s.feedbackSubmittedCount ?? fbCsv.totalSubmitted ?? 0],
      ["Anketa zadovoljstva — stopa odgovora (%)", s.feedbackResponseRatePct ?? fbCsv.responseRatePct ?? 0],
      ["Anketa zadovoljstva — prosječna ocjena (1-5)", s.feedbackSubmittedCount ? Number(s.feedbackOverallAverage || 0).toFixed(2) : "—"],
      ["Anketa zadovoljstva — financijska podrška (Da)", s.feedbackFinancialSupportYesCount ?? fbFinCsv.da ?? 0],
      ["Primljeni e-mailovi", s.receivedEmailsCount],
      ["Poslani e-mailovi", s.sentEmailsCount],
      ["Poslane opomene za članarinu", s.paymentRemindersSent],
    ]

    const detailedRows = reportType === "summary" ? [] : [
      [],
      ["2. POPIS NOVIH ČLANOVA"],
      ["R.br.", "Ime i prezime", "E-mail", "Telefon", "Matica", "Broj iskaznice", "Datum učlanjenja", "Status"],
      ...d.newMembers.map((m: any, i: number) => [
        i + 1,
        m.name,
        m.email || "",
        m.phone || "",
        m.registryNumber || "",
        m.membershipNumber || "",
        formatDateDMY(m.joinDate || m.created_at, ""),
        m.status_clana || "AKTIVAN"
      ]),
      [],
      ["2B. PONOVNO AKTIVIRANI ČLANOVI"],
      ["R.br.", "Ime i prezime", "Matica", "Prethodni status", "Datum reaktivacije", "Način", "Iznos (EUR)", "Obrazloženje"],
      ...reactivatedList.map((r: any, i: number) => [
        i + 1,
        r.name,
        r.registryNumber || r.membershipNumber || "",
        r.previousStatus,
        formatDateDMY(r.reactivatedAt, ""),
        r.method === "uplata" ? "Uplata članarine" : "Ručna reaktivacija",
        Number(r.paymentAmount || 0).toFixed(2),
        r.reason || "",
      ]),
      [],
      ["3. UPLATE ČLANARINA"],
      ["R.br.", "Datum uplate", "Član", "Matica", "Iznos (EUR)", "Napomena"],
      ...d.payments.map((p: any, i: number) => [
        i + 1,
        formatDateDMY(p.date || p.created_at, ""),
        p.memberName || `Član #${p.memberId}`,
        p.registryNumber || "",
        Number(p.amount).toFixed(2),
        p.note || "Članarina"
      ]),
      [],
      ["4. DONACIJE"],
      ["R.br.", "Datum", "Donator", "Grad", "E-mail", "Iznos (EUR)", "Napomena"],
      ...d.donations.map((dn: any, i: number) => [
        i + 1,
        formatDateDMY(dn.donated_at, ""),
        `${dn.name}${dn.isMemberDonor ? " (Član Društva)" : ""}`,
        dn.city || "",
        dn.email || "",
        Number(dn.donated_amount).toFixed(2),
        dn.donation_note || ""
      ]),
      [],
      ["5. ODRŽANE SJEDNICE"],
      ["R.br.", "Datum", "Vrijeme", "Naziv", "Vrsta", "Lokacija", "Status"],
      ...d.meetings.map((m: any, i: number) => [
        i + 1,
        formatDateDMY(m.date, ""),
        m.start_time || "",
        m.title,
        m.type || "redovna",
        m.location || "",
        m.status || "održano"
      ]),
      [],
      ["6. ODRŽANA PREDAVANJA I DRUŽENJA"],
      ["R.br.", "Datum", "Vrijeme", "Naslov", "Predavač", "Lokacija", "Status"],
      ...d.lectures.map((l: any, i: number) => [
        i + 1,
        formatDateDMY(l.date, ""),
        l.start_time || "",
        l.title,
        l.host || "",
        l.location || "",
        l.status || "održano"
      ]),
      [],
      ["7. RASPODJELA PROSLIJEĐENIH UPITA PO ISTRAŽIVAČIMA"],
      ["R.br.", "Istraživač", "Proslijeđeno ukupno", "U postupku", "Završeno", "Dodijeljeni predmeti"],
      ...byResearcherCsv.map((rg: any, i: number) => [
        i + 1,
        rg.researcherName || "—",
        rg.totalAssigned || 0,
        rg.inProgressCount || 0,
        rg.completedCount || 0,
        (rg.inquiries || []).map((iq: any) => `#${iq.id} ${iq.subject} (${iq.statusLabel})`).join(" | "),
      ]),
      [],
      ["8. POPIS ZAPRIMLJENIH RODOSLOVNIH UPITA U RAZDOBLJU"],
      ["ID", "Datum", "Naručitelj", "Predmet", "Istraživač", "Status postupka", "Anketa zadovoljstva"],
      ...(Array.isArray(d.inquiries) ? d.inquiries : []).map((inq: any) => [
        inq.id,
        formatDateDMY(inq.inquiry_date || inq.created_at, ""),
        inq.requester_name || "",
        inq.subject || "",
        inq.assigned_to_name || "Nije dodijeljeno",
        inq.statusLabel || inq.status || "",
        inq.feedback?.submitted_at
          ? `Ispunjena (${Number(inq.feedback.average_rating || 0).toFixed(2)}/5)`
          : inq.feedback?.sent_at
          ? "Poslana"
          : "Nije poslana",
      ]),
      [],
      ["9. ANKETA ZADOVOLJSTVA KORISNIKA (ISTRAŽIVANJA)"],
      ["Pitanje", "Broj ocjena", "Prosječna ocjena (1-5)"],
      ...(Array.isArray(fbCsv.questionAverages) ? fbCsv.questionAverages : []).map((qa: any) => [
        qa.shortTitle || qa.key,
        qa.count || 0,
        qa.count > 0 ? Number(qa.average || 0).toFixed(2) : "—",
      ]),
    ]

    const rows = [...summaryRows, ...detailedRows]
    const csvContent = "data:text/csv;charset=utf-8,\uFEFF" + rows.map(e => e.map((val: any) => `"${String(val).replace(/"/g, '""')}"`).join(";")).join("\n")
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement("a")
    link.setAttribute("href", encodedUri)
    link.setAttribute("download", `Izvjesce_HRD_${reportType === "summary" ? "Sumarno" : "Detaljno"}_${startDate}_do_${endDate}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
  }

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto space-y-6 print:max-w-none print:w-full print:p-0 print:m-0 print:space-y-4">
      {/* Zaglavlje ekrana (sakriveno kod ispisa) */}
      <div className="print:hidden flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-border">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <FileText className="h-6 w-6 text-[#CEA369]" /> Generator periodičkih izvješća
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Tekstualno i tabelarno izvješće o radu (prilagođeno za A4 Landscape ispis i PDF) uz mogućnost prikvačivanja sjednici ili predavanju.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={handleCopyText}
            disabled={!reportData || loading}
            className="gap-1.5 border-border"
          >
            {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
            {copied ? "Kopirano!" : "Kopiraj tekst"}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportExcel}
            disabled={!reportData || loading}
            className="gap-1.5 border-emerald-300 bg-emerald-50/50 text-emerald-900 hover:bg-emerald-100/70"
            title="Višelisti Excel (.xlsx) s odvojenim listovima po modulima"
          >
            <FileSpreadsheet className="h-4 w-4 text-emerald-700" /> Excel (.xlsx)
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            disabled={!reportData || loading}
            className="gap-1.5 border-border"
          >
            <Download className="h-4 w-4" /> CSV
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => openAttachModal(false)}
            disabled={!reportData || loading}
            className="gap-1.5 border-[#CEA369]/60 text-[#1B2B36] hover:bg-amber-50/70"
            title="Prikvači PDF izvješća kao dokument određenoj sjednici ili predavanju"
          >
            <Paperclip className="h-4 w-4 text-[#CEA369]" /> Prikvači
          </Button>

          {canSendToBoard && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowSendBoardDialog(true)}
              disabled={!reportData || loading}
              className="gap-1.5 border-[#D97706] text-[#1E3A5F] hover:bg-amber-50"
              title="Pošalji PDF izvješće službenim e-mailom članovima tijela društva"
            >
              <Mail className="h-4 w-4 text-[#D97706]" /> Pošalji tijelima (PDF)
            </Button>
          )}

          <Button
            variant="outline"
            size="sm"
            onClick={handlePrint}
            disabled={!reportData || loading}
            className="gap-1.5 border-border"
            title="Ispiši na pisač (A4 Landscape)"
          >
            <Printer className="h-4 w-4 text-slate-700" /> Ispiši
          </Button>

          <Button
            size="sm"
            onClick={handleGeneratePdf}
            disabled={!reportData || loading || generatingPdf}
            className="gap-1.5 bg-[#1B2B36] hover:bg-[#1B2B36]/90 border border-[#CEA369] text-white"
          >
            <FileDown className="h-4 w-4 text-[#CEA369]" />
            {generatingPdf ? "Generiranje PDF-a..." : "PDF (A4 Landscape)"}
          </Button>
        </div>
      </div>

      {/* Filter datuma, predlošci, birač sekcija i AI sažetak (sakriveno kod ispisa) */}
      <Card className="print:hidden border-border bg-card shadow-xs">
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Datum od:</Label>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-40 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Datum do:</Label>
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-40 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Usporedba razdoblja:</Label>
                <select
                  value={compareMode}
                  onChange={(e) => {
                    const nextMode = e.target.value as ReportCompareMode
                    setCompareMode(nextMode)
                    fetchReport(startDate, endDate, nextMode)
                  }}
                  className="h-9 rounded-md border border-input bg-background px-2.5 text-xs"
                >
                  <option value="previous">Prethodno jednako razdoblje</option>
                  <option value="yoy">Isto razdoblje prošle godine</option>
                  <option value="none">Bez usporedbe</option>
                </select>
              </div>

              <Button
                size="sm"
                onClick={() => fetchReport(startDate, endDate, compareMode)}
                disabled={loading}
                className="gap-1.5 bg-primary text-primary-foreground h-9 text-xs"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Prikaži izvješće
              </Button>
            </div>

            {/* Brzi prečaci (7 razdoblja) */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs text-muted-foreground font-medium mr-1">Prečaci:</span>
              <Button variant="outline" size="sm" className="h-7 text-xs px-2.5" onClick={() => applyPreset("last30")}>
                Zadnjih 30 d.
              </Button>
              <Button variant="outline" size="sm" className="h-7 text-xs px-2.5" onClick={() => applyPreset("prevMonth")}>
                Prošli mjesec
              </Button>
              <Button variant="outline" size="sm" className="h-7 text-xs px-2.5" onClick={() => applyPreset("currentQuarter")}>
                Tekući kvartal
              </Button>
              <Button variant="outline" size="sm" className="h-7 text-xs px-2.5" onClick={() => applyPreset("prevQuarter")}>
                Prošli kvartal
              </Button>
              <Button variant="outline" size="sm" className="h-7 text-xs px-2.5" onClick={() => applyPreset("last90")}>
                Zadnjih 90 d.
              </Button>
              <Button variant="outline" size="sm" className="h-7 text-xs px-2.5" onClick={() => applyPreset("thisYear")}>
                Ova god. ({new Date().getFullYear()})
              </Button>
              <Button variant="outline" size="sm" className="h-7 text-xs px-2.5" onClick={() => applyPreset("lastYear")}>
                Prošla god. ({new Date().getFullYear() - 1})
              </Button>
            </div>
          </div>

          {/* Namjenski predlošci izvješća + Birač sekcija */}
          <div className="pt-3 border-t border-border/60 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground font-semibold mr-1">Predlošci:</span>
                {REPORT_TEMPLATES.map((tpl) => {
                  const active = templateId === tpl.id
                  return (
                    <Button
                      key={tpl.id}
                      type="button"
                      size="sm"
                      variant={active ? "default" : "outline"}
                      onClick={() => applyTemplate(tpl.id)}
                      title={tpl.description}
                      className={`h-7 text-xs px-3 ${
                        active ? "bg-[#1B2B36] text-[#F2EFE9] border border-[#CEA369]" : ""
                      }`}
                    >
                      {tpl.shortLabel}
                    </Button>
                  )
                })}
                {templateId === "custom" && (
                  <Badge variant="outline" className="text-[11px] bg-amber-50 border-amber-300 text-amber-900">
                    Prilagođeni odabir ({selectedSections.length}/{REPORT_SECTIONS.length})
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!reportData || generatingNarrative}
                  onClick={handleGenerateNarrative}
                  className="h-7 text-xs gap-1.5 border-amber-300 bg-amber-50/70 text-[#1B2B36] hover:bg-amber-100/70"
                >
                  <Sparkles className={`h-3.5 w-3.5 text-[#CEA369] ${generatingNarrative ? "animate-pulse" : ""}`} />
                  {generatingNarrative ? "Generiranje sažetka…" : "AI sažetak za zapisnik"}
                </Button>

                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setShowSectionPicker((v) => !v)}
                  className="h-7 text-xs gap-1.5"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Sekcije ({selectedSections.length}/{REPORT_SECTIONS.length})
                  {showSectionPicker ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </Button>
              </div>
            </div>

            {showSectionPicker && (
              <div className="rounded-xl border border-border bg-slate-50/80 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#1B2B36]">
                    Odaberite sekcije uključene u prikaz, PDF, Excel i e-poštu:
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 text-[11px]"
                    onClick={() => {
                      setTemplateId("assembly")
                      setSelectedSections([...DEFAULT_REPORT_SECTIONS])
                    }}
                  >
                    Uključi sve
                  </Button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {REPORT_SECTIONS.map((sec) => {
                    const checked = selectedSections.includes(sec.key)
                    return (
                      <label
                        key={sec.key}
                        className="flex items-start gap-2 rounded-lg border bg-white px-2.5 py-2 text-xs cursor-pointer hover:bg-slate-50"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => toggleSection(sec.key)}
                          className="mt-0.5"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 leading-tight">{sec.label}</div>
                          <div className="text-[11px] text-muted-foreground leading-snug mt-0.5">
                            {sec.description}
                          </div>
                        </div>
                      </label>
                    )
                  })}
                </div>
              </div>
            )}

            {(narrativeText || generatingNarrative) && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/40 p-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#1B2B36]">
                    <Sparkles className="h-4 w-4 text-[#CEA369]" />
                    Uvodni narativni sažetak za zapisnik / Skupštinu (automatski ulazi u PDF, Excel i tekst)
                    {narrativeMeta && (
                      <Badge variant="outline" className="text-[10px] bg-white">
                        {narrativeMeta.fromFallback ? "Strukturirani sažetak" : `AI (${narrativeMeta.usedModel})`}
                      </Badge>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs"
                      onClick={() => {
                        navigator.clipboard.writeText(narrativeText)
                        toast.success("Sažetak kopiran u međuspremnik.")
                      }}
                    >
                      <Copy className="h-3 w-3 mr-1" /> Kopiraj
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 text-xs text-red-600 hover:text-red-700"
                      onClick={() => {
                        setNarrativeText("")
                        setNarrativeMeta(null)
                      }}
                    >
                      Ukloni
                    </Button>
                  </div>
                </div>
                <Textarea
                  rows={5}
                  value={narrativeText}
                  onChange={(e) => setNarrativeText(e.target.value)}
                  placeholder="Kliknite 'AI sažetak za zapisnik' ili upišite vlastiti uvodni tekst..."
                  className="bg-white text-xs leading-relaxed"
                />
              </div>
            )}
          </div>

          {/* Odabir vrste izvještaja i načina prikaza na ekranu */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mt-4 pt-3 border-t border-border/60">
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <span className="text-xs text-muted-foreground font-semibold shrink-0">Vrsta izvještaja:</span>
              <SectionTabsBar
                variant="compact"
                className="w-full sm:w-auto"
                value={reportType}
                onValueChange={(v) => setReportType(v as "summary" | "detailed")}
                ariaLabel="Vrsta izvješća"
                tabs={[
                  {
                    id: "summary",
                    label: "Sumarni izvještaj (Kraći i pregledniji)",
                    shortLabel: "Sumarni",
                    icon: Activity,
                  },
                  {
                    id: "detailed",
                    label: "Detaljni izvještaj (Potpuni popis)",
                    shortLabel: "Detaljni",
                    icon: FileText,
                  },
                ]}
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <span className="text-xs text-muted-foreground font-semibold shrink-0">Prikaz:</span>
              <SectionTabsBar
                variant="compact"
                className="w-full sm:w-auto"
                value={viewMode}
                onValueChange={v => setViewMode(v as "document" | "rawText")}
                ariaLabel="Način prikaza izvješća"
                tabs={[
                  {
                    id: "document",
                    label: "Strukturirani memorandum (Preporučeno)",
                    shortLabel: "Memorandum",
                    icon: FileText,
                  },
                  {
                    id: "rawText",
                    label: "Čisti tekstualni ispis (Zapisnik)",
                    shortLabel: "Čisti tekst",
                    icon: FileDown,
                  },
                ]}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">
          {error}
        </div>
      )}

      {/* RAW TEXT PRIKAZ (Čisti tekstualni oblik) */}
      {reportData && viewMode === "rawText" && (
        <Card className="border-border shadow-xs">
          <CardContent className="p-5">
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-border">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                {reportType === "summary"
                  ? "Sumarni tekstualni zapisnik spreman za kopiranje"
                  : "Detaljni tekstualni zapisnik spreman za kopiranje"}
              </span>
              <Button size="sm" variant="outline" onClick={handleCopyText} className="gap-1.5 h-8 text-xs">
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "Kopirano!" : "Kopiraj cijeli tekst"}
              </Button>
            </div>
            <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 font-mono text-xs leading-relaxed whitespace-pre-wrap overflow-x-auto select-all">
              {generateRawTextReport()}
            </pre>
          </CardContent>
        </Card>
      )}

      {/* STRUKTURIRANI MEMORANDUM (Za ekran i za ispis/PDF) */}
      {reportData && viewMode === "document" && (
        <div className="space-y-6 print:space-y-4 bg-white print:p-0 print:border-none print:shadow-none print:rounded-none rounded-2xl border border-border p-6 sm:p-8 shadow-sm">
          {/* Memorandum za ispis */}
          <div className="border-b-2 border-[#CEA369] pb-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              {settings.logoUrl && (
                <img src={settings.logoUrl} alt="Logo" className="h-16 w-16 object-contain rounded" />
              )}
              <div>
                <h2 className="text-xl font-bold tracking-tight text-[#1B2B36]">
                  HRVATSKO RODOSLOVNO DRUŠTVO
                </h2>
                <p className="text-xs font-semibold text-[#CEA369] uppercase tracking-wider">
                  &bdquo;Pavao Ritter Vitezović&rdquo; Zagreb &bull;{" "}
                  {reportType === "summary"
                    ? "Službeno sumarno periodičko izvješće"
                    : "Službeno detaljno periodičko izvješće"}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Izvještajno razdoblje: <strong>{formatDateDMY(startDate)}</strong> &mdash; <strong>{formatDateDMY(endDate)}</strong> &bull; <span className="text-slate-600">{activeTemplateLabel}</span>
                </p>
              </div>
            </div>

            <div className="text-right text-xs text-slate-500 font-mono">
              <div>Generirano: {formatDateTimeDMY(reportData.generatedAt)}</div>
              <div>Izradio/la: <strong>{user?.name || "Administrator"}</strong> ({user?.role || "admin"})</div>
            </div>
          </div>

          {showSec("narrative") && narrativeText.trim() && (
            <div className="rounded-xl border-l-4 border-l-[#CEA369] border border-amber-200 bg-amber-50/45 p-4 space-y-1.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#1B2B36]">
                Uvodni sažetak za zapisnik i Skupštinu
              </div>
              <div className="text-sm text-slate-800 whitespace-pre-line leading-relaxed">
                {narrativeText.trim()}
              </div>
            </div>
          )}

          {showSec("trends") && (
            <ReportsCharts
              comparison={reportData.details?.comparison}
              monthlySeries={reportData.details?.monthlySeries}
            />
          )}

          {/* I. SAŽETAK KLJUČNIH POKAZATELJA (BROJEVI & STATISTIKA) */}
          <div className="break-inside-avoid">
            <h3 className="font-bold text-xs uppercase tracking-wider text-[#1B2B36] mb-3">
              I. Sažetak ključnih pokazatelja i statistika
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 print:grid-cols-7 gap-3">
              {/* Novi članovi */}
              <div className="p-3.5 rounded-xl border border-border bg-slate-50 space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase flex items-center gap-1">
                  <Users className="h-3.5 w-3.5 text-blue-600" /> Novi članovi
                </span>
                <p className="text-2xl font-bold text-slate-900">{reportData.summary.newMembersCount}</p>
                <span className="text-[10px] text-slate-500">Ukupno: {reportData.summary.totalMembers}</span>
              </div>

              {/* Ponovno aktivirani članovi */}
              <div className="p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/50 space-y-1">
                <span className="text-[11px] font-semibold text-emerald-900 uppercase flex items-center gap-1">
                  <RefreshCw className="h-3.5 w-3.5 text-emerald-700" /> Reaktivirani
                </span>
                <p className="text-2xl font-bold text-emerald-800">{reportData.summary.reactivatedMembersCount || 0}</p>
                <span className="text-[10px] text-emerald-800/80">
                  Ispisani: {reportData.summary.reactivatedFromInactiveCount || 0} / Dug: {reportData.summary.reactivatedFromOverdueCount || 0}
                </span>
              </div>

              {/* Članarine */}
              <div className="p-3.5 rounded-xl border border-border bg-slate-50 space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase flex items-center gap-1">
                  <DollarSign className="h-3.5 w-3.5 text-emerald-600" /> Članarine
                </span>
                <p className="text-2xl font-bold text-emerald-700">{Number(reportData.summary.paymentsTotalAmount || 0).toFixed(2)} €</p>
                <span className="text-[10px] text-slate-500">
                  {reportData.summary.paymentsCount} upl. &bull; Naplativost: {reportData.summary.collectionRatePct ?? 0}%
                </span>
              </div>

              {/* Donacije */}
              <div className="p-3.5 rounded-xl border border-border bg-slate-50 space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase flex items-center gap-1">
                  <HeartHandshake className="h-3.5 w-3.5 text-[#CEA369]" /> Donacije
                </span>
                <p className="text-2xl font-bold text-[#CEA369]">{Number(reportData.summary.donationsTotalAmount || 0).toFixed(2)} €</p>
                <span className="text-[10px] text-slate-500">
                  {reportData.summary.donationsCount} don. (Član: {reportData.summary.memberDonationsCount || 0})
                </span>
              </div>

              {/* Primljeni e-mailovi */}
              <div className="p-3.5 rounded-xl border border-border bg-slate-50 space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase flex items-center gap-1">
                  <Inbox className="h-3.5 w-3.5 text-sky-600" /> Primljeni
                </span>
                <p className="text-2xl font-bold text-sky-700">
                  {reportData.summary.receivedEmailsCount}{reportData.summary.receivedEmailsTruncated ? "+" : ""}
                </p>
                <span className="text-[10px] text-slate-500">Gmail Inbox</span>
              </div>

              {/* Poslani e-mailovi */}
              <div className="p-3.5 rounded-xl border border-border bg-slate-50 space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase flex items-center gap-1">
                  <Send className="h-3.5 w-3.5 text-indigo-600" /> Poslani
                </span>
                <p className="text-2xl font-bold text-indigo-700">
                  {reportData.summary.sentEmailsCount}{reportData.summary.sentEmailsTruncated ? "+" : ""}
                </p>
                <span className="text-[10px] text-slate-500">
                  Opomene: {reportData.summary.firstPaymentRemindersSent ?? 0} (1.) + {reportData.summary.secondPaymentRemindersSent ?? 0} (2.)
                </span>
              </div>

              {/* Sjednice & Predavanja */}
              <div className="p-3.5 rounded-xl border border-border bg-slate-50 space-y-1">
                <span className="text-[11px] font-semibold text-muted-foreground uppercase flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-purple-600" /> Događanja
                </span>
                <p className="text-2xl font-bold text-purple-700">
                  {reportData.summary.meetingsCount + reportData.summary.lecturesCount}
                </p>
                <span className="text-[10px] text-slate-500">
                  {reportData.summary.eventsTotalAttendees ?? 0} sudionika ukupno
                </span>
              </div>
            </div>
          </div>

          {reportType === "summary" ? (
            /* ─── SUMARNI IZVJEŠTAJ (KRAĆI I PREGLEDNIJI) ───────────────────── */
            <div className="space-y-6 pt-2">
              {showSec("membership") && (
              <div className="space-y-2">
                <h3 className="font-bold text-sm text-[#1B2B36] uppercase tracking-wider border-b border-border pb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-[#CEA369]" />
                    II. Sažetak članstva i ponovnih aktivacija
                  </span>
                  <span className="text-xs font-semibold text-slate-600 normal-case">
                    Ukupno u registru: <strong>{reportData.summary.totalMembers}</strong>
                  </span>
                </h3>
                <div className="overflow-x-auto rounded-lg border border-border text-xs">
                  <table className="w-full text-left">
                    <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-border">
                      <tr>
                        <th className="p-2.5">Kategorija članstva</th>
                        <th className="p-2.5">Opis pokazatelja</th>
                        <th className="p-2.5 text-right">Broj članova</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Aktivni članovi (podmireno / počasni / oslobođeni)</td>
                        <td className="p-2.5 text-slate-600">Važeće članstvo bez dugovanja na dan izrade izvješća</td>
                        <td className="p-2.5 text-right font-bold text-emerald-700">{reportData.summary.activeMembers}</td>
                      </tr>
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Članovi s dugom članarine</td>
                        <td className="p-2.5 text-slate-600">Aktivno članstvo s isteklom članarinom (unutar roka tolerancije)</td>
                        <td className="p-2.5 text-right font-bold text-amber-700">{reportData.summary.overdueMembers}</td>
                      </tr>
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Ispisani / neaktivni članovi (bez preminulih)</td>
                        <td className="p-2.5 text-slate-600">Neaktivno članstvo zbog duljeg neplaćanja ili ispisa</td>
                        <td className="p-2.5 text-right font-bold text-slate-700">{reportData.summary.inactiveExpelledMembers || 0}</td>
                      </tr>
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Preminuli / Počasni članovi</td>
                        <td className="p-2.5 text-slate-600">Evidencija preminulih i počasnih članova Društva</td>
                        <td className="p-2.5 text-right font-mono font-bold text-slate-700">
                          {reportData.summary.deceasedMembers || 0} / {reportData.summary.honoraryMembers || 0}
                        </td>
                      </tr>
                      <tr className="bg-blue-50/40">
                        <td className="p-2.5 font-semibold text-blue-950">Novoupisani članovi u razdoblju</td>
                        <td className="p-2.5 text-slate-600">Novi članovi učlanjeni između {formatDateDMY(startDate)} i {formatDateDMY(endDate)}</td>
                        <td className="p-2.5 text-right font-bold text-blue-700">{reportData.summary.newMembersCount}</td>
                      </tr>
                      <tr className="bg-emerald-50/50">
                        <td className="p-2.5 font-semibold text-emerald-950">Ponovno aktivirani članovi (ukupno)</td>
                        <td className="p-2.5 text-emerald-900">
                          Ranije bili ispisani/neaktivni: <strong>{reportData.summary.reactivatedFromInactiveCount || 0}</strong> &bull; Ranije bili s dugom članarine: <strong>{reportData.summary.reactivatedFromOverdueCount || 0}</strong>
                        </td>
                        <td className="p-2.5 text-right font-bold text-emerald-700">{reportData.summary.reactivatedMembersCount || 0}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {(reportData.details.reactivatedMembers || []).length > 0 && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 text-xs space-y-1.5">
                    <div className="font-semibold text-emerald-950">
                      Ponovno aktivirani članovi u razdoblju ({reportData.details.reactivatedMembers.length}):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {reportData.details.reactivatedMembers.map((r: any) => (
                        <span
                          key={r.id}
                          className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-white px-2.5 py-0.5 text-[11px] text-slate-800"
                        >
                          <strong>{r.name}</strong>
                          <span className="text-slate-500">
                            ({r.previousCategory === "expelled_inactive" ? "bio ispisan/neaktivan" : "bio s dugom"}, {formatDateDMY(r.reactivatedAt)})
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              )}

              {(showSec("finances") || showSec("donations")) && (
              <div className="space-y-2">
                <h3 className="font-bold text-sm text-[#1B2B36] uppercase tracking-wider border-b border-border pb-1.5 flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <DollarSign className="h-4 w-4 text-[#CEA369]" />
                    III. Financijski sažetak, podsjetnici i kampanja donacija
                  </span>
                  <span className="text-emerald-700 font-bold text-sm">
                    Ukupno prihodi: {Number(reportData.summary.totalRevenue || 0).toFixed(2)} €
                  </span>
                </h3>
                <div className="overflow-x-auto rounded-lg border border-border text-xs">
                  <table className="w-full text-left">
                    <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-border">
                      <tr>
                        <th className="p-2.5">Vrsta prihoda / pokazatelj</th>
                        <th className="p-2.5">Broj uplata / učinak</th>
                        <th className="p-2.5 text-right">Ukupno (EUR / %)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {showSec("finances") && (
                        <>
                          <tr>
                            <td className="p-2.5 font-semibold text-slate-900">Uplate članarina</td>
                            <td className="p-2.5 text-slate-600">
                              {reportData.summary.paymentsCount} uplata ({reportData.summary.uniquePayingMembersCount ?? reportData.summary.paymentsCount} članova) &bull; Stopa naplativosti: <strong>{reportData.summary.collectionRatePct ?? 0}%</strong>
                            </td>
                            <td className="p-2.5 text-right font-bold text-emerald-700">
                              {Number(reportData.summary.paymentsTotalAmount || 0).toFixed(2)} €
                            </td>
                          </tr>
                          <tr>
                            <td className="p-2.5 font-semibold text-slate-900">Podsjetnici za članarinu (1. i 2. faza)</td>
                            <td className="p-2.5 text-slate-600">
                              1. opomena: <strong>{reportData.details?.paymentReminders?.firstRemindersInPeriod ?? 0}</strong> &bull; 2. ljudski podsjetnik: <strong>{reportData.details?.paymentReminders?.secondRemindersInPeriod ?? 0}</strong> &bull; Uplatilo naknadno: <strong>{reportData.details?.paymentReminders?.convertedAfterReminderCount ?? 0}</strong> ({reportData.details?.paymentReminders?.conversionRatePct ?? 0}%)
                            </td>
                            <td className="p-2.5 text-right font-bold text-slate-800">
                              {reportData.summary.paymentRemindersSent || 0}
                            </td>
                          </tr>
                        </>
                      )}
                      {showSec("donations") && (
                        <>
                          <tr>
                            <td className="p-2.5 font-semibold text-slate-900">Donacije članova Društva</td>
                            <td className="p-2.5 text-slate-600">{reportData.summary.memberDonationsCount || 0} donacija članova</td>
                            <td className="p-2.5 text-right font-bold text-[#CEA369]">
                              {Number(reportData.summary.memberDonationsTotalAmount || 0).toFixed(2)} €
                            </td>
                          </tr>
                          <tr>
                            <td className="p-2.5 font-semibold text-slate-900">Donacije vanjskih osoba i tvrtki</td>
                            <td className="p-2.5 text-slate-600">
                              {reportData.summary.externalDonationsCount || 0} donacija &bull; Poziva: {reportData.details?.donationsCampaign?.initialEmailsSentInPeriod ?? 0} &bull; AI podsjetnika: {reportData.details?.donationsCampaign?.followUpEmailsSentInPeriod ?? 0} &bull; Potvrde: {reportData.details?.donationsCampaign?.receiptsIssuedCount ?? 0}
                            </td>
                            <td className="p-2.5 text-right font-bold text-[#CEA369]">
                              {Number(reportData.summary.externalDonationsTotalAmount || 0).toFixed(2)} €
                            </td>
                          </tr>
                        </>
                      )}
                      <tr className="bg-emerald-50 font-bold border-t-2 border-border">
                        <td colSpan={2} className="p-2.5 text-right text-slate-800">UKUPNI OSTVARENI PRIHODI U RAZDOBLJU:</td>
                        <td className="p-2.5 text-right text-emerald-800">{Number(reportData.summary.totalRevenue || 0).toFixed(2)} €</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
              )}

              <div className="space-y-2">
                <h3 className="font-bold text-sm text-[#1B2B36] uppercase tracking-wider border-b border-border pb-1.5 flex items-center gap-2">
                  <Activity className="h-4 w-4 text-[#CEA369]" />
                  IV. Sažetak aktivnosti Društva, komunikacije i sustava
                </h3>
                <div className="overflow-x-auto rounded-lg border border-border text-xs">
                  <table className="w-full text-left">
                    <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-border">
                      <tr>
                        <th className="p-2.5">Područje rada</th>
                        <th className="p-2.5">Sažetak rezultata u razdoblju</th>
                        <th className="p-2.5 text-right">Ukupno</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {showSec("events") && (
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Sjednice, predavanja i prisutnost</td>
                        <td className="p-2.5 text-slate-600">
                          Sjednice: {reportData.summary.meetingsCount} ({reportData.summary.meetingsTotalAttendees ?? 0} prisutnih) &bull; Predavanja: {reportData.summary.lecturesCount} ({reportData.summary.lecturesTotalAttendees ?? 0} prisutnih)
                        </td>
                        <td className="p-2.5 text-right font-bold">{reportData.summary.meetingsCount + reportData.summary.lecturesCount}</td>
                      </tr>
                      )}
                      {showSec("research") && (
                      <>
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Rodoslovna istraživanja (Upiti)</td>
                        <td className="p-2.5 text-slate-600">
                          Zaprimljeno: <strong>{reportData.summary.inquiriesCount || 0}</strong> &bull; Zatvoreno u razdoblju: <strong>{reportData.summary.inquiriesClosedInPeriodCount || 0}</strong> &bull; Proslijeđeno: <strong>{reportData.summary.forwardedInquiriesCount || 0}</strong> &bull; Prosj. trajanje: <strong>{reportData.summary.avgResolutionDays ?? "—"} d.</strong>
                        </td>
                        <td className="p-2.5 text-right font-bold">{reportData.summary.inquiriesCount || 0} / {reportData.summary.inquiriesClosedInPeriodCount || 0}</td>
                      </tr>
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Anketa zadovoljstva korisnika (istraživanja)</td>
                        <td className="p-2.5 text-slate-600">
                          Poslano: <strong>{reportData.summary.feedbackSentCount ?? 0}</strong> &bull; Ispunjeno: <strong>{reportData.summary.feedbackSubmittedCount ?? 0}</strong> ({reportData.summary.feedbackResponseRatePct ?? 0}%) &bull; Prosječna ocjena: <strong>{reportData.summary.feedbackSubmittedCount ? `${Number(reportData.summary.feedbackOverallAverage || 0).toFixed(2)}/5` : "—"}</strong> &bull; Fin. podrška Da: <strong>{reportData.summary.feedbackFinancialSupportYesCount ?? 0}</strong>
                        </td>
                        <td className="p-2.5 text-right font-bold">
                          {reportData.summary.feedbackSubmittedCount ?? 0}/{reportData.summary.feedbackSentCount ?? 0}
                        </td>
                      </tr>
                      </>
                      )}
                      {showSec("projects_library_polls") && (
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Projekti, knjižnica (digitalizacija) i glasovanja</td>
                        <td className="p-2.5 text-slate-600">
                          Projekti: {reportData.summary.activeProjectsCount ?? 0}/{reportData.summary.projectsCount || 0} &bull; Nove knjige/časopisi: {reportData.summary.newBooksCount || 0}/{reportData.summary.newJournalsCount || 0} &bull; Digitalizirano ukupno: {reportData.details?.libraryStats?.digitizedBooksCount ?? 0}/{reportData.details?.libraryStats?.totalBooks ?? 0} &bull; Glasovanja: {reportData.summary.votesCount || 0}
                        </td>
                        <td className="p-2.5 text-right font-bold">{(reportData.summary.newBooksCount || 0) + (reportData.summary.newJournalsCount || 0) + (reportData.summary.votesCount || 0)}</td>
                      </tr>
                      )}
                      {showSec("archive_board") && (
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Arhiv kontaktiranja i obavijesti tijelima</td>
                        <td className="p-2.5 text-slate-600">
                          Kontaktirano članova u Arhivu: <strong>{reportData.summary.archiveContactedInPeriodCount || 0}</strong> &bull; Obavijesti tijelima društva: <strong>{reportData.summary.boardAnnouncementsCount || 0}</strong>
                        </td>
                        <td className="p-2.5 text-right font-bold">{(reportData.summary.archiveContactedInPeriodCount || 0) + (reportData.summary.boardAnnouncementsCount || 0)}</td>
                      </tr>
                      )}
                      {showSec("governance_hygiene") && (
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Tijela društva, mandati i higijena baze</td>
                        <td className="p-2.5 text-slate-600">
                          Aktivni članovi tijela: {reportData.summary.activeBoardMembersCount || 0} &bull; Mandati pred istekom (60 d.): {reportData.summary.expiringMandatesCount || 0} &bull; Ne kontaktirati: {reportData.summary.doNotContactCount || 0} &bull; Smeće: {reportData.summary.trashedInPeriodCount || 0}
                        </td>
                        <td className="p-2.5 text-right font-bold">{reportData.summary.activeBoardMembersCount || 0}</td>
                      </tr>
                      )}
                      {showSec("communication_logs") && (
                      <>
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">E-mail komunikacija i obavijesti</td>
                        <td className="p-2.5 text-slate-600">Primljeno: {reportData.summary.receivedEmailsCount} &bull; Poslano: {reportData.summary.sentEmailsCount} &bull; Opomene za članarinu: {reportData.summary.paymentRemindersSent}</td>
                        <td className="p-2.5 text-right font-bold">{reportData.summary.sentEmailsCount}</td>
                      </tr>
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Dnevnik rada i nadogradnje aplikacije</td>
                        <td className="p-2.5 text-slate-600">Zabilježenih operacija u sustavu: {reportData.details.totalLogsCount || 0} &bull; Izdanja aplikacije: {reportData.summary.appVersionsCount || 0}</td>
                        <td className="p-2.5 text-right font-bold">{reportData.details.totalLogsCount || 0}</td>
                      </tr>
                      </>
                      )}
                      {showSec("membership") && (
                      <tr>
                        <td className="p-2.5 font-semibold text-slate-900">Dopune podataka, rođendani i pozivnice</td>
                        <td className="p-2.5 text-slate-600">Zamolbe: {reportData.summary.dataRequestsSentCount || 0} &bull; Predane forme: {reportData.summary.submittedMemberFormsCount || 0} &bull; Rođendani/Pozivnice: {reportData.summary.birthdayEmailsSentCount || 0}/{reportData.summary.invitationsSentCount || 0}</td>
                        <td className="p-2.5 text-right font-bold">{reportData.summary.submittedMemberFormsCount || 0}</td>
                      </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                {((reportData.details.inquiriesByResearcher || []).length > 0 || (reportData.summary.feedbackSentCount || 0) > 0) && (
                  <div className="rounded-lg border border-border bg-slate-50/70 p-3 text-xs space-y-2">
                    {(reportData.details.inquiriesByResearcher || []).length > 0 && (
                      <div className="space-y-1.5">
                        <div className="font-semibold text-[#1B2B36] flex items-center gap-1.5">
                          <FileSearch className="h-3.5 w-3.5 text-[#CEA369]" />
                          Raspodjela proslijeđenih istraživanja po istraživačima:
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {(reportData.details.inquiriesByResearcher || []).map((rg: any) => (
                            <span
                              key={rg.researcherName}
                              className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] text-slate-800"
                            >
                              <strong>{rg.researcherName}:</strong>
                              <span className="font-mono text-[#1B2B36] font-bold">{rg.totalAssigned}</span>
                              <span className="text-slate-500">
                                (u postupku: {rg.inProgressCount}, završeno: {rg.completedCount})
                              </span>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                    {(reportData.summary.feedbackSentCount || 0) > 0 && (
                      <div className="pt-1 border-t border-border/70 text-[11px] text-slate-700 flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-900">
                          <Star className="h-3.5 w-3.5 text-amber-500" />
                          Zadovoljstvo korisnika:
                        </span>
                        <span>Poslano anketa: <strong>{reportData.summary.feedbackSentCount}</strong></span>
                        <span>Ispunjeno: <strong>{reportData.summary.feedbackSubmittedCount || 0}</strong> ({reportData.summary.feedbackResponseRatePct || 0}%)</span>
                        <span>Prosječna ocjena: <strong>{reportData.summary.feedbackSubmittedCount ? `${Number(reportData.summary.feedbackOverallAverage || 0).toFixed(2)} / 5` : "—"}</strong></span>
                        <span>Financijska podrška (Da): <strong>{reportData.summary.feedbackFinancialSupportYesCount || 0}</strong></span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* ─── DETALJNI IZVJEŠTAJ (POTPUNI POPIS) ────────────────────────── */
            <div className="space-y-6">
          {/* II. DETALJAN POPIS NOVIH ČLANOVA */}
          {showSec("membership") && (
          <>
          <div className="space-y-2 pt-2">
            <h3 className="font-bold text-sm text-[#1B2B36] uppercase tracking-wider flex items-center justify-between border-b border-border pb-1.5">
              <span className="flex items-center gap-2">
                <Users className="h-4 w-4 text-[#CEA369]" />
                II. Novi članovi učlanjeni u odabranom periodu ({reportData.details.newMembers.length})
              </span>
            </h3>
            {reportData.details.newMembers.length === 0 ? (
              <p className="text-xs text-muted-foreground italic py-1">U ovom razdoblju nije zabilježen upis novih članova.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border text-xs">
                <table className="w-full text-left">
                  <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-border">
                    <tr>
                      <th className="p-2">R.br.</th>
                      <th className="p-2">Ime i prezime</th>
                      <th className="p-2">E-mail</th>
                      <th className="p-2">Telefon</th>
                      <th className="p-2">Broj matice</th>
                      <th className="p-2">Iskaznica</th>
                      <th className="p-2">Datum učlanjenja</th>
                      <th className="p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {reportData.details.newMembers.map((m: any, idx: number) => (
                      <tr key={m.id} className="hover:bg-slate-50/70">
                        <td className="p-2 text-slate-500 font-mono">{idx + 1}.</td>
                        <td className="p-2 font-medium text-slate-900">{m.name}</td>
                        <td className="p-2 text-slate-600 font-mono text-[11px]">{m.email || "—"}</td>
                        <td className="p-2 text-slate-600 text-[11px]">{m.phone || "—"}</td>
                        <td className="p-2 font-mono text-[11px]">{m.registryNumber || "—"}</td>
                        <td className="p-2 font-mono text-[11px]">{m.membershipNumber || "—"}</td>
                        <td className="p-2 text-slate-600">
                          {formatDateDMY(m.joinDate || m.created_at)}
                        </td>
                        <td className="p-2">
                          <Badge variant="outline" className={`text-[10px] ${m.status_clana === "DUG" ? "bg-red-50 text-red-700 border-red-200" : "bg-emerald-50 text-emerald-700 border-emerald-200"}`}>
                            {m.status_clana || "AKTIVAN"}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* II-B. PONOVNO AKTIVIRANI ČLANOVI */}
          <div className="bg-white border border-border rounded-2xl p-6 shadow-sm space-y-4">
            <h2 className="font-serif text-xl font-bold text-slate-900 border-b border-border pb-2 flex items-center justify-between">
              <span className="flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-emerald-700" />
                II-B. Ponovno aktivirani članovi (ranije neaktivni, ispisani ili u dugu)
              </span>
              <Badge variant="secondary" className="font-mono text-emerald-800 bg-emerald-50 border-emerald-200">
                {reportData.summary.reactivatedMembersCount || 0} ukupno
              </Badge>
            </h2>
            {(reportData.details.reactivatedMembers || []).length === 0 ? (
              <p className="text-sm text-muted-foreground italic">
                Nema ponovno aktiviranih članova u odabranom razdoblju.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F8F6F2] text-slate-700 font-semibold border-y border-border">
                    <tr>
                      <th className="p-2 w-10">Br.</th>
                      <th className="p-2">Član</th>
                      <th className="p-2">Mat. br. / Br. čl.</th>
                      <th className="p-2">Prethodni status</th>
                      <th className="p-2">Datum aktivacije</th>
                      <th className="p-2">Način i obrazloženje</th>
                      <th className="p-2 text-right">Uplata</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {(reportData.details.reactivatedMembers || []).map((rm: any, idx: number) => (
                      <tr key={`${rm.id}-${idx}`} className="hover:bg-slate-50/70">
                        <td className="p-2 text-slate-500 font-mono">{idx + 1}.</td>
                        <td className="p-2 font-medium text-slate-900">{rm.name}</td>
                        <td className="p-2 text-slate-600 font-mono text-[11px]">
                          {rm.registryNumber || "—"} / {rm.membershipNumber || "—"}
                        </td>
                        <td className="p-2">
                          <Badge
                            variant="outline"
                            className={
                              rm.previousCategory === "expelled_inactive"
                                ? "bg-red-50 text-red-700 border-red-200 text-[10px]"
                                : "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                            }
                          >
                            {rm.previousStatus}
                          </Badge>
                        </td>
                        <td className="p-2 text-slate-600">{formatDateDMY(rm.reactivatedAt)}</td>
                        <td className="p-2 text-slate-600">{rm.reason || "Uplata članarine"}</td>
                        <td className="p-2 text-right font-semibold text-emerald-700">
                          {Number(rm.paymentAmount || 0) > 0
                            ? `${Number(rm.paymentAmount).toFixed(2)} €`
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          </>
          )}

          {/* III. EVIDENCIJA UPLATA ČLANARINA I PODSJETNIKA */}
          {showSec("finances") && (
          <div className="space-y-2 pt-2">
            <h3 className="font-bold text-sm text-[#1B2B36] uppercase tracking-wider flex items-center justify-between border-b border-border pb-1.5">
              <span className="flex items-center gap-2">
                <DollarSign className="h-4 w-4 text-[#CEA369]" />
                III. Evidencija uplata članarina i podsjetnika ({reportData.details.payments.length})
              </span>
              <span className="text-emerald-700 font-bold text-sm">
                Ukupno uplate: {Number(reportData.summary.paymentsTotalAmount || 0).toFixed(2)} €
              </span>
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-2.5">
                <span className="text-[11px] text-emerald-900 block">Stopa naplativosti</span>
                <span className="text-base font-bold text-emerald-800">{reportData.summary.collectionRatePct ?? 0}%</span>
                <span className="text-[10px] text-slate-600 block">
                  {reportData.summary.uniquePayingMembersCount ?? 0} / {reportData.details?.collectionStats?.billableMembersCount ?? 0} obveznika
                </span>
              </div>
              <div className="rounded-lg border border-border bg-slate-50/70 p-2.5">
                <span className="text-[11px] text-muted-foreground block">1. opomena za članarinu</span>
                <span className="text-base font-bold text-[#1B2B36]">{reportData.details?.paymentReminders?.firstRemindersInPeriod ?? 0}</span>
                <span className="text-[10px] text-slate-500 block">Poslano u razdoblju</span>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-2.5">
                <span className="text-[11px] text-amber-900 block">2. ljudski podsjetnik</span>
                <span className="text-base font-bold text-amber-800">{reportData.details?.paymentReminders?.secondRemindersInPeriod ?? 0}</span>
                <span className="text-[10px] text-amber-700 block">Hlađenje: {reportData.details?.paymentReminders?.cooldownDays ?? 21} d.</span>
              </div>
              <div className="rounded-lg border border-blue-200 bg-blue-50/40 p-2.5">
                <span className="text-[11px] text-blue-900 block">Uplatilo nakon podsjetnika</span>
                <span className="text-base font-bold text-blue-800">
                  {reportData.details?.paymentReminders?.convertedAfterReminderCount ?? 0} ({reportData.details?.paymentReminders?.conversionRatePct ?? 0}%)
                </span>
                <span className="text-[10px] text-blue-700 block">Konverzija opomena</span>
              </div>
            </div>
            {reportData.details.payments.length === 0 ? (
              <p className="text-xs text-muted-foreground italic py-1">U ovom razdoblju nema evidentiranih uplata članarina.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border text-xs">
                <table className="w-full text-left">
                  <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-border">
                    <tr>
                      <th className="p-2">R.br.</th>
                      <th className="p-2">Datum uplate</th>
                      <th className="p-2">Član</th>
                      <th className="p-2">Matica</th>
                      <th className="p-2">Svrha / Napomena</th>
                      <th className="p-2 text-right">Iznos (€)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {reportData.details.payments.map((p: any, idx: number) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="p-2 text-slate-500 font-mono">{idx + 1}.</td>
                        <td className="p-2 text-slate-600">
                          {formatDateDMY(p.date || p.created_at)}
                        </td>
                        <td className="p-2 font-medium text-slate-900">{p.memberName || `Član #${p.memberId}`}</td>
                        <td className="p-2 font-mono text-[11px]">{p.registryNumber || "—"}</td>
                        <td className="p-2 text-slate-500 italic">{p.note || "Godišnja članarina"}</td>
                        <td className="p-2 text-right font-bold text-emerald-700">{Number(p.amount).toFixed(2)} €</td>
                      </tr>
                    ))}
                    <tr className="bg-slate-100/70 font-bold border-t-2 border-border">
                      <td colSpan={5} className="p-2 text-right text-slate-700">UKUPAN ZBROJ UPLATA:</td>
                      <td className="p-2 text-right text-emerald-700">{reportData.summary.paymentsTotalAmount.toFixed(2)} €</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
          )}

          {/* IV. EVIDENCIJA DONACIJA I LIJEVAK KAMPANJE */}
          {showSec("donations") && (
            <div className="space-y-3 pt-2">
              <h3 className="font-bold text-sm text-[#1B2B36] uppercase tracking-wider flex items-center justify-between border-b border-border pb-1.5">
                <span className="flex items-center gap-2">
                  <HeartHandshake className="h-4 w-4 text-[#CEA369]" />
                  IV. Evidencija donacija i lijevak kampanje ({reportData.details.donations.length})
                </span>
                <span className="text-[#CEA369] font-bold text-sm">
                  Ukupno donacije: {Number(reportData.summary.donationsTotalAmount || 0).toFixed(2)} €
                </span>
              </h3>

              {reportData.details?.donationsCampaign && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                  <div className="rounded-lg border border-border bg-slate-50/70 p-2.5">
                    <span className="text-[11px] text-muted-foreground block">Poslani pozivi</span>
                    <span className="text-base font-bold text-[#1B2B36]">{reportData.details.donationsCampaign.initialEmailsSentInPeriod}</span>
                  </div>
                  <div className="rounded-lg border border-border bg-slate-50/70 p-2.5">
                    <span className="text-[11px] text-muted-foreground block">AI podsjetnici</span>
                    <span className="text-base font-bold text-indigo-700">{reportData.details.donationsCampaign.followUpEmailsSentInPeriod}</span>
                  </div>
                  <div className="rounded-lg border border-border bg-slate-50/70 p-2.5">
                    <span className="text-[11px] text-muted-foreground block">Bounce / Odjave</span>
                    <span className="text-base font-bold text-red-700">
                      {reportData.details.donationsCampaign.bouncedInPeriod} / {reportData.details.donationsCampaign.optOutsInPeriod}
                    </span>
                  </div>
                  <div className="rounded-lg border border-border bg-slate-50/70 p-2.5">
                    <span className="text-[11px] text-muted-foreground block">Potvrde (Izd./Čeka)</span>
                    <span className="text-base font-bold text-emerald-700">
                      {reportData.details.donationsCampaign.receiptsIssuedCount} / {reportData.details.donationsCampaign.receiptsPendingCount}
                    </span>
                  </div>
                  <div className="rounded-lg border border-border bg-slate-50/70 p-2.5">
                    <span className="text-[11px] text-muted-foreground block">Poslane zahvale</span>
                    <span className="text-base font-bold text-[#1B2B36]">{reportData.details.donationsCampaign.thankYouSentInPeriod}</span>
                  </div>
                  <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-2.5">
                    <span className="text-[11px] text-amber-900 block">Cilj kampanje (ukupno)</span>
                    <span className="text-base font-bold text-amber-800">{reportData.details.donationsCampaign.targetProgressPct}%</span>
                    <span className="text-[10px] text-amber-700 block">
                      {Number(reportData.details.donationsCampaign.totalCollectedAllTimeEur || 0).toFixed(0)} / {Number(reportData.details.donationsCampaign.campaignTargetEur || 0).toFixed(0)} €
                    </span>
                  </div>
                </div>
              )}

              {reportData.details.donations.length === 0 ? (
                <p className="text-xs text-muted-foreground italic py-1">
                  U odabranom razdoblju nema evidentiranih donacija.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-border text-xs">
                  <table className="w-full text-left">
                    <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-border">
                      <tr>
                        <th className="p-2">R.br.</th>
                        <th className="p-2">Donator / Pravna osoba</th>
                        <th className="p-2">Grad / E-pošta</th>
                        <th className="p-2">Datum donacije</th>
                        <th className="p-2">Potvrda / Način</th>
                        <th className="p-2">Svrha / Bilješka</th>
                        <th className="p-2 text-right">Iznos (€)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {reportData.details.donations.map((d: any, idx: number) => (
                        <tr key={d.id} className="hover:bg-slate-50/70">
                          <td className="p-2 text-slate-500 font-mono">{idx + 1}.</td>
                          <td className="p-2 font-medium text-slate-900">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>{d.name}</span>
                              {d.isMemberDonor && (
                                <Badge
                                  variant="outline"
                                  className="text-[10px] bg-blue-50 text-blue-800 border-blue-200 font-normal"
                                >
                                  Član Društva
                                </Badge>
                              )}
                            </div>
                          </td>
                          <td className="p-2 text-slate-600 text-[11px]">
                            <div>{d.city || "—"}</div>
                            <div className="font-mono text-slate-500">{d.email || ""}</div>
                          </td>
                          <td className="p-2 text-slate-600">{formatDateDMY(d.donated_at)}</td>
                          <td className="p-2 text-[11px]">
                            <span className="text-slate-700">{d.payment_method || "Transakcijski"}</span>
                            {d.receipt_issued && (
                              <Badge variant="outline" className="ml-1.5 text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                                Potvrda izdana
                              </Badge>
                            )}
                          </td>
                          <td className="p-2 text-slate-500 italic">{d.donation_note || "Podrška radu društva"}</td>
                          <td className="p-2 text-right font-bold text-[#CEA369]">{Number(d.donated_amount).toFixed(2)} €</td>
                        </tr>
                      ))}
                      <tr className="bg-slate-100/70 font-bold border-t-2 border-border">
                        <td colSpan={6} className="p-2 text-right text-slate-700">UKUPAN ZBROJ DONACIJA:</td>
                        <td className="p-2 text-right text-[#CEA369]">{Number(reportData.summary.donationsTotalAmount || 0).toFixed(2)} €</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* V. SJEDNICE I VI. PREDAVANJA S PRISUTNOŠĆU */}
          {showSec("events") && (
          <>
          <div className="space-y-2 pt-2">
            <h3 className="font-bold text-sm text-[#1B2B36] uppercase tracking-wider flex items-center justify-between border-b border-border pb-1.5">
              <span className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-[#CEA369]" />
                V. Održane sjednice Odbora i Skupštine ({reportData.details.meetings.length})
              </span>
              <span className="text-xs font-semibold text-slate-600 normal-case">
                Ukupno prisutnih: <strong>{reportData.summary.meetingsTotalAttendees ?? 0}</strong> (prosjek {reportData.summary.meetingsAvgAttendees ?? 0})
              </span>
            </h3>
            {reportData.details.meetings.length === 0 ? (
              <p className="text-xs text-muted-foreground italic py-1">U ovom razdoblju nije bilo održanih sjednica.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border text-xs">
                <table className="w-full text-left">
                  <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-border">
                    <tr>
                      <th className="p-2">R.br.</th>
                      <th className="p-2">Datum i vrijeme</th>
                      <th className="p-2">Naziv sjednice</th>
                      <th className="p-2">Vrsta</th>
                      <th className="p-2">Lokacija</th>
                      <th className="p-2 text-center">Prisutni</th>
                      <th className="p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {reportData.details.meetings.map((m: any, idx: number) => (
                      <tr key={m.id} className="hover:bg-slate-50/70">
                        <td className="p-2 text-slate-500 font-mono">{idx + 1}.</td>
                        <td className="p-2 font-medium text-slate-900">
                          {formatDateDMY(m.date)} {m.start_time ? `u ${m.start_time}` : ""}
                        </td>
                        <td className="p-2 font-medium">{m.title}</td>
                        <td className="p-2 text-slate-600 capitalize">{m.type || "redovna"}</td>
                        <td className="p-2 text-slate-600">{m.location || "Sjedište društva"}</td>
                        <td className="p-2 text-center font-mono text-[11px]">
                          <strong>{m.totalAttendeesCount ?? 0}</strong>{" "}
                          <span className="text-slate-500">({m.memberAttendeesCount ?? 0}+{m.externalAttendeesCount ?? 0})</span>
                        </td>
                        <td className="p-2">
                          <Badge variant="outline" className="text-[10px]">{m.status || "održano"}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2">
            <h3 className="font-bold text-sm text-[#1B2B36] uppercase tracking-wider flex items-center justify-between border-b border-border pb-1.5">
              <span className="flex items-center gap-2">
                <Mic className="h-4 w-4 text-[#CEA369]" />
                VI. Održana predavanja i kulturna druženja ({reportData.details.lectures.length})
              </span>
              <span className="text-xs font-semibold text-slate-600 normal-case">
                Ukupno prisutnih: <strong>{reportData.summary.lecturesTotalAttendees ?? 0}</strong> (prosjek {reportData.summary.lecturesAvgAttendees ?? 0})
              </span>
            </h3>
            {reportData.details.lectures.length === 0 ? (
              <p className="text-xs text-muted-foreground italic py-1">U ovom razdoblju nije bilo predavanja.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border text-xs">
                <table className="w-full text-left">
                  <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-border">
                    <tr>
                      <th className="p-2">R.br.</th>
                      <th className="p-2">Datum i vrijeme</th>
                      <th className="p-2">Naslov i tema</th>
                      <th className="p-2">Predavač / Domaćin</th>
                      <th className="p-2">Lokacija</th>
                      <th className="p-2 text-center">Prisutni</th>
                      <th className="p-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {reportData.details.lectures.map((l: any, idx: number) => (
                      <tr key={l.id} className="hover:bg-slate-50/70">
                        <td className="p-2 text-slate-500 font-mono">{idx + 1}.</td>
                        <td className="p-2 font-medium text-slate-900">
                          {formatDateDMY(l.date)} {l.start_time ? `u ${l.start_time}` : ""}
                        </td>
                        <td className="p-2 font-medium">{l.title}</td>
                        <td className="p-2 text-slate-700">{l.host || "—"}</td>
                        <td className="p-2 text-slate-600">{l.location || "Sjedište društva"}</td>
                        <td className="p-2 text-center font-mono text-[11px]">
                          <strong>{l.totalAttendeesCount ?? 0}</strong>{" "}
                          <span className="text-slate-500">({l.memberAttendeesCount ?? 0}+{l.externalAttendeesCount ?? 0})</span>
                        </td>
                        <td className="p-2">
                          <Badge variant="outline" className="text-[10px]">{l.status || "održano"}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          </>
          )}

          {/* VII. E-MAIL KOMUNIKACIJA I VIII. DNEVNIK OPERACIJA */}
          {showSec("communication_logs") && (
          <>
          <div className="space-y-3 pt-2">
            <h3 className="font-bold text-sm text-[#1B2B36] uppercase tracking-wider flex items-center justify-between border-b border-border pb-1.5">
              <span className="flex items-center gap-2">
                <Mail className="h-4 w-4 text-[#CEA369]" />
                VII. E-mail komunikacija i korespondencija društva
              </span>
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 print:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-lg border border-border bg-slate-50 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase">Primljeni e-mailovi</span>
                  <p className="text-xl font-bold text-sky-700">{reportData.summary.receivedEmailsCount}</p>
                </div>
                <Inbox className="h-6 w-6 text-sky-600 opacity-60" />
              </div>

              <div className="p-3 rounded-lg border border-border bg-slate-50 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase">Poslani e-mailovi</span>
                  <p className="text-xl font-bold text-indigo-700">{reportData.summary.sentEmailsCount}</p>
                </div>
                <Send className="h-6 w-6 text-indigo-600 opacity-60" />
              </div>

              <div className="p-3 rounded-lg border border-border bg-slate-50 flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-semibold text-muted-foreground uppercase">Opomene za članarinu</span>
                  <p className="text-xl font-bold text-red-600">{reportData.summary.paymentRemindersSent}</p>
                </div>
                <Mail className="h-6 w-6 text-red-500 opacity-60" />
              </div>
            </div>

            {reportData.details.mailSendersStats && reportData.details.mailSendersStats.length > 0 && (
              <div className="pt-2">
                <p className="text-xs font-semibold text-slate-700 mb-2">Evidencija poslanih e-mailova po osoblju / korisnicima:</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 text-xs">
                  {reportData.details.mailSendersStats.map((st: any, i: number) => (
                    <div key={i} className="p-2.5 rounded-lg border border-border bg-slate-50/70 flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-slate-900">{st.user_name}</p>
                        <p className="text-[10px] text-slate-500 capitalize">
                          {st.user_role || "korisnik"} &bull; {st.action_type === "reply" ? "Odgovori na poruke" : "Nove poruke"}
                        </p>
                      </div>
                      <Badge className="bg-[#1B2B36] text-white text-xs px-2 py-0.5">
                        {st.count} poslanih
                      </Badge>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* VIII. SAŽETAK KLJUČNIH OPERACIJA I AKTIVNOSTI SUSTAVA */}
          <div className="space-y-3 pt-2 break-inside-avoid">
            <h3 className="font-bold text-sm text-[#1B2B36] uppercase tracking-wider flex items-center justify-between border-b border-border pb-1.5">
              <span className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-[#CEA369]" />
                VIII. Dnevnik ključnih operacija i aktivnosti sustava (Sažetak)
              </span>
              <span className="text-xs font-semibold text-slate-600 normal-case">
                Ukupno zabilježenih operacija: <strong>{reportData.details.totalLogsCount ?? (reportData.details.recentLogs?.length || 0)}</strong>
              </span>
            </h3>

            {(reportData.details.totalLogsCount ?? (reportData.details.recentLogs?.length || 0)) === 0 ? (
              <p className="text-xs text-muted-foreground italic py-1">U ovom razdoblju nema zabilježenih operacija u sustavu.</p>
            ) : (
              <div className="space-y-3">
                {/* Područja rada (kompaktne kartice) */}
                {reportData.details.logsSummaryByCategory && reportData.details.logsSummaryByCategory.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 print:grid-cols-5 gap-2 text-xs">
                    {reportData.details.logsSummaryByCategory.map((cat: any, idx: number) => (
                      <div key={idx} className="p-2.5 rounded-lg border border-border bg-slate-50/80 flex flex-col justify-between">
                        <span className="text-[10px] font-semibold text-slate-500 uppercase leading-tight">{cat.category}</span>
                        <div className="flex items-baseline justify-between mt-1.5">
                          <span className="text-base font-bold text-[#1B2B36]">{cat.count}</span>
                          <span className="text-[10px] text-slate-400">{cat.uniqueActionsCount} vrst{cat.uniqueActionsCount === 1 ? "a" : "e"}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* 1. Sažetak rada po korisnicima / administratorima */}
                {reportData.details.logsSummaryByUser && reportData.details.logsSummaryByUser.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-border text-xs">
                    <div className="bg-slate-100/90 px-3 py-1.5 border-b border-border font-semibold text-slate-700 text-[11px] uppercase tracking-wider">
                      A) Pregled aktivnosti po administratorima i korisnicima sustava
                    </div>
                    <table className="w-full text-left">
                      <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border text-[11px]">
                        <tr>
                          <th className="p-2 w-44">Korisnik i uloga</th>
                          <th className="p-2">Sažetak izvršenih radnji (vrsta i broj ponavljanja)</th>
                          <th className="p-2 w-36 whitespace-nowrap">Zadnja aktivnost</th>
                          <th className="p-2 w-24 text-right whitespace-nowrap">Ukupno</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {reportData.details.logsSummaryByUser.map((u: any, idx: number) => (
                          <tr key={idx} className="hover:bg-slate-50/70">
                            <td className="p-2 align-top">
                              <div className="font-semibold text-slate-900">{u.userName}</div>
                              <div className="text-[10px] text-slate-500 capitalize">{u.userRole || "korisnik"}</div>
                            </td>
                            <td className="p-2 align-top">
                              <div className="flex flex-wrap gap-1">
                                {(u.topActions || []).map((a: any, i: number) => (
                                  <span
                                    key={i}
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-[11px] text-slate-700"
                                  >
                                    <span>{a.action}</span>
                                    <strong className="text-[#1B2B36] font-mono">{a.count}&times;</strong>
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="p-2 align-top text-slate-500 font-mono text-[11px] whitespace-nowrap">
                              {formatDateTimeDMY(u.lastTimestamp)}
                            </td>
                            <td className="p-2 align-top text-right font-bold text-[#1B2B36] font-mono">
                              {u.totalCount}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* 2. Sažetak po vrstama operacija u sustavu */}
                {reportData.details.logsSummaryByAction && reportData.details.logsSummaryByAction.length > 0 && (
                  <div className="overflow-x-auto rounded-lg border border-border text-xs">
                    <div className="bg-slate-100/90 px-3 py-1.5 border-b border-border font-semibold text-slate-700 text-[11px] uppercase tracking-wider">
                      B) Zbirni pregled po vrstama operacija u sustavu
                    </div>
                    <table className="w-full text-left">
                      <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border text-[11px]">
                        <tr>
                          <th className="p-2">Vrsta operacije</th>
                          <th className="p-2">Područje sustava</th>
                          <th className="p-2">Izvršitelji</th>
                          <th className="p-2 whitespace-nowrap">Zadnje izvršeno</th>
                          <th className="p-2 text-right whitespace-nowrap">Broj radnji</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {reportData.details.logsSummaryByAction.map((act: any, idx: number) => (
                          <tr key={idx} className="hover:bg-slate-50/70">
                            <td className="p-1.5 px-2 font-semibold text-slate-800">{act.action}</td>
                            <td className="p-1.5 px-2 text-slate-500 text-[11px]">{act.category}</td>
                            <td className="p-1.5 px-2 text-slate-700 text-[11px]">{(act.users || []).join(", ")}</td>
                            <td className="p-1.5 px-2 text-slate-500 font-mono text-[11px] whitespace-nowrap">
                              {formatDateTimeDMY(act.lastTimestamp)}
                            </td>
                            <td className="p-1.5 px-2 text-right font-bold text-[#1B2B36] font-mono">
                              {act.count}&times;
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
          </>
          )}

          {/* DODATNO POGLAVLJE: PRIKUPLJENI PODACI ČLANOVA, DJELATNOST PO MODULIMA I NADOGRADNJE APLIKACIJE */}
          <div className="space-y-6 pt-4 border-t border-border">
            {showSec("membership") && (
            <div className="space-y-3">
              <h3 className="font-serif text-base font-bold text-[#1B2B36] border-b border-slate-200 pb-1.5">
                IX. Prikupljeni podaci članova i popunjenost matične knjige
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg border border-border bg-slate-50/70 p-3">
                  <span className="text-muted-foreground block text-[11px]">Poslane zamolbe (Link + PDF)</span>
                  <span className="text-lg font-bold text-[#1B2B36]">{reportData.summary.dataRequestsSentCount || 0}</span>
                </div>
                <div className="rounded-lg border border-border bg-slate-50/70 p-3">
                  <span className="text-muted-foreground block text-[11px]">Pogledane online forme</span>
                  <span className="text-lg font-bold text-blue-700">{reportData.summary.viewedMemberFormsCount || 0}</span>
                </div>
                <div className="rounded-lg border border-border bg-emerald-50/70 p-3">
                  <span className="text-muted-foreground block text-[11px]">Popunjene i predane forme</span>
                  <span className="text-lg font-bold text-emerald-700">{reportData.summary.submittedMemberFormsCount || 0}</span>
                </div>
                <div className="rounded-lg border border-border bg-pink-50/70 p-3">
                  <span className="text-muted-foreground block text-[11px]">Rođendanske čestitke / Pozivnice</span>
                  <span className="text-lg font-bold text-pink-700">
                    {reportData.summary.birthdayEmailsSentCount || 0} / {reportData.summary.invitationsSentCount || 0}
                  </span>
                </div>
              </div>

              {reportData.details.submittedMemberForms && reportData.details.submittedMemberForms.length > 0 && (
                <div className="rounded-lg border border-border overflow-hidden text-xs">
                  <div className="bg-emerald-50 px-3 py-1.5 border-b border-border font-semibold text-emerald-950 text-[11px]">
                    Članovi koji su u traženom razdoblju popunili i predali podatke ({reportData.details.submittedMemberForms.length}):
                  </div>
                  <div className="divide-y divide-border">
                    {reportData.details.submittedMemberForms.map((f: any) => (
                      <div key={f.id} className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                        <div>
                          <span className="font-semibold text-slate-900">{f.name}</span>
                          <span className="text-slate-600 ml-2">
                            — Dopunjena polja: {(f.updatedFields || []).join(", ") || "potvrđeni postojeći podaci"}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-slate-500">{formatDateTimeDMY(f.submittedAt)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {reportData.details.completeness && (
                <div className="rounded-lg border border-border bg-slate-50/60 p-3 text-xs text-slate-700">
                  <strong>Stanje prikupljenih podataka u bazi (od ukupno {reportData.details.completeness.total} članova):</strong>{" "}
                  OIB: <strong>{reportData.details.completeness.withOib}</strong> • Datum rođenja: <strong>{reportData.details.completeness.withBirthDate}</strong> • Mjesto rođenja: <strong>{reportData.details.completeness.withBirthPlace}</strong> • Mobitel/Telefon: <strong>{reportData.details.completeness.withPhone}</strong> • Zanimanje: <strong>{reportData.details.completeness.withOccupation}</strong> • Radno iskustvo: <strong>{reportData.details.completeness.withWorkExperience}</strong> • Vještine: <strong>{reportData.details.completeness.withHobbiesSkills}</strong> • Strani jezici: <strong>{reportData.details.completeness.withForeignLanguages}</strong> • Lokacije i prezimena koja istražuje: <strong>{reportData.details.completeness.withResearchAreas}</strong>.
                </div>
              )}
            </div>
            )}

            {/* X. RODOSLOVNA ISTRAŽIVANJA, ZATVORENI PREDMETI, ISTRAŽIVAČI I ZADOVOLJSTVO */}
            {showSec("research") && (
            <div className="space-y-4">
              <h3 className="font-serif text-base font-bold text-[#1B2B36] border-b border-slate-200 pb-1.5 flex items-center gap-2">
                <FileSearch className="h-4 w-4 text-[#CEA369]" />
                X. Rodoslovna istraživanja, zatvoreni predmeti i zadovoljstvo korisnika
              </h3>

              {/* 5 KPI kartica za istraživačke upite */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="rounded-lg border border-border bg-white p-3">
                  <span className="text-muted-foreground block text-[11px]">Zaprimljeno u razdoblju</span>
                  <span className="text-xl font-bold text-[#1B2B36]">{reportData.summary.inquiriesCount || 0}</span>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3">
                  <span className="text-emerald-900 block text-[11px]">Zatvoreno u razdoblju</span>
                  <span className="text-xl font-bold text-emerald-700">{reportData.summary.inquiriesClosedInPeriodCount || 0}</span>
                </div>
                <div className="rounded-lg border border-blue-200 bg-blue-50/50 p-3">
                  <span className="text-blue-900 block text-[11px]">Proslijeđeno istraživačima</span>
                  <span className="text-xl font-bold text-blue-800">{reportData.summary.forwardedInquiriesCount || 0}</span>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                  <span className="text-amber-900 block text-[11px]">Još u postupku</span>
                  <span className="text-xl font-bold text-amber-800">{reportData.summary.inProgressInquiriesCount || 0}</span>
                  <span className="text-[10px] text-amber-700 block">
                    U radu: {reportData.summary.activeInProgressInquiriesCount || 0} &bull; Čeka: {reportData.summary.unassignedInquiriesCount || 0}
                  </span>
                </div>
                <div className="rounded-lg border border-border bg-slate-50/80 p-3">
                  <span className="text-muted-foreground block text-[11px]">Prosj. trajanje rješavanja</span>
                  <span className="text-xl font-bold text-[#1B2B36]">
                    {reportData.summary.avgResolutionDays !== null && reportData.summary.avgResolutionDays !== undefined
                      ? `${reportData.summary.avgResolutionDays} d.`
                      : "—"}
                  </span>
                </div>
              </div>

              {/* Raspodjela proslijeđenih upita po istraživačima */}
              <div className="overflow-x-auto rounded-lg border border-border text-xs">
                <div className="bg-slate-100/90 px-3 py-1.5 border-b border-border font-semibold text-slate-700 text-[11px] uppercase tracking-wider">
                  A) Raspodjela istraživanja po istraživačima ({(reportData.details.inquiriesByResearcher || []).length})
                </div>
                {(reportData.details.inquiriesByResearcher || []).length === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground italic">
                    U odabranom razdoblju nije bilo upita proslijeđenih istraživačima.
                  </p>
                ) : (
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border text-[11px]">
                      <tr>
                        <th className="p-2 w-10">R.br.</th>
                        <th className="p-2">Istraživač</th>
                        <th className="p-2 text-right">Proslijeđeno</th>
                        <th className="p-2 text-right">U postupku</th>
                        <th className="p-2 text-right">Zatvoreno (razd.)</th>
                        <th className="p-2">Predmeti</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(reportData.details.inquiriesByResearcher || []).map((rg: any, idx: number) => (
                        <tr key={rg.researcherName} className="hover:bg-slate-50/70">
                          <td className="p-2 text-slate-500 font-mono">{idx + 1}.</td>
                          <td className="p-2 font-semibold text-slate-900">{rg.researcherName}</td>
                          <td className="p-2 text-right font-bold text-[#1B2B36] font-mono">{rg.totalAssigned}</td>
                          <td className="p-2 text-right font-semibold text-amber-700 font-mono">{rg.inProgressCount}</td>
                          <td className="p-2 text-right font-semibold text-emerald-700 font-mono">{rg.closedInPeriodCount ?? rg.completedCount}</td>
                          <td className="p-2 text-slate-600 text-[11px]">
                            {(rg.inquiries || []).map((iq: any) => `#${iq.id} ${iq.subject} (${iq.statusLabel})`).join(" • ") || "Predmeti iz ranijih razdoblja"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              {/* Popis svih zaprimljenih upita u razdoblju */}
              {(reportData.details.inquiries || []).length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-border text-xs">
                  <div className="bg-slate-100/90 px-3 py-1.5 border-b border-border font-semibold text-slate-700 text-[11px] uppercase tracking-wider">
                    B) Popis zaprimljenih upita za istraživanje u razdoblju ({reportData.details.inquiries.length})
                  </div>
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border text-[11px]">
                      <tr>
                        <th className="p-2 w-14">ID</th>
                        <th className="p-2 whitespace-nowrap">Datum</th>
                        <th className="p-2">Naručitelj</th>
                        <th className="p-2">Predmet / Tema</th>
                        <th className="p-2">Istraživač</th>
                        <th className="p-2">Status postupka</th>
                        <th className="p-2 text-right">Anketa zadov.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {reportData.details.inquiries.map((inq: any) => (
                        <tr key={inq.id} className="hover:bg-slate-50/70">
                          <td className="p-2 font-mono text-slate-500">#{inq.id}</td>
                          <td className="p-2 text-slate-600 whitespace-nowrap">{formatDateDMY(inq.inquiry_date || inq.created_at)}</td>
                          <td className="p-2 font-medium text-slate-900">{inq.requester_name}</td>
                          <td className="p-2 text-slate-700">{inq.subject}</td>
                          <td className="p-2 text-slate-700">{inq.assigned_to_name || "Nije dodijeljeno"}</td>
                          <td className="p-2">
                            <Badge
                              variant="outline"
                              className={
                                inq.stage === "zavrseno"
                                  ? "bg-emerald-50 text-emerald-800 border-emerald-200 text-[10px]"
                                  : inq.stage === "uradu"
                                  ? "bg-amber-50 text-amber-800 border-amber-200 text-[10px]"
                                  : "bg-slate-100 text-slate-700 border-slate-300 text-[10px]"
                              }
                            >
                              {inq.statusLabel || inq.status}
                            </Badge>
                          </td>
                          <td className="p-2 text-right text-[11px]">
                            {inq.feedback?.submitted_at ? (
                              <span className="font-semibold text-amber-700">
                                ★ {Number(inq.feedback.average_rating || 0).toFixed(2)}/5
                              </span>
                            ) : inq.feedback?.sent_at ? (
                              <span className="text-blue-700">Poslana</span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* B2) Popis zatvorenih predmeta u razdoblju (uklj. ranije zaprimljene) */}
              {(reportData.details.closedInquiries || []).length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-emerald-200 text-xs">
                  <div className="bg-emerald-50/80 px-3 py-1.5 border-b border-emerald-200 font-semibold text-emerald-950 text-[11px] uppercase tracking-wider">
                    B2) Završeni i zatvoreni predmeti u razdoblju ({reportData.details.closedInquiries.length})
                  </div>
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border text-[11px]">
                      <tr>
                        <th className="p-2 w-14">ID</th>
                        <th className="p-2 whitespace-nowrap">Zaprimljeno</th>
                        <th className="p-2 whitespace-nowrap">Zatvoreno</th>
                        <th className="p-2">Predmet / Tema</th>
                        <th className="p-2">Naručitelj</th>
                        <th className="p-2">Istraživač</th>
                        <th className="p-2 text-right">Trajanje</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {reportData.details.closedInquiries.map((ci: any) => (
                        <tr key={ci.id} className="hover:bg-slate-50/70">
                          <td className="p-2 font-mono text-slate-500">#{ci.id}</td>
                          <td className="p-2 text-slate-600 whitespace-nowrap">{formatDateDMY(ci.receivedDate)}</td>
                          <td className="p-2 font-semibold text-emerald-700 whitespace-nowrap">{formatDateDMY(ci.closedDate)}</td>
                          <td className="p-2 text-slate-800">
                            {ci.subject}
                            {ci.receivedBeforePeriod && (
                              <Badge variant="outline" className="ml-1.5 text-[10px] bg-blue-50 text-blue-700 border-blue-200">
                                raniji upit
                              </Badge>
                            )}
                          </td>
                          <td className="p-2 text-slate-700">{ci.requester_name}</td>
                          <td className="p-2 text-slate-700">{ci.assigned_to_name}</td>
                          <td className="p-2 text-right font-mono font-semibold text-slate-800">{ci.resolutionDays} d.</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* C) Anketa zadovoljstva korisnika nakon završenog istraživanja */}
              {(() => {
                const fb = reportData.details.inquiryFeedback || {}
                const fin = fb.financialSupport || {}
                const qAvg = Array.isArray(fb.questionAverages) ? fb.questionAverages : []
                const fbItems = Array.isArray(fb.items) ? fb.items : []
                return (
                  <div className="rounded-lg border border-amber-200/80 bg-amber-50/25 p-3.5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-[#1B2B36] flex items-center gap-1.5">
                        <Star className="h-4 w-4 text-amber-500" />
                        C) Anketa zadovoljstva korisnika nakon završenog istraživanja
                      </span>
                      <span className="text-[11px] text-slate-600">
                        Stopa odgovora: <strong>{fb.responseRatePct ?? 0}%</strong>
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="rounded-md border border-border bg-white p-2.5">
                        <span className="text-muted-foreground block text-[10px] uppercase">Poslano upitnika</span>
                        <span className="text-lg font-bold text-[#1B2B36]">{fb.totalSent ?? 0}</span>
                        <span className="text-[10px] text-slate-500 block">Otvoreno: {fb.totalOpened ?? 0}</span>
                      </div>
                      <div className="rounded-md border border-emerald-200 bg-white p-2.5">
                        <span className="text-muted-foreground block text-[10px] uppercase">Ispunjeno ocjena</span>
                        <span className="text-lg font-bold text-emerald-700">{fb.totalSubmitted ?? 0}</span>
                        <span className="text-[10px] text-slate-500 block">Odaziv: {fb.responseRatePct ?? 0}%</span>
                      </div>
                      <div className="rounded-md border border-amber-200 bg-white p-2.5">
                        <span className="text-muted-foreground block text-[10px] uppercase">Prosječna ocjena</span>
                        <span className="text-lg font-bold text-amber-700">
                          {(fb.totalSubmitted ?? 0) > 0 ? `${Number(fb.overallAverage || 0).toFixed(2)} / 5` : "—"}
                        </span>
                      </div>
                      <div className="rounded-md border border-border bg-white p-2.5">
                        <span className="text-muted-foreground block text-[10px] uppercase">Financijska podrška</span>
                        <span className="text-sm font-bold text-[#1B2B36]">
                          Da: {fin.da ?? 0} &bull; Možda: {fin.mozda ?? 0}
                        </span>
                        <span className="text-[10px] text-slate-500 block">Poslane upute: {fin.paymentInfoSentCount ?? 0}</span>
                      </div>
                    </div>

                    {(fb.totalSubmitted ?? 0) > 0 && qAvg.length > 0 && (
                      <div className="overflow-x-auto rounded-md border border-border bg-white">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border">
                            <tr>
                              <th className="p-2">Pitanje iz ankete zadovoljstva</th>
                              <th className="p-2 text-right">Broj ocjena</th>
                              <th className="p-2 text-right">Prosjek (1–5)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border">
                            {qAvg.map((qa: any) => (
                              <tr key={qa.key}>
                                <td className="p-2 text-slate-800">{qa.shortTitle}</td>
                                <td className="p-2 text-right font-mono text-slate-600">{qa.count}</td>
                                <td className="p-2 text-right font-bold text-amber-700 font-mono">
                                  {qa.count > 0 ? `${Number(qa.average || 0).toFixed(2)} ★` : "—"}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {fbItems.filter((it: any) => it.submitted_at && it.comment).length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-semibold text-slate-700">Komentari naručitelja istraživanja:</p>
                        {fbItems
                          .filter((it: any) => it.submitted_at && it.comment)
                          .map((it: any) => (
                            <div key={it.id} className="rounded border border-border bg-white px-2.5 py-1.5 text-[11px]">
                              <span className="font-semibold text-slate-900">#{it.inquiry_id} {it.requester_name}</span>{" "}
                              <span className="text-amber-700 font-mono">({Number(it.average_rating || 0).toFixed(2)}/5)</span>:{" "}
                              <span className="text-slate-700 italic">&bdquo;{it.comment}&rdquo;</span>
                            </div>
                          ))}
                      </div>
                    )}
                  </div>
                )
              })()}

            </div>
            )}

            {/* XI. PROJEKTI, KNJIŽNICA (DIGITALIZACIJA) I GLASOVANJA */}
            {showSec("projects_library_polls") && (
            <div className="space-y-4">
              <h3 className="font-serif text-base font-bold text-[#1B2B36] border-b border-slate-200 pb-1.5 flex items-center gap-2">
                <FolderKanban className="h-4 w-4 text-[#CEA369]" />
                XI. Projekti, knjižnica (digitalizacija) i elektronička glasovanja
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg border border-border bg-white p-3">
                  <span className="text-muted-foreground block text-[11px]">Projekti društva</span>
                  <span className="text-lg font-bold text-[#1B2B36]">
                    {reportData.summary.activeProjectsCount ?? 0} aktivnih / {reportData.summary.projectsCount || 0} ukupno
                  </span>
                </div>
                <div className="rounded-lg border border-border bg-white p-3">
                  <span className="text-muted-foreground block text-[11px]">Knjižnica (ukupno / digitalizirano)</span>
                  <span className="text-lg font-bold text-[#1B2B36]">
                    {reportData.details?.libraryStats?.totalBooks ?? 0} knjiga ({reportData.details?.libraryStats?.digitizedBooksCount ?? 0} dig.) &bull; {reportData.details?.libraryStats?.totalJournals ?? 0} čas.
                  </span>
                  <span className="text-[10px] text-slate-500 block">
                    Novo u razdoblju: {reportData.summary.newBooksCount || 0} knj. / {reportData.summary.newJournalsCount || 0} čas. &bull; Suglasnost prava: {reportData.details?.libraryStats?.rightsConsentCount ?? 0}/{reportData.details?.libraryStats?.rightsContactedCount ?? 0}
                  </span>
                </div>
                <div className="rounded-lg border border-border bg-white p-3">
                  <span className="text-muted-foreground block text-[11px]">Provedena glasovanja i ankete</span>
                  <span className="text-lg font-bold text-[#1B2B36]">{reportData.summary.votesCount || 0}</span>
                </div>
              </div>

              {(reportData.details.projects || []).length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-border text-xs">
                  <div className="bg-slate-100/90 px-3 py-1.5 border-b border-border font-semibold text-slate-700 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                    <FolderKanban className="h-3.5 w-3.5 text-[#CEA369]" />
                    Popis projekata društva ({reportData.details.projects.length})
                  </div>
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border text-[11px]">
                      <tr>
                        <th className="p-2">Naziv projekta</th>
                        <th className="p-2">Voditelj</th>
                        <th className="p-2">Status</th>
                        <th className="p-2 text-right">Napredak</th>
                        <th className="p-2 text-right">Početak</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {reportData.details.projects.slice(0, 25).map((p: any) => (
                        <tr key={p.id} className="hover:bg-slate-50/70">
                          <td className="p-2 font-medium text-slate-900">{p.title}</td>
                          <td className="p-2 text-slate-600">{p.lead_member_name || "—"}</td>
                          <td className="p-2">
                            <Badge variant="outline" className="text-[10px]">{p.status || "active"}</Badge>
                          </td>
                          <td className="p-2 text-right font-mono font-semibold text-emerald-700">{p.progress ?? 0}%</td>
                          <td className="p-2 text-right text-slate-500">{formatDateDMY(p.start_date || p.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {((reportData.details.books || []).length > 0 || (reportData.details.journals || []).length > 0) && (
                <div className="overflow-x-auto rounded-lg border border-border text-xs">
                  <div className="bg-slate-100/90 px-3 py-1.5 border-b border-border font-semibold text-slate-700 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                    <BookOpen className="h-3.5 w-3.5 text-[#CEA369]" />
                    Novo dodano u knjižnicu u razdoblju ({(reportData.details.books || []).length + (reportData.details.journals || []).length})
                  </div>
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border text-[11px]">
                      <tr>
                        <th className="p-2">Vrsta</th>
                        <th className="p-2">Naslov</th>
                        <th className="p-2">Autor / Izdavač</th>
                        <th className="p-2">Digitalizacija / Svesci</th>
                        <th className="p-2 text-right">Dodano</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {(reportData.details.books || []).map((b: any) => (
                        <tr key={`b-${b.id}`} className="hover:bg-slate-50/70">
                          <td className="p-2 font-semibold text-slate-700">Knjiga</td>
                          <td className="p-2 font-medium text-slate-900">{b.title}</td>
                          <td className="p-2 text-slate-600">{b.author || b.publisher || "—"}</td>
                          <td className="p-2 text-slate-600">
                            {b.is_scanned ? "Skenirano" : "Neskenirano"} / {b.is_digitized ? "Digitalizirano" : "Nedigitalizirano"}
                          </td>
                          <td className="p-2 text-right text-slate-500">{formatDateDMY(b.created_at)}</td>
                        </tr>
                      ))}
                      {(reportData.details.journals || []).map((j: any) => (
                        <tr key={`j-${j.id}`} className="hover:bg-slate-50/70">
                          <td className="p-2 font-semibold text-slate-700">Časopis</td>
                          <td className="p-2 font-medium text-slate-900">{j.title}</td>
                          <td className="p-2 text-slate-600">{j.publisher || "—"}</td>
                          <td className="p-2 text-slate-600">{j.issue || j.category || "—"}</td>
                          <td className="p-2 text-right text-slate-500">{formatDateDMY(j.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {(reportData.details.votes || []).length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-border text-xs">
                  <div className="bg-slate-100/90 px-3 py-1.5 border-b border-border font-semibold text-slate-700 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                    <Vote className="h-3.5 w-3.5 text-[#CEA369]" />
                    Provedena elektronička glasovanja ({reportData.details.votes.length})
                  </div>
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border text-[11px]">
                      <tr>
                        <th className="p-2">Predmet glasovanja</th>
                        <th className="p-2">Vodeći izbor</th>
                        <th className="p-2">Status</th>
                        <th className="p-2 text-right">Glasova</th>
                        <th className="p-2 text-right">Datum</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {reportData.details.votes.map((v: any, idx: number) => (
                        <tr key={`${v.source}-${v.id}-${idx}`} className="hover:bg-slate-50/70">
                          <td className="p-2 font-medium text-slate-900">{v.title}</td>
                          <td className="p-2 text-slate-600">{v.winningOption || "—"}</td>
                          <td className="p-2">
                            <Badge variant="outline" className="text-[10px]">{v.status || "active"}</Badge>
                          </td>
                          <td className="p-2 text-right font-mono font-semibold text-[#1B2B36]">{v.totalCast ?? 0}</td>
                          <td className="p-2 text-right text-slate-500">{formatDateDMY(v.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            )}

            {/* XII. ARHIV KONTAKTIRANJA I OBAVIJESTI TIJELIMA DRUŠTVA */}
            {showSec("archive_board") && (
            <div className="space-y-4">
              <h3 className="font-serif text-base font-bold text-[#1B2B36] border-b border-slate-200 pb-1.5 flex items-center gap-2">
                <Archive className="h-4 w-4 text-[#CEA369]" />
                XII. Arhiv kontaktiranja članova i službene obavijesti tijelima društva
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="rounded-lg border border-border bg-white p-3">
                  <span className="text-muted-foreground block text-[11px]">Kontaktirano u Arhivu (razdoblje)</span>
                  <span className="text-lg font-bold text-[#1B2B36]">{reportData.details?.archiveSummary?.contactedInPeriodCount ?? 0}</span>
                  <span className="text-[10px] text-slate-500 block">
                    Ukupno ikad kontaktirano: {reportData.details?.archiveSummary?.totalEverContactedCount ?? 0}
                  </span>
                </div>
                <div className="rounded-lg border border-border bg-white p-3">
                  <span className="text-muted-foreground block text-[11px]">Preostalo za kontaktirati</span>
                  <span className="text-lg font-bold text-amber-700">{reportData.details?.archiveSummary?.remainingUncontactedCount ?? 0}</span>
                </div>
                <div className="rounded-lg border border-border bg-white p-3">
                  <span className="text-muted-foreground block text-[11px]">Obavijesti poslane tijelima</span>
                  <span className="text-lg font-bold text-[#1B2B36]">{(reportData.details?.boardAnnouncements || []).length}</span>
                </div>
              </div>

              {(reportData.details?.archiveContacts || []).length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-border text-xs">
                  <div className="bg-slate-100/90 px-3 py-1.5 border-b border-border font-semibold text-slate-700 text-[11px] uppercase tracking-wider">
                    Zadnji kontakti u modulu Arhiv ({reportData.details.archiveContacts.length})
                  </div>
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border text-[11px]">
                      <tr>
                        <th className="p-2">Datum</th>
                        <th className="p-2">Član</th>
                        <th className="p-2">Ishod</th>
                        <th className="p-2">Kontaktirao/la</th>
                        <th className="p-2">Bilješka</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {reportData.details.archiveContacts.slice(0, 20).map((ac: any, idx: number) => (
                        <tr key={`${ac.memberId}-${idx}`} className="hover:bg-slate-50/70">
                          <td className="p-2 whitespace-nowrap text-slate-600">{formatDateDMY(ac.contactedAt)}</td>
                          <td className="p-2 font-medium text-slate-900">{ac.memberName}</td>
                          <td className="p-2 text-slate-700">{ac.contactResult}</td>
                          <td className="p-2 text-slate-600">{ac.updatedByName}</td>
                          <td className="p-2 text-slate-500 italic">{ac.note || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {(reportData.details?.boardAnnouncements || []).length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-border text-xs">
                  <div className="bg-slate-100/90 px-3 py-1.5 border-b border-border font-semibold text-slate-700 text-[11px] uppercase tracking-wider flex items-center gap-1.5">
                    <Bell className="h-3.5 w-3.5 text-[#CEA369]" />
                    Službene obavijesti poslane tijelima društva ({reportData.details.boardAnnouncements.length})
                  </div>
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border text-[11px]">
                      <tr>
                        <th className="p-2">Datum i vrijeme</th>
                        <th className="p-2">Predmet obavijesti</th>
                        <th className="p-2">Pošiljatelj</th>
                        <th className="p-2 text-right">Dostavljeno</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {reportData.details.boardAnnouncements.map((ba: any) => (
                        <tr key={ba.id} className="hover:bg-slate-50/70">
                          <td className="p-2 whitespace-nowrap text-slate-600">{formatDateTimeDMY(ba.sentAt)}</td>
                          <td className="p-2 font-medium text-slate-900">{ba.subject}</td>
                          <td className="p-2 text-slate-600">{ba.senderName}</td>
                          <td className="p-2 text-right font-mono font-semibold text-emerald-700">
                            {ba.sentCount}/{ba.totalRecipients} ({ba.attachmentsCount} pril.)
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            )}

            {/* XIII. TIJELA DRUŠTVA, MANDATI I HIGIJENA PODATAKA */}
            {showSec("governance_hygiene") && reportData.details?.governance && (
            <div className="space-y-4">
              <h3 className="font-serif text-base font-bold text-[#1B2B36] border-b border-slate-200 pb-1.5 flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#CEA369]" />
                XIII. Sastav tijela društva, mandati i higijena podataka
              </h3>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                <div className="rounded-lg border border-border bg-white p-3">
                  <span className="text-muted-foreground block text-[11px]">Aktivni članovi tijela</span>
                  <span className="text-lg font-bold text-[#1B2B36]">
                    {(reportData.details.governance.activeBoardMembers || []).length}
                  </span>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/50 p-3">
                  <span className="text-amber-900 block text-[11px]">Mandati pred istekom (60 d.)</span>
                  <span className="text-lg font-bold text-amber-800">
                    {(reportData.details.governance.expiringMandates || []).length}
                  </span>
                </div>
                <div className="rounded-lg border border-red-200 bg-red-50/40 p-3">
                  <span className="text-red-900 block text-[11px]">Oznaka „Ne kontaktirati”</span>
                  <span className="text-lg font-bold text-red-700">
                    {reportData.details.governance.doNotContactCount ?? 0}
                  </span>
                </div>
                <div className="rounded-lg border border-border bg-white p-3">
                  <span className="text-muted-foreground block text-[11px]">Bez e-pošte / OIB-a</span>
                  <span className="text-lg font-bold text-slate-800">
                    {reportData.details.governance.missingEmailCount ?? 0} / {reportData.details.governance.missingOibCount ?? 0}
                  </span>
                </div>
                <div className="rounded-lg border border-border bg-white p-3">
                  <span className="text-muted-foreground block text-[11px]">Smeće (Obrisano / Vraćeno)</span>
                  <span className="text-lg font-bold text-slate-800">
                    {reportData.details.governance.trashSummary?.trashedInPeriodCount ?? 0} / {reportData.details.governance.trashSummary?.restoredInPeriodCount ?? 0}
                  </span>
                </div>
              </div>

              {(reportData.details.governance.expiringMandates || []).length > 0 && (
                <div className="rounded-lg border border-amber-300 bg-amber-50/40 p-3 space-y-2 text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-amber-950">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    Upozorenje na mandate koji istječu unutar 60 dana ili su nedavno istekli:
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {reportData.details.governance.expiringMandates.map((em: any, idx: number) => (
                      <div key={idx} className="rounded border border-amber-200 bg-white px-2.5 py-1.5 flex items-center justify-between">
                        <div>
                          <span className="font-semibold text-slate-900">{em.memberName}</span>
                          <span className="text-slate-600 block text-[11px]">{em.functionName}</span>
                        </div>
                        <Badge
                          variant="outline"
                          className={
                            em.isExpiredRecently
                              ? "bg-red-50 text-red-700 border-red-200 text-[10px]"
                              : "bg-amber-50 text-amber-800 border-amber-300 text-[10px]"
                          }
                        >
                          {formatDateDMY(em.endDate)} ({em.isExpiredRecently ? `istekao ${Math.abs(em.daysRemaining)} d.` : `još ${em.daysRemaining} d.`})
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(reportData.details.governance.activeBoardMembers || []).length > 0 && (
                <div className="overflow-x-auto rounded-lg border border-border text-xs">
                  <div className="bg-slate-100/90 px-3 py-1.5 border-b border-border font-semibold text-slate-700 text-[11px] uppercase tracking-wider">
                    Aktivni sastav tijela društva ({reportData.details.governance.activeBoardMembers.length})
                  </div>
                  <table className="w-full text-left">
                    <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-border text-[11px]">
                      <tr>
                        <th className="p-2">Član tijela</th>
                        <th className="p-2">Aktivne funkcije</th>
                        <th className="p-2">E-pošta</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {reportData.details.governance.activeBoardMembers.map((bm: any) => (
                        <tr key={bm.id} className="hover:bg-slate-50/70">
                          <td className="p-2 font-medium text-slate-900">{bm.name}</td>
                          <td className="p-2 text-slate-700">{(bm.functions || []).join(", ")}</td>
                          <td className="p-2 font-mono text-[11px] text-slate-600">{bm.email || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            )}

            {/* XIV. PROMJENE I NADOGRADNJE U APLIKACIJI (CHANGELOG) */}
            {showSec("communication_logs") && (
            <div className="space-y-3">
              <h3 className="font-serif text-base font-bold text-[#1B2B36] border-b border-slate-200 pb-1.5">
                XIV. Promjene i nadogradnje u aplikaciji „Rodoslovac” u odabranom razdoblju
              </h3>
              {reportData.details.appChangesInPeriod && reportData.details.appChangesInPeriod.length > 0 ? (
                <div className="space-y-3">
                  {reportData.details.appChangesInPeriod.map((ver: any) => (
                    <div key={ver.version} className="rounded-lg border border-border bg-slate-50/50 p-3.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2 font-bold text-[#1B2B36]">
                        <span>Verzija {ver.version} — {ver.title}</span>
                        <span className="font-mono text-[11px] text-slate-500">{ver.dateLabel}</span>
                      </div>
                      <ul className="list-disc pl-5 space-y-1 text-slate-700">
                        {(ver.changes || []).map((ch: any, cIdx: number) => (
                          <li key={cIdx}>
                            <strong className="uppercase text-[10px] text-amber-800 mr-1">[{ch.type}]</strong>
                            {ch.text}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground italic">
                  U odabranom razdoblju nema evidentiranih izdanja u popisu promjena.
                </p>
              )}
            </div>
            )}
          </div>
            </div>
          )}

          {/* XII. OVJERA I POTPISI NA KRAJU IZVJEŠĆA */}
          <div className="pt-8 mt-8 border-t-2 border-slate-200">
            <div className="grid grid-cols-2 gap-8 text-xs text-slate-700">
              <div>
                <p className="font-bold uppercase tracking-wider mb-8 text-[#1B2B36]">
                  Predsjednik društva:
                </p>
                <div className="border-b border-slate-400 w-48 mb-1"></div>
                <p className="text-[11px] text-slate-500">M.P. / Potpis</p>
              </div>

              <div className="text-right flex flex-col items-end">
                <p className="font-bold uppercase tracking-wider mb-8 text-[#1B2B36]">
                  Izvješće sastavio/la:
                </p>
                <div className="border-b border-slate-400 w-48 mb-1"></div>
                <p className="text-[11px] text-slate-500 font-medium">
                  {user?.name || "Administrator"} ({user?.role || "admin"})
                </p>
              </div>
            </div>

            <div className="mt-8 pt-4 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
              <div>Hrvatsko rodoslovno društvo &bdquo;Pavao Ritter Vitezović&rdquo; Zagreb</div>
              <div>Generirano iz aplikacije HRD-CMS &bull; Datum: {formatDateDMY(new Date())}</div>
            </div>
          </div>
        </div>
      )}

      {/* DIJALOG ZA PRIKVAČIVANJE GENERIRANOG PDF IZVJEŠĆA SJEDNICI ILI PREDAVANJU */}
      <Dialog open={showAttachDialog} onOpenChange={setShowAttachDialog}>
        <DialogContent className="print:hidden sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#1B2B36]">
              <Paperclip className="h-5 w-5 text-[#CEA369]" />
              Prikvači PDF izvješća sjednici ili predavanju
            </DialogTitle>
            <DialogDescription>
              {pdfJustGenerated
                ? "PDF izvješće (A4 Landscape s marginama) je generirano. Želite li ovaj PDF dokument odmah prikvačiti određenoj sjednici ili predavanju u odjeljak 'Prilozi'?"
                : "Odaberite sjednicu ili predavanje kojem želite prikvačiti službeno PDF izvješće (A4 Landscape format) kao priloženi dokument."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {pdfJustGenerated && (
              <div className="flex items-center gap-2.5 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <div>
                  <strong>PDF dokument je uspješno pripremljen u A4 Landscape formatu</strong> za razdoblje{" "}
                  <span className="font-mono font-semibold">{formatDateDMY(startDate)} – {formatDateDMY(endDate)}</span>.
                </div>
              </div>
            )}

            {/* Naziv dokumenta */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Naziv PDF dokumenta u prilozima:</Label>
              <Input
                value={documentName}
                onChange={(e) => setDocumentName(e.target.value)}
                placeholder={`Izvješće o radu (${formatDateDMY(startDate)} - ${formatDateDMY(endDate)}).pdf`}
                className="text-xs"
              />
            </div>

            {/* Odabir vrste događanja: Sjednica ili Predavanje */}
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Odaberite vrstu događanja:</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant={attachTargetType === "meeting" ? "default" : "outline"}
                  size="sm"
                  className={`gap-1.5 text-xs ${
                    attachTargetType === "meeting" ? "bg-[#1B2B36] text-white" : ""
                  }`}
                  onClick={() => {
                    setAttachTargetType("meeting")
                    setTargetSearch("")
                    const sorted = [...(meetings || [])].sort((a, b) => (b.date || "").localeCompare(a.date || ""))
                    setSelectedTargetId(sorted[0]?.id ?? null)
                  }}
                >
                  <Calendar className="h-3.5 w-3.5 text-[#CEA369]" />
                  Sjednice ({meetings?.length || 0})
                </Button>

                <Button
                  type="button"
                  variant={attachTargetType === "lecture" ? "default" : "outline"}
                  size="sm"
                  className={`gap-1.5 text-xs ${
                    attachTargetType === "lecture" ? "bg-[#1B2B36] text-white" : ""
                  }`}
                  onClick={() => {
                    setAttachTargetType("lecture")
                    setTargetSearch("")
                    const sorted = [...(lectures || [])].sort((a, b) => (b.date || "").localeCompare(a.date || ""))
                    setSelectedTargetId(sorted[0]?.id ?? null)
                  }}
                >
                  <Mic className="h-3.5 w-3.5 text-[#CEA369]" />
                  Predavanja i druženja ({lectures?.length || 0})
                </Button>
              </div>
            </div>

            {/* Pretraga i odabir konkretne sjednice ili predavanja */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">
                  {attachTargetType === "meeting" ? "Odaberite sjednicu:" : "Odaberite predavanje / druženje:"}
                </Label>
                <span className="text-[11px] text-muted-foreground">
                  Prikazano: {filteredTargets.length}
                </span>
              </div>

              <div className="relative">
                <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  value={targetSearch}
                  onChange={(e) => setTargetSearch(e.target.value)}
                  placeholder={
                    attachTargetType === "meeting"
                      ? "Pretraži sjednice po nazivu ili datumu (DD/MM/YYYY)..."
                      : "Pretraži predavanja po naslovu, gradu ili datumu (DD/MM/YYYY)..."
                  }
                  className="pl-8 h-8 text-xs"
                />
              </div>

              <div className="max-h-56 overflow-y-auto rounded-lg border border-border divide-y divide-border bg-slate-50/50">
                {filteredTargets.length === 0 ? (
                  <div className="p-4 text-center text-xs text-muted-foreground">
                    Nema pronađenih {attachTargetType === "meeting" ? "sjednica" : "predavanja"} za prikaz.
                  </div>
                ) : (
                  filteredTargets.map((item: any) => {
                    const isSelected = selectedTargetId === item.id
                    const attachCount = Array.isArray(item.attachments) ? item.attachments.length : 0
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedTargetId(item.id)}
                        className={`w-full text-left px-3 py-2.5 flex items-center justify-between gap-3 transition-colors text-xs ${
                          isSelected
                            ? "bg-amber-50/90 border-l-4 border-l-[#CEA369] font-medium"
                            : "hover:bg-white"
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-slate-900 truncate">{item.title}</div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5 flex-wrap">
                            <span className="font-mono text-slate-700">{formatDateDMY(item.date)}</span>
                            {item.start_time && <span>u {item.start_time}</span>}
                            <span>&bull;</span>
                            <span>
                              {attachTargetType === "meeting"
                                ? item.type || "Sjednica"
                                : item.city || item.location || "Predavanje"}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <Badge variant="outline" className="text-[10px] bg-white">
                            {attachCount} prilog{attachCount === 1 ? "" : "a"}
                          </Badge>
                          {isSelected && (
                            <span className="h-5 w-5 rounded-full bg-[#1B2B36] text-[#CEA369] flex items-center justify-center">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                        </div>
                      </button>
                    )
                  })
                )}
              </div>
            </div>

            {attachError && (
              <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 text-xs">
                {attachError}
              </div>
            )}

            {attachSuccess && (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs space-y-1.5">
                <div className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>
                    PDF izvješće „{attachSuccess.fileName}” uspješno je prikvačeno na{" "}
                    {attachSuccess.targetType === "meeting" ? "sjednicu" : "predavanje"}:{" "}
                    <strong className="underline">{attachSuccess.targetTitle}</strong>!
                  </span>
                </div>
                <div className="pl-6">
                  <Link
                    href={attachSuccess.targetType === "meeting" ? "/meetings" : "/lectures"}
                    className="text-emerald-700 font-semibold hover:underline inline-flex items-center gap-1"
                  >
                    Otvori modul {attachSuccess.targetType === "meeting" ? "Sjednice" : "Predavanja i druženja"} &rarr;
                  </Link>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="gap-2.5">
            <CloseActionButton
              label="Zatvori"
              onClick={() => setShowAttachDialog(false)}
            />
            <Button
              type="button"
              disabled={!selectedTargetId || attachingPdf}
              onClick={handleAttachPdfToEvent}
              className={ACTION_BUTTON_STYLES.save}
            >
              <Paperclip className="h-4 w-4 text-[#CEA369]" />
              {attachingPdf
                ? "Prikvačivanje PDF-a..."
                : `Prikvači PDF na ${attachTargetType === "meeting" ? "odabranu sjednicu" : "odabrano predavanje"}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {reportData && (
        <ReportSendBoardDialog
          open={showSendBoardDialog}
          onOpenChange={setShowSendBoardDialog}
          startDate={startDate}
          endDate={endDate}
          reportType={reportType}
          reportData={reportData}
          selectedSections={selectedSections}
          narrativeText={narrativeText}
          templateId={templateId}
        />
      )}
    </div>
  )
}
