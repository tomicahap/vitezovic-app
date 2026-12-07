"use client"

import * as React from "react"
import Link from "next/link"
import { useSearchParams } from "next/navigation"
import { toast } from "sonner"
import {
  Euro,
  Mail,
  Landmark,
  HeartHandshake,
  Search,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Plus,
  Ban,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Users,
  Sparkles,
  FileBarChart,
} from "lucide-react"
import { useMembers, type Member } from "@/contexts/members-context"
import { useSettings } from "@/contexts/settings-context"
import { useAuth } from "@/contexts/auth-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import { getMemberActionPermissions, getUserAccessRights } from "@/lib/inquiry-permissions"
import {
  DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS,
  getMemberPaymentReminderState,
  isMemberUnpaidForReminder,
} from "@/lib/member-payment-reminders"
import { computeMemberStates, type StatusSettings } from "@/lib/member-status"
import { formatDateDMY, generateId } from "@/lib/utils"
import { SectionTabsBar } from "@/components/ui/section-tabs"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { CloseActionButton, ModalActionFooter, SaveActionButton } from "@/components/ui/action-bar"
import { PaymentReminderDialog, type BulkDebtorFilter } from "@/components/payment-reminder-dialog"
import { BankStatementImportDialog } from "@/components/bank-statement-import-dialog"

type FinancesTab = "fees" | "reminders" | "donations"
type FeeFilter =
  | "all_unpaid"
  | "active_overdue"
  | "expelled"
  | "ready_second"
  | "paid_this_year"
  | "exempt"
  | "all"

interface DonationStats {
  totalLeads: number
  sentCount: number
  donorCount: number
  totalDonatedEur: number
  registrySentTotal: number
  targetEur: number
  targetPurpose: string
}

export function FinancesContent() {
  const searchParams = useSearchParams()
  const { members, updateMember, reloadMembers } = useMembers()
  const { settings } = useSettings()
  const { user } = useAuth()
  const { addLog } = useActivityLog()

  const initialTabParam = searchParams?.get("tab")
  const initialFilterParam = searchParams?.get("filter")
  const [activeTab, setActiveTab] = React.useState<FinancesTab>(
    initialTabParam === "reminders" || initialTabParam === "donations" ? initialTabParam : "fees"
  )
  const [feeFilter, setFeeFilter] = React.useState<FeeFilter>(
    initialFilterParam === "ready_second" ? "ready_second" : "all_unpaid"
  )
  const [searchTerm, setSearchTerm] = React.useState("")
  const [page, setPage] = React.useState(1)
  const pageSize = 40

  const [bankImportOpen, setBankImportOpen] = React.useState(false)
  const [singleReminderMember, setSingleReminderMember] = React.useState<Member | null>(null)
  const [bulkReminderConfig, setBulkReminderConfig] = React.useState<{
    open: boolean
    initialStage: 1 | 2
    initialDebtorFilter: BulkDebtorFilter
  }>({
    open: false,
    initialStage: 1,
    initialDebtorFilter: "all",
  })

  // Brzi modal za upis uplate
  const [paymentModalMember, setPaymentModalMember] = React.useState<Member | null>(null)
  const [payDate, setPayDate] = React.useState(() => new Date().toISOString().slice(0, 10))
  const [payAmount, setPayAmount] = React.useState("20")
  const [payForYear, setPayForYear] = React.useState(() => String(new Date().getFullYear()))
  const [payNote, setPayNote] = React.useState("Godišnja članarina")
  const [savingPayment, setSavingPayment] = React.useState(false)

  // Sažetak donacija
  const [donationStats, setDonationStats] = React.useState<DonationStats | null>(null)
  const [loadingDonations, setLoadingDonations] = React.useState(false)

  const ar = React.useMemo(() => getUserAccessRights(user), [user])
  const memberActions = React.useMemo(() => getMemberActionPermissions(user), [user])
  const isAdmin = user?.role === "admin"
  const canEditFinances = isAdmin || user?.role === "moderator" || ar.finances?.edit === true
  const canSendReminders = canEditFinances || memberActions.obavijesti_za_placanje
  const canImportBankStatement = canEditFinances || memberActions.uvoz_bankovnog_izvoda
  const canViewReports = isAdmin || user?.role === "moderator" || ar.reports?.view === true || ar.reports?.edit === true

  const cooldownDays = Number(
    (settings as any)?.paymentReminderCooldownDays ?? DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS
  )
  const currentYear = new Date().getFullYear()

  React.useEffect(() => {
    if (!user || (user.role as string) === "external") return
    let cancelled = false
    setLoadingDonations(true)
    fetch(`/api/donations/stats?_t=${Date.now()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && !data.error) {
          setDonationStats(data as DonationStats)
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingDonations(false)
      })
    return () => {
      cancelled = true
    }
  }, [user?.id, user?.role])

  const computed = React.useMemo(() => {
    let collectedThisYear = 0
    let activePaidCount = 0
    let activeOverdueCount = 0
    let expelledDebtCount = 0
    const allUnpaidTargets: Member[] = []
    const readyForSecond: Member[] = []
    const firstStageTargets: Member[] = []
    const activeReminderMembers: Array<{
      member: Member
      state: ReturnType<typeof getMemberPaymentReminderState>
    }> = []

    for (const m of members) {
      for (const p of m.payments || []) {
        const pDateStr = String(p?.date || "")
        const pYear = Number(p?.forYear || (pDateStr ? new Date(pDateStr).getFullYear() : 0))
        if (pYear === currentYear) {
          const amt = Number(p?.amount || 0)
          if (Number.isFinite(amt)) collectedThisYear += amt
        }
      }

      if (m.deceased) continue

      const isExempt = Boolean(m.honorary || m.exemptFromPayment)
      const isExpelled = Boolean(m.expelled || m.status === "expired" || m.status_clana === "ISPISAN")
      const isOverdue = Boolean(m.paymentStatus === "overdue" || m.status_clana === "DUG")

      if (m.status === "active" && !isOverdue && !isExpelled) {
        activePaidCount++
      }
      if (!isExempt && isOverdue && !isExpelled) {
        activeOverdueCount++
      }
      if (!isExempt && isExpelled) {
        expelledDebtCount++
      }

      const remState = getMemberPaymentReminderState(m, cooldownDays)
      if (remState.isEligibleTarget) {
        allUnpaidTargets.push(m)
        if (!remState.hasActiveReminder) {
          firstStageTargets.push(m)
        }
        if (remState.isReadyForSecond) {
          readyForSecond.push(m)
        }
      }
      if (remState.hasActiveReminder) {
        activeReminderMembers.push({ member: m, state: remState })
      }
    }

    return {
      collectedThisYear: Math.round(collectedThisYear * 100) / 100,
      activePaidCount,
      activeOverdueCount,
      expelledDebtCount,
      allUnpaidTargets,
      firstStageTargets,
      readyForSecond,
      activeReminderMembers: activeReminderMembers.sort(
        (a, b) => (b.state.daysSinceLastReminder ?? 0) - (a.state.daysSinceLastReminder ?? 0)
      ),
    }
  }, [members, cooldownDays, currentYear])

  const filteredMembers = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    const list = members.filter((m) => {
      if (m.deceased && feeFilter !== "all") return false

      const isExempt = Boolean(m.honorary || m.exemptFromPayment)
      const isExpelled = Boolean(m.expelled || m.status === "expired" || m.status_clana === "ISPISAN")
      const isUnpaid = isMemberUnpaidForReminder(m)
      const remState = getMemberPaymentReminderState(m, cooldownDays)
      const hasPaidThisYear = (m.payments || []).some((p) => {
        const y = Number(p?.forYear || (p?.date ? new Date(p.date).getFullYear() : 0))
        return y === currentYear
      })

      if (feeFilter === "all_unpaid" && !isUnpaid) return false
      if (feeFilter === "active_overdue" && (!isUnpaid || isExpelled)) return false
      if (feeFilter === "expelled" && (isExempt || !isExpelled)) return false
      if (feeFilter === "ready_second" && !remState.isReadyForSecond) return false
      if (feeFilter === "paid_this_year" && !hasPaidThisYear) return false
      if (feeFilter === "exempt" && !isExempt) return false

      if (!q) return true
      return (
        (m.name || "").toLowerCase().includes(q) ||
        (m.email || "").toLowerCase().includes(q) ||
        (m.registryNumber || "").toLowerCase().includes(q) ||
        (m.membershipNumber || "").toLowerCase().includes(q) ||
        (m.oib || "").toLowerCase().includes(q)
      )
    })

    return list.sort((a, b) => (a.name || "").localeCompare(b.name || "", "hr"))
  }, [members, feeFilter, searchTerm, cooldownDays, currentYear])

  React.useEffect(() => {
    setPage(1)
  }, [feeFilter, searchTerm])

  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / pageSize))
  const pagedMembers = React.useMemo(
    () => filteredMembers.slice((page - 1) * pageSize, page * pageSize),
    [filteredMembers, page]
  )

  function openPaymentModal(member: Member) {
    setPaymentModalMember(member)
    setPayDate(new Date().toISOString().slice(0, 10))
    setPayAmount("20")
    setPayForYear(String(currentYear))
    setPayNote("Godišnja članarina")
  }

  async function handleSaveQuickPayment() {
    if (!paymentModalMember) return
    const numAmount = Number(String(payAmount).replace(",", "."))
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      toast.error("Unesite valjani pozitivni iznos uplate.")
      return
    }
    if (!payDate) {
      toast.error("Odaberite datum uplate.")
      return
    }

    setSavingPayment(true)
    try {
      const existing = Array.isArray(paymentModalMember.payments) ? [...paymentModalMember.payments] : []
      const yearNum = Number(payForYear)
      const newPayment = {
        id: generateId(),
        date: payDate,
        amount: Math.round(numAmount * 100) / 100,
        note: payNote.trim() || "Godišnja članarina",
        ...(Number.isInteger(yearNum) && yearNum >= 1990 && yearNum <= 2100 ? { forYear: yearNum } : {}),
      }
      const nextPayments = [...existing, newPayment]

      const statusSettings: StatusSettings = {
        overdueAfterDays: Number((settings as any)?.overdueAfterDays || 365),
        expiredAfterDays: Number((settings as any)?.expiredAfterDays || 730),
        requirePaymentToBeActive: Boolean((settings as any)?.requirePaymentToBeActive),
      }
      const nextState = computeMemberStates(
        { ...paymentModalMember, payments: nextPayments },
        statusSettings
      )

      await updateMember(paymentModalMember.id, {
        payments: nextPayments,
        status: nextState.status,
        paymentStatus: nextState.paymentStatus,
        status_clana: nextState.status_clana,
        datum_zadnje_uplate: nextState.datum_zadnje_uplate,
      })

      if (user) {
        addLog({
          userId: String(user.id),
          userName: user.name,
          userRole: user.role,
          action: "Evidencija uplate članarine",
          details: `Korisnik ${user.name} je evidentirao uplatu ${newPayment.amount.toFixed(2)} € (${formatDateDMY(
            payDate
          )}) za člana ${paymentModalMember.name}.`,
        })
      }

      toast.success(`Uplata (${newPayment.amount.toFixed(2)} €) za ${paymentModalMember.name} je evidentirana.`)
      setPaymentModalMember(null)
    } catch {
      toast.error("Greška pri spremanju uplate.")
    } finally {
      setSavingPayment(false)
    }
  }

  return (
    <div className="min-h-screen bg-background pb-24">
      {/* Zaglavlje stranice */}
      <div className="border-b border-border bg-card px-4 pt-6 pb-0 md:px-8 md:pt-8">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-[#b58442]">
              <Euro className="h-3.5 w-3.5" />
              <span>Blagajna i naplata društva</span>
            </div>
            <h1 className="mt-1 font-serif text-2xl font-bold tracking-tight text-foreground md:text-4xl">
              Financije i članarine
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground max-w-2xl">
              Zaseban pregled članarina, dugovanja, 1. i 2. podsjetnika, uvoza bankovnog izvoda i sažetka donacija.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 pb-4 lg:pb-5">
            {canImportBankStatement && (
              <Button
                variant="outline"
                className="gap-2 border-[#CEA369] bg-[#FBF9F6] text-[#1B2B36] hover:bg-[#FEFCE8]"
                onClick={() => setBankImportOpen(true)}
              >
                <Landmark className="h-4 w-4 text-[#b58442]" />
                <span>Uvoz bankovnog izvoda</span>
              </Button>
            )}
            {canSendReminders && (
              <>
                <Button
                  variant="outline"
                  className="gap-2 border-amber-300 bg-amber-50/70 text-amber-950 hover:bg-amber-100/80"
                  onClick={() =>
                    setBulkReminderConfig({
                      open: true,
                      initialStage: 1,
                      initialDebtorFilter: "all",
                    })
                  }
                >
                  <Mail className="h-4 w-4 text-amber-700" />
                  <span>1. obavijest ({computed.allUnpaidTargets.length})</span>
                </Button>
                <Button
                  className="gap-2 bg-[#1E3A5F] text-white border border-[#D97706] hover:bg-[#172e4c]"
                  onClick={() =>
                    setBulkReminderConfig({
                      open: true,
                      initialStage: 2,
                      initialDebtorFilter: "ready_for_second",
                    })
                  }
                >
                  <Mail className="h-4 w-4 text-[#D97706]" />
                  <span>2. podsjetnik ({computed.readyForSecond.length})</span>
                </Button>
              </>
            )}
            {isAdmin && (
              <Link href="/admin/donations">
                <Button variant="outline" className="gap-1.5">
                  <Sparkles className="h-4 w-4 text-[#CEA369]" />
                  <span>Donacije i kampanje</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </Link>
            )}
          </div>
        </div>

        <SectionTabsBar
          variant="page"
          className="mt-2 mb-0"
          value={activeTab}
          onValueChange={(v) => setActiveTab(v as FinancesTab)}
          ariaLabel="Sekcije financija"
          tabs={[
            { id: "fees", label: "Članarine i dugovanja", shortLabel: "Članarine", icon: Euro },
            {
              id: "reminders",
              label: "Podsjetnici za plaćanje",
              shortLabel: "Podsjetnici",
              icon: Mail,
              count: computed.allUnpaidTargets.length,
            },
            { id: "donations", label: "Sažetak donacija", shortLabel: "Donacije", icon: HeartHandshake },
          ]}
        />
      </div>

      <div className="p-4 md:p-8 space-y-6">
        {/* KPI kartice */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <Card className="bg-white border-emerald-200">
            <CardContent className="p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Naplaćeno ({currentYear}.)
              </p>
              <p className="mt-1 font-serif text-2xl font-bold text-emerald-700">
                {computed.collectedThisYear.toFixed(2)} €
              </p>
            </CardContent>
          </Card>

          <Card className="bg-white">
            <CardContent className="p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Uredno plaćeni (aktivni)
              </p>
              <p className="mt-1 font-serif text-2xl font-bold text-[#1B2B36]">
                {computed.activePaidCount}
              </p>
            </CardContent>
          </Card>

          <Card className="bg-white border-amber-200">
            <CardContent className="p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Aktivni dužnici
              </p>
              <p className="mt-1 font-serif text-2xl font-bold text-amber-700">
                {computed.activeOverdueCount}
              </p>
            </CardContent>
          </Card>

          <Card className="bg-white border-red-200">
            <CardContent className="p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Ispisani / istekli s dugom
              </p>
              <p className="mt-1 font-serif text-2xl font-bold text-red-700">
                {computed.expelledDebtCount}
              </p>
            </CardContent>
          </Card>

          <Card className="bg-[#FBF9F6] border-[#CEA369]/60 col-span-2 lg:col-span-1">
            <CardContent className="p-4">
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Spremni za 2. podsjetnik
              </p>
              <p className="mt-1 font-serif text-2xl font-bold text-[#7C2D12]">
                {computed.readyForSecond.length}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5">
                Razmak &ge; {cooldownDays} dana od 1. opomene
              </p>
            </CardContent>
          </Card>
        </div>

        {/* TAB 1: ČLANARINE I DUGOVANJA */}
        {activeTab === "fees" && (
          <div className="space-y-4">
            <Card className="bg-card">
              <CardContent className="p-4 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-md">
                    <Search className="h-4 w-4 absolute left-3 top-2.5 text-muted-foreground" />
                    <Input
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Pretraži po imenu, matičnom broju, OIB-u ili e-mailu..."
                      className="pl-9 bg-white"
                    />
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Prikazano <strong>{filteredMembers.length}</strong> članova
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    { id: "all_unpaid" as FeeFilter, label: "Svi s dugom" },
                    { id: "active_overdue" as FeeFilter, label: `Aktivni dužnici (${computed.activeOverdueCount})` },
                    { id: "expelled" as FeeFilter, label: `Ispisani / istekli (${computed.expelledDebtCount})` },
                    { id: "ready_second" as FeeFilter, label: `Spremni za 2. podsjetnik (${computed.readyForSecond.length})` },
                    { id: "paid_this_year" as FeeFilter, label: `Plaćeno u ${currentYear}.` },
                    { id: "exempt" as FeeFilter, label: "Počasni / Oslobođeni" },
                    { id: "all" as FeeFilter, label: "Svi članovi" },
                  ].map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setFeeFilter(pill.id)}
                      className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                        feeFilter === pill.id
                          ? "bg-[#1B2B36] text-white border-[#1B2B36]"
                          : "bg-white text-slate-700 border-border hover:bg-secondary/60"
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card className="bg-white overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-[#FBF9F6] border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="p-3 text-left font-bold">Član</th>
                      <th className="p-3 text-left font-bold">Status</th>
                      <th className="p-3 text-left font-bold">Zadnja uplata</th>
                      <th className="p-3 text-left font-bold">Podsjetnik za plaćanje</th>
                      <th className="p-3 text-right font-bold">Akcije</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pagedMembers.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-muted-foreground italic">
                          {members.length === 0 ? "Učitavanje podataka članova..." : "Nema članova za odabrani filter."}
                        </td>
                      </tr>
                    ) : (
                      pagedMembers.map((m) => {
                        const remState = getMemberPaymentReminderState(m, cooldownDays)
                        const sortedPayments = [...(m.payments || [])].sort(
                          (a, b) => new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()
                        )
                        const lastPay = sortedPayments[0]
                        const canShowSingleReminder = Boolean(
                          canSendReminders &&
                            m.email &&
                            m.email.includes("@") &&
                            !m.deceased &&
                            !m.doNotContact &&
                            isMemberUnpaidForReminder(m)
                        )
                        const isExpelled = Boolean(m.expelled || m.status === "expired" || m.status_clana === "ISPISAN")
                        const isOverdue = Boolean(m.paymentStatus === "overdue" || m.status_clana === "DUG")

                        return (
                          <tr key={m.id} className="hover:bg-muted/30 transition-colors">
                            <td className="p-3">
                              <div className="flex items-center gap-2.5">
                                <Avatar className="h-8 w-8 shrink-0">
                                  <AvatarImage src={m.avatar} alt={m.name} />
                                  <AvatarFallback className="bg-primary/10 text-primary text-xs font-bold">
                                    {m.initials || m.name.slice(0, 2).toUpperCase()}
                                  </AvatarFallback>
                                </Avatar>
                                <div className="min-w-0">
                                  <Link
                                    href={`/members/${m.id}`}
                                    className="font-semibold text-[#1B2B36] hover:underline block truncate"
                                  >
                                    {m.name}
                                  </Link>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                                    {m.registryNumber && <span className="font-mono">#{m.registryNumber}</span>}
                                    {m.doNotContact ? (
                                      <span className="inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.2 text-[10px] font-bold text-red-800">
                                        <Ban className="h-2.5 w-2.5" /> Ne kontaktirati
                                      </span>
                                    ) : (
                                      <span className="truncate max-w-[200px]">{m.email || "bez e-maila"}</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                            </td>

                            <td className="p-3">
                              <div className="flex flex-wrap gap-1">
                                {m.honorary || m.exemptFromPayment ? (
                                  <Badge className="bg-indigo-100 text-indigo-800 border-indigo-200 text-[10px]">
                                    {m.honorary ? "Počasni" : "Oslobođen"}
                                  </Badge>
                                ) : isExpelled ? (
                                  <Badge className="bg-red-100 text-red-800 border-red-200 text-[10px]">
                                    Ispisan / istekao
                                  </Badge>
                                ) : isOverdue ? (
                                  <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-[10px]">
                                    Dugovanje
                                  </Badge>
                                ) : (
                                  <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px]">
                                    Plaćeno
                                  </Badge>
                                )}
                              </div>
                            </td>

                            <td className="p-3 text-xs">
                              {lastPay ? (
                                <div>
                                  <span className="font-mono font-semibold text-[#1B2B36]">
                                    {formatDateDMY(lastPay.date)}
                                  </span>
                                  <span className="ml-1.5 font-semibold text-emerald-700">
                                    ({Number(lastPay.amount || 0).toFixed(2)} €)
                                  </span>
                                  {lastPay.forYear && (
                                    <span className="block text-[10px] text-muted-foreground">za {lastPay.forYear}. god.</span>
                                  )}
                                </div>
                              ) : m.datum_zadnje_uplate ? (
                                <span className="font-mono text-muted-foreground">
                                  {formatDateDMY(m.datum_zadnje_uplate)}
                                </span>
                              ) : (
                                <span className="text-muted-foreground italic">Nema evidencije</span>
                              )}
                            </td>

                            <td className="p-3 text-xs">
                              {remState.hasActiveReminder ? (
                                <div className="space-y-0.5">
                                  <span className="inline-flex items-center gap-1 font-medium text-slate-800">
                                    <Clock className="h-3 w-3 text-amber-600" />
                                    {remState.hasSecondSent ? "Poslan 2. podsjetnik" : "Poslana 1. opomena"}
                                  </span>
                                  <p className="text-[11px] text-muted-foreground">
                                    {formatDateDMY(remState.lastReminderAt)} ({remState.daysSinceLastReminder ?? 0} d.)
                                  </p>
                                  {remState.isReadyForSecond && (
                                    <Badge className="bg-amber-100 text-[#7C2D12] border-amber-300 text-[10px]">
                                      Spreman za 2. podsjetnik
                                    </Badge>
                                  )}
                                </div>
                              ) : isMemberUnpaidForReminder(m) ? (
                                <span className="text-[11px] text-muted-foreground">Još nije opomenut u ovom ciklusu</span>
                              ) : (
                                <span className="text-[11px] text-emerald-700 inline-flex items-center gap-1">
                                  <CheckCircle2 className="h-3 w-3" /> Uredno
                                </span>
                              )}
                            </td>

                            <td className="p-3 text-right">
                              <div className="inline-flex items-center justify-end gap-1.5">
                                {canEditFinances && !m.deceased && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => openPaymentModal(m)}
                                    className="h-8 gap-1 rounded-full border-emerald-300 bg-emerald-50/70 text-emerald-800 hover:bg-emerald-100 text-xs"
                                  >
                                    <Plus className="h-3.5 w-3.5" /> Uplata
                                  </Button>
                                )}
                                {canShowSingleReminder && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => setSingleReminderMember(m)}
                                    title="Pošalji pojedinačni podsjetnik za plaćanje"
                                    className="h-8 px-2.5 rounded-full border-amber-300 bg-amber-50/70 text-amber-900 hover:bg-amber-100 text-xs font-bold"
                                  >
                                    €
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground bg-[#FBF9F6]">
                  <span>
                    Stranica {page} od {totalPages}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="h-7 px-2"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={page >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="h-7 px-2"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          </div>
        )}

        {/* TAB 2: PODSJETNICI ZA PLAĆANJE */}
        {activeTab === "reminders" && (
          <div className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="bg-white border-amber-200">
                <CardHeader className="pb-3">
                  <CardTitle className="font-serif text-lg flex items-center gap-2 text-[#1B2B36]">
                    <Mail className="h-5 w-5 text-amber-600" />
                    1. službena obavijest za plaćanje
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Obuhvaća aktivne dužnike i ispisane/istekle s valjanom e-mail adresom (isključuje preminule i „Ne kontaktirati”).
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex items-center justify-between gap-3">
                  <div className="text-xs space-y-1">
                    <p>
                      Ciljani članovi bez aktivne opomene: <strong className="text-sm">{computed.firstStageTargets.length}</strong>
                    </p>
                    <p className="text-muted-foreground">
                      Ukupno dužnika s e-mailom: {computed.allUnpaidTargets.length}
                    </p>
                  </div>
                  {canSendReminders && (
                    <Button
                      onClick={() =>
                        setBulkReminderConfig({
                          open: true,
                          initialStage: 1,
                          initialDebtorFilter: "no_reminder",
                        })
                      }
                      className="rounded-full bg-[#1B2B36] text-white border border-[#CEA369]"
                    >
                      Pripremi 1. obavijest
                    </Button>
                  )}
                </CardContent>
              </Card>

              <Card className="bg-[#FBF9F6] border-[#CEA369]">
                <CardHeader className="pb-3">
                  <CardTitle className="font-serif text-lg flex items-center gap-2 text-[#7C2D12]">
                    <HeartHandshake className="h-5 w-5 text-[#D97706]" />
                    2. ljudski podsjetnik na članarinu
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Pristojan ljudski nastavak za članove kojima je prošlo najmanje <strong>{cooldownDays} dana</strong> od 1. opomene bez zabilježene uplate.
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex items-center justify-between gap-3">
                  <div className="text-xs space-y-1">
                    <p>
                      Spremni nakon {cooldownDays} d.: <strong className="text-sm text-[#7C2D12]">{computed.readyForSecond.length}</strong>
                    </p>
                    <p className="text-muted-foreground">
                      Ukupno u tijeku (nakon 1. opomene): {computed.activeReminderMembers.length}
                    </p>
                  </div>
                  {canSendReminders && (
                    <Button
                      onClick={() =>
                        setBulkReminderConfig({
                          open: true,
                          initialStage: 2,
                          initialDebtorFilter: "ready_for_second",
                        })
                      }
                      className="rounded-full bg-[#1E3A5F] text-white border border-[#D97706]"
                    >
                      Pripremi 2. podsjetnik
                    </Button>
                  )}
                </CardContent>
              </Card>
            </div>

            <Card className="bg-white">
              <CardHeader>
                <CardTitle className="text-base font-serif">Aktivni podsjetnici u tijeku ({computed.activeReminderMembers.length})</CardTitle>
                <CardDescription className="text-xs">
                  Članovi kojima je već poslana obavijest, a još nije evidentirana uplata nakon tog datuma.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-[#FBF9F6] border-y border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                      <tr>
                        <th className="p-3 text-left">Član</th>
                        <th className="p-3 text-left">Zadnji podsjetnik</th>
                        <th className="p-3 text-left">Proteklo dana</th>
                        <th className="p-3 text-left">Faza</th>
                        <th className="p-3 text-right">Akcija</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {computed.activeReminderMembers.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-6 text-center text-muted-foreground italic">
                            Trenutno nema aktivnih podsjetnika na čekanju.
                          </td>
                        </tr>
                      ) : (
                        computed.activeReminderMembers.map(({ member: m, state }) => (
                          <tr key={m.id} className="hover:bg-muted/30">
                            <td className="p-3">
                              <Link href={`/members/${m.id}`} className="font-semibold text-[#1B2B36] hover:underline">
                                {m.name}
                              </Link>
                              <span className="block text-[11px] text-muted-foreground">{m.email}</span>
                            </td>
                            <td className="p-3 font-mono text-xs">{formatDateDMY(state.lastReminderAt)}</td>
                            <td className="p-3 text-xs">{state.daysSinceLastReminder ?? 0} d.</td>
                            <td className="p-3">
                              {state.hasSecondSent ? (
                                <Badge className="bg-slate-100 text-slate-800 text-[10px]">2. podsjetnik poslan</Badge>
                              ) : state.isReadyForSecond ? (
                                <Badge className="bg-amber-100 text-[#7C2D12] border-amber-300 text-[10px]">
                                  Spreman za 2. podsjetnik
                                </Badge>
                              ) : (
                                <Badge variant="outline" className="text-[10px]">
                                  U čekanju (još {state.daysUntilCooldownEnds} d.)
                                </Badge>
                              )}
                            </td>
                            <td className="p-3 text-right">
                              {canSendReminders && m.email && !m.doNotContact && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setSingleReminderMember(m)}
                                  className="h-7 rounded-full text-xs"
                                >
                                  Pošalji
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* TAB 3: SAŽETAK DONACIJA */}
        {activeTab === "donations" && (
          <div className="space-y-4">
            <Card className="bg-white border-[#CEA369]/50">
              <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <CardTitle className="font-serif text-xl flex items-center gap-2 text-[#1B2B36]">
                    <HeartHandshake className="h-5 w-5 text-[#D97706]" />
                    Pregled prikupljenih donacija (mailcrawl.db)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    {donationStats?.targetPurpose || "Kampanja za nabavu opreme i digitalizaciju baštine Društva"}
                  </CardDescription>
                </div>
                <div className="flex flex-wrap gap-2">
                  {canViewReports && (
                    <Link href="/reports">
                      <Button variant="outline" size="sm" className="gap-1.5 rounded-full">
                        <FileBarChart className="h-4 w-4" /> Izvješća
                      </Button>
                    </Link>
                  )}
                  {isAdmin && (
                    <Link href="/admin/donations">
                      <Button size="sm" className="gap-1.5 rounded-full bg-[#1B2B36] text-white border border-[#CEA369]">
                        <Sparkles className="h-4 w-4 text-[#CEA369]" /> Otvori Donacije & Kampanje
                      </Button>
                    </Link>
                  )}
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {loadingDonations && !donationStats ? (
                  <p className="text-sm text-muted-foreground">Učitavanje statistike donacija...</p>
                ) : donationStats ? (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Prikupljeno</p>
                        <p className="mt-1 font-serif text-2xl font-bold text-emerald-700">
                          {donationStats.totalDonatedEur.toFixed(2)} €
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-[#FBF9F6] p-3.5">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Cilj kampanje</p>
                        <p className="mt-1 font-serif text-2xl font-bold text-[#1B2B36]">
                          {donationStats.targetEur.toFixed(2)} €
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-white p-3.5">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Broj donatora</p>
                        <p className="mt-1 font-serif text-2xl font-bold text-[#1B2B36]">
                          {donationStats.donorCount}
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-white p-3.5">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Poslanih poziva</p>
                        <p className="mt-1 font-serif text-2xl font-bold text-[#1B2B36]">
                          {donationStats.sentCount}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs font-medium">
                        <span>Ostvarenje cilja</span>
                        <span className="font-mono font-bold text-[#1B2B36]">
                          {donationStats.targetEur > 0
                            ? Math.min(100, Math.round((donationStats.totalDonatedEur / donationStats.targetEur) * 100))
                            : 0}
                          %
                        </span>
                      </div>
                      <div className="h-2.5 w-full rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-emerald-600 transition-all"
                          style={{
                            width: `${
                              donationStats.targetEur > 0
                                ? Math.min(100, Math.round((donationStats.totalDonatedEur / donationStats.targetEur) * 100))
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Podaci donacija trenutno nisu dostupni.</p>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      {/* Modal: Brzi upis uplate */}
      <Dialog open={!!paymentModalMember} onOpenChange={(o) => !o && setPaymentModalMember(null)}>
        <DialogContent className="sm:max-w-md p-0 overflow-hidden bg-background">
          <DialogHeader className="px-6 py-4 border-b border-border bg-card">
            <DialogTitle className="font-serif text-lg text-[#1B2B36]">
              Evidentiraj uplatu članarine
            </DialogTitle>
            <DialogDescription className="text-xs">
              Član: <strong>{paymentModalMember?.name}</strong>
            </DialogDescription>
          </DialogHeader>
          <div className="p-6 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Datum uplate *</Label>
                <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="bg-white" />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Iznos (€) *</Label>
                <Input
                  type="number"
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="bg-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs">Za godinu</Label>
                <Input
                  type="number"
                  value={payForYear}
                  onChange={(e) => setPayForYear(e.target.value)}
                  className="bg-white"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Napomena</Label>
                <Input
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="npr. Žiro račun"
                  className="bg-white"
                />
              </div>
            </div>
          </div>
          <ModalActionFooter
            right={
              <>
                <CloseActionButton label="Odustani" onClick={() => setPaymentModalMember(null)} />
                <SaveActionButton
                  label="Spremi uplatu"
                  loading={savingPayment}
                  onClick={handleSaveQuickPayment}
                />
              </>
            }
          />
        </DialogContent>
      </Dialog>

      {/* Pojedinačni podsjetnik */}
      {canSendReminders && (
        <PaymentReminderDialog
          open={!!singleReminderMember}
          onOpenChange={(open) => !open && setSingleReminderMember(null)}
          mode="single"
          member={singleReminderMember}
        />
      )}

      {/* Skupni podsjetnik */}
      {canSendReminders && (
        <PaymentReminderDialog
          open={bulkReminderConfig.open}
          onOpenChange={(open) => setBulkReminderConfig((prev) => ({ ...prev, open }))}
          mode="bulk"
          initialStage={bulkReminderConfig.initialStage}
          initialDebtorFilter={bulkReminderConfig.initialDebtorFilter}
          debtorsList={computed.allUnpaidTargets}
        />
      )}

      {/* Uvoz bankovnog izvoda */}
      {canImportBankStatement && (
        <BankStatementImportDialog
          open={bankImportOpen}
          onOpenChange={setBankImportOpen}
          members={members}
          onImported={reloadMembers}
        />
      )}
    </div>
  )
}
