"use client"

import { DesktopHeaderNav } from "@/components/desktop-header-nav"

import { useState, useMemo, useEffect, useRef } from "react"
import { toast } from "sonner"
import {
  Search, Plus, Calendar, CalendarClock, Clock, MapPin, Users, Paperclip, Image as ImageIcon,
  ChevronLeft, ChevronRight, Loader2, Mic, X, Youtube, Mail, FileText, Pencil, Landmark, FolderOpen, CheckCircle2
} from "lucide-react"
import { TimeInput24h } from "@/components/ui/time-input-24h"
import {
  formatLectureDateDisplay,
  formatPlannedMonthLabel,
  formatPlannedMonthShort,
  getAnnouncementUrgency,
  getDefaultExactDateForMonth,
  getLecturePlannedMonth,
  isLectureAnnouncement,
} from "@/lib/lecture-schedule"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { CloseActionButton, SaveActionButton } from "@/components/ui/action-bar"
import { SectionTabsBar } from "@/components/ui/section-tabs"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import { useLectures, Lecture } from "@/contexts/lectures-context"
import { useMembers } from "@/contexts/members-context"
import { useAuth } from "@/contexts/auth-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import { formatDateLong } from "@/lib/utils"
import { getExternalInitials } from "@/lib/attendance"
import { LectureDetailDialog } from "./lecture-detail-dialog"
import { AddLectureDialog } from "./add-lecture-dialog"
import { ExternalLibrariesContent } from "./external-libraries-content"
import { LibraryContactLogsDialog } from "./library-contact-logs-dialog"
import { AddLibraryDialog } from "./add-library-dialog"
import { ExternalLibrary } from "@/types/external-library"
import { LecturesMap } from "./lectures-map-wrapper"
import { EventPdfPreviewDialog } from "./event-pdf-preview-dialog"

// ─── Types ────────────────────────────────────────────────────────────────────

const TYPE_META: Record<string, { label: string; color: string }> = {
  lecture:   { label: "Predavanje",            color: "border-purple-400 bg-purple-50 text-purple-700" },
  gathering: { label: "Rodoslovno druženje",  color: "border-teal-400 bg-teal-50 text-teal-700" },
  visit:     { label: "Gostovanje",            color: "border-blue-400 bg-blue-50 text-blue-700" },
  guest:     { label: "Gost predavač",         color: "border-emerald-400 bg-emerald-50 text-emerald-700" },
  workshop:  { label: "Radionica",             color: "border-orange-400 bg-orange-50 text-orange-700" },
  excursion: { label: "Izlet",                 color: "border-sky-400 bg-sky-50 text-sky-700" },
}

const STATUS_META: Record<string, { label: string; dot: string }> = {
  announced: { label: "U najavi",  dot: "bg-amber-500" },
  scheduled: { label: "Zakazano",  dot: "bg-blue-500" },
  completed: { label: "Završeno",  dot: "bg-green-500" },
  cancelled: { label: "Otkazano",  dot: "bg-red-500" },
}

const PAGE_SIZE = 8

// Use the central formatDateLong from @/lib/utils instead of local Date objects
const formatDate = formatDateLong

// ─── Component ────────────────────────────────────────────────────────────────

export function LecturesContent() {
  const { lectures, isLoading, updateLecture } = useLectures()
  const { members } = useMembers()
  const { user } = useAuth()
  const { addLog } = useActivityLog()
  const hasLoggedRef = useRef(false)

  useEffect(() => {
    if (user && !hasLoggedRef.current) {
      hasLoggedRef.current = true
      addLog({
        userId: user.id.toString(),
        userName: user.name,
        userRole: user.role,
        action: 'Pregled predavanja',
        details: `Korisnik ${user.name} je pregledao raspored i popis predavanja`
      })
    }
  }, [user?.id])
  const canEdit = user?.role === "admin" || user?.accessRights?.lectures?.edit === true

  const [search, setSearch] = useState("")
  const [typeFilter, setTypeFilter] = useState("all")
  const [statusFilter, setStatusFilter] = useState("all")
  const [yearFilter, setYearFilter] = useState("all")
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Lecture | null>(null)
  const [pdfPreviewLecture, setPdfPreviewLecture] = useState<Lecture | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [activeTab, setActiveTab] = useState<'lectures' | 'libraries'>('lectures')
  const [viewMode, setViewMode] = useState<'list' | 'map'>('list')
  const [selectedLibrary, setSelectedLibrary] = useState<ExternalLibrary | null>(null)
  const [showAddLibrary, setShowAddLibrary] = useState(false)

  // ── Rename Lecture State
  const [renameLecture, setRenameLecture] = useState<Lecture | null>(null)
  const [newLectureTitleInput, setNewLectureTitleInput] = useState("")
  const [isSavingLectureRename, setIsSavingLectureRename] = useState(false)

  // ── Quick Confirm Exact Date Modal State (za najavljena predavanja)
  const [confirmDateLecture, setConfirmDateLecture] = useState<Lecture | null>(null)
  const [confirmDateValue, setConfirmDateValue] = useState("")
  const [confirmStartTime, setConfirmStartTime] = useState("")
  const [confirmEndTime, setConfirmEndTime] = useState("")
  const [confirmLocation, setConfirmLocation] = useState("")
  const [isConfirmingDate, setIsConfirmingDate] = useState(false)

  const handledLectureQueryRef = useRef(false)
  useEffect(() => {
    if (handledLectureQueryRef.current || lectures.length === 0) return
    if (typeof window === "undefined") return
    const params = new URLSearchParams(window.location.search)
    const targetIdParam = params.get("lectureId")
    if (!targetIdParam) return
    const targetId = Number(targetIdParam)
    if (!Number.isFinite(targetId)) return
    const found = lectures.find(l => l.id === targetId)
    if (found) {
      handledLectureQueryRef.current = true
      setSelected(found)
      if (isLectureAnnouncement(found)) {
        const pm = getLecturePlannedMonth(found)
        if (pm) {
          const [y, m] = pm.split("-").map(Number)
          if (y && m) setCurDate(new Date(y, m - 1, 1))
        }
      }
      params.delete("lectureId")
      const nextSearch = params.toString()
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`
      window.history.replaceState({}, "", nextUrl)
    }
  }, [lectures])

  const handleOpenConfirmDate = (l: Lecture) => {
    const pm = getLecturePlannedMonth(l)
    setConfirmDateLecture(l)
    setConfirmDateValue(getDefaultExactDateForMonth(pm))
    setConfirmStartTime(l.start_time || "")
    setConfirmEndTime(l.end_time || "")
    setConfirmLocation(l.location || "")
  }

  const handleSaveConfirmedDate = async () => {
    if (!confirmDateLecture || !confirmDateValue) return
    setIsConfirmingDate(true)
    try {
      await updateLecture(confirmDateLecture.id, {
        ...confirmDateLecture,
        date: confirmDateValue,
        date_tbd: false,
        planned_month: null,
        status: "scheduled",
        start_time: confirmStartTime || undefined,
        end_time: confirmEndTime || undefined,
        location: confirmLocation || undefined,
      })
      toast.success("Točan datum je postavljen! Predavanje je sada zakazano u redovnom rasporedu.")
      setConfirmDateLecture(null)
    } catch {
      toast.error("Greška pri postavljanju točnog datuma predavanja.")
    } finally {
      setIsConfirmingDate(false)
    }
  }

  const handleOpenRenameLecture = (l: Lecture) => {
    setRenameLecture(l)
    setNewLectureTitleInput(l.title)
  }

  const handleSaveRenameLecture = async () => {
    if (!renameLecture || !newLectureTitleInput.trim()) return
    setIsSavingLectureRename(true)
    try {
      await updateLecture(renameLecture.id, { ...renameLecture, title: newLectureTitleInput.trim() })
      setRenameLecture(null)
    } catch (e) {
      toast.error("Greška pri izmjeni naslova predavanja.")
    } finally {
      setIsSavingLectureRename(false)
    }
  }

  // Calendar State
  const [curDate, setCurDate] = useState(new Date())
  const curYear = curDate.getFullYear()
  const curMonth = curDate.getMonth()

  const years = useMemo(() => {
    const ys = new Set<string>()
    lectures.forEach(l => { const y = l.date?.slice(0, 4); if (y) ys.add(y) })
    return Array.from(ys).sort((a, b) => b.localeCompare(a))
  }, [lectures])

  const announcedLectures = useMemo(() => {
    return lectures
      .filter(l => isLectureAnnouncement(l))
      .sort((a, b) => (getLecturePlannedMonth(a) || a.date || "").localeCompare(getLecturePlannedMonth(b) || b.date || ""))
  }, [lectures])

  const filtered = useMemo(() => lectures.filter(l => {
    const q = search.toLowerCase()
    const isAnn = isLectureAnnouncement(l)
    const s = !search || l.title.toLowerCase().includes(q) ||
      (l.host ?? "").toLowerCase().includes(q) ||
      (l.hosts || []).some(h => h.name.toLowerCase().includes(q)) ||
      (l.external_attendees || []).some(g => g.name.toLowerCase().includes(q)) ||
      (l.city ?? "").toLowerCase().includes(q) ||
      (l.location ?? "").toLowerCase().includes(q) ||
      formatLectureDateDisplay(l).toLowerCase().includes(q) ||
      (isAnn && "najava".includes(q))
    const t = typeFilter === "all" || l.type === typeFilter
    const effectiveStatus = isAnn ? "announced" : l.status
    const st = statusFilter === "all" || effectiveStatus === statusFilter
    const y = yearFilter === "all" || (getLecturePlannedMonth(l) || l.date || "").startsWith(yearFilter)
    return s && t && st && y
  }), [lectures, search, typeFilter, statusFilter, yearFilter])

  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const totalPages = Math.ceil(filtered.length / PAGE_SIZE)
  const hasFilters = search || typeFilter !== "all" || statusFilter !== "all" || yearFilter !== "all"

  // Stats
  const thisYear = new Date().getFullYear().toString()
  const confirmedLectures = lectures.filter(l => !isLectureAnnouncement(l))
  const stats = {
    total: lectures.length,
    thisYear: lectures.filter(l => (getLecturePlannedMonth(l) || l.date || "").startsWith(thisYear)).length,
    announced: announcedLectures.length,
    upcoming: confirmedLectures.filter(l => l.status === "scheduled").length,
    avgAttendance: confirmedLectures.length > 0
      ? Math.round(confirmedLectures.reduce((s, l) => s + (l.attendee_ids?.length || 0) + (l.external_attendees?.length || 0), 0) / confirmedLectures.length)
      : 0,
  }

  const liveLecture = selected ? lectures.find(l => l.id === selected.id) ?? selected : null

  return (
    <main className="flex-1 min-w-0 overflow-auto">
      {/* Header */}
            <DesktopHeaderNav activeItem="lectures" showBar />
      <header className="border-b border-border bg-background/95 backdrop-blur md:sticky md:top-0 md:z-10">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 md:flex-nowrap md:px-8 md:py-4">
          <div className="relative w-full md:w-96">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Pretraži predavanja i gostovanja..."
              className="border-border bg-card pl-10" value={search}
              onChange={e => { setSearch(e.target.value); setPage(1) }} />
          </div>
          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto justify-between md:justify-end">
            <SectionTabsBar
              variant="compact"
              className="w-full md:w-auto"
              value={activeTab}
              onValueChange={v => setActiveTab(v as 'lectures' | 'libraries')}
              ariaLabel="Sekcije predavanja i ustanova"
              tabs={[
                { id: "lectures", label: "Predavanja/druženja", shortLabel: "Predavanja", icon: Calendar },
                { id: "libraries", label: "Knjižnice i ustanove", shortLabel: "Ustanove", icon: Landmark },
              ]}
            />
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={() => { setSearch(""); setTypeFilter("all"); setStatusFilter("all"); setYearFilter("all"); setPage(1) }}
                className="gap-1.5 text-muted-foreground text-xs">
                <X className="h-3.5 w-3.5" /> Poništi filtere
              </Button>
            )}
            {canEdit && (
              <Button className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90 text-xs md:text-sm h-9" 
                onClick={() => activeTab === 'lectures' ? setShowAdd(true) : setShowAddLibrary(true)}>
                <Plus className="h-4 w-4" /> {activeTab === 'lectures' ? 'Novo predavanje / druženje' : 'Nova ustanova'}
              </Button>
            )}
          </div>
        </div>
      </header>

      {activeTab === 'lectures' ? (
        <div className="p-4 md:p-8">
          {/* Title + stats */}
          <div className="mb-6 flex flex-col gap-4 md:mb-8 md:flex-row md:items-start md:justify-between">
            <div>
              <h2 className="font-serif text-2xl font-bold md:text-4xl">Predavanja / druženja i gostovanja</h2>
              <p className="mt-2 max-w-xl text-muted-foreground">
                Evidencija predavanja, rodoslovnih druženja, gostujućih predavača i gostovanja društva.
              </p>
            </div>
            <div className={`grid grid-cols-2 gap-3 ${stats.announced > 0 ? "md:grid-cols-5" : "md:grid-cols-4"}`}>
              {[
                { value: stats.total, label: "Ukupno" },
                { value: stats.thisYear, label: "Ova godina" },
                { value: stats.upcoming, label: "Zakazano" },
                { value: stats.avgAttendance, label: "Prosj. prisutnost" },
              ].map(s => (
                <div key={s.label} className="rounded-lg border border-border bg-card p-4 text-center">
                  <p className="text-2xl font-bold text-accent">{s.value}</p>
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{s.label}</p>
                </div>
              ))}
              {stats.announced > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter(prev => prev === "announced" ? "all" : "announced")
                    setPage(1)
                  }}
                  className={`rounded-lg border p-4 text-center transition-all ${
                    statusFilter === "announced"
                      ? "border-amber-500 bg-amber-100/90 ring-2 ring-amber-400/40"
                      : "border-amber-300 bg-amber-50/80 hover:bg-amber-100/70"
                  }`}
                  title="Kliknite za filtriranje predavanja u najavi"
                >
                  <p className="text-2xl font-bold text-amber-800">{stats.announced}</p>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-900">U najavi</p>
                </button>
              )}
            </div>
          </div>

          {/* Filters */}
          <div className="mb-6 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-end gap-4">
              <div>
                <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">VRSTA</label>
                <Select value={typeFilter} onValueChange={v => { setTypeFilter(v); setPage(1) }}>
                  <SelectTrigger className="w-44 border-border bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Sve vrste</SelectItem>
                    {Object.entries(TYPE_META).map(([v, { label }]) => <SelectItem key={v} value={v}>{label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">STATUS</label>
                <Select value={statusFilter} onValueChange={v => { setStatusFilter(v); setPage(1) }}>
                  <SelectTrigger className="w-36 border-border bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Svi</SelectItem>
                    <SelectItem value="announced">U najavi (bez datuma)</SelectItem>
                    <SelectItem value="scheduled">Zakazano</SelectItem>
                    <SelectItem value="completed">Završeno</SelectItem>
                    <SelectItem value="cancelled">Otkazano</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">GODINA</label>
                <Select value={yearFilter} onValueChange={v => { setYearFilter(v); setPage(1) }}>
                  <SelectTrigger className="w-32 border-border bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Sve godine</SelectItem>
                    {years.map(y => <SelectItem key={y} value={y}>{y}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="ml-auto flex items-center gap-4">
                <div className="text-sm text-muted-foreground">{filtered.length} rezultata</div>
                <div className="flex bg-muted p-1 rounded-lg">
                  <button 
                    onClick={() => setViewMode('list')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all ${viewMode === 'list' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                  >
                    Popis
                  </button>
                  <button 
                    onClick={() => setViewMode('map')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all ${viewMode === 'map' ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                  >
                    Karta
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Content */}
          {isLoading ? (
            <div className="flex flex-col items-center justify-center py-24">
              <Loader2 className="mb-4 h-8 w-8 animate-spin text-muted-foreground" />
              <p className="text-sm text-muted-foreground">Učitavanje…</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
              {/* LEFT: List / Map */}
              <div className="lg:col-span-8 space-y-6">
                {/* Podsjetnik: Predavanja u najavi (bez točnog datuma) */}
                {viewMode === 'list' && announcedLectures.length > 0 && (
                  <div className="rounded-2xl border border-amber-300 bg-amber-50/70 p-4 sm:p-5 shadow-xs space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-white shadow-xs shrink-0">
                          <CalendarClock className="h-4 w-4" />
                        </div>
                        <div>
                          <h3 className="font-serif text-base font-bold text-amber-950">
                            Podsjetnik: Predavanja u najavi ({announcedLectures.length})
                          </h3>
                          <p className="text-xs text-amber-900/80">
                            Dogovorena za određeni mjesec — čekaju potvrdu točnog datuma kako bi prešla u redovni raspored.
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      {announcedLectures.map(l => {
                        const pm = getLecturePlannedMonth(l)
                        const pmShort = formatPlannedMonthShort(pm)
                        const urgency = getAnnouncementUrgency(pm)
                        const typeMeta = TYPE_META[l.type] ?? { label: l.type, color: "border-border bg-card" }
                        const hostLabel = l.hosts && l.hosts.length > 0
                          ? l.hosts.map(h => h.name).join(", ")
                          : l.host

                        return (
                          <div
                            key={l.id}
                            onClick={() => setSelected(l)}
                            className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-amber-200/90 bg-white/95 p-3.5 cursor-pointer hover:border-amber-400 hover:shadow-xs transition-all"
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <div className="flex flex-col items-center justify-center w-12 h-12 rounded-xl border border-dashed border-amber-400 bg-amber-50 text-amber-900 font-bold shrink-0">
                                <span className="text-[10px] uppercase leading-none">{pmShort.shortMonth}</span>
                                <span className="text-xs font-mono leading-tight mt-0.5">{pmShort.year}</span>
                              </div>
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-medium ${typeMeta.color}`}>
                                    {typeMeta.label}
                                  </span>
                                  <span className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-semibold ${urgency.cls}`}>
                                    {urgency.label}
                                  </span>
                                </div>
                                <p className="font-serif text-sm font-bold text-foreground truncate">{l.title}</p>
                                <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                                  <span className="font-medium text-amber-900">{formatPlannedMonthLabel(pm)}</span>
                                  {hostLabel && l.type !== 'gathering' && <span>Predavač: {hostLabel}</span>}
                                  {(l.city || l.location) && (
                                    <span className="inline-flex items-center gap-1">
                                      <MapPin className="h-3 w-3 text-accent" />
                                      {l.location || l.city}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            {canEdit && (
                              <Button
                                type="button"
                                size="sm"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  handleOpenConfirmDate(l)
                                }}
                                className="rounded-full bg-[#1B2B36] hover:bg-[#1B2B36]/90 text-[#F2EFE9] border border-[#CEA369] text-xs font-semibold gap-1.5 shrink-0"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 text-[#CEA369]" />
                                Postavi točan datum
                              </Button>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {viewMode === 'map' ? (
                  <LecturesMap lectures={filtered} onSelectLecture={setSelected} />
                ) : paged.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-24 text-center">
                    <Mic className="mb-4 h-12 w-12 text-muted-foreground/30" />
                    <p className="text-lg font-semibold text-muted-foreground">{hasFilters ? "Nema rezultata" : "Još nema predavanja"}</p>
                  </div>
                ) : (
                  <div className="grid gap-5">
                    {paged.map(lecture => {
                      const isAnnounced = isLectureAnnouncement(lecture)
                      const plannedMonth = getLecturePlannedMonth(lecture)
                      const typeMeta = TYPE_META[lecture.type] ?? { label: lecture.type, color: "border-border bg-card" }
                      const statusMeta = isAnnounced ? STATUS_META.announced : (STATUS_META[lecture.status] ?? STATUS_META.scheduled)
                      const memberAttendees = (lecture.attendee_ids || [])
                        .map(id => members.find(m => m.id === id))
                        .filter(Boolean) as any[]
                      const extAttendees = lecture.external_attendees || []
                      const totalPresent = (lecture.attendee_ids || []).length + extAttendees.length
                      const avatarChips = [
                        ...memberAttendees.map(m => ({
                          key: `m-${m.id}`,
                          initials: m.initials,
                          title: m.name,
                          isExternal: false,
                        })),
                        ...extAttendees.map(g => ({
                          key: `e-${g.id}`,
                          initials: getExternalInitials(g.name),
                          title: `${g.name} (Nije član)`,
                          isExternal: true,
                        })),
                      ]
                      const visibleChips = avatarChips.slice(0, 4)
                      const extra = Math.max(0, totalPresent - visibleChips.length)

                      return (
                        <div key={lecture.id} onClick={() => setSelected(lecture)}
                          className={`group cursor-pointer rounded-xl border p-5 transition-all hover:shadow-md ${
                            isAnnounced
                              ? "border-amber-300/80 bg-amber-50/25 hover:border-amber-400"
                              : "border-border bg-card hover:border-accent/40"
                          }`}>
                          <div className="mb-3 flex items-start justify-between gap-3">
                            <div className="flex-1">
                              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                                <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${typeMeta.color}`}>
                                  {typeMeta.label}
                                </span>
                                {isAnnounced && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-100 px-2.5 py-0.5 text-[10px] font-semibold text-amber-900">
                                    <CalendarClock className="h-2.5 w-2.5" />
                                    U najavi • {formatPlannedMonthLabel(plannedMonth)}
                                  </span>
                                )}
                                {lecture.notification_sent_at && (
                                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-medium text-emerald-700">
                                    <Mail className="h-2.5 w-2.5" /> Obavijest poslana
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <h3 className="font-serif text-lg font-bold leading-tight group-hover:text-accent transition-colors">{lecture.title}</h3>
                                {canEdit && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      handleOpenRenameLecture(lecture)
                                    }}
                                    className="p-1 rounded text-muted-foreground/40 hover:text-accent hover:bg-accent/10 transition-colors opacity-80 group-hover:opacity-100"
                                    title="Izmijeni naslov predavanja / druženja"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                              {lecture.type !== 'gathering' && ((lecture.hosts && lecture.hosts.length > 0) || lecture.host) && (
                                <p className="mt-0.5 text-sm text-muted-foreground">
                                  Predavač: <span className="font-medium text-foreground">
                                    {lecture.hosts && lecture.hosts.length > 0 
                                      ? lecture.hosts.map(h => h.name).join(", ") 
                                      : lecture.host}
                                  </span>
                                </p>
                              )}
                            </div>
                            <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium`}>
                              <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dot}`} />
                              <span className="text-muted-foreground">{statusMeta.label}</span>
                            </span>
                          </div>

                          <div className="mb-3 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                            <span className={`flex items-center gap-1.5 ${isAnnounced ? "font-medium text-amber-900" : ""}`}>
                              {isAnnounced ? <CalendarClock className="h-3.5 w-3.5 text-amber-600" /> : <Calendar className="h-3.5 w-3.5" />}
                              {formatLectureDateDisplay(lecture)}
                            </span>
                            {lecture.start_time && <span className="flex items-center gap-1.5"><Clock className="h-3.5 w-3.5" />{lecture.start_time}{lecture.end_time && `–${lecture.end_time}`}</span>}
                            {(lecture.city || lecture.location) && (
                              <span className="flex items-center gap-1.5">
                                <MapPin className="h-3.5 w-3.5 text-accent" />
                                {lecture.city && lecture.location && !lecture.location.toLowerCase().includes(lecture.city.toLowerCase())
                                  ? <><strong className="font-semibold text-foreground">{lecture.city}</strong> ({lecture.location})</>
                                  : (lecture.location || lecture.city)}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-4">
                              <div className="flex items-center gap-2">
                                <div className="flex -space-x-2">
                                  {visibleChips.map(chip => (
                                    <Avatar
                                      key={chip.key}
                                      className={`h-7 w-7 border-2 ${chip.isExternal ? "border-violet-200" : "border-card"}`}
                                      title={chip.title}
                                    >
                                      <AvatarFallback
                                        className={`text-[10px] ${
                                          chip.isExternal ? "bg-violet-600 text-white font-bold" : "bg-secondary"
                                        }`}
                                      >
                                        {chip.initials}
                                      </AvatarFallback>
                                    </Avatar>
                                  ))}
                                  {extra > 0 && <div className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-card bg-secondary text-[10px] font-medium">+{extra}</div>}
                                </div>
                                {totalPresent > 0 && (
                                  <Badge variant="secondary" className="bg-green-50 text-green-700 hover:bg-green-50 border-green-100/50 gap-1 px-2 py-0.5 h-6">
                                    <Users className="h-3 w-3" />
                                    <span className="text-[10px] font-bold">{totalPresent}</span>
                                    <span className="text-[10px]">prisutnih</span>
                                  </Badge>
                                )}
                                {extAttendees.length > 0 && (
                                  <Badge
                                    variant="secondary"
                                    className="bg-violet-100 text-violet-800 hover:bg-violet-100 border-violet-300 gap-1 px-2 py-0.5 h-6"
                                    title={`Vanjske osobe (nisu članovi): ${extAttendees.map(g => g.name).join(", ")}`}
                                  >
                                    <span className="text-[10px] font-bold">{extAttendees.length} nije član</span>
                                  </Badge>
                                )}
                              </div>

                              {/* Attachments Indicators */}
                              {(lecture.attachments || []).length > 0 && (
                                <div className="flex items-center gap-2.5 border-l border-border pl-4">
                                  {((lecture.attachments || []).filter(a => a.fileType === 'image').length > 0) && (
                                    <Badge variant="secondary" className="bg-blue-50 text-blue-700 hover:bg-blue-50 border-blue-100/50 gap-1 px-1.5 py-0.5 h-6">
                                      <ImageIcon className="h-3 w-3" />
                                      <span className="text-[10px] font-bold">{(lecture.attachments || []).filter(a => a.fileType === 'image').length}</span>
                                    </Badge>
                                  )}
                                  {((lecture.attachments || []).filter(a => a.fileType !== 'image').length > 0) && (
                                    <Badge variant="secondary" className="bg-amber-50 text-amber-700 hover:bg-amber-50 border-amber-100/50 gap-1 px-1.5 py-0.5 h-6">
                                      <Paperclip className="h-3 w-3" />
                                      <span className="text-[10px] font-bold">{(lecture.attachments || []).filter(a => a.fileType !== 'image').length}</span>
                                    </Badge>
                                  )}
                                  {lecture.youtube_url && (
                                    <Badge variant="secondary" className="bg-red-50 text-red-600 hover:bg-red-50 border-red-100/50 gap-1 px-1.5 py-0.5 h-6">
                                      <Youtube className="h-3 w-3" />
                                      <span className="text-[10px] font-bold">Video</span>
                                    </Badge>
                                  )}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center gap-2">
                              {isAnnounced && canEdit && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    handleOpenConfirmDate(lecture)
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full border border-amber-400 bg-amber-100 px-2.5 py-1 text-[11px] font-bold text-amber-950 hover:bg-amber-200 transition-colors"
                                  title="Postavi točan datum predavanja"
                                >
                                  <CheckCircle2 className="h-3 w-3 text-amber-800" /> Postavi datum
                                </button>
                              )}
                              {lecture.drive_folder_url && (
                                <a
                                  href={lecture.drive_folder_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"
                                  title="Otvori Google Drive mapu događaja"
                                >
                                  <FolderOpen className="h-3 w-3" /> Drive mapa
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={e => {
                                  e.stopPropagation()
                                  setPdfPreviewLecture(lecture)
                                }}
                                title="Generiraj A4 PDF izvještaj sa svim podacima za pregled ili ispis"
                                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white shadow-sm hover:bg-rose-700 transition-colors"
                              >
                                <FileText className="h-3.5 w-3.5" />
                                PDF
                              </button>
                              <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-accent transition-colors" />
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                {/* Pagination */}
                {viewMode === 'list' && totalPages > 1 && (
                  <div className="flex items-center justify-between pt-4">
                    <p className="text-sm text-muted-foreground">Strana <span className="font-medium">{page}</span> od <span className="font-medium">{totalPages}</span></p>
                    <div className="flex items-center gap-1">
                      <button disabled={page === 1} onClick={() => setPage(p => p - 1)} className="rounded p-2 hover:bg-secondary disabled:opacity-40"><ChevronLeft className="h-4 w-4" /></button>
                      <button disabled={page === totalPages} onClick={() => setPage(p => p + 1)} className="rounded p-2 hover:bg-secondary disabled:opacity-40"><ChevronRight className="h-4 w-4" /></button>
                    </div>
                  </div>
                )}
              </div>

              {/* RIGHT: Calendar Widget */}
              <div className="lg:col-span-4 space-y-6">
                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-serif text-lg font-bold capitalize">
                      {new Date(curYear, curMonth).toLocaleDateString("hr-HR", { month: "long", year: "numeric" })}
                    </h3>
                    <div className="flex gap-1">
                      <button onClick={() => setCurDate(new Date(curYear, curMonth - 1, 1))} className="p-1 hover:bg-secondary rounded"><ChevronLeft className="h-4 w-4" /></button>
                      <button onClick={() => setCurDate(new Date(curYear, curMonth + 1, 1))} className="p-1 hover:bg-secondary rounded"><ChevronRight className="h-4 w-4" /></button>
                    </div>
                  </div>

                  <div className="grid grid-cols-7 mb-2">
                    {["P", "U", "S", "Č", "P", "S", "N"].map((d, i) => (
                      <div key={`${d}-${i}`} className="text-center text-[10px] font-bold text-muted-foreground uppercase">{d}</div>
                    ))}
                  </div>
                  <div className="grid grid-cols-7 gap-px bg-border border border-border rounded-lg overflow-hidden">
                    {Array.from({ length: 42 }).map((_, i) => {
                      const firstDay = new Date(curYear, curMonth, 1).getDay()
                      const offset = firstDay === 0 ? 6 : firstDay - 1
                      const date = new Date(curYear, curMonth, i - offset + 1)
                      const isCurrentMonth = date.getMonth() === curMonth
                      const isToday = date.toDateString() === new Date().toDateString()
                      
                      const y = date.getFullYear()
                      const m = String(date.getMonth() + 1).padStart(2, '0')
                      const d = String(date.getDate()).padStart(2, '0')
                      const dateStr = `${y}-${m}-${d}`
                      
                      const dayLectures = lectures.filter(l => l.date === dateStr)

                      if (!isCurrentMonth && i >= 35 && date.getDate() < 7) return null
                      if (!isCurrentMonth && i < 7 && date.getDate() > 20) return (
                        <div key={i} className="bg-muted/5 h-10" />
                      )

                      return (
                        <div key={i} className={`h-12 bg-card relative p-1 group transition-colors ${!isCurrentMonth ? "opacity-20" : ""}`}>
                          <span className={`text-[10px] font-medium ${isToday ? "flex h-5 w-5 items-center justify-center bg-accent text-accent-foreground rounded-full" : "text-muted-foreground"}`}>
                            {date.getDate()}
                          </span>
                          <div className="mt-1 flex flex-wrap gap-0.5">
                            {dayLectures.map(l => (
                              <div key={l.id} title={l.title} onClick={() => setSelected(l)}
                                className={`h-1.5 w-1.5 rounded-full cursor-pointer hover:scale-125 transition-transform ${l.type === 'lecture' ? 'bg-purple-500' : l.type === 'gathering' ? 'bg-teal-500' : l.type === 'visit' ? 'bg-blue-500' : l.type === 'guest' ? 'bg-emerald-500' : l.type === 'excursion' ? 'bg-sky-500' : 'bg-orange-500'}`} />
                            ))}
                          </div>
                        </div>
                      )
                    }).filter(Boolean)}
                  </div>

                  {/* Predavanja u najavi za trenutno prikazani mjesec u kalendaru */}
                  {(() => {
                    const monthKey = `${curYear}-${String(curMonth + 1).padStart(2, '0')}`
                    const monthAnnouncements = lectures.filter(
                      l => isLectureAnnouncement(l) && getLecturePlannedMonth(l) === monthKey
                    )
                    if (monthAnnouncements.length === 0) return null
                    return (
                      <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50/80 p-3 space-y-2">
                        <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-900">
                          <CalendarClock className="h-3.5 w-3.5 text-amber-700" />
                          U najavi za ovaj mjesec (bez točnog datuma):
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {monthAnnouncements.map(l => (
                            <button
                              key={l.id}
                              type="button"
                              onClick={() => setSelected(l)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-left text-xs font-medium text-amber-950 hover:bg-amber-100 transition-colors"
                            >
                              <span className="h-2 w-2 rounded-full bg-amber-500 shrink-0" />
                              <span className="truncate max-w-[190px]">{l.title}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )
                  })()}

                  <div className="mt-4 space-y-2 border-t border-border pt-4">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-3">Legenda</p>
                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-purple-500" /> Predavanje</div>
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-teal-500" /> Rodoslovno druženje</div>
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-blue-500" /> Gostovanje</div>
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-orange-500" /> Radionica</div>
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Gost predavač</div>
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-sky-500" /> Izlet</div>
                      <div className="col-span-2 flex items-center gap-1.5 text-amber-900 font-medium"><span className="h-2 w-2 rounded-full bg-amber-500" /> U najavi (okvirni mjesec)</div>
                    </div>
                  </div>
                </div>

                {/* Tips / Info */}
                <div className="rounded-xl bg-accent/5 p-4 border border-accent/10">
                  <p className="text-xs text-muted-foreground italic">
                    Kliknite na točkicu u kalendaru za brzi pregled detalja predavanja ili druženja na taj dan.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <ExternalLibrariesContent search={search} onSelect={setSelectedLibrary} />
      )}

      {liveLecture && <LectureDetailDialog lecture={liveLecture} onClose={() => setSelected(null)} />}
      {pdfPreviewLecture && (
        <EventPdfPreviewDialog
          type="lecture"
          id={pdfPreviewLecture.id}
          title={pdfPreviewLecture.title}
          onClose={() => setPdfPreviewLecture(null)}
        />
      )}
      {showAdd && <AddLectureDialog onClose={() => setShowAdd(false)} />}
      {selectedLibrary && <LibraryContactLogsDialog library={selectedLibrary} onClose={() => setSelectedLibrary(null)} />}
      {showAddLibrary && <AddLibraryDialog onClose={() => setShowAddLibrary(false)} />}

      {/* Dijalog za brzu potvrdu točnog datuma najavljenog predavanja */}
      {confirmDateLecture && (
        <Dialog open={!!confirmDateLecture} onOpenChange={(open) => !open && setConfirmDateLecture(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-foreground font-serif text-lg">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Postavljanje točnog datuma predavanja
              </DialogTitle>
              <DialogDescription className="text-xs">
                Predavanje „{confirmDateLecture.title}” trenutno je u najavi za{" "}
                <strong>{formatPlannedMonthLabel(getLecturePlannedMonth(confirmDateLecture))}</strong>. Postavite točan datum kako bi ušlo u redovni raspored i kalendar.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div>
                <Label htmlFor="confirm-exact-date" className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5 block">
                  Točan datum održavanja *
                </Label>
                <Input
                  id="confirm-exact-date"
                  type="date"
                  value={confirmDateValue}
                  onChange={(e) => setConfirmDateValue(e.target.value)}
                  className="font-medium text-sm"
                  autoFocus
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5 block">
                    Početak
                  </Label>
                  <TimeInput24h value={confirmStartTime} onChange={setConfirmStartTime} />
                </div>
                <div>
                  <Label className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5 block">
                    Završetak
                  </Label>
                  <TimeInput24h value={confirmEndTime} onChange={setConfirmEndTime} />
                </div>
              </div>
              <div>
                <Label htmlFor="confirm-location" className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5 block">
                  Lokacija / dvorana
                </Label>
                <Input
                  id="confirm-location"
                  value={confirmLocation}
                  onChange={(e) => setConfirmLocation(e.target.value)}
                  placeholder="Dvorana, ustanova ili adresa..."
                  className="text-sm"
                />
              </div>
            </div>
            <DialogFooter className="gap-2">
              <CloseActionButton label="Odustani" onClick={() => setConfirmDateLecture(null)} />
              <SaveActionButton
                label="Potvrdi datum i zakaži"
                loading={isConfirmingDate}
                disabled={isConfirmingDate || !confirmDateValue}
                onClick={handleSaveConfirmedDate}
              />
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Dijalog za brzu izmjenu naslova predavanja / druženja */}
      {renameLecture && (
        <Dialog open={!!renameLecture} onOpenChange={(open) => !open && setRenameLecture(null)}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-foreground font-serif text-lg">
                <Pencil className="h-4 w-4 text-accent" />
                Izmjena naslova predavanja / druženja
              </DialogTitle>
              <DialogDescription className="text-xs">
                Uredite postojeći naslov ovog predavanja ili druženja.
              </DialogDescription>
            </DialogHeader>
            <div className="py-3">
              <Label htmlFor="rename-lecture-title" className="text-xs font-semibold text-muted-foreground mb-1.5 block">
                Naslov predavanja
              </Label>
              <Input
                id="rename-lecture-title"
                value={newLectureTitleInput}
                onChange={(e) => setNewLectureTitleInput(e.target.value)}
                placeholder="Unesite naslov predavanja / druženja..."
                className="font-medium text-sm"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveRenameLecture()
                }}
              />
            </div>
            <DialogFooter className="gap-2">
              <CloseActionButton label="Odustani" onClick={() => setRenameLecture(null)} />
              <SaveActionButton
                label="Spremi naslov"
                loading={isSavingLectureRename}
                disabled={isSavingLectureRename || !newLectureTitleInput.trim()}
                onClick={handleSaveRenameLecture}
              />
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </main>
  )
}
