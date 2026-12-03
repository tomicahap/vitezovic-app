"use client"

import { useState, useRef, useEffect } from "react"
import { toast } from "sonner"
import { confirmAction } from "@/components/ui/confirm-dialog"
import {
  X, Calendar, CalendarClock, Clock, MapPin, Users, Paperclip, Plus,
  Trash2, Check, CheckCircle, CheckCircle2, Image, File, FileType2, Download, Save, Search, ZoomIn, User, Youtube, ExternalLink, Mail, FileText, Pencil, FolderOpen, Loader2, AlertTriangle
} from "lucide-react"
import { EventPdfPreviewDialog } from "./event-pdf-preview-dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { useLectures, Lecture } from "@/contexts/lectures-context"
import { useMembers } from "@/contexts/members-context"
import { useAuth } from "@/contexts/auth-context"
import { useSettings } from "@/contexts/settings-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import { formatInvitationDateTime } from "@/components/invitation-preview-dialog"
import { TimeInput24h } from "@/components/ui/time-input-24h"
import { Linkify } from "./linkify"
import { BoardNotificationDialog } from "@/components/board-notification-dialog"
import { ExternalAttendeesPanel } from "@/components/external-attendees-panel"
import { getExternalInitials, type ExternalAttendee } from "@/lib/attendance"
import {
  CloseActionButton,
  DeleteActionButton,
  FinishActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"
import { SectionTabsBar, type SectionTabItem } from "@/components/ui/section-tabs"

import { generateId, formatDateLong, formatDateDMY, isMandateActive, isBoardMember, getMemberDisplayRole } from "@/lib/utils"
import { CROATIA_CITY_NAMES, inferCityFromLocationOrTitle } from "@/lib/croatia-cities"
import {
  CROATIAN_MONTHS,
  formatLectureDateDisplay,
  formatPlannedMonthLabel,
  getAnnouncementUrgency,
  getDefaultAnnouncementMonth,
  getDefaultExactDateForMonth,
  getLecturePlannedMonth,
  isLectureAnnouncement,
} from "@/lib/lecture-schedule"
import { ChevronDown } from "lucide-react"

const TYPE_LABELS: Record<string, string> = {
  lecture: "Predavanje",
  gathering: "Rodoslovno druženje",
  visit: "Gostovanje",
  guest: "Gost predavač",
  workshop: "Radionica",
  excursion: "Izlet / ekskurzija",
}

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  announced: { label: "U najavi", cls: "bg-amber-100 text-amber-800 border border-amber-300" },
  scheduled: { label: "Zakazano", cls: "bg-blue-100 text-blue-700" },
  completed: { label: "Završeno", cls: "bg-green-100 text-green-700" },
  cancelled: { label: "Otkazano", cls: "bg-red-100 text-red-700" },
}

function Lightbox({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  useEffect(() => {
    const fn = (e: KeyboardEvent) => { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", fn)
    return () => window.removeEventListener("keydown", fn)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90" onClick={onClose}>
      <button className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white" onClick={onClose}><X className="h-5 w-5" /></button>
      <img src={url} alt={name} onClick={e => e.stopPropagation()} className="max-h-[85vh] max-w-[90vw] rounded-lg object-contain shadow-2xl" />
    </div>
  )
}

type Tab = "details" | "attendance" | "attachments" | "notifications"

export function LectureDetailDialog({ lecture: initial, onClose }: { lecture: Lecture; onClose: () => void }) {
  const { updateLecture, deleteLecture, refreshLectures } = useLectures()
  const { members } = useMembers()
  const { user } = useAuth()
  const { settings } = useSettings()
  const { logs, addLog } = useActivityLog()
  const hasLoggedRef = useRef(false)

  useEffect(() => {
    if (user && !hasLoggedRef.current) {
      hasLoggedRef.current = true
      addLog({
        userId: user.id.toString(),
        userName: user.name,
        userRole: user.role,
        action: 'Pregled predavanja',
        details: `Korisnik ${user.name} je otvorio predavanje: "${initial.title}"`
      })
    }
  }, [user?.id, initial.id])
  const [lecture, setLecture] = useState<Lecture>(initial)
  const loadedIdRef = useRef<number>(initial.id)
  const isSuperAdmin = user?.role === "admin"
  const isAdmin = user?.role === "admin" || user?.role === "moderator"
  const canEdit = isAdmin || user?.accessRights?.lectures?.edit === true
  const canNotify = isAdmin || user?.accessRights?.lectures?.edit === true
  const isCompleted = lecture.status === "completed"
  const [tab, setTab] = useState<Tab>("details")
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [ensuringDriveFolder, setEnsuringDriveFolder] = useState(false)
  const [attendeeSearch, setAttendeeSearch] = useState("")
  const [lightbox, setLightbox] = useState<{ url: string; name: string } | null>(null)
  const [showLocDrop, setShowLocDrop] = useState(false)
  const [showCityDrop, setShowCityDrop] = useState(false)
  const [hostSearch, setHostSearch] = useState("")
  const [showHostDrop, setShowHostDrop] = useState(false)
  const [notificationRecipients, setNotificationRecipients] = useState<number[]>([])
  const [recipientSearch, setRecipientSearch] = useState("")
  const [isSendingNotification, setIsSendingNotification] = useState(false)
  const [notificationSent, setNotificationSent] = useState(false)
  const [showNotificationDialog, setShowNotificationDialog] = useState(false)
  const [showPdfPreview, setShowPdfPreview] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const [confirmExactDate, setConfirmExactDate] = useState(() =>
    getDefaultExactDateForMonth(getLecturePlannedMonth(initial))
  )
  const [confirmStartTime, setConfirmStartTime] = useState(initial.start_time || "")
  const [confirmEndTime, setConfirmEndTime] = useState(initial.end_time || "")
  const [isConfirmingDate, setIsConfirmingDate] = useState(false)

  useEffect(() => {
    if (loadedIdRef.current !== initial.id) {
      loadedIdRef.current = initial.id
      setLecture(initial)
      setIsDirty(false)
      setConfirmExactDate(getDefaultExactDateForMonth(getLecturePlannedMonth(initial)))
      setConfirmStartTime(initial.start_time || "")
      setConfirmEndTime(initial.end_time || "")
    } else {
      setLecture(prev => ({
        ...prev,
        attachments: initial.attachments ?? prev.attachments,
        drive_folder_id: initial.drive_folder_id ?? prev.drive_folder_id,
        drive_folder_url: initial.drive_folder_url ?? prev.drive_folder_url,
        notification_sent_at: initial.notification_sent_at ?? prev.notification_sent_at,
        notification_recipients: initial.notification_recipients ?? prev.notification_recipients,
      }))
    }
  }, [initial])

  function patch(updates: Partial<Lecture>) {
    setLecture(prev => {
      const next = { ...prev, ...updates }
      if ((updates.location !== undefined || updates.title !== undefined) && !(prev.city || "").trim()) {
        const inferred = inferCityFromLocationOrTitle(next.location, next.title)
        if (inferred) next.city = inferred
      }
      return next
    })
    setIsDirty(true)
  }

  async function handleSave() {
    const isAnn = isLectureAnnouncement(lecture)
    if (isAnn) {
      const pm = getLecturePlannedMonth(lecture)
      if (!pm || !/^\d{4}-\d{2}$/.test(pm)) {
        toast.error("Odaberite valjani mjesec i godinu za najavu predavanja.")
        return
      }
    } else if (!/^\d{4}-\d{2}-\d{2}/.test(String(lecture.date || "").trim())) {
      toast.error("Unesite točan datum predavanja (YYYY-MM-DD).")
      return
    }
    setIsSaving(true)
    await updateLecture(lecture.id, lecture)
    setIsSaving(false)
    setIsDirty(false)
  }

  async function handleConfirmExactDate() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(confirmExactDate)) {
      toast.error("Odaberite točan datum održavanja predavanja.")
      return
    }
    setIsConfirmingDate(true)
    try {
      const updatedPayload: Lecture = {
        ...lecture,
        date: confirmExactDate,
        date_tbd: false,
        planned_month: null,
        status: "scheduled",
        start_time: confirmStartTime || lecture.start_time || undefined,
        end_time: confirmEndTime || lecture.end_time || undefined,
      }
      await updateLecture(lecture.id, updatedPayload)
      setLecture(updatedPayload)
      setIsDirty(false)
      await refreshLectures()
      toast.success("Točan datum je potvrđen! Predavanje sada podliježe svim redovnim pravilima.")
    } catch {
      toast.error("Greška pri potvrdi točnog datuma.")
    } finally {
      setIsConfirmingDate(false)
    }
  }

  async function handleDelete() {
    if (!(await confirmAction("Sigurno želiš obrisati ovo predavanje / druženje?"))) return
    await deleteLecture(lecture.id)
    onClose()
  }

  const hasInitializedNotificationsRef = useRef(false)

  const selectOnlyBoard = () => {
    const boardIds = (members || []).filter(m => m && !m.doNotContact && m.email && isBoardMember(m)).map(m => m.id)
    setNotificationRecipients(boardIds)
  }

  const selectAllRecipients = () => {
    const allIds = (members || []).filter(m => m && !m.doNotContact && m.email).map(m => m.id)
    setNotificationRecipients(allIds)
  }

  const clearAllRecipients = () => {
    setNotificationRecipients([])
  }

  useEffect(() => {
    if (!hasInitializedNotificationsRef.current && members && members.length > 0) {
      hasInitializedNotificationsRef.current = true
      const boardIds = members.filter(m => m && !m.doNotContact && m.email && isBoardMember(m)).map(m => m.id)
      setNotificationRecipients(boardIds.length > 0 ? boardIds : members.filter(m => m && !m.doNotContact && m.email).map(m => m.id))
    }
  }, [members])

  function toggleRecipient(id: number) {
    const target = members.find(m => m.id === id)
    if (target?.doNotContact) return
    setNotificationRecipients(prev => 
      prev.includes(id) ? prev.filter(r => r !== id) : [...prev, id]
    )
  }

  // Attendance
  const activeMembers = (members || []).filter(m => Boolean(m && (m.status === "active" || (lecture.attendee_ids || []).includes(m.id))))
  const filteredMembers = attendeeSearch.trim()
    ? activeMembers.filter(m => (m.name || "").toLowerCase().includes(attendeeSearch.toLowerCase()))
    : activeMembers

  const grouped = filteredMembers.reduce<Record<string, typeof filteredMembers>>((acc, m) => {
    const parts = m.name.trim().split(/\s+/)
    const letter = (parts[parts.length - 1]?.[0] ?? m.name[0] ?? "?").toUpperCase()
    acc[letter] = acc[letter] ?? []
    acc[letter].push(m)
    return acc
  }, {})

  function toggleAttendee(id: number) {
    const curr = lecture.attendee_ids || []
    patch({ attendee_ids: curr.includes(id) ? curr.filter(x => x !== id) : [...curr, id] })
  }

  // Attachments
  function getEventAuthHeaders(): Record<string, string> {
    if (!user) return {}
    return {
      "x-user-id": String(user.id ?? ""),
      "x-user-role": String(user.role ?? ""),
      "x-user-email": String(user.email ?? ""),
    }
  }

  async function handleEnsureDriveFolder() {
    if (ensuringDriveFolder) return
    setEnsuringDriveFolder(true)
    try {
      const res = await fetch("/api/events/drive", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...getEventAuthHeaders() },
        body: JSON.stringify({
          action: "ensure-folder",
          entityType: "lecture",
          entityId: lecture.id,
          actor: user ? { id: user.id, name: user.name, role: user.role, email: user.email } : undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.error) {
        throw new Error(data.error || "Nije moguće kreirati Google Drive mapu.")
      }
      setLecture(prev => ({
        ...prev,
        drive_folder_id: data.folderId || prev.drive_folder_id,
        drive_folder_url: data.folderUrl || prev.drive_folder_url,
      }))
      await refreshLectures()
      toast.success(`Google Drive mapa je spremna („${data.folderName || lecture.title}”).`)
    } catch (e: any) {
      toast.error(e?.message || "Greška pri povezivanju s Google Driveom.")
    } finally {
      setEnsuringDriveFolder(false)
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files
    if (!files || files.length === 0) return
    setUploading(true)
    try {
      let uploadedCount = 0
      let duplicateCount = 0
      let latestAttachments = lecture.attachments || []
      let nextFolderId = lecture.drive_folder_id
      let nextFolderUrl = lecture.drive_folder_url

      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const form = new FormData()
        form.append("file", file)
        form.append("entityType", "lecture")
        form.append("entityId", String(lecture.id))
        const res = await fetch("/api/events/upload", {
          method: "POST",
          headers: getEventAuthHeaders(),
          body: form,
        })
        const data = await res.json().catch(() => ({}))
        if (res.ok && data.success) {
          if (data.duplicate) duplicateCount++
          else uploadedCount++
          if (Array.isArray(data.attachments)) latestAttachments = data.attachments
          if (data.drive_folder_id) nextFolderId = data.drive_folder_id
          if (data.drive_folder_url) nextFolderUrl = data.drive_folder_url
        } else {
          toast.error(data.error || `Greška pri uploadu datoteke "${file.name}".`)
        }
      }

      if (uploadedCount > 0 || duplicateCount > 0) {
        setLecture(prev => ({
          ...prev,
          attachments: latestAttachments,
          drive_folder_id: nextFolderId,
          drive_folder_url: nextFolderUrl,
        }))
        await refreshLectures()
        if (uploadedCount > 0) {
          toast.success(`Preneseno na Google Drive (${uploadedCount} ${uploadedCount === 1 ? "datoteka" : "datoteke/a"}).`)
        } else if (duplicateCount > 0) {
          toast.info("Odabrana datoteka već postoji na ovom događaju.")
        }
      }
    } catch {
      toast.error("Greška pri prijenosu datoteke na Google Drive.")
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ""
    }
  }

  const externalAttendees = lecture.external_attendees || []
  const memberCount = (lecture.attendee_ids || []).length
  const externalCount = externalAttendees.length
  const count = memberCount + externalCount
  const attachCount = (lecture.attachments || []).length
  const isAnnounced = isLectureAnnouncement(lecture)
  const plannedMonth = getLecturePlannedMonth(lecture)
  const statusMeta = isAnnounced ? STATUS_LABELS.announced : (STATUS_LABELS[lecture.status] || STATUS_LABELS.scheduled)

  function addExternalAttendee(guest: ExternalAttendee) {
    const curr = lecture.external_attendees || []
    if (curr.some((g) => g.name.trim().toLowerCase() === guest.name.trim().toLowerCase())) return
    patch({ external_attendees: [...curr, guest] })
  }

  function removeExternalAttendee(guestId: string) {
    const curr = lecture.external_attendees || []
    patch({ external_attendees: curr.filter((g) => g.id !== guestId) })
  }

  const tabs: SectionTabItem<Tab>[] = [
    { id: "details", label: "Detalji", icon: FileText },
    { id: "attendance", label: "Prisutnost", icon: Users, count },
    { id: "attachments", label: "Prilozi", icon: Paperclip, count: attachCount },
    ...(canNotify
      ? [
          {
            id: "notifications" as Tab,
            label: "Obavijesti",
            icon: Mail,
            hasDot: Boolean(lecture.notification_sent_at),
          },
        ]
      : []),
  ]

  return (
    <>
      {lightbox && <Lightbox url={lightbox.url} name={lightbox.name} onClose={() => setLightbox(null)} />}
      <div className="fixed inset-0 z-50 md:z-[35] md:left-[var(--sidebar-width,220px)] md:top-[52px] flex flex-col bg-background md:border-l md:border-border shadow-xl transition-[left] duration-200">

        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-border bg-card px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex-1 min-w-0 pr-1 sm:pr-4">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="border-accent bg-accent/10 text-accent text-xs">
                {TYPE_LABELS[lecture.type] ?? lecture.type}
              </Badge>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${statusMeta.cls}`}>{statusMeta.label}</span>
              {(lecture.notification_sent_at || (logs || []).some(l => l.details?.includes(`[ID:lecture:${lecture.id}]`))) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 border border-emerald-200 shadow-xs">
                  <CheckCircle className="h-3 w-3 text-emerald-600" />
                  Obavijest poslana {lecture.notification_sent_at ? formatInvitationDateTime(lecture.notification_sent_at) : ''}
                </span>
              )}
              {lecture.drive_folder_url && (
                <a
                  href={lecture.drive_folder_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-bold text-emerald-800 border border-emerald-300 hover:bg-emerald-100 transition-colors"
                  title="Otvori podmapu u SJEDNICE I PREDAVANJA na Google Driveu"
                >
                  <FolderOpen className="h-3 w-3" /> Google Drive mapa
                </a>
              )}
            </div>
            {canEdit ? (
              <div className="flex items-center gap-2 group/title mt-0.5">
                <input 
                  value={lecture.title} 
                  onChange={e => patch({ title: e.target.value })}
                  className="w-full bg-transparent font-serif text-lg sm:text-xl md:text-2xl font-bold leading-tight outline-none placeholder:text-muted-foreground/50 border-b border-transparent hover:border-border/60 focus:border-accent transition-colors py-0.5 rounded px-1 -ml-1 focus:bg-background/90"
                  placeholder="Naslov predavanja / druženja..." 
                  title="Kliknite za izmjenu naslova predavanja"
                />
                <Pencil className="h-4 w-4 text-muted-foreground/40 group-hover/title:text-accent transition-colors flex-shrink-0" />
              </div>
            ) : (
              <h2 className="font-serif text-lg sm:text-2xl font-bold leading-tight">{lecture.title}</h2>
            )}
            
            <div className="mt-1.5 flex flex-wrap items-center gap-2 sm:gap-3 text-xs sm:text-sm text-muted-foreground">
              <span className={`flex items-center gap-1 ${isAnnounced ? "font-semibold text-amber-900" : ""}`}>
                {isAnnounced ? <CalendarClock className="h-3.5 w-3.5 text-amber-600" /> : <Calendar className="h-3.5 w-3.5" />}
                {formatLectureDateDisplay(lecture)}
              </span>
              {lecture.start_time && <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{lecture.start_time}{lecture.end_time && `–${lecture.end_time}`}</span>}
              {(lecture.city || lecture.location) && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-accent" />
                  {lecture.city && lecture.location && !lecture.location.toLowerCase().includes(lecture.city.toLowerCase())
                    ? `${lecture.city} • ${lecture.location}`
                    : (lecture.location || lecture.city)}
                </span>
              )}
              {lecture.type !== 'gathering' && ((lecture.hosts && lecture.hosts.length > 0) || lecture.host) && (
                <span className="flex items-center gap-1">
                  <User className="h-3.5 w-3.5" />
                  {lecture.hosts && lecture.hosts.length > 0 
                    ? lecture.hosts.map(h => h.name).join(", ") 
                    : lecture.host}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={async () => {
                if (isDirty) await handleSave()
                setShowPdfPreview(true)
              }}
              title="Generiraj A4 PDF izvještaj sa svim podacima za pregled ili ispis"
              className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-3 py-1.5 text-xs font-bold text-white shadow-sm hover:bg-rose-700 transition-colors min-h-[36px]"
            >
              <FileText className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">PDF izvještaj</span>
              <span className="sm:hidden">PDF</span>
            </button>
            <button
              onClick={onClose}
              aria-label="Zatvori prozor"
              title="Zatvori prozor"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 hover:text-slate-950 shadow-2xs transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Tabs */}
        <SectionTabsBar
          variant="detail"
          tabs={tabs}
          value={tab}
          onValueChange={setTab}
          ariaLabel="Sekcije predavanja i gostovanja"
        />

        {/* Body */}
        <div className="flex-1 overflow-y-auto">

          {tab === "details" && (
            <div className="space-y-5 p-4 sm:p-6">
              {isAnnounced && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50/85 p-4 shadow-xs space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-start gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-white shrink-0">
                        <CalendarClock className="h-4 w-4" />
                      </div>
                      <div>
                        <h4 className="text-sm font-bold text-amber-950">
                          Podsjetnik: Predavanje je u najavi za {formatPlannedMonthLabel(plannedMonth)}
                        </h4>
                        <p className="text-xs text-amber-900/85 mt-0.5">
                          Dok ne postavite točan datum, predavanje stoji kao podsjetnik na Nadzornoj ploči i u modulu Predavanja te nije uvršteno u službena izvješća niti u pozive članovima.
                        </p>
                      </div>
                    </div>
                    <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${getAnnouncementUrgency(plannedMonth).cls}`}>
                      {getAnnouncementUrgency(plannedMonth).label}
                    </span>
                  </div>
                  {canEdit && (
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end pt-2 border-t border-amber-200/80">
                      <div>
                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-amber-950">
                          Točan datum *
                        </label>
                        <Input
                          type="date"
                          value={confirmExactDate}
                          onChange={e => setConfirmExactDate(e.target.value)}
                          className="h-9 bg-white border-amber-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-amber-950">
                          Početak
                        </label>
                        <TimeInput24h value={confirmStartTime} onChange={setConfirmStartTime} />
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-amber-950">
                          Završetak
                        </label>
                        <TimeInput24h value={confirmEndTime} onChange={setConfirmEndTime} />
                      </div>
                      <div className="flex justify-end">
                        <FinishActionButton
                          type="button"
                          size="sm"
                          label="Postavi točan datum i zakaži"
                          loading={isConfirmingDate}
                          disabled={isConfirmingDate || !confirmExactDate}
                          onClick={handleConfirmExactDate}
                          className="w-full sm:w-auto"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {lecture.youtube_url && (
                <div className="rounded-xl border border-red-100 bg-red-50/40 p-4 flex items-center justify-between shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-100 text-red-600">
                      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M23.498 6.163a3.003 3.003 0 0 0-2.11-2.107C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.388.511a3.002 3.002 0 0 0-2.11 2.107C0 8.053 0 12 0 12s0 3.947.502 5.837a3.003 3.003 0 0 0 2.11 2.107C4.495 20.455 12 20.455 12 20.455s7.505 0 9.388-.511a3.002 3.002 0 0 0 2.11 2.107C24 15.947 24 12 24 12s0-3.947-.502-5.837zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                      </svg>
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Video snimka predavanja</h4>
                      <p className="text-[11px] text-muted-foreground mt-0.5 truncate">Snimka predavanja je dostupna na YouTubeu</p>
                    </div>
                  </div>
                  <a
                    href={lecture.youtube_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-700 transition-colors shadow-sm shrink-0"
                  >
                    Gledaj snimku
                  </a>
                </div>
              )}
              {canEdit && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Naslov</label>
                    <Input
                      type="text"
                      value={lecture.title ?? ""}
                      onChange={e => patch({ title: e.target.value })}
                      disabled={!canEdit}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60"
                    />
                  </div>

                  {/* Preklopnik termina: Točan datum ili U najavi (samo mjesec) */}
                  <div className="sm:col-span-2 rounded-xl border border-border bg-secondary/20 p-3 space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const nextDate = /^\d{4}-\d{2}-\d{2}/.test(String(lecture.date || ""))
                            ? lecture.date
                            : getDefaultExactDateForMonth(plannedMonth)
                          patch({
                            date_tbd: false,
                            planned_month: null,
                            date: nextDate,
                            status: lecture.status === "announced" ? "scheduled" : lecture.status,
                          })
                        }}
                        className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                          !isAnnounced
                            ? "border-[#1B2B36] bg-[#1B2B36] text-[#F2EFE9] shadow-xs"
                            : "border-border bg-background text-muted-foreground hover:bg-secondary/60"
                        }`}
                      >
                        <Calendar className="h-3.5 w-3.5" />
                        Točan datum
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const fallbackYm = getDefaultAnnouncementMonth()
                          const pm = plannedMonth || `${fallbackYm.year}-${fallbackYm.month}`
                          patch({
                            date_tbd: true,
                            planned_month: pm,
                            date: pm,
                            status: "announced",
                          })
                        }}
                        className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                          isAnnounced
                            ? "border-amber-500 bg-amber-100 text-amber-950 shadow-xs ring-1 ring-amber-400/50"
                            : "border-border bg-background text-muted-foreground hover:bg-amber-50/70"
                        }`}
                      >
                        <CalendarClock className="h-3.5 w-3.5" />
                        U najavi (samo mjesec)
                      </button>
                    </div>

                    {isAnnounced ? (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {(() => {
                          const fallbackYm = getDefaultAnnouncementMonth()
                          const pm = plannedMonth || `${fallbackYm.year}-${fallbackYm.month}`
                          const [pmY, pmM] = pm.split("-")
                          const baseYear = new Date().getFullYear()
                          const yrList = Array.from({ length: 6 }, (_, i) => String(baseYear - 1 + i))
                          if (pmY && !yrList.includes(pmY)) yrList.unshift(pmY)
                          return (
                            <>
                              <div>
                                <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                                  Planirani mjesec
                                </label>
                                <select
                                  value={pmM || fallbackYm.month}
                                  onChange={e => {
                                    const nextPm = `${pmY || fallbackYm.year}-${e.target.value}`
                                    patch({ date_tbd: true, planned_month: nextPm, date: nextPm, status: "announced" })
                                  }}
                                  className="w-full rounded-lg border border-amber-300 bg-background px-3 py-2 text-sm font-medium focus:outline-none focus:ring-1 focus:ring-amber-400"
                                >
                                  {CROATIAN_MONTHS.map(m => (
                                    <option key={m.value} value={m.value}>{m.label}</option>
                                  ))}
                                </select>
                              </div>
                              <div>
                                <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                                  Godina
                                </label>
                                <select
                                  value={pmY || fallbackYm.year}
                                  onChange={e => {
                                    const nextPm = `${e.target.value}-${pmM || fallbackYm.month}`
                                    patch({ date_tbd: true, planned_month: nextPm, date: nextPm, status: "announced" })
                                  }}
                                  className="w-full rounded-lg border border-amber-300 bg-background px-3 py-2 text-sm font-medium focus:outline-none focus:ring-1 focus:ring-amber-400"
                                >
                                  {yrList.map(y => (
                                    <option key={y} value={y}>{y}</option>
                                  ))}
                                </select>
                              </div>
                            </>
                          )
                        })()}
                      </div>
                    ) : (
                      <div>
                        <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Datum</label>
                        <Input
                          type="date"
                          value={/^\d{4}-\d{2}-\d{2}/.test(String(lecture.date || "")) ? String(lecture.date).slice(0, 10) : ""}
                          onChange={e => patch({ date: e.target.value, date_tbd: false, planned_month: null })}
                          disabled={!canEdit}
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60"
                        />
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Početak</label>
                    <TimeInput24h
                      value={lecture.start_time ?? ""}
                      onChange={v => patch({ start_time: v })}
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Završetak</label>
                    <TimeInput24h
                      value={lecture.end_time ?? ""}
                      onChange={v => patch({ end_time: v })}
                    />
                  </div>


                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">YouTube link predavanja</label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <input value={lecture.youtube_url ?? ""} onChange={e => patch({ youtube_url: e.target.value })}
                          disabled={!canEdit}
                          placeholder="https://www.youtube.com/watch?v=..."
                          className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60" />
                        <Youtube className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-red-600 opacity-50" />
                      </div>
                      {lecture.youtube_url && (
                        <a href={lecture.youtube_url} target="_blank" rel="noopener noreferrer" 
                          className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition-colors">
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      )}
                    </div>
                  </div>

                  {lecture.type !== 'gathering' && (
                    <div className="col-span-2 space-y-2">
                      <label className="block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Predavači / gosti</label>
                      <div className="flex flex-wrap gap-2 mb-2">
                        {(lecture.hosts || []).map((h, i) => (
                          <Badge key={i} variant="secondary" className="gap-1 py-1 px-2">
                            {h.name}
                            {canEdit && (
                              <button onClick={() => patch({ hosts: (lecture.hosts || []).filter((_, idx) => idx !== i) })} className="hover:text-red-500">
                                <X className="h-3 w-3" />
                              </button>
                            )}
                          </Badge>
                        ))}
                        {!(lecture.hosts && lecture.hosts.length > 0) && !lecture.host && (
                          <span className="text-xs text-muted-foreground italic">Nema upisanih predavača.</span>
                        )}
                        {lecture.host && !(lecture.hosts && lecture.hosts.length > 0) && (
                          <Badge variant="outline" className="opacity-70">{lecture.host} (stari zapis)</Badge>
                        )}
                      </div>
                      
                      {canEdit && (
                        <div className="relative">
                          <div className="flex gap-2">
                            <div className="relative flex-1">
                              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                              <input 
                                value={hostSearch} 
                                onChange={e => { setHostSearch(e.target.value); setShowHostDrop(true) }}
                                onFocus={() => setShowHostDrop(true)}
                                placeholder="Pretraži članove ili upiši ime..."
                                className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-1 focus:ring-accent"
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && hostSearch.trim()) {
                                    e.preventDefault();
                                    patch({ hosts: [...(lecture.hosts || []), { name: hostSearch.trim() }] });
                                    setHostSearch("");
                                    setShowHostDrop(false);
                                  }
                                }}
                              />
                            </div>
                            <Button 
                              type="button" 
                              variant="secondary" 
                              size="sm"
                              disabled={!hostSearch.trim()}
                              onClick={() => {
                                patch({ hosts: [...(lecture.hosts || []), { name: hostSearch.trim() }] });
                                setHostSearch("");
                                setShowHostDrop(false);
                              }}
                            >
                              Dodaj ručno
                            </Button>
                          </div>
                          
                          {showHostDrop && hostSearch.trim() && (
                            <div className="absolute z-[60] mt-1 w-full max-h-48 overflow-y-auto rounded-lg border border-border bg-background shadow-xl">
                              {members
                                .filter(m => m.name.toLowerCase().includes(hostSearch.toLowerCase()))
                                .slice(0, 5)
                                .map(m => (
                                  <button
                                    key={m.id}
                                    className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-secondary"
                                    onClick={() => {
                                      patch({ hosts: [...(lecture.hosts || []), { name: m.name, memberId: m.id }] });
                                      setHostSearch("");
                                      setShowHostDrop(false);
                                    }}
                                  >
                                    <Avatar className="h-6 w-6">
                                      <AvatarFallback className="text-[8px]">{m.initials}</AvatarFallback>
                                    </Avatar>
                                    <span>{m.name}</span>
                                  </button>
                                ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Vrsta</label>
                    <select value={lecture.type} onChange={e => patch({ type: e.target.value })}
                      disabled={!canEdit}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60">
                      {Object.entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Status</label>
                    <select
                      value={isAnnounced ? "announced" : lecture.status}
                      onChange={e => {
                        const nextStatus = e.target.value as Lecture["status"]
                        if (nextStatus === "announced") {
                          const fallbackYm = getDefaultAnnouncementMonth()
                          const pm = plannedMonth || `${fallbackYm.year}-${fallbackYm.month}`
                          patch({ status: "announced", date_tbd: true, planned_month: pm, date: pm })
                        } else {
                          const nextDate = /^\d{4}-\d{2}-\d{2}/.test(String(lecture.date || ""))
                            ? lecture.date
                            : getDefaultExactDateForMonth(plannedMonth)
                          patch({ status: nextStatus, date_tbd: false, planned_month: null, date: nextDate })
                        }
                      }}
                      disabled={!canEdit}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60"
                    >
                      <option value="announced">U najavi (čeka se datum)</option>
                      <option value="scheduled">Zakazano</option>
                      <option value="completed">Završeno</option>
                      <option value="cancelled">Otkazano</option>
                    </select>
                  </div>

                  <div className="relative">
                    <label className="mb-1 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      <MapPin className="h-3 w-3 text-accent" /> Grad / Mjesto (za kartu)
                    </label>
                    <div className="relative">
                      <input
                        value={lecture.city ?? ""}
                        onChange={e => { patch({ city: e.target.value }); setShowCityDrop(true) }}
                        disabled={!canEdit}
                        onFocus={() => canEdit && setShowCityDrop(true)}
                        onBlur={() => setTimeout(() => setShowCityDrop(false), 150)}
                        placeholder="npr. Zagreb, Pakrac, Varaždin..."
                        className="w-full rounded-lg border border-border bg-background px-3 py-2 pr-8 text-sm focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60"
                      />
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => setShowCityDrop(v => !v)}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2"
                        >
                          <ChevronDown className="h-4 w-4 text-muted-foreground" />
                        </button>
                      )}
                      {showCityDrop && canEdit && (
                        <div className="absolute z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-border bg-background shadow-lg">
                          {CROATIA_CITY_NAMES.filter(c =>
                            !(lecture.city || "").trim() || c.toLowerCase().includes((lecture.city || "").trim().toLowerCase())
                          ).map(c => (
                            <button
                              key={c}
                              type="button"
                              onMouseDown={() => { patch({ city: c }); setShowCityDrop(false) }}
                              className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-secondary"
                            >
                              <MapPin className="h-3.5 w-3.5 text-accent" />
                              <span>{c}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="relative">
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Lokacija / Dvorana / Adresa</label>
                    <input value={lecture.location ?? ""} onChange={e => patch({ location: e.target.value })}
                      disabled={!canEdit}
                      onFocus={() => canEdit && settings.meetingLocations.length > 0 && setShowLocDrop(true)}
                      onBlur={() => setTimeout(() => setShowLocDrop(false), 150)}
                      placeholder="Upišite ili odaberite dvoranu..."
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60" />
                    {showLocDrop && settings.meetingLocations.length > 0 && (
                      <div className="absolute z-50 mt-1 w-full rounded-lg border border-border bg-background shadow-lg">
                        {settings.meetingLocations.map(loc => (
                          <button key={loc} type="button" onMouseDown={() => { patch({ location: loc }); setShowLocDrop(false) }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-secondary">
                            <MapPin className="h-3.5 w-3.5 text-muted-foreground" />{loc}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="mb-2 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Opis / bilješke</label>
                {canEdit ? (
                  <textarea value={lecture.description ?? ""} onChange={e => patch({ description: e.target.value })}
                    rows={8} placeholder="Sažetak sadržaja, napomene..."
                    className="w-full resize-none rounded-lg border border-border bg-background px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-1 focus:ring-accent disabled:opacity-60" />
                ) : (
                  <div className="min-h-[120px] whitespace-pre-wrap rounded-lg border border-border bg-secondary/30 p-4 text-sm leading-relaxed text-muted-foreground">
                    {lecture.description ? <Linkify text={lecture.description} /> : <span className="italic">Bez opisa.</span>}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "attendance" && (
            <div className="flex flex-col h-full bg-secondary/5">
              <div className="border-b border-border bg-background p-6">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold">Popis prisutnih</h3>
                    <p className="text-xs text-muted-foreground">
                      {memberCount} od {activeMembers.length} članova prisutno
                      {externalCount > 0 && (
                        <span className="font-semibold text-violet-700"> • +{externalCount} nije član</span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-bold text-green-700 shadow-sm border border-green-200">
                      {count} PRISUTNO
                    </span>
                    {externalCount > 0 && (
                      <span className="rounded-full bg-violet-100 px-3 py-1 text-sm font-bold text-violet-800 shadow-sm border border-violet-300">
                        {externalCount} NIJE ČLAN
                      </span>
                    )}
                  </div>
                </div>

                <div className="mb-4 flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <span className="h-2.5 w-2.5 rounded-full bg-accent" />
                    Član društva
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-violet-900">
                    <span className="h-2.5 w-2.5 rounded-full bg-violet-600" />
                    Nije član (vanjska osoba)
                  </span>
                </div>

                <div className="mb-6 rounded-xl border border-accent/20 bg-accent/5 p-4">
                  <p className="mb-3 text-[10px] font-bold uppercase tracking-widest text-accent">Brzi pregled prisutnih:</p>
                  <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto pr-1">
                    {count > 0 ? (
                      <>
                        {(lecture.attendee_ids || []).map(id => {
                          const m = members.find(mem => mem.id === id)
                          if (!m) return null
                          const role = getMemberDisplayRole(m, lecture.date)
                          return (
                            <Badge key={id} variant="secondary" className="bg-white border-accent/20 text-foreground py-1 px-2.5 gap-1.5 shadow-sm">
                              <Avatar className="h-4 w-4">
                                <AvatarFallback className="bg-accent text-[8px] text-accent-foreground">{m.initials}</AvatarFallback>
                              </Avatar>
                              <span className="font-medium">{m.name}</span>
                              {role && role !== "Član" && (
                                <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[9px] font-semibold text-accent leading-none">
                                  {role}
                                </span>
                              )}
                            </Badge>
                          )
                        })}
                        {externalAttendees.map(guest => (
                          <Badge
                            key={guest.id}
                            variant="secondary"
                            className="bg-violet-50 border-violet-300 text-violet-950 py-1 px-2.5 gap-1.5 shadow-sm"
                            title={guest.note ? `${guest.name} (Nije član • ${guest.note})` : `${guest.name} (Nije član)`}
                          >
                            <Avatar className="h-4 w-4">
                              <AvatarFallback className="bg-violet-600 text-[8px] text-white font-bold">
                                {getExternalInitials(guest.name)}
                              </AvatarFallback>
                            </Avatar>
                            <span className="font-semibold">{guest.name}</span>
                            <span className="rounded bg-violet-200/80 px-1.5 py-0.5 text-[9px] font-bold text-violet-900 leading-none">
                              Nije član
                            </span>
                            {guest.note && (
                              <span className="text-[10px] text-violet-800/80 max-w-[140px] truncate">
                                ({guest.note})
                              </span>
                            )}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => removeExternalAttendee(guest.id)}
                                aria-label={`Ukloni ${guest.name}`}
                                className="ml-0.5 rounded-full p-0.5 text-violet-700 hover:bg-violet-200 hover:text-violet-950"
                              >
                                <X className="h-2.5 w-2.5" />
                              </button>
                            )}
                          </Badge>
                        ))}
                      </>
                    ) : (
                      <p className="text-sm text-muted-foreground italic">Nema evidentiranih prisutnih.</p>
                    )}
                  </div>
                </div>

                <div className="mb-4 h-2.5 overflow-hidden rounded-full bg-secondary">
                  <div className="h-full rounded-full bg-accent transition-all shadow-sm" style={{ width: `${activeMembers.length ? (memberCount / activeMembers.length) * 100 : 0}%` }} />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input value={attendeeSearch} onChange={e => setAttendeeSearch(e.target.value)} placeholder="Pretraži članove ili upiši ime nove osobe..."
                      className="w-full rounded-lg border border-border bg-background py-2 pl-10 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent/20" />
                  </div>
                  {canEdit && (
                    <div className="flex gap-2">
                      <Button variant="ghost" size="sm" onClick={() => patch({ attendee_ids: activeMembers.map(m => m.id) })}
                        className="text-[10px] font-bold uppercase tracking-wider text-accent">ODABERI SVE ČLANOVE</Button>
                      <Button variant="ghost" size="sm" onClick={() => patch({ attendee_ids: [] })}
                        className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        {externalCount > 0 ? "PONIŠTI ČLANOVE" : "PONIŠTI"}
                      </Button>
                    </div>
                  )}
                </div>

                {canEdit &&
                  attendeeSearch.trim().length >= 2 &&
                  !activeMembers.some(m => (m.name || "").trim().toLowerCase() === attendeeSearch.trim().toLowerCase()) &&
                  !externalAttendees.some(g => g.name.trim().toLowerCase() === attendeeSearch.trim().toLowerCase()) && (
                    <button
                      type="button"
                      onClick={() => {
                        addExternalAttendee({ id: `ext-${generateId()}`, name: attendeeSearch.trim() })
                        setAttendeeSearch("")
                      }}
                      className="mt-2.5 inline-flex items-center gap-1.5 rounded-full border border-violet-300 bg-violet-50 hover:bg-violet-100 px-3 py-1.5 text-xs font-semibold text-violet-900 transition-colors"
                    >
                      <Plus className="h-3.5 w-3.5 text-violet-700" />
                      Dodaj „{attendeeSearch.trim()}” kao vanjsku osobu (nije član)
                    </button>
                  )}
              </div>

              <div className="flex-1 overflow-y-auto p-6 pt-4">
                <ExternalAttendeesPanel
                  externalAttendees={externalAttendees}
                  members={members}
                  canEdit={canEdit}
                  onAdd={addExternalAttendee}
                  onRemove={removeExternalAttendee}
                />

                {activeMembers.length === 0 ? (
                  <p className="text-sm text-muted-foreground italic text-center py-8">Nema aktivnih članova u sustavu.</p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                    {Object.keys(grouped).sort().map(letter => (
                      <div key={letter} className="col-span-1 md:col-span-2">
                        <div className="sticky top-0 z-10 -mx-6 mb-2 bg-secondary/30 px-6 py-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground backdrop-blur-sm">{letter}</div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                          {grouped[letter].map(member => {
                            const present = (lecture.attendee_ids || []).includes(member.id)
                            return (
                              <button key={member.id} onClick={() => canEdit && toggleAttendee(member.id)}
                                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-all ${present ? "border-accent bg-accent/10 shadow-sm" : "border-border/50 bg-background hover:border-accent/30 hover:bg-secondary/20"} ${!canEdit ? "cursor-default opacity-80" : "cursor-pointer"}`}>
                                <Avatar className="h-8 w-8 border border-border">
                                  <AvatarFallback className={`text-xs ${present ? "bg-accent text-accent-foreground" : "bg-muted"}`}>{member.initials}</AvatarFallback>
                                </Avatar>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <p className="truncate text-xs font-semibold">{member.name}</p>
                                    {(() => {
                                      const role = getMemberDisplayRole(member, lecture.date)
                                      if (!role || role === "Član") return null
                                      return (
                                        <span className="rounded bg-accent/15 px-1.5 py-0.5 text-[9px] font-semibold text-accent leading-none">
                                          {role}
                                        </span>
                                      )
                                    })()}
                                  </div>
                                  <p className="truncate text-[10px] text-muted-foreground">{member.email}</p>
                                </div>
                                <div className={`flex h-4 w-4 items-center justify-center rounded-full border ${present ? "border-accent bg-accent text-white" : "border-muted-foreground/30"}`}>
                                  {present && <Check className="h-2.5 w-2.5" />}
                                </div>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === "attachments" && (
            <div className="p-6 space-y-4">
              {/* Google Drive mapa događaja */}
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <FolderOpen className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="text-xs min-w-0">
                    <p className="font-bold text-emerald-950">Google Drive mapa događaja („SJEDNICE I PREDAVANJA”)</p>
                    {lecture.drive_folder_url ? (
                      <p className="text-[11px] text-emerald-900/80 truncate">
                        Sve nove slike i dokumenti spremaju se izravno u ovu privatnu mapu na Google Driveu.
                      </p>
                    ) : (
                      <p className="text-[11px] text-muted-foreground">
                        Podmapa na Google Driveu još nije povezana (kreira se automatski pri prijenosu datoteka).
                      </p>
                    )}
                  </div>
                </div>
                {lecture.drive_folder_url ? (
                  <a
                    href={lecture.drive_folder_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 px-3 py-1.5 text-xs font-bold shadow-2xs shrink-0"
                  >
                    <ExternalLink className="h-3.5 w-3.5" /> Otvori mapu na Driveu
                  </a>
                ) : canEdit ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={ensuringDriveFolder}
                    onClick={handleEnsureDriveFolder}
                    className="rounded-full h-8 text-xs border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-100 font-bold"
                  >
                    {ensuringDriveFolder ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    ) : (
                      <FolderOpen className="h-3.5 w-3.5 mr-1.5" />
                    )}
                    Kreiraj Google Drive mapu
                  </Button>
                ) : null}
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold">Priložene datoteke i slike</p>
                  <p className="text-xs text-muted-foreground">Slike, PDF, Word, Excel, PowerPoint, ZIP (maks. 50 MB — pohrana izravno na Google Drive)</p>
                </div>
                {canEdit && (
                  <Button variant="outline" size="sm" className="gap-2" onClick={() => fileRef.current?.click()} disabled={uploading}>
                    {uploading ? <><Loader2 className="h-4 w-4 animate-spin" /> Prijenos na Drive…</> : <><Plus className="h-4 w-4" /> Dodaj</>}
                  </Button>
                )}
                <input ref={fileRef} type="file" className="hidden" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.txt,.csv,.zip" multiple onChange={handleFileUpload} />
              </div>
              {attachCount === 0 ? (
                <div className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border py-12 text-center hover:border-accent transition-colors"
                  onClick={() => canEdit && fileRef.current?.click()}>
                  <Paperclip className="mb-3 h-8 w-8 text-muted-foreground/40" />
                  <p className="text-sm text-muted-foreground">{canEdit ? "Klikni za dodavanje slike ili datoteke" : "Nema priloženih datoteka"}</p>
                  <p className="mt-1 text-xs text-muted-foreground/60">Slike, PDF, Word, Excel, PowerPoint, ZIP • maks. 50 MB</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {(lecture.attachments || []).filter(a => a.fileType === "image").length > 0 && (
                    <div className="mb-4 grid grid-cols-3 gap-2">
                      {(lecture.attachments || []).filter(a => a.fileType === "image").map(att => (
                        <div key={att.id} className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-secondary">
                          <img src={att.url} alt={att.name} className="h-full w-full object-cover cursor-pointer" onClick={() => setLightbox({ url: att.url, name: att.name })} />
                          <div className="absolute top-1.5 left-1.5">
                            <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded border shadow-2xs ${
                              att.driveFileId
                                ? "bg-emerald-50/95 text-emerald-800 border-emerald-200"
                                : "bg-white/90 text-slate-600 border-slate-200"
                            }`}>
                              {att.driveFileId ? "Drive" : "Server"}
                            </span>
                          </div>
                          <div className="absolute inset-0 flex items-center justify-center gap-1 opacity-0 group-hover:opacity-100 bg-black/40 transition-opacity">
                            <button onClick={() => setLightbox({ url: att.url, name: att.name })} className="rounded-full bg-white/90 p-1.5" title="Povećaj sliku"><ZoomIn className="h-3.5 w-3.5" /></button>
                            {att.driveWebViewLink && (
                              <a href={att.driveWebViewLink} target="_blank" rel="noopener noreferrer" className="rounded-full bg-white/90 p-1.5 text-emerald-800" title="Otvori na Google Driveu"><ExternalLink className="h-3.5 w-3.5" /></a>
                            )}
                            {canEdit && <button onClick={() => patch({ attachments: (lecture.attachments || []).filter(a => a.id !== att.id) })} className="rounded-full bg-red-500 p-1.5 text-white" title="Ukloni sliku"><Trash2 className="h-3.5 w-3.5" /></button>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {(lecture.attachments || []).filter(a => a.fileType !== "image").map(att => {
                    const isDriveAtt = Boolean(att.driveFileId)
                    const downloadHref = isDriveAtt
                      ? `${att.url}${String(att.url || "").includes("?") ? "&" : "?"}download=1`
                      : att.url
                    return (
                    <div key={att.id} className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3">
                      <File className="h-5 w-5 text-muted-foreground" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <a href={att.url} target="_blank" rel="noopener noreferrer" className="truncate text-sm font-medium hover:underline">
                            {att.name}
                          </a>
                          <span className={`shrink-0 text-[9px] font-bold px-1.5 py-0.5 rounded border ${
                            isDriveAtt
                              ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                              : "bg-slate-100 text-slate-600 border-slate-200"
                          }`}>
                            {isDriveAtt ? "Drive" : "Server"}
                          </span>
                        </div>
                      </div>
                      {att.driveWebViewLink && (
                        <a href={att.driveWebViewLink} target="_blank" rel="noopener noreferrer" className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-50" title="Otvori na Google Driveu"><ExternalLink className="h-4 w-4" /></a>
                      )}
                      <a href={downloadHref} target="_blank" rel="noopener noreferrer" download={att.name} className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary" title="Preuzmi"><Download className="h-4 w-4" /></a>
                      {canEdit && <button onClick={() => patch({ attachments: (lecture.attachments || []).filter(a => a.id !== att.id) })} className="rounded-lg p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600" title="Ukloni"><Trash2 className="h-4 w-4" /></button>}
                    </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {tab === "notifications" && canNotify && (
            <div className="flex flex-col h-full">
              <div className="p-6 border-b border-border bg-secondary/10">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-lg font-bold">{lecture.type === "gathering" ? "Obavijesti o rodoslovnom druženju" : "Obavijesti o predavanju"}</h3>
                    <p className="text-xs text-muted-foreground mt-1">
                      {lecture.status === 'completed'
                        ? "Pošalji obavijest o održanom predavanju i sažetak odabranim članovima."
                        : "Pošalji e-mail poziv i obavijest o zakazanom predavanju odabranim članovima."}
                    </p>
                  </div>
                  <Button 
                    onClick={() => {
                      if (isAnnounced) {
                        toast.error("Prije slanja službenog poziva postavite točan datum predavanja.")
                        return
                      }
                      if (notificationRecipients.length === 0) {
                        toast.error("Odaberite barem jednog primatelja.");
                        return;
                      }
                      setShowNotificationDialog(true);
                    }} 
                    disabled={isAnnounced || notificationRecipients.length === 0}
                    className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
                  >
                    <Mail className="h-4 w-4" />
                    {lecture.status === 'completed' ? "Pregledaj i pošalji sažetak" : "Pregledaj i pošalji poziv"}
                  </Button>
                </div>
                {isAnnounced && (
                  <div className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs text-amber-950">
                      <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Predavanje je u najavi za {formatPlannedMonthLabel(plannedMonth)} (nema točan datum)</p>
                        <p className="text-amber-900/85 mt-0.5">
                          Službene pozivnice članovima mogu se slati tek nakon što postavite točan datum održavanja.
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setTab("details")}
                      className="rounded-full border-amber-400 bg-white text-amber-950 hover:bg-amber-100 text-xs font-bold"
                    >
                      Postavi točan datum u Detaljima
                    </Button>
                  </div>
                )}
                {notificationSent && (
                  <div className="mt-4 p-3 bg-green-50 border border-green-200 text-green-700 text-sm rounded-lg flex items-center gap-2">
                    <Check className="h-4 w-4" /> Obavijesti su uspješno poslane i trajno zabilježene u sustavu.
                  </div>
                )}

                {/* Trajna evidencija poslanih obavijesti isključivo za ovaj predmet (ID: {lecture.id}) */}
                {(() => {
                  let storedRecipients: Array<{ name: string; email: string; sentAt?: string; sentBy?: string }> = [];
                  try {
                    if (lecture.notification_recipients) {
                      storedRecipients = typeof lecture.notification_recipients === 'string'
                        ? JSON.parse(lecture.notification_recipients)
                        : lecture.notification_recipients;
                    }
                  } catch {}

                  const relevantLogs = (logs || []).filter(l => 
                    Boolean(lecture.id && l.details && l.details.includes(`[ID:lecture:${lecture.id}]`))
                  );

                  if (!lecture.notification_sent_at && relevantLogs.length === 0) return null;

                  return (
                    <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50/80 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-950 flex items-center gap-1.5 uppercase tracking-wider">
                          <CheckCircle className="h-4 w-4 text-emerald-600" /> Evidencija poslanih obavijesti (Predmet #{lecture.id})
                        </span>
                        <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full border border-emerald-200">
                          Trajni zapis predmeta
                        </span>
                      </div>

                      {lecture.notification_sent_at && (
                        <div className="text-xs text-emerald-950 bg-white/90 border border-emerald-200/80 rounded-xl p-3 space-y-1.5">
                          <div className="flex items-center justify-between font-semibold">
                            <span className="flex items-center gap-1.5 text-emerald-900">
                              <Clock className="h-3.5 w-3.5 text-emerald-600" /> 
                              Zadnje slanje: {formatInvitationDateTime(lecture.notification_sent_at)}
                            </span>
                            {storedRecipients.length > 0 && (
                              <span className="text-[11px] text-emerald-700">
                                Evidentirano primatelja: {storedRecipients.length}
                              </span>
                            )}
                          </div>
                          {storedRecipients.length > 0 && (
                            <div className="pt-1.5 border-t border-emerald-100 text-[11px] text-slate-700 space-y-1">
                              <span className="font-semibold text-slate-900">Kome i kada je obavijest poslana ({storedRecipients.length}):</span>
                              <div className="max-h-36 overflow-y-auto space-y-0.5 pr-1 font-mono text-[10px]">
                                {storedRecipients.map((r, i) => (
                                  <div key={i} className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-slate-100">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="font-semibold text-slate-800">{r.name || 'Član'}</span>
                                      <span className="text-muted-foreground">&lt;{r.email}&gt;</span>
                                    </div>
                                    <span className="text-emerald-800 shrink-0">
                                      {r.sentAt ? formatInvitationDateTime(r.sentAt) : formatInvitationDateTime(lecture.notification_sent_at!)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}

                      {relevantLogs.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-900">
                            Povijest slanja za ovaj predmet ({relevantLogs.length}):
                          </p>
                          <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                            {relevantLogs.map((log) => (
                              <div key={log.id} className="text-[11px] bg-white/80 border border-emerald-200/60 rounded-lg p-2 space-y-0.5">
                                <div className="flex items-center justify-between text-[10px] font-semibold text-emerald-950">
                                  <span>Poslao: {log.userName}</span>
                                  <span className="font-mono text-emerald-800">
                                    {formatInvitationDateTime(String(log.timestamp))}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-700 line-clamp-2">{log.details.replace(/\s*\[ID:lecture:\d+\]/g, '')}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="flex-1 p-6 overflow-y-auto space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-secondary/20 p-3 rounded-xl border border-border">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Primatelji: <span className="text-primary font-extrabold">{notificationRecipients.length}</span> označeno
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Članovi odbora su automatski označeni. Možete dodati ili ukloniti članove klikom.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs bg-background" onClick={selectOnlyBoard}>
                      Samo odbor
                    </Button>
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs bg-background" onClick={selectAllRecipients}>
                      Označi sve
                    </Button>
                    <Button type="button" variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground" onClick={clearAllRecipients}>
                      Poništi
                    </Button>
                  </div>
                </div>

                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    type="text"
                    placeholder="Pretraži članove po imenu ili e-mailu..."
                    value={recipientSearch}
                    onChange={(e) => setRecipientSearch(e.target.value)}
                    className="h-8 text-xs pl-8 bg-background"
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {members
                    .filter(m => Boolean(m && m.email))
                    .filter(m => {
                      if (!recipientSearch.trim()) return true;
                      const q = recipientSearch.toLowerCase();
                      const name = (m.name || "").toLowerCase();
                      const email = (m.email || "").toLowerCase();
                      return name.includes(q) || email.includes(q);
                    })
                    .sort((a, b) => {
                      const aBoard = isBoardMember(a);
                      const bBoard = isBoardMember(b);
                      if (aBoard && !bBoard) return -1;
                      if (!aBoard && bBoard) return 1;
                      const nameA = a.name || "";
                      const nameB = b.name || "";
                      return nameA.localeCompare(nameB);
                    })
                    .map(member => {
                      const isBlockedNoContact = Boolean(member.doNotContact);
                      const isSelected = !isBlockedNoContact && notificationRecipients.includes(member.id);
                      const isBoard = isBoardMember(member);
                      const initials = member.initials || (member.name ? member.name.charAt(0) : "?");
                      return (
                        <button
                          key={member.id}
                          type="button"
                          disabled={isBlockedNoContact}
                          onClick={() => !isBlockedNoContact && toggleRecipient(member.id)}
                          title={isBlockedNoContact ? "Na izričitu napomenu član je zatražio da ga se ne kontaktira" : undefined}
                          className={`flex items-center justify-between p-3 rounded-lg border text-left transition-colors ${
                            isBlockedNoContact
                              ? 'bg-red-50/50 border-red-200 opacity-75 cursor-not-allowed'
                              : isSelected
                              ? 'bg-primary/5 border-primary/20'
                              : 'bg-background hover:bg-secondary/30'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <Avatar className="h-8 w-8 shrink-0">
                              <AvatarFallback className="text-xs">{initials}</AvatarFallback>
                            </Avatar>
                            <div className="min-w-0 truncate">
                              <p className="text-sm font-semibold truncate">{member.name || "Bez imena"}</p>
                              <p className={`text-xs text-muted-foreground truncate ${isBlockedNoContact ? 'line-through' : ''}`}>{member.email}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {isBlockedNoContact ? (
                              <Badge variant="outline" className="text-[9px] bg-red-100 text-red-800 border-red-300 font-bold">
                                Ne kontaktirati
                              </Badge>
                            ) : (
                              <>
                                {isBoard && (
                                  <Badge variant="outline" className="text-[9px] bg-amber-50 text-amber-800 border-amber-300 font-semibold">
                                    Član odbora
                                  </Badge>
                                )}
                                <div className={`h-4 w-4 rounded border flex items-center justify-center ${isSelected ? 'bg-primary border-primary text-white' : 'border-input'}`}>
                                  {isSelected && <Check className="h-3 w-3" />}
                                </div>
                              </>
                            )}
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>
            </div>
          )}
        </div>

        <ModalActionFooter
          className="rounded-b-2xl"
          left={
            canEdit ? (
              <DeleteActionButton label="Obriši" size="sm" onClick={handleDelete} />
            ) : undefined
          }
          right={
            <>
              <Button
                type="button"
                size="sm"
                className="rounded-full h-10 px-4 gap-1.5 bg-rose-600 hover:bg-rose-700 text-white font-semibold"
                onClick={async () => {
                  if (isDirty) await handleSave()
                  setShowPdfPreview(true)
                }}
              >
                <FileText className="h-4 w-4" />
                PDF (A4)
              </Button>
              <CloseActionButton label="Zatvori" onClick={onClose} />
              {canEdit && (
                <SaveActionButton
                  label="Spremi promjene"
                  loading={isSaving}
                  isDirty={isDirty}
                  disabled={isSaving || !isDirty}
                  onClick={handleSave}
                />
              )}
            </>
          }
        />
      </div>

      {showPdfPreview && (
        <EventPdfPreviewDialog
          type="lecture"
          id={lecture.id}
          title={lecture.title}
          onClose={() => setShowPdfPreview(false)}
        />
      )}

      <BoardNotificationDialog
        open={showNotificationDialog}
        onOpenChange={setShowNotificationDialog}
        type="lecture"
        item={{
          id: lecture.id,
          title: lecture.title || "",
          type: lecture.type,
          date: formatDateDMY(lecture.date, ""),
          time: lecture.start_time || '',
          location: lecture.location || '',
          host: lecture.type === 'gathering' ? '' : (lecture.hosts && lecture.hosts.length > 0 ? lecture.hosts.map(h => h.name).join(', ') : (lecture as any).host || ''),
          status: lecture.status
        }}
        recipients={members
          .filter(m => Boolean(m && !m.doNotContact && notificationRecipients.includes(m.id) && m.email))
          .map(r => ({ id: r.id, email: r.email, name: r.name || "" }))
        }
        onSuccess={(data) => {
          setNotificationSent(true);
          if (data?.sentAt) {
            setLecture(prev => ({
              ...prev,
              notification_sent_at: data.sentAt,
              notification_recipients: JSON.stringify(data.recipients || [])
            }));
          }
          refreshLectures();
          setTimeout(() => setNotificationSent(false), 5000);
        }}
      />
    </>

  )
}
