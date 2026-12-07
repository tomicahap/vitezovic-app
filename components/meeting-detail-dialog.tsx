"use client"

import { useState, useRef, useEffect } from "react"
import { toast } from "sonner"
import { confirmAction } from "@/components/ui/confirm-dialog"
import {
  X, Calendar, Clock, MapPin, Users, FileText, Paperclip,
  Plus, Trash2, Check, CheckCircle, Image, File, FileType2, Download,
  Printer, Save, Edit3, Search, ChevronRight, ZoomIn, BarChart3, Mail,
  Pencil, ChevronUp, ChevronDown, FolderOpen, ExternalLink, Loader2, Sparkles
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { useMeetings, Meeting } from "@/contexts/meetings-context"
import { useMembers } from "@/contexts/members-context"
import { useAuth } from "@/contexts/auth-context"
import { useSettings } from "@/contexts/settings-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import { formatInvitationDateTime } from "@/components/invitation-preview-dialog"
import { TimeInput24h } from "@/components/ui/time-input-24h"
import { Linkify } from "./linkify"
import { BoardNotificationDialog } from "@/components/board-notification-dialog"
import { EditPollDialog } from "@/components/edit-poll-dialog"
import { AddPollDialog } from "@/components/add-poll-dialog"
import { EventPdfPreviewDialog } from "./event-pdf-preview-dialog"
import { UnsavedChangesGuard } from "@/components/unsaved-changes-guard"
import { ExternalAttendeesPanel } from "@/components/external-attendees-panel"
import { getExternalInitials, type ExternalAttendee } from "@/lib/attendance"
import {
  CloseActionButton,
  DeleteActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"
import { SectionTabsBar, type SectionTabItem } from "@/components/ui/section-tabs"


import { generateId, isMandateActive, isBoardMember, formatDateDMY, getMemberDisplayRole } from "@/lib/utils"

// ─── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  scheduled: { label: "Zakazana", cls: "bg-blue-100 text-blue-700" },
  completed: { label: "Završena", cls: "bg-green-100 text-green-700" },
  cancelled: { label: "Otkazana", cls: "bg-red-100 text-red-700" },
}

function calcDuration(start?: string, end?: string): string {
  if (!start || !end) return ""
  const [sh, sm] = start.split(":").map(Number)
  const [eh, em] = end.split(":").map(Number)
  const mins = (eh * 60 + em) - (sh * 60 + sm)
  if (mins <= 0) return ""
  const h = Math.floor(mins / 60)
  const m = mins % 60
  return h > 0 ? `${h}h${m > 0 ? ` ${m}min` : ""}` : `${m}min`
}

function formatBytes(bytes?: number): string {
  if (!bytes) return ""
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function FileIcon({ fileType }: { fileType: string }) {
  if (fileType === "image") return <Image className="h-5 w-5 text-blue-500" />
  if (fileType === "pdf") return <FileType2 className="h-5 w-5 text-red-500" />
  return <File className="h-5 w-5 text-indigo-500" />
}

// ─── Lightbox ─────────────────────────────────────────────────────────────────

function Lightbox({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") onClose() }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90"
      onClick={onClose}
    >
      <button
        className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
        onClick={onClose}
      >
        <X className="h-5 w-5" />
      </button>
      <div className="absolute top-4 left-1/2 -translate-x-1/2 max-w-xs truncate text-sm text-white/70">
        {name}
      </div>
      <img
        src={url}
        alt={name}
        onClick={e => e.stopPropagation()}
        className="max-h-[85vh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
      />
      <a
        href={url}
        download
        onClick={e => e.stopPropagation()}
        className="absolute bottom-4 right-4 flex items-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-sm text-white hover:bg-white/20"
      >
        <Download className="h-4 w-4" /> Preuzmi
      </a>
    </div>
  )
}

// ─── Tab type ─────────────────────────────────────────────────────────────────

type Tab = "details" | "attendance" | "attachments" | "polls" | "notifications"

interface MeetingDetailDialogProps {
  meeting: Meeting
  onClose: () => void
}

export function MeetingDetailDialog({ meeting: initialMeeting, onClose }: MeetingDetailDialogProps) {
  const { updateMeeting, deleteMeeting, reload: reloadMeetings } = useMeetings()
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
        action: 'Pregled sjednice',
        details: `Korisnik ${user.name} je otvorio sjednicu: ${initialMeeting.title}`
      })
    }
  }, [user?.id, initialMeeting.id])

  const isAdmin = user?.role === "admin" || user?.role === "moderator"
  const canEdit = isAdmin || user?.accessRights?.meetings?.edit === true
  const canNotify = isAdmin || user?.accessRights?.meetings?.edit === true

  const [meeting, setMeeting] = useState<Meeting>(initialMeeting)
  const loadedIdRef = useRef<number>(initialMeeting.id)
  const [activeTab, setActiveTab] = useState<Tab>("details")
  const [isDirty, setIsDirty] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [uploadingFile, setUploadingFile] = useState(false)
  const [ensuringDriveFolder, setEnsuringDriveFolder] = useState(false)
  const [newAgendaText, setNewAgendaText] = useState("")
  const [addingAgenda, setAddingAgenda] = useState(false)
  const [attendeeSearch, setAttendeeSearch] = useState("")
  const [lightboxImg, setLightboxImg] = useState<{ url: string; name: string } | null>(null)
  const [showLocationDropdown, setShowLocationDropdown] = useState(false)
  const [meetingPolls, setMeetingPolls] = useState<any[]>([])
  const [meetingVotes, setMeetingVotes] = useState<Record<number, any[]>>({})
  const [notificationRecipients, setNotificationRecipients] = useState<number[]>([])
  const [isSendingNotification, setIsSendingNotification] = useState(false)
  const [notificationSent, setNotificationSent] = useState(false)
  const [showNotificationDialog, setShowNotificationDialog] = useState(false)
  const [editingAgendaId, setEditingAgendaId] = useState<string | null>(null)
  const [editingAgendaText, setEditingAgendaText] = useState("")
  const [editingMeetingPoll, setEditingMeetingPoll] = useState<any | null>(null)
  const [showAddMeetingPoll, setShowAddMeetingPoll] = useState(false)
  const [showPdfPreview, setShowPdfPreview] = useState(false)
  const [recipientSearch, setRecipientSearch] = useState("")
  const [generatingAiMinutes, setGeneratingAiMinutes] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  async function handleGenerateAiMinutes() {
    if (meeting.minutes && meeting.minutes.trim().length > 20) {
      const ok = await confirmAction("Polje zapisnika već sadrži tekst. Želite li ga zamijeniti novim AI nacrtom zapisnika?")
      if (!ok) return
    }
    setGeneratingAiMinutes(true)
    try {
      const attendeeNames = (meeting.attendee_ids || [])
        .map((id: number) => members.find((m) => m.id === id)?.name || `Član #${id}`)
        .concat(
          (meeting.external_attendees || []).map((ext: any) =>
            typeof ext === "string" ? ext : String(ext?.name || "").trim()
          )
        )
        .filter(Boolean)

      const res = await fetch("/api/ai/meeting-minutes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meetingId: meeting.id,
          title: meeting.title,
          date: meeting.date,
          location: meeting.location,
          agenda: meeting.agenda || [],
          attendees: attendeeNames,
          polls: meetingPolls,
          roughNotes: meeting.minutes || "",
          forceRefresh: Boolean(meeting.minutes && meeting.minutes.trim().length > 0),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data.error || "Greška pri izradi nacrta zapisnika.")
        return
      }
      if (data.minutes) {
        patch({ minutes: data.minutes })
        toast.success(
          data.usedFallback
            ? "Pripremljen standardni nacrt zapisnika. Provjerite i spremite izmjene."
            : "AI nacrt zapisnika je umetnut u polje! Provjerite sadržaj i kliknite Spremi."
        )
      }
    } catch {
      toast.error("Mrežna greška pri generiranju zapisnika.")
    } finally {
      setGeneratingAiMinutes(false)
    }
  }

  useEffect(() => {
    if (loadedIdRef.current !== initialMeeting.id) {
      loadedIdRef.current = initialMeeting.id
      setMeeting(initialMeeting)
      setIsDirty(false)
    } else {
      setMeeting(prev => ({
        ...prev,
        attachments: initialMeeting.attachments ?? prev.attachments,
        drive_folder_id: initialMeeting.drive_folder_id ?? prev.drive_folder_id,
        drive_folder_url: initialMeeting.drive_folder_url ?? prev.drive_folder_url,
        notification_sent_at: initialMeeting.notification_sent_at ?? prev.notification_sent_at,
        notification_recipients: initialMeeting.notification_recipients ?? prev.notification_recipients,
      }))
    }
  }, [initialMeeting])

  function patch(updates: Partial<Meeting>) {
    setMeeting(prev => ({ ...prev, ...updates }))
    setIsDirty(true)
  }

  async function handleSave() {
    setIsSaving(true)
    await updateMeeting(meeting.id, meeting)
    setIsSaving(false)
    setIsDirty(false)
  }

  async function handleSafeClose() {
    if (isDirty && !(await confirmAction("Promjene na sjednici nisu spremljene. Želite li zatvoriti bez spremanja?"))) {
      return
    }
    onClose()
  }

  async function handleDelete() {
    if (!(await confirmAction("Sigurno želiš obrisati ovu sjednicu?"))) return
    await deleteMeeting(meeting.id)
    onClose()
  }

  useEffect(() => {
    if (activeTab === 'polls') {
      fetchMeetingPolls()
    }
  }, [activeTab, meeting.id])

  const fetchMeetingPolls = async () => {
    try {
      const response = await fetch(`/api/polls`)
      if (response.ok) {
        const allPolls = await response.json()
        const linked = allPolls.filter((p: any) => p.meeting_id === meeting.id)
        setMeetingPolls(linked)
        // Fetch votes for each linked poll
        linked.forEach((p: any) => fetchPollVotes(p.id))
      }
    } catch (error) {
      console.error("Failed to fetch meeting polls:", error)
    }
  }

  const fetchPollVotes = async (pollId: number) => {
    try {
      const response = await fetch(`/api/polls/vote?poll_id=${pollId}`)
      if (response.ok) {
        const votes = await response.json()
        setMeetingVotes(prev => ({ ...prev, [pollId]: votes }))
      }
    } catch (error) {
      console.error("Failed to fetch poll votes:", error)
    }
  }

  const hasInitializedNotificationsRef = useRef(false)

  // Pre-select board members for notifications (uvijek isključi Ne kontaktirati)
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

  // ─── Attendance ───────────────────────────────────────────────────────────

  function toggleAttendee(memberId: number) {
    const current = meeting.attendee_ids || []
    const next = current.includes(memberId)
      ? current.filter(id => id !== memberId)
      : [...current, memberId]
    patch({ attendee_ids: next })
  }

  const activeMembers = (members || []).filter(
    m => Boolean(m && (m.status === "active" || m.status === "pending" || (meeting.attendee_ids || []).includes(m.id)))
  )

  const filteredMembers = attendeeSearch.trim()
    ? activeMembers.filter(m =>
        (m.name || "").toLowerCase().includes(attendeeSearch.toLowerCase()) ||
        Boolean(m.email && m.email.toLowerCase().includes(attendeeSearch.toLowerCase()))
      )
    : activeMembers

  // Group by first letter of surname
  const groupedMembers = filteredMembers.reduce<Record<string, typeof filteredMembers>>((acc, m) => {
    const parts = m.name.trim().split(/\s+/)
    const letter = (parts[parts.length - 1]?.[0] ?? m.name[0] ?? "?").toUpperCase()
    acc[letter] = acc[letter] ?? []
    acc[letter].push(m)
    return acc
  }, {})
  const sortedLetters = Object.keys(groupedMembers).sort()

  // ─── Attachments ──────────────────────────────────────────────────────────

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
          entityType: "meeting",
          entityId: meeting.id,
          actor: user ? { id: user.id, name: user.name, role: user.role, email: user.email } : undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.error) {
        throw new Error(data.error || "Nije moguće kreirati Google Drive mapu sjednice.")
      }
      setMeeting(prev => ({
        ...prev,
        drive_folder_id: data.folderId || prev.drive_folder_id,
        drive_folder_url: data.folderUrl || prev.drive_folder_url,
      }))
      await reloadMeetings()
      toast.success(`Google Drive mapa je spremna („${data.folderName || meeting.title}”).`)
    } catch (e: any) {
      toast.error(e?.message || "Greška pri povezivanju s Google Driveom.")
    } finally {
      setEnsuringDriveFolder(false)
    }
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = e.target.files
    if (!files || files.length === 0) return
    setUploadingFile(true)
    try {
      let uploadedCount = 0
      let duplicateCount = 0
      let latestAttachments = meeting.attachments || []
      let nextFolderId = meeting.drive_folder_id
      let nextFolderUrl = meeting.drive_folder_url

      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const form = new FormData()
        form.append("file", file)
        form.append("entityType", "meeting")
        form.append("entityId", String(meeting.id))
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
        setMeeting(prev => ({
          ...prev,
          attachments: latestAttachments,
          drive_folder_id: nextFolderId,
          drive_folder_url: nextFolderUrl,
        }))
        await reloadMeetings()
        if (uploadedCount > 0) {
          toast.success(`Preneseno na Google Drive (${uploadedCount} ${uploadedCount === 1 ? "datoteka" : "datoteke/a"}).`)
        } else if (duplicateCount > 0) {
          toast.info("Odabrana datoteka već postoji na ovoj sjednici.")
        }
      }
    } catch {
      toast.error("Greška pri prijenosu datoteke na Google Drive.")
    } finally {
      setUploadingFile(false)
      if (fileInputRef.current) fileInputRef.current.value = ""
    }
  }

  function removeAttachment(id: string) {
    patch({ attachments: meeting.attachments.filter(a => a.id !== id) })
  }

  // ─── Agenda ───────────────────────────────────────────────────────────────

  function handleAddAgendaItem() {
    if (!newAgendaText.trim()) return
    const item = { id: generateId(), text: newAgendaText.trim(), done: false }
    patch({ agenda: [...(meeting.agenda || []), item] })
    setNewAgendaText("")
    setAddingAgenda(false)
  }

  function toggleAgendaDone(id: string) {
    patch({
      agenda: meeting.agenda.map(item =>
        item.id === id ? { ...item, done: !item.done } : item
      )
    })
  }

  function removeAgendaItem(id: string) {
    patch({ agenda: meeting.agenda.filter(item => item.id !== id) })
    if (editingAgendaId === id) {
      setEditingAgendaId(null)
      setEditingAgendaText("")
    }
  }

  function startEditAgendaItem(id: string, text: string) {
    setEditingAgendaId(id)
    setEditingAgendaText(text)
  }

  function saveEditAgendaItem(id: string) {
    if (!editingAgendaText.trim()) return
    patch({
      agenda: (meeting.agenda || []).map(item =>
        item.id === id ? { ...item, text: editingAgendaText.trim() } : item
      )
    })
    setEditingAgendaId(null)
    setEditingAgendaText("")
  }

  function cancelEditAgendaItem() {
    setEditingAgendaId(null)
    setEditingAgendaText("")
  }

  function moveAgendaItem(index: number, direction: 'up' | 'down') {
    const list = [...(meeting.agenda || [])]
    const targetIndex = direction === 'up' ? index - 1 : index + 1
    if (targetIndex < 0 || targetIndex >= list.length) return
    const temp = list[index]
    list[index] = list[targetIndex]
    list[targetIndex] = temp
    patch({ agenda: list })
  }


  // ─── Stats ────────────────────────────────────────────────────────────────

  const externalAttendees = meeting.external_attendees || []
  const memberAttendeeCount = (meeting.attendee_ids || []).length
  const externalCount = externalAttendees.length
  const attendeeCount = memberAttendeeCount + externalCount
  const statusMeta = STATUS_LABELS[meeting.status] || STATUS_LABELS.scheduled
  const duration = calcDuration(meeting.start_time, meeting.end_time)

  function addExternalAttendee(guest: ExternalAttendee) {
    const curr = meeting.external_attendees || []
    if (curr.some((g) => g.name.trim().toLowerCase() === guest.name.trim().toLowerCase())) return
    patch({ external_attendees: [...curr, guest] })
  }

  function removeExternalAttendee(guestId: string) {
    const curr = meeting.external_attendees || []
    patch({ external_attendees: curr.filter((g) => g.id !== guestId) })
  }

  const tabs: SectionTabItem<Tab>[] = [
    { id: "details", label: "Detalji i zapisnik", shortLabel: "Detalji", icon: FileText },
    { id: "attendance", label: "Prisutnost", icon: Users, count: attendeeCount },
    { id: "attachments", label: "Prilozi", icon: Paperclip, count: (meeting.attachments || []).length },
    { id: "polls", label: "Glasanja", icon: BarChart3, count: meetingPolls.length > 0 ? meetingPolls.length : undefined },
    ...(canNotify
      ? [
          {
            id: "notifications" as Tab,
            label: "Obavijesti",
            icon: Mail,
            hasDot: Boolean(meeting.notification_sent_at),
          },
        ]
      : []),
  ]

  return (
    <>
      {lightboxImg && <Lightbox url={lightboxImg.url} name={lightboxImg.name} onClose={() => setLightboxImg(null)} />}

      {/* Panel od izbornika do kraja ekrana (izbornici ostaju stalno vidljivi) */}
      <div className="fixed inset-0 z-50 md:z-[35] md:left-[var(--sidebar-width,220px)] md:top-[52px] flex flex-col bg-background md:border-l md:border-border shadow-xl transition-[left] duration-200">

        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-border bg-card px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex-1 pr-1 sm:pr-4 min-w-0">
            <div className="mb-1.5 flex flex-wrap items-center gap-2">
              <Badge variant="outline" className="border-accent bg-accent/10 text-accent text-xs">
                {meeting.type}
              </Badge>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${statusMeta.cls}`}>
                {statusMeta.label}
              </span>
              {(meeting.notification_sent_at || (logs || []).some(l => l.details?.includes(`[ID:meeting:${meeting.id}]`))) && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 border border-emerald-200 shadow-xs">
                  <CheckCircle className="h-3 w-3 text-emerald-600" />
                  Obavijest poslana {meeting.notification_sent_at ? formatInvitationDateTime(meeting.notification_sent_at) : ''}
                </span>
              )}
              {meeting.drive_folder_url && (
                <a
                  href={meeting.drive_folder_url}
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
                  value={meeting.title}
                  onChange={e => patch({ title: e.target.value })}
                  className="w-full bg-transparent font-serif text-lg sm:text-xl md:text-2xl font-bold leading-tight outline-none placeholder:text-muted-foreground/50 border-b border-transparent hover:border-border/60 focus:border-accent transition-colors py-0.5 rounded px-1 -ml-1 focus:bg-background/90"
                  placeholder="Naslov sjednice..."
                  title="Kliknite za izmjenu naslova sjednice"
                />
                <Pencil className="h-4 w-4 text-muted-foreground/40 group-hover/title:text-accent transition-colors flex-shrink-0" />
              </div>
            ) : (
              <h2 className="font-serif text-lg sm:text-xl md:text-2xl font-bold leading-tight">{meeting.title}</h2>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-2 md:gap-3 text-xs md:text-sm text-muted-foreground">
              <span className="flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" />
                {formatDateDMY(meeting.date)}
              </span>
              {meeting.start_time && (
                <span className="flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5" />
                  {meeting.start_time}{meeting.end_time && `–${meeting.end_time}`}
                  {duration && <span className="text-muted-foreground/60 ml-1">({duration})</span>}
                </span>
              )}
              {meeting.location && (
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5" />
                  {meeting.location}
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
              onClick={handleSafeClose}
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
          value={activeTab}
          onValueChange={setActiveTab}
          ariaLabel="Sekcije sjednice"
        />

        {/* Body */}
        <div className="flex-1 overflow-y-auto">

          {/* ── Tab: Detalji ───────────────────────────────────────────────── */}
          {activeTab === "details" && (
            <div className="space-y-6 p-4 sm:p-6">
              {meeting.youtube_url && (
                <div className="rounded-xl border border-red-100 bg-red-50/40 p-4 flex items-center justify-between shadow-sm">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-100 text-red-600">
                      <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M23.498 6.163a3.003 3.003 0 0 0-2.11-2.107C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.388.511a3.002 3.002 0 0 0-2.11 2.107C0 8.053 0 12 0 12s0 3.947.502 5.837a3.003 3.003 0 0 0 2.11 2.107C4.495 20.455 12 20.455 12 20.455s7.505 0 9.388-.511a3.002 3.002 0 0 0 2.11-2.107C24 15.947 24 12 24 12s0-3.947-.502-5.837zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                      </svg>
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider">Video snimka sjednice</h4>
                      <p className="text-[11px] text-muted-foreground mt-0.5 truncate">Snimka sastanka je dostupna na YouTubeu</p>
                    </div>
                  </div>
                  <a
                    href={meeting.youtube_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-700 transition-colors shadow-sm shrink-0"
                  >
                    Gledaj snimku
                  </a>
                </div>
              )}
              {isAdmin && (
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Naslov</label>
                    <input value={meeting.title} onChange={e => patch({ title: e.target.value })}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Vrsta</label>
                    <select value={meeting.type} onChange={e => patch({ type: e.target.value })}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent">
                      {settings.meetingTypes.map(t => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Datum</label>
                    <Input type="date" value={meeting.date} onChange={e => patch({ date: e.target.value })}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                  </div>
                  <div className="relative">
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Lokacija</label>
                    <input value={meeting.location ?? ""} onChange={e => patch({ location: e.target.value })}
                      onFocus={() => settings.meetingLocations.length > 0 && setShowLocationDropdown(true)}
                      onBlur={() => setTimeout(() => setShowLocationDropdown(false), 150)}
                      placeholder="Upišite ili odaberite..."
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                    {showLocationDropdown && settings.meetingLocations.length > 0 && (
                      <div className="absolute z-50 mt-1 w-full rounded-lg border border-border bg-background shadow-lg">
                        {settings.meetingLocations.map(loc => (
                          <button key={loc} type="button" onMouseDown={() => { patch({ location: loc }); setShowLocationDropdown(false) }}
                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-secondary">
                            <MapPin className="h-3.5 w-3.5 text-muted-foreground" />{loc}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Početak</label>
                    <TimeInput24h 
                      value={meeting.start_time ?? ""} 
                      onChange={v => patch({ start_time: v })} 
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Završetak</label>
                    <TimeInput24h 
                      value={meeting.end_time ?? ""} 
                      onChange={v => patch({ end_time: v })} 
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Status</label>
                    <select value={meeting.status} onChange={e => patch({ status: e.target.value as Meeting["status"] })}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent">
                      <option value="scheduled">Zakazana</option>
                      <option value="completed">Završena</option>
                      <option value="cancelled">Otkazana</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Voditelj sastanka</label>
                    <input list="members-list-detail" value={meeting.chairperson ?? ""} onChange={e => patch({ chairperson: e.target.value })}
                      placeholder="Odaberi ili upiši..."
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Zapisničar</label>
                    <input list="members-list-detail" value={meeting.minute_taker ?? ""} onChange={e => patch({ minute_taker: e.target.value })}
                      placeholder="Odaberi ili upiši..."
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                  </div>
                  <div className="col-span-2">
                    <label className="mb-1 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">YouTube Link (Snimka sjednice)</label>
                    <input value={meeting.youtube_url ?? ""} onChange={e => patch({ youtube_url: e.target.value })}
                      placeholder="https://www.youtube.com/watch?v=..."
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                  </div>
                  <datalist id="members-list-detail">
                    {members.map(m => (
                      <option key={m.id} value={m.name} />
                    ))}
                  </datalist>
                </div>
              )}

              {!isAdmin && (meeting.chairperson || meeting.minute_taker) && (
                <div className="grid grid-cols-2 gap-4 rounded-lg bg-secondary/30 p-4">
                  {meeting.chairperson && (
                    <div>
                      <label className="mb-0.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Voditelj sastanka</label>
                      <p className="text-sm font-medium">{meeting.chairperson}</p>
                    </div>
                  )}
                  {meeting.minute_taker && (
                    <div>
                      <label className="mb-0.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Zapisničar</label>
                      <p className="text-sm font-medium">{meeting.minute_taker}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Agenda */}
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                    Dnevni red
                  </label>
                  {isAdmin && (
                    <button onClick={() => setAddingAgenda(true)}
                      className="flex items-center gap-1 text-xs text-accent hover:underline">
                      <Plus className="h-3 w-3" /> Dodaj stavku
                    </button>
                  )}
                </div>

                {addingAgenda && (
                  <div className="mb-2 flex gap-2">
                    <input autoFocus value={newAgendaText} onChange={e => setNewAgendaText(e.target.value)}
                      onKeyDown={e => { if (e.key === "Enter") handleAddAgendaItem(); if (e.key === "Escape") { setAddingAgenda(false); setNewAgendaText("") } }}
                      placeholder="Unesi stavku dnevnog reda..."
                      className="flex-1 rounded-lg border border-border bg-background px-3 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-accent" />
                    <Button size="sm" onClick={handleAddAgendaItem} disabled={!newAgendaText.trim()}>Dodaj</Button>
                    <Button size="sm" variant="ghost" onClick={() => { setAddingAgenda(false); setNewAgendaText("") }}>✕</Button>
                  </div>
                )}

                {(meeting.agenda || []).length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border py-6 text-center">
                    <p className="text-sm text-muted-foreground italic">Dnevni red nije definiran.</p>
                  </div>
                ) : (
                  <ol className="space-y-1.5">
                    {meeting.agenda.map((item, idx) => {
                      if (editingAgendaId === item.id) {
                        return (
                          <li key={item.id} className="flex items-center gap-2 rounded-lg border border-primary/40 bg-primary/5 p-2">
                            <span className="text-xs font-bold text-muted-foreground pl-1">{idx + 1}.</span>
                            <input
                              autoFocus
                              value={editingAgendaText}
                              onChange={e => setEditingAgendaText(e.target.value)}
                              onKeyDown={e => {
                                if (e.key === "Enter") saveEditAgendaItem(item.id)
                                if (e.key === "Escape") cancelEditAgendaItem()
                              }}
                              className="flex-1 rounded-md border border-border bg-background px-2.5 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                            />
                            <SaveActionButton
                              label="Spremi"
                              size="sm"
                              onClick={() => saveEditAgendaItem(item.id)}
                            />
                            <CloseActionButton
                              label="Odustani"
                              size="sm"
                              onClick={cancelEditAgendaItem}
                            />
                          </li>
                        )
                      }

                      return (
                        <li key={item.id} className={`group flex items-start gap-2 rounded-lg px-3 py-2 transition-colors ${item.done ? "opacity-60 bg-muted/20" : "bg-secondary/30 hover:bg-secondary/50"}`}>
                          {isAdmin ? (
                            <button onClick={() => toggleAgendaDone(item.id)}
                              title={item.done ? "Označi kao neodrađeno" : "Označi kao odrađeno"}
                              className={`mt-0.5 flex h-4 w-4 flex-shrink-0 items-center justify-center rounded border ${item.done ? "border-accent bg-accent" : "border-muted-foreground/40"}`}>
                              {item.done && <Check className="h-2.5 w-2.5 text-accent-foreground" />}
                            </button>
                          ) : (
                            <span className="mt-1.5 h-1.5 w-1.5 flex-shrink-0 rounded-full bg-accent" />
                          )}
                          <span className={`flex-1 text-sm ${item.done ? "line-through text-muted-foreground" : ""}`}>
                            <span className="mr-1.5 text-xs font-semibold text-muted-foreground">{idx + 1}.</span>
                            {item.text}
                          </span>
                          {isAdmin && (
                            <div className="flex items-center gap-0.5 opacity-80 group-hover:opacity-100 transition-opacity">
                              {idx > 0 && (
                                <button 
                                  onClick={() => moveAgendaItem(idx, 'up')}
                                  title="Pomakni točku gore"
                                  className="flex-shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                                >
                                  <ChevronUp className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {idx < meeting.agenda.length - 1 && (
                                <button 
                                  onClick={() => moveAgendaItem(idx, 'down')}
                                  title="Pomakni točku dolje"
                                  className="flex-shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                                >
                                  <ChevronDown className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button 
                                onClick={() => startEditAgendaItem(item.id, item.text)}
                                title="Uredi točku dnevnog reda"
                                className="flex-shrink-0 rounded p-1 text-muted-foreground hover:bg-secondary hover:text-blue-600"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button 
                                onClick={() => removeAgendaItem(item.id)}
                                title="Ukloni točku dnevnog reda"
                                className="flex-shrink-0 rounded p-1 text-muted-foreground hover:bg-red-50 hover:text-red-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </li>
                      )
                    })}

                  </ol>
                )}
              </div>

              {/* Minutes */}
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <label className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Zapisnik</label>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={generatingAiMinutes}
                      onClick={handleGenerateAiMinutes}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#CEA369] bg-[#FBF9F6] px-3 py-1 text-[11px] font-semibold text-[#1B2B36] hover:bg-[#FEFCE8] disabled:opacity-60 transition-colors"
                    >
                      {generatingAiMinutes ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3 text-[#D97706]" />
                      )}
                      {generatingAiMinutes ? "Pripremam nacrt..." : "AI Nacrt zapisnika"}
                    </button>
                  )}
                </div>
                {isAdmin ? (
                  <textarea value={meeting.minutes ?? ""} onChange={e => patch({ minutes: e.target.value })}
                    rows={10} placeholder="Upiši tekst zapisnika ovdje..."
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-1 focus:ring-accent resize-none" />
                ) : (
                  <div className="min-h-[120px] rounded-lg border border-border bg-secondary/30 p-4 text-sm leading-relaxed text-muted-foreground whitespace-pre-wrap">
                    {meeting.minutes ? <Linkify text={meeting.minutes} /> : <span className="italic">Bez zapisnika.</span>}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── Tab: Prisutnost ────────────────────────────────────────────── */}
          {activeTab === "attendance" && (
            <div className="flex flex-col h-full bg-secondary/5">
              {/* Top Summary Bar */}
              <div className="border-b border-border bg-background p-6">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-bold">Popis prisutnih</h3>
                    <p className="text-xs text-muted-foreground">
                      {memberAttendeeCount} od {activeMembers.length} članova je prisutno
                      {externalCount > 0 && (
                        <span className="font-semibold text-violet-700"> • +{externalCount} nije član</span>
                      )}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-green-100 px-3 py-1 text-sm font-bold text-green-700 shadow-sm border border-green-200">
                      {attendeeCount} PRISUTNO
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

                {/* VISIBLE LIST OF PRESENT MEMBERS & EXTERNAL GUESTS */}
                <div className="mb-6 rounded-xl border border-accent/20 bg-accent/5 p-4">
                  <p className="mb-3 text-[10px] font-bold uppercase tracking-widest text-accent">Brzi pregled prisutnih:</p>
                  <div className="flex flex-wrap gap-2 max-h-32 overflow-y-auto pr-1">
                    {attendeeCount > 0 ? (
                      <>
                        {(meeting.attendee_ids || []).map(id => {
                          const m = members.find(mem => mem.id === id)
                          if (!m) return null
                          const role = getMemberDisplayRole(m, meeting.date)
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

                {/* Progress bar */}
                <div className="mb-4 h-2.5 overflow-hidden rounded-full bg-secondary">
                  <div className="h-full rounded-full bg-accent shadow-sm transition-all"
                    style={{ width: `${activeMembers.length ? (memberAttendeeCount / activeMembers.length) * 100 : 0}%` }} />
                </div>

                {/* Search & Bulk */}
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <input value={attendeeSearch} onChange={e => setAttendeeSearch(e.target.value)}
                      placeholder="Pretraži listu članova ili upiši ime nove osobe..."
                      className="w-full rounded-lg border border-border bg-background py-2 pl-10 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent/20" />
                  </div>
                  {canEdit && (
                    <div className="flex gap-2">
                      <Button variant="ghost" size="sm" onClick={() => patch({ attendee_ids: activeMembers.map(m => m.id) })} className="text-[10px] font-bold uppercase tracking-wider text-accent">
                        ODABERI SVE ČLANOVE
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => patch({ attendee_ids: [] })} className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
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

              {/* External attendees & Grouped member list */}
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
                    {sortedLetters.map(letter => (
                      <div key={letter} className="col-span-1 md:col-span-2">
                        <div className="sticky top-0 z-10 -mx-6 mb-2 bg-secondary/30 px-6 py-1 text-[10px] font-bold uppercase tracking-widest text-muted-foreground backdrop-blur-sm">
                          {letter}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
                          {groupedMembers[letter].map(member => {
                            const present = (meeting.attendee_ids || []).includes(member.id)
                            return (
                              <button key={member.id} onClick={() => canEdit && toggleAttendee(member.id)}
                                className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left transition-all ${
                                  present ? "border-accent bg-accent/10 shadow-sm" : "border-border/50 bg-background hover:border-accent/30 hover:bg-secondary/20"
                                } ${!canEdit ? "cursor-default" : "cursor-pointer"}`}>
                                <Avatar className="h-8 w-8 flex-shrink-0 border border-border">
                                  <AvatarFallback className={`text-xs ${present ? "bg-accent text-accent-foreground" : "bg-muted"}`}>
                                    {member.initials}
                                  </AvatarFallback>
                                </Avatar>
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <p className="truncate text-xs font-semibold">{member.name}</p>
                                    {(() => {
                                      const role = getMemberDisplayRole(member, meeting.date)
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
                                <div className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border ${
                                  present ? "border-accent bg-accent text-white" : "border-muted-foreground/30"
                                }`}>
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

          {/* ── Tab: Prilozi ───────────────────────────────────────────────── */}
          {activeTab === "attachments" && (
            <div className="p-6 space-y-4">
              {/* Google Drive mapa događaja */}
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/40 p-3.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-start gap-2.5 min-w-0">
                  <FolderOpen className="h-4 w-4 text-emerald-700 shrink-0 mt-0.5" />
                  <div className="text-xs min-w-0">
                    <p className="font-bold text-emerald-950">Google Drive mapa sjednice („SJEDNICE I PREDAVANJA”)</p>
                    {meeting.drive_folder_url ? (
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
                {meeting.drive_folder_url ? (
                  <a
                    href={meeting.drive_folder_url}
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
                  <Button variant="outline" size="sm" className="gap-2"
                    onClick={() => fileInputRef.current?.click()} disabled={uploadingFile}>
                    {uploadingFile ? <><Loader2 className="h-4 w-4 animate-spin" /> Prijenos na Drive…</> : <><Plus className="h-4 w-4" /> Dodaj datoteku</>}
                  </Button>
                )}
                <input ref={fileInputRef} type="file" className="hidden"
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.txt,.csv,.zip" multiple onChange={handleFileUpload} />
              </div>

              {(meeting.attachments || []).length === 0 ? (
                <div className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border py-12 text-center hover:border-accent transition-colors"
                  onClick={() => canEdit && fileInputRef.current?.click()}>
                  <Paperclip className="mb-3 h-8 w-8 text-muted-foreground/40" />
                  <p className="text-sm text-muted-foreground">
                    {canEdit ? "Klikni ili povuci sliku ili dokument ovdje" : "Još nema priloženih datoteka"}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground/60">Slike, PDF, Word, Excel, PowerPoint, ZIP • maks. 50 MB</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Image grid */}
                  {meeting.attachments.some(a => a.fileType === "image") && (
                    <div className="mb-4 grid grid-cols-3 gap-2">
                      {meeting.attachments.filter(a => a.fileType === "image").map(att => (
                        <div key={att.id} className="group relative aspect-square overflow-hidden rounded-lg border border-border bg-secondary">
                          <img src={att.url} alt={att.name}
                            className="h-full w-full object-cover cursor-pointer transition-transform group-hover:scale-105"
                            onClick={() => setLightboxImg({ url: att.url, name: att.name })} />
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
                            <button onClick={() => setLightboxImg({ url: att.url, name: att.name })}
                              className="rounded-full bg-white/90 p-1.5" title="Povećaj sliku">
                              <ZoomIn className="h-3.5 w-3.5" />
                            </button>
                            {att.driveWebViewLink && (
                              <a href={att.driveWebViewLink} target="_blank" rel="noopener noreferrer"
                                className="rounded-full bg-white/90 p-1.5 text-emerald-800" title="Otvori na Google Driveu">
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                            {canEdit && (
                              <button onClick={() => removeAttachment(att.id)}
                                className="rounded-full bg-red-500 p-1.5 text-white" title="Ukloni sliku">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="absolute bottom-0 inset-x-0 truncate bg-black/60 px-2 py-1 text-[10px] text-white opacity-0 group-hover:opacity-100">
                            {att.name}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Document list */}
                  {meeting.attachments.filter(a => a.fileType !== "image").map(att => {
                    const isDriveAtt = Boolean(att.driveFileId)
                    const downloadHref = isDriveAtt
                      ? `${att.url}${String(att.url || "").includes("?") ? "&" : "?"}download=1`
                      : att.url
                    return (
                    <div key={att.id} className="flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-3">
                      <FileIcon fileType={att.fileType} />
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
                        {att.size && <p className="text-xs text-muted-foreground">{formatBytes(att.size)}</p>}
                      </div>
                      {att.driveWebViewLink && (
                        <a href={att.driveWebViewLink} target="_blank" rel="noopener noreferrer"
                          className="rounded-lg p-1.5 text-emerald-700 hover:bg-emerald-50" title="Otvori na Google Driveu">
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      )}
                      <a href={downloadHref} target="_blank" rel="noopener noreferrer" download={att.name}
                        className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground" title="Preuzmi">
                        <Download className="h-4 w-4" />
                      </a>
                      {canEdit && (
                        <button onClick={() => removeAttachment(att.id)}
                          className="rounded-lg p-1.5 text-muted-foreground hover:bg-red-50 hover:text-red-600" title="Ukloni">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── Tab: Glasanja ─────────────────────────────────────────────── */}
          {activeTab === "polls" && (
            <div className="p-6 space-y-6">
              <div className="flex items-center justify-between border-b pb-4">
                <div>
                  <h3 className="text-lg font-bold">Rezultati glasanja</h3>
                  <p className="text-xs text-muted-foreground">Prikaz provedenih anketa povezanih uz ovu sjednicu</p>
                </div>
                {isAdmin && (
                  <Button size="sm" className="gap-1.5" onClick={() => setShowAddMeetingPoll(true)}>
                    <Plus className="h-3.5 w-3.5" /> Novo glasanje
                  </Button>
                )}
              </div>

              {meetingPolls.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center border-2 border-dashed rounded-xl">
                  <BarChart3 className="h-8 w-8 text-muted-foreground/30 mb-2" />
                  <p className="text-sm text-muted-foreground italic">Nema glasanja povezanih uz ovu sjednicu.</p>
                </div>
              ) : (
                <div className="space-y-8">
                  {meetingPolls.map(poll => (
                    <div key={poll.id} className="space-y-4">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <h4 className="font-bold underline underline-offset-4 decoration-accent/30">{poll.title}</h4>
                          {isAdmin && (
                            <button
                              onClick={() => setEditingMeetingPoll(poll)}
                              className="p-1 hover:text-primary rounded text-muted-foreground transition-colors"
                              title="Uredi glasanje / točku"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        <Badge variant="outline">{poll.status === 'active' ? 'Aktivno' : 'Arhivirano'}</Badge>
                      </div>
                      
                      <div className="grid gap-6 md:grid-cols-[1.5fr_1fr]">
                        <div className="space-y-4">
                          {poll.options.map((option: string, idx: number) => {
                            const votes = meetingVotes[poll.id] || []
                            const count = votes.filter(v => v.option_index === idx).length
                            const total = votes.length
                            const percent = total > 0 ? (count / total) * 100 : 0
                            return (
                              <div key={idx} className="space-y-1.5">
                                <div className="flex justify-between text-sm">
                                  <span>{option}</span>
                                  <span className="font-bold">{count} ({percent.toFixed(0)}%)</span>
                                </div>
                                <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                                  <div className="h-full bg-accent" style={{ width: `${percent}%` }} />
                                </div>
                              </div>
                            )
                          })}
                        </div>
                        <div className="rounded-lg bg-secondary/30 p-4">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1">
                            <Users className="h-3 w-3" /> Tko je glasao
                          </p>
                          <div className="max-h-40 overflow-auto space-y-1">
                            {(meetingVotes[poll.id] || []).map(v => (
                              <div key={v.id} className="flex justify-between text-xs py-1 border-b border-white/50">
                                <span className="font-medium">{v.member_name}</span>
                                <span className="text-muted-foreground italic">{poll.options[v.option_index]}</span>
                              </div>
                            ))}
                            {(meetingVotes[poll.id] || []).length === 0 && (
                              <p className="text-xs text-muted-foreground italic">Nema glasova.</p>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ── Tab: Obavijesti ────────────────────────────────────────────── */}
          {activeTab === "notifications" && canNotify && (
            <div className="flex flex-col h-full">
              <div className="p-6 border-b border-border bg-secondary/10">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="text-lg font-bold">Obavijesti o sjednici</h3>
                    <p className="text-xs text-muted-foreground mt-1">
                      {meeting.status === 'completed' 
                        ? "Pošalji sažetak i obavijest o održanoj sjednici odabranim članovima."
                        : "Pošalji poziv na sjednicu i obavijest odabranim članovima."}
                    </p>
                  </div>
                  <Button 
                    onClick={() => {
                      if (notificationRecipients.length === 0) {
                        toast.error("Odaberite barem jednog primatelja.");
                        return;
                      }
                      setShowNotificationDialog(true);
                    }} 
                    disabled={notificationRecipients.length === 0}
                    className="gap-2 bg-primary text-primary-foreground hover:bg-primary/90"
                  >
                    <Mail className="h-4 w-4" />
                    {meeting.status === 'completed' ? "Pregledaj i pošalji sažetak" : "Pregledaj i pošalji poziv"}
                  </Button>
                </div>
                {notificationSent && (
                  <div className="mt-4 p-3 bg-green-50 border border-green-200 text-green-700 text-sm rounded-lg flex items-center gap-2">
                    <Check className="h-4 w-4" /> Obavijesti su uspješno poslane i trajno zabilježene u sustavu.
                  </div>
                )}

                {/* Trajna evidencija poslanih obavijesti isključivo za ovu sjednicu (ID: {meeting.id}) */}
                {(() => {
                  let storedRecipients: Array<{ name: string; email: string; sentAt?: string; sentBy?: string }> = [];
                  try {
                    if (meeting.notification_recipients) {
                      storedRecipients = typeof meeting.notification_recipients === 'string'
                        ? JSON.parse(meeting.notification_recipients)
                        : meeting.notification_recipients;
                    }
                  } catch {}

                  const relevantLogs = (logs || []).filter(l => 
                    Boolean(meeting.id && l.details && l.details.includes(`[ID:meeting:${meeting.id}]`))
                  );

                  if (!meeting.notification_sent_at && relevantLogs.length === 0) return null;

                  return (
                    <div className="mt-4 rounded-xl border border-emerald-300 bg-emerald-50/80 p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-emerald-950 flex items-center gap-1.5 uppercase tracking-wider">
                          <CheckCircle className="h-4 w-4 text-emerald-600" /> Evidencija poslanih obavijesti (Sjednica #{meeting.id})
                        </span>
                        <span className="text-[10px] font-semibold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full border border-emerald-200">
                          Trajni zapis predmeta
                        </span>
                      </div>

                      {meeting.notification_sent_at && (
                        <div className="text-xs text-emerald-950 bg-white/90 border border-emerald-200/80 rounded-xl p-3 space-y-1.5">
                          <div className="flex items-center justify-between font-semibold">
                            <span className="flex items-center gap-1.5 text-emerald-900">
                              <Clock className="h-3.5 w-3.5 text-emerald-600" /> 
                              Zadnje slanje: {formatInvitationDateTime(meeting.notification_sent_at)}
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
                                      {r.sentAt ? formatInvitationDateTime(r.sentAt) : formatInvitationDateTime(meeting.notification_sent_at!)}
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
                            Povijest slanja za ovu sjednicu ({relevantLogs.length}):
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
                                <p className="text-[11px] text-slate-700 line-clamp-2">{log.details.replace(/\s*\[ID:meeting:\d+\]/g, '')}</p>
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

        {/* Footer */}
        <ModalActionFooter
          className="rounded-b-2xl"
          left={
            isAdmin ? (
              <DeleteActionButton label="Obriši sjednicu" size="sm" onClick={handleDelete} />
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
              <CloseActionButton label="Zatvori" onClick={handleSafeClose} />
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

      <UnsavedChangesGuard
        when={isDirty}
        description={`Promjene na sjednici "${meeting.title}" još nisu spremljene. Ako prijeđete na drugi modul bez spremanja, izmjene će biti izgubljene.`}
        onDiscard={() => setIsDirty(false)}
        onSaveAndLeave={async () => { await handleSave(); return true }}
      />

      {showPdfPreview && (
        <EventPdfPreviewDialog
          type="meeting"
          id={meeting.id}
          title={meeting.title}
          onClose={() => setShowPdfPreview(false)}
        />
      )}

      <BoardNotificationDialog
        open={showNotificationDialog}
        onOpenChange={setShowNotificationDialog}
        type="meeting"
        item={{
          id: meeting.id,
          title: meeting.title || "",
          date: formatDateDMY(meeting.date, ""),
          time: meeting.start_time || '',
          location: meeting.location || '',
          status: meeting.status
        }}
        recipients={members
          .filter(m => Boolean(m && !m.doNotContact && notificationRecipients.includes(m.id) && m.email))
          .map(r => ({ id: r.id, email: r.email, name: r.name || "" }))
        }
        onSuccess={(data) => {
          setNotificationSent(true);
          if (data?.sentAt) {
            setMeeting(prev => ({
              ...prev,
              notification_sent_at: data.sentAt,
              notification_recipients: JSON.stringify(data.recipients || [])
            }));
          }
          reloadMeetings();
          setTimeout(() => setNotificationSent(false), 5000);
        }}
      />

      {editingMeetingPoll && (
        <EditPollDialog
          poll={editingMeetingPoll}
          open={!!editingMeetingPoll}
          onOpenChange={(open) => !open && setEditingMeetingPoll(null)}
          onPollUpdated={fetchMeetingPolls}
        />
      )}

      {showAddMeetingPoll && (
        <AddPollDialog
          onClose={() => setShowAddMeetingPoll(false)}
          onPollAdded={fetchMeetingPolls}
          defaultMeetingId={meeting.id}
        />
      )}
    </>

  )
}
