"use client"

import React, { useState, useEffect, useMemo, useCallback } from "react"
import { toast } from "sonner"
import { DesktopHeaderNav } from "@/components/desktop-header-nav"
import { useAuth } from "@/contexts/auth-context"
import { useMembers } from "@/contexts/members-context"
import { useLectures } from "@/contexts/lectures-context"
import { useMeetings } from "@/contexts/meetings-context"
import { useProjects } from "@/contexts/projects-context"
import { useLibrary } from "@/contexts/library-context"
import { useContacts } from "@/contexts/contacts-context"
import { useLinks } from "@/contexts/links-context"
import { useActivityLog } from "@/contexts/activity-log-context"
import { useSettings } from "@/contexts/settings-context"
import { formatDateTimeDMY } from "@/lib/utils"
import {
  Trash2,
  RotateCcw,
  Search,
  Eye,
  ShieldAlert,
  RefreshCw,
  CheckCircle2,
  Clock,
  User,
  Layers,
  Loader2,
  AlertCircle,
  AlertTriangle,
  X,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { CloseActionButton, DeleteActionButton, ACTION_BUTTON_STYLES } from "@/components/ui/action-bar"
import { SectionTabsBar } from "@/components/ui/section-tabs"

interface TrashItemRow {
  id: number
  entity_type: string
  entity_table: string
  original_id: string
  parent_id: string | null
  title: string
  subtitle: string | null
  data_json: string
  related_json: string | null
  deleted_by_id: string | null
  deleted_by_name: string
  deleted_by_role: string | null
  deleted_by_email: string | null
  deleted_at: string
  status: "trashed" | "restored"
  restored_at: string | null
  restored_by_id: string | null
  restored_by_name: string | null
}

interface TrashCounts {
  trashed: number
  restored: number
  byType: Record<string, number>
}

const ROLE_LABELS: Record<string, { label: string; cls: string }> = {
  admin: { label: "Administrator", cls: "bg-red-100 text-red-800 border-red-200" },
  moderator: { label: "Moderator", cls: "bg-blue-100 text-blue-800 border-blue-200" },
  member: { label: "Član", cls: "bg-slate-100 text-slate-700 border-slate-200" },
}

const DEFAULT_TYPE_LABELS: Record<string, string> = {
  member: "Član društva",
  lecture: "Predavanje / događaj",
  meeting: "Sjednica",
  poll: "Glasovanje / anketa",
  project: "Projekt",
  research_inquiry: "Upit i istraživanje",
  library_book: "Knjiga (Fizička knjižnica)",
  digital_book: "Knjiga (Digitalna knjižnica)",
  library_journal: "Časopis (Fizička knjižnica)",
  external_library: "Vanjska knjižnica / ustanova",
  library_contact_log: "Kontakt s ustanovom",
  contact: "Kontakt (Adresar)",
  useful_link: "Koristan link",
  vault_item: "Trezor lozinki",
  mailcrawl_lead: "Donacijski kontakt (Mailcrawl)",
  drive_file: "Google Drive datoteka/mapa",
  gmail_message: "Inbox e-mail poruka",
  gmail_template: "Gmail predložak / skica",
  member_payment: "Uplata članarine",
  member_function: "Funkcija člana u društvu",
  project_record: "Bilješka / zapis projekta",
  project_contributor: "Doprinositelj projekta",
  attachment: "Prilog / dokument",
  meeting_agenda_item: "Točka dnevnog reda",
  personal_todo: "Osobni zadatak (To-Do)",
  activity_logs_batch: "Arhiva dnevnika aktivnosti",
}

function tryPrettyJson(raw: string | null): any {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return raw
  }
}

export function TrashContent() {
  const { user } = useAuth()
  const { reloadMembers } = useMembers()
  const { refreshLectures } = useLectures()
  const { reload: reloadMeetings } = useMeetings()
  const { refreshProjects } = useProjects()
  const { refreshBooks, refreshJournals } = useLibrary()
  const { refreshContacts } = useContacts()
  const { refreshLinks } = useLinks()
  const { refreshLogs } = useActivityLog()
  const { refreshSettings } = useSettings()

  const [items, setItems] = useState<TrashItemRow[]>([])
  const [counts, setCounts] = useState<TrashCounts>({ trashed: 0, restored: 0, byType: {} })
  const [labels, setLabels] = useState<Record<string, string>>(DEFAULT_TYPE_LABELS)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null)

  const [statusTab, setStatusTab] = useState<"trashed" | "restored" | "all">("trashed")
  const [typeFilter, setTypeFilter] = useState<string>("all")
  const [deletedByFilter, setDeletedByFilter] = useState<string>("all")
  const [search, setSearch] = useState("")

  const [detailItem, setDetailItem] = useState<TrashItemRow | null>(null)
  const [restoreConfirmItem, setRestoreConfirmItem] = useState<TrashItemRow | null>(null)
  const [restoringId, setRestoringId] = useState<number | null>(null)
  const [permanentDeleteItem, setPermanentDeleteItem] = useState<TrashItemRow | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [emptyTrashOpen, setEmptyTrashOpen] = useState(false)
  const [emptyTrashConfirmed, setEmptyTrashConfirmed] = useState(false)
  const [emptyingTrash, setEmptyingTrash] = useState(false)

  const isAdmin = user?.role === "admin"

  const fetchTrash = useCallback(async () => {
    if (!isAdmin) return
    setIsLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({
        status: statusTab,
        entityType: typeFilter,
      })
      const res = await fetch(`/api/trash?${params.toString()}`, {
        cache: "no-store",
        headers: {
          "x-user-role": user?.role || "",
          "x-user-id": String(user?.id || ""),
          "x-user-name": user?.name || "",
        },
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || "Greška pri učitavanju smeća.")
      }
      setItems(Array.isArray(data.items) ? data.items : [])
      if (data.counts) setCounts(data.counts)
      if (data.labels) setLabels({ ...DEFAULT_TYPE_LABELS, ...data.labels })
    } catch (err: any) {
      setError(err?.message || "Nije moguće učitati stavke iz smeća.")
    } finally {
      setIsLoading(false)
    }
  }, [isAdmin, statusTab, typeFilter, user?.id, user?.name, user?.role])

  useEffect(() => {
    fetchTrash()
  }, [fetchTrash])

  const uniqueDeletedByUsers = useMemo(() => {
    const names = new Set<string>()
    for (const item of items) {
      if (item.deleted_by_name) names.add(item.deleted_by_name)
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, "hr"))
  }, [items])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    return items.filter((item) => {
      if (deletedByFilter !== "all" && item.deleted_by_name !== deletedByFilter) {
        return false
      }
      if (!q) return true
      const typeLabel = (labels[item.entity_type] || item.entity_type).toLowerCase()
      return (
        item.title.toLowerCase().includes(q) ||
        (item.subtitle || "").toLowerCase().includes(q) ||
        item.deleted_by_name.toLowerCase().includes(q) ||
        typeLabel.includes(q) ||
        item.data_json.toLowerCase().includes(q)
      )
    })
  }, [items, deletedByFilter, search, labels])

  useEffect(() => {
    if (statusTab === "restored") {
      setSelectedIds([])
      return
    }
    const activeTrashedIds = new Set(items.filter((i) => i.status === "trashed").map((i) => i.id))
    setSelectedIds((prev) => {
      const next = prev.filter((id) => activeTrashedIds.has(id))
      return next.length === prev.length ? prev : next
    })
  }, [items, statusTab])

  const selectableFilteredItems = useMemo(
    () => filteredItems.filter((item) => item.status === "trashed"),
    [filteredItems]
  )

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const selectedItems = useMemo(
    () => items.filter((item) => item.status === "trashed" && selectedIdSet.has(item.id)),
    [items, selectedIdSet]
  )

  const selectedVisibleCount = useMemo(
    () => selectableFilteredItems.filter((item) => selectedIdSet.has(item.id)).length,
    [selectableFilteredItems, selectedIdSet]
  )

  const allVisibleSelected =
    selectableFilteredItems.length > 0 && selectedVisibleCount === selectableFilteredItems.length

  const someVisibleSelected =
    selectedVisibleCount > 0 && selectedVisibleCount < selectableFilteredItems.length

  const toggleSelectItem = (id: number, checked: boolean) => {
    setSelectedIds((prev) => {
      if (checked) {
        return prev.includes(id) ? prev : [...prev, id]
      }
      return prev.filter((x) => x !== id)
    })
  }

  const toggleSelectAllVisible = (checked: boolean) => {
    const visibleIds = selectableFilteredItems.map((item) => item.id)
    if (visibleIds.length === 0) return
    const visibleSet = new Set(visibleIds)
    setSelectedIds((prev) => {
      if (checked) {
        const merged = new Set([...prev, ...visibleIds])
        return Array.from(merged)
      }
      return prev.filter((id) => !visibleSet.has(id))
    })
  }

  const refreshContextForType = async (entityType: string) => {
    try {
      switch (entityType) {
        case "member":
        case "member_payment":
        case "member_function":
          await reloadMembers()
          break
        case "lecture":
          await refreshLectures()
          break
        case "meeting":
        case "meeting_agenda_item":
          await reloadMeetings()
          break
        case "project":
        case "project_record":
        case "project_contributor":
          await refreshProjects()
          break
        case "library_book":
          await refreshBooks()
          break
        case "library_journal":
          await refreshJournals()
          break
        case "contact":
          await refreshContacts()
          break
        case "useful_link":
          await refreshLinks()
          break
        case "attachment":
          await Promise.all([
            refreshLectures(),
            reloadMeetings(),
            refreshProjects(),
            refreshBooks(),
            refreshJournals(),
          ])
          break
        case "personal_todo":
          await Promise.all([reloadMembers(), refreshSettings()])
          break
        default:
          break
      }
      await refreshLogs()
    } catch (e) {
      console.warn("Context refresh warning after undelete:", e)
    }
  }

  const handleRestore = async (item: TrashItemRow) => {
    setRestoringId(item.id)
    setNotice(null)
    try {
      const res = await fetch("/api/trash", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": user?.role || "",
          "x-user-id": String(user?.id || ""),
          "x-user-name": user?.name || "",
        },
        body: JSON.stringify({
          action: "restore",
          id: item.id,
          actor: user
            ? { id: String(user.id), name: user.name, role: user.role, email: user.email }
            : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Vraćanje stavke nije uspjelo.")
      }
      setRestoreConfirmItem(null)
      setDetailItem(null)
      setNotice({
        type: "success",
        text: data.message || `Stavka "${item.title}" uspješno je vraćena iz smeća (Undelete).`,
      })
      await Promise.all([fetchTrash(), refreshContextForType(item.entity_type)])
    } catch (err: any) {
      setNotice({
        type: "error",
        text: err?.message || "Greška pri vraćanju stavke iz smeća.",
      })
    } finally {
      setRestoringId(null)
    }
  }

  const handlePermanentDelete = async (item: TrashItemRow) => {
    setDeletingId(item.id)
    setNotice(null)
    try {
      const res = await fetch("/api/trash", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": user?.role || "",
          "x-user-id": String(user?.id || ""),
          "x-user-name": user?.name || "",
        },
        body: JSON.stringify({
          action: "permanent_delete",
          id: item.id,
          actor: user
            ? { id: String(user.id), name: user.name, role: user.role, email: user.email }
            : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Trajno brisanje stavke nije uspjelo.")
      }
      setPermanentDeleteItem(null)
      if (detailItem?.id === item.id) {
        setDetailItem(null)
      }
      const msg = data.message || `Stavka „${item.title}” trajno je obrisana iz smeća.`
      setNotice({ type: "success", text: msg })
      toast.success(msg)
      await Promise.all([fetchTrash(), refreshLogs()])
    } catch (err: any) {
      const errMsg = err?.message || "Greška pri trajnom brisanju stavke iz smeća."
      setNotice({ type: "error", text: errMsg })
      toast.error(errMsg)
    } finally {
      setDeletingId(null)
    }
  }

  const handleEmptyTrash = async () => {
    if (!emptyTrashConfirmed) return
    setEmptyingTrash(true)
    setNotice(null)
    try {
      const res = await fetch("/api/trash", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": user?.role || "",
          "x-user-id": String(user?.id || ""),
          "x-user-name": user?.name || "",
        },
        body: JSON.stringify({
          action: "empty_trash",
          actor: user
            ? { id: String(user.id), name: user.name, role: user.role, email: user.email }
            : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Pražnjenje smeća nije uspjelo.")
      }
      setEmptyTrashOpen(false)
      setEmptyTrashConfirmed(false)
      setSelectedIds([])
      setDetailItem(null)
      const msg = data.message || "Smeće je trajno ispražnjeno."
      setNotice({ type: "success", text: msg })
      toast.success(msg)
      await Promise.all([fetchTrash(), refreshLogs()])
    } catch (err: any) {
      const errMsg = err?.message || "Greška pri pražnjenju smeća."
      setNotice({ type: "error", text: errMsg })
      toast.error(errMsg)
    } finally {
      setEmptyingTrash(false)
    }
  }

  const handleBulkPermanentDelete = async () => {
    const idsToDelete = selectedItems.map((i) => i.id)
    if (idsToDelete.length === 0) return
    setBulkDeleting(true)
    setNotice(null)
    try {
      const res = await fetch("/api/trash", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": user?.role || "",
          "x-user-id": String(user?.id || ""),
          "x-user-name": user?.name || "",
        },
        body: JSON.stringify({
          action: "permanent_delete_bulk",
          ids: idsToDelete,
          actor: user
            ? { id: String(user.id), name: user.name, role: user.role, email: user.email }
            : undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok || !data.success) {
        throw new Error(data.error || "Skupno trajno brisanje nije uspjelo.")
      }
      setBulkDeleteOpen(false)
      setSelectedIds([])
      if (detailItem && idsToDelete.includes(detailItem.id)) {
        setDetailItem(null)
      }
      const msg = data.message || `Trajno je obrisano ${idsToDelete.length} stavki iz smeća.`
      setNotice({ type: "success", text: msg })
      toast.success(msg)
      await Promise.all([fetchTrash(), refreshLogs()])
    } catch (err: any) {
      const errMsg = err?.message || "Greška pri skupnom trajnom brisanju iz smeća."
      setNotice({ type: "error", text: errMsg })
      toast.error(errMsg)
    } finally {
      setBulkDeleting(false)
    }
  }

  if (!isAdmin) {
    return (
      <main className="flex-1 min-w-0 p-6 flex items-center justify-center">
        <Card className="max-w-md w-full border-red-200 bg-red-50/40">
          <CardContent className="p-8 text-center space-y-3">
            <ShieldAlert className="h-12 w-12 text-red-600 mx-auto" />
            <h2 className="text-xl font-bold text-foreground">Pristup odbijen</h2>
            <p className="text-sm text-muted-foreground">
              Smeće i evidenciju obrisanih stavki vidi jedino administrator sustava.
            </p>
          </CardContent>
        </Card>
      </main>
    )
  }

  return (
    <main className="flex-1 min-w-0 overflow-auto pb-24">
      <DesktopHeaderNav activeItem="trash" showBar />

      <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-3 rounded-2xl bg-red-500/10 text-red-600 border border-red-200 shrink-0">
              <Trash2 className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="font-serif text-2xl md:text-3xl font-bold tracking-tight">
                  Smeće i evidencija brisanja
                </h1>
                <Badge className="bg-red-100 text-red-800 border-red-200">
                  Samo administrator
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground mt-1">
                Svaka stavka koju bilo koji korisnik obriše u sustavu pohranjuje se ovdje s potpunim tragom tko ju je obrisao te mogućnošću povrata (Undelete) ili trajnog brisanja.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {counts.trashed > 0 && (
              <DeleteActionButton
                size="sm"
                label={`Isprazni smeće (${counts.trashed})`}
                disabled={isLoading || emptyingTrash}
                onClick={() => {
                  setEmptyTrashConfirmed(false)
                  setEmptyTrashOpen(true)
                }}
              />
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={fetchTrash}
              disabled={isLoading}
              className="gap-2 shrink-0"
            >
              <RefreshCw className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`} />
              Osvježi
            </Button>
          </div>
        </div>

        {/* Notice */}
        {notice && (
          <div
            className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
              notice.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                : "border-red-200 bg-red-50 text-red-900"
            }`}
          >
            <div className="flex items-center gap-2">
              {notice.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
              )}
              <span>{notice.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Stats cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Card>
            <CardContent className="p-5 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Aktivno u smeću
                </p>
                <p className="text-3xl font-bold text-red-600 mt-1">{counts.trashed}</p>
              </div>
              <div className="p-3 rounded-xl bg-red-50 text-red-600">
                <Trash2 className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Vraćeno u sustav (Undelete)
                </p>
                <p className="text-3xl font-bold text-emerald-600 mt-1">{counts.restored}</p>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 text-emerald-600">
                <RotateCcw className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-5 flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Kategorija u smeću
                </p>
                <p className="text-3xl font-bold text-primary mt-1">
                  {Object.keys(counts.byType || {}).length}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-primary/10 text-primary">
                <Layers className="h-5 w-5" />
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Tabs & Filters */}
        <Card>
          <CardHeader className="pb-4">
            <SectionTabsBar
              variant="page"
              className="mb-0"
              value={statusTab}
              onValueChange={v => setStatusTab(v as "trashed" | "restored" | "all")}
              ariaLabel="Filter statusa smeća"
              tabs={[
                {
                  id: "trashed",
                  label: "U smeću",
                  icon: Trash2,
                  count: counts.trashed,
                  badgeTone: "danger",
                },
                {
                  id: "restored",
                  label: "Povijest vraćenih",
                  shortLabel: "Vraćeni",
                  icon: RotateCcw,
                  count: counts.restored,
                  badgeTone: "success",
                },
                {
                  id: "all",
                  label: "Sve",
                  icon: Layers,
                  count: counts.trashed + counts.restored,
                },
              ]}
            />
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Pretraži po nazivu, korisniku ili sadržaju..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="pl-9"
                />
              </div>

              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Sve kategorije" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Sve kategorije</SelectItem>
                  {Object.entries(labels).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                      {counts.byType[key] ? ` (${counts.byType[key]})` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={deletedByFilter} onValueChange={setDeletedByFilter}>
                <SelectTrigger>
                  <SelectValue placeholder="Svi korisnici" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Svi korisnici koji su brisali</SelectItem>
                  {uniqueDeletedByUsers.map((name) => (
                    <SelectItem key={name} value={name}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {selectedItems.length > 0 && (
              <div className="rounded-xl border-2 border-red-300 bg-red-50/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 text-sm">
                  <Badge className="bg-red-600 text-white border-red-700 font-bold">
                    Označeno stavki: {selectedItems.length}
                  </Badge>
                  {!allVisibleSelected && selectableFilteredItems.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs bg-white border-red-200 text-red-900 hover:bg-red-100"
                      onClick={() => toggleSelectAllVisible(true)}
                    >
                      Označi sve vidljive ({selectableFilteredItems.length})
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs bg-white"
                    onClick={() => setSelectedIds([])}
                  >
                    Poništi odabir
                  </Button>
                </div>
                <DeleteActionButton
                  size="sm"
                  label={`Trajno obriši označeno (${selectedItems.length})`}
                  loading={bulkDeleting}
                  loadingLabel="Brisanje…"
                  disabled={bulkDeleting || emptyingTrash}
                  onClick={() => setBulkDeleteOpen(true)}
                />
              </div>
            )}

            {error ? (
              <div className="rounded-xl border border-red-200 bg-red-50 p-6 text-center text-sm text-red-700">
                {error}
              </div>
            ) : isLoading ? (
              <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
                <Loader2 className="h-8 w-8 animate-spin mb-3" />
                <p className="text-sm">Učitavanje stavki iz smeća...</p>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center border border-dashed rounded-xl">
                <Trash2 className="h-10 w-10 text-muted-foreground/30 mb-3" />
                <p className="font-semibold text-muted-foreground">
                  {statusTab === "trashed"
                    ? "Smeće je trenutno prazno"
                    : "Nema zapisa koji odgovaraju odabranim filterima"}
                </p>
                <p className="text-xs text-muted-foreground/70 mt-1 max-w-md">
                  Sve stavke koje budu obrisane u bilo kojem dijelu aplikacije bit će pohranjene ovdje dok ih administrator ne vrati ili trajno obriše.
                </p>
              </div>
            ) : (
              <>
                {/* Mobilni prikaz kartica */}
                <div className="md:hidden space-y-3">
                  {selectableFilteredItems.length > 0 && (
                    <label className="flex items-center justify-between rounded-xl border border-border bg-muted/30 px-3.5 py-2.5 text-xs font-semibold cursor-pointer select-none">
                      <span className="flex items-center gap-2.5">
                        <Checkbox
                          checked={allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false}
                          onCheckedChange={(checked) => toggleSelectAllVisible(checked === true)}
                          aria-label="Označi sve vidljive stavke u smeću"
                          className="data-[state=indeterminate]:bg-primary/80 data-[state=indeterminate]:text-primary-foreground data-[state=indeterminate]:border-primary"
                        />
                        Označi sve vidljive ({selectableFilteredItems.length})
                      </span>
                      {selectedVisibleCount > 0 && (
                        <span className="text-red-700 font-bold">
                          Odabrano: {selectedVisibleCount}
                        </span>
                      )}
                    </label>
                  )}
                  {filteredItems.map((item) => {
                    const typeLabel = labels[item.entity_type] || item.entity_type
                    const roleInfo = ROLE_LABELS[(item.deleted_by_role || "").toLowerCase()] || {
                      label: item.deleted_by_role || "Korisnik",
                      cls: "bg-slate-100 text-slate-700 border-slate-200",
                    }
                    const isRestoring = restoringId === item.id
                    const isDeleting = deletingId === item.id
                    const isSelected = item.status === "trashed" && selectedIdSet.has(item.id)
                    return (
                      <div
                        key={`m-${item.id}`}
                        className={`rounded-xl border p-3.5 shadow-2xs space-y-2.5 transition-colors ${
                          isSelected ? "border-red-300 bg-red-50/40" : "border-border bg-card"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            {item.status === "trashed" && (
                              <Checkbox
                                checked={isSelected}
                                onCheckedChange={(checked) => toggleSelectItem(item.id, checked === true)}
                                aria-label={`Označi stavku ${item.title}`}
                              />
                            )}
                            <Badge variant="outline" className="text-[10px] font-semibold">
                              {typeLabel}
                            </Badge>
                            <span className="text-[10px] font-mono text-muted-foreground">
                              ID: {item.original_id}
                            </span>
                          </div>
                          {item.status === "restored" ? (
                            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] shrink-0">
                              Vraćeno
                            </Badge>
                          ) : (
                            <Badge className="bg-red-100 text-red-800 border-red-200 text-[10px] shrink-0">
                              U smeću
                            </Badge>
                          )}
                        </div>

                        <div>
                          <p className="font-semibold text-sm text-foreground break-words">{item.title}</p>
                          {item.subtitle && (
                            <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{item.subtitle}</p>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground border-t border-border pt-2">
                          <span className="inline-flex items-center gap-1 font-medium text-foreground">
                            <User className="h-3.5 w-3.5 text-muted-foreground" />
                            {item.deleted_by_name}
                          </span>
                          <Badge variant="outline" className={`text-[10px] ${roleInfo.cls}`}>
                            {roleInfo.label}
                          </Badge>
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] ml-auto">
                            <Clock className="h-3 w-3" />
                            {formatDateTimeDMY(item.deleted_at, "—")}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <Button
                            variant="outline"
                            size="sm"
                            className="flex-1 min-w-[90px] gap-1.5 h-8 text-xs"
                            onClick={() => setDetailItem(item)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Detalji
                          </Button>
                          {item.status === "trashed" && (
                            <>
                              <Button
                                size="sm"
                                className="flex-1 min-w-[120px] gap-1.5 h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                disabled={isRestoring || isDeleting}
                                onClick={() => setRestoreConfirmItem(item)}
                              >
                                {isRestoring ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <RotateCcw className="h-3.5 w-3.5" />
                                )}
                                Vrati (Undelete)
                              </Button>
                              <DeleteActionButton
                                size="sm"
                                label="Trajno obriši"
                                className="flex-1 min-w-[120px]"
                                loading={isDeleting}
                                loadingLabel="Brisanje…"
                                disabled={isRestoring || isDeleting}
                                onClick={() => setPermanentDeleteItem(item)}
                              />
                            </>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>

                {/* Desktop tablica */}
                <div className="hidden md:block overflow-x-auto rounded-xl border border-border">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40">
                      {statusTab !== "restored" && (
                        <TableHead className="w-10">
                          <Checkbox
                            checked={allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false}
                            disabled={selectableFilteredItems.length === 0}
                            onCheckedChange={(checked) => toggleSelectAllVisible(checked === true)}
                            aria-label="Označi sve vidljive stavke u smeću"
                            title="Označi sve vidljive stavke"
                            className="data-[state=indeterminate]:bg-primary/80 data-[state=indeterminate]:text-primary-foreground data-[state=indeterminate]:border-primary"
                          />
                        </TableHead>
                      )}
                      <TableHead>Stavka i kategorija</TableHead>
                      <TableHead>Obrisao korisnik</TableHead>
                      <TableHead>Datum brisanja</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Akcije</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredItems.map((item) => {
                      const typeLabel = labels[item.entity_type] || item.entity_type
                      const roleInfo = ROLE_LABELS[(item.deleted_by_role || "").toLowerCase()] || {
                        label: item.deleted_by_role || "Korisnik",
                        cls: "bg-slate-100 text-slate-700 border-slate-200",
                      }
                      const isRestoring = restoringId === item.id
                      const isDeleting = deletingId === item.id
                      const isSelected = item.status === "trashed" && selectedIdSet.has(item.id)

                      return (
                        <TableRow
                          key={item.id}
                          className={isSelected ? "bg-red-50/50 hover:bg-red-50/80" : "hover:bg-muted/20"}
                        >
                          {statusTab !== "restored" && (
                            <TableCell className="w-10 align-middle">
                              {item.status === "trashed" ? (
                                <Checkbox
                                  checked={isSelected}
                                  onCheckedChange={(checked) => toggleSelectItem(item.id, checked === true)}
                                  aria-label={`Označi stavku ${item.title}`}
                                />
                              ) : null}
                            </TableCell>
                          )}
                          <TableCell className="max-w-md">
                            <div className="space-y-1">
                              <div className="flex items-center gap-2 flex-wrap">
                                <Badge variant="outline" className="text-[10px] font-semibold">
                                  {typeLabel}
                                </Badge>
                                <span className="text-[10px] font-mono text-muted-foreground">
                                  ID: {item.original_id}
                                </span>
                              </div>
                              <p className="font-semibold text-sm text-foreground break-words">
                                {item.title}
                              </p>
                              {item.subtitle && (
                                <p className="text-xs text-muted-foreground truncate max-w-sm" title={item.subtitle}>
                                  {item.subtitle}
                                </p>
                              )}
                            </div>
                          </TableCell>

                          <TableCell>
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5 font-medium text-sm">
                                <User className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                                <span>{item.deleted_by_name}</span>
                              </div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <Badge variant="outline" className={`text-[10px] ${roleInfo.cls}`}>
                                  {roleInfo.label}
                                </Badge>
                                {item.deleted_by_email && (
                                  <span className="text-[11px] text-muted-foreground">
                                    {item.deleted_by_email}
                                  </span>
                                )}
                              </div>
                            </div>
                          </TableCell>

                          <TableCell className="whitespace-nowrap">
                            <div className="flex items-center gap-1.5 text-xs font-mono text-muted-foreground">
                              <Clock className="h-3.5 w-3.5 shrink-0" />
                              <span>{formatDateTimeDMY(item.deleted_at, "—")}</span>
                            </div>
                          </TableCell>

                          <TableCell>
                            {item.status === "restored" ? (
                              <div className="space-y-1">
                                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[11px]">
                                  Vraćeno u sustav
                                </Badge>
                                {item.restored_at && (
                                  <p className="text-[11px] text-muted-foreground">
                                    {formatDateTimeDMY(item.restored_at, "")}
                                    {item.restored_by_name ? ` • ${item.restored_by_name}` : ""}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <Badge className="bg-red-100 text-red-800 border-red-200 text-[11px]">
                                U smeću
                              </Badge>
                            )}
                          </TableCell>

                          <TableCell className="text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <Button
                                variant="outline"
                                size="sm"
                                className="gap-1.5 h-8 text-xs"
                                onClick={() => setDetailItem(item)}
                              >
                                <Eye className="h-3.5 w-3.5" />
                                Detalji
                              </Button>

                              {item.status === "trashed" && (
                                <>
                                  <Button
                                    size="sm"
                                    className="gap-1.5 h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                    disabled={isRestoring || isDeleting}
                                    onClick={() => setRestoreConfirmItem(item)}
                                  >
                                    {isRestoring ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <RotateCcw className="h-3.5 w-3.5" />
                                    )}
                                    Vrati (Undelete)
                                  </Button>
                                  <DeleteActionButton
                                    size="sm"
                                    label="Trajno obriši"
                                    loading={isDeleting}
                                    loadingLabel="Brisanje…"
                                    disabled={isRestoring || isDeleting}
                                    onClick={() => setPermanentDeleteItem(item)}
                                  />
                                </>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Details modal */}
      <Dialog open={!!detailItem} onOpenChange={(open) => !open && setDetailItem(null)}>
        <DialogContent className="max-w-3xl max-h-[88vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 flex-wrap">
              <span>{detailItem?.title}</span>
              {detailItem && (
                <Badge variant="outline">
                  {labels[detailItem.entity_type] || detailItem.entity_type}
                </Badge>
              )}
            </DialogTitle>
            <DialogDescription>
              {detailItem && (
                <>
                  Obrisao: <strong>{detailItem.deleted_by_name}</strong> (
                  {ROLE_LABELS[(detailItem.deleted_by_role || "").toLowerCase()]?.label ||
                    detailItem.deleted_by_role ||
                    "korisnik"}
                  ) dana <strong>{formatDateTimeDMY(detailItem.deleted_at, "—")}</strong>
                </>
              )}
            </DialogDescription>
          </DialogHeader>

          {detailItem && (
            <div className="flex-1 overflow-y-auto space-y-4 pr-1 text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl border bg-muted/30 p-3">
                <div>
                  <span className="text-muted-foreground block">Tablica / izvor</span>
                  <span className="font-mono font-semibold">{detailItem.entity_table}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Izvorni ID</span>
                  <span className="font-mono font-semibold">{detailItem.original_id}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Matični ID</span>
                  <span className="font-mono font-semibold">{detailItem.parent_id || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block">Status</span>
                  <span className="font-semibold">
                    {detailItem.status === "restored" ? "Vraćeno" : "U smeću"}
                  </span>
                </div>
              </div>

              <div>
                <h4 className="font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                  Pohranjeni podaci obrisane stavke
                </h4>
                <pre className="rounded-xl border bg-slate-950 text-slate-100 p-4 overflow-x-auto text-[11px] leading-relaxed">
                  {JSON.stringify(tryPrettyJson(detailItem.data_json), null, 2)}
                </pre>
              </div>

              {detailItem.related_json && (
                <div>
                  <h4 className="font-bold uppercase tracking-wider text-muted-foreground mb-1.5">
                    Povezani zapisi (prisutnost, glasovi, dnevnici...)
                  </h4>
                  <pre className="rounded-xl border bg-slate-950 text-slate-100 p-4 overflow-x-auto text-[11px] leading-relaxed">
                    {JSON.stringify(tryPrettyJson(detailItem.related_json), null, 2)}
                  </pre>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="gap-2.5 sm:justify-between">
            <div className="flex items-center">
              {detailItem?.status === "trashed" && (
                <DeleteActionButton
                  label="Trajno obriši"
                  loading={deletingId === detailItem.id}
                  loadingLabel="Brisanje…"
                  disabled={restoringId === detailItem.id || deletingId === detailItem.id}
                  onClick={() => setPermanentDeleteItem(detailItem)}
                />
              )}
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <CloseActionButton label="Zatvori" onClick={() => setDetailItem(null)} />
              {detailItem?.status === "trashed" && (
                <Button
                  className={ACTION_BUTTON_STYLES.finish}
                  disabled={restoringId === detailItem.id || deletingId === detailItem.id}
                  onClick={() => handleRestore(detailItem)}
                >
                  {restoringId === detailItem.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <RotateCcw className="h-4 w-4" />
                  )}
                  Vrati iz smeća (Undelete)
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Restore confirmation modal */}
      <Dialog
        open={!!restoreConfirmItem}
        onOpenChange={(open) => !open && setRestoreConfirmItem(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <RotateCcw className="h-5 w-5 text-emerald-600" />
              Vraćanje stavke iz smeća
            </DialogTitle>
            <DialogDescription>
              Jeste li sigurni da želite vratiti stavku{" "}
              <strong>&ldquo;{restoreConfirmItem?.title}&rdquo;</strong> natrag u aktivni sustav?
            </DialogDescription>
          </DialogHeader>
          {restoreConfirmItem && (
            <div className="rounded-lg border bg-muted/40 p-3 text-xs space-y-1">
              <p>
                <span className="text-muted-foreground">Kategorija:</span>{" "}
                <strong>{labels[restoreConfirmItem.entity_type] || restoreConfirmItem.entity_type}</strong>
              </p>
              <p>
                <span className="text-muted-foreground">Obrisao:</span>{" "}
                <strong>{restoreConfirmItem.deleted_by_name}</strong> ({formatDateTimeDMY(restoreConfirmItem.deleted_at, "—")})
              </p>
            </div>
          )}
          <DialogFooter>
            <CloseActionButton label="Odustani" onClick={() => setRestoreConfirmItem(null)} />
            <Button
              className={ACTION_BUTTON_STYLES.finish}
              disabled={!restoreConfirmItem || restoringId === restoreConfirmItem.id}
              onClick={() => restoreConfirmItem && handleRestore(restoreConfirmItem)}
            >
              {restoringId === restoreConfirmItem?.id ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <RotateCcw className="h-4 w-4" />
              )}
              Potvrdi povrat (Undelete)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Single permanent delete confirmation modal */}
      <Dialog
        open={!!permanentDeleteItem}
        onOpenChange={(open) => {
          if (!open && deletingId === null) setPermanentDeleteItem(null)
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-700">
              <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
              Trajno brisanje stavke iz smeća
            </DialogTitle>
            <DialogDescription>
              Stavka <strong>&ldquo;{permanentDeleteItem?.title}&rdquo;</strong> bit će{" "}
              <strong className="text-red-700">trajno i nepovratno uklonjena</strong> iz Smeća. Naknadni povrat (Undelete) više neće biti moguć.
            </DialogDescription>
          </DialogHeader>
          {permanentDeleteItem && (
            <div className="rounded-lg border border-red-200 bg-red-50/50 p-3 text-xs space-y-1">
              <p>
                <span className="text-muted-foreground">Kategorija:</span>{" "}
                <strong>{labels[permanentDeleteItem.entity_type] || permanentDeleteItem.entity_type}</strong>
              </p>
              <p>
                <span className="text-muted-foreground">Izvorni ID:</span>{" "}
                <span className="font-mono font-semibold">{permanentDeleteItem.original_id}</span>
              </p>
              <p>
                <span className="text-muted-foreground">Izvorno obrisao:</span>{" "}
                <strong>{permanentDeleteItem.deleted_by_name}</strong> ({formatDateTimeDMY(permanentDeleteItem.deleted_at, "—")})
              </p>
            </div>
          )}
          <DialogFooter className="gap-2.5">
            <CloseActionButton
              label="Odustani"
              disabled={deletingId !== null}
              onClick={() => setPermanentDeleteItem(null)}
            />
            <Button
              type="button"
              className="rounded-full h-10 px-5 font-bold bg-red-600 hover:bg-red-700 text-white border-2 border-red-700 shadow-md gap-2"
              disabled={!permanentDeleteItem || deletingId === permanentDeleteItem.id}
              onClick={() => permanentDeleteItem && handlePermanentDelete(permanentDeleteItem)}
            >
              {deletingId === permanentDeleteItem?.id ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              Trajno obriši
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Empty trash confirmation modal */}
      <Dialog
        open={emptyTrashOpen}
        onOpenChange={(open) => {
          if (!open && !emptyingTrash) {
            setEmptyTrashOpen(false)
            setEmptyTrashConfirmed(false)
          }
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-700">
              <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
              Trajno pražnjenje smeća
            </DialogTitle>
            <DialogDescription>
              Ova radnja će <strong className="text-red-700">trajno i nepovratno obrisati sve aktivne stavke u smeću ({counts.trashed})</strong>. Zapisnik već vraćenih stavki (<em>Povijest vraćenih</em>) ostaje sačuvan.
            </DialogDescription>
          </DialogHeader>

          <label className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50/60 p-3 text-xs text-red-950 cursor-pointer select-none">
            <Checkbox
              checked={emptyTrashConfirmed}
              onCheckedChange={(checked) => setEmptyTrashConfirmed(checked === true)}
              className="mt-0.5 border-red-400 data-[state=checked]:bg-red-600 data-[state=checked]:border-red-600"
            />
            <span>
              Razumijem da će svih <strong>{counts.trashed}</strong> stavki iz smeća biti trajno obrisano bez mogućnosti naknadnog povrata (Undelete).
            </span>
          </label>

          <DialogFooter className="gap-2.5">
            <CloseActionButton
              label="Odustani"
              disabled={emptyingTrash}
              onClick={() => {
                setEmptyTrashOpen(false)
                setEmptyTrashConfirmed(false)
              }}
            />
            <Button
              type="button"
              className="rounded-full h-10 px-5 font-bold bg-red-600 hover:bg-red-700 text-white border-2 border-red-700 shadow-md gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              disabled={!emptyTrashConfirmed || emptyingTrash}
              onClick={handleEmptyTrash}
            >
              {emptyingTrash ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              Trajno isprazni smeće
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk permanent delete confirmation modal */}
      <Dialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => {
          if (!open && !bulkDeleting) setBulkDeleteOpen(false)
        }}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-red-700">
              <AlertTriangle className="h-5 w-5 text-red-600 shrink-0" />
              Trajno brisanje označenih stavki ({selectedItems.length})
            </DialogTitle>
            <DialogDescription>
              Odabranih <strong>{selectedItems.length}</strong> stavki bit će{" "}
              <strong className="text-red-700">trajno i nepovratno uklonjeno</strong> iz Smeća bez mogućnosti naknadnog povrata (Undelete).
            </DialogDescription>
          </DialogHeader>

          {selectedItems.length > 0 && (
            <div className="max-h-48 overflow-y-auto rounded-lg border border-red-200 bg-red-50/50 p-3 text-xs space-y-1.5">
              {selectedItems.slice(0, 8).map((item) => (
                <div key={`sel-${item.id}`} className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-foreground truncate">{item.title}</span>
                  <Badge variant="outline" className="text-[10px] shrink-0 bg-white">
                    {labels[item.entity_type] || item.entity_type}
                  </Badge>
                </div>
              ))}
              {selectedItems.length > 8 && (
                <p className="text-[11px] font-medium text-red-800 pt-1 border-t border-red-200/70">
                  … i još {selectedItems.length - 8} označenih stavki
                </p>
              )}
            </div>
          )}

          <DialogFooter className="gap-2.5">
            <CloseActionButton
              label="Odustani"
              disabled={bulkDeleting}
              onClick={() => setBulkDeleteOpen(false)}
            />
            <Button
              type="button"
              className="rounded-full h-10 px-5 font-bold bg-red-600 hover:bg-red-700 text-white border-2 border-red-700 shadow-md gap-2"
              disabled={selectedItems.length === 0 || bulkDeleting}
              onClick={handleBulkPermanentDelete}
            >
              {bulkDeleting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="h-4 w-4" />
              )}
              Trajno obriši ({selectedItems.length})
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}
