"use client"

import * as React from "react"
import { toast } from "sonner"
import { Member, useMembers } from "@/contexts/members-context"
import { useSettings } from "@/contexts/settings-context"
import { useAuth } from "@/contexts/auth-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { ACTION_BUTTON_STYLES, CloseActionButton } from "@/components/ui/action-bar"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Switch } from "@/components/ui/switch"
import {
  DollarSign,
  Mail,
  CheckCircle,
  AlertCircle,
  Send,
  Clock,
  Users,
  FileText,
  Eye,
  Edit3,
  QrCode,
  RefreshCw,
  AlertTriangle,
  Search,
  HeartHandshake,
} from "lucide-react"
import { formatInvitationDateTime } from "./invitation-preview-dialog"
import { buildHrdMasterEmail, escapeHtml } from "@/lib/hrd-email-system"
import { formatDateDMY, buildClientSenderIdentity } from "@/lib/utils"
import { EmailSendProgressBanner } from "@/components/email-send-progress-banner"
import {
  consumeEmailSendStream,
  INITIAL_BULK_EMAIL_PROGRESS,
  type BulkEmailProgressState,
} from "@/lib/bulk-email-stream"
import {
  DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS,
  DEFAULT_SECOND_PAYMENT_REMINDER_BODY,
  DEFAULT_SECOND_PAYMENT_REMINDER_SUBJECT,
  getMemberPaymentReminderState,
  isMemberUnpaidForReminder,
  renderMemberPaymentTemplate,
  type MemberReminderCandidateLike,
} from "@/lib/member-payment-reminders"

export type BulkDebtorFilter = "all" | "no_reminder" | "first_sent" | "ready_for_second"

const isExpelledMember = (m?: Member | null) =>
  Boolean(m?.expelled || m?.status === "expired" || m?.status_clana === "ISPISAN")

interface PaymentReminderDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mode: "single" | "bulk"
  member?: Member | null
  debtorsList?: Member[]
  initialStage?: 1 | 2
  initialDebtorFilter?: BulkDebtorFilter
  onSuccess?: () => void
}

export function PaymentReminderDialog({
  open,
  onOpenChange,
  mode,
  member,
  debtorsList,
  initialStage,
  initialDebtorFilter,
  onSuccess,
}: PaymentReminderDialogProps) {
  const { members, updateMember } = useMembers()
  const { settings } = useSettings()
  const { user } = useAuth()
  const { addLog } = useActivityLog()

  const cooldownDays =
    typeof settings?.paymentReminderCooldownDays === "number" && settings.paymentReminderCooldownDays >= 0
      ? settings.paymentReminderCooldownDays
      : DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS

  const [reminderStage, setReminderStage] = React.useState<1 | 2>(1)
  const [ignoreCooldown, setIgnoreCooldown] = React.useState(false)
  const [excludeExpelled, setExcludeExpelled] = React.useState(true)
  const [bulkDebtorFilter, setBulkDebtorFilter] = React.useState<BulkDebtorFilter>("all")

  const [subject, setSubject] = React.useState("")
  const [customBody, setCustomBody] = React.useState("")
  const [viewMode, setViewMode] = React.useState<"preview" | "edit">("preview")
  const [includeSlip, setIncludeSlip] = React.useState(true)
  const [includeQr, setIncludeQr] = React.useState(true)
  const [debtorSearch, setDebtorSearch] = React.useState("")
  const [testEmailAddress, setTestEmailAddress] = React.useState("")

  const [selectedBulkIds, setSelectedBulkIds] = React.useState<number[]>([])

  const [isSending, setIsSending] = React.useState(false)
  const [isSendingTest, setIsSendingTest] = React.useState(false)
  const [sendProgress, setSendProgress] = React.useState<BulkEmailProgressState>(INITIAL_BULK_EMAIL_PROGRESS)
  const sendAbortRef = React.useRef<AbortController | null>(null)
  const [sendResult, setSendResult] = React.useState<{
    status: "idle" | "success" | "error"
    message: string
    count?: number
    errors?: number
    sentAt?: string
    details?: string[]
  }>({ status: "idle", message: "" })

  const resolveTemplateForStage = React.useCallback(
    (stage: 1 | 2) => {
      if (stage === 2) {
        return {
          subj:
            String(settings?.secondPaymentEmailSubject || "").trim() ||
            DEFAULT_SECOND_PAYMENT_REMINDER_SUBJECT,
          body:
            String(settings?.secondPaymentEmailBody || "").trim() ||
            DEFAULT_SECOND_PAYMENT_REMINDER_BODY,
        }
      }
      return {
        subj: settings?.paymentEmailSubject || "Obavijest o nepodmirenoj članarini — HRD „Pavao Ritter Vitezović”",
        body:
          settings?.paymentEmailBody ||
          'Poštovani/a {{name}},\n\nPrema evidenciji Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”, molimo Vas za podmirenje godišnje članarine za tekuće razdoblje.\n\nUkoliko ste već izvršili uplatu u zadnjih nekoliko dana, molimo Vas da zanemarite ovu obavijest.',
      }
    },
    [settings]
  )

  // Osnovni skup nepodmirenih članova prije primjene filtera za ispisane/odjavljene
  const exclusionStats = React.useMemo(() => {
    const source = debtorsList && debtorsList.length > 0 ? debtorsList : members
    let deceasedCount = 0
    let doNotContactCount = 0
    let expelledCount = 0
    for (const m of source) {
      if (m.deceased) {
        deceasedCount++
        continue
      }
      if (!isMemberUnpaidForReminder(m)) continue
      if (m.doNotContact) {
        doNotContactCount++
        continue
      }
      if (isExpelledMember(m)) {
        expelledCount++
      }
    }
    return { deceasedCount, doNotContactCount, expelledCount }
  }, [debtorsList, members])

  // Svi nepodmireni članovi (uvijek isključuje preminule, DNC, počasne, oslobođene; opcionalno isključuje ispisane/odjavljene)
  const allDebtors = React.useMemo(() => {
    if (mode === "single") return []
    const base =
      debtorsList && debtorsList.length > 0
        ? debtorsList
        : members.filter((m) => isMemberUnpaidForReminder(m))
    return base.filter((m) => {
      if (m.deceased || m.doNotContact) return false
      if (!isMemberUnpaidForReminder(m)) return false
      if (excludeExpelled && isExpelledMember(m)) return false
      return true
    })
  }, [mode, debtorsList, members, excludeExpelled])

  const debtorCounts = React.useMemo(() => {
    let noReminder = 0
    let firstSent = 0
    let readyForSecond = 0
    for (const d of allDebtors) {
      const st = getMemberPaymentReminderState(d, cooldownDays)
      if (!st.hasActiveReminder) noReminder++
      else if (st.activeCycleCount >= 1) firstSent++
      if (st.isReadyForSecond) readyForSecond++
    }
    return {
      all: allDebtors.length,
      noReminder,
      firstSent,
      readyForSecond,
    }
  }, [allDebtors, cooldownDays])

  const filteredDebtors = React.useMemo(() => {
    return allDebtors.filter((d) => {
      const st = getMemberPaymentReminderState(d, cooldownDays)
      if (bulkDebtorFilter === "no_reminder" && st.hasActiveReminder) return false
      if (bulkDebtorFilter === "first_sent" && (!st.hasActiveReminder || st.activeCycleCount < 1)) return false
      if (bulkDebtorFilter === "ready_for_second" && !st.isReadyForSecond) return false

      if (debtorSearch.trim()) {
        const q = debtorSearch.toLowerCase().trim()
        const hay = `${d.name || ""} ${d.email || ""} ${d.registryNumber || ""}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [allDebtors, bulkDebtorFilter, debtorSearch, cooldownDays])

  const computeSelectableIdsForStage = React.useCallback(
    (list: Member[], stage: 1 | 2, bypassCooldown: boolean) => {
      return list
        .filter((d) => {
          const st = getMemberPaymentReminderState(d, cooldownDays)
          if (!st.isEligibleTarget) return false
          if (stage === 2 && !bypassCooldown && st.isInCooldown) return false
          return true
        })
        .map((d) => d.id)
    },
    [cooldownDays]
  )

  const prevOpenRef = React.useRef(false)

  React.useEffect(() => {
    if (open && !prevOpenRef.current) {
      prevOpenRef.current = true
      const singleState = member ? getMemberPaymentReminderState(member, cooldownDays) : null
      const defaultStage: 1 | 2 =
        initialStage ?? (mode === "single" && singleState?.recommendedStage === 2 ? 2 : 1)
      const defaultFilter: BulkDebtorFilter =
        initialDebtorFilter ?? (defaultStage === 2 ? "first_sent" : "all")

      const tpl = resolveTemplateForStage(defaultStage)
      setReminderStage(defaultStage)
      setBulkDebtorFilter(defaultFilter)
      setIgnoreCooldown(false)
      setExcludeExpelled(true)
      setSubject(tpl.subj)
      setCustomBody(tpl.body)
      setViewMode("preview")
      setSendResult({ status: "idle", message: "" })
      setSendProgress(INITIAL_BULK_EMAIL_PROGRESS)
      setIncludeSlip(Boolean(settings?.paymentSlipUrl))
      setIncludeQr(Boolean(settings?.paymentQrUrl))
      setDebtorSearch("")
      setTestEmailAddress(user?.email || settings?.smtpFrom || "")

      if (mode === "bulk") {
        const defaultUnpaid = (debtorsList && debtorsList.length > 0 ? debtorsList : members).filter(
          (m) => !m.deceased && !m.doNotContact && isMemberUnpaidForReminder(m) && !isExpelledMember(m)
        )
        const initiallyFiltered = defaultUnpaid.filter((d) => {
          const st = getMemberPaymentReminderState(d, cooldownDays)
          if (defaultFilter === "no_reminder") return !st.hasActiveReminder
          if (defaultFilter === "first_sent") return st.hasActiveReminder && st.activeCycleCount >= 1
          if (defaultFilter === "ready_for_second") return st.isReadyForSecond
          return true
        })
        setSelectedBulkIds(computeSelectableIdsForStage(initiallyFiltered, defaultStage, false))
      }
    } else if (!open) {
      prevOpenRef.current = false
    }
  }, [
    open,
    mode,
    member,
    allDebtors,
    settings,
    initialStage,
    initialDebtorFilter,
    cooldownDays,
    resolveTemplateForStage,
    computeSelectableIdsForStage,
    user?.email,
  ])

  const handleStageSwitch = (nextStage: 1 | 2) => {
    setReminderStage(nextStage)
    const tpl = resolveTemplateForStage(nextStage)
    setSubject(tpl.subj)
    setCustomBody(tpl.body)
    if (mode === "bulk") {
      if (nextStage === 2 && bulkDebtorFilter === "all") {
        setBulkDebtorFilter("first_sent")
        const firstSentList = allDebtors.filter((d) => {
          const st = getMemberPaymentReminderState(d, cooldownDays)
          return st.hasActiveReminder && st.activeCycleCount >= 1
        })
        setSelectedBulkIds(computeSelectableIdsForStage(firstSentList, 2, ignoreCooldown))
      } else {
        setSelectedBulkIds(computeSelectableIdsForStage(filteredDebtors, nextStage, ignoreCooldown))
      }
    }
  }

  const handleBulkFilterChange = (nextFilter: BulkDebtorFilter) => {
    setBulkDebtorFilter(nextFilter)
    const nextList = allDebtors.filter((d) => {
      const st = getMemberPaymentReminderState(d, cooldownDays)
      if (nextFilter === "no_reminder") return !st.hasActiveReminder
      if (nextFilter === "first_sent") return st.hasActiveReminder && st.activeCycleCount >= 1
      if (nextFilter === "ready_for_second") return st.isReadyForSecond
      return true
    })
    setSelectedBulkIds(computeSelectableIdsForStage(nextList, reminderStage, ignoreCooldown))
  }

  const singleMemberState = React.useMemo(
    () => (mode === "single" && member ? getMemberPaymentReminderState(member, cooldownDays) : null),
    [mode, member, cooldownDays]
  )

  const firstSelectedDebtor = React.useMemo(() => {
    if (mode === "single") return member
    if (selectedBulkIds.length > 0) {
      return allDebtors.find((d) => d.id === selectedBulkIds[0]) || filteredDebtors[0] || allDebtors[0]
    }
    return filteredDebtors[0] || allDebtors[0] || null
  }, [mode, member, selectedBulkIds, filteredDebtors, allDebtors])

  const previewMember: MemberReminderCandidateLike = firstSelectedDebtor || member || {
    name: "Ivan Horvat",
    email: "clan@email.hr",
    registryNumber: "123/2024",
    membershipNumber: "HRD-123",
    lastPaymentReminderAt: null,
  }
  const targetMemberName = previewMember.name || "Ivan Horvat"
  const targetMemberEmail = previewMember.email || "clan@email.hr"

  const previewSubject = React.useMemo(
    () => renderMemberPaymentTemplate(subject || "Obavijest o članarini", previewMember),
    [subject, previewMember]
  )

  const previewBody = React.useMemo(
    () => renderMemberPaymentTemplate(customBody, previewMember),
    [customBody, previewMember]
  )

  const handleToggleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedBulkIds(computeSelectableIdsForStage(filteredDebtors, reminderStage, ignoreCooldown))
    } else {
      const visibleIds = new Set(filteredDebtors.map((d) => d.id))
      setSelectedBulkIds((prev) => prev.filter((id) => !visibleIds.has(id)))
    }
  }

  const handleToggleMember = (id: number, checked: boolean) => {
    if (checked) {
      setSelectedBulkIds((prev) => Array.from(new Set([...prev, id])))
    } else {
      setSelectedBulkIds((prev) => prev.filter((item) => item !== id))
    }
  }

  const previewHtmlResult = React.useMemo(() => {
    let extra = ""
    if (includeQr && settings?.paymentQrUrl) {
      extra += `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0; margin-bottom: 16px;">
        <tr>
          <td align="center" style="padding: 16px;">
            <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 14px; font-weight: bold; color: #7C2D12; margin-bottom: 6px;">2D barkod za brzo plaćanje (m-banking)</div>
            <div style="font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #1F2937; margin-bottom: 12px;">Skenirajte ovaj barkod kamerom unutar aplikacije Vaše banke („Skeniraj i plati”) za trenutačno popunjavanje naloga.</div>
            <div style="display: inline-block; background-color: #FFFFFF; padding: 10px; border: 1px solid #E2E8F0;">
              <img src="${settings.paymentQrUrl}" alt="2D Barkod za uplatu" width="220" style="display: block; max-width: 220px; width: 100%; height: auto;" />
            </div>
          </td>
        </tr>
      </table>`
    }
    if (includeSlip && settings?.paymentSlipUrl) {
      extra += `
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F8FAFC; border: 1px solid #E2E8F0;">
        <tr>
          <td align="center" style="padding: 16px;">
            <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 14px; font-weight: bold; color: #7C2D12; margin-bottom: 6px;">Uplatnica HUB-3 za uplatu članarine</div>
            <div style="font-family: Arial, Helvetica, sans-serif; font-size: 12px; color: #1F2937; margin-bottom: 12px;">Uplatu možete izvršiti putem internetskog bankarstva ili prema prikazanoj uplatnici.</div>
            <div style="background-color: #FFFFFF; padding: 8px; border: 1px solid #E2E8F0;">
              <img src="${settings.paymentSlipUrl}" alt="Uplatnica HUB-3" width="500" style="display: block; max-width: 100%; width: 100%; height: auto;" />
            </div>
          </td>
        </tr>
      </table>`
    }

    const regNo = previewMember.registryNumber || ""
    const prevDate =
      reminderStage === 2 && previewMember.lastPaymentReminderAt
        ? formatDateDMY(previewMember.lastPaymentReminderAt)
        : ""

    return buildHrdMasterEmail({
      templateType: "obavijest_clanovima",
      title: previewSubject,
      subtitle:
        reminderStage === 2
          ? "Drugi podsjetnik za članarinu — podrška radu Društva"
          : "Službena obavijest o članarini",
      bodyTextOrHtml: previewBody,
      infoBoxTitle: "Evidencija primatelja",
      infoBoxHtml: `<div>Član: <strong>${escapeHtml(targetMemberName)}</strong>${
        regNo ? ` • Broj matice: <strong>${escapeHtml(regNo)}</strong>` : ""
      }<br/>Status članarine: <strong style="color: #7C2D12;">Podmirenje članarine za tekuće razdoblje</strong>${
        prevDate && prevDate !== "—"
          ? `<br/>Prethodna obavijest poslana: <strong>${escapeHtml(prevDate)}</strong>`
          : ""
      }</div>`,
      extraContentHtml: extra || undefined,
      settings,
      sender: buildClientSenderIdentity(user, members, settings),
      forBrowserPreview: true,
    })
  }, [
    includeQr,
    includeSlip,
    settings,
    previewMember,
    previewSubject,
    previewBody,
    targetMemberName,
    reminderStage,
    user,
    members,
  ])

  const handleSendTest = async () => {
    setIsSendingTest(true)
    setSendResult({ status: "idle", message: "" })
    try {
      const payload: any = {
        customSubject: subject,
        customBody,
        includeSlip,
        includeQr,
        reminderStage,
        ignoreCooldown: true,
        testOnly: true,
        testEmail: testEmailAddress.trim() || user?.email || settings?.smtpFrom,
      }
      if (mode === "single" && member) payload.memberId = member.id
      else payload.memberIds = selectedBulkIds.length > 0 ? selectedBulkIds : [previewMember.id].filter(Boolean)
      if (user) {
        payload.sender = buildClientSenderIdentity(user, members, settings)
      }
      const response = await fetch("/api/admin/notifications/payment-reminders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      const data = await response.json()
      if (response.ok && data.success) {
        setSendResult({ status: "success", message: data.message })
        toast.success(data.message || "Testni e-mail je uspješno poslan.")
      } else {
        setSendResult({ status: "error", message: data.error || "Slanje testnog maila nije uspjelo." })
      }
    } catch (err: any) {
      setSendResult({ status: "error", message: err.message || "Greška pri slanju testnog maila." })
    } finally {
      setIsSendingTest(false)
    }
  }

  const handleSend = async () => {
    if (mode === "single") {
      if (!member?.email) {
        setSendResult({
          status: "error",
          message: "Član nema unesenu email adresu. Slanje nije moguće.",
        })
        return
      }
    } else if (selectedBulkIds.length === 0) {
      setSendResult({
        status: "error",
        message: "Niti jedan primatelj nije odabran.",
      })
      return
    }

    setIsSending(true)
    setSendResult({ status: "idle", message: "" })
    const abortController = new AbortController()
    sendAbortRef.current = abortController
    const totalExpected = mode === "single" ? 1 : selectedBulkIds.length
    const progressLabel =
      reminderStage === 2 ? "Slanje 2. ljudskog podsjetnika za članarinu" : "Slanje podsjetnika za članarinu"

    setSendProgress({
      ...INITIAL_BULK_EMAIL_PROGRESS,
      active: true,
      status: "running",
      total: totalExpected,
      label: progressLabel,
    })

    try {
      const payload: any = {
        customSubject: subject,
        customBody,
        includeSlip,
        includeQr,
        reminderStage,
        ignoreCooldown,
        excludeExpelled: mode === "bulk" ? excludeExpelled : false,
      }

      if (mode === "single" && member) {
        payload.memberId = member.id
      } else {
        payload.memberIds = selectedBulkIds
      }

      if (user) {
        payload.sender = buildClientSenderIdentity(user, members, settings)
      }

      const data = await consumeEmailSendStream(
        "/api/admin/notifications/payment-reminders",
        payload,
        (prog) => setSendProgress({ ...prog, label: progressLabel }),
        abortController.signal
      )

      if (data?.success) {
        const sentAt = data.sentAt || new Date().toISOString()
        const sentIds: number[] = Array.isArray(data.sentMemberIds) ? data.sentMemberIds : selectedBulkIds
        const updatedMap = (data.updatedReminders || {}) as Record<
          string,
          {
            lastPaymentReminderAt: string
            paymentReminderCount: number
            paymentReminderHistory: any[]
          }
        >

        const applyReminderUpdate = (id: number) => {
          const srv = updatedMap[String(id)]
          if (srv) {
            updateMember(id, {
              lastPaymentReminderAt: srv.lastPaymentReminderAt,
              paymentReminderCount: srv.paymentReminderCount,
              paymentReminderHistory: srv.paymentReminderHistory,
            })
          } else {
            const cur = members.find((x) => x.id === id)
            const st = getMemberPaymentReminderState(cur, cooldownDays)
            const nextCount = reminderStage === 2 ? Math.max(2, st.activeCycleCount + 1) : Math.max(1, st.activeCycleCount + 1)
            updateMember(id, {
              lastPaymentReminderAt: sentAt,
              paymentReminderCount: nextCount,
            })
          }
        }

        if (mode === "single" && member) {
          if (sentIds.length === 0 || sentIds.includes(member.id)) {
            applyReminderUpdate(member.id)
          }
          if (user) {
            addLog({
              userId: user.id.toString(),
              userName: user.name,
              userRole: user.role,
              action: reminderStage === 2 ? "Slanje 2. podsjetnika za članarinu" : "Slanje podsjetnika za članarinu",
              details: `Poslan ${reminderStage}. podsjetnik članu: ${member.name} (${member.email})`,
            })
          }
        } else if (mode === "bulk") {
          sentIds.forEach(applyReminderUpdate)
          if (user) {
            addLog({
              userId: user.id.toString(),
              userName: user.name,
              userRole: user.role,
              action:
                reminderStage === 2
                  ? "Skupno slanje 2. podsjetnika za članarinu"
                  : "Skupno slanje podsjetnika za članarinu",
              details: `Poslan skupni ${reminderStage}. podsjetnik za ${data.count || sentIds.length} nepodmirenih članova.`,
            })
          }
        }

        if (onSuccess) onSuccess()

        const hasPartialErrors = Array.isArray(data.errors) && data.errors.length > 0
        if (data.cancelled || hasPartialErrors) {
          setSendResult({
            status: "success",
            message: data.message || "Obavijest je poslana uz upozorenja.",
            count: data.count,
            errors: data.errors,
            sentAt,
            details: data.details,
          })
          toast.warning(data.message || "Slanje je dovršeno uz upozorenja.")
        } else {
          toast.success(data.message || "Podsjetnik za članarinu je uspješno poslan!")
          onOpenChange(false)
        }
      } else {
        const errorMsg = data?.error || data?.message || "Neuspjelo slanje obavijesti."
        setSendResult({
          status: "error",
          message: errorMsg,
          details: data?.details,
        })
      }
    } catch (err: any) {
      if (err?.name === "AbortError") {
        setSendProgress((prev) => ({
          ...prev,
          active: false,
          status: "cancelled",
          pausedReason: "Slanje zaustavljeno od strane korisnika.",
        }))
        setSendResult({
          status: "error",
          message: "Slanje je zaustavljeno. Već poslane poruke ostaju evidentirane.",
        })
      } else {
        console.error("Greška pri slanju obavijesti o plaćanju:", err)
        setSendResult({
          status: "error",
          message: err.message || "Došlo je do mrežne greške pri kontaktiranju servera.",
        })
      }
    } finally {
      sendAbortRef.current = null
      setIsSending(false)
    }
  }

  const debtorsWithoutEmail = filteredDebtors.filter((d) => !d.email || !d.email.includes("@"))

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[98vw] sm:max-w-[98vw] md:max-w-[98vw] lg:max-w-[98vw] xl:max-w-[1750px] h-[96vh] max-h-[96vh] flex flex-col p-0 rounded-2xl border border-border shadow-2xl overflow-hidden bg-background">
        {/* Zaglavlje modala */}
        <div className="bg-[#1E3A5F] border-b-2 border-[#D97706] text-white p-5 px-6 rounded-t-2xl shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-white/10 backdrop-blur flex items-center justify-center shrink-0 border border-[#D97706]/40">
                {reminderStage === 2 ? (
                  <HeartHandshake className="h-5 w-5 text-[#FEFCE8]" />
                ) : mode === "single" ? (
                  <DollarSign className="h-5 w-5 text-[#FEFCE8]" />
                ) : (
                  <Users className="h-5 w-5 text-[#FEFCE8]" />
                )}
              </div>
              <div>
                <DialogTitle className="text-lg font-bold text-white tracking-tight flex items-center gap-2 flex-wrap">
                  <span>
                    {mode === "single"
                      ? "Provjera i slanje obavijesti o članarini"
                      : "Nepodmireni članovi — slanje podsjetnika za članarinu"}
                  </span>
                  <Badge className="bg-[#D97706] text-white border-0 text-[11px]">
                    {reminderStage === 2 ? "2. ljudski podsjetnik" : "1. obavijest"}
                  </Badge>
                </DialogTitle>
                <DialogDescription className="text-xs text-[#F8FAFC]">
                  Standardizirani HRD predložak (#1E3A5F / #7C2D12 / #D97706) · Hlađenje između 1. i 2. podsjetnika: {cooldownDays} dana · Preminuli i „Ne kontaktirati” uvijek su isključeni, ispisane/odjavljene možete isključiti filterom
                </DialogDescription>
              </div>
            </div>

            {mode === "bulk" && (
              <Badge className="bg-[#D97706]/25 text-[#FEFCE8] border border-[#D97706]/50 text-xs px-3 py-1 font-semibold">
                Odabrano: {selectedBulkIds.length} / {allDebtors.length} nepodmirenih
              </Badge>
            )}
          </div>
        </div>

        {/* Glavni sadržaj */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {(sendProgress.active || sendProgress.status !== "idle") && (
            <EmailSendProgressBanner
              progress={sendProgress}
              onCancel={() => sendAbortRef.current?.abort()}
              title={
                reminderStage === 2
                  ? "Brojač slanja 2. podsjetnika za članarinu"
                  : "Brojač slanja podsjetnika za članarinu"
              }
            />
          )}

          {sendResult.status === "success" && (
            <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-900 shadow-sm animate-in fade-in duration-200">
              <div className="flex items-start gap-3">
                <CheckCircle className="h-6 w-6 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="font-bold text-sm text-emerald-900">Obavijest je uspješno poslana!</h4>
                  <p className="text-xs text-emerald-800">{sendResult.message}</p>
                  {sendResult.sentAt && (
                    <p className="text-xs font-semibold text-emerald-950 flex items-center gap-1.5 pt-1">
                      <Clock className="h-3.5 w-3.5" /> Evidentirano vrijeme slanja: {formatInvitationDateTime(sendResult.sentAt)}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {sendResult.status === "error" && (
            <div className="rounded-xl border border-red-300 bg-red-50 p-4 text-red-900 shadow-sm animate-in fade-in duration-200">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-6 w-6 text-red-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h4 className="font-bold text-sm text-red-900">Greška: Mail NIJE poslan!</h4>
                  <p className="text-xs text-red-800">{sendResult.message}</p>
                  {sendResult.details && sendResult.details.length > 0 && (
                    <div className="text-[11px] text-red-700 mt-1 max-h-24 overflow-y-auto space-y-0.5 bg-red-100/50 p-2 rounded">
                      {sendResult.details.map((d, i) => (
                        <div key={i}>{d}</div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* LIJEVI STUPAC */}
            <div className="lg:col-span-5 xl:col-span-4 2xl:col-span-3 space-y-4">
              {/* Odabir faze podsjetnika */}
              <div className="rounded-xl border border-[#CEA369]/50 bg-[#FBF9F6] p-3.5 space-y-2.5 shadow-xs">
                <Label className="text-[11px] font-bold uppercase tracking-wider text-[#1E3A5F] block">
                  Vrsta podsjetnika
                </Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => handleStageSwitch(1)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition text-left ${
                      reminderStage === 1
                        ? "bg-[#1E3A5F] text-white border-[#D97706] shadow-xs"
                        : "bg-white text-foreground border-border hover:bg-muted/50"
                    }`}
                  >
                    <div>1. obavijest</div>
                    <div className={`text-[10px] font-normal ${reminderStage === 1 ? "text-white/80" : "text-muted-foreground"}`}>
                      Standardni poziv
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => handleStageSwitch(2)}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-semibold transition text-left ${
                      reminderStage === 2
                        ? "bg-[#1E3A5F] text-white border-[#D97706] shadow-xs"
                        : "bg-white text-foreground border-border hover:bg-muted/50"
                    }`}
                  >
                    <div className="flex items-center gap-1">
                      <HeartHandshake className="h-3.5 w-3.5 text-[#D97706]" />
                      2. ljudski
                    </div>
                    <div className={`text-[10px] font-normal ${reminderStage === 2 ? "text-white/80" : "text-muted-foreground"}`}>
                      Podrška Društvu
                    </div>
                  </button>
                </div>

                {reminderStage === 2 && (
                  <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/70 text-[11px]">
                    <div>
                      <div className="font-semibold text-[#7C2D12]">Zaobiđi hlađenje ({cooldownDays} d.)</div>
                      <div className="text-[10px] text-muted-foreground">
                        Zadano isključeno — preskače nedavno opomenute
                      </div>
                    </div>
                    <Switch
                      checked={ignoreCooldown}
                      onCheckedChange={(checked) => {
                        setIgnoreCooldown(checked)
                        if (mode === "bulk") {
                          setSelectedBulkIds(computeSelectableIdsForStage(filteredDebtors, 2, checked))
                        }
                      }}
                    />
                  </div>
                )}
              </div>

              {/* POJEDINAČNI MOD */}
              {mode === "single" && member && member.deceased && (
                <div className="rounded-xl border-2 border-red-300 bg-red-50 p-3.5 text-xs text-red-950 space-y-1">
                  <p className="font-bold text-red-900">
                    Član je označen kao preminuo.
                  </p>
                  <p className="text-[11px] text-red-800">
                    Slanje podsjetnika za članarinu preminulom članu trajno je onemogućeno.
                  </p>
                </div>
              )}

              {mode === "single" && member && !member.deceased && !member.doNotContact && isExpelledMember(member) && (
                <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-1">
                  <p className="font-bold text-amber-900">
                    Upozorenje: Član je ispisan / odjavljen.
                  </p>
                  <p className="text-[11px] text-amber-800">
                    Provjerite želi li osoba i dalje primati podsjetnike za članarinu prije slanja.
                  </p>
                </div>
              )}

              {mode === "single" && member && member.doNotContact && (
                <div className="rounded-xl border-2 border-red-300 bg-red-50 p-3.5 text-xs text-red-950 space-y-1">
                  <p className="font-bold text-red-900">
                    Zabrana kontakta — Na izričitu napomenu član je zatražio da ga se ne kontaktira.
                  </p>
                  <p className="text-[11px] text-red-800">
                    Slanje podsjetnika za članarinu ovom članu trajno je onemogućeno.
                  </p>
                </div>
              )}

              {mode === "single" && member && singleMemberState && (() => {
                const isExpelledOrExpired = singleMemberState.isExpelledOrExpired
                const singleStatusLabel = isExpelledOrExpired
                  ? "ISPISAN"
                  : singleMemberState.isUnpaid
                  ? "DUG"
                  : member.status_clana || "AKTIVAN"

                return (
                  <div className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-xs">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground flex items-center justify-between">
                      <span>Podaci o primatelju</span>
                      <Badge
                        className={`text-[10px] font-bold ${
                          isExpelledOrExpired
                            ? "bg-rose-100 text-rose-800 border-rose-200"
                            : singleMemberState.isUnpaid
                            ? "bg-red-100 text-red-800 border-red-200"
                            : "bg-emerald-100 text-emerald-800 border-emerald-200"
                        }`}
                      >
                        Status: {singleStatusLabel}
                      </Badge>
                    </div>

                    {reminderStage === 2 && singleMemberState.isInCooldown && !ignoreCooldown && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[11px] text-amber-900 flex items-start gap-2">
                        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                        <span>
                          Razdoblje hlađenja: zadnja obavijest poslana prije{" "}
                          <strong>{singleMemberState.daysSinceLastReminder ?? 0} d.</strong> (pravilo: {cooldownDays} d., preostalo još{" "}
                          <strong>{singleMemberState.daysUntilCooldownEnds} d.</strong>). Uključite prekidač iznad za raniju iznimku.
                        </span>
                      </div>
                    )}

                    <div className="grid gap-2.5 text-xs">
                      <div>
                        <span className="text-muted-foreground block text-[11px]">Primatelj (Član):</span>
                        <p className="font-semibold text-foreground text-sm">{member.name}</p>
                      </div>

                      <div>
                        <span className="text-muted-foreground block text-[11px]">Email adresa:</span>
                        {member.email ? (
                          <p className="font-mono text-xs font-semibold text-foreground bg-muted/50 px-2 py-1 rounded border border-border inline-block">
                            {member.email}
                          </p>
                        ) : (
                          <p className="text-xs font-semibold text-red-600 bg-red-50 px-2 py-1 rounded border border-red-200 inline-block">
                            ⚠ Nema email adresu!
                          </p>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-1 border-t border-border">
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Zadnja uplata:</span>
                          <p className="font-medium text-foreground text-[11px]">
                            {formatDateDMY(member.datum_zadnje_uplate, "Nema uplata")}
                          </p>
                        </div>
                        <div>
                          <span className="text-muted-foreground block text-[10px]">Zadnja opomena:</span>
                          <p className="font-medium text-foreground text-[11px] flex items-center gap-1">
                            <Clock className="h-3 w-3 text-muted-foreground shrink-0" />
                            <span className="truncate">
                              {member.lastPaymentReminderAt
                                ? `${singleMemberState.activeCycleCount > 0 ? `${singleMemberState.activeCycleCount}. · ` : ""}${formatInvitationDateTime(member.lastPaymentReminderAt)}`
                                : "Nikada"}
                            </span>
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                )
              })()}

              {/* SKUPNI MOD */}
              {mode === "bulk" && (
                <div className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-xs">
                  <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-red-600" />
                      <h4 className="font-bold text-xs uppercase tracking-wider">
                        Nepodmireni ({selectedBulkIds.length}/{filteredDebtors.length})
                      </h4>
                    </div>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id="selectAllDebtors"
                        checked={
                          filteredDebtors.length > 0 &&
                          computeSelectableIdsForStage(filteredDebtors, reminderStage, ignoreCooldown).length > 0 &&
                          computeSelectableIdsForStage(filteredDebtors, reminderStage, ignoreCooldown).every((id) =>
                            selectedBulkIds.includes(id)
                          )
                        }
                        onCheckedChange={(checked) => handleToggleSelectAll(Boolean(checked))}
                      />
                      <Label htmlFor="selectAllDebtors" className="text-xs cursor-pointer font-medium">
                        Označi dostupne
                      </Label>
                    </div>
                  </div>

                  {/* Brzi filter-čipovi nepodmirenih */}
                  <div className="flex flex-wrap gap-1.5 text-[10px]">
                    {[
                      { id: "all" as const, label: `Svi (${debtorCounts.all})` },
                      { id: "no_reminder" as const, label: `Bez podsjetnika (${debtorCounts.noReminder})` },
                      { id: "first_sent" as const, label: `Poslan 1. (${debtorCounts.firstSent})` },
                      { id: "ready_for_second" as const, label: `Spremni ≥ ${cooldownDays}d (${debtorCounts.readyForSecond})` },
                    ].map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => handleBulkFilterChange(chip.id)}
                        className={`px-2 py-1 rounded-full border font-semibold transition ${
                          bulkDebtorFilter === chip.id
                            ? "bg-[#1E3A5F] text-white border-[#D97706]"
                            : "bg-muted/40 text-muted-foreground border-border hover:bg-muted"
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>

                  {/* Filter isključenja ispisanih/odjavljenih + trajna zaštita preminulih i DNC */}
                  <div className="rounded-lg border border-border bg-[#FBF9F6] p-2.5 space-y-2">
                    <label
                      htmlFor="excludeExpelledDebtors"
                      className="flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer"
                    >
                      <Checkbox
                        id="excludeExpelledDebtors"
                        checked={excludeExpelled}
                        onCheckedChange={(checked) => {
                          const nextExclude = Boolean(checked)
                          setExcludeExpelled(nextExclude)
                          const baseSource =
                            debtorsList && debtorsList.length > 0 ? debtorsList : members
                          const nextPool = baseSource.filter((m) => {
                            if (m.deceased || m.doNotContact) return false
                            if (!isMemberUnpaidForReminder(m)) return false
                            if (nextExclude && isExpelledMember(m)) return false
                            const st = getMemberPaymentReminderState(m, cooldownDays)
                            if (bulkDebtorFilter === "no_reminder" && st.hasActiveReminder) return false
                            if (bulkDebtorFilter === "first_sent" && (!st.hasActiveReminder || st.activeCycleCount < 1)) return false
                            if (bulkDebtorFilter === "ready_for_second" && !st.isReadyForSecond) return false
                            return true
                          })
                          setSelectedBulkIds(computeSelectableIdsForStage(nextPool, reminderStage, ignoreCooldown))
                        }}
                      />
                      <span>
                        Isključi ispisane / odjavljene članove ({exclusionStats.expelledCount})
                      </span>
                    </label>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      Preminuli (<strong>{exclusionStats.deceasedCount}</strong>) i „Ne kontaktirati” (<strong>{exclusionStats.doNotContactCount}</strong>) uvijek su trajno isključeni.
                    </p>
                  </div>

                  {allDebtors.length > 3 && (
                    <div className="relative">
                      <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                      <Input
                        value={debtorSearch}
                        onChange={(e) => setDebtorSearch(e.target.value)}
                        placeholder="Pretraži dužnike i ispisane..."
                        className="pl-8 text-xs h-8"
                      />
                    </div>
                  )}

                  {debtorsWithoutEmail.length > 0 && (
                    <div className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-xs text-amber-900 flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                      <span>
                        <strong>{debtorsWithoutEmail.length} član(a)</strong> nema e-mail.
                      </span>
                    </div>
                  )}

                  <div className="max-h-64 sm:max-h-72 overflow-y-auto space-y-1.5 pr-1 text-xs">
                    {filteredDebtors.length === 0 ? (
                      <p className="text-center text-muted-foreground py-4 italic">
                        Nema nepodmirenih članova koji odgovaraju odabranom filtru.
                      </p>
                    ) : (
                      filteredDebtors.map((debtor) => {
                        const st = getMemberPaymentReminderState(debtor, cooldownDays)
                        const hasEmail = st.hasEmail
                        const cooldownLocked = reminderStage === 2 && !ignoreCooldown && st.isInCooldown
                        const disabled = !hasEmail || cooldownLocked || sendResult.status === "success" || isSending
                        const isSelected = selectedBulkIds.includes(debtor.id)

                        return (
                          <div
                            key={debtor.id}
                            className={`flex items-center justify-between p-2 rounded-lg border transition-colors ${
                              isSelected
                                ? "bg-red-50/70 border-red-200"
                                : disabled
                                ? "bg-gray-50 border-gray-200 opacity-65"
                                : "bg-muted/30 border-border hover:bg-muted/50"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <Checkbox
                                id={`debtor-${debtor.id}`}
                                checked={isSelected}
                                disabled={disabled}
                                onCheckedChange={(checked) => handleToggleMember(debtor.id, Boolean(checked))}
                              />
                              <div className="min-w-0">
                                <p className="font-semibold text-foreground truncate">{debtor.name}</p>
                                <p className="text-[11px] text-muted-foreground truncate">
                                  {debtor.email || "Nema emaila"} · Matica: {debtor.registryNumber || "—"}
                                </p>
                              </div>
                            </div>

                            <div className="text-right shrink-0 text-[10px] space-y-0.5 ml-2">
                              <span
                                className={`font-bold block ${
                                  st.isExpelledOrExpired ? "text-rose-700" : "text-red-700"
                                }`}
                              >
                                {st.isExpelledOrExpired ? "ISPISAN" : "DUG"}
                              </span>
                              {debtor.lastPaymentReminderAt && st.hasActiveReminder && (
                                <span
                                  className="text-muted-foreground block"
                                  title={`Poslano: ${formatInvitationDateTime(debtor.lastPaymentReminderAt)}`}
                                >
                                  {st.activeCycleCount}. opomena: {formatDateDMY(debtor.lastPaymentReminderAt)}
                                </span>
                              )}
                              {cooldownLocked && (
                                <span className="text-amber-700 font-semibold block">
                                  Hlađenje: još {st.daysUntilCooldownEnds} d.
                                </span>
                              )}
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              )}

              {/* Predmet */}
              <div className="space-y-1.5 bg-card p-4 rounded-xl border border-border shadow-xs">
                <Label className="text-xs font-semibold">Predmet e-pošte (Subject):</Label>
                <Input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="text-xs"
                  disabled={sendResult.status === "success" || isSending}
                />
              </div>

              {/* Prilozi */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-xs">
                <Label className="text-xs font-semibold block text-foreground">
                  Ugrađivanje slika za plaćanje:
                </Label>
                <div className="space-y-2 text-xs">
                  <label className="flex items-center justify-between p-2 rounded-lg border border-border hover:bg-muted/30 cursor-pointer">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={includeQr}
                        onCheckedChange={(c) => setIncludeQr(Boolean(c))}
                        disabled={sendResult.status === "success" || isSending || !settings?.paymentQrUrl}
                      />
                      <QrCode className="h-4 w-4 text-[#CEA369]" />
                      <span className="font-medium">2D barkod za m-banking</span>
                    </div>
                    {settings?.paymentQrUrl ? (
                      <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                        Učitano
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200">
                        Nije konfigurirano
                      </Badge>
                    )}
                  </label>

                  <label className="flex items-center justify-between p-2 rounded-lg border border-border hover:bg-muted/30 cursor-pointer">
                    <div className="flex items-center gap-2">
                      <Checkbox
                        checked={includeSlip}
                        onCheckedChange={(c) => setIncludeSlip(Boolean(c))}
                        disabled={sendResult.status === "success" || isSending || !settings?.paymentSlipUrl}
                      />
                      <FileText className="h-4 w-4 text-[#CEA369]" />
                      <span className="font-medium">Uplatnica HUB-3</span>
                    </div>
                    {settings?.paymentSlipUrl ? (
                      <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                        Učitano
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[10px] bg-amber-50 text-amber-700 border-amber-200">
                        Nije konfigurirano
                      </Badge>
                    )}
                  </label>
                </div>
              </div>

              {/* Uređivanje teksta */}
              <div className="rounded-xl border border-border bg-card p-4 space-y-3 shadow-xs">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold">Prilagodba teksta poruke:</Label>
                  <Button
                    type="button"
                    variant={viewMode === "edit" ? "default" : "outline"}
                    size="sm"
                    className={
                      viewMode === "edit"
                        ? ACTION_BUTTON_STYLES.finishSm
                        : ACTION_BUTTON_STYLES.cancelSm
                    }
                    onClick={() => setViewMode(viewMode === "edit" ? "preview" : "edit")}
                  >
                    <Edit3 className="h-3 w-3" />
                    {viewMode === "edit" ? "Završi uređivanje" : "Uredi predložak"}
                  </Button>
                </div>

                {viewMode === "edit" ? (
                  <div className="space-y-2">
                    <Textarea
                      value={customBody}
                      onChange={(e) => setCustomBody(e.target.value)}
                      rows={9}
                      className="text-xs font-mono"
                      disabled={sendResult.status === "success" || isSending}
                    />
                    <p className="text-[11px] text-muted-foreground">
                      Oznake: <code className="bg-muted px-1 rounded">{"{{name}}"}</code>,{" "}
                      <code className="bg-muted px-1 rounded">{"{{lastReminderDate}}"}</code>,{" "}
                      <code className="bg-muted px-1 rounded">{"{{registryNumber}}"}</code>,{" "}
                      <code className="bg-muted px-1 rounded">{"{{year}}"}</code>.
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Tekst se automatski personalizira za svakog člana (uključujući datum prethodnog podsjetnika). Kliknite &bdquo;Uredi predložak&rdquo; za prilagodbu.
                  </p>
                )}
              </div>
            </div>

            {/* DESNI STUPAC: Pregled uživo */}
            <div className="lg:col-span-7 xl:col-span-8 2xl:col-span-9 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Eye className="h-4 w-4 text-[#CEA369]" />
                  <h4 className="font-bold text-xs uppercase tracking-wider text-foreground">
                    Prikaz cijelog maila (kako ga primatelj vidi):
                  </h4>
                </div>
                <span className="text-[11px] text-muted-foreground">
                  Primjer za: <strong className="text-foreground">{targetMemberName}</strong>
                </span>
              </div>

              <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden text-xs">
                <div className="bg-muted/40 border-b border-border p-3.5 space-y-1.5 font-mono text-[11px]">
                  <div className="flex items-center">
                    <span className="w-16 text-muted-foreground shrink-0 font-sans text-xs">Od:</span>
                    <span className="text-foreground font-medium">
                      Hrvatsko rodoslovno društvo &lt;{settings?.smtpFrom || "rodoslovlje@rodoslovlje.hr"}&gt;
                    </span>
                  </div>
                  <div className="flex items-center">
                    <span className="w-16 text-muted-foreground shrink-0 font-sans text-xs">Za:</span>
                    <span className="text-foreground font-medium">
                      {mode === "single"
                        ? `${targetMemberName} <${targetMemberEmail}>`
                        : `${targetMemberName} <${targetMemberEmail}> (${selectedBulkIds.length} primatelja)`}
                    </span>
                  </div>
                  <div className="flex items-center">
                    <span className="w-16 text-muted-foreground shrink-0 font-sans text-xs">Predmet:</span>
                    <span className="text-foreground font-bold">{previewSubject}</span>
                  </div>
                </div>

                <div className="p-2 sm:p-4 bg-[#F8FAFC] max-h-[calc(96vh-240px)] overflow-y-auto">
                  <div dangerouslySetInnerHTML={{ __html: previewHtmlResult.html }} />
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Podnožje */}
        <div className="border-t border-border bg-[#FBF9F6] p-4 px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-b-2xl shrink-0">
          <div className="flex items-center gap-2 flex-1 max-w-md">
            <Input
              value={testEmailAddress}
              onChange={(e) => setTestEmailAddress(e.target.value)}
              placeholder="E-mail za test (admin ili drugi mail)..."
              className="h-9 text-xs bg-background"
              disabled={isSending || isSendingTest}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSendTest}
              disabled={isSending || isSendingTest}
              className="shrink-0 gap-1.5 h-9 border-[#D97706] text-[#1E3A5F] hover:bg-[#FEFCE8]"
            >
              {isSendingTest ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5 text-[#D97706]" />}
              Pošalji testni e-mail
            </Button>
          </div>

          <div className="flex items-center justify-end gap-2.5">
            <CloseActionButton
              label={sendResult.status === "success" ? "Zatvori" : "Odustani"}
              onClick={() => onOpenChange(false)}
              disabled={isSending}
            />

            {sendResult.status === "error" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full h-10 px-4 gap-1.5 border-2 border-slate-300"
                onClick={handleSend}
                disabled={isSending}
              >
                <RefreshCw className="h-3.5 w-3.5" /> Pokušaj ponovno
              </Button>
            )}

            {sendResult.status !== "success" ? (
              <Button
                type="button"
                className="rounded-full h-10 px-6 gap-2 bg-[#1E3A5F] hover:bg-[#1E3A5F]/90 border border-[#D97706] text-white font-bold shadow-md"
                onClick={handleSend}
                disabled={
                  isSending ||
                  isSendingTest ||
                  (mode === "single" &&
                    (!member?.email ||
                      Boolean(member?.deceased) ||
                      Boolean(member?.doNotContact) ||
                      (reminderStage === 2 && Boolean(singleMemberState?.isInCooldown) && !ignoreCooldown))) ||
                  (mode === "bulk" && selectedBulkIds.length === 0)
                }
              >
                {isSending ? (
                  <>
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    {sendProgress.total > 0
                      ? `Šaljem ${sendProgress.sent}/${sendProgress.total}...`
                      : "Slanje obavijesti..."}
                  </>
                ) : (
                  <>
                    <Send className="h-3.5 w-3.5 text-[#D97706]" />
                    {mode === "single"
                      ? reminderStage === 2
                        ? "Odobri i pošalji 2. podsjetnik"
                        : "Odobri i pošalji obavijest"
                      : reminderStage === 2
                      ? `Pošalji 2. podsjetnik svima (${selectedBulkIds.length})`
                      : `Odobri i pošalji svima (${selectedBulkIds.length})`}
                  </>
                )}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 font-medium px-5 h-9"
                onClick={() => onOpenChange(false)}
              >
                <CheckCircle className="h-3.5 w-3.5" /> U redu
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
