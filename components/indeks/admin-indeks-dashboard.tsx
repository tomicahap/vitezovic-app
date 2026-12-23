"use client"

import React, { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  GitFork,
  Link2,
  Loader2,
  Mail,
  RefreshCw,
  Search,
  Send,
  AlertTriangle,
  Eye,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import {
  CloseActionButton,
  DeleteActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"
import { useAuth } from "@/contexts/auth-context"
import { getEffectiveModuleRight, getUserAccessRights } from "@/lib/inquiry-permissions"
import { formatDateTimeDMY } from "@/lib/utils"
import { confirmAction } from "@/components/ui/confirm-dialog"

type IndeksStatus = "received" | "forwarded" | "imported" | "archived"

interface IndeksSubmission {
  id: number
  first_name: string
  last_name: string
  email: string
  phone: string
  city: string
  software: string
  note: string
  file_link: string
  original_filename: string
  stored_filename: string
  file_url: string
  file_size: number
  file_mime: string
  file_ext: string
  status: IndeksStatus
  admin_note: string
  mail_sent: number
  mail_sent_at: string | null
  mail_recipient: string
  mail_attached_file: number
  mail_error: string
  confirmation_sent: number
  processed_by: string
  created_at: string
  updated_at: string
}

interface IndeksStats {
  total: number
  received: number
  forwarded: number
  imported: number
  archived: number
  withFile: number
  totalFileBytes: number
  mailSentCount: number
  lastSubmissionAt: string | null
}

const STATUS_META: Record<IndeksStatus, { label: string; className: string }> = {
  received: {
    label: "Zaprimljeno",
    className: "bg-amber-50 text-amber-800 border-amber-300",
  },
  forwarded: {
    label: "Proslijeđeno voditelju",
    className: "bg-blue-50 text-blue-800 border-blue-300",
  },
  imported: {
    label: "Uvršteno u indeks",
    className: "bg-emerald-50 text-emerald-800 border-emerald-300",
  },
  archived: {
    label: "Arhivirano",
    className: "bg-slate-100 text-slate-700 border-slate-300",
  },
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function AdminIndeksDashboard() {
  const { user } = useAuth()
  const canEdit = Boolean(
    user?.role === "admin" ||
      user?.role === "moderator" ||
      getEffectiveModuleRight(getUserAccessRights(user), "indeks").edit
  )

  const [submissions, setSubmissions] = useState<IndeksSubmission[]>([])
  const [stats, setStats] = useState<IndeksStats>({
    total: 0,
    received: 0,
    forwarded: 0,
    imported: 0,
    archived: 0,
    withFile: 0,
    totalFileBytes: 0,
    mailSentCount: 0,
    lastSubmissionAt: null,
  })
  const [adminEmail, setAdminEmail] = useState("")
  const [externalUrl, setExternalUrl] = useState("https://indeks.rodoslovlje.hr/")
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [search, setSearch] = useState("")

  // Detail modal
  const [selected, setSelected] = useState<IndeksSubmission | null>(null)
  const [editStatus, setEditStatus] = useState<IndeksStatus>("received")
  const [editAdminNote, setEditAdminNote] = useState("")
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [testEmail, setTestEmail] = useState("")
  const [sendingEmail, setSendingEmail] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    try {
      const qs = new URLSearchParams()
      if (statusFilter !== "all") qs.set("status", statusFilter)
      if (search.trim()) qs.set("search", search.trim())
      const res = await fetch(`/api/admin/indeks?${qs.toString()}`, { cache: "no-store" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Neuspješno učitavanje evidencije Rodoslovnog indeksa.")
        return
      }
      setSubmissions(Array.isArray(data.submissions) ? data.submissions : [])
      if (data.stats) setStats(data.stats)
      if (data.adminEmail) setAdminEmail(data.adminEmail)
      if (data.externalIndexUrl) setExternalUrl(data.externalIndexUrl)
    } catch {
      toast.error("Mrežna pogreška pri učitavanju evidencije.")
    } finally {
      setLoading(false)
    }
  }, [statusFilter, search])

  useEffect(() => {
    loadData()
  }, [loadData])

  const openDetail = (row: IndeksSubmission) => {
    setSelected(row)
    setEditStatus(row.status)
    setEditAdminNote(row.admin_note || "")
    setTestEmail(user?.email || adminEmail || "")
  }

  const closeDetail = () => setSelected(null)

  const copyPublicLink = async () => {
    const url = `${window.location.origin}/indeks`
    try {
      await navigator.clipboard.writeText(url)
      toast.success(`Poveznica kopirana: ${url}`)
    } catch {
      toast.info(`Poveznica: ${url}`)
    }
  }

  const handleSaveDetail = async () => {
    if (!selected || !canEdit) return
    setSaving(true)
    try {
      const res = await fetch(`/api/admin/indeks/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status: editStatus,
          admin_note: editAdminNote,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Spremanje nije uspjelo.")
        return
      }
      toast.success(`Prijava #${selected.id} je ažurirana.`)
      closeDetail()
      loadData()
    } catch {
      toast.error("Mrežna pogreška pri spremanju.")
    } finally {
      setSaving(false)
    }
  }

  const handleResendEmail = async (testOnly: boolean) => {
    if (!selected || !canEdit) return
    if (testOnly && (!testEmail.trim() || !testEmail.includes("@"))) {
      toast.error("Unesite valjanu testnu e-mail adresu.")
      return
    }
    setSendingEmail(true)
    try {
      const res = await fetch(`/api/admin/indeks/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "resend_email",
          testOnly,
          testEmail: testOnly ? testEmail.trim() : undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Slanje e-maila nije uspjelo.")
        return
      }
      if (testOnly) {
        toast.success(`Testni e-mail poslan na ${data.recipient}.`)
      } else {
        toast.success(`E-mail s prijavom #${selected.id} ponovno je poslan na ${data.recipient}.`)
        closeDetail()
        loadData()
      }
    } catch {
      toast.error("Mrežna pogreška pri slanju e-maila.")
    } finally {
      setSendingEmail(false)
    }
  }

  const handleDelete = async () => {
    if (!selected || !canEdit) return
    const ok = await confirmAction({
      title: "Premjestiti prijavu u Smeće?",
      description: `Prijava #${selected.id} (${selected.first_name} ${selected.last_name}) bit će premještena u Smeće (/trash). Datoteka ostaje sačuvana radi mogućeg povrata.`,
      confirmLabel: "Premjesti u Smeće",
      cancelLabel: "Odustani",
      variant: "danger",
    })
    if (!ok) return

    setDeleting(true)
    try {
      const res = await fetch(`/api/admin/indeks/${selected.id}`, { method: "DELETE" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Brisanje nije uspjelo.")
        return
      }
      toast.success(`Prijava #${selected.id} premještena je u Smeće.`)
      closeDetail()
      loadData()
    } catch {
      toast.error("Mrežna pogreška pri brisanju.")
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Zaglavlje modula */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-border pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-2xl bg-[#1B2B36] text-[#CEA369] shadow-sm">
              <GitFork className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[#1B2B36]">
                Rodoslovni indeks — evidencija datoteka
              </h1>
              <p className="text-xs sm:text-sm text-muted-foreground">
                Zaprimljene GEDCOM, ZIP i ostale datoteke s javne stranice{" "}
                <code className="font-mono text-xs">/indeks</code> (primatelj e-pošte:{" "}
                <span className="font-semibold text-foreground">{adminEmail || "—"}</span>)
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={copyPublicLink}
            className="rounded-full border-2 border-slate-300 bg-white gap-1.5 text-xs font-semibold"
          >
            <Copy className="h-3.5 w-3.5" />
            Kopiraj poveznicu za slanje
          </Button>
          <Link
            href="/indeks"
            target="_blank"
            className="inline-flex items-center gap-1.5 rounded-full bg-[#1B2B36] hover:bg-[#142029] text-[#F2EFE9] border-2 border-[#CEA369] px-4 py-2 text-xs font-bold shadow-sm transition-colors"
          >
            Javna stranica (/indeks)
            <ExternalLink className="h-3.5 w-3.5 text-[#CEA369]" />
          </Link>
          <a
            href={externalUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#1E3A5F]/25 bg-white hover:bg-[#EFF5FB] text-[#1E3A5F] px-4 py-2 text-xs font-bold transition-colors"
          >
            indeks.rodoslovlje.hr
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>

      {/* KPI kartice */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <Card className="bg-white border border-border rounded-2xl">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Ukupno prijava</p>
            <p className="font-serif text-2xl font-bold text-[#1B2B36] mt-1">{stats.total}</p>
          </CardContent>
        </Card>
        <Card className="bg-white border border-amber-200 rounded-2xl">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-amber-800">Novo zaprimljeno</p>
            <p className="font-serif text-2xl font-bold text-amber-700 mt-1">{stats.received}</p>
          </CardContent>
        </Card>
        <Card className="bg-white border border-blue-200 rounded-2xl">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-blue-800">Proslijeđeno</p>
            <p className="font-serif text-2xl font-bold text-blue-700 mt-1">{stats.forwarded}</p>
          </CardContent>
        </Card>
        <Card className="bg-white border border-emerald-200 rounded-2xl">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">Uvršteno u indeks</p>
            <p className="font-serif text-2xl font-bold text-emerald-700 mt-1">{stats.imported}</p>
          </CardContent>
        </Card>
        <Card className="bg-white border border-border rounded-2xl col-span-2 lg:col-span-1">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Pohranjeno datoteka</p>
            <p className="font-serif text-2xl font-bold text-[#1B2B36] mt-1">
              {stats.withFile}{" "}
              <span className="text-xs font-sans font-normal text-muted-foreground">
                ({formatBytes(stats.totalFileBytes)})
              </span>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Tražilica i filteri */}
      <Card className="bg-white border border-border rounded-2xl overflow-hidden shadow-xs">
        <CardHeader className="p-4 bg-[#FBF9F6] border-b border-border">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Traži po imenu, e-mailu, mjestu, datoteci…"
                className="pl-9 bg-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-9 rounded-lg border border-input bg-white px-3 text-xs font-semibold text-[#1B2B36]"
              >
                <option value="all">Svi statusi</option>
                <option value="received">Zaprimljeno</option>
                <option value="forwarded">Proslijeđeno voditelju</option>
                <option value="imported">Uvršteno u indeks</option>
                <option value="archived">Arhivirano</option>
              </select>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={loadData}
                disabled={loading}
                className="rounded-full border-slate-300 bg-white gap-1.5"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Osvježi
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {loading ? (
            <div className="p-12 text-center text-sm text-muted-foreground flex items-center justify-center gap-2">
              <Loader2 className="h-5 w-5 animate-spin text-[#CEA369]" />
              Učitavanje zaprimljenih prijava…
            </div>
          ) : submissions.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <FileArchive className="h-10 w-10 mx-auto text-muted-foreground/40" />
              <p className="font-serif text-base font-semibold text-[#1B2B36]">
                Trenutno nema prijava za prikaz.
              </p>
              <p className="text-xs text-muted-foreground">
                Podijelite poveznicu <code className="font-mono">/indeks</code> kako bi članovi i
                istraživači mogli poslati svoje GEDCOM/ZIP datoteke.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/20 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                    <th className="p-3">ID / Datum</th>
                    <th className="p-3">Pošiljatelj</th>
                    <th className="p-3">Datoteka / Poveznica</th>
                    <th className="p-3 text-center">E-mail</th>
                    <th className="p-3 text-center">Status</th>
                    <th className="p-3 text-right">Radnje</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {submissions.map((row) => {
                    const st = STATUS_META[row.status] || STATUS_META.received
                    return (
                      <tr key={row.id} className="hover:bg-[#FBF9F6] transition-colors">
                        <td className="p-3 whitespace-nowrap">
                          <div className="font-mono font-bold text-[#1B2B36]">#{row.id}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {formatDateTimeDMY(row.created_at)}
                          </div>
                        </td>
                        <td className="p-3">
                          <div className="font-bold text-[#1B2B36]">
                            {row.first_name} {row.last_name}
                          </div>
                          <div className="text-[11px] text-muted-foreground">{row.email}</div>
                          {(row.phone || row.city) && (
                            <div className="text-[11px] text-muted-foreground">
                              {[row.phone, row.city].filter(Boolean).join(" • ")}
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          {row.original_filename ? (
                            <div className="space-y-0.5">
                              <div className="font-semibold text-[#1B2B36] break-all max-w-xs">
                                {row.original_filename}
                              </div>
                              <div className="text-[11px] text-muted-foreground">
                                {formatBytes(row.file_size)}
                                {row.software ? ` • ${row.software}` : ""}
                              </div>
                            </div>
                          ) : null}
                          {row.file_link ? (
                            <a
                              href={row.file_link}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] text-[#1F77C5] hover:underline mt-0.5"
                            >
                              <Link2 className="h-3 w-3" />
                              Vanjska poveznica
                            </a>
                          ) : null}
                        </td>
                        <td className="p-3 text-center whitespace-nowrap">
                          {row.mail_sent ? (
                            <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-300 text-[10px]">
                              <CheckCircle2 className="h-3 w-3 mr-1" />
                              Poslano
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="bg-red-50 text-red-700 border-red-300 text-[10px]">
                              <AlertTriangle className="h-3 w-3 mr-1" />
                              Nije poslano
                            </Badge>
                          )}
                        </td>
                        <td className="p-3 text-center whitespace-nowrap">
                          <Badge variant="outline" className={`text-[10px] font-bold ${st.className}`}>
                            {st.label}
                          </Badge>
                        </td>
                        <td className="p-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {row.stored_filename && (
                              <a
                                href={`/api/admin/indeks/${row.id}/download`}
                                className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white hover:bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-[#1B2B36]"
                                title="Preuzmi datoteku"
                              >
                                <Download className="h-3 w-3" />
                                Preuzmi
                              </a>
                            )}
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => openDetail(row)}
                              className="rounded-full h-7 px-3 text-[11px] font-semibold border-[#1E3A5F]/30 text-[#1E3A5F] bg-white hover:bg-[#EFF5FB] gap-1"
                            >
                              <Eye className="h-3 w-3" />
                              Detalji
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal detalja i obrade prijave */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-background border border-border rounded-3xl shadow-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden">
            {/* Zaglavlje */}
            <div className="px-6 py-4 bg-[#1E3A5F] text-white border-b-2 border-[#D97706] flex items-center justify-between gap-3">
              <div>
                <h3 className="font-serif text-xl font-bold">
                  Prijava #{selected.id} — {selected.first_name} {selected.last_name}
                </h3>
                <p className="text-xs text-white/80 mt-0.5">
                  Zaprimljeno: {formatDateTimeDMY(selected.created_at)}
                  {selected.processed_by ? ` • Zadnje uredio: ${selected.processed_by}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={closeDetail}
                className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Sadržaj */}
            <div className="flex-1 overflow-y-auto p-6 space-y-5 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-white p-4 rounded-2xl border border-border text-xs">
                <div>
                  <span className="text-muted-foreground block font-semibold">Ime i prezime</span>
                  <span className="font-bold text-[#1B2B36]">
                    {selected.first_name} {selected.last_name}
                  </span>
                </div>
                <div>
                  <span className="text-muted-foreground block font-semibold">E-mail</span>
                  <a href={`mailto:${selected.email}`} className="font-bold text-[#1F77C5] hover:underline">
                    {selected.email}
                  </a>
                </div>
                <div>
                  <span className="text-muted-foreground block font-semibold">Telefon</span>
                  <span>{selected.phone || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block font-semibold">Grad / mjesto</span>
                  <span>{selected.city || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block font-semibold">Program</span>
                  <span>{selected.software || "—"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block font-semibold">E-mail društvu</span>
                  <span>
                    {selected.mail_sent
                      ? `Poslano (${formatDateTimeDMY(selected.mail_sent_at || selected.created_at)}) na ${selected.mail_recipient || adminEmail}`
                      : `Nije poslano${selected.mail_error ? `: ${selected.mail_error}` : ""}`}
                  </span>
                </div>
              </div>

              {/* Datoteka i poveznica */}
              <div className="bg-white p-4 rounded-2xl border border-border space-y-3">
                <h4 className="font-serif text-sm font-bold text-[#1B2B36]">Priložena datoteka / poveznica</h4>
                {selected.original_filename && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FBF9F6] border border-[#E8E4DE] p-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#1B2B36] break-all">
                        {selected.original_filename}
                      </p>
                      <p className="text-[11px] text-muted-foreground">
                        {formatBytes(selected.file_size)}
                        {selected.mail_attached_file ? " • priloženo u e-mailu" : ""}
                      </p>
                    </div>
                    <a
                      href={`/api/admin/indeks/${selected.id}/download`}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[#1B2B36] text-[#F2EFE9] border border-[#CEA369] px-4 py-1.5 text-xs font-bold"
                    >
                      <Download className="h-3.5 w-3.5 text-[#CEA369]" />
                      Preuzmi datoteku
                    </a>
                  </div>
                )}
                {selected.file_link && (
                  <div className="text-xs">
                    <span className="text-muted-foreground font-semibold">Vanjska poveznica: </span>
                    <a
                      href={selected.file_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#1F77C5] hover:underline break-all"
                    >
                      {selected.file_link}
                    </a>
                  </div>
                )}
                {selected.note && (
                  <div className="text-xs pt-1 border-t border-border">
                    <span className="text-muted-foreground font-semibold block mb-1">Napomena pošiljatelja:</span>
                    <p className="whitespace-pre-wrap text-[#1F2937]">{selected.note}</p>
                  </div>
                )}
              </div>

              {/* Status i interna napomena */}
              <div className="bg-white p-4 rounded-2xl border border-border space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="indeks-edit-status" className="text-xs font-bold text-[#1B2B36]">
                    Status prijave
                  </Label>
                  <select
                    id="indeks-edit-status"
                    disabled={!canEdit}
                    value={editStatus}
                    onChange={(e) => setEditStatus(e.target.value as IndeksStatus)}
                    className="w-full h-10 rounded-lg border border-input bg-[#FBF9F6] px-3 text-sm font-semibold text-[#1B2B36]"
                  >
                    <option value="received">Zaprimljeno</option>
                    <option value="forwarded">Proslijeđeno voditelju</option>
                    <option value="imported">Uvršteno u indeks</option>
                    <option value="archived">Arhivirano</option>
                  </select>
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="indeks-edit-note" className="text-xs font-bold text-[#1B2B36]">
                    Interna napomena administratora
                  </Label>
                  <Textarea
                    id="indeks-edit-note"
                    disabled={!canEdit}
                    rows={3}
                    value={editAdminNote}
                    onChange={(e) => setEditAdminNote(e.target.value)}
                    placeholder="Evidencija obrade, datum predaje voditelju indeksa…"
                    className="bg-[#FBF9F6]"
                  />
                </div>
              </div>

              {/* Ponovno / testno slanje e-maila */}
              {canEdit && (
                <div className="bg-[#FEFCE8]/70 p-4 rounded-2xl border border-[#D97706]/40 space-y-3">
                  <h4 className="font-serif text-sm font-bold text-[#7C2D12] flex items-center gap-2">
                    <Mail className="h-4 w-4 text-[#D97706]" />
                    Slanje e-maila s prijavom i datotekom
                  </h4>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <Input
                      type="email"
                      value={testEmail}
                      onChange={(e) => setTestEmail(e.target.value)}
                      placeholder="Testna e-mail adresa…"
                      className="bg-white flex-1"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      disabled={sendingEmail}
                      onClick={() => handleResendEmail(true)}
                      className="rounded-full border-2 border-[#D97706] text-[#1E3A5F] bg-white hover:bg-amber-50 font-bold gap-1.5"
                    >
                      <Mail className="h-3.5 w-3.5" />
                      Pošalji testni mail
                    </Button>
                    <Button
                      type="button"
                      disabled={sendingEmail}
                      onClick={() => handleResendEmail(false)}
                      className="rounded-full bg-[#1E3A5F] hover:bg-[#162c49] text-white border border-[#D97706] font-bold gap-1.5"
                    >
                      {sendingEmail ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Send className="h-3.5 w-3.5 text-[#CEA369]" />
                      )}
                      Ponovno pošalji društvu
                    </Button>
                  </div>
                </div>
              )}
            </div>

            {/* Fiksirano podnožje prema AGENTS.md Sekciji 9 */}
            <ModalActionFooter
              className="rounded-b-3xl"
              left={
                canEdit ? (
                  <DeleteActionButton
                    label={deleting ? "Brisanje…" : "Obriši"}
                    disabled={deleting}
                    onClick={handleDelete}
                  />
                ) : undefined
              }
              right={
                <>
                  <CloseActionButton label="Zatvori prozor" onClick={closeDetail} />
                  {canEdit && (
                    <SaveActionButton
                      label={saving ? "Spremanje…" : "Spremi promjene"}
                      disabled={saving}
                      onClick={handleSaveDetail}
                    />
                  )}
                </>
              }
            />
          </div>
        </div>
      )}
    </div>
  )
}
