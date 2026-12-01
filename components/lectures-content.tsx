"use client"

import { DesktopHeaderNav } from "@/components/desktop-header-nav"

import { useState, useMemo, useEffect, useRef } from "react"
import { toast } from "sonner"
import {
  Search, Plus, Calendar, Clock, MapPin, Users, Paperclip, Image as ImageIcon,
  ChevronLeft, ChevronRight, Loader2, Mic, X, Youtube, Mail, FileText, Pencil, Save, RefreshCw, Landmark, FolderOpen, CloudUpload
} from "lucide-react"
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
import { EventsDriveMigrationModal } from "./events-drive-migration-modal"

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
  scheduled: { label: "Zakazano",  dot: "bg-blue-500" },
  completed: { label: "Završeno",  dot: "bg-green-500" },
  cancelled: { label: "Otkazano",  dot: "bg-red-500" },
}

const PAGE_SIZE = 8

// Use the central formatDateLong from @/lib/utils instead of local Date objects
const formatDate = formatDateLong

// ─── Component ────────────────────────────────────────────────────────────────

export function LecturesContent() {
  const { lectures, isLoading, updateLecture, refreshLectures } = useLectures()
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
  const isAdmin = user?.role === "admin"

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
  const [driveMigrationOpen, setDriveMigrationOpen] = useState(false)

  // ── Rename Lecture State
  const [renameLecture, setRenameLecture] = useState<Lecture | null>(null)
  const [newLectureTitleInput, setNewLectureTitleInput] = useState("")
  const [isSavingLectureRename, setIsSavingLectureRename] = useState(false)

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

  const filtered = useMemo(() => lectures.filter(l => {
    const q = search.toLowerCase()
    const s = !search || l.title.toLowerCase().includes(q) ||
      (l.host ?? "").toLowerCase().includes(q) ||
      (l.hosts || []).some(h => h.name.toLowerCase().includes(q)) ||
      (l.external_attendees || []).some(g => g.name.toLowerCase().includes(q)) ||
      (l.city ?? "").toLowerCase().includes(q) ||
      (l.location ?? "").toLowerCase().includes(q)
    const t = typeFilter === "all" || l.type === typeFilter
    const st = statusFilter === "all" || l.status === statusFilter
    const y = yearFilter === "all" || l.date?.startsWith(yearFilter)
    return s && t && st && y
  }), [lectures, search, typeFilter, statusFilter, yearFilter])

  const paged = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const totalPages = Math.ceil(filtered.length / PAGE_SIZE)
  const hasFilters = search || typeFilter !== "all" || statusFilter !== "all" || yearFilter !== "all"

  // Stats
  const thisYear = new Date().getFullYear().toString()
  const stats = {
    total: lectures.length,
    thisYear: lectures.filter(l => l.date?.startsWith(thisYear)).length,
    upcoming: lectures.filter(l => l.status === "scheduled").length,
    avgAttendance: lectures.length > 0
      ? Math.round(lectures.reduce((s, l) => s + (l.attendee_ids?.length || 0) + (l.external_attendees?.length || 0), 0) / lectures.length)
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
            {isAdmin && activeTab === 'lectures' && (
              <Button
                variant="outline"
                className="gap-2 border-emerald-300 bg-emerald-50/70 text-emerald-900 hover:bg-emerald-100 font-semibold text-xs md:text-sm h-9"
                onClick={() => setDriveMigrationOpen(true)}
                title="Analiziraj i prebaci postojeće slike i priloge predavanja i gostovanja u mapu SJEDNICE I PREDAVANJA na Google Driveu"
              >
                <CloudUpload className="h-4 w-4" />
                Migracija na Drive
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
            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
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
                      const typeMeta = TYPE_META[lecture.type] ?? { label: lecture.type, color: "border-border bg-card" }
                      const statusMeta = STATUS_META[lecture.status] ?? STATUS_META.scheduled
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
                          className="group cursor-pointer rounded-xl border border-border bg-card p-5 transition-all hover:border-accent/40 hover:shadow-md">
                          <div className="mb-3 flex items-start justify-between gap-3">
                            <div className="flex-1">
                              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                                <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${typeMeta.color}`}>
                                  {typeMeta.label}
                                </span>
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
                            <span className="flex items-center gap-1.5"><Calendar className="h-3.5 w-3.5" />{formatDate(lecture.date)}</span>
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

                  <div className="mt-4 space-y-2 border-t border-border pt-4">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-3">Legenda</p>
                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-purple-500" /> Predavanje</div>
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-teal-500" /> Rodoslovno druženje</div>
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-blue-500" /> Gostovanje</div>
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-orange-500" /> Radionica</div>
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" /> Gost predavač</div>
                      <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-sky-500" /> Izlet</div>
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
      {isAdmin && (
        <EventsDriveMigrationModal
          open={driveMigrationOpen}
          defaultScope="lecture"
          user={user}
          onClose={() => setDriveMigrationOpen(false)}
          onCompleted={() => {
            refreshLectures()
          }}
        />
      )}
      {selectedLibrary && <LibraryContactLogsDialog library={selectedLibrary} onClose={() => setSelectedLibrary(null)} />}
      {showAddLibrary && <AddLibraryDialog onClose={() => setShowAddLibrary(false)} />}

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
