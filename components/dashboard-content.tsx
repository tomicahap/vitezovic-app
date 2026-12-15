"use client"

import React, { useMemo, useState, useEffect } from "react"
import Link from "next/link"
import dynamic from "next/dynamic"
import { 
  Search, User, Settings, Lock, Users, FolderKanban, FileText, UserPlus, 
  Upload, ChevronLeft, ChevronRight, FileDown, TrendingUp, AlertCircle, 
  UserX, CheckCircle, Calendar, Clock, MapPin, Video, BookOpen, 
  Link as LinkIcon, Sparkles, X, ShieldAlert, Award, Euro, MessageSquare, 
  Activity, Check, Edit2, AlertTriangle, CheckSquare, FileSearch,
  HeartHandshake, Heart, Mic, Mail, Send, Cake, History, UserCheck, CalendarClock, StickyNote
} from "lucide-react"
import { cn } from "@/lib/utils"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar"
import { formatDateShort, formatDateDMY, formatDateTimeDMY, getMemberActiveFunctions } from "@/lib/utils"
import {
  formatPlannedMonthLabel,
  formatPlannedMonthShort,
  getAnnouncementUrgency,
  getLecturePlannedMonth,
  isLectureAnnouncement,
} from "@/lib/lecture-schedule"
import { inspectMemberDate } from "@/lib/date-validation"
import { AddMemberDialog } from "@/components/add-member-dialog"
import { BirthdayEmailDialog } from "@/components/birthday-email-dialog"
import {
  BoardAnnouncementDialog,
  canUserSendBoardAnnouncement,
  canUserViewBoardAnnouncementHistory,
} from "@/components/board-announcement-dialog"
import { Member, useMembers } from "@/contexts/members-context"
import { useMeetings } from "@/contexts/meetings-context"
import { useLectures } from "@/contexts/lectures-context"
import { useAuth } from "@/contexts/auth-context"
import { useSettings } from "@/contexts/settings-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import { DesktopHeaderNav, HeaderUserLogout } from "@/components/desktop-header-nav"
import { BirthdayIndicatorButton } from "@/components/birthday-indicator-button"
import { PendingMembersIndicator } from "@/components/pending-members-indicator"
import { DashboardHealthGuardian } from "@/components/dashboard-health-guardian"
import {
  getUserAccessRights,
  getInquiryPermissions,
  getMemberActionPermissions,
  canAccessFinancesModule,
  getPhysicalLibraryPermissions,
  getDigitalLibraryPermissions,
} from "@/lib/inquiry-permissions"
import { fetchPendingPollsForMember } from "@/lib/polls-client"
import { confirmAction } from "@/components/ui/confirm-dialog"
import { DashboardFeedbackWidget } from "@/components/inquiry-feedback-stats"

const DashboardMembersAnalytics = dynamic(
  () => import("@/components/dashboard-members-chart").then((m) => m.DashboardMembersAnalytics),
  {
    ssr: false,
    loading: () => (
      <div className="rounded-3xl border border-border bg-white p-5 md:p-6 shadow-sm">
        <div className="h-[320px] w-full flex items-center justify-center bg-muted/10 rounded-xl">
          <p className="text-xs text-muted-foreground">Učitavanje analitike društva...</p>
        </div>
      </div>
    ),
  }
)


function safeFormatDate(val?: string | Date | null, _options?: Intl.DateTimeFormatOptions): string {
  if (!val) return ""
  return formatDateDMY(val, "")
}

function safeFormatTime(val?: string | Date | null): string {
  if (!val) return ""
  try {
    const d = val instanceof Date ? val : new Date(val)
    if (isNaN(d.getTime())) return String(val)
    return d.toLocaleTimeString('hr-HR', { hour: '2-digit', minute: '2-digit' })
  } catch {
    return String(val || "")
  }
}

export function DashboardContent() {
  const { members } = useMembers()
  const { meetings } = useMeetings()
  const { lectures } = useLectures()
  const { user } = useAuth()
  const { settings, setBoardNotice } = useSettings()
  const { logs } = useActivityLog()

  const [mounted, setMounted] = useState(false)
  const [summaryData, setSummaryData] = useState<any>(null)
  const [showSummaryModal, setShowSummaryModal] = useState(false)
  const [pendingPolls, setPendingPolls] = useState<any[]>([])

  // Donation campaign stats (visible to all members on dashboard)
  const [donationStats, setDonationStats] = useState<{
    totalLeads: number
    sentCount: number
    donorCount: number
    totalDonatedEur: number
    targetEur: number
    targetPurpose: string
  }>({
    totalLeads: 0,
    sentCount: 0,
    donorCount: 0,
    totalDonatedEur: 0,
    targetEur: 5000,
    targetPurpose: 'Specijalizirani knjižni skener i oprema za digitalizaciju arhivske građe'
  })

  // Board Noticeboard editing state
  const [isEditingNotice, setIsEditingNotice] = useState(false)
  const [noticeDraft, setNoticeDraft] = useState("")
  const [isSavingNotice, setIsSavingNotice] = useState(false)
  const [birthdayMember, setBirthdayMember] = useState<Member | null>(null)
  const [boardAnnouncementOpen, setBoardAnnouncementOpen] = useState(false)
  const [boardAnnouncementInitialText, setBoardAnnouncementInitialText] = useState("")
  const [boardAnnouncementInitialTab, setBoardAnnouncementInitialTab] = useState<"edit" | "history">("edit")

  const canSendBoardAnnouncement = useMemo(
    () => canUserSendBoardAnnouncement(user, members),
    [user, members]
  )
  const canViewBoardHistory = useMemo(
    () => canUserViewBoardAnnouncementHistory(user, members),
    [user, members]
  )

  const upcomingBirthdays = useMemo(() => {
    const now = new Date()
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const list: Array<{
      id: number
      name: string
      diffDays: number
      dateLabel: string
      member: Member
    }> = []

    for (const m of members) {
      if (!m || m.deceased || m.expelled || !m.birthDate) continue
      const inspected = inspectMemberDate(m.birthDate)
      if (!inspected.isoDate) continue
      const parts = inspected.isoDate.split('-').map(Number)
      if (parts.length !== 3) continue
      const [, month, day] = parts
      if (!month || !day) continue

      let nextBday = new Date(today.getFullYear(), month - 1, day)
      if (nextBday.getTime() < today.getTime()) {
        nextBday = new Date(today.getFullYear() + 1, month - 1, day)
      }
      const diffDays = Math.round((nextBday.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
      if (diffDays >= 0 && diffDays <= 15) {
        list.push({
          id: m.id,
          name: m.name,
          diffDays,
          dateLabel: `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`,
          member: m,
        })
      }
    }

    return list.sort((a, b) => a.diffDays - b.diffDays || a.name.localeCompare(b.name, 'hr'))
  }, [members])

  const ar = useMemo(() => getUserAccessRights(user), [user])
  const isAdmin = user?.role === "admin"
  const isMod = user?.role === "moderator"
  const canEditNotice = isAdmin || isMod
  const canViewMembers = isAdmin || isMod || Boolean(ar.members?.view || ar.members?.edit)
  const canViewFunctionsExplicit = isAdmin || isMod || Boolean(ar.functions?.view === true || ar.functions?.edit === true)
  const canViewFinances = canAccessFinancesModule(user)
  const canViewMeetings = isAdmin || isMod || Boolean(ar.meetings?.view || ar.meetings?.edit || ar.polls?.view || ar.polls?.edit)
  const canViewLectures = isAdmin || isMod || Boolean(ar.lectures?.view || ar.lectures?.edit)
  const canViewProjects = isAdmin || isMod || Boolean(ar.projects?.view || ar.projects?.edit)
  const canViewResearch = isAdmin || isMod || getInquiryPermissions(user).canViewAny
  const canViewLibrary = getPhysicalLibraryPermissions(user).view
  const canViewDigitalLibrary = getDigitalLibraryPermissions(user).view
  const canViewGmail = isAdmin || isMod || Boolean(ar.gmail?.view || ar.gmail?.edit)
  const canViewLogs = isAdmin || Boolean(ar.logs?.view || ar.logs?.edit)
  const canViewDonations = isAdmin
  const canViewNoticeboard = isAdmin || isMod || canViewMembers || canViewFunctionsExplicit || canViewMeetings

  useEffect(() => {
    setMounted(true)
    if (settings.boardNotice) {
      setNoticeDraft(settings.boardNotice)
    }
  }, [settings.boardNotice])

  // Fetch donation stats for dashboard (public for all authenticated members)
  useEffect(() => {
    if (mounted) {
      fetch('/api/donations/stats')
        .then(res => res.json())
        .then(data => {
          if (data && typeof data.totalDonatedEur === 'number') {
            setDonationStats(data)
          }
        })
        .catch(() => {})
    }
  }, [mounted])

  // Check pending polls for the user (shares cache / in-flight request with VotingOverlay)
  useEffect(() => {
    if (!user) return
    let cancelled = false
    fetchPendingPollsForMember(user.id)
      .then((data) => {
        if (!cancelled && Array.isArray(data)) {
          setPendingPolls(data)
        }
      })
      .catch(err => console.error("Failed to fetch pending polls:", err))
    return () => {
      cancelled = true
    }
  }, [user])

  // Fetch summary of what's new (lokalni SQLite sažetak odmah, Gmail asinkrono)
  const fetchSummary = (forceModal = false) => {
    if (!user) return
    const sessionKey = `shown_login_summary_${user.id}`

    fetch(`/api/dashboard/summary?userId=${user.id}&includeGmail=0&_t=${Date.now()}`, { cache: 'no-store' })
      .then(res => res.json())
      .then(data => {
        setSummaryData(data)
        if (forceModal) {
          setShowSummaryModal(true)
        } else {
          const hasNew = (data.totalNew && data.totalNew > 0) || (
            (isAdmin && (data.pendingApplicationsCount || 0) > 0) ||
            (data.newMembers || 0) > 0 ||
            (data.newMeetings || 0) > 0 ||
            (data.newLectures || 0) > 0 ||
            (data.newPaymentsCount || 0) > 0 ||
            (data.newVotesCount || 0) > 0 ||
            (data.newInquiriesCount || 0) > 0 ||
            (data.newVideos || 0) > 0 ||
            (data.newBooks || 0) > 0 ||
            (data.newProjects || 0) > 0
          )
          const alreadyDismissedThisTab = sessionStorage.getItem(sessionKey)
          if (hasNew && !alreadyDismissedThisTab) {
            setShowSummaryModal(true)
          }
        }
      })
      .catch(err => console.error('Failed to fetch dashboard summary:', err))

    fetch(`/api/dashboard/summary?userId=${user.id}&gmailOnly=1${forceModal ? '&refresh=1' : ''}&_t=${Date.now()}`, { cache: 'no-store' })
      .then(res => (res.ok ? res.json() : null))
      .then(gmail => {
        if (!gmail) return
        setSummaryData((prev: any) => {
          const base = prev || {}
          const nextSent = (base.sentEmailsLogsCount || 0) + (gmail.sentEmailsCount || 0)
          const nextUnanswered = (base.pendingInquiriesCount || 0) + (gmail.unreadEmailsCount || 0)
          const localTotal = base.localTotalNew ?? base.totalNew ?? 0
          return {
            ...base,
            ...gmail,
            gmailPending: false,
            sentEmailsCount: nextSent,
            unansweredEmailsCount: nextUnanswered,
            totalNew: localTotal + (gmail.newEmailsCount || 0) + (gmail.sentEmailsCount || 0),
          }
        })
        if (!forceModal) {
          const hasGmailActivity =
            (gmail.newEmailsCount || 0) > 0 ||
            (gmail.sentEmailsCount || 0) > 0 ||
            (gmail.unreadEmailsCount || 0) > 0 ||
            Boolean(gmail.gmailConnected)
          const alreadyDismissedThisTab = sessionStorage.getItem(sessionKey)
          if (hasGmailActivity && !alreadyDismissedThisTab) {
            setShowSummaryModal(true)
          }
        }
      })
      .catch(() => {})
  }

  useEffect(() => {
    if (mounted && user) {
      fetchSummary(false)
    }
  }, [mounted, user])

  const handleAcknowledgeSummary = () => {
    setShowSummaryModal(false)
    if (user) {
      try {
        sessionStorage.setItem(`shown_login_summary_${user.id}`, 'true')
      } catch {}
      fetch('/api/dashboard/summary/acknowledge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id })
      }).catch((e) => console.error('Failed to acknowledge summary:', e))
      setSummaryData((prev: any) => prev ? {
        ...prev,
        totalNew: 0,
        newMembers: 0,
        newMeetings: 0,
        newLectures: 0,
        newPaymentsCount: 0,
        newVotesCount: 0,
        newInquiriesCount: 0,
        newVideos: 0,
        newBooks: 0,
        newProjects: 0
      } : prev)
    }
  }

  const handleCloseSummary = () => {
    handleAcknowledgeSummary()
  }

  const handleSaveNotice = async () => {
    setIsSavingNotice(true)
    try {
      await setBoardNotice(noticeDraft, user?.name)
      setIsEditingNotice(false)
    } finally {
      setIsSavingNotice(false)
    }
  }

  const handleClearNotice = async () => {
    if (!(await confirmAction("Ukloniti trenutnu obavijest s oglasne ploče?"))) return
    setIsSavingNotice(true)
    try {
      await setBoardNotice("", user?.name)
      setNoticeDraft("")
      setIsEditingNotice(false)
    } finally {
      setIsSavingNotice(false)
    }
  }

  // Calculate comprehensive stats
  const stats = useMemo(() => {
    const societyMembers = (members || []).filter(m => m && m.role !== 'admin')
    
    if (!societyMembers || societyMembers.length === 0) {
      return { 
        total: 0, 
        active: 0, 
        overdue: 0, 
        expelled: 0, 
        newThisMonth: 0, 
        growth: 0, 
        chartData: [],
        thisYearCollected: 0,
        activeFunctionsCount: 0
      }
    }

    const total = societyMembers.length
    const active = societyMembers.filter(m => m && m.status === 'active').length
    const overdue = societyMembers.filter(m => m && m.paymentStatus === 'overdue').length
    const expelled = societyMembers.filter(m => m && m.expelled).length
    
    // Active functions count
    const activeFunctionsCount = societyMembers.filter(m => m && getMemberActiveFunctions(m).length > 0).length

    // Finances for current year
    const currentYear = new Date().getFullYear()
    const allPayments = societyMembers.flatMap(m => {
      if (Array.isArray(m?.payments)) return m.payments
      if (typeof m?.payments === 'string') {
        try {
          const parsed = JSON.parse(m.payments)
          return Array.isArray(parsed) ? parsed : []
        } catch {}
      }
      return []
    })

    const thisYearPayments = allPayments.filter(p => {
      if (!p || !p.date) return false
      try {
        const d = new Date(p.date)
        return !isNaN(d.getTime()) && d.getFullYear() === currentYear
      } catch {
        return false
      }
    })
    const thisYearCollected = thisYearPayments.reduce((acc, p) => acc + (Number(p?.amount) || 0), 0)

    // New members this month vs last month
    const now = new Date()
    const thisMonth = now.getMonth()
    const thisYear = now.getFullYear()
    
    const lastMonthDate = new Date()
    lastMonthDate.setMonth(now.getMonth() - 1)
    const lastMonth = lastMonthDate.getMonth()
    const lastMonthYear = lastMonthDate.getFullYear()

    const newThisMonth = societyMembers.filter(m => {
      if (!m?.joinDate) return false
      const iso = inspectMemberDate(m.joinDate).isoDate
      if (iso) {
        const [y, mo] = iso.split('-').map(Number)
        return y === thisYear && mo === thisMonth + 1
      }
      try {
        const d = new Date(m.joinDate)
        return !isNaN(d.getTime()) && d.getMonth() === thisMonth && d.getFullYear() === thisYear
      } catch {
        return false
      }
    }).length

    const newLastMonth = societyMembers.filter(m => {
      if (!m?.joinDate) return false
      const iso = inspectMemberDate(m.joinDate).isoDate
      if (iso) {
        const [y, mo] = iso.split('-').map(Number)
        return y === lastMonthYear && mo === lastMonth + 1
      }
      try {
        const d = new Date(m.joinDate)
        return !isNaN(d.getTime()) && d.getMonth() === lastMonth && d.getFullYear() === lastMonthYear
      } catch {
        return false
      }
    }).length

    const growth = newLastMonth === 0 ? (newThisMonth * 100) : Math.round(((newThisMonth - newLastMonth) / newLastMonth) * 100)

    // Chart data for last 12 months
    const monthNames = ["Sij", "Velj", "Ožu", "Tra", "Svi", "Lip", "Srp", "Kol", "Ruj", "Lis", "Stu", "Pro"]
    const chartData = []
    
    for (let i = 11; i >= 0; i--) {
      const d = new Date()
      d.setMonth(now.getMonth() - i)
      const m = d.getMonth()
      const y = d.getFullYear()
      
      const count = societyMembers.filter(member => {
        if (!member?.joinDate) return false
        try {
          const jd = new Date(member.joinDate)
          return !isNaN(jd.getTime()) && jd.getMonth() === m && jd.getFullYear() === y
        } catch {
          return false
        }
      }).length
      
      chartData.push({
        name: monthNames[m],
        prijave: count
      })
    }

    return { 
      total, 
      active, 
      overdue, 
      expelled, 
      newThisMonth, 
      growth, 
      chartData,
      thisYearCollected: Math.round(thisYearCollected * 100) / 100,
      activeFunctionsCount
    }
  }, [members])

  const nextMeeting = useMemo(() => {
    if (!Array.isArray(meetings)) return null
    const today = new Date().toISOString().slice(0, 10)
    return meetings
      .filter(m => m && m.status === 'scheduled' && m.date && m.date >= today)
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''))[0] ?? null
  }, [meetings])

  const upcomingLectures = useMemo(() => {
    if (!Array.isArray(lectures)) return []
    const today = new Date().toISOString().slice(0, 10)
    return lectures
      .filter(l => l && !isLectureAnnouncement(l) && l.status === 'scheduled' && l.date && l.date >= today)
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''))
  }, [lectures])

  const announcedLectures = useMemo(() => {
    if (!Array.isArray(lectures)) return []
    return lectures
      .filter(l => l && isLectureAnnouncement(l))
      .sort((a, b) => (getLecturePlannedMonth(a) || a.date || '').localeCompare(getLecturePlannedMonth(b) || b.date || ''))
  }, [lectures])

  const recentLogs = useMemo(() => {
    return Array.isArray(logs) ? logs.slice(0, 5) : []
  }, [logs])

  return (
    <>
      <main className="flex-1 min-w-0 overflow-auto bg-[#fafafa]">
        {/* Top Navigation - Desktop Header s ikonama po uzoru na meni (fiksno na vrhu) */}
        <header className="hidden md:flex items-center justify-between px-4 md:px-6 py-2 gap-3 fixed top-0 left-0 right-0 md:left-[var(--sidebar-width,220px)] z-40 border-b border-border bg-white/95 backdrop-blur-md shadow-xs h-[52px] transition-[left] duration-200">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <DesktopHeaderNav activeItem="dashboard" className="flex-1 min-w-0" />
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {/* Button to reopen "What's new" summary */}
            <button
              onClick={() => fetchSummary(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200/80 hover:bg-amber-100 hover:border-amber-300 transition-all shadow-xs shrink-0"
              title="Pogledajte sažetak promjena od zadnje prijave"
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-600 animate-pulse" />
              <span>Što je novo?</span>
            </button>

            <PendingMembersIndicator />

            <BirthdayIndicatorButton />

            <HeaderUserLogout />
          </div>
        </header>
        {/* Placeholder spacer kako sadržaj ne bi bio prekriven fiksnim headerom */}
        <div className="hidden md:block h-[52px] w-full shrink-0" aria-hidden="true" />

        {/* Action Required Banner: Unvoted Polls */}
        {pendingPolls.length > 0 && (
          <div className="bg-gradient-to-r from-amber-600 to-amber-700 text-white px-4 md:px-8 py-3 shadow-md">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 w-full">
              <div className="flex items-center gap-2.5">
                <div className="p-1 rounded-full bg-white/20">
                  <AlertTriangle className="h-4 w-4" />
                </div>
                <p className="text-xs md:text-sm font-semibold">
                  <strong>Hitna akcija:</strong> Imate {pendingPolls.length} otvoreno glasovanje na sjednici na koje još niste dali svoj glas!
                </p>
              </div>
              <Link href="/meetings">
                <Button size="sm" variant="secondary" className="rounded-full text-xs font-bold h-7 px-4 shadow">
                  Glasuj odmah →
                </Button>
              </Link>
            </div>
          </div>
        )}

        {/* Admin Action Banner: Pending Membership Applications */}
        {isAdmin &&
          members.filter((m) => m.membershipApplicationStatus === "pending_payment").length > 0 && (() => {
            const pendingApps = members
              .filter((m) => m.membershipApplicationStatus === "pending_payment")
              .sort((a, b) => Number(b.id) - Number(a.id))
            return (
              <div className="bg-gradient-to-r from-[#1E3A5F] via-[#264E82] to-[#1E3A5F] text-white border-b-2 border-[#D97706] px-4 md:px-8 py-3 shadow-md">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 w-full">
                  <div className="flex items-center gap-2.5">
                    <div className="p-1.5 rounded-full bg-[#D97706]/25 border border-[#D97706]/60">
                      <UserPlus className="h-4 w-4 text-[#F3D19C]" />
                    </div>
                    <p className="text-xs md:text-sm font-semibold leading-snug">
                      <strong>Nova prijava za članstvo ({pendingApps.length}):</strong>{" "}
                      {pendingApps
                        .slice(0, 3)
                        .map((m) => m.name)
                        .join(", ")}
                      {pendingApps.length > 3 ? ` i još ${pendingApps.length - 3}` : ""} — čeka provjeru uplate članarine i odobrenje administratora.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {pendingApps[0] && (
                      <Link href={`/members/${pendingApps[0].id}`}>
                        <Button
                          size="sm"
                          className="rounded-full bg-[#D97706] hover:bg-[#b45309] text-white text-xs font-bold h-7 px-3.5 shadow"
                        >
                          Otvori karton →
                        </Button>
                      </Link>
                    )}
                    <Link href="/members?status=pending">
                      <Button
                        size="sm"
                        variant="secondary"
                        className="rounded-full text-xs font-bold h-7 px-3.5 shadow"
                      >
                        Sve prijave ({pendingApps.length})
                      </Button>
                    </Link>
                  </div>
                </div>
              </div>
            )
          })()}

        <div className="w-full p-4 md:p-8 pb-16 space-y-6">
          {/* Page Header */}
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 mb-1.5">
                <span className="inline-flex items-center rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.18em] text-[#b58442]">
                  Rodoslovac
                </span>
                <span className="h-px w-4 bg-accent" />
                <p className="text-[10px] text-accent font-bold uppercase tracking-[0.2em]">
                  Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”
                </p>
              </div>
              <h2 className="font-serif text-3xl md:text-4xl font-bold tracking-tight text-primary">
                Nadzorna ploča
              </h2>
              <p className="mt-1 text-xs md:text-sm text-muted-foreground">
                Dobrodošli natrag, <strong className="text-foreground">{user?.name}</strong> ({user?.role === 'admin' ? 'Administrator' : 'Član odbora'}).
              </p>
            </div>

            {/* Quick Action Buttons — strogo prema dozvolama člana */}
            <div className="flex flex-wrap items-center gap-2.5">
              {(isAdmin || ar.members?.edit) && (
                <AddMemberDialog>
                  <Button size="sm" className="rounded-full px-4 shadow-sm hover:scale-105 transition-all text-xs font-bold">
                    <UserPlus className="mr-1.5 h-3.5 w-3.5" /> Dodaj člana
                  </Button>
                </AddMemberDialog>
              )}

              <Link href="/personal">
                <Button size="sm" variant="outline" className="rounded-full px-4 border-border bg-white hover:bg-muted text-xs font-bold">
                  <StickyNote className="mr-1.5 h-3.5 w-3.5" /> Moj kutak
                </Button>
              </Link>

              {canViewFinances && (
                <Link href="/finances">
                  <Button size="sm" variant="outline" className="rounded-full px-4 border-[#CEA369]/60 bg-[#FBF9F6] hover:bg-amber-50 text-xs font-bold">
                    <Euro className="mr-1.5 h-3.5 w-3.5 text-[#b58442]" /> Financije
                  </Button>
                </Link>
              )}

              {canViewMeetings && (
                <Link href="/meetings">
                  <Button size="sm" variant="outline" className="rounded-full px-4 border-border bg-white hover:bg-muted text-xs font-bold">
                    <Calendar className="mr-1.5 h-3.5 w-3.5" /> Sjednice
                  </Button>
                </Link>
              )}

              {canViewProjects && (
                <Link href="/projects">
                  <Button size="sm" variant="outline" className="rounded-full px-4 border-border bg-white hover:bg-muted text-xs font-bold">
                    <FolderKanban className="mr-1.5 h-3.5 w-3.5" /> Projekti
                  </Button>
                </Link>
              )}

              {canViewResearch && (
                <Link href="/research">
                  <Button size="sm" variant="outline" className="rounded-full px-4 border-border bg-white hover:bg-muted text-xs font-bold gap-1.5">
                    <FileSearch className="h-3.5 w-3.5" />
                    <span>Istraživanja</span>
                    {Boolean(user?.assignedActiveInquiriesCount && user.assignedActiveInquiriesCount > 0) && (
                      <span className="inline-flex items-center justify-center rounded-full bg-emerald-700 text-white px-1.5 py-0.2 text-[10px] font-bold">
                        {user?.assignedActiveInquiriesCount}
                      </span>
                    )}
                  </Button>
                </Link>
              )}

              {canSendBoardAnnouncement && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setBoardAnnouncementInitialText("")
                    setBoardAnnouncementInitialTab("edit")
                    setBoardAnnouncementOpen(true)
                  }}
                  className="rounded-full px-4 border-[#D97706]/60 bg-[#FEFCE8] hover:bg-amber-100/80 text-[#7C2D12] text-xs font-bold"
                >
                  <Mail className="mr-1.5 h-3.5 w-3.5 text-[#D97706]" /> Obavijest tijelima
                </Button>
              )}
            </div>
          </div>

          {user && (user.role as string) !== 'external' && <DashboardHealthGuardian />}

          {/* KPI Summary Cards — samo moduli za koje član ima dozvolu */}
          {(canViewMembers || canViewFinances || canViewDonations || canViewFunctionsExplicit || canViewMeetings) && (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 md:gap-4">
            {/* 1. Active Members */}
            {canViewMembers && (
            <Link 
              href="/members?status=active" 
              className="group rounded-2xl border border-emerald-200/90 bg-gradient-to-br from-emerald-50/45 via-white to-white p-4 md:p-5 shadow-sm transition-all hover:shadow-lg hover:-translate-y-0.5 block"
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700 group-hover:bg-emerald-700 group-hover:text-white transition-colors shrink-0">
                  <UserCheck className="h-4 w-4" />
                </div>
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-full whitespace-nowrap">
                  +{stats.newThisMonth} ovaj mj.
                </span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                Aktivni članovi
              </span>
              <div className="flex items-baseline justify-between gap-2 mt-1">
                <span className="font-serif text-3xl font-bold text-emerald-800">{stats.active}</span>
                <span className="text-[11px] font-semibold text-emerald-700 group-hover:underline">
                  Prikaži →
                </span>
              </div>
            </Link>
            )}

            {/* 2. Total Members */}
            {canViewMembers && (
            <Link 
              href="/members?status=all" 
              className="group rounded-2xl border border-border bg-white p-4 md:p-5 shadow-sm transition-all hover:shadow-lg hover:-translate-y-0.5 block"
            >
              <div className="flex items-center justify-between gap-2 mb-3">
                <div className="p-2 rounded-xl bg-blue-50 text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition-colors shrink-0">
                  <Users className="h-4 w-4" />
                </div>
                <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full whitespace-nowrap">
                  +{stats.newThisMonth} tekući mj.
                </span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                Ukupno članova
              </span>
              <div className="flex items-baseline justify-between gap-2 mt-1">
                <span className="font-serif text-3xl font-bold text-primary">{stats.total}</span>
                <span className="text-[10px] text-muted-foreground font-semibold whitespace-nowrap">
                  {stats.total > 0 ? Math.round((stats.active / stats.total) * 100) : 0}% aktivnih
                </span>
              </div>
            </Link>
            )}

            {/* 3. Finances / Payments this Year */}
            {canViewFinances && (
            <Link 
              href="/finances" 
              className="group rounded-2xl border border-border bg-white p-4 md:p-5 shadow-sm transition-all hover:shadow-lg hover:-translate-y-0.5 block"
            >
              <div className="flex items-center justify-between mb-3">
                <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 group-hover:bg-emerald-600 group-hover:text-white transition-colors">
                  <Euro className="h-4 w-4" />
                </div>
                <span className="text-[10px] font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded-full uppercase">
                  {stats.overdue} dugovanja
                </span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                Članarine ({new Date().getFullYear()}.)
              </span>
              <div className="flex items-baseline justify-between mt-1">
                <span className="font-serif text-3xl font-bold text-primary">{stats.thisYearCollected} €</span>
                <span className="text-[10px] text-muted-foreground font-semibold">Prikupljeno</span>
              </div>
            </Link>
            )}

            {/* 3. Donacije za digitalizaciju */}
            {(canViewDonations || canViewFinances) && (
            <div 
              onClick={() => {
                if (canViewDonations) {
                  window.location.href = '/admin/donations'
                } else if (canViewFinances) {
                  window.location.href = '/finances?tab=donations'
                }
              }}
              className="group rounded-2xl border border-rose-200/80 bg-gradient-to-br from-rose-50/50 via-white to-amber-50/30 p-4 md:p-5 shadow-sm transition-all hover:shadow-lg hover:-translate-y-0.5 block cursor-pointer"
              title={canViewDonations ? "Otvori modul donacija (Admin)" : "Sažetak donacija u Financijama"}
            >
              <div className="flex items-center justify-between mb-3">
                <div className="p-2 rounded-xl bg-rose-50 text-rose-600 group-hover:bg-rose-600 group-hover:text-white transition-colors">
                  <HeartHandshake className="h-4 w-4" />
                </div>
                <span className="text-[10px] font-bold text-rose-700 bg-rose-100/70 px-2 py-0.5 rounded-full uppercase flex items-center gap-1">
                  <Heart className="h-2.5 w-2.5 fill-rose-600" />
                  {donationStats?.donorCount || 0} uplate
                </span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                Donacije / Digitalizacija
              </span>
              <div className="flex items-baseline justify-between mt-1">
                <span className="font-serif text-3xl font-bold text-rose-600">
                  {(Number(donationStats?.totalDonatedEur) || 0).toFixed(2)} €
                </span>
                <span className="text-[10px] text-muted-foreground font-semibold">
                  {donationStats?.sentCount || 0} poslanih
                </span>
              </div>
            </div>
            )}

            {/* 5. Active Board Functions & Mandates */}
            {canViewFunctionsExplicit && (
            <Link 
              href="/members?tab=organization" 
              className="group rounded-2xl border border-border bg-white p-4 md:p-5 shadow-sm transition-all hover:shadow-lg hover:-translate-y-0.5 block"
            >
              <div className="flex items-center justify-between mb-3">
                <div className="p-2 rounded-xl bg-amber-50 text-amber-600 group-hover:bg-amber-600 group-hover:text-white transition-colors">
                  <Award className="h-4 w-4" />
                </div>
                <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full uppercase">
                  Mandat aktivan
                </span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                Tijela i dužnosti
              </span>
              <div className="flex items-baseline justify-between mt-1">
                <span className="font-serif text-3xl font-bold text-primary">{stats.activeFunctionsCount}</span>
                <span className="text-[10px] text-muted-foreground font-semibold">Dužnosnika</span>
              </div>
            </Link>
            )}

            {/* 5. Meetings & Decisions */}
            {canViewMeetings && (
            <Link 
              href="/meetings" 
              className="group rounded-2xl border border-border bg-white p-4 md:p-5 shadow-sm transition-all hover:shadow-lg hover:-translate-y-0.5 block"
            >
              <div className="flex items-center justify-between mb-3">
                <div className="p-2 rounded-xl bg-purple-50 text-purple-600 group-hover:bg-purple-600 group-hover:text-white transition-colors">
                  <Calendar className="h-4 w-4" />
                </div>
                <span className="text-[10px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full uppercase">
                  {nextMeeting ? "Zakazano" : "Uredno"}
                </span>
              </div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                Sjednice društva
              </span>
              <div className="flex items-baseline justify-between mt-1">
                <span className="font-serif text-3xl font-bold text-primary">{meetings.length}</span>
                <span className="text-[10px] text-muted-foreground font-semibold">
                  {nextMeeting ? `Iduća: ${formatDateShort(nextMeeting.date)}` : "Nema novih"}
                </span>
              </div>
            </Link>
            )}
          </div>
          )}

          {!canViewMembers && !canViewFinances && !canViewMeetings && !canViewLectures && !canViewResearch && !canViewProjects && !canViewLibrary && !canViewDigitalLibrary && (
            <div className="rounded-3xl border border-[#CEA369]/50 bg-[#FBF9F6] p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h3 className="font-serif text-lg font-bold text-[#1B2B36]">Dobrodošli u sustav „Rodoslovac”</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  U lijevom izborniku prikazani su isključivo moduli za koje imate odobren pristup. Vaš osobni prostor za bilješke i zadatke uvijek je dostupan u „Mojem kutku”.
                </p>
              </div>
              <Link href="/personal">
                <Button size="sm" className="rounded-full px-5 bg-[#1B2B36] text-white border border-[#CEA369]">
                  <StickyNote className="mr-1.5 h-3.5 w-3.5 text-[#CEA369]" /> Otvori Moj kutak
                </Button>
              </Link>
            </div>
          )}

          {/* Main Layout: 2 Columns */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left Column (2 spans): Next Meeting, Lectures & Growth Chart */}
            <div className="lg:col-span-2 space-y-6">
              {/* Next Meeting Widget */}
              {canViewMeetings && (nextMeeting ? (
                <div className="rounded-3xl border border-amber-200/80 bg-gradient-to-br from-amber-50/50 to-white p-5 md:p-6 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <div className="h-8 w-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-sm">
                        <Calendar className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                          Sljedeća sjednica
                        </p>
                        <h4 className="font-serif text-lg font-bold text-primary leading-tight">
                          {nextMeeting.title}
                        </h4>
                      </div>
                    </div>
                    <Link href="/meetings">
                      <Button size="sm" variant="outline" className="rounded-full text-xs font-bold h-7 bg-white">
                        Otvori sjednicu →
                      </Button>
                    </Link>
                  </div>

                  <div className="flex flex-wrap gap-4 text-xs text-muted-foreground mb-4 pt-1">
                    <span className="flex items-center gap-1.5 font-medium text-foreground">
                      <Calendar className="h-3.5 w-3.5 text-amber-600" />
                      {safeFormatDate(nextMeeting.date, { day: '2-digit', month: 'long', year: 'numeric' })}
                    </span>
                    {nextMeeting.start_time && (
                      <span className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                        {nextMeeting.start_time}{nextMeeting.end_time ? `–${nextMeeting.end_time}` : ''}
                      </span>
                    )}
                    {nextMeeting.location && (
                      <span className="flex items-center gap-1.5 truncate max-w-xs">
                        <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                        {nextMeeting.location}
                      </span>
                    )}
                  </div>

                  {(() => {
                    let agendaItems: any[] = []
                    if (Array.isArray(nextMeeting?.agenda)) {
                      agendaItems = nextMeeting.agenda
                    } else if (typeof nextMeeting?.agenda === 'string') {
                      try {
                        const parsed = JSON.parse(nextMeeting.agenda)
                        if (Array.isArray(parsed)) agendaItems = parsed
                      } catch {}
                    }
                    if (agendaItems.length === 0) return null

                    return (
                      <div className="border-t border-amber-200/50 pt-3">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            Dnevni red ({agendaItems.length} točaka)
                          </span>
                        </div>
                        <ul className="space-y-1">
                          {agendaItems.slice(0, 3).map((item: any, i: number) => {
                            const itemText = typeof item === 'string' ? item : (item?.text || '')
                            return (
                              <li key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                                <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-amber-100 text-[9px] font-bold text-amber-800 mt-0.5">
                                  {i + 1}
                                </span>
                                <span className="line-clamp-1 text-foreground/90">{itemText}</span>
                              </li>
                            )
                          })}
                        </ul>
                      </div>
                    )
                  })()}
                </div>
              ) : (
                <div className="rounded-3xl border border-dashed border-border bg-white p-6 text-center">
                  <Calendar className="mx-auto h-8 w-8 text-muted-foreground/30 mb-1" />
                  <p className="text-sm font-semibold text-primary">Nema zakazanih budućih sjednica</p>
                  <Link href="/meetings" className="text-xs text-accent hover:underline font-bold mt-1 inline-block">
                    Zakaži sjednicu →
                  </Link>
                </div>
              ))}

              {/* Analitika Društva i trendovi */}
              {canViewMembers && (mounted ? (
                <DashboardMembersAnalytics members={members} />
              ) : (
                <div className="rounded-3xl border border-border bg-white p-5 md:p-6 shadow-sm">
                  <div className="h-[320px] w-full flex items-center justify-center bg-muted/10 rounded-xl">
                    <p className="text-xs text-muted-foreground">Učitavanje analitike društva...</p>
                  </div>
                </div>
              ))}

              {/* Upcoming Lectures */}
              {canViewLectures && (
              <div className="rounded-3xl border border-border bg-white p-5 md:p-6 shadow-sm">
                <div className="mb-4 flex items-center justify-between">
                  <div>
                    <h3 className="font-serif text-xl font-bold text-primary">Predstojeća predavanja / druženja</h3>
                    <p className="text-xs text-muted-foreground">Najave predavanja, rodoslovnih druženja i tribina društva</p>
                  </div>
                  <Link href="/lectures">
                    <Button variant="ghost" size="sm" className="text-accent gap-1 text-xs font-bold uppercase tracking-wider h-7">
                      Sva predavanja / druženja <ChevronRight className="h-3 w-3" />
                    </Button>
                  </Link>
                </div>

                <div className="space-y-2.5">
                  {upcomingLectures.length > 0 && upcomingLectures.slice(0, 3).map((l) => {
                      let month = "—"
                      let d: number | string = "—"
                      try {
                        if (l?.date) {
                          if (l.date.includes("-")) {
                            const parts = l.date.split("-").map(Number)
                            const date = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1)
                            if (!isNaN(date.getTime())) {
                              month = date.toLocaleDateString('hr-HR', { month: 'short' }).toUpperCase()
                              d = parts[2] || date.getDate()
                            }
                          } else {
                            const date = new Date(l.date)
                            if (!isNaN(date.getTime())) {
                              month = date.toLocaleDateString('hr-HR', { month: 'short' }).toUpperCase()
                              d = date.getDate()
                            }
                          }
                        }
                      } catch (e) {}
                      
                      return (
                        <Link
                          key={l.id}
                          href={`/lectures?lectureId=${l.id}`}
                          className="flex items-center gap-3.5 p-2 rounded-2xl hover:bg-muted/30 transition-colors"
                        >
                          <div className="flex flex-col items-center justify-center w-11 h-12 rounded-xl bg-accent/10 border border-accent/20 text-accent font-bold shrink-0">
                            <span className="text-[10px] uppercase leading-none">{month}</span>
                            <span className="text-lg leading-tight mt-0.5">{d}</span>
                          </div>
                          <div className="flex-1 min-w-0">
                            <h5 className="text-xs md:text-sm font-bold text-primary truncate">{l.title}</h5>
                            <div className="flex items-center gap-3 text-[11px] text-muted-foreground mt-0.5">
                              <span><Clock className="h-3.5 w-3.5 inline mr-1" />{l.start_time || "18:00"}</span>
                              {l.location && <span className="truncate max-w-[200px]"><MapPin className="h-3.5 w-3.5 inline mr-1" />{l.location}</span>}
                            </div>
                          </div>
                        </Link>
                      )
                    })}

                  {announcedLectures.length > 0 && (
                    <div className={`${upcomingLectures.length > 0 ? "mt-3 pt-3 border-t border-border/70" : ""} space-y-2`}>
                      <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-800 px-1">
                        <CalendarClock className="h-3.5 w-3.5 text-amber-600" />
                        <span>U najavi — čeka se točan datum ({announcedLectures.length})</span>
                      </div>
                      <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                        {announcedLectures.map((l) => {
                          const pm = getLecturePlannedMonth(l)
                          const pmShort = formatPlannedMonthShort(pm)
                          const urgency = getAnnouncementUrgency(pm)
                          return (
                            <Link
                              key={l.id}
                              href={`/lectures?lectureId=${l.id}`}
                              className="flex items-center gap-3 p-2.5 rounded-2xl border border-amber-200/90 bg-amber-50/60 hover:bg-amber-100/60 transition-colors"
                            >
                              <div className="flex flex-col items-center justify-center w-11 h-12 rounded-xl border border-dashed border-amber-400 bg-white text-amber-900 font-bold shrink-0">
                                <span className="text-[10px] uppercase leading-none">{pmShort.shortMonth}</span>
                                <span className="text-xs font-mono leading-tight mt-0.5">{pmShort.year}</span>
                              </div>
                              <div className="flex-1 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <h5 className="text-xs md:text-sm font-bold text-primary truncate">{l.title}</h5>
                                </div>
                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-amber-900/80 mt-0.5">
                                  <span className="font-medium">{formatPlannedMonthLabel(pm)}</span>
                                  <span className={`inline-block rounded-full border px-2 py-0.5 text-[9px] font-semibold ${urgency.cls}`}>
                                    {urgency.level === "overdue" ? "Prošao mjesec" : urgency.level === "current" ? "Tekući mjesec" : "U najavi"}
                                  </span>
                                  {l.location && <span className="truncate max-w-[160px] text-muted-foreground"><MapPin className="h-3 w-3 inline mr-0.5" />{l.location}</span>}
                                </div>
                              </div>
                              <ChevronRight className="h-4 w-4 text-amber-700 shrink-0" />
                            </Link>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {upcomingLectures.length === 0 && announcedLectures.length === 0 && (
                    <div className="py-8 text-center text-xs text-muted-foreground">
                      Trenutno nema zakazanih predavanja ili druženja.
                    </div>
                  )}
                </div>
              </div>
              )}
            </div>

            {/* Right Column: Board Noticeboard & Activity Stream */}
            <div className="space-y-6">
              {/* 1. Board Noticeboard (Interna oglasna ploča odbora) */}
              {canViewNoticeboard && (
              <div className="rounded-3xl border border-amber-300/80 bg-gradient-to-br from-amber-500/10 via-amber-50/50 to-white p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-xl bg-amber-500 text-white shadow-sm">
                      <MessageSquare className="h-4 w-4" />
                    </div>
                    <div>
                      <h4 className="font-serif text-base font-bold text-primary leading-tight">
                        Oglasna ploča odbora
                      </h4>
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
                        Interna napomena
                      </p>
                    </div>
                  </div>

                  {canEditNotice && !isEditingNotice && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setIsEditingNotice(true)}
                      className="h-7 text-xs font-bold text-amber-800 hover:bg-amber-100 rounded-full"
                    >
                      <Edit2 className="h-3 w-3 mr-1" /> Uredi
                    </Button>
                  )}
                </div>

                {isEditingNotice ? (
                  <div className="space-y-3 pt-1">
                    <textarea
                      rows={4}
                      placeholder="Upišite kratku obavijest ili podsjetnik za članove odbora..."
                      className="w-full rounded-2xl border border-amber-300 bg-white p-3 text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                      value={noticeDraft}
                      onChange={(e) => setNoticeDraft(e.target.value)}
                    />
                    <div className="flex items-center justify-between">
                      {settings.boardNotice && (
                        <button
                          type="button"
                          onClick={handleClearNotice}
                          disabled={isSavingNotice}
                          className="text-[11px] text-red-600 hover:underline font-semibold"
                        >
                          Ukloni obavijest
                        </button>
                      )}
                      <div className="flex gap-2 ml-auto">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setNoticeDraft(settings.boardNotice || "")
                            setIsEditingNotice(false)
                          }}
                          className="h-7 text-xs rounded-full"
                        >
                          Odustani
                        </Button>
                        <Button
                          size="sm"
                          onClick={handleSaveNotice}
                          disabled={isSavingNotice}
                          className="h-7 text-xs rounded-full px-4 bg-amber-600 hover:bg-amber-700 text-white font-bold"
                        >
                          {isSavingNotice ? "Spremanje..." : "Objavi"}
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : settings.boardNotice ? (
                  <div className="space-y-2">
                    <div className="p-3.5 rounded-2xl bg-white border border-amber-200/80 text-xs text-foreground leading-relaxed shadow-xs whitespace-pre-wrap">
                      {settings.boardNotice}
                    </div>
                    {settings.boardNoticeAuthor && (
                      <p className="text-[10px] text-muted-foreground text-right italic">
                        Objavio/la: {settings.boardNoticeAuthor}{" "}
                        {settings.boardNoticeDate && `(${safeFormatDate(settings.boardNoticeDate)})`}
                      </p>
                    )}
                    {(canSendBoardAnnouncement || canViewBoardHistory) && (
                      <div className="pt-1 flex flex-wrap items-center justify-end gap-2">
                        {canViewBoardHistory && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setBoardAnnouncementInitialText("")
                              setBoardAnnouncementInitialTab("history")
                              setBoardAnnouncementOpen(true)
                            }}
                            className="h-7 rounded-full text-xs font-bold border-border bg-white text-foreground hover:bg-muted/60"
                          >
                            <History className="mr-1.5 h-3 w-3 text-[#CEA369]" /> Povijest obavijesti
                          </Button>
                        )}
                        {canSendBoardAnnouncement && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setBoardAnnouncementInitialText(settings.boardNotice || "")
                              setBoardAnnouncementInitialTab("edit")
                              setBoardAnnouncementOpen(true)
                            }}
                            className="h-7 rounded-full text-xs font-bold border-[#D97706]/50 bg-[#FEFCE8] text-[#1E3A5F] hover:bg-amber-100/80"
                          >
                            <Mail className="mr-1.5 h-3 w-3 text-[#D97706]" /> Pošalji mail tijelima
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-6 text-center text-xs text-muted-foreground">
                    <p className="italic">Trenutno nema aktivnih napomena za članove odbora.</p>
                    <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                      {canEditNotice && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setIsEditingNotice(true)}
                          className="rounded-full text-xs font-bold border-amber-200 hover:bg-amber-50"
                        >
                          + Dodaj obavijest za odbor
                        </Button>
                      )}
                      {canSendBoardAnnouncement && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setBoardAnnouncementInitialText("")
                            setBoardAnnouncementInitialTab("edit")
                            setBoardAnnouncementOpen(true)
                          }}
                          className="rounded-full text-xs font-bold border-[#D97706]/50 bg-[#FEFCE8] text-[#1E3A5F] hover:bg-amber-100/80"
                        >
                          <Mail className="mr-1.5 h-3 w-3 text-[#D97706]" /> Pošalji mail tijelima
                        </Button>
                      )}
                      {canViewBoardHistory && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setBoardAnnouncementInitialText("")
                            setBoardAnnouncementInitialTab("history")
                            setBoardAnnouncementOpen(true)
                          }}
                          className="rounded-full text-xs font-bold border-border bg-white text-foreground hover:bg-muted/60"
                        >
                          <History className="mr-1.5 h-3 w-3 text-[#CEA369]" /> Povijest obavijesti
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
              )}

              {/* 2. Zadovoljstvo korisnika istraživanjima */}
              {canViewResearch && <DashboardFeedbackWidget user={user} />}

              {/* 3. Donacijski fond & Digitalizacija baštine */}
              {(canViewDonations || canViewFinances) && (
              <div className="rounded-3xl border border-rose-200/80 bg-gradient-to-br from-rose-50/50 via-white to-amber-50/40 p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-xl bg-rose-500 text-white shadow-sm">
                      <HeartHandshake className="h-4 w-4" />
                    </div>
                    <div>
                      <h4 className="font-serif text-base font-bold text-primary leading-tight">
                        Donacijski fond društva
                      </h4>
                      <p className="text-[10px] text-muted-foreground uppercase tracking-wider font-semibold">
                        Digitalizacija rodoslovne baštine
                      </p>
                    </div>
                  </div>
                  {user?.role === "admin" && (
                    <Link href="/admin/donations">
                      <Button size="sm" variant="outline" className="h-7 text-xs font-bold rounded-full bg-white hover:bg-rose-50 border-rose-200 text-rose-700">
                        Upravljanje →
                      </Button>
                    </Link>
                  )}
                </div>

                <p className="text-xs text-muted-foreground leading-relaxed">
                  Namjensko prikupljanje sredstava za nabavu profesionalnog A3 knjižnog skenera i opreme za trajnu digitalizaciju matičnih knjiga.
                </p>

                {/* Progress bar */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-rose-700 dark:text-rose-400 font-bold">
                      {(Number(donationStats?.totalDonatedEur) || 0).toFixed(2)} € prikupljeno
                    </span>
                    <span className="text-muted-foreground text-[11px]">
                      Cilj: {donationStats.targetEur || 5000} €
                    </span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden border">
                    <div 
                      className="h-full bg-gradient-to-r from-rose-500 to-amber-500 rounded-full transition-all duration-500"
                      style={{ 
                        width: `${Math.min(100, Math.max(4, Math.round(((Number(donationStats?.totalDonatedEur) || 0) / (donationStats?.targetEur || 5000)) * 100)))}%` 
                      }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1 border-t border-rose-100 text-center">
                  <div className="p-2 rounded-xl bg-white/80 border border-rose-100">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">Donatora</div>
                    <div className="text-base font-bold text-foreground mt-0.5">{donationStats?.donorCount || 0}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-white/80 border border-rose-100">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">Poslano</div>
                    <div className="text-base font-bold text-foreground mt-0.5">{donationStats?.sentCount || 0}</div>
                  </div>
                  <div className="p-2 rounded-xl bg-white/80 border border-rose-100">
                    <div className="text-[10px] font-bold uppercase text-muted-foreground">Baza tvrtki</div>
                    <div className="text-base font-bold text-foreground mt-0.5">{donationStats?.totalLeads || 0}</div>
                  </div>
                </div>
              </div>
              )}

              {/* 3. Activity Stream (Zadnje aktivnosti) */}
              {canViewLogs && (
              <div className="rounded-3xl border border-border bg-white p-5 shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-1.5 rounded-xl bg-slate-100 text-slate-700">
                      <Activity className="h-4 w-4" />
                    </div>
                    <h4 className="font-serif text-base font-bold text-primary">Zadnje aktivnosti</h4>
                  </div>
                  {user?.role === "admin" && (
                    <Link href="/logs" className="text-[11px] font-bold text-accent hover:underline">
                      Svi logovi →
                    </Link>
                  )}
                </div>

                <div className="space-y-3">
                  {recentLogs.length > 0 ? (
                    recentLogs.map((log) => (
                      <div key={log.id} className="text-xs p-2.5 rounded-xl border border-border/50 bg-muted/20 space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-primary truncate max-w-[150px]">{log.action}</span>
                          <span className="text-[10px] text-muted-foreground">
                            {safeFormatTime(log.timestamp)}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground line-clamp-1">{log.details}</p>
                        <p className="text-[10px] text-muted-foreground/70 font-mono">Korisnik: {log.userName}</p>
                      </div>
                    ))
                  ) : (
                    <div className="py-6 text-center text-xs text-muted-foreground">
                      Nema nedavnih zabilježenih aktivnosti.
                    </div>
                  )}
                </div>
              </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Executive Briefing Modal: Što je novo od zadnje prijave */}
      {showSummaryModal && summaryData && (
        <>
          <div className="fixed inset-0 z-[44] bg-black/60 backdrop-blur-sm transition-opacity" onClick={handleCloseSummary} />
          <div className="fixed left-1/2 top-1/2 z-[45] w-[calc(100vw-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 rounded-3xl border border-border bg-white p-6 md:p-8 shadow-2xl backdrop-blur-xl animate-in fade-in zoom-in-95">
            <button onClick={handleCloseSummary} className="absolute right-4 top-4 rounded-full bg-secondary p-2 text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>

            <div className="flex items-center gap-3 mb-5">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 border border-amber-300/40">
                <Sparkles className="h-6 w-6" />
              </div>
              <div>
                <h3 className="font-serif text-2xl font-bold text-primary">Što je novo u društvu?</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {summaryData.hasPreviousLogin && summaryData.previousLoginTime
                    ? `Pregled promjena od vašeg posljednjeg prijavljivanja (${(() => {
                        try {
                          const raw = summaryData.previousLoginTime
                          const iso = raw.includes('T') ? raw : raw.replace(' ', 'T') + 'Z'
                          return formatDateTimeDMY(new Date(iso))
                        } catch (e) {
                          return formatDateTimeDMY(summaryData.previousLoginTime)
                        }
                      })()})`
                    : 'Pregled novih aktivnosti u sustavu'}
                </p>
              </div>
            </div>

            <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-1">
              {/* 1. Primljeni e-mailovi */}
              {canViewGmail && (
                summaryData.newEmailsCount > 0 ? (
                  <div className="p-3.5 rounded-2xl border border-sky-200 bg-sky-50/70 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="p-2 rounded-xl bg-sky-100 text-sky-700 shrink-0 mt-0.5">
                        <Mail className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-sky-950">
                          {summaryData.newEmailsCount === 1
                            ? "Primljen je 1 novi e-mail od posljednje prijave"
                            : `Primljeno je ${summaryData.newEmailsCount} novih e-mailova od posljednje prijave`}
                        </p>
                        {Array.isArray(summaryData.newEmailPreviews) && summaryData.newEmailPreviews.length > 0 && (
                          <ul className="mt-1.5 space-y-0.5 text-[11px] text-sky-900/85">
                            {summaryData.newEmailPreviews.map((preview: string, idx: number) => (
                              <li key={idx} className="truncate">• {preview}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                    <Link
                      href="/gmail"
                      onClick={handleAcknowledgeSummary}
                      className="shrink-0"
                    >
                      <Button size="sm" variant="outline" className="h-7 rounded-full text-xs font-bold border-sky-300 bg-white text-sky-800 hover:bg-sky-100">
                        INBOX →
                      </Button>
                    </Link>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="p-2 rounded-xl bg-slate-200/70 text-slate-600 shrink-0">
                        <Mail className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-800">
                          Nema novih primljenih e-mailova od posljednje prijave
                        </p>
                      </div>
                    </div>
                  </div>
                )
              )}

              {/* 2. Poslani e-mailovi */}
              {canViewGmail && typeof summaryData.sentEmailsCount === 'number' && summaryData.sentEmailsCount > 0 && (
                <div className="p-3.5 rounded-2xl border border-teal-200 bg-teal-50/70 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="p-2 rounded-xl bg-teal-100 text-teal-700 shrink-0 mt-0.5">
                      <Send className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-teal-950">
                        {summaryData.sentEmailsCount === 1
                          ? "Poslan je 1 e-mail od posljednje prijave"
                          : `Poslano je ${summaryData.sentEmailsCount} e-mailova od posljednje prijave`}
                      </p>
                      {Array.isArray(summaryData.sentEmailPreviews) && summaryData.sentEmailPreviews.length > 0 && (
                        <ul className="mt-1.5 space-y-0.5 text-[11px] text-teal-900/85">
                          {summaryData.sentEmailPreviews.map((preview: string, idx: number) => (
                            <li key={idx} className="truncate">• {preview}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                  <Link href="/gmail" onClick={handleAcknowledgeSummary} className="shrink-0">
                    <Button size="sm" variant="outline" className="h-7 rounded-full text-xs font-bold border-teal-300 bg-white text-teal-800 hover:bg-teal-100">
                      Pregled →
                    </Button>
                  </Link>
                </div>
              )}

              {/* 3. Neodgovorene / nepročitane poruke i upiti */}
              {((canViewGmail && typeof summaryData.unreadEmailsCount === 'number' && summaryData.unreadEmailsCount > 0) ||
                (canViewResearch && typeof summaryData.pendingInquiriesCount === 'number' && summaryData.pendingInquiriesCount > 0)) && (
                <div className="p-3.5 rounded-2xl border border-amber-200 bg-amber-50/80 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0 mt-0.5">
                      <AlertCircle className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-amber-950">
                        Stavke koje čekaju odgovor ili obradu:
                      </p>
                      <div className="mt-1 space-y-0.5 text-[11px] text-amber-900 font-medium">
                        {canViewGmail && summaryData.unreadEmailsCount > 0 && (
                          <p>• {summaryData.unreadEmailsCount} nepročitanih poruka u INBOX-u</p>
                        )}
                        {canViewResearch && summaryData.pendingInquiriesCount > 0 && (
                          <p>• {summaryData.pendingInquiriesCount} zaprimljenih upita građana koji čekaju dodjelu i rješavanje</p>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    {canViewGmail && summaryData.unreadEmailsCount > 0 && (
                      <Link href="/gmail" onClick={handleAcknowledgeSummary}>
                        <Button size="sm" variant="outline" className="h-7 rounded-full text-xs font-bold border-amber-300 bg-white text-amber-900 hover:bg-amber-100">
                          E-pošta ({summaryData.unreadEmailsCount}) →
                        </Button>
                      </Link>
                    )}
                    {canViewResearch && summaryData.pendingInquiriesCount > 0 && (
                      <Link href="/research" onClick={handleAcknowledgeSummary}>
                        <Button size="sm" variant="outline" className="h-7 rounded-full text-xs font-bold border-amber-300 bg-white text-amber-900 hover:bg-amber-100">
                          Upiti ({summaryData.pendingInquiriesCount}) →
                        </Button>
                      </Link>
                    )}
                  </div>
                </div>
              )}

              {/* Empty state if nothing else is new */}
              {(!summaryData.totalNew || summaryData.totalNew === 0) &&
               upcomingBirthdays.length === 0 &&
               (!summaryData.submittedDataForms || summaryData.submittedDataForms.length === 0) &&
               (!summaryData.viewedDataForms || summaryData.viewedDataForms.length === 0) &&
               (!summaryData.newEmailsCount && !summaryData.newMembers && !summaryData.newMeetings && !summaryData.newLectures && !summaryData.newPaymentsCount && !summaryData.newVotesCount && !summaryData.newInquiriesCount && !summaryData.newVideos && !summaryData.newBooks && !summaryData.newProjects) && (
                <div className="py-8 text-center text-muted-foreground space-y-2">
                  <CheckCircle className="h-10 w-10 text-emerald-500 mx-auto opacity-80" />
                  <p className="font-semibold text-sm text-foreground">Sve je ažurno!</p>
                  <p className="text-xs">Nema novih promjena u sustavu od vašeg posljednjeg prijavljivanja i potvrde.</p>
                </div>
              )}

              {/* Dopune osobnih podataka putem online forme */}
              {canViewMembers && ((summaryData.submittedDataForms && summaryData.submittedDataForms.length > 0) ||
                (summaryData.viewedDataForms && summaryData.viewedDataForms.length > 0)) && (
                <div className="p-3.5 rounded-2xl border border-emerald-200 bg-emerald-50/60 flex items-start gap-3">
                  <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700 shrink-0 mt-0.5">
                    <FileText className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="text-xs font-bold text-emerald-950">
                      Dopuna članskih podataka putem online forme
                    </p>
                    {summaryData.submittedDataForms && summaryData.submittedDataForms.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-emerald-800">
                          ✓ Popunili i predali podatke ({summaryData.submittedDataForms.length}):
                        </p>
                        <ul className="space-y-1 text-xs text-emerald-950">
                          {summaryData.submittedDataForms.map((item: any) => (
                            <li key={`sub-${item.id}`} className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 bg-white/80 rounded-lg px-2.5 py-1.5 border border-emerald-200/70">
                              <div className="min-w-0">
                                <Link
                                  href={`/members/${item.id}`}
                                  onClick={handleAcknowledgeSummary}
                                  className="font-semibold hover:underline"
                                >
                                  {item.name}
                                </Link>
                                {item.updatedFields && item.updatedFields.length > 0 && (
                                  <span className="text-[11px] text-emerald-800 block truncate">
                                    Dopunjeno: {item.updatedFields.join(", ")}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] font-medium text-emerald-700 shrink-0">
                                {formatDateTimeDMY(item.submittedAt)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {summaryData.viewedDataForms && summaryData.viewedDataForms.length > 0 && (
                      <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-blue-800">
                          👁 Pogledali obrazac ({summaryData.viewedDataForms.length}):
                        </p>
                        <ul className="space-y-1 text-xs text-blue-950">
                          {summaryData.viewedDataForms.map((item: any) => (
                            <li key={`view-${item.id}`} className="flex items-center justify-between gap-2 bg-white/70 rounded-lg px-2.5 py-1 border border-blue-200/60">
                              <Link
                                href={`/members/${item.id}`}
                                onClick={handleAcknowledgeSummary}
                                className="font-medium hover:underline truncate"
                              >
                                {item.name}
                              </Link>
                              <span className="text-[10px] text-blue-700 shrink-0">
                                {formatDateTimeDMY(item.viewedAt)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Nadolazeći rođendani u sljedećih 15 dana */}
              {canViewMembers && upcomingBirthdays.length > 0 && (
                <div className="p-3.5 rounded-2xl border border-pink-200 bg-pink-50/60 flex items-start gap-3">
                  <div className="p-2 rounded-xl bg-pink-100 text-pink-700 shrink-0 mt-0.5">
                    <Cake className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-bold text-pink-950">
                      Nadolazeći rođendani u sljedećih 15 dana ({upcomingBirthdays.length})
                    </p>
                    <ul className="mt-1.5 space-y-1 text-xs text-pink-900">
                      {upcomingBirthdays.map((b) => {
                        const sentThisYear = b.member.lastBirthdayEmailAt
                          ? new Date(b.member.lastBirthdayEmailAt).getFullYear() === new Date().getFullYear()
                          : false
                        return (
                          <li key={b.id} className="flex items-center justify-between gap-2">
                            <Link
                              href={`/members/${b.id}`}
                              onClick={handleAcknowledgeSummary}
                              className="font-semibold hover:underline truncate"
                            >
                              {b.name}
                            </Link>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[11px] font-medium text-pink-800">
                                {b.dateLabel} ·{' '}
                                {b.diffDays === 0 ? (
                                  <strong className="text-pink-700">Danas!</strong>
                                ) : b.diffDays === 1 ? (
                                  'Sutra'
                                ) : (
                                  `za ${b.diffDays} dana`
                                )}
                              </span>
                              {b.member.doNotContact ? (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800 cursor-help"
                                  title={`Na izričitu napomenu član je zatražio da ga se ne kontaktira${b.member.doNotContactDate ? ` (${formatDateDMY(b.member.doNotContactDate, b.member.doNotContactDate)})` : ""}`}
                                >
                                  Ne kontaktirati
                                </span>
                              ) : (user?.role === "admin" || user?.role === "moderator" || getMemberActionPermissions(user).rodjendanske_cestitke) && b.member.email ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    handleAcknowledgeSummary()
                                    setBirthdayMember(b.member)
                                  }}
                                  title={
                                    b.member.lastBirthdayEmailAt
                                      ? `Zadnja čestitka poslana: ${formatDateTimeDMY(b.member.lastBirthdayEmailAt)}`
                                      : "Pregledaj predložak i pošalji rođendansku čestitku"
                                  }
                                  className={cn(
                                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer",
                                    sentThisYear
                                      ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                                      : "bg-pink-600 text-white hover:bg-pink-700"
                                  )}
                                >
                                  <Mail className="h-2.5 w-2.5" />
                                  {sentThisYear ? "Čestitka poslana" : "Pošalji čestitku"}
                                </button>
                              ) : null}
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                </div>
              )}

              {/* Pending membership applications (Admin) */}
              {isAdmin &&
                Array.isArray(summaryData.pendingApplications) &&
                summaryData.pendingApplications.length > 0 && (
                  <div className="p-3.5 rounded-2xl border-2 border-amber-300 bg-amber-50/90 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="p-1.5 rounded-lg bg-amber-200 text-amber-900">
                          <UserPlus className="h-4 w-4" />
                        </div>
                        <p className="text-xs font-bold text-amber-950">
                          Nove prijave za članstvo na čekanju odobrenja ({summaryData.pendingApplications.length})
                        </p>
                      </div>
                      <Link
                        href="/members?status=pending"
                        onClick={handleAcknowledgeSummary}
                        className="text-[11px] font-bold text-amber-900 hover:underline shrink-0"
                      >
                        Prikaži sve →
                      </Link>
                    </div>
                    <ul className="space-y-1.5 text-xs text-amber-950">
                      {summaryData.pendingApplications.map((app: any) => (
                        <li
                          key={`pending-app-${app.id}`}
                          className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-lg px-2.5 py-1.5 border border-amber-200"
                        >
                          <Link
                            href={`/members/${app.id}`}
                            onClick={handleAcknowledgeSummary}
                            className="font-semibold hover:underline truncate"
                          >
                            {app.name}
                            {app.registryNumber ? ` (Br. ${app.registryNumber})` : ""}
                          </Link>
                          <div className="flex items-center gap-2 shrink-0 text-[10px]">
                            <span
                              className={cn(
                                "rounded-full px-2 py-0.5 font-bold",
                                app.paymentsCount > 0
                                  ? "bg-emerald-100 text-emerald-900"
                                  : "bg-amber-100 text-amber-900"
                              )}
                            >
                              {app.paymentsCount > 0 ? "Uplata evidentirana" : "Čeka uplatu"}
                            </span>
                            {app.createdAt && (
                              <span className="text-muted-foreground font-mono">
                                {formatDateTimeDMY(app.createdAt)}
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              {/* New Members */}
              {canViewMembers && summaryData.newMembers > 0 && (
                <Link
                  href="/members"
                  onClick={handleAcknowledgeSummary}
                  className="p-3.5 rounded-2xl border border-blue-100 bg-blue-50/50 hover:bg-blue-100/60 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-blue-100 text-blue-700 shrink-0">
                      <Users className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-blue-950">
                        {summaryData.newMembers} novih članova upisano
                      </p>
                      {summaryData.newMemberNames && summaryData.newMemberNames.length > 0 && (
                        <p className="text-xs text-blue-800/80 mt-0.5">
                          {summaryData.newMemberNames.join(", ")}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-blue-700 shrink-0 self-center">Članovi →</span>
                </Link>
              )}

              {/* New Lectures / Druženja */}
              {canViewLectures && summaryData.newLectures > 0 && (
                <Link
                  href="/lectures"
                  onClick={handleAcknowledgeSummary}
                  className="p-3.5 rounded-2xl border border-indigo-100 bg-indigo-50/50 hover:bg-indigo-100/60 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-indigo-100 text-indigo-700 shrink-0">
                      <Mic className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-indigo-950">
                        {summaryData.newLectures} novih predavanja / druženja najavljeno
                      </p>
                      {summaryData.newLectureTitles && summaryData.newLectureTitles.length > 0 && (
                        <p className="text-xs text-indigo-800/80 mt-0.5">
                          {summaryData.newLectureTitles.join(", ")}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-indigo-700 shrink-0 self-center">Predavanja →</span>
                </Link>
              )}

              {/* New Payments */}
              {canViewFinances && summaryData.newPaymentsCount > 0 && (
                <Link
                  href="/finances"
                  onClick={handleAcknowledgeSummary}
                  className="p-3.5 rounded-2xl border border-emerald-100 bg-emerald-50/50 hover:bg-emerald-100/60 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-emerald-100 text-emerald-700 shrink-0">
                      <Euro className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-emerald-950">
                        Zabilježeno {summaryData.newPaymentsCount} uplata članarina
                      </p>
                      <p className="text-xs text-emerald-800/80 mt-0.5">
                        Ukupno prikupljeno: <strong>{summaryData.newPaymentsTotal} €</strong>
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-emerald-700 shrink-0 self-center">Financije →</span>
                </Link>
              )}

              {/* New Meetings */}
              {canViewMeetings && summaryData.newMeetings > 0 && (
                <Link
                  href="/meetings"
                  onClick={handleAcknowledgeSummary}
                  className="p-3.5 rounded-2xl border border-purple-100 bg-purple-50/50 hover:bg-purple-100/60 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-purple-100 text-purple-700 shrink-0">
                      <Calendar className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-purple-950">
                        {summaryData.newMeetings} novih sjednica zakazano
                      </p>
                      {summaryData.newMeetingTitles && summaryData.newMeetingTitles.length > 0 && (
                        <p className="text-xs text-purple-800/80 mt-0.5">
                          {summaryData.newMeetingTitles.join(", ")}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-purple-700 shrink-0 self-center">Sjednice →</span>
                </Link>
              )}

              {/* New Votes / Polls */}
              {canViewMeetings && summaryData.newVotesCount > 0 && (
                <Link
                  href="/meetings"
                  onClick={handleAcknowledgeSummary}
                  className="p-3.5 rounded-2xl border border-amber-100 bg-amber-50/50 hover:bg-amber-100/60 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                      <CheckSquare className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-amber-950">
                        {summaryData.newVotesCount} novih glasovanja za odbor
                      </p>
                      {summaryData.newVoteTitles && summaryData.newVoteTitles.length > 0 && (
                        <p className="text-xs text-amber-800/80 mt-0.5">
                          {summaryData.newVoteTitles.join(", ")}
                        </p>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-amber-700 shrink-0 self-center">Glasovanja →</span>
                </Link>
              )}

              {/* New Projects */}
              {canViewProjects && summaryData.newProjects > 0 && (
                <Link
                  href="/projects"
                  onClick={handleAcknowledgeSummary}
                  className="p-3.5 rounded-2xl border border-amber-100 bg-amber-50/50 hover:bg-amber-100/60 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-amber-100 text-amber-700 shrink-0">
                      <FolderKanban className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-amber-950">
                        {summaryData.newProjects} novih projekata
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-amber-700 shrink-0 self-center">Projekti →</span>
                </Link>
              )}

              {/* New Inquiries */}
              {canViewResearch && summaryData.newInquiriesCount > 0 && (
                <Link
                  href="/research"
                  onClick={handleAcknowledgeSummary}
                  className="p-3.5 rounded-2xl border border-orange-100 bg-orange-50/50 hover:bg-orange-100/60 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-orange-100 text-orange-700 shrink-0">
                      <FileText className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-bold text-orange-950">
                        {summaryData.newInquiriesCount} novih rodoslovnih upita građana
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-orange-700 shrink-0 self-center">Istraživanja →</span>
                </Link>
              )}

              {/* Books & Videos */}
              {(canViewLibrary || canViewDigitalLibrary) && (summaryData.newBooks > 0 || summaryData.updatedBooks > 0 || summaryData.newVideos > 0) && (
                <Link
                  href={canViewLibrary ? "/library" : "/digital-library"}
                  onClick={handleAcknowledgeSummary}
                  className="p-3.5 rounded-2xl border border-slate-100 bg-slate-50/50 hover:bg-slate-100/70 transition-colors flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="p-2 rounded-xl bg-slate-100 text-slate-700 shrink-0">
                      <BookOpen className="h-4 w-4" />
                    </div>
                    <div className="text-xs text-slate-800">
                      <p className="font-bold">Knjižnica i multimedija:</p>
                      <p className="mt-0.5">
                        {summaryData.newBooks > 0 && `${summaryData.newBooks} novih knjiga. `}
                        {summaryData.updatedBooks > 0 && `${summaryData.updatedBooks} ažuriranih zapisa. `}
                        {summaryData.newVideos > 0 && `${summaryData.newVideos} novih video zapisa.`}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold text-slate-700 shrink-0 self-center">Knjižnica →</span>
                </Link>
              )}
            </div>

            <div className="mt-6 flex justify-end">
              <Button onClick={handleAcknowledgeSummary} className="rounded-full px-8 font-bold">
                Potvrdi i zatvori
              </Button>
            </div>
          </div>
        </>
      )}

      <BirthdayEmailDialog
        member={birthdayMember}
        open={!!birthdayMember}
        onOpenChange={(open) => !open && setBirthdayMember(null)}
      />

      {(canSendBoardAnnouncement || canViewBoardHistory) && (
        <BoardAnnouncementDialog
          open={boardAnnouncementOpen}
          onOpenChange={setBoardAnnouncementOpen}
          initialMessage={boardAnnouncementInitialText}
          initialTab={boardAnnouncementInitialTab}
        />
      )}
    </>
  )
}
