"use client"

import * as React from "react"
import Link from "next/link"
import * as XLSX from "xlsx"
import {
  Award,
  CheckCircle2,
  Download,
  FileCheck2,
  Heart,
  HeartHandshake,
  Search,
  SlidersHorizontal,
} from "lucide-react"
import { cn, formatDateDMY } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "sonner"
import type { Lead, SentRegistryItem } from "@/lib/mailcrawl/types"
import type { DonationThankYouTarget } from "@/components/donation-thank-you-dialog"

interface DonationsLedgerPanelProps {
  sentRegistry: SentRegistryItem[]
  leads: Lead[]
  initialFilter?: string
  onOpenDirectDonor: () => void
  onOpenDonorDialog: (item: SentRegistryItem) => void
  onOpenThankYou: (target: DonationThankYouTarget) => void
  onRefresh: () => void
}

export function DonationsLedgerPanel({
  sentRegistry,
  leads,
  initialFilter = "all",
  onOpenDirectDonor,
  onOpenDonorDialog,
  onOpenThankYou,
  onRefresh,
}: DonationsLedgerPanelProps) {
  const [search, setSearch] = React.useState("")
  const [sourceFilter, setSourceFilter] = React.useState<"all" | "campaign" | "member" | "direct">("all")
  const [statusFilter, setStatusFilter] = React.useState<string>(initialFilter)
  const [updatingId, setUpdatingId] = React.useState<number | null>(null)

  React.useEffect(() => {
    if (initialFilter) setStatusFilter(initialFilter)
  }, [initialFilter])

  const leadMap = React.useMemo(() => {
    const m = new Map<number, Lead>()
    for (const l of leads) {
      if (l.id) m.set(Number(l.id), l)
    }
    return m
  }, [leads])

  const donors = React.useMemo(() => {
    return sentRegistry
      .filter((s) => s.status === "donor" || Boolean(s.donated_amount))
      .map((s) => {
        const linkedLead = s.lead_id ? leadMap.get(Number(s.lead_id)) : undefined
        const sourceKind: "campaign" | "member" | "direct" =
          s.member_id || linkedLead?.member_id || linkedLead?.source === "member_direct"
            ? "member"
            : linkedLead?.source === "manual_direct"
            ? "direct"
            : "campaign"
        const amountNum = parseFloat(String(s.donated_amount || "0").replace(",", ".")) || 0
        return {
          ...s,
          sourceKind,
          amountNum,
          displayName: s.donor_name || s.company_name || "Donator",
        }
      })
  }, [sentRegistry, leadMap])

  const kpis = React.useMemo(() => {
    let totalEur = 0
    let thankSent = 0
    let receiptIssued = 0
    for (const d of donors) {
      totalEur += d.amountNum
      if (d.thank_you_sent_at) thankSent++
      if (d.receipt_issued) receiptIssued++
    }
    return {
      totalEur,
      count: donors.length,
      thankSent,
      thankPending: donors.length - thankSent,
      receiptIssued,
      receiptPending: donors.length - receiptIssued,
    }
  }, [donors])

  const filtered = React.useMemo(() => {
    return donors.filter((d) => {
      if (sourceFilter !== "all" && d.sourceKind !== sourceFilter) return false
      if (statusFilter === "thank_pending" && d.thank_you_sent_at) return false
      if (statusFilter === "thank_sent" && !d.thank_you_sent_at) return false
      if (statusFilter === "receipt_pending" && d.receipt_issued) return false
      if (statusFilter === "receipt_issued" && !d.receipt_issued) return false
      if (statusFilter === "public_ack" && !d.public_ack_consent) return false

      if (search.trim()) {
        const q = search.trim().toLowerCase()
        const hay = `${d.displayName} ${d.company_name || ""} ${d.oib || ""} ${d.recipient_email || ""} ${d.donation_note || ""} ${d.payment_method || ""}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [donors, sourceFilter, statusFilter, search])

  const toggleMetaFlag = async (
    item: SentRegistryItem,
    field: "receipt_issued" | "public_ack_consent",
    nextVal: boolean
  ) => {
    if (!item.id) return
    setUpdatingId(Number(item.id))
    try {
      const res = await fetch("/api/admin/mailcrawl/sent-registry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_donation_meta",
          id: item.id,
          receiptIssued: field === "receipt_issued" ? nextVal : undefined,
          publicAckConsent: field === "public_ack_consent" ? nextVal : undefined,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok && data.ok) {
        toast.success(
          field === "receipt_issued"
            ? nextVal
              ? "Potvrda za knjigovodstvo označena kao izdana."
              : "Uklonjena oznaka izdane potvrde."
            : nextVal
            ? "Evidentirana suglasnost za javnu zahvalu."
            : "Uklonjena oznaka javne zahvale."
        )
        onRefresh()
      } else {
        toast.error(data.error || "Greška pri ažuriranju zapisa.")
      }
    } catch {
      toast.error("Greška pri spajanju s poslužiteljem.")
    } finally {
      setUpdatingId(null)
    }
  }

  const handleExportLedger = () => {
    try {
      const rows = filtered.map((d) => ({
        Donator: d.displayName,
        Izvor: d.sourceKind === "member" ? "Član Društva" : d.sourceKind === "direct" ? "Direktna uplata" : "Kampanja",
        OIB: d.oib || "",
        Email: d.recipient_email && !String(d.recipient_email).includes("Izravna uplata") ? d.recipient_email : "",
        "Iznos (EUR)": d.amountNum.toFixed(2),
        "Datum uplate": formatDateDMY(d.donated_at, d.donated_at || ""),
        "Način uplate": d.payment_method || "Transakcijski račun",
        "Napomena / Svrha": d.donation_note || "",
        "Zahvala poslana": d.thank_you_sent_at ? formatDateDMY(d.thank_you_sent_at) : "Ne",
        "Potvrda za knjigovodstvo": d.receipt_issued ? "Da" : "Ne",
        "Javna zahvala odobrena": d.public_ack_consent ? "Da" : "Ne",
      }))
      const ws = XLSX.utils.json_to_sheet(rows)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, "Knjiga donacija")
      XLSX.writeFile(wb, `HRD_Knjiga_donacija_${new Date().toISOString().slice(0, 10)}.xlsx`)
      toast.success(`Izvezena Knjiga donacija (${rows.length} zapisa).`)
    } catch {
      toast.error("Greška pri izvozu Knjige donacija.")
    }
  }

  return (
    <div className="space-y-5">
      {/* KPI traka Knjige donacija */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="text-[11px] font-semibold uppercase text-muted-foreground">Ukupno uplaćeno</div>
          <div className="text-2xl font-bold text-emerald-700 font-mono mt-1">
            {kpis.totalEur.toFixed(2)} EUR
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">{kpis.count} evidentiranih donacija</div>
        </div>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="text-[11px] font-semibold uppercase text-muted-foreground">Zahvale donatorima</div>
          <div className="text-2xl font-bold text-[#1E3A5F] mt-1">
            {kpis.thankSent} / {kpis.count}
          </div>
          <div className="text-[11px] text-amber-700 mt-0.5">
            {kpis.thankPending > 0 ? `Čeka zahvalu: ${kpis.thankPending}` : "Sve zahvale poslane ✓"}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="text-[11px] font-semibold uppercase text-muted-foreground">Potvrde knjigovodstvu</div>
          <div className="text-2xl font-bold text-[#1E3A5F] mt-1">
            {kpis.receiptIssued} / {kpis.count}
          </div>
          <div className="text-[11px] text-muted-foreground mt-0.5">
            Čeka potvrdu: {kpis.receiptPending}
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4 shadow-sm flex flex-col justify-between">
          <div className="text-[11px] font-semibold uppercase text-muted-foreground">Brze radnje</div>
          <div className="flex flex-wrap gap-2 mt-2">
            <Button size="sm" className="bg-rose-600 hover:bg-rose-700 text-white h-8 text-xs" onClick={onOpenDirectDonor}>
              <Heart className="h-3.5 w-3.5 mr-1 fill-current" />
              + Upiši donaciju
            </Button>
            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={handleExportLedger}>
              <Download className="h-3.5 w-3.5 mr-1" />
              Excel
            </Button>
          </div>
        </div>
      </div>

      {/* Tablica Knjige donacija */}
      <div className="rounded-xl border bg-card p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b pb-3">
          <div>
            <h3 className="font-serif font-bold text-base text-[#1E3A5F] flex items-center gap-2">
              <HeartHandshake className="h-4 w-4 text-rose-600" />
              Knjiga donacija (Evidencija uplata, potvrda i zahvalnica)
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Jedinstvena knjiga svih uplata iz e-mail kampanja, od članova Društva i izravnih uplatitelja.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-56">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Pretraži donatore, OIB..."
                className="pl-8 text-xs h-9"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select value={sourceFilter} onValueChange={(v: any) => setSourceFilter(v)}>
              <SelectTrigger className="w-36 h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Svi izvori</SelectItem>
                <SelectItem value="campaign">Iz kampanje</SelectItem>
                <SelectItem value="member">Članovi Društva</SelectItem>
                <SelectItem value="direct">Direktne uplate</SelectItem>
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-44 h-9 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Sve donacije</SelectItem>
                <SelectItem value="thank_pending">Čeka zahvalu</SelectItem>
                <SelectItem value="thank_sent">Zahvala poslana</SelectItem>
                <SelectItem value="receipt_pending">Čeka potvrdu</SelectItem>
                <SelectItem value="receipt_issued">Potvrda izdana</SelectItem>
                <SelectItem value="public_ack">Odobrena javna zahvala</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted/50 border-b text-muted-foreground font-medium">
              <tr>
                <th className="py-2.5 px-4">Donator & Izvor</th>
                <th className="py-2.5 px-4">Datum & Način uplate</th>
                <th className="py-2.5 px-4">Iznos</th>
                <th className="py-2.5 px-4">Knjigovodstvo & Javna zahvala</th>
                <th className="py-2.5 px-4 text-right">Akcije</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-muted-foreground">
                    Nema evidentiranih donacija za odabrane filtre.
                  </td>
                </tr>
              ) : (
                filtered.map((d) => {
                  const idNum = Number(d.id || 0)
                  const isBusy = updatingId === idNum
                  return (
                    <tr key={d.id} className="hover:bg-muted/30 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-foreground flex flex-wrap items-center gap-1.5">
                          <span>{d.displayName}</span>
                          {d.sourceKind === "member" && d.member_id ? (
                            <Link
                              href={`/members/${d.member_id}`}
                              className="inline-flex items-center rounded-full border border-[#CEA369] bg-[#FEFCE8] px-2 py-0.5 text-[10px] font-semibold text-[#1E3A5F] hover:bg-amber-100"
                            >
                              Član Društva ↗
                            </Link>
                          ) : (
                            <Badge variant="outline" className="text-[10px]">
                              {d.sourceKind === "member"
                                ? "Član Društva"
                                : d.sourceKind === "direct"
                                ? "Direktna uplata"
                                : "Kampanja"}
                            </Badge>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground mt-0.5">
                          {d.oib ? `OIB: ${d.oib}` : "Bez OIB-a"}
                          {d.recipient_email && !String(d.recipient_email).includes("Izravna uplata")
                            ? ` · ${d.recipient_email}`
                            : ""}
                        </div>
                        {d.donation_note && (
                          <div className="text-[10px] text-muted-foreground italic mt-0.5 max-w-md truncate">
                            {d.donation_note}
                          </div>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        <div className="font-medium text-foreground">
                          {d.donated_at ? formatDateDMY(d.donated_at, d.donated_at) : "—"}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {d.payment_method || "Transakcijski račun"}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <Badge className="bg-emerald-600 text-white font-mono text-xs border-0">
                          {d.amountNum.toFixed(2)} EUR
                        </Badge>
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => toggleMetaFlag(d, "receipt_issued", !d.receipt_issued)}
                            className={cn(
                              "inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors",
                              d.receipt_issued
                                ? "bg-emerald-50 text-emerald-800 border-emerald-300"
                                : "bg-white text-slate-600 border-slate-300 hover:bg-slate-50"
                            )}
                            title="Kliknite za označavanje izdane potvrde za knjigovodstvo donatora"
                          >
                            <FileCheck2 className="h-3 w-3" />
                            {d.receipt_issued ? "Potvrda izdana ✓" : "Potvrda čeka"}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => toggleMetaFlag(d, "public_ack_consent", !d.public_ack_consent)}
                            className={cn(
                              "inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors",
                              d.public_ack_consent
                                ? "bg-[#FEFCE8] text-[#7C2D12] border-[#CEA369]"
                                : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                            )}
                            title="Suglasnost donatora za objavu imena na popisu podupiratelja"
                          >
                            <Award className="h-3 w-3" />
                            {d.public_ack_consent ? "Javna zahvala ✓" : "Javna zahvala"}
                          </button>
                        </div>
                      </td>

                      <td className="py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            className={cn(
                              "h-7 text-xs px-2.5",
                              d.thank_you_sent_at
                                ? "border-emerald-500/40 text-emerald-700 bg-emerald-50/70"
                                : "border-[#D97706] bg-[#FEFCE8] text-[#7C2D12] font-semibold"
                            )}
                            onClick={() =>
                              onOpenThankYou({
                                sentId: d.id,
                                leadId: d.lead_id || undefined,
                              })
                            }
                          >
                            {d.thank_you_sent_at ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5 mr-1 text-emerald-600" />
                                Zahvala ({formatDateDMY(d.thank_you_sent_at)})
                              </>
                            ) : (
                              <>
                                <HeartHandshake className="h-3.5 w-3.5 mr-1 text-[#D97706]" />
                                Pošalji zahvalu
                              </>
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
                            onClick={() => onOpenDonorDialog(d)}
                            title="Uredi iznos, datum ili napomenu"
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
