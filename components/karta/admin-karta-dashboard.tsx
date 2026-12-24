"use client"

import React, { useCallback, useEffect, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Inbox,
  Layers,
  Loader2,
  Mail,
  Map as MapIcon,
  MapPin,
  PencilLine,
  PlusCircle,
  RefreshCw,
  Send,
  Upload,
  Users,
  XCircle,
} from "lucide-react"
import { toast } from "sonner"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { SectionTabsBar, type SectionTabItem } from "@/components/ui/section-tabs"
import {
  CloseActionButton,
  DeleteActionButton,
  FinishActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"
import { formatDateDMY } from "@/lib/utils"
import {
  SINGLE_PLACE_ERROR_MESSAGE,
  cleanCountry,
  formatIsoDateToDMY,
  normalizeHr,
  normalizeParishName,
  normalizePersonName,
  normalizePlaceName,
  normalizeSurnamesRaw,
  validateSinglePlaceName,
} from "@/lib/karta/normalize"
import type { PublicLayerDto } from "@/lib/karta/public-dto"
import { AdminKartaLayersPanel } from "./admin-karta-layers-panel"
import { KartaCountrySelect } from "./karta-country-select"

const MiniPinPickerMap = dynamic(() => import("./mini-pin-picker-map"), { ssr: false })

type AdminTab = "prijave" | "izmjene" | "kontakti" | "podaci" | "slojevi" | "izvoz"

export function AdminKartaDashboard() {
  const [tab, setTab] = useState<AdminTab>("prijave")
  const [overview, setOverview] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const [newSubs, setNewSubs] = useState<any[]>([])
  const [editSubs, setEditSubs] = useState<any[]>([])
  const [contactReqs, setContactReqs] = useState<any[]>([])
  const [dataSubView, setDataSubView] = useState<"researchers" | "entries">("researchers")
  const [researchers, setResearchers] = useState<any[]>([])
  const [researchersQuery, setResearchersQuery] = useState("")
  const [researchersStatus, setResearchersStatus] = useState("")
  const [entries, setEntries] = useState<any[]>([])
  const [entriesFilterReview, setEntriesFilterReview] = useState(false)
  const [entriesFilterMissing, setEntriesFilterMissing] = useState(false)
  const [entriesQuery, setEntriesQuery] = useState("")

  // Detalj i uređivanje istraživača (svi podaci + upisi + zahtjevi za kontakt)
  const [editResearcher, setEditResearcher] = useState<any | null>(null)
  const [resDetailEntries, setResDetailEntries] = useState<any[]>([])
  const [resDetailContacts, setResDetailContacts] = useState<any[]>([])
  const [loadingResDetail, setLoadingResDetail] = useState(false)
  const [savingResearcher, setSavingResearcher] = useState(false)

  // Uređivanje upisa / pomak pina modal
  const [editEntry, setEditEntry] = useState<any | null>(null)
  const [savingEntry, setSavingEntry] = useState(false)

  // Ručni unos zahtjeva za kontakt modal
  const [manualContactOpen, setManualContactOpen] = useState(false)
  const [mcForm, setMcForm] = useState({
    ir_code: "",
    requester_name: "",
    requester_email: "",
    requester_phone: "",
    message: "",
    admin_note: "",
    send_approval_email: true,
  })

  // Odbijanje prijave
  const [rejectModal, setRejectModal] = useState<{ id: number; reason: string } | null>(null)

  const loadOverview = useCallback(async () => {
    const res = await fetch("/api/admin/karta/overview", { cache: "no-store" })
    if (res.ok) setOverview(await res.json())
  }, [])

  const loadTab = useCallback(async (activeTab: AdminTab) => {
    setLoading(true)
    try {
      await loadOverview()
      if (activeTab === "prijave") {
        const res = await fetch("/api/admin/karta/submissions?type=NEW_RESEARCHER", { cache: "no-store" })
        if (res.ok) setNewSubs((await res.json()).submissions || [])
      } else if (activeTab === "izmjene") {
        const res = await fetch("/api/admin/karta/submissions?type=EDIT_EXISTING", { cache: "no-store" })
        if (res.ok) setEditSubs((await res.json()).submissions || [])
      } else if (activeTab === "kontakti") {
        const res = await fetch("/api/admin/karta/contact-requests", { cache: "no-store" })
        if (res.ok) setContactReqs((await res.json()).requests || [])
      } else if (activeTab === "podaci") {
        if (dataSubView === "researchers") {
          const sp = new URLSearchParams()
          if (researchersStatus === "DECEASED") sp.set("deceased", "1")
          else if (researchersStatus) sp.set("status", researchersStatus)
          if (researchersQuery.trim()) sp.set("q", researchersQuery.trim())
          const res = await fetch(`/api/admin/karta/researchers?${sp}`, { cache: "no-store" })
          if (res.ok) setResearchers((await res.json()).researchers || [])
        } else {
          const sp = new URLSearchParams()
          if (entriesFilterReview) sp.set("status", "NEEDS_REVIEW")
          if (entriesFilterMissing) sp.set("missingCoords", "1")
          if (entriesQuery.trim()) sp.set("q", entriesQuery.trim())
          const res = await fetch(`/api/admin/karta/entries?${sp}`, { cache: "no-store" })
          if (res.ok) setEntries((await res.json()).entries || [])
        }
      }
    } finally {
      setLoading(false)
    }
  }, [loadOverview, dataSubView, researchersStatus, researchersQuery, entriesFilterReview, entriesFilterMissing, entriesQuery])

  const refreshOpenResearcherDetail = useCallback(async (researcherId: number) => {
    const res = await fetch(`/api/admin/karta/researchers?id=${researcherId}`, { cache: "no-store" })
    if (res.ok) {
      const d = await res.json()
      if (d.researcher) {
        setEditResearcher({
          ...d.researcher,
          share_phone_allowed: Boolean(d.researcher.share_phone_allowed),
          is_deceased: Boolean(d.researcher.is_deceased),
        })
      }
      setResDetailEntries(d.entries || [])
      setResDetailContacts(d.contactRequests || [])
    }
  }, [])

  const openResearcherDetail = async (r: any) => {
    setEditResearcher({
      ...r,
      share_phone_allowed: Boolean(r.share_phone_allowed),
      is_deceased: Boolean(r.is_deceased),
    })
    setResDetailEntries([])
    setResDetailContacts([])
    setLoadingResDetail(true)
    try {
      await refreshOpenResearcherDetail(r.id)
    } finally {
      setLoadingResDetail(false)
    }
  }

  const markResearcherActive = async (r: any, resolveEntriesToo = false) => {
    const res = await fetch("/api/admin/karta/researchers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: r.id,
        status: "ACTIVE",
        resolveEntriesToo,
      }),
    })
    const d = await res.json()
    if (!res.ok) {
      toast.error(d?.error || "Promjena statusa istraživača nije uspjela.")
      return
    }
    toast.success(
      d.updatedEntries > 0
        ? `${r.ir_code} i ${d.updatedEntries} upisa označeni kao ACTIVE.`
        : `${r.ir_code} označen kao provjeren (ACTIVE).`
    )
    if (editResearcher && editResearcher.id === r.id) {
      await refreshOpenResearcherDetail(r.id)
    }
    loadTab("podaci")
  }

  const resolveAllNeedsReviewResearchers = async () => {
    const res = await fetch("/api/admin/karta/researchers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "RESOLVE_ALL_NEEDS_REVIEW",
        onlyWithoutPendingEntries: true,
      }),
    })
    const d = await res.json()
    if (!res.ok) {
      toast.error(d?.error || "Skupno ažuriranje nije uspjelo.")
      return
    }
    if ((d.updatedResearchers || 0) > 0) {
      toast.success(`Označeno kao ACTIVE: ${d.updatedResearchers} provjerenih istraživača.`)
      loadTab("podaci")
      return
    }
    const ok = window.confirm(
      "Svi preostali istraživači s oznakom NEEDS_REVIEW imaju i upise mjesta označene kao NEEDS_REVIEW.\n\nŽelite li svejedno sve istraživače označiti kao ACTIVE (bez promjene statusa upisa mjesta)?"
    )
    if (!ok) return
    const res2 = await fetch("/api/admin/karta/researchers", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "RESOLVE_ALL_NEEDS_REVIEW",
        onlyWithoutPendingEntries: false,
        resolveEntriesToo: false,
      }),
    })
    const d2 = await res2.json()
    if (!res2.ok) {
      toast.error(d2?.error || "Skupno ažuriranje nije uspjelo.")
      return
    }
    toast.success(`Označeno kao ACTIVE: ${d2.updatedResearchers || 0} istraživača.`)
    loadTab("podaci")
  }

  const markEntryActive = async (entryId: number, researcherId?: number) => {
    const res = await fetch("/api/admin/karta/entries", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: entryId, status: "ACTIVE" }),
    })
    const d = await res.json()
    if (!res.ok) {
      toast.error(d?.error || "Promjena statusa upisa nije uspjela.")
      return
    }
    toast.success("Upis označen kao provjeren (ACTIVE).")
    const openId = researcherId || editResearcher?.id
    if (openId && editResearcher?.id === openId) {
      await refreshOpenResearcherDetail(openId)
    }
    loadTab("podaci")
  }

  const saveResearcherEdit = async () => {
    if (!editResearcher) return
    setSavingResearcher(true)
    try {
      const res = await fetch("/api/admin/karta/researchers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editResearcher.id,
          first_name: normalizePersonName(editResearcher.first_name),
          last_name: normalizePersonName(editResearcher.last_name),
          email: editResearcher.email,
          phone: editResearcher.phone,
          start_year: Number(editResearcher.start_year),
          share_phone_allowed: Boolean(editResearcher.share_phone_allowed),
          is_deceased: Boolean(editResearcher.is_deceased),
          deceased_note: editResearcher.deceased_note || "",
          status: editResearcher.status,
          admin_note: editResearcher.admin_note,
        }),
      })
      const d = await res.json()
      if (!res.ok) {
        toast.error(d?.error || "Spremanje istraživača nije uspjelo.")
        return
      }
      toast.success(`Podaci za ${editResearcher.ir_code} su spremljeni.`)
      setEditResearcher(null)
      loadTab("podaci")
    } finally {
      setSavingResearcher(false)
    }
  }

  const deleteResearcher = async (id: number, irCode: string) => {
    if (!window.confirm(`Premjestiti istraživača ${irCode} i sve njegove upise u Smeće?`)) return
    const res = await fetch(`/api/admin/karta/researchers?id=${id}`, { method: "DELETE" })
    if (!res.ok) {
      toast.error("Brisanje istraživača nije uspjelo.")
      return
    }
    toast.success(`Istraživač ${irCode} premješten u Smeće.`)
    setEditResearcher(null)
    loadTab("podaci")
  }

  useEffect(() => {
    loadTab(tab)
  }, [tab, loadTab])

  const decideSubmission = async (id: number, decision: "APPROVE" | "REJECT", reason?: string) => {
    const res = await fetch(`/api/admin/karta/submissions/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ decision, rejection_reason: reason || "" }),
    })
    const d = await res.json()
    if (!res.ok) {
      toast.error(d?.error || "Greška pri obradi prijave.")
      return
    }
    toast.success(
      decision === "APPROVE"
        ? `Odobreno! Oznaka: ${d.ir_code}`
        : "Prijava je odbijena (IR brojač nije potrošen)."
    )
    setRejectModal(null)
    loadTab(tab)
  }

  const saveEntryEdit = async () => {
    if (!editEntry) return
    const placeChanged =
      normalizeHr(editEntry.place_name) !== normalizeHr(editEntry.original_place_name ?? editEntry.place_name)
    if (placeChanged && !validateSinglePlaceName(editEntry.place_name).valid) {
      toast.error(SINGLE_PLACE_ERROR_MESSAGE)
      return
    }
    setSavingEntry(true)
    try {
      const res = await fetch("/api/admin/karta/entries", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editEntry.id,
          country: cleanCountry(editEntry.country),
          place_name: normalizePlaceName(editEntry.place_name),
          parish: normalizeParishName(editEntry.parish),
          surnames_raw: normalizeSurnamesRaw(editEntry.surnames_raw),
          latitude: editEntry.latitude,
          longitude: editEntry.longitude,
          status: editEntry.status,
          review_note: editEntry.review_note,
        }),
      })
      const d = await res.json()
      if (!res.ok) {
        toast.error(d?.error || "Greška pri spremanju.")
        return
      }
      toast.success(
        d.status === "ACTIVE" && editEntry.status === "NEEDS_REVIEW"
          ? "Upis je ažuriran i automatski označen kao ACTIVE."
          : "Upis je ažuriran."
      )
      const openResId = editResearcher?.id || editEntry.researcher_id
      setEditEntry(null)
      if (openResId && editResearcher?.id === openResId) {
        await refreshOpenResearcherDetail(openResId)
      }
      loadTab("podaci")
    } finally {
      setSavingEntry(false)
    }
  }

  const deleteEntry = async (id: number) => {
    const res = await fetch(`/api/admin/karta/entries?id=${id}`, { method: "DELETE" })
    const d = await res.json().catch(() => ({}))
    if (!res.ok) {
      toast.error("Brisanje nije uspjelo.")
      return
    }
    toast.success("Upis premješten u Smeće.")
    setEditEntry(null)
    const openResId = editResearcher?.id || d?.researcherId
    if (openResId && editResearcher?.id === openResId) {
      await refreshOpenResearcherDetail(openResId)
    }
    loadTab("podaci")
  }

  const handleManualContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const res = await fetch("/api/admin/karta/contact-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(mcForm),
    })
    const d = await res.json()
    if (!res.ok) {
      toast.error(d?.error || "Greška pri spremanju zahtjeva.")
      return
    }
    toast.success("Ručni zahtjev za kontakt je evidentiran.")
    setManualContactOpen(false)
    setMcForm({
      ir_code: "",
      requester_name: "",
      requester_email: "",
      requester_phone: "",
      message: "",
      admin_note: "",
      send_approval_email: true,
    })
    loadTab("kontakti")
  }

  const updateContactReq = async (id: number, action: "REMIND" | "EXPIRE" | "CANCEL") => {
    const res = await fetch(`/api/admin/karta/contact-requests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    })
    const d = await res.json()
    if (!res.ok) {
      toast.error(d?.error || "Radnja nije uspjela.")
      return
    }
    toast.success(d?.message || "Ažurirano.")
    loadTab("kontakti")
  }

  const tabs: SectionTabItem<AdminTab>[] = [
    {
      id: "prijave",
      label: "Nove prijave",
      icon: Inbox,
      count: overview?.pendingNewSubmissions ?? 0,
      badgeTone: overview?.pendingNewSubmissions > 0 ? "warning" : "default",
    },
    {
      id: "izmjene",
      label: "Zahtjevi za izmjenu",
      icon: PencilLine,
      count: overview?.pendingEditSubmissions ?? 0,
      badgeTone: overview?.pendingEditSubmissions > 0 ? "warning" : "default",
    },
    {
      id: "kontakti",
      label: "Zahtjevi za kontakt",
      icon: Mail,
      count: overview?.awaitingContactRequests ?? 0,
      badgeTone: overview?.awaitingContactRequests > 0 ? "accent" : "default",
    },
    {
      id: "podaci",
      label: "Istraživači i upisi",
      icon: Users,
      count: overview?.needsReviewEntries ?? 0,
      badgeTone: overview?.needsReviewEntries > 0 ? "danger" : "default",
    },
    {
      id: "slojevi",
      label: "Slojevi",
      icon: Layers,
      count: overview?.layers?.length ?? 8,
    },
    {
      id: "izvoz",
      label: "Izvoz / Backup",
      icon: Download,
    },
  ]

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Zaglavlje */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#1B2B36] flex items-center gap-2.5">
            <MapIcon className="h-7 w-7 text-[#CEA369]" />
            Karta rodoslovnih istraživanja
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Administracija javne karte, odobravanje prijava (sljedeća oznaka:{" "}
            <strong className="font-mono text-[#1E3A5F]">{overview?.nextIrCode || "IR-0142"}</strong>), izmjene, zahtjevi za kontakt i uvoz.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link href="/karta" target="_blank">
            <Button variant="outline" className="rounded-full bg-white border-slate-300 font-semibold">
              <ExternalLink className="h-4 w-4 mr-1.5" />
              Otvori javnu kartu
            </Button>
          </Link>
          <Link href="/admin/karta/unos">
            <Button className="rounded-full bg-[#1B2B36] text-[#F2EFE9] border-2 border-[#CEA369] font-bold">
              <PlusCircle className="h-4 w-4 mr-1.5" />
              Ručni unos
            </Button>
          </Link>
          <Link href="/admin/karta/uvoz">
            <Button className="rounded-full bg-[#1E3A5F] text-white border border-[#D97706] font-bold">
              <Upload className="h-4 w-4 mr-1.5" />
              Skupni uvoz / Slojevi
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI kartice */}
      {overview && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <Card className="bg-white">
            <CardContent className="p-3.5 text-center">
              <div className="text-2xl font-serif font-bold text-[#1B2B36]">{overview.researchers}</div>
              <div className="text-[11px] text-muted-foreground">Istraživača</div>
            </CardContent>
          </Card>
          <Card className="bg-white">
            <CardContent className="p-3.5 text-center">
              <div className="text-2xl font-serif font-bold text-[#1B2B36]">{overview.entries}</div>
              <div className="text-[11px] text-muted-foreground">Ukupno upisa</div>
            </CardContent>
          </Card>
          <Card className="bg-white">
            <CardContent className="p-3.5 text-center">
              <div className="text-2xl font-serif font-bold text-emerald-700">{overview.withCoords}</div>
              <div className="text-[11px] text-muted-foreground">S koordinatama</div>
            </CardContent>
          </Card>
          <Card className="bg-white">
            <CardContent className="p-3.5 text-center">
              <div className="text-2xl font-serif font-bold text-amber-700">{overview.missingCoords}</div>
              <div className="text-[11px] text-muted-foreground">Bez koordinata</div>
            </CardContent>
          </Card>
          <Card
            className="bg-amber-50/70 border-amber-200 cursor-pointer hover:border-amber-400 transition-colors"
            onClick={() => {
              setTab("podaci")
              setDataSubView("entries")
              setEntriesFilterReview(true)
              setEntriesFilterMissing(false)
            }}
            title="Prikaži sve upise mjesta sa statusom NEEDS_REVIEW"
          >
            <CardContent className="p-3.5 text-center">
              <div className="text-2xl font-serif font-bold text-red-700">{overview.needsReviewEntries}</div>
              <div className="text-[11px] text-red-800 font-semibold">Upisa NEEDS_REVIEW</div>
            </CardContent>
          </Card>
          <Card
            className="bg-amber-50/70 border-amber-200 cursor-pointer hover:border-amber-400 transition-colors"
            onClick={() => {
              setTab("podaci")
              setDataSubView("researchers")
              setResearchersStatus("NEEDS_REVIEW")
            }}
            title="Prikaži sve istraživače sa statusom NEEDS_REVIEW"
          >
            <CardContent className="p-3.5 text-center">
              <div className="text-2xl font-serif font-bold text-red-700">{overview.needsReviewResearchers}</div>
              <div className="text-[11px] text-red-800 font-semibold">Istraž. NEEDS_REVIEW</div>
            </CardContent>
          </Card>
        </div>
      )}

      <SectionTabsBar
        variant="page"
        mobileLayout="scroll"
        tabs={tabs}
        value={tab}
        onValueChange={(v) => setTab(v)}
      />

      {loading && (
        <div className="py-10 text-center text-sm text-muted-foreground">
          <Loader2 className="h-5 w-5 animate-spin inline mr-2" />
          Učitavanje podataka…
        </div>
      )}

      {/* TAB 1: Nove prijave */}
      {!loading && tab === "prijave" && (
        <div className="space-y-4">
          {newSubs.length === 0 ? (
            <Card className="bg-white"><CardContent className="p-8 text-center text-sm text-muted-foreground">Nema novih prijava.</CardContent></Card>
          ) : (
            newSubs.map((s) => (
              <Card key={s.id} className="bg-white border-border">
                <CardHeader className="py-3 px-5 bg-[#FBF9F6] border-b border-border/60 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold">#{s.id}</span>
                    <span className="font-serif font-bold text-[#1B2B36]">
                      {s.payload.first_name} {s.payload.last_name}
                    </span>
                    <span className="text-xs text-muted-foreground">({s.payload.email})</span>
                    <Badge className={s.status === "PENDING" ? "bg-amber-100 text-amber-900" : s.status === "APPROVED" ? "bg-emerald-100 text-emerald-900" : "bg-red-100 text-red-900"}>
                      {s.status}
                    </Badge>
                    {s.existing_ir_code && <Badge variant="outline" className="font-mono">{s.existing_ir_code}</Badge>}
                  </div>
                  <span className="text-xs text-muted-foreground">{formatDateDMY(s.created_at)}</span>
                </CardHeader>
                <CardContent className="p-5 space-y-3 text-xs">
                  {s.emailMatches?.length > 0 && s.status === "PENDING" && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-amber-900 flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        Upozorenje: isti e-mail već postoji u bazi ({s.emailMatches.map((m: any) => `${m.ir_code} ${m.first_name} ${m.last_name}`).join(", ")}).
                      </span>
                    </div>
                  )}
                  <div className="grid sm:grid-cols-3 gap-2">
                    <div><strong>Telefon:</strong> {s.payload.phone || "—"}</div>
                    <div><strong>Istražuje od:</strong> {s.payload.start_year}.</div>
                    <div><strong>Dijeljenje telefona:</strong> {s.payload.share_phone_allowed ? "Dopušteno" : "Samo e-mail"}</div>
                  </div>
                  <div className="space-y-2">
                    {(s.payload.entries || []).map((e: any, i: number) => (
                      <div key={i} className="rounded-lg border border-border/70 bg-[#FBF9F6]/60 p-2.5">
                        <strong>{e.place_name}</strong> ({e.country}) {e.parish ? `• Župa: ${e.parish}` : ""} • Vjera: {(e.religions || []).join(", ")}
                        {e.surnames_raw && <div className="text-muted-foreground">Prezimena: {e.surnames_raw}</div>}
                        {e.latitude != null && <div className="font-mono text-[10px] text-emerald-700">Pin: {e.latitude}, {e.longitude}</div>}
                      </div>
                    ))}
                  </div>
                  {s.status === "PENDING" && (
                    <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-border/60">
                      <DeleteActionButton
                        size="sm"
                        label="Odbij (bez IR broja)"
                        onClick={() => setRejectModal({ id: s.id, reason: "" })}
                      />
                      <FinishActionButton
                        size="sm"
                        label={`Odobri i dodijeli ${overview?.nextIrCode || "IR-"}`}
                        onClick={() => decideSubmission(s.id, "APPROVE")}
                      />
                    </div>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {/* TAB 2: Zahtjevi za izmjenu (prije -> poslije) */}
      {!loading && tab === "izmjene" && (
        <div className="space-y-4">
          {editSubs.length === 0 ? (
            <Card className="bg-white"><CardContent className="p-8 text-center text-sm text-muted-foreground">Nema zahtjeva za izmjenu podataka.</CardContent></Card>
          ) : (
            editSubs.map((s) => (
              <Card key={s.id} className="bg-white border-border">
                <CardHeader className="py-3 px-5 bg-[#FBF9F6] border-b border-border/60 flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge className="bg-[#1E3A5F] text-white font-mono">{s.existing_ir_code || s.payload.ir_code}</Badge>
                    <span className="font-bold text-sm">{s.payload.first_name} {s.payload.last_name}</span>
                    <Badge variant="outline">{s.status}</Badge>
                  </div>
                  <span className="text-xs text-muted-foreground">{formatDateDMY(s.created_at)}</span>
                </CardHeader>
                <CardContent className="p-5 space-y-3 text-xs">
                  {s.currentResearcher && (
                    <div className="grid sm:grid-cols-2 gap-3 rounded-lg border border-border p-3 bg-[#FBF9F6]">
                      <div>
                        <div className="font-bold uppercase text-[10px] text-muted-foreground mb-1">PRIJE</div>
                        <div>Ime: {s.currentResearcher.first_name} {s.currentResearcher.last_name}</div>
                        <div>Telefon: {s.currentResearcher.phone || "—"}</div>
                        <div>Godina početka: {s.currentResearcher.start_year}.</div>
                      </div>
                      <div>
                        <div className="font-bold uppercase text-[10px] text-emerald-800 mb-1">POSLIJE</div>
                        <div>Ime: {s.payload.first_name} {s.payload.last_name}</div>
                        <div>Telefon: {s.payload.phone || "—"}</div>
                        <div>Godina početka: {s.payload.start_year}.</div>
                        {s.payload.requested_email_change && (
                          <div className="text-amber-800 font-semibold mt-1">
                            Tražena promjena e-maila: {s.payload.requested_email_change}
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    {(s.payload.entries || []).map((e: any, idx: number) => (
                      <div
                        key={idx}
                        className={`rounded-lg border p-2.5 ${
                          e.action === "DELETE"
                            ? "border-red-300 bg-red-50/60"
                            : e.action === "ADD"
                              ? "border-emerald-300 bg-emerald-50/60"
                              : "border-border bg-white"
                        }`}
                      >
                        <Badge variant="outline" className="mr-2 text-[10px]">{e.action}</Badge>
                        <strong>{e.place_name}</strong> ({e.country}) {e.parish ? `• ${e.parish}` : ""}
                        {e.surnames_raw && <span className="text-muted-foreground"> — {e.surnames_raw}</span>}
                      </div>
                    ))}
                  </div>
                  {s.payload.note && (
                    <div className="text-muted-foreground"><strong>Napomena:</strong> {s.payload.note}</div>
                  )}
                  {s.status === "PENDING" && (
                    <div className="flex justify-end gap-2 pt-2 border-t border-border/60">
                      <DeleteActionButton size="sm" label="Odbij" onClick={() => setRejectModal({ id: s.id, reason: "" })} />
                      <FinishActionButton size="sm" label="Odobri izmjene" onClick={() => decideSubmission(s.id, "APPROVE")} />
                    </div>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {/* TAB 3: Zahtjevi za kontakt / evidencija */}
      {!loading && tab === "kontakti" && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button
              onClick={() => setManualContactOpen(true)}
              className="rounded-full bg-[#1E3A5F] text-white border border-[#D97706] font-semibold"
            >
              <PlusCircle className="h-4 w-4 mr-1.5" />
              Ručni unos zahtjeva
            </Button>
          </div>

          <Card className="bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#1B2B36] text-[#F2EFE9]">
                  <tr>
                    <th className="px-3 py-2.5">Datum</th>
                    <th className="px-3 py-2.5">IR / Mjesto</th>
                    <th className="px-3 py-2.5">Tražitelj</th>
                    <th className="px-3 py-2.5">Izvor</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Mod / Datumi</th>
                    <th className="px-3 py-2.5">Obradio / Napomena</th>
                    <th className="px-3 py-2.5 text-right">Radnje</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {contactReqs.length === 0 ? (
                    <tr><td colSpan={8} className="p-6 text-center text-muted-foreground">Nema zahtjeva za kontakt.</td></tr>
                  ) : (
                    contactReqs.map((r) => (
                      <tr key={r.id} className="hover:bg-[#FBF9F6]">
                        <td className="px-3 py-2 whitespace-nowrap">{formatDateDMY(r.created_at)}</td>
                        <td className="px-3 py-2">
                          <div className="font-mono font-bold text-[#1E3A5F]">{r.ir_code}</div>
                          <div className="text-[11px] text-muted-foreground">{r.place_name || "Sva istraživanja"}</div>
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-semibold">{r.requester_name}</div>
                          <div className="text-[11px] text-muted-foreground">{r.requester_email}</div>
                          {r.requester_phone && <div className="text-[11px] text-muted-foreground">{r.requester_phone}</div>}
                        </td>
                        <td className="px-3 py-2">{r.source}</td>
                        <td className="px-3 py-2">
                          <Badge variant="outline" className="text-[10px] font-mono">{r.status}</Badge>
                        </td>
                        <td className="px-3 py-2 text-[10px] space-y-0.5 whitespace-nowrap">
                          {r.shared_contact_mode && <div className="font-bold">{r.shared_contact_mode}</div>}
                          {r.consent_sent_at && <div>Upit: {formatDateDMY(r.consent_sent_at)}</div>}
                          {r.responded_at && <div>Odg: {formatDateDMY(r.responded_at)}</div>}
                          {r.contact_sent_at && <div>Posl: {formatDateDMY(r.contact_sent_at)}</div>}
                        </td>
                        <td className="px-3 py-2 text-[11px] max-w-[180px]">
                          <div>{r.processed_by || "—"}</div>
                          {r.admin_note && <div className="text-muted-foreground">{r.admin_note}</div>}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                          {r.status === "AWAITING_RESEARCHER" && (
                            <>
                              <Button size="sm" variant="outline" className="h-7 rounded-full text-[11px]" onClick={() => updateContactReq(r.id, "REMIND")}>
                                <Send className="h-3 w-3 mr-1" />
                                Podsjetnik
                              </Button>
                              <Button size="sm" variant="outline" className="h-7 rounded-full text-[11px] text-amber-800 border-amber-300" onClick={() => updateContactReq(r.id, "EXPIRE")}>
                                Istekao
                              </Button>
                            </>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* TAB 4: Istraživači (svi podaci) i upisi mjesta */}
      {!loading && tab === "podaci" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex rounded-full bg-[#ECE9E3] p-1 border border-[#1E3A5F]/15">
              <button
                type="button"
                onClick={() => setDataSubView("researchers")}
                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${
                  dataSubView === "researchers"
                    ? "bg-[#1E3A5F] text-white border border-[#CEA369] shadow-xs"
                    : "text-[#1E3A5F] hover:bg-white/70"
                }`}
              >
                Popis istraživača (svi podaci) — {overview?.researchers ?? researchers.length}
              </button>
              <button
                type="button"
                onClick={() => setDataSubView("entries")}
                className={`px-4 py-1.5 rounded-full text-xs font-bold transition-all ${
                  dataSubView === "entries"
                    ? "bg-[#1E3A5F] text-white border border-[#CEA369] shadow-xs"
                    : "text-[#1E3A5F] hover:bg-white/70"
                }`}
              >
                Upisi mjesta (sva istraživanja) — {overview?.entries ?? entries.length}
              </button>
            </div>
            <a href="/api/admin/karta/export?type=researchers_entries&format=xlsx">
              <Button size="sm" variant="outline" className="rounded-full bg-white border-[#CEA369] text-xs font-semibold">
                <Download className="h-3.5 w-3.5 mr-1.5" />
                Izvezi sve (.xlsx)
              </Button>
            </a>
          </div>

          {dataSubView === "researchers" ? (
            <>
              {(overview?.needsReviewResearchers ?? 0) > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-start gap-2 text-amber-950">
                    <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold">
                        {overview.needsReviewResearchers} istraživač(a) ima status <code>NEEDS_REVIEW</code>.
                      </span>{" "}
                      <span className="text-amber-900">
                        Status istraživača (npr. zbog duplog e-maila ili telefona iz uvoza) odvojen je od statusa upisa mjesta pa se ne miče automatski kad provjerite mjesta.
                      </span>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shrink-0"
                    onClick={resolveAllNeedsReviewResearchers}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                    Označi provjerene istraživače kao ACTIVE
                  </Button>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3 bg-white p-3.5 rounded-xl border border-border">
                <Input
                  value={researchersQuery}
                  onChange={(e) => setResearchersQuery(e.target.value)}
                  placeholder="Pretraži po IR-, imenu, prezimenu, e-mailu, telefonu..."
                  className="max-w-sm"
                />
                <select
                  value={researchersStatus}
                  onChange={(e) => setResearchersStatus(e.target.value)}
                  className="h-9 rounded-md border border-input bg-background px-3 text-xs"
                >
                  <option value="">Svi statusi</option>
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
                  <option value="ARCHIVED">ARCHIVED</option>
                  <option value="DECEASED">† Preminuli istraživači</option>
                </select>
                <span className="text-xs text-muted-foreground ml-auto">
                  Prikazano: <strong className="text-foreground">{researchers.length}</strong> istraživača
                </span>
                <Button size="sm" variant="outline" className="rounded-full" onClick={() => loadTab("podaci")}>
                  <RefreshCw className="h-3.5 w-3.5 mr-1" />
                  Osvježi
                </Button>
              </div>

              <Card className="bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#1B2B36] text-[#F2EFE9]">
                      <tr>
                        <th className="px-3 py-2.5">Oznaka</th>
                        <th className="px-3 py-2.5">Ime i prezime</th>
                        <th className="px-3 py-2.5">E-mail / Telefon</th>
                        <th className="px-3 py-2.5">God. / Upis / GDPR</th>
                        <th className="px-3 py-2.5">Istraživanja</th>
                        <th className="px-3 py-2.5">Status</th>
                        <th className="px-3 py-2.5">Napomena</th>
                        <th className="px-3 py-2.5 text-right">Detalji</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {researchers.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="p-6 text-center text-muted-foreground">
                            Nema pronađenih istraživača za zadani filter.
                          </td>
                        </tr>
                      ) : (
                        researchers.map((r) => {
                          const isDec = Boolean(r.is_deceased)
                          return (
                          <tr key={r.id} className={isDec ? "bg-slate-100/90 text-slate-600 hover:bg-slate-200/60" : "hover:bg-[#FBF9F6]"}>
                            <td className="px-3 py-2 font-mono font-bold text-[#1E3A5F] whitespace-nowrap">
                              <a
                                href={`/karta?ir=${encodeURIComponent(r.ir_code)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hover:underline inline-flex items-center gap-1"
                                title="Prikaži na javnoj karti"
                              >
                                {r.ir_code}
                                <ExternalLink className="h-3 w-3 opacity-60" />
                              </a>
                            </td>
                            <td className="px-3 py-2 font-semibold text-[#1B2B36] whitespace-nowrap">
                              <span className="inline-flex items-center gap-1.5">
                                {isDec && <span title="Preminuo/la" className="text-slate-900 font-bold">†</span>}
                                <span>{r.first_name} {r.last_name}</span>
                              </span>
                              {isDec && (
                                <div className="text-[10px] font-bold text-slate-700">
                                  Kontakt onemogućen
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <div>{r.email}</div>
                              <div className="text-[11px] text-muted-foreground flex flex-wrap items-center gap-1.5">
                                <span>{r.phone || "bez telefona"}</span>
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 border">
                                  {r.share_phone_allowed ? "E-mail + tel." : "Samo e-mail"}
                                </span>
                              </div>
                            </td>
                            <td className="px-3 py-2 text-[11px] whitespace-nowrap">
                              <div>Od {r.start_year}. god.</div>
                              <div className="text-muted-foreground">Upis: {formatIsoDateToDMY(r.enrolled_at)}</div>
                              {r.gdpr_consent_at && (
                                <div className="text-[10px] text-emerald-700">GDPR: {formatDateDMY(r.gdpr_consent_at)}</div>
                              )}
                            </td>
                            <td className="px-3 py-2 max-w-[230px]">
                              <div className="flex flex-wrap items-center gap-1">
                                <Badge variant="outline" className="font-mono text-[10px]">
                                  {r.entry_count} {r.entry_count === 1 ? "mj." : "mj."} ({r.coords_count} pin)
                                </Badge>
                                {r.review_entry_count > 0 && (
                                  <Badge className="bg-amber-100 text-amber-900 text-[10px]">
                                    {r.review_entry_count} za provjeru
                                  </Badge>
                                )}
                                {r.contact_requests_count > 0 && (
                                  <Badge className="bg-sky-100 text-sky-900 text-[10px]">
                                    {r.contact_requests_count} upita
                                  </Badge>
                                )}
                              </div>
                              {r.countries_summary && (
                                <div className="text-[10px] text-muted-foreground mt-0.5 truncate" title={r.places_summary || ""}>
                                  {r.countries_summary}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <div className="flex flex-col items-start gap-1">
                                <Badge className={r.status === "NEEDS_REVIEW" ? "bg-red-100 text-red-800" : r.status === "ARCHIVED" ? "bg-slate-200 text-slate-700" : "bg-emerald-100 text-emerald-800"}>
                                  {r.status}
                                </Badge>
                                {r.status === "NEEDS_REVIEW" && (
                                  <button
                                    type="button"
                                    onClick={() => markResearcherActive(r, false)}
                                    className="inline-flex items-center gap-1 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white px-2 py-0.5 text-[10px] font-bold transition-colors"
                                    title="Označi istraživača kao provjerenog (ACTIVE)"
                                  >
                                    <CheckCircle2 className="h-3 w-3" />
                                    Provjereno
                                  </button>
                                )}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-[11px] max-w-[260px] text-muted-foreground whitespace-normal leading-snug" title={r.admin_note || ""}>
                              {r.admin_note || "—"}
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 rounded-full text-xs border-[#CEA369] bg-white"
                                onClick={() => openResearcherDetail(r)}
                              >
                                <PencilLine className="h-3 w-3 mr-1" />
                                Pregled / Uredi
                              </Button>
                            </td>
                          </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3 bg-white p-3.5 rounded-xl border border-border">
                <Input
                  value={entriesQuery}
                  onChange={(e) => setEntriesQuery(e.target.value)}
                  placeholder="Pretraži po IR-, mjestu, župi ili prezimenu..."
                  className="max-w-xs"
                />
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input type="checkbox" checked={entriesFilterReview} onChange={(e) => setEntriesFilterReview(e.target.checked)} />
                  Samo NEEDS_REVIEW
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input type="checkbox" checked={entriesFilterMissing} onChange={(e) => setEntriesFilterMissing(e.target.checked)} />
                  Samo bez koordinata
                </label>
                <Button size="sm" variant="outline" className="rounded-full ml-auto" onClick={() => loadTab("podaci")}>
                  <RefreshCw className="h-3.5 w-3.5 mr-1" />
                  Osvježi
                </Button>
              </div>

              <Card className="bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#1B2B36] text-[#F2EFE9]">
                      <tr>
                        <th className="px-3 py-2">Oznaka</th>
                        <th className="px-3 py-2">Mjesto / Država</th>
                        <th className="px-3 py-2">Župa</th>
                        <th className="px-3 py-2">Koordinate</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Napomena</th>
                        <th className="px-3 py-2 text-right">Uredi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {entries.map((e) => (
                        <tr key={e.id} className="hover:bg-[#FBF9F6]">
                          <td className="px-3 py-2 font-mono font-bold text-[#1E3A5F] whitespace-nowrap">
                            {e.ir_code}
                            <div className="text-[10px] font-sans font-normal text-muted-foreground">
                              {e.first_name} {e.last_name}
                            </div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="font-semibold">{e.place_name}</div>
                            <div className="text-[11px] text-muted-foreground">{e.country}</div>
                          </td>
                          <td className="px-3 py-2">{e.parish || "—"}</td>
                          <td className="px-3 py-2 font-mono text-[10px]">
                            {e.latitude != null && e.longitude != null ? (
                              <span className="text-emerald-700">{Number(e.latitude).toFixed(4)}, {Number(e.longitude).toFixed(4)}</span>
                            ) : (
                              <span className="text-amber-700">Nedostaje</span>
                            )}
                            <div className="text-muted-foreground">{e.coord_source}</div>
                          </td>
                          <td className="px-3 py-2">
                            <div className="flex flex-col items-start gap-1">
                              <Badge className={e.status === "NEEDS_REVIEW" ? "bg-red-100 text-red-800" : e.status === "HIDDEN" ? "bg-slate-200 text-slate-700" : "bg-emerald-100 text-emerald-800"}>
                                {e.status}
                              </Badge>
                              {e.status === "NEEDS_REVIEW" && (
                                <button
                                  type="button"
                                  onClick={() => markEntryActive(e.id)}
                                  className="inline-flex items-center gap-1 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white px-2 py-0.5 text-[10px] font-bold transition-colors"
                                  title="Označi upis kao provjeren (ACTIVE)"
                                >
                                  <CheckCircle2 className="h-3 w-3" />
                                  Provjereno
                                </button>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 text-[11px] max-w-[220px] truncate" title={e.review_note || ""}>
                            {e.review_note || "—"}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Button size="sm" variant="outline" className="h-7 rounded-full text-xs" onClick={() => setEditEntry({ ...e, original_place_name: e.place_name })}>
                              <MapPin className="h-3 w-3 mr-1" />
                              Uredi / Pin
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </div>
      )}

      {/* TAB 5: Slojevi (geokodiranje i ručni pin) */}
      {!loading && tab === "slojevi" && (
        <AdminKartaLayersPanel
          layers={(overview?.layers || []) as PublicLayerDto[]}
          onLayersChanged={loadOverview}
        />
      )}

      {/* TAB 6: Izvoz / Backup */}
      {!loading && tab === "izvoz" && (
        <div className="grid md:grid-cols-3 gap-4">
          {[
            {
              title: "Istraživači i upisi",
              desc: "Svi istraživači s kontaktima i pripadajućim mjestima.",
              type: "researchers_entries",
            },
            {
              title: "Evidencija zahtjeva za kontakt",
              desc: "Povijest svih upita, odobrenja, odbijanja i datuma slanja.",
              type: "contact_requests",
            },
            {
              title: "Kompletni backup Karte",
              desc: "Višelistna Excel knjiga sa svim tablicama modula.",
              type: "full_backup",
            },
          ].map((card) => (
            <Card key={card.type} className="bg-white">
              <CardHeader className="pb-2">
                <CardTitle className="font-serif text-base flex items-center gap-2">
                  <FileSpreadsheet className="h-5 w-5 text-[#CEA369]" />
                  {card.title}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs text-muted-foreground">
                <p>{card.desc}</p>
                <div className="flex flex-wrap gap-2">
                  <a href={`/api/admin/karta/export?type=${card.type}&format=xlsx`}>
                    <Button size="sm" className="rounded-full bg-[#1B2B36] text-white border border-[#CEA369]">
                      <Download className="h-3.5 w-3.5 mr-1" />
                      Excel (.xlsx)
                    </Button>
                  </a>
                  <a href={`/api/admin/karta/export?type=${card.type}&format=csv`}>
                    <Button size="sm" variant="outline" className="rounded-full">
                      CSV
                    </Button>
                  </a>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Modal: Odbijanje prijave */}
      <Dialog open={Boolean(rejectModal)} onOpenChange={(o) => !o && setRejectModal(null)}>
        <DialogContent className="max-w-md p-0 overflow-hidden gap-0">
          <DialogHeader className="p-5 border-b border-border">
            <DialogTitle className="font-serif">Odbij prijavu #{rejectModal?.id}</DialogTitle>
          </DialogHeader>
          <div className="p-5 space-y-2">
            <Label>Razlog odbijanja (šalje se istraživaču)</Label>
            <Textarea
              value={rejectModal?.reason || ""}
              onChange={(e) => setRejectModal((prev) => prev ? { ...prev, reason: e.target.value } : null)}
              rows={3}
              placeholder="npr. Nepotpuni podaci o mjestu..."
            />
          </div>
          <ModalActionFooter
            right={
              <>
                <CloseActionButton label="Odustani" onClick={() => setRejectModal(null)} />
                <DeleteActionButton
                  label="Potvrdi odbijanje"
                  onClick={() => rejectModal && decideSubmission(rejectModal.id, "REJECT", rejectModal.reason)}
                />
              </>
            }
          />
        </DialogContent>
      </Dialog>

      {/* Modal: Ručni unos zahtjeva za kontakt */}
      <Dialog open={manualContactOpen} onOpenChange={setManualContactOpen}>
        <DialogContent className="max-w-lg p-0 overflow-hidden gap-0">
          <DialogHeader className="p-5 bg-[#1E3A5F] text-white border-b-2 border-[#D97706]">
            <DialogTitle className="font-serif text-white">Ručni unos zahtjeva za kontakt</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleManualContactSubmit}>
            <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto">
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label>IR oznaka *</Label>
                  <Input required value={mcForm.ir_code} onChange={(e) => setMcForm({ ...mcForm, ir_code: e.target.value })} placeholder="IR-0006" className="font-mono uppercase" />
                </div>
                <div className="space-y-1">
                  <Label>Ime tražitelja *</Label>
                  <Input required value={mcForm.requester_name} onChange={(e) => setMcForm({ ...mcForm, requester_name: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>E-mail tražitelja *</Label>
                  <Input type="email" required value={mcForm.requester_email} onChange={(e) => setMcForm({ ...mcForm, requester_email: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label>Telefon tražitelja</Label>
                  <Input value={mcForm.requester_phone} onChange={(e) => setMcForm({ ...mcForm, requester_phone: e.target.value })} />
                </div>
              </div>
              <div className="space-y-1">
                <Label>Poruka</Label>
                <Textarea value={mcForm.message} onChange={(e) => setMcForm({ ...mcForm, message: e.target.value })} rows={2} />
              </div>
              <div className="space-y-1">
                <Label>Admin napomena</Label>
                <Input value={mcForm.admin_note} onChange={(e) => setMcForm({ ...mcForm, admin_note: e.target.value })} />
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold">
                <input
                  type="checkbox"
                  checked={mcForm.send_approval_email}
                  onChange={(e) => setMcForm({ ...mcForm, send_approval_email: e.target.checked })}
                />
                Odmah pošalji upit istraživaču za odobrenje kontakta
              </label>
            </div>
            <ModalActionFooter
              right={
                <>
                  <CloseActionButton label="Odustani" onClick={() => setManualContactOpen(false)} />
                  <SaveActionButton type="submit" label="Spremi zahtjev" />
                </>
              }
            />
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal: Detalji i uređivanje istraživača (svi podaci + upisi + zahtjevi za kontakt) */}
      <Dialog open={Boolean(editResearcher)} onOpenChange={(o) => !o && setEditResearcher(null)}>
        <DialogContent className="max-w-3xl p-0 overflow-hidden gap-0">
          <DialogHeader className="p-5 bg-[#1B2B36] text-white border-b-2 border-[#CEA369]">
            <DialogTitle className="font-serif text-white flex flex-wrap items-center gap-2">
              <Badge className="bg-[#CEA369] text-[#1B2B36] font-mono">{editResearcher?.ir_code}</Badge>
              <span>{editResearcher?.first_name} {editResearcher?.last_name}</span>
            </DialogTitle>
          </DialogHeader>
          {editResearcher && (
            <>
              <div className="p-5 space-y-5 max-h-[72vh] overflow-y-auto">
                {editResearcher.status === "NEEDS_REVIEW" && (
                  <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3.5 space-y-2.5 text-xs">
                    <div className="flex items-start gap-2 text-amber-950">
                      <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                      <div className="space-y-0.5">
                        <div className="font-bold">
                          Razlog oznake <code>NEEDS_REVIEW</code> na ovom istraživaču:
                        </div>
                        <p className="text-amber-900">
                          {editResearcher.admin_note || "Označen pri uvozu za ručnu provjeru."}
                        </p>
                        <p className="text-[11px] text-amber-800">
                          Preostalih neprovjerenih upisa mjesta:{" "}
                          <strong>{resDetailEntries.filter((e) => e.status === "NEEDS_REVIEW").length}</strong>
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        className="rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold"
                        onClick={() => markResearcherActive(editResearcher, false)}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                        Označi istraživača kao ACTIVE
                      </Button>
                      {resDetailEntries.some((e) => e.status === "NEEDS_REVIEW") && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="rounded-full border-emerald-600 text-emerald-900 bg-white hover:bg-emerald-50 text-xs font-bold"
                          onClick={() => markResearcherActive(editResearcher, true)}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                          Označi istraživača i sve njegove upise kao ACTIVE
                        </Button>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Ime</Label>
                    <Input
                      value={editResearcher.first_name || ""}
                      onChange={(e) => setEditResearcher({ ...editResearcher, first_name: e.target.value })}
                      onBlur={() => setEditResearcher((prev: any) => prev ? { ...prev, first_name: normalizePersonName(prev.first_name) } : null)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Prezime</Label>
                    <Input
                      value={editResearcher.last_name || ""}
                      onChange={(e) => setEditResearcher({ ...editResearcher, last_name: e.target.value })}
                      onBlur={() => setEditResearcher((prev: any) => prev ? { ...prev, last_name: normalizePersonName(prev.last_name) } : null)}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">E-mail</Label>
                    <Input type="email" value={editResearcher.email || ""} onChange={(e) => setEditResearcher({ ...editResearcher, email: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Telefon</Label>
                    <Input value={editResearcher.phone || ""} onChange={(e) => setEditResearcher({ ...editResearcher, phone: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Od kada se bavi rodoslovljem (god.)</Label>
                    <Input type="number" min={1940} max={new Date().getFullYear()} value={editResearcher.start_year || ""} onChange={(e) => setEditResearcher({ ...editResearcher, start_year: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Status</Label>
                    <select
                      value={editResearcher.status}
                      onChange={(e) => setEditResearcher({ ...editResearcher, status: e.target.value })}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
                      <option value="ARCHIVED">ARCHIVED</option>
                    </select>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(editResearcher.share_phone_allowed)}
                    onChange={(e) => setEditResearcher({ ...editResearcher, share_phone_allowed: e.target.checked })}
                  />
                  Dopušta dijeljenje telefona pri odobrenju kontakta (inače samo e-mail)
                </label>

                <div className="rounded-xl border-2 border-slate-300 bg-slate-50/90 p-3.5 space-y-2">
                  <label className="flex items-start gap-2.5 text-xs font-bold text-slate-900 cursor-pointer">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={Boolean(editResearcher.is_deceased)}
                      onChange={(e) => setEditResearcher({ ...editResearcher, is_deceased: e.target.checked })}
                    />
                    <span>
                      † Istraživač je preminuo/la (onemogući kontaktiranje)
                      <span className="block font-normal text-[11px] text-slate-600 mt-0.5">
                        Istraživanja ostaju trajno prikazana na karti, ali se gumb „Zatraži kontakt” skriva i
                        sustav trajno blokira sve zahtjeve za kontakt, podsjetnike i linkove za samoposlužnu izmjenu.
                      </span>
                    </span>
                  </label>
                  {Boolean(editResearcher.is_deceased) && (
                    <div className="space-y-1 pt-1">
                      <Label className="text-[11px] text-slate-700">Napomena o smrti (privatno, npr. godina / izvor)</Label>
                      <Input
                        value={editResearcher.deceased_note || ""}
                        onChange={(e) => setEditResearcher({ ...editResearcher, deceased_note: e.target.value })}
                        placeholder="npr. preminuo 2024. — obavijest obitelji"
                        className="bg-white text-xs"
                      />
                    </div>
                  )}
                </div>

                <div className="space-y-1">
                  <Label className="text-xs">Interna napomena administratora (privatno)</Label>
                  <Textarea
                    rows={2}
                    value={editResearcher.admin_note || ""}
                    onChange={(e) => setEditResearcher({ ...editResearcher, admin_note: e.target.value })}
                    placeholder="Interna bilješka..."
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] bg-[#FBF9F6] border border-border rounded-xl p-3">
                  <div><span className="text-muted-foreground block">Upisan</span><strong>{formatIsoDateToDMY(editResearcher.enrolled_at)}</strong></div>
                  <div><span className="text-muted-foreground block">GDPR privola</span><strong>{editResearcher.gdpr_consent_at ? formatDateDMY(editResearcher.gdpr_consent_at) : "—"} ({editResearcher.gdpr_consent_ver || "v1"})</strong></div>
                  <div><span className="text-muted-foreground block">Uvozni batch</span><strong>{editResearcher.import_batch_id ? `#${editResearcher.import_batch_id}` : "Seed"}</strong></div>
                  <div><span className="text-muted-foreground block">Zadnja izmjena</span><strong>{editResearcher.updated_at ? formatDateDMY(editResearcher.updated_at) : "—"}</strong></div>
                </div>

                <div className="space-y-2">
                  <h4 className="font-serif text-sm font-bold text-[#1B2B36]">
                    Upisana istraživanja ({loadingResDetail ? "…" : resDetailEntries.length})
                  </h4>
                  {loadingResDetail ? (
                    <div className="text-xs text-muted-foreground py-3">
                      <Loader2 className="h-4 w-4 animate-spin inline mr-1.5" />
                      Učitavanje upisa…
                    </div>
                  ) : resDetailEntries.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Nema upisanih mjesta.</p>
                  ) : (
                    <div className="space-y-2">
                      {resDetailEntries.map((ent) => (
                        <div key={ent.id} className="rounded-xl border border-border bg-white p-3 text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-bold text-[#1B2B36]">
                              {ent.place_name} <span className="font-normal text-muted-foreground">({ent.country})</span>
                              {ent.parish && <span className="font-normal text-muted-foreground"> • Župa: {ent.parish}</span>}
                              <Badge className={`ml-2 text-[10px] ${ent.status === "NEEDS_REVIEW" ? "bg-red-100 text-red-800" : ent.status === "HIDDEN" ? "bg-slate-200 text-slate-700" : "bg-emerald-100 text-emerald-800"}`}>
                                {ent.status}
                              </Badge>
                            </div>
                            {ent.religions?.length > 0 && <div><strong>Vjera:</strong> {ent.religions.join(", ")}</div>}
                            {ent.surnames_raw && <div className="text-muted-foreground"><strong>Prezimena:</strong> {ent.surnames_raw}</div>}
                            {ent.sources?.length > 0 && <div className="text-muted-foreground"><strong>Izvori:</strong> {ent.sources.join("; ")}</div>}
                            <div className="font-mono text-[10px] text-muted-foreground">
                              {ent.latitude != null && ent.longitude != null
                                ? `Pin: ${Number(ent.latitude).toFixed(5)}, ${Number(ent.longitude).toFixed(5)} (${ent.coord_source})`
                                : "Pin: nedostaje"}
                              {` • Datum: ${formatIsoDateToDMY(ent.entry_date)}`}
                            </div>
                            {ent.review_note && <div className="text-amber-800 text-[11px]">Napomena: {ent.review_note}</div>}
                          </div>
                          <div className="flex flex-wrap sm:flex-col items-end gap-1.5 shrink-0">
                            {ent.status === "NEEDS_REVIEW" && (
                              <Button
                                size="sm"
                                className="h-7 rounded-full text-[11px] bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
                                onClick={() => markEntryActive(ent.id, editResearcher.id)}
                              >
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                Provjereno
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 rounded-full text-[11px]"
                              onClick={() => setEditEntry({ ...ent, ir_code: editResearcher.ir_code, original_place_name: ent.place_name })}
                            >
                              <MapPin className="h-3 w-3 mr-1" />
                              Uredi / Pin
                            </Button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {resDetailContacts.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="font-serif text-sm font-bold text-[#1B2B36]">
                      Povijest zahtjeva za kontakt ({resDetailContacts.length})
                    </h4>
                    <div className="space-y-1.5 text-[11px]">
                      {resDetailContacts.map((cr) => (
                        <div key={cr.id} className="rounded-lg border border-border bg-[#FBF9F6] p-2 flex flex-wrap justify-between gap-2">
                          <span><strong>{cr.requester_name}</strong> ({cr.requester_email}) — {cr.place_name || "Sva istraživanja"}</span>
                          <Badge variant="outline" className="text-[10px] font-mono">{cr.status}</Badge>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              <ModalActionFooter
                left={
                  <DeleteActionButton
                    size="sm"
                    label="Obriši istraživača"
                    onClick={() => deleteResearcher(editResearcher.id, editResearcher.ir_code)}
                  />
                }
                right={
                  <>
                    <a href={`/karta?ir=${encodeURIComponent(editResearcher.ir_code)}`} target="_blank" rel="noopener noreferrer">
                      <Button type="button" size="sm" variant="outline" className="rounded-full h-10 px-4">
                        <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                        Na karti
                      </Button>
                    </a>
                    <CloseActionButton label="Zatvori prozor" onClick={() => setEditResearcher(null)} />
                    <SaveActionButton label="Spremi promjene" loading={savingResearcher} onClick={saveResearcherEdit} />
                  </>
                }
              />
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal: Uređivanje upisa i pomak pina */}
      <Dialog open={Boolean(editEntry)} onOpenChange={(o) => !o && setEditEntry(null)}>
        <DialogContent className="max-w-2xl p-0 overflow-hidden gap-0">
          <DialogHeader className="p-5 bg-[#FBF9F6] border-b border-border">
            <DialogTitle className="font-serif">
              Uređivanje upisa: {editEntry?.ir_code} — {editEntry?.place_name}
            </DialogTitle>
          </DialogHeader>
          {editEntry && (() => {
            const placeCheck = validateSinglePlaceName(editEntry.place_name)
            return (
            <>
              <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Država</Label>
                    <KartaCountrySelect
                      value={editEntry.country}
                      onChange={(val) => setEditEntry({ ...editEntry, country: val })}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Mjesto</Label>
                    <Input
                      value={editEntry.place_name}
                      onChange={(e) => setEditEntry({ ...editEntry, place_name: e.target.value })}
                      onBlur={() => {
                        if (validateSinglePlaceName(editEntry.place_name).valid) {
                          setEditEntry((prev: any) => prev ? { ...prev, place_name: normalizePlaceName(prev.place_name) } : null)
                        }
                      }}
                      className={!placeCheck.valid ? "border-red-500 focus-visible:ring-red-500" : undefined}
                    />
                    {placeCheck.valid ? (
                      <p className="text-[11px] text-muted-foreground">Unesite samo jedno mjesto po unosu.</p>
                    ) : (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 text-[11px] text-amber-900 flex items-start gap-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
                        <span>{placeCheck.error}</span>
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Župa</Label>
                    <Input
                      value={editEntry.parish || ""}
                      onChange={(e) => setEditEntry({ ...editEntry, parish: e.target.value })}
                      onBlur={() => setEditEntry((prev: any) => prev ? { ...prev, parish: normalizeParishName(prev.parish) } : null)}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Prezimena</Label>
                  <Input
                    value={editEntry.surnames_raw || ""}
                    onChange={(e) => setEditEntry({ ...editEntry, surnames_raw: e.target.value })}
                    onBlur={() => setEditEntry((prev: any) => prev ? { ...prev, surnames_raw: normalizeSurnamesRaw(prev.surnames_raw) } : null)}
                  />
                </div>
                <div className="grid sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Status</Label>
                    <select
                      value={editEntry.status}
                      onChange={(e) => setEditEntry({ ...editEntry, status: e.target.value })}
                      className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
                      <option value="HIDDEN">HIDDEN</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Napomena za provjeru</Label>
                    <Input value={editEntry.review_note || ""} onChange={(e) => setEditEntry({ ...editEntry, review_note: e.target.value })} />
                  </div>
                </div>
                <MiniPinPickerMap
                  latitude={editEntry.latitude ?? null}
                  longitude={editEntry.longitude ?? null}
                  placeName={editEntry.place_name}
                  country={editEntry.country}
                  autoLocate={true}
                  placeInvalid={!placeCheck.valid}
                  onChange={(lat, lng) =>
                    setEditEntry((prev: any) =>
                      prev
                        ? {
                            ...prev,
                            latitude: lat,
                            longitude: lng,
                            status:
                              lat != null && lng != null && prev.status === "NEEDS_REVIEW"
                                ? "ACTIVE"
                                : prev.status,
                          }
                        : null
                    )
                  }
                  height={240}
                />
              </div>
              <ModalActionFooter
                left={
                  <DeleteActionButton size="sm" label="Obriši upis" onClick={() => deleteEntry(editEntry.id)} />
                }
                right={
                  <>
                    <CloseActionButton label="Zatvori prozor" onClick={() => setEditEntry(null)} />
                    <SaveActionButton label="Spremi promjene" loading={savingEntry} onClick={saveEntryEdit} />
                  </>
                }
              />
            </>
            )
          })()}
        </DialogContent>
      </Dialog>
    </div>
  )
}
