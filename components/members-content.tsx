"use client"

import * as React from "react"
import { toast } from "sonner"
import { Search, X, Mail, Download, UserPlus, Pencil, Filter, ChevronLeft, ChevronRight, AlertTriangle, Trash2, ArrowUp, ArrowDown, ArrowUpDown, Phone, Euro, Award, Wrench, Medal, Cake, FileText, ChevronDown, History, Ban, Users, Landmark, KeyRound, Hash, Copy } from "lucide-react"
import { SectionTabsBar } from "@/components/ui/section-tabs"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useSearchParams } from "next/navigation"
import { useMembers } from "@/contexts/members-context"
import { useSettings } from "@/contexts/settings-context"
import { useAuth } from "@/contexts/auth-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import { AddMemberDialog } from "@/components/add-member-dialog"
import { MembersImportDialog } from "@/components/members-import-dialog"
import { formatInvitationDateTime } from "@/components/invitation-preview-dialog"
import { PaymentReminderDialog, type BulkDebtorFilter } from "@/components/payment-reminder-dialog"
import {
  DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS,
  getMemberPaymentReminderState,
  isMemberUnpaidForReminder,
} from "@/lib/member-payment-reminders"
import { BirthdayEmailDialog } from "@/components/birthday-email-dialog"
import { MissingDataEmailDialog } from "@/components/missing-data-email-dialog"
import { BulkInvitationDialog, getMemberAccessState } from "@/components/bulk-invitation-dialog"
import {
  BoardAnnouncementDialog,
  canUserSendBoardAnnouncement,
  canUserViewBoardAnnouncementHistory,
} from "@/components/board-announcement-dialog"
import {
  BoardAnnouncementsHistoryList,
  type BoardAnnouncementHistoryItem,
} from "@/components/board-announcements-history"
import { AdminMembersCleanupDialog } from "@/components/admin-members-cleanup-dialog"
import { MemberNumberingAuditDialog } from "@/components/member-numbering-audit-dialog"
import { getMemberDateIssues, inspectMemberDate } from "@/lib/date-validation"
import { getBirthdayOffsetDays, getMembersInBirthdayWindow } from "@/lib/birthdays"
import { findDuplicateMemberIds } from "@/lib/member-duplicates"
import { auditMemberNumbering } from "@/lib/member-numbering"
import { getMissingMemberFields } from "@/lib/member-missing-fields"
import { Member } from "@/contexts/members-context"
import { isMandateActive, parseDateOrYearToTimestamp, formatMandatePeriod, getMemberActiveFunctions, getMemberDisplayRole, formatDateDMY } from "@/lib/utils"
import Link from "next/link"
import { DesktopHeaderNav } from "@/components/desktop-header-nav"
import { getFunctionsPermissions, getMemberActionPermissions, canAccessFinancesModule } from "@/lib/inquiry-permissions"


function formatDate(dateStr: string | null | undefined) {
  return formatDateDMY(dateStr, '-');
}

function getUpcomingBirthdayDiff(birthDate?: string | null): number | null {
  const offset = getBirthdayOffsetDays(birthDate);
  if (!offset) return null;
  return offset.diffDays >= -2 && offset.diffDays <= 15 ? offset.diffDays : null;
}

function MembershipBadge({ member }: { member: any }) {
  let label = 'Nepoznato';
  let variant = { bg: 'bg-gray-50', text: 'text-gray-700', dot: 'bg-gray-500' };

  if (member.deceased) {
    label = 'Preminuo/la';
    variant = { bg: 'bg-gray-100', text: 'text-gray-600', dot: 'bg-gray-500' };
  } else if (member.expelled) {
    label = 'Ispisan/a';
    variant = { bg: 'bg-red-50', text: 'text-red-700', dot: 'bg-red-500' };
  } else if (member.status === 'active') {
    label = 'Aktivan';
    variant = { bg: 'bg-green-50', text: 'text-green-700', dot: 'bg-green-500' };
  } else if (member.status === 'expired') {
    label = 'Ispisan/a';
    variant = { bg: 'bg-red-50', text: 'text-red-700', dot: 'bg-red-500' };
  }

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${variant.bg} ${variant.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${variant.dot}`} />
      {label}
    </span>
  )
}

function FinancialBadge({ member }: { member: any }) {
  let badge = null;
  if (member.expelled || member.deceased) {
    badge = <span className="inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium bg-gray-50 text-gray-500 border-gray-200">Zatvoreno</span>;
  } else if (member.honorary || member.exemptFromPayment) {
    badge = <span className="inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium bg-blue-50 text-blue-700 border-blue-200">Oslobođeno</span>;
  } else if (member.paymentStatus === 'paid') {
    badge = <span className="inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium bg-green-50 text-green-700 border-green-200">Plaćeno</span>;
  } else if (member.paymentStatus === 'overdue') {
    badge = <span className="inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium bg-amber-50 text-amber-700 border-amber-200">Dug</span>;
  } else {
    badge = <span className="inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium bg-gray-50 text-gray-500 border-gray-200">-</span>;
  }

  const hasPayments = member.payments && member.payments.length > 0;

  if (!hasPayments) return badge;

  return (
    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      {badge}
      <Popover>
        <PopoverTrigger asChild>
          <button className="text-muted-foreground hover:text-foreground transition-colors" title="Zadnje uplate">
            <Euro className="h-4 w-4" />
          </button>
        </PopoverTrigger>
        <PopoverContent className="w-56 p-3" side="top" onClick={(e) => e.stopPropagation()}>
          <h4 className="font-semibold text-xs uppercase tracking-wider text-muted-foreground mb-2">Zadnje uplate</h4>
          <div className="space-y-1.5">
            {member.payments.slice(0, 5).map((p: any, i: number) => (
              <div key={i} className="flex justify-between text-sm">
                <span>{formatDateDMY(p.date, '-')}</span>
                <span className="font-medium">{p.amount} €</span>
              </div>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}


export function MembersContent() {
  const { 
    filteredMembers, 
    members, 
    searchTerm, 
    setSearchTerm, 
    statusFilter,
    setStatusFilter, 
    paymentFilter,
    setPaymentFilter, 
    accessFilter,
    setAccessFilter,
    honoraryFilter,
    setHonoraryFilter,
    activeFunctionsOnlyFilter,
    setActiveFunctionsOnlyFilter,
    clearFilters, 
    updateMember,
    deleteMember,
    exportMembers 
  } = useMembers()
  const { settings } = useSettings()
  const { user } = useAuth()
  const { addLog } = useActivityLog()
  const [birthdayMember, setBirthdayMember] = React.useState<Member | null>(null)
  const [missingDataDialogOpen, setMissingDataDialogOpen] = React.useState(false)
  const [bulkInvitationDialogOpen, setBulkInvitationDialogOpen] = React.useState(false)
  const hasLoggedRef = React.useRef(false)

  React.useEffect(() => {
    if (user && !hasLoggedRef.current) {
      hasLoggedRef.current = true
      addLog({
        userId: user.id.toString(),
        userName: user.name,
        userRole: user.role,
        action: 'Pregled članova',
        details: `Korisnik ${user.name} je pregledao imenik / popis članova društva`
      })
    }
  }, [user?.id])
  const fnPerms = React.useMemo(() => getFunctionsPermissions(user), [user])
  const canViewFunctions = fnPerms.view
  const canEditFunctions = fnPerms.edit
  const canViewMembers =
    user?.role === 'admin' ||
    user?.role === 'moderator' ||
    user?.accessRights?.members?.view === true ||
    (user?.accessRights?.members?.view !== false && !canViewFunctions)

  const canEdit = user?.role === 'admin' || user?.accessRights?.members?.edit === true
  const memberActions = React.useMemo(() => getMemberActionPermissions(user), [user])
  const canOpenFinances = React.useMemo(() => canAccessFinancesModule(user), [user])
  const searchParams = useSearchParams()
  const [activeTab, setActiveTab] = React.useState<'members' | 'organization'>(() => {
    if (searchParams?.get('tab') === 'organization') return 'organization'
    if (!canViewMembers && canViewFunctions) return 'organization'
    return 'members'
  })

  React.useEffect(() => {
    if (searchParams?.get('birthday') === '1') {
      setBirthdayWindowFilter(true)
      if (canViewMembers && activeTab !== 'members') {
        setActiveTab('members')
      }
      return
    }
    if (searchParams?.get('tab') === 'organization' && activeTab !== 'organization') {
      setActiveTab('organization')
    } else if (!canViewMembers && canViewFunctions && activeTab !== 'organization') {
      setActiveTab('organization')
    }
  }, [searchParams, canViewMembers, canViewFunctions, activeTab])
  const [selectedMemberIds, setSelectedMemberIds] = React.useState<number[]>([])
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = React.useState(false)
  const [deleteNotice, setDeleteNotice] = React.useState('')
  const [pageSize, setPageSize] = React.useState<'5' | '10' | '20' | '30' | 'all'>('10')
  const [currentPage, setCurrentPage] = React.useState(1)
  const [sortConfig, setSortConfig] = React.useState<{ key: string, direction: 'asc' | 'desc' } | null>(null)
  const [singleMissingDataMember, setSingleMissingDataMember] = React.useState<Member | null>(null)
  const singleMissingDataIds = React.useMemo(
    () => (singleMissingDataMember ? [singleMissingDataMember.id] : []),
    [singleMissingDataMember?.id]
  )
  const [paymentReminderMember, setPaymentReminderMember] = React.useState<Member | null>(null)
  const [bulkPaymentDialogConfig, setBulkPaymentDialogConfig] = React.useState<{
    open: boolean
    initialStage: 1 | 2
    initialDebtorFilter: BulkDebtorFilter
    customDebtors?: Member[]
  }>({ open: false, initialStage: 1, initialDebtorFilter: "all" })
  const [reminderFilter, setReminderFilter] = React.useState<
    "all" | "unpaid_no_reminder" | "unpaid_first_sent" | "unpaid_ready_second" | "unpaid_second_sent"
  >("all")
  const [cleanupDialogOpen, setCleanupDialogOpen] = React.useState(false)
  const [numberingAuditOpen, setNumberingAuditOpen] = React.useState(false)
  const [invalidDateFilter, setInvalidDateFilter] = React.useState(false)
  const [duplicateFilter, setDuplicateFilter] = React.useState(false)
  const [birthdayWindowFilter, setBirthdayWindowFilter] = React.useState(
    () => searchParams?.get('birthday') === '1'
  )
  const [boardAnnouncementOpen, setBoardAnnouncementOpen] = React.useState(false)
  const [boardAnnouncementInitialTab, setBoardAnnouncementInitialTab] = React.useState<"edit" | "history">("edit")
  const [boardHistory, setBoardHistory] = React.useState<BoardAnnouncementHistoryItem[]>([])
  const [boardHistoryLoading, setBoardHistoryLoading] = React.useState(false)
  const [boardHistoryError, setBoardHistoryError] = React.useState<string | null>(null)

  const canSendBoardAnnouncement = React.useMemo(
    () => canUserSendBoardAnnouncement(user, members),
    [user, members]
  )
  const canViewBoardHistory = React.useMemo(
    () => canUserViewBoardAnnouncementHistory(user, members),
    [user, members]
  )

  const loadBoardHistory = React.useCallback(async () => {
    if (!canViewBoardHistory) return
    setBoardHistoryLoading(true)
    setBoardHistoryError(null)
    try {
      const res = await fetch('/api/board/announcement', { cache: 'no-store' })
      const data = await res.json()
      if (!res.ok || !data.success) {
        setBoardHistoryError(data.error || 'Nije moguće učitati povijest obavijesti.')
        return
      }
      setBoardHistory(Array.isArray(data.announcements) ? data.announcements : [])
    } catch (err: any) {
      setBoardHistoryError(err?.message || 'Greška pri učitavanju povijesti poslanih obavijesti.')
    } finally {
      setBoardHistoryLoading(false)
    }
  }, [canViewBoardHistory])

  React.useEffect(() => {
    if (activeTab === 'organization' && canViewBoardHistory) {
      loadBoardHistory()
    }
  }, [activeTab, canViewBoardHistory, loadBoardHistory])

  const isAdmin = user?.role === 'admin'
  const cooldownDays =
    typeof settings?.paymentReminderCooldownDays === 'number' && settings.paymentReminderCooldownDays >= 0
      ? settings.paymentReminderCooldownDays
      : DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS

  const shouldShowPaymentReminderInOverview = (member: Member): boolean => {
    return getMemberPaymentReminderState(member, cooldownDays).hasActiveReminder
  }

  const handleReminderFilterChange = (
    nextFilter: "all" | "unpaid_no_reminder" | "unpaid_first_sent" | "unpaid_ready_second" | "unpaid_second_sent"
  ) => {
    setReminderFilter(nextFilter)
    if (nextFilter !== "all") {
      // Automatski uključi i neaktivne/ispisane i aktivne dužnike
      setStatusFilter("all")
    }
    setCurrentPage(1)
  }

  const allUnpaidReminderTargets = React.useMemo(
    () => members.filter((m) => isMemberUnpaidForReminder(m) && !m.doNotContact),
    [members]
  )
  const firstRemindedUnpaidMembers = React.useMemo(
    () =>
      allUnpaidReminderTargets.filter((m) => {
        const st = getMemberPaymentReminderState(m, cooldownDays)
        return st.hasActiveReminder && st.activeCycleCount >= 1
      }),
    [allUnpaidReminderTargets, cooldownDays]
  )
  const readyForSecondReminderMembers = React.useMemo(
    () =>
      allUnpaidReminderTargets.filter(
        (m) => getMemberPaymentReminderState(m, cooldownDays).isReadyForSecond
      ),
    [allUnpaidReminderTargets, cooldownDays]
  )

  const canSendMemberPaymentReminder = (member: Member) => {
    if (!memberActions.obavijesti_za_placanje) return false
    if (member.deceased || member.doNotContact) return false
    const hasEmail = Boolean(member.email && String(member.email).trim().includes('@'))
    if (!hasEmail) return false
    const isExpelledOrExpired = Boolean(member.expelled || member.status === 'expired')
    const hasDebt = !isExpelledOrExpired && !member.honorary && !member.exemptFromPayment && member.paymentStatus === 'overdue'
    return isExpelledOrExpired || hasDebt
  }

  const getIncompleteProfileMeta = (member: Member) => {
    if (!memberActions.zatrazi_dopunu && !memberActions.dopuna_podataka) return null
    if (member.deceased || member.doNotContact) return null
    const hasEmail = Boolean(member.email && String(member.email).trim().includes('@'))
    if (!hasEmail) return null

    const missing = getMissingMemberFields(member)
    if (missing.length === 0) return null

    const previewLabels = missing.slice(0, 3).map((f) => f.label).join(', ')
    const extraSuffix = missing.length > 3 ? ` (+${missing.length - 3})` : ''
    const missingSummary = `Nepotpun profil (nedostaje ${missing.length} polja: ${previewLabels}${extraSuffix})`

    let cls = 'border-[#CEA369] bg-amber-50/70 text-[#b58442] hover:bg-amber-100'
    let statusHint = 'Kliknite za pojedinačno slanje zahtjeva za dopunu podataka'

    if (member.dataFormSubmittedAt) {
      cls = 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
      statusHint = `Član je predao obrazac ${formatInvitationDateTime(member.dataFormSubmittedAt)} - Kliknite za pregled ili ponovno slanje`
    } else if (member.dataFormViewedAt) {
      cls = 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
      statusHint = `Član je otvorio obrazac ${formatInvitationDateTime(member.dataFormViewedAt)} - Kliknite za ponovno slanje`
    } else if (member.lastMissingDataEmailAt) {
      cls = 'border-amber-300 bg-amber-50/90 text-[#8a6029] hover:bg-amber-100'
      statusHint = `Dopuna poslana ${formatInvitationDateTime(member.lastMissingDataEmailAt)} - Kliknite za ponovno slanje`
    }

    return {
      missingCount: missing.length,
      cls,
      title: `${missingSummary} - ${statusHint}`,
    }
  }
  const invalidDateMembersCount = React.useMemo(
    () => (memberActions.krivi_datumi ? members.filter((m) => getMemberDateIssues(m).length > 0).length : 0),
    [members, memberActions.krivi_datumi]
  )
  const duplicateMemberIds = React.useMemo(() => findDuplicateMemberIds(members), [members])
  const birthdayWindowMatches = React.useMemo(() => getMembersInBirthdayWindow(members, 2), [members])
  const birthdayWindowIds = React.useMemo(
    () => new Set(birthdayWindowMatches.map((b) => b.id)),
    [birthdayWindowMatches]
  )
  const numberingAudit = React.useMemo(() => auditMemberNumbering(members), [members])
  const canAuditNumbering = canEdit || memberActions.duplikati

  const hasActiveSearch = searchTerm.trim().length > 0

  const sortedMembers = React.useMemo(() => {
    let sortableItems = birthdayWindowFilter && !hasActiveSearch
      ? members.filter((m) => birthdayWindowIds.has(m.id))
      : [...filteredMembers]
    if (!hasActiveSearch) {
      if (memberActions.krivi_datumi && invalidDateFilter) {
        sortableItems = sortableItems.filter((m) => getMemberDateIssues(m).length > 0)
      }
      if (memberActions.duplikati && duplicateFilter) {
        sortableItems = sortableItems.filter((m) => duplicateMemberIds.has(m.id))
      }
      if (reminderFilter !== 'all') {
        sortableItems = sortableItems.filter((m) => {
          const st = getMemberPaymentReminderState(m, cooldownDays)
          if (!st.isUnpaid) return false
          if (reminderFilter === 'unpaid_no_reminder') return !st.hasActiveReminder
          if (reminderFilter === 'unpaid_first_sent') return st.hasActiveReminder && st.activeCycleCount === 1
          if (reminderFilter === 'unpaid_ready_second') return st.isReadyForSecond
          if (reminderFilter === 'unpaid_second_sent') return st.hasSecondSent
          return true
        })
      }
    }
    if (sortConfig !== null) {
      sortableItems.sort((a: any, b: any) => {
        let aValue = a[sortConfig.key]
        let bValue = b[sortConfig.key]

        // Handle numeric sorting for membership/registry numbers
        if (['membershipNumber', 'registryNumber'].includes(sortConfig.key)) {
          const aNum = parseInt(String(aValue || '').replace(/\D/g, '') || '0', 10)
          const bNum = parseInt(String(bValue || '').replace(/\D/g, '') || '0', 10)
          return sortConfig.direction === 'asc' ? aNum - bNum : bNum - aNum
        }

        // Handle date sorting
        if (['joinDate', 'datum_zadnje_uplate'].includes(sortConfig.key)) {
          const aDate = aValue ? new Date(aValue).getTime() : 0
          const bDate = bValue ? new Date(bValue).getTime() : 0
          return sortConfig.direction === 'asc' ? aDate - bDate : bDate - aDate
        }

        // Handle sorting by role/function
        if (sortConfig.key === 'role') {
          const aRole = getMemberDisplayRole(a)
          const bRole = getMemberDisplayRole(b)
          return sortConfig.direction === 'asc' 
            ? aRole.localeCompare(bRole, 'hr') 
            : bRole.localeCompare(aRole, 'hr')
        }

        // Default string sorting
        const aStr = String(aValue || '').toLowerCase()
        const bStr = String(bValue || '').toLowerCase()

        if (aStr < bStr) {
          return sortConfig.direction === 'asc' ? -1 : 1
        }
        if (aStr > bStr) {
          return sortConfig.direction === 'asc' ? 1 : -1
        }
        return 0
      })
    }
    return sortableItems
  }, [filteredMembers, members, hasActiveSearch, sortConfig, memberActions.krivi_datumi, memberActions.duplikati, invalidDateFilter, duplicateFilter, duplicateMemberIds, birthdayWindowFilter, birthdayWindowIds, reminderFilter, cooldownDays])

  const requestSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc'
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc'
    }
    setSortConfig({ key, direction })
  }

  const getSortIcon = (key: string) => {
    if (!sortConfig || sortConfig.key !== key) {
      return <ArrowUpDown className="ml-1 h-3 w-3 opacity-50" />
    }
    return sortConfig.direction === 'asc' 
      ? <ArrowUp className="ml-1 h-3 w-3 text-primary" /> 
      : <ArrowDown className="ml-1 h-3 w-3 text-primary" />
  }

  // Handle URL filters
  React.useEffect(() => {
    const status = searchParams.get('status')
    const payment = searchParams.get('paymentStatus')

    if (status) {
      setStatusFilter(status)
    } else if (payment) {
      setStatusFilter('all')
    } else {
      setStatusFilter('active')
    }

    if (payment) {
      setPaymentFilter(payment)
    } else if (status) {
      setPaymentFilter('all')
    }
  }, [searchParams, setStatusFilter, setPaymentFilter])

  const pageSizeNumber = pageSize === 'all' ? sortedMembers.length || 1 : Number(pageSize)
  const totalPages = Math.max(1, pageSize === 'all' ? 1 : Math.ceil(sortedMembers.length / pageSizeNumber))
  const currentPageStart = (currentPage - 1) * pageSizeNumber
  const currentPageMembers = pageSize === 'all'
    ? sortedMembers
    : sortedMembers.slice(currentPageStart, currentPageStart + pageSizeNumber)

  React.useEffect(() => {
    setCurrentPage(1)
  }, [filteredMembers.length, sortedMembers.length, searchTerm, pageSize, sortConfig, invalidDateFilter, duplicateFilter, birthdayWindowFilter])

  const allSelected = currentPageMembers.length > 0 && currentPageMembers.every((member) => selectedMemberIds.includes(member.id))

  const handleToggleSelect = (id: number, checked: boolean | "indeterminate") => {
    if (checked) {
      setSelectedMemberIds((prev) => [...prev, id])
    } else {
      setSelectedMemberIds((prev) => prev.filter((item) => item !== id))
    }
  }

  const handleSelectAll = (checked: boolean | "indeterminate") => {
    if (checked) {
      setSelectedMemberIds(filteredMembers.map((member) => member.id))
    } else {
      setSelectedMemberIds([])
    }
  }

  const handleDeleteSelected = () => {
    if (selectedMemberIds.length === 0) {
      setDeleteNotice('Odaberite barem jednog člana za brisanje.')
      return
    }
    setShowBulkDeleteConfirm(true)
    setDeleteNotice('Potvrdite brisanje označenih članova pomoću gumba Potvrdi ili Odustani.')
  }

  const confirmDeleteSelected = () => {
    const count = selectedMemberIds.length
    selectedMemberIds.forEach((id) => deleteMember(id))
    setSelectedMemberIds([])
    setShowBulkDeleteConfirm(false)
    setDeleteNotice(`Obrisano ${count} označenih člana.`)
  }

  const cancelDeleteSelected = () => {
    setShowBulkDeleteConfirm(false)
    setDeleteNotice('Brisanje je otkazano.')
  }

  return (
    <main className="flex-1 min-w-0 overflow-x-clip">
      {/* Top Header */}
      <DesktopHeaderNav activeItem="members" showBar />
      <header className="print:hidden sticky top-[49px] md:top-[52px] z-30 border-b border-border bg-background/95 backdrop-blur-md shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 md:px-8 md:py-3.5">
          {/* Search */}
          <div className="relative w-full md:max-w-xl">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground pointer-events-none" />
            <Input
              placeholder="Pretraži sve članove (aktivne, neaktivne, ispisane, preminule) po imenu, broju, OIB-u, e-mailu..."
              className="border-border bg-card pl-10 pr-9"
              value={searchTerm}
              onChange={(e) => {
                const val = e.target.value
                setSearchTerm(val)
                if (val.trim() && activeTab !== 'members' && canViewMembers) {
                  setActiveTab('members')
                }
              }}
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => setSearchTerm('')}
                title="Očisti pretragu"
                aria-label="Očisti pretragu"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {hasActiveSearch ? (
              <Badge variant="outline" className="bg-amber-50 text-amber-900 border-amber-300 text-[11px] font-medium px-2.5 py-1">
                Pretraga svih članova: <strong className="mx-1">{sortedMembers.length}</strong> / {members.length} — svi statusi, neovisno o filterima
              </Badge>
            ) : (
              <span className="text-[11px] text-muted-foreground hidden lg:inline">
                Pretražuje sve članove neovisno o filterima
              </span>
            )}
          </div>
        </div>
      </header>

      <div className="p-4 md:p-8">
        {/* Page Header */}
        <div className="mb-6 flex flex-col gap-4 md:mb-8 md:flex-row md:items-start md:justify-between">
          <div>
            <h2 className="font-serif text-2xl font-bold md:text-4xl">Registar članova</h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground md:mt-2 md:text-base">
              Upravljajte sa članstvom i uplatama članarina
            </p>
            {(canViewMembers || canViewFunctions) && (
              <SectionTabsBar
                variant="page"
                className="mt-4 md:mt-5 mb-0"
                value={activeTab}
                onValueChange={v => setActiveTab(v as 'members' | 'organization')}
                ariaLabel="Sekcije članstva"
                tabs={[
                  ...(canViewMembers
                    ? [{ id: "members" as const, label: "Popis članova", icon: Users }]
                    : []),
                  ...(canViewFunctions
                    ? [{ id: "organization" as const, label: "Odbor i Povijest funkcija", shortLabel: "Odbor i funkcije", icon: Landmark }]
                    : []),
                ]}
              />
            )}
          </div>
          
          {/* Action Buttons */}
          {canViewMembers && (
          <div className="flex flex-col items-stretch gap-3 md:items-end sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-2">
              {(canOpenFinances || memberActions.dopuna_podataka || memberActions.posalji_pozivnicu || canSendBoardAnnouncement) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="gap-2 border-amber-300 bg-amber-50/60 text-amber-950 hover:bg-amber-100/80">
                      <Mail className="h-4 w-4 text-amber-700" />
                      <span>E-mail i dopune</span>
                      <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64">
                    {memberActions.posalji_pozivnicu && (
                      <DropdownMenuItem
                        onClick={() => setBulkInvitationDialogOpen(true)}
                        className="flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <KeyRound className="h-4 w-4 text-[#1E3A5F]" />
                          <span>
                            {selectedMemberIds.length > 0
                              ? `Pošalji pozivnice (${selectedMemberIds.length})`
                              : 'Skupno slanje pozivnica'}
                          </span>
                        </span>
                        <Badge variant="secondary" className="text-[10px]">
                          {members.filter(m => m.status === 'active' && !m.deceased && !m.doNotContact && Boolean(m.email && m.email.includes('@')) && getMemberAccessState(m) === 'not_invited').length}
                        </Badge>
                      </DropdownMenuItem>
                    )}
                    {canOpenFinances && (
                      <DropdownMenuItem asChild className="cursor-pointer">
                        <Link href="/finances?tab=reminders" className="flex items-center justify-between gap-2 w-full">
                          <span className="flex items-center gap-2">
                            <Euro className="h-4 w-4 text-amber-700" />
                            <span>Podsjetnici za članarinu</span>
                          </span>
                          <Badge variant="secondary" className="text-[10px]">
                            {allUnpaidReminderTargets.length}
                          </Badge>
                        </Link>
                      </DropdownMenuItem>
                    )}
                    {memberActions.dopuna_podataka && (
                      <DropdownMenuItem
                        onClick={() => setMissingDataDialogOpen(true)}
                        className="flex items-center gap-2 cursor-pointer"
                      >
                        <FileText className="h-4 w-4 text-[#b58442]" />
                        <span>
                          {selectedMemberIds.length > 0
                            ? `Zatraži dopunu (${selectedMemberIds.length})`
                            : 'Dopuna podataka (Link + PDF)'}
                        </span>
                      </DropdownMenuItem>
                    )}
                    {canSendBoardAnnouncement && (
                      <DropdownMenuItem
                        onClick={() => {
                          setBoardAnnouncementInitialTab("edit")
                          setBoardAnnouncementOpen(true)
                        }}
                        className="flex items-center gap-2 cursor-pointer"
                      >
                        <Mail className="h-4 w-4 text-[#1E3A5F]" />
                        <span>Obavijest članovima tijela</span>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              {(memberActions.ciscenje_datuma_uplata || memberActions.krivi_datumi || canAuditNumbering) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="gap-2">
                      <Wrench className="h-4 w-4 text-amber-700" />
                      <span>Alati baze</span>
                      {(invalidDateMembersCount > 0 || duplicateMemberIds.size > 0 || numberingAudit.totalIssuesCount > 0) && (
                        <Badge variant="secondary" className="text-[10px] px-1.5 py-0 bg-amber-100 text-amber-900">
                          {invalidDateMembersCount + duplicateMemberIds.size + (canAuditNumbering ? numberingAudit.totalIssuesCount : 0)}
                        </Badge>
                      )}
                      <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-68">
                    {canAuditNumbering && (
                      <DropdownMenuItem
                        onClick={() => setNumberingAuditOpen(true)}
                        className="flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <Hash className="h-4 w-4 text-amber-700" />
                          Kontrola matičnih brojeva
                        </span>
                        <Badge
                          variant="secondary"
                          className={`text-[10px] ${
                            numberingAudit.hasErrors
                              ? 'bg-red-100 text-red-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {numberingAudit.totalIssuesCount}
                        </Badge>
                      </DropdownMenuItem>
                    )}
                    {memberActions.ciscenje_datuma_uplata && (
                      <DropdownMenuItem
                        onClick={() => setCleanupDialogOpen(true)}
                        className="flex items-center gap-2 cursor-pointer"
                      >
                        <Wrench className="h-4 w-4 text-amber-700" />
                        <span>Čišćenje datuma i uplata</span>
                      </DropdownMenuItem>
                    )}
                    {memberActions.krivi_datumi && (
                      <DropdownMenuItem
                        onClick={() => setInvalidDateFilter(!invalidDateFilter)}
                        className="flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 text-amber-600" />
                          {invalidDateFilter ? 'Prikaži sve datume' : 'Filtriraj krive datume'}
                        </span>
                        <Badge variant="secondary" className="text-[10px]">{invalidDateMembersCount}</Badge>
                      </DropdownMenuItem>
                    )}
                    {memberActions.duplikati && (duplicateMemberIds.size > 0 || duplicateFilter) && (
                      <DropdownMenuItem
                        onClick={() => setDuplicateFilter(!duplicateFilter)}
                        className="flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 text-red-600" />
                          {duplicateFilter ? 'Prikaži sve (bez duplikata)' : 'Filtriraj duplikate'}
                        </span>
                        <Badge variant="secondary" className="text-[10px]">{duplicateMemberIds.size}</Badge>
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              <Button variant="outline" className="gap-2" onClick={exportMembers}>
                <Download className="h-4 w-4" />
                <span className="hidden sm:inline">Izvezi u Excel</span>
                <span className="sm:hidden">Excel</span>
              </Button>
              {canOpenFinances && (
                <Link href="/finances">
                  <Button variant="outline" className="gap-2 border-[#CEA369]/60 bg-[#FBF9F6]">
                    <Euro className="h-4 w-4 text-[#b58442]" />
                    <span className="hidden sm:inline">Financije</span>
                    <span className="sm:hidden">€</span>
                  </Button>
                </Link>
              )}
              {memberActions.uvezi_clanove && <MembersImportDialog />}
              {canEdit && <AddMemberDialog />}
              {isAdmin && (
                <Button
                  type="button"
                  variant="outline"
                  className="gap-2 border-[#CEA369] bg-amber-50/70 hover:bg-amber-100/70 text-[#1B2B36]"
                  onClick={() => {
                    const url = `${window.location.origin}/pristupnica`
                    navigator.clipboard?.writeText(url)
                    toast.success(`Link pristupnice kopiran: ${url}`)
                  }}
                  title="Kopiraj javni link pristupnice za preusmjeravanje s web stranice društva"
                >
                  <Copy className="h-4 w-4 text-[#b58442]" />
                  <span className="hidden sm:inline">Kopiraj link pristupnice</span>
                  <span className="sm:hidden">Link upisa</span>
                </Button>
              )}
            </div>
            {selectedMemberIds.length > 0 && canEdit && (
              <Button className="gap-2 bg-red-600 text-white hover:bg-red-700" onClick={handleDeleteSelected}>
                <Trash2 className="h-4 w-4" />
                Obriši označeno ({selectedMemberIds.length})
              </Button>
            )}
          </div>
          )}
        </div>

        {activeTab === 'members' ? (
          <>
            {isAdmin &&
              members.filter((m) => m.membershipApplicationStatus === 'pending_payment').length > 0 && (
                <div className="mb-4 rounded-xl border-2 border-amber-300 bg-amber-50/90 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 text-xs sm:text-sm text-[#1B2B36]">
                    <UserPlus className="h-4 w-4 text-amber-700 shrink-0" />
                    <span>
                      <strong>Nove prijave za članstvo ({members.filter((m) => m.membershipApplicationStatus === 'pending_payment').length}):</strong>{" "}
                      članovi su predali pristupnicu i dobili uputu za uplatu članarine.
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setStatusFilter('pending')}
                    className="h-8 rounded-full bg-[#1B2B36] text-[#F2EFE9] border border-[#CEA369] hover:bg-[#1B2B36]/90 text-xs font-bold shrink-0"
                  >
                    Prikaži prijave na čekanju
                  </Button>
                </div>
              )}

            {/* Filters */}
            <div className="mb-6 rounded-xl border border-border bg-card p-4 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-border/70">
                <SectionTabsBar
                  variant="compact"
                  className="w-full sm:w-auto"
                  value={statusFilter}
                  onValueChange={(v) => setStatusFilter(v)}
                  ariaLabel="Brzi odabir prikaza članova"
                  tabs={[
                    {
                      id: "active",
                      label: "Aktivni članovi",
                      shortLabel: "Aktivni",
                      icon: Users,
                      count: members.filter(m => m.status === 'active').length,
                      badgeTone: "success",
                    },
                    {
                      id: "all",
                      label: "Svi članovi",
                      shortLabel: "Svi",
                      icon: Users,
                      count: members.length,
                    },
                  ]}
                />
                <span className="text-xs text-muted-foreground">
                  Prikazano <strong className="text-foreground">{sortedMembers.length}</strong> od{" "}
                  <strong className="text-foreground">{members.length}</strong> članova
                  {hasActiveSearch && (
                    <span className="ml-1.5 text-amber-800 font-medium">
                      (filteri privremeno zaobiđeni radi pretrage svih članova)
                    </span>
                  )}
                </span>
              </div>

              <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div className="grid grid-cols-2 gap-3 md:flex md:flex-wrap md:items-center md:gap-4">
                  {/* Status Filter */}
                  <div>
                    <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      STATUS
                    </label>
                    <Select value={statusFilter} onValueChange={setStatusFilter}>
                      <SelectTrigger className="w-full md:w-36 border-border bg-background">
                        <SelectValue placeholder="Aktivan" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="active">Samo aktivni</SelectItem>
                        <SelectItem value="all">Svi članovi</SelectItem>
                        <SelectItem value="expired">Neaktivan</SelectItem>
                        <SelectItem value="pending">Na čekanju</SelectItem>
                        <SelectItem value="do_not_contact">Ne kontaktirati</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Payment Filter */}
                  <div>
                    <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      PLAĆANJE
                    </label>
                    <Select value={paymentFilter} onValueChange={setPaymentFilter}>
                      <SelectTrigger className="w-full md:w-36 border-border bg-background">
                        <SelectValue placeholder="Sva plaćanja" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Sva plaćanja</SelectItem>
                        <SelectItem value="paid">Plaćeno</SelectItem>
                        <SelectItem value="overdue">Dug</SelectItem>
                        <SelectItem value="pending">Na čekanju</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Reminder Status Filter */}
                  <div>
                    <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      PODSJETNIK ČLANARINE
                    </label>
                    <Select
                      value={reminderFilter}
                      onValueChange={(v) => handleReminderFilterChange(v as any)}
                    >
                      <SelectTrigger className="w-full md:w-56 border-border bg-background">
                        <SelectValue placeholder="Svi podsjetnici" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Svi članovi</SelectItem>
                        <SelectItem value="unpaid_no_reminder">Nepodmireni — bez podsjetnika</SelectItem>
                        <SelectItem value="unpaid_first_sent">
                          Poslan 1. podsjetnik (bez uplate) ({firstRemindedUnpaidMembers.length})
                        </SelectItem>
                        <SelectItem value="unpaid_ready_second">
                          Spremni za 2. (≥ {cooldownDays} d.) ({readyForSecondReminderMembers.length})
                        </SelectItem>
                        <SelectItem value="unpaid_second_sent">Poslan 2. podsjetnik (bez uplate)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Access / Invitation Status Filter */}
                  <div>
                    <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      PRISTUP / POZIVNICA
                    </label>
                    <Select value={accessFilter} onValueChange={setAccessFilter}>
                      <SelectTrigger className="w-full md:w-44 border-border bg-background">
                        <SelectValue placeholder="Svi pristupi" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Svi pristupi</SelectItem>
                        <SelectItem value="not_invited">Nepozvani</SelectItem>
                        <SelectItem value="invited_pending">Pozvani (bez prijave)</SelectItem>
                        <SelectItem value="activated">Aktiviran pristup</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Membership Level */}
                  <div>
                    <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      RAZINA ČLANSTVA
                    </label>
                    <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setHonoraryFilter(!honoraryFilter)}
                          className={`rounded-full border transition-all px-4 py-2 text-xs font-bold ${
                            honoraryFilter 
                            ? "bg-primary text-white border-primary shadow-md shadow-primary/20" 
                            : "bg-secondary text-muted-foreground border-border hover:border-primary/50"
                          }`}
                        >
                          POČASNI ČLANOVI
                        </button>
                    </div>
                  </div>

                  {/* Active Functions Filter */}
                  <div>
                    <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      FUNKCIJE / DUŽNOSTI
                    </label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveFunctionsOnlyFilter(!activeFunctionsOnlyFilter)}
                        className={`rounded-full border transition-all px-4 py-2 text-xs font-bold flex items-center gap-1.5 ${
                          activeFunctionsOnlyFilter 
                          ? "bg-amber-600 text-white border-amber-600 shadow-md shadow-amber-600/20" 
                          : "bg-secondary text-muted-foreground border-border hover:border-amber-600/50"
                        }`}
                        title="Prikaži samo članove s trenutno aktivnom dužnosti u društvu"
                      >
                        <Award className="h-3.5 w-3.5" />
                        AKTIVNE DUŽNOSTI ({members.filter(m => getMemberActiveFunctions(m).length > 0).length})
                      </button>
                    </div>
                  </div>

                  {/* Page Size */}
                  <div>
                    <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      PRIKAZ PO STRANICI
                    </label>
                    <Select value={pageSize} onValueChange={(value) => setPageSize(value as '5' | '10' | '20' | '30' | 'all')}>
                      <SelectTrigger className="w-full md:w-36 border-border bg-background">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="5">5</SelectItem>
                        <SelectItem value="10">10</SelectItem>
                        <SelectItem value="20">20</SelectItem>
                        <SelectItem value="30">30</SelectItem>
                        <SelectItem value="all">Svi</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {memberActions.krivi_datumi && (
                    <div>
                      <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        KONTROLA DATUMA
                      </label>
                      <button
                        type="button"
                        onClick={() => setInvalidDateFilter(!invalidDateFilter)}
                        className={`rounded-full border transition-all px-4 py-2 text-xs font-bold flex items-center gap-1.5 ${
                          invalidDateFilter
                            ? "bg-red-600 text-white border-red-600 shadow-md shadow-red-600/20"
                            : invalidDateMembersCount > 0
                            ? "bg-amber-50 text-amber-900 border-amber-300 hover:border-amber-500"
                            : "bg-secondary text-muted-foreground border-border"
                        }`}
                        title="Prikaži samo članove koji imaju krivi ili nestandardni format datuma"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        KRIVI DATUMI ({invalidDateMembersCount})
                      </button>
                    </div>
                  )}
                  {memberActions.duplikati && (duplicateMemberIds.size > 0 || duplicateFilter) && (
                    <div>
                      <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        KONTROLA DUPLIKATA
                      </label>
                      <button
                        type="button"
                        onClick={() => setDuplicateFilter(!duplicateFilter)}
                        className={`rounded-full border transition-all px-4 py-2 text-xs font-bold flex items-center gap-1.5 ${
                          duplicateFilter
                            ? "bg-amber-600 text-white border-amber-600 shadow-md shadow-amber-600/20"
                            : "bg-amber-50 text-amber-900 border-amber-300 hover:border-amber-500"
                        }`}
                        title="Prikaži članove koji imaju isto ime/prezime, e-mail, OIB ili broj matice"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        DUPLIKATI ({duplicateMemberIds.size})
                      </button>
                    </div>
                  )}
                  {canAuditNumbering && numberingAudit.hasErrors && (
                    <div>
                      <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        KONTROLA MATICE
                      </label>
                      <button
                        type="button"
                        onClick={() => setNumberingAuditOpen(true)}
                        className="rounded-full border transition-all px-4 py-2 text-xs font-bold flex items-center gap-1.5 bg-red-50 text-red-900 border-red-300 hover:border-red-500 hover:bg-red-100"
                        title="Prikaži duplikate, članove bez broja i rupe u sljednosti rednih brojeva"
                      >
                        <Hash className="h-3.5 w-3.5" />
                        GREŠKE MATICE ({numberingAudit.totalIssuesCount})
                      </button>
                    </div>
                  )}
                  {(birthdayWindowIds.size > 0 || birthdayWindowFilter) && (
                    <div>
                      <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        ROĐENDANI (±2 DANA)
                      </label>
                      <button
                        type="button"
                        onClick={() => setBirthdayWindowFilter(!birthdayWindowFilter)}
                        className={`rounded-full border transition-all px-4 py-2 text-xs font-bold flex items-center gap-1.5 ${
                          birthdayWindowFilter
                            ? "bg-pink-600 text-white border-pink-600 shadow-md shadow-pink-600/20"
                            : "bg-pink-50 text-pink-900 border-pink-300 hover:border-pink-500"
                        }`}
                        title="Prikaži samo članove koji su imali, imaju danas ili će imati rođendan unutar ±2 dana"
                      >
                        <Cake className="h-3.5 w-3.5" />
                        ROĐENDANI ±2 DANA ({birthdayWindowIds.size})
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-slate-100/90 px-3.5 py-2 text-xs sm:text-sm font-semibold text-slate-700 shadow-2xs transition-all hover:bg-slate-200/80 hover:border-slate-400 hover:text-slate-900 shrink-0 self-start md:self-end min-h-[38px]"
                  onClick={() => { setInvalidDateFilter(false); setDuplicateFilter(false); setBirthdayWindowFilter(false); setReminderFilter('all'); clearFilters() }}
                >
                  <Filter className="h-3.5 w-3.5 text-slate-600" />
                  Očisti filtere
                </button>
              </div>

              {(reminderFilter === 'unpaid_first_sent' || reminderFilter === 'unpaid_ready_second') &&
                memberActions.obavijesti_za_placanje && (
                  <div className="rounded-xl border border-[#D97706]/50 bg-[#FEFCE8] px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="text-xs text-[#7C2D12]">
                      <strong>Filter aktiviran (DUG + neaktivni/ispisani):</strong>{" "}
                      Prikazano je <strong>{sortedMembers.length}</strong> nepodmirenih članova koji već imaju evidentiran podsjetnik bez uplate.
                      {reminderFilter === 'unpaid_first_sent' && readyForSecondReminderMembers.length < firstRemindedUnpaidMembers.length && (
                        <span className="ml-1 text-muted-foreground">
                          (Pravilo hlađenja: {cooldownDays} dana od zadnje obavijesti.)
                        </span>
                      )}
                    </div>
                    <Button
                      size="sm"
                      className="h-9 rounded-full px-4 bg-[#1E3A5F] hover:bg-[#1E3A5F]/90 text-white border border-[#D97706] font-semibold shrink-0"
                      disabled={sortedMembers.filter((m) => !m.doNotContact && Boolean(m.email && m.email.includes('@'))).length === 0}
                      onClick={() =>
                        setBulkPaymentDialogConfig({
                          open: true,
                          initialStage: 2,
                          initialDebtorFilter:
                            reminderFilter === 'unpaid_ready_second' ? 'ready_for_second' : 'first_sent',
                          customDebtors: sortedMembers.filter((m) => !m.doNotContact),
                        })
                      }
                    >
                      <Mail className="h-3.5 w-3.5 mr-1.5 text-[#D97706]" />
                      Pošalji 2. ljudski podsjetnik filtriranim ({sortedMembers.filter((m) => !m.doNotContact && Boolean(m.email && m.email.includes('@'))).length})
                    </Button>
                  </div>
                )}
            </div>

            {/* Members – mobilne kartice */}
            <div className="md:hidden space-y-3">
              {currentPageMembers.length > 0 && (
                <label className="flex items-center gap-3 px-1 text-sm text-muted-foreground">
                  <Checkbox checked={allSelected} onCheckedChange={handleSelectAll} />
                  Označi sve na stranici
                </label>
              )}
              {currentPageMembers.map((member) => (
                <div key={member.id} className={`relative rounded-xl border bg-card p-4 shadow-sm ${member.deceased ? 'border-border opacity-80' : member.doNotContact ? 'border-red-300 bg-red-50/40' : 'border-border'}`}>
                  {member.deceased && (
                    <div className="pointer-events-none absolute inset-0 rounded-xl bg-neutral-400/20" aria-hidden="true" />
                  )}
                  <div className="flex items-start gap-3">
                    <Checkbox
                      className="mt-1"
                      checked={selectedMemberIds.includes(member.id)}
                      onCheckedChange={(checked) => handleToggleSelect(member.id, checked)}
                    />
                    <Link href={`/members/${member.id}`} className="min-w-0 flex-1">
                      <p className="text-base font-bold leading-tight text-primary">{member.name}</p>
                      {member.doNotContact && (
                        <div className="mt-1 inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                          <Ban className="h-2.5 w-2.5 shrink-0" />
                          Na izričitu napomenu ne kontaktirati
                        </div>
                      )}
                      <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                        {(() => {
                          const activeFns = getMemberActiveFunctions(member);
                          const isHonorary = Boolean(member.honorary);
                          const isDeceased = Boolean(member.deceased);
                          const hasRoleBadge = activeFns.length > 0 || member.role === 'admin' || member.role === 'moderator';

                          return (
                            <>
                              {activeFns.map((fn, idx) => (
                                <Badge key={`fn-${idx}`} variant="outline" className="border-amber-300 bg-amber-50 text-amber-900 text-[10px] py-0 px-1.5 font-semibold">
                                  {fn.replace(/\s*\(\?-\?\)/g, '').trim()}
                                </Badge>
                              ))}
                              {member.role === 'admin' && (
                                <Badge variant="outline" className="border-purple-300 bg-purple-50 text-purple-900 text-[10px] py-0 px-1.5 font-semibold">
                                  Administrator
                                </Badge>
                              )}
                              {member.role === 'moderator' && (
                                <Badge variant="outline" className="border-indigo-300 bg-indigo-50 text-indigo-900 text-[10px] py-0 px-1.5 font-semibold">
                                  Moderator
                                </Badge>
                              )}
                              {!hasRoleBadge && (
                                <span className="text-xs text-muted-foreground">Član</span>
                              )}
                              {isHonorary && (
                                <span
                                  title="Počasni član"
                                  aria-label="Počasni član"
                                  className="inline-flex items-center justify-center rounded border border-amber-300 bg-amber-50/90 p-0.5 text-amber-600"
                                >
                                  <Medal className="h-3.5 w-3.5 shrink-0" />
                                </span>
                              )}
                              {isDeceased && (
                                <span
                                  title="Preminuo/la"
                                  className="inline-flex items-center justify-center rounded border border-neutral-400 bg-neutral-100 px-1.5 py-0 text-xs font-bold leading-tight text-black"
                                >
                                  ✝
                                </span>
                              )}
                            </>
                          );
                        })()}
                        {member.membershipNumber && (
                          <span className="text-xs text-muted-foreground">· Br. {member.membershipNumber}</span>
                        )}
                      </div>
                    </Link>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {(() => {
                        const missingMeta = getIncompleteProfileMeta(member)
                        if (!missingMeta) return null
                        return (
                          <button
                            type="button"
                            onClick={() => setSingleMissingDataMember(member)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-2 text-xs font-bold transition ${missingMeta.cls}`}
                            title={missingMeta.title}
                            aria-label="Zatraži dopunu podataka člana"
                          >
                            <FileText className="h-3.5 w-3.5 shrink-0" />
                            <span>{missingMeta.missingCount}</span>
                          </button>
                        )
                      })()}
                      {canSendMemberPaymentReminder(member) && (() => {
                        const showActiveReminder = shouldShowPaymentReminderInOverview(member)
                        return (
                        <button
                          type="button"
                          onClick={() => setPaymentReminderMember(member)}
                          className={`rounded-md border p-2.5 transition ${
                            showActiveReminder
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                              : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                          }`}
                          title={
                            showActiveReminder && member.lastPaymentReminderAt
                              ? `Podsjetnik za plaćanje poslan ${formatInvitationDateTime(member.lastPaymentReminderAt)} - Kliknite za pregled ili ponovno slanje`
                              : 'Pošalji podsjetnik za plaćanje članarine'
                          }
                          aria-label="Pošalji podsjetnik za plaćanje"
                        >
                          <Euro className="h-4 w-4" />
                        </button>
                        )
                      })()}
                      <Link href={`/members/${member.id}`} className="shrink-0 rounded-md border border-border bg-background p-2.5 text-muted-foreground" aria-label="Uredi člana">
                        <Pencil className="h-4 w-4" />
                      </Link>
                    </div>
                  </div>

                  <div className="mt-3 space-y-1.5 text-sm">
                    {member.doNotContact ? (
                      <>
                        {member.phone && (
                          <div className="flex items-center gap-2 text-muted-foreground line-through" title="Kontaktiranje zabranjeno na zahtjev člana">
                            <Phone className="h-4 w-4 shrink-0" />
                            <span className="truncate">{member.phone}</span>
                          </div>
                        )}
                        {member.email && (
                          <div className="flex items-center gap-2 text-muted-foreground line-through" title="Slanje e-mailova zabranjeno na zahtjev člana">
                            <Mail className="h-4 w-4 shrink-0" />
                            <span className="truncate">{member.email}</span>
                          </div>
                        )}
                        <p className="text-[11px] font-semibold text-red-700">
                          Na izričitu napomenu član je zatražio da ga se ne kontaktira.
                        </p>
                      </>
                    ) : (
                      <>
                        {member.phone && (
                          <a href={`tel:${member.phone}`} className="flex items-center gap-2 text-foreground">
                            <Phone className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="truncate">{member.phone}</span>
                          </a>
                        )}
                        {member.email && (
                          <a href={`mailto:${member.email}`} className="flex items-center gap-2 text-foreground">
                            <Mail className="h-4 w-4 shrink-0 text-muted-foreground" />
                            <span className="truncate">{member.email}</span>
                          </a>
                        )}
                      </>
                    )}
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                    <MembershipBadge member={member} />
                    <FinancialBadge member={member} />
                    {shouldShowPaymentReminderInOverview(member) && member.lastPaymentReminderAt && (() => {
                      const remSt = getMemberPaymentReminderState(member, cooldownDays)
                      return (
                        <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${
                          remSt.activeCycleCount >= 2
                            ? 'bg-orange-50 text-orange-800 border-orange-300'
                            : 'bg-amber-50 text-amber-800 border-amber-300'
                        }`}>
                          {remSt.activeCycleCount}. podsjetnik: {formatInvitationDateTime(member.lastPaymentReminderAt)}
                        </span>
                      )
                    })()}
                    <span className="ml-auto text-xs text-muted-foreground">
                      Zadnja uplata: <span className="font-medium text-foreground">{formatDate(member.datum_zadnje_uplate)}</span>
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Members Table */}
            <div className="mt-3 md:mt-0 rounded-xl border border-border bg-card overflow-hidden">
              <div className="hidden md:block overflow-x-auto w-full">
                <table className="w-full">
                <thead>
                  <tr className="border-b border-border">
                    <th className="w-12 p-4">
                      <Checkbox
                        checked={allSelected}
                        onCheckedChange={handleSelectAll}
                      />
                    </th>
                    <th 
                      className="p-4 text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-primary transition-colors"
                      onClick={() => requestSort('membershipNumber')}
                    >
                      <div className="flex items-center">
                        Br. prijavnice {getSortIcon('membershipNumber')}
                      </div>
                    </th>
                    <th 
                      className="p-4 text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-primary transition-colors"
                      onClick={() => requestSort('registryNumber')}
                    >
                      <div className="flex items-center">
                        Br. matice {getSortIcon('registryNumber')}
                      </div>
                    </th>
                    <th 
                      className="p-4 text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-primary transition-colors"
                      onClick={() => requestSort('name')}
                    >
                      <div className="flex items-center">
                        Ime i prezime {getSortIcon('name')}
                      </div>
                    </th>
                    <th 
                      className="p-4 text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-primary transition-colors"
                      onClick={() => requestSort('role')}
                    >
                      <div className="flex items-center">
                        Uloga {getSortIcon('role')}
                      </div>
                    </th>
                    <th 
                      className="p-4 text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-primary transition-colors"
                      onClick={() => requestSort('email')}
                    >
                      <div className="flex items-center">
                        Email {getSortIcon('email')}
                      </div>
                    </th>
                    <th 
                      className="p-4 text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-primary transition-colors"
                      onClick={() => requestSort('phone')}
                    >
                      <div className="flex items-center">
                        Telefon {getSortIcon('phone')}
                      </div>
                    </th>
                    <th 
                      className="p-4 text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-primary transition-colors"
                      onClick={() => requestSort('joinDate')}
                    >
                      <div className="flex items-center">
                        Datum upisa {getSortIcon('joinDate')}
                      </div>
                    </th>
                    <th className="p-4 text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      Status članstva
                    </th>
                    <th className="p-4 text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      Financije
                    </th>
                    <th 
                      className="p-4 text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-primary transition-colors"
                      onClick={() => requestSort('datum_zadnje_uplate')}
                    >
                      <div className="flex items-center">
                        Zadnja uplata {getSortIcon('datum_zadnje_uplate')}
                      </div>
                    </th>
                    <th className="w-12 p-4"></th>
                  </tr>
                </thead>
                <tbody>
                  {currentPageMembers.map((member) => (
                    <tr
                      key={member.id}
                      className={`border-b border-border last:border-0 transition-colors ${
                        member.deceased
                          ? 'bg-neutral-300/40 opacity-75 hover:bg-neutral-300/55'
                          : member.doNotContact
                          ? 'bg-red-50/45 hover:bg-red-50/75'
                          : 'hover:bg-secondary/30'
                      }`}
                    >
                      <td className="p-4">
                        <Checkbox
                          checked={selectedMemberIds.includes(member.id)}
                          onCheckedChange={(checked) => handleToggleSelect(member.id, checked)}
                        />
                      </td>
                      <td className="p-4 text-sm font-medium">
                        <div className="inline-flex items-center gap-1.5">
                          <span>{member.membershipNumber || '-'}</span>
                          {numberingAudit.issueMemberIds.has(member.id) && (
                            <span
                              className="inline-flex items-center text-red-600 cursor-help"
                              title={(numberingAudit.memberIssueLabels.get(member.id) || []).join(' • ')}
                            >
                              <AlertTriangle className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4 text-sm font-medium">
                        <div className="inline-flex items-center gap-1.5">
                          <span>{member.registryNumber || '-'}</span>
                          {numberingAudit.issueMemberIds.has(member.id) && (
                            <span
                              className="inline-flex items-center text-red-600 cursor-help"
                              title={(numberingAudit.memberIssueLabels.get(member.id) || []).join(' • ')}
                            >
                              <AlertTriangle className="h-3.5 w-3.5" />
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-4">
                        <Link href={`/members/${member.id}`} className="text-left text-primary underline-offset-2 hover:text-primary/80 hover:underline focus:outline-none focus:ring-2 focus:ring-primary/50">
                          <div>
                            <p className="font-bold text-primary text-sm">{member.name}</p>
                          </div>
                        </Link>
                        {member.doNotContact && (
                          <div
                            className="mt-1 inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800 cursor-help"
                            title={`Na izričitu napomenu član je zatražio da ga se ne kontaktira${member.doNotContactDate ? ` (${formatDateDMY(member.doNotContactDate, member.doNotContactDate)})` : ''}${member.doNotContactNote ? ` — ${member.doNotContactNote}` : ''}`}
                          >
                            <Ban className="h-2.5 w-2.5 shrink-0" />
                            Ne kontaktirati
                          </div>
                        )}
                      </td>
                      <td className="p-4 text-sm">
                        {(() => {
                          const activeFns = getMemberActiveFunctions(member);
                          const isHonorary = Boolean(member.honorary);
                          const isDeceased = Boolean(member.deceased);
                          const hasRoleBadge = activeFns.length > 0 || member.role === 'admin' || member.role === 'moderator';

                          return (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {activeFns.map((fn, idx) => {
                                const cleanFn = fn.replace(/\s*\(\?-\?\)/g, '').trim();
                                return (
                                  <Badge 
                                    key={`fn-${idx}`} 
                                    variant="outline" 
                                    className="border-amber-300 bg-amber-50/90 text-amber-900 font-semibold text-xs py-0.5 px-2 whitespace-normal text-left"
                                  >
                                    {cleanFn}
                                  </Badge>
                                );
                              })}
                              {member.role === 'admin' && (
                                <Badge variant="outline" className="border-purple-300 bg-purple-50 text-purple-900 font-semibold text-xs">
                                  Administrator
                                </Badge>
                              )}
                              {member.role === 'moderator' && (
                                <Badge variant="outline" className="border-indigo-300 bg-indigo-50 text-indigo-900 font-semibold text-xs">
                                  Moderator
                                </Badge>
                              )}
                              {!hasRoleBadge && (
                                <span className="text-muted-foreground font-medium text-xs">Član</span>
                              )}
                              {isHonorary && (
                                <span
                                  title="Počasni član"
                                  aria-label="Počasni član"
                                  className="inline-flex items-center justify-center rounded border border-amber-300 bg-amber-50/90 p-1 text-amber-600"
                                >
                                  <Medal className="h-4 w-4 shrink-0" />
                                </span>
                              )}
                              {isDeceased && (
                                <span
                                  title="Preminuo/la"
                                  className="inline-flex items-center justify-center rounded border border-neutral-400 bg-neutral-100 px-1.5 py-0.5 text-sm font-bold leading-none text-black"
                                >
                                  ✝
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="p-4 text-sm">
                        <div className={member.doNotContact ? 'font-medium text-muted-foreground line-through' : 'font-medium'}>
                          {member.email || '-'}
                        </div>
                        {member.doNotContact ? (
                          <div
                            className="text-[10px] text-red-700 font-semibold flex items-center gap-1 mt-0.5 cursor-help"
                            title={`Na izričitu napomenu član je zatražio da ga se ne kontaktira${member.doNotContactDate ? ` (${formatDateDMY(member.doNotContactDate, member.doNotContactDate)})` : ''}`}
                          >
                            <Ban className="h-2.5 w-2.5 shrink-0" />
                            Na izričitu napomenu ne kontaktirati
                          </div>
                        ) : member.invitationSent ? (
                          <div 
                            className="text-[10px] text-blue-700 font-semibold flex items-center gap-1 mt-0.5 cursor-help" 
                            title={`Pozivnica poslana: ${member.invitationSentAt ? formatInvitationDateTime(member.invitationSentAt) : 'Evidentirano'}`}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                            Pozivnica: {member.invitationSentAt ? formatInvitationDateTime(member.invitationSentAt) : 'Poslana'}
                          </div>
                        ) : (
                          <div className="text-[10px] text-muted-foreground/70 italic mt-0.5">
                            Pozivnica nije poslana
                          </div>
                        )}
                      </td>
                      <td className={`p-4 text-sm ${member.doNotContact ? 'text-muted-foreground line-through' : ''}`}>{member.phone || '-'}</td>
                      <td className="p-4 text-sm">
                        <div>{formatDate(member.joinDate)}</div>
                        {memberActions.krivi_datumi && (() => {
                          const check = inspectMemberDate(member.joinDate)
                          const otherDateIssues = getMemberDateIssues(member).filter(
                            (i) => i.field === 'birthDate' || i.field === 'expulsionDate' || i.field === 'deathDate'
                          )
                          return (
                            <>
                              {(check.status === 'invalid' || check.status === 'convertible') && (
                                <div className="mt-1 flex flex-wrap items-center gap-1">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                      check.status === 'invalid'
                                        ? 'bg-red-100 text-red-800'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                    title={`${check.reason || 'Krivi format'} (izvorno: "${check.raw}")`}
                                  >
                                    <AlertTriangle className="h-2.5 w-2.5" />
                                    Krivi format
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => updateMember(member.id, { joinDate: '2007-01-01' })}
                                    className="inline-flex items-center rounded border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors"
                                    title="Ispravi datum upisa ovog člana na 01/01/2007"
                                  >
                                    Upiši 01/01/2007
                                  </button>
                                </div>
                              )}
                              {otherDateIssues.length > 0 && (
                                <div className="mt-1 flex flex-wrap items-center gap-1">
                                  {otherDateIssues.map((iss, idx) => (
                                    <span
                                      key={`${iss.field}-${idx}`}
                                      className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                        iss.status === 'invalid'
                                          ? 'bg-red-100 text-red-800'
                                          : 'bg-amber-100 text-amber-800'
                                      }`}
                                      title={`${iss.label}: ${iss.reason} (izvorno: "${iss.raw}")`}
                                    >
                                      <AlertTriangle className="h-2.5 w-2.5" />
                                      Krivi format: {iss.label}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </>
                          )
                        })()}
                      </td>
                      <td className="p-4">
                        <MembershipBadge member={member} />
                      </td>
                      <td className="p-4">
                        <FinancialBadge member={member} />
                        {shouldShowPaymentReminderInOverview(member) && member.lastPaymentReminderAt && (() => {
                          const remSt = getMemberPaymentReminderState(member, cooldownDays)
                          return (
                            <div
                              className={`text-[10px] font-semibold flex items-center gap-1 mt-1 cursor-help whitespace-nowrap ${
                                remSt.activeCycleCount >= 2 ? 'text-orange-700' : 'text-amber-700'
                              }`}
                              title={`${remSt.activeCycleCount}. podsjetnik za članarinu poslan: ${formatInvitationDateTime(member.lastPaymentReminderAt)}`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  remSt.activeCycleCount >= 2 ? 'bg-orange-600' : 'bg-amber-600'
                                }`}
                              />
                              {remSt.activeCycleCount}. podsjetnik: {formatInvitationDateTime(member.lastPaymentReminderAt)}
                            </div>
                          )
                        })()}
                        {member.lastBirthdayEmailAt && (
                          <div
                            className="text-[10px] text-pink-700 font-semibold flex items-center gap-1 mt-1 cursor-help whitespace-nowrap"
                            title={`Rođendanska čestitka poslana: ${formatInvitationDateTime(member.lastBirthdayEmailAt)}`}
                          >
                            <Cake className="h-2.5 w-2.5 text-pink-600" />
                            Čestitka: {formatInvitationDateTime(member.lastBirthdayEmailAt)}
                          </div>
                        )}
                        {member.dataFormSubmittedAt ? (
                          <div
                            className="text-[10px] text-emerald-700 font-semibold flex items-center gap-1 mt-1 cursor-help whitespace-nowrap"
                            title={`Član je popunio i predao obrazac: ${formatInvitationDateTime(member.dataFormSubmittedAt)}`}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                            Predao podatke: {formatInvitationDateTime(member.dataFormSubmittedAt)}
                          </div>
                        ) : member.dataFormViewedAt ? (
                          <div
                            className="text-[10px] text-blue-700 font-semibold flex items-center gap-1 mt-1 cursor-help whitespace-nowrap"
                            title={`Član je pogledao obrazac za dopunu: ${formatInvitationDateTime(member.dataFormViewedAt)}`}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
                            Pogledao formu: {formatInvitationDateTime(member.dataFormViewedAt)}
                          </div>
                        ) : member.lastMissingDataEmailAt ? (
                          <div
                            className="text-[10px] text-slate-600 font-medium flex items-center gap-1 mt-1 cursor-help whitespace-nowrap"
                            title={`Poslana zamolba za dopunu podataka: ${formatInvitationDateTime(member.lastMissingDataEmailAt)}`}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-slate-500" />
                            Dopuna poslana: {formatInvitationDateTime(member.lastMissingDataEmailAt)}
                          </div>
                        ) : null}
                      </td>
                      <td className="p-4 text-sm whitespace-nowrap">
                        <div>{formatDate(member.datum_zadnje_uplate)}</div>
                        {memberActions.krivi_datumi && (() => {
                          const paymentIssues = getMemberDateIssues(member).filter((i) => i.field === 'payment')
                          if (paymentIssues.length > 0) {
                            return (
                              <div
                                className="mt-1 inline-flex items-center gap-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-800"
                                title={paymentIssues.map((i) => `${i.raw}: ${i.reason}`).join('; ')}
                              >
                                <AlertTriangle className="h-2.5 w-2.5" />
                                Krivi datum uplate
                              </div>
                            )
                          }
                          return null
                        })()}
                      </td>
                      <td className="p-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {member.doNotContact && (
                            <span
                              className="inline-flex items-center justify-center rounded-md border border-red-300 bg-red-100 p-2 text-red-700 cursor-help"
                              title="Na izričitu napomenu član je zatražio da ga se ne kontaktira — slanje e-mailova i podsjetnika je onemogućeno"
                              aria-label="Zabrana kontakta"
                            >
                              <Ban className="h-4 w-4" />
                            </span>
                          )}
                          {memberActions.rodjendanske_cestitke && member.email && !member.deceased && !member.doNotContact && getUpcomingBirthdayDiff(member.birthDate) !== null && (
                            <button
                              type="button"
                              onClick={() => setBirthdayMember(member)}
                              className={`inline-flex items-center justify-center rounded-md border p-2 transition ${
                                member.lastBirthdayEmailAt && new Date(member.lastBirthdayEmailAt).getFullYear() === new Date().getFullYear()
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'border-pink-200 bg-pink-50 text-pink-700 hover:bg-pink-100'
                              }`}
                              title={
                                member.lastBirthdayEmailAt
                                  ? `Rođendanska čestitka poslana ${formatInvitationDateTime(member.lastBirthdayEmailAt)} - Kliknite za pregled ili ponovno slanje`
                                  : 'Pošalji rođendansku čestitku (pregled predloška)'
                              }
                            >
                              <Cake className="h-4 w-4" />
                            </button>
                          )}
                          {(() => {
                            const missingMeta = getIncompleteProfileMeta(member)
                            if (!missingMeta) return null
                            return (
                              <button
                                type="button"
                                onClick={() => setSingleMissingDataMember(member)}
                                className={`inline-flex items-center justify-center gap-1 rounded-md border px-2 py-2 text-xs font-bold transition ${missingMeta.cls}`}
                                title={missingMeta.title}
                                aria-label="Zatraži dopunu podataka člana"
                              >
                                <FileText className="h-3.5 w-3.5 shrink-0" />
                                <span>{missingMeta.missingCount}</span>
                              </button>
                            )
                          })()}
                          {canSendMemberPaymentReminder(member) && (() => {
                            const showActiveReminder = shouldShowPaymentReminderInOverview(member)
                            return (
                            <button
                              type="button"
                              onClick={() => setPaymentReminderMember(member)}
                              className={`inline-flex items-center justify-center rounded-md border p-2 transition ${
                                showActiveReminder
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                  : 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                              }`}
                              title={
                                showActiveReminder && member.lastPaymentReminderAt
                                  ? `Podsjetnik za plaćanje poslan ${formatInvitationDateTime(member.lastPaymentReminderAt)} - Kliknite za pregled ili ponovno slanje`
                                  : 'Pošalji podsjetnik za plaćanje članarine'
                              }
                              aria-label="Pošalji podsjetnik za plaćanje"
                            >
                              <Euro className="h-4 w-4" />
                            </button>
                            )
                          })()}
                          <Link href={`/members/${member.id}`} className="inline-block rounded-md border border-border bg-background p-2 text-muted-foreground transition hover:bg-secondary/70 hover:text-foreground" title="Uredi člana">
                            <Pencil className="h-4 w-4" />
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              {deleteNotice && (
                <div className="border-t border-border px-4 py-3 text-sm text-muted-foreground">
                  {deleteNotice}
                </div>
              )}

              {showBulkDeleteConfirm && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4 py-6">
                  <div className="w-full max-w-md rounded-[1.5rem] border border-red-200 bg-white p-6 shadow-xl">
                    <h3 className="text-xl font-semibold text-red-700">Potvrdi brisanje</h3>
                    <p className="mt-2 text-sm text-muted-foreground">
                      Jeste li sigurni da želite obrisati {selectedMemberIds.length} označenih članova? Obrisani članovi bit će premješteni u Smeće gdje ih administrator može vratiti.
                    </p>
                    <div className="mt-6 flex justify-end gap-3">
                      <Button variant="outline" onClick={cancelDeleteSelected}>
                        Odustani
                      </Button>
                      <Button className="bg-red-600 text-white hover:bg-red-700" onClick={confirmDeleteSelected}>
                        Potvrdi
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              {/* Pagination */}
              <div className="flex flex-col gap-3 border-t border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-muted-foreground">
                  Prikazano <span className="font-medium text-foreground">{currentPageMembers.length > 0 ? `${currentPageStart + 1}-${currentPageStart + currentPageMembers.length}` : '0-0'}</span> od{" "}
                  <span className="font-medium text-foreground">{filteredMembers.length}</span> članova
                </p>
                <div className="flex items-center gap-3">
                  <span className="text-sm text-muted-foreground">
                    Stranica <span className="font-medium text-foreground">{currentPage}</span> od <span className="font-medium text-foreground">{totalPages}</span>
                  </span>
                  <button
                    className="rounded p-2 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                    onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
                    disabled={currentPage <= 1}
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    className="rounded p-2 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-50"
                    onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
                    disabled={currentPage >= totalPages}
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </div>
          </>
        ) : (
          <div className="space-y-8">
            {/* Trenutna postava odbora */}
            <div className="rounded-xl border border-border bg-card overflow-hidden">
              <div className="border-b border-border bg-muted/30 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="font-serif text-xl font-bold">Trenutna postava odbora</h3>
                  <p className="text-sm text-muted-foreground">Aktivne funkcije dodijeljene članovima</p>
                </div>
                {canSendBoardAnnouncement && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setBoardAnnouncementInitialTab("edit")
                      setBoardAnnouncementOpen(true)
                    }}
                    className="gap-2 border-[#D97706] bg-[#FEFCE8] text-[#1E3A5F] hover:bg-amber-100/80 font-semibold self-start sm:self-auto"
                  >
                    <Mail className="h-4 w-4 text-[#D97706]" />
                    Pošalji obavijest tijelima
                  </Button>
                )}
              </div>
              <div className="overflow-x-auto w-full">
                <table className="w-full">
                  <thead>
                  <tr className="border-b border-border bg-muted/10">
                    <th className="p-4 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Funkcija</th>
                    <th className="p-4 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Osoba / Član</th>
                    <th className="p-4 text-left text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Mandat od</th>
                  </tr>
                </thead>
                <tbody>
                  {(settings.availableFunctions || []).map(fnName => {
                    const currentHolders = members.filter(m => 
                      m.role !== 'admin' && (m.functions || []).some(f => f.functionName === fnName && isMandateActive(f.toYear))
                    )
                    
                    if (currentHolders.length === 0) {
                      return (
                        <tr key={fnName} className="border-b border-border last:border-0 opacity-60">
                          <td className="p-4 text-sm font-semibold">{fnName}</td>
                          <td className="p-4 text-sm text-muted-foreground italic">Nije dodijeljeno</td>
                          <td className="p-4 text-sm text-muted-foreground">-</td>
                        </tr>
                      )
                    }

                    return currentHolders.map((holder, idx) => {
                      const assignment = holder.functions?.find(f => f.functionName === fnName)
                      return (
                        <tr key={`${fnName}-${holder.id}`} className="border-b border-border last:border-0 hover:bg-secondary/20">
                          <td className="p-4 text-sm font-semibold">{idx === 0 ? fnName : ""}</td>
                          <td className="p-4">
                            <Link href={`/members/${holder.id}`} className="hover:underline">
                              <span className="text-sm font-bold text-primary">{holder.name}</span>
                            </Link>
                            {(holder.email || holder.phone) && (
                              <div className="mt-1.5 flex flex-col gap-1">
                                {holder.email && (
                                  <span className="flex items-center text-xs text-muted-foreground">
                                    <Mail className="mr-1.5 h-3 w-3 opacity-70" />
                                    {holder.email}
                                  </span>
                                )}
                                {holder.phone && (
                                  <span className="flex items-center text-xs text-muted-foreground">
                                    <Phone className="mr-1.5 h-3 w-3 opacity-70" />
                                    {holder.phone}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="p-4 text-sm">{assignment?.fromYear || "-"}</td>
                        </tr>
                      )
                    })
                  })}
                </tbody>
              </table>
              </div>
            </div>

            {/* Povijest poslanih obavijesti tijelima društva */}
            {canViewBoardHistory && (
              <div className="rounded-xl border border-border bg-card overflow-hidden">
                <div className="border-b border-border bg-muted/30 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-serif text-xl font-bold flex items-center gap-2">
                      <History className="h-5 w-5 text-[#CEA369]" />
                      Povijest poslanih obavijesti tijelima društva
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      Evidencija svih poslanih poruka: tko je poslao, kada, kome je poslano i puni sadržaj obavijesti
                    </p>
                  </div>
                  {canSendBoardAnnouncement && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setBoardAnnouncementInitialTab("edit")
                        setBoardAnnouncementOpen(true)
                      }}
                      className="gap-2 border-[#D97706] bg-[#FEFCE8] text-[#1E3A5F] hover:bg-amber-100/80 font-semibold self-start sm:self-auto"
                    >
                      <Mail className="h-4 w-4 text-[#D97706]" />
                      Nova obavijest tijelima
                    </Button>
                  )}
                </div>
                <div className="p-5">
                  <BoardAnnouncementsHistoryList
                    items={boardHistory}
                    loading={boardHistoryLoading}
                    error={boardHistoryError}
                    onRefresh={loadBoardHistory}
                    settings={settings}
                  />
                </div>
              </div>
            )}

            {/* Povijest funkcija */}
            <div className="rounded-xl border border-border bg-card overflow-hidden">
               <div className="border-b border-border bg-muted/30 px-6 py-4">
                <h3 className="font-serif text-xl font-bold">Povijest obnašanja funkcija</h3>
                <p className="text-sm text-muted-foreground">Pregled svih mandata kroz povijest društva</p>
              </div>
              <div className="p-4">
                <div className="relative border-l-2 border-primary/20 ml-4 pl-8 space-y-8 py-4">
                  {members
                    .filter(m => m.role !== 'admin')
                    .flatMap(m => (m.functions || []).map(f => ({ ...f, memberName: m.name, memberId: m.id, avatar: m.avatar, initials: m.initials })))
                    .sort((a, b) => parseDateOrYearToTimestamp(b.fromYear) - parseDateOrYearToTimestamp(a.fromYear))
                    .map((item, idx) => (
                      <div key={idx} className="relative">
                        <div className="absolute -left-[41px] top-1.5 h-4 w-4 rounded-full border-2 border-primary bg-background shadow-sm" />
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-border bg-background p-4 shadow-sm hover:shadow-md transition-shadow">
                          <div>
                            <p className="text-xs font-bold text-primary uppercase tracking-wider">
                              {formatMandatePeriod(item.fromYear, item.toYear)}
                            </p>
                            <h4 className="text-lg font-bold mt-1">{item.functionName}</h4>
                          </div>
                          <Link href={`/members/${item.memberId}`} className="flex items-center gap-3 bg-secondary/50 px-4 py-2 rounded-lg hover:bg-secondary transition-colors">
                            <span className="font-bold text-sm text-primary">{item.memberName}</span>
                          </Link>
                        </div>
                      </div>
                    ))}
                  {members.filter(m => m.role !== 'admin').every(m => (m.functions || []).length === 0) && (
                    <div className="text-center py-12 text-muted-foreground">
                      Nema zabilježene povijesti funkcija.
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Modal za pojedinačno slanje zahtjeva za dopunu podataka */}
      {(memberActions.zatrazi_dopunu || memberActions.dopuna_podataka) && (
        <MissingDataEmailDialog
          open={!!singleMissingDataMember}
          onOpenChange={(open) => !open && setSingleMissingDataMember(null)}
          initialMemberIds={singleMissingDataIds}
        />
      )}

      {/* Modal za pregled, odobrenje i slanje rođendanske čestitke */}
      <BirthdayEmailDialog
        member={birthdayMember}
        open={!!birthdayMember}
        onOpenChange={(open) => !open && setBirthdayMember(null)}
      />

      {/* Modal za pregled i slanje pojedinačnog podsjetnika za plaćanje */}
      {memberActions.obavijesti_za_placanje && (
        <PaymentReminderDialog
          open={!!paymentReminderMember}
          onOpenChange={(open) => !open && setPaymentReminderMember(null)}
          mode="single"
          member={paymentReminderMember}
        />
      )}

      {/* Modal za pregled i slanje skupnih obavijesti o plaćanju */}
      {memberActions.obavijesti_za_placanje && (
        <PaymentReminderDialog
          open={bulkPaymentDialogConfig.open}
          onOpenChange={(open) => setBulkPaymentDialogConfig((prev) => ({ ...prev, open }))}
          mode="bulk"
          initialStage={bulkPaymentDialogConfig.initialStage}
          initialDebtorFilter={bulkPaymentDialogConfig.initialDebtorFilter}
          debtorsList={bulkPaymentDialogConfig.customDebtors ?? allUnpaidReminderTargets}
        />
      )}

      {/* Alat za čišćenje datuma i uplata */}
      {memberActions.ciscenje_datuma_uplata && (
        <AdminMembersCleanupDialog
          open={cleanupDialogOpen}
          onOpenChange={setCleanupDialogOpen}
          selectedMemberIds={selectedMemberIds}
        />
      )}

      {/* Kontrola unificiranih rednih brojeva i brojeva matice */}
      {canAuditNumbering && (
        <MemberNumberingAuditDialog
          open={numberingAuditOpen}
          onOpenChange={setNumberingAuditOpen}
          audit={numberingAudit}
        />
      )}

      {/* Alat za skupno slanje pozivnica */}
      {memberActions.posalji_pozivnicu && (
        <BulkInvitationDialog
          open={bulkInvitationDialogOpen}
          onOpenChange={setBulkInvitationDialogOpen}
          initialMemberIds={selectedMemberIds.filter(id => {
            const m = members.find(x => x.id === id)
            return Boolean(m && !m.doNotContact && !m.deceased)
          })}
        />
      )}

      {/* Alat za slanje dopune podataka */}
      {memberActions.dopuna_podataka && (
        <MissingDataEmailDialog
          open={missingDataDialogOpen}
          onOpenChange={setMissingDataDialogOpen}
          initialMemberIds={selectedMemberIds.filter(id => {
            const m = members.find(x => x.id === id)
            return Boolean(m && !m.doNotContact && !m.deceased)
          })}
        />
      )}

      {/* Obavijest e-mailom članovima trenutnog sastava tijela društva */}
      {(canSendBoardAnnouncement || canViewBoardHistory) && (
        <BoardAnnouncementDialog
          open={boardAnnouncementOpen}
          onOpenChange={setBoardAnnouncementOpen}
          initialTab={boardAnnouncementInitialTab}
          onSent={loadBoardHistory}
        />
      )}

    </main>
  )
}
