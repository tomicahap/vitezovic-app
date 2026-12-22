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
import { formatIsoDateToDMY } from "@/lib/karta/normalize"
import type { PublicLayerDto } from "@/lib/karta/public-dto"

const MiniPinPickerMap = dynamic(() => import("./mini-pin-picker-map"), { ssr: false })

type AdminTab = "prijave" | "izmjene" | "kontakti" | "podaci" | "slojevi" | "izvoz"

export function AdminKartaDashboard() {
  const [tab, setTab] = useState<AdminTab>("prijave")
  const [overview, setOverview] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  const [newSubs, setNewSubs] = useState<any[]>([])
  const [editSubs, setEditSubs] = useState<any[]>([])
  const [contactReqs, setContactReqs] = useState<any[]>([])
  const [entries, setEntries] = useState<any[]>([])
  const [entriesFilterReview, setEntriesFilterReview] = useState(false)
  const [entriesFilterMissing, setEntriesFilterMissing] = useState(false)
  const [entriesQuery, setEntriesQuery] = useState("")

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
        const sp = new URLSearchParams()
        if (entriesFilterReview) sp.set("status", "NEEDS_REVIEW")
        if (entriesFilterMissing) sp.set("missingCoords", "1")
        if (entriesQuery.trim()) sp.set("q", entriesQuery.trim())
        const res = await fetch(`/api/admin/karta/entries?${sp}`, { cache: "no-store" })
        if (res.ok) setEntries((await res.json()).entries || [])
      }
    } finally {
      setLoading(false)
    }
  }, [loadOverview, entriesFilterReview, entriesFilterMissing, entriesQuery])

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
    setSavingEntry(true)
    try {
      const res = await fetch("/api/admin/karta/entries", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editEntry.id,
          country: editEntry.country,
          place_name: editEntry.place_name,
          parish: editEntry.parish,
          surnames_raw: editEntry.surnames_raw,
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
      toast.success("Upis je ažuriran.")
      setEditEntry(null)
      loadTab("podaci")
    } finally {
      setSavingEntry(false)
    }
  }

  const deleteEntry = async (id: number) => {
    const res = await fetch(`/api/admin/karta/entries?id=${id}`, { method: "DELETE" })
    if (!res.ok) {
      toast.error("Brisanje nije uspjelo.")
      return
    }
    toast.success("Upis premješten u Smeće.")
    setEditEntry(null)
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
          <Card className="bg-amber-50/70 border-amber-200">
            <CardContent className="p-3.5 text-center">
              <div className="text-2xl font-serif font-bold text-red-700">{overview.needsReviewEntries}</div>
              <div className="text-[11px] text-red-800 font-semibold">Upisa NEEDS_REVIEW</div>
            </CardContent>
          </Card>
          <Card className="bg-amber-50/70 border-amber-200">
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

      {/* TAB 4: Istraživači i upisi (filter NEEDS_REVIEW + uređivanje pina) */}
      {!loading && tab === "podaci" && (
        <div className="space-y-4">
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
                        <Badge className={e.status === "NEEDS_REVIEW" ? "bg-red-100 text-red-800" : e.status === "HIDDEN" ? "bg-slate-200 text-slate-700" : "bg-emerald-100 text-emerald-800"}>
                          {e.status}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-[11px] max-w-[220px] truncate" title={e.review_note || ""}>
                        {e.review_note || "—"}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button size="sm" variant="outline" className="h-7 rounded-full text-xs" onClick={() => setEditEntry({ ...e })}>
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
        </div>
      )}

      {/* TAB 5: Slojevi */}
      {!loading && tab === "slojevi" && (
        <div className="grid md:grid-cols-2 gap-4">
          {(overview?.layers || []).map((l: PublicLayerDto) => (
            <Card key={l.slug} className="bg-white">
              <CardContent className="p-4 flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <span className="h-4 w-4 rounded-full mt-1 shrink-0 border" style={{ backgroundColor: l.color_hex }} />
                  <div>
                    <div className="font-bold text-sm text-[#1B2B36]">{l.label_hr}</div>
                    <div className="text-xs text-muted-foreground font-mono">{l.slug}</div>
                    <div className="text-xs mt-1">
                      Ukupno: <strong>{l.feature_count}</strong> • S koordinatama: <strong>{l.coords_count}</strong> • Za geokodiranje: <strong>{l.needs_geocoding}</strong>
                    </div>
                  </div>
                </div>
                <Link href="/admin/karta/uvoz">
                  <Button size="sm" variant="outline" className="rounded-full text-xs">Osvježi</Button>
                </Link>
              </CardContent>
            </Card>
          ))}
        </div>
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

      {/* Modal: Uređivanje upisa i pomak pina */}
      <Dialog open={Boolean(editEntry)} onOpenChange={(o) => !o && setEditEntry(null)}>
        <DialogContent className="max-w-2xl p-0 overflow-hidden gap-0">
          <DialogHeader className="p-5 bg-[#FBF9F6] border-b border-border">
            <DialogTitle className="font-serif">
              Uređivanje upisa: {editEntry?.ir_code} — {editEntry?.place_name}
            </DialogTitle>
          </DialogHeader>
          {editEntry && (
            <>
              <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
                <div className="grid sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs">Država</Label>
                    <Input value={editEntry.country} onChange={(e) => setEditEntry({ ...editEntry, country: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Mjesto</Label>
                    <Input value={editEntry.place_name} onChange={(e) => setEditEntry({ ...editEntry, place_name: e.target.value })} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs">Župa</Label>
                    <Input value={editEntry.parish || ""} onChange={(e) => setEditEntry({ ...editEntry, parish: e.target.value })} />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs">Prezimena</Label>
                  <Input value={editEntry.surnames_raw || ""} onChange={(e) => setEditEntry({ ...editEntry, surnames_raw: e.target.value })} />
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
                  searchQuery={`${editEntry.place_name}, ${editEntry.country}`}
                  onChange={(lat, lng) => setEditEntry({ ...editEntry, latitude: lat, longitude: lng })}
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
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
