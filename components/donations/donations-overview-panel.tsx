"use client"

import * as React from "react"
import dynamic from "next/dynamic"
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Heart,
  HeartHandshake,
  Mail,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { DonationsQuotaPanel } from "@/components/donations-quota-panel"

const DonationsMonthlyChart = dynamic(
  () =>
    import("recharts").then((mod) => {
      const { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } = mod
      return function MonthlyChartInner({
        data,
      }: {
        data: Array<{ month: string; label: string; amount: number; count: number }>
      }) {
        return (
          <ResponsiveContainer width="100%" height={210}>
            <BarChart data={data} margin={{ top: 8, right: 12, left: -10, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E8E4DE" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#6B7280" }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: "#6B7280" }} axisLine={false} tickLine={false} />
              <Tooltip
                cursor={{ fill: "rgba(206,163,105,0.12)" }}
                contentStyle={{
                  backgroundColor: "#FFFFFF",
                  borderColor: "#E8E4DE",
                  borderRadius: "10px",
                  fontSize: "12px",
                }}
                formatter={(value: any, _name: any, props: any) => [
                  `${Number(value || 0).toFixed(2)} EUR (${props?.payload?.count || 0} upl.)`,
                  "Prikupljeno",
                ]}
              />
              <Bar dataKey="amount" fill="#1E3A5F" radius={[6, 6, 0, 0]} maxBarSize={42} />
            </BarChart>
          </ResponsiveContainer>
        )
      }
    }),
  {
    ssr: false,
    loading: () => (
      <div className="h-[210px] flex items-center justify-center text-xs text-muted-foreground">
        Učitavanje grafikona donacija...
      </div>
    ),
  }
)

export interface DonationsDashboardStats {
  total: number
  newCount: number
  draftCount: number
  remainingCount?: number
  sentCount: number
  donorCount?: number
  totalDonatedEur?: number
  targetEur?: number
  conversionRate?: number
  rejectedCount: number
  registrySentTotal: number
  optOutCount?: number
  bouncedCount?: number
  optedOutCount?: number
  followUpEligibleCount?: number
  thankYouPendingCount?: number
  receiptPendingCount?: number
  tierCounts?: { A: number; B: number; C: number }
  monthlyDonations?: Array<{ month: string; label: string; amount: number; count: number }>
  donorBreakdown?: { campaign: number; member: number; direct: number }
  dailySentCount?: number
  dailyLimit?: number
}

interface DonationsOverviewPanelProps {
  stats: DonationsDashboardStats
  campaignGoal?: string
  quotaRefreshTick: number
  scanningBounces: boolean
  onScanBounces: () => void
  onOpenDirectDonor: () => void
  onNavigateTab: (
    tab: "search" | "leads" | "sent" | "ledger" | "settings",
    opts?: {
      leadStatus?: string
      leadTier?: string
      sentFilterMode?: string
      ledgerFilter?: string
    }
  ) => void
}

export function DonationsOverviewPanel({
  stats,
  campaignGoal,
  quotaRefreshTick,
  scanningBounces,
  onScanBounces,
  onOpenDirectDonor,
  onNavigateTab,
}: DonationsOverviewPanelProps) {
  const donatedEur = Number(stats.totalDonatedEur || 0)
  const targetEur = Number(stats.targetEur || 5000)
  const progressPct = targetEur > 0 ? Math.min(100, Math.round((donatedEur / targetEur) * 100)) : 0
  const donorCount = Number(stats.donorCount || 0)
  const avgDonation = donorCount > 0 ? donatedEur / donorCount : 0
  const tierA = stats.tierCounts?.A || 0

  return (
    <div className="space-y-6">
      {/* Hero kampanje s ciljem i napretkom */}
      <div className="rounded-2xl border-2 border-[#CEA369]/40 bg-gradient-to-br from-[#1E3A5F] via-[#1B2B36] to-[#264E82] text-white p-6 shadow-md">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 border border-[#CEA369]/40 px-3 py-1 text-[11px] font-semibold text-[#F3D19C]">
              <Sparkles className="h-3.5 w-3.5" />
              Aktivna donacijska kampanja Društva
            </div>
            <h2 className="font-serif text-xl sm:text-2xl font-bold tracking-tight">
              Digitalizacija hrvatskih rodoslovlja i matičnih knjiga
            </h2>
            <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
              {campaignGoal ||
                "Prikupljamo sredstva za nabavu profesionalnih skenera i računala kako bismo trajno sačuvali staru arhivsku građu."}
            </p>
          </div>

          <div className="w-full lg:w-[390px] rounded-xl bg-white/10 backdrop-blur-xs border border-white/15 p-4 space-y-3 shrink-0">
            <div className="flex items-end justify-between gap-2">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-slate-300">Prikupljeno</div>
                <div className="text-2xl sm:text-3xl font-bold text-[#F3D19C] font-mono">
                  {donatedEur.toFixed(2)} EUR
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-slate-300">Cilj akcije</div>
                <div className="text-sm font-bold font-mono">{targetEur.toFixed(0)} EUR ({progressPct}%)</div>
              </div>
            </div>
            <Progress value={progressPct} className="h-2.5 bg-white/20" />
            <div className="grid grid-cols-3 gap-2 pt-1 text-center text-[11px]">
              <div className="rounded-lg bg-white/10 px-2 py-1.5">
                <div className="text-slate-300">Donatora</div>
                <div className="font-bold text-sm">{donorCount}</div>
              </div>
              <div className="rounded-lg bg-white/10 px-2 py-1.5">
                <div className="text-slate-300">Prosjek</div>
                <div className="font-bold text-sm">{avgDonation.toFixed(0)} €</div>
              </div>
              <div className="rounded-lg bg-white/10 px-2 py-1.5">
                <div className="text-slate-300">Konverzija</div>
                <div className="font-bold text-sm">{stats.conversionRate || 0}%</div>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 mt-5 pt-4 border-t border-white/15">
          <Button
            size="sm"
            onClick={onOpenDirectDonor}
            className="bg-[#D97706] hover:bg-amber-600 text-white font-semibold rounded-full px-4"
          >
            <Heart className="h-3.5 w-3.5 mr-1.5 fill-current" />
            + Upiši novu donaciju
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onNavigateTab("leads", { leadStatus: "draft_ready", leadTier: tierA > 0 ? "A" : "all" })}
            className="rounded-full px-4 font-semibold"
          >
            <Send className="h-3.5 w-3.5 mr-1.5 text-[#1E3A5F]" />
            Pregledaj spremne nacrte ({stats.draftCount})
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onNavigateTab("search")}
            className="rounded-full px-4 bg-white/10 hover:bg-white/20 text-white border-white/30"
          >
            Pronađi nove tvrtke
          </Button>
        </div>
      </div>

      {/* Interaktivni lijevak kampanje (Pipeline) */}
      <div className="rounded-xl border bg-card p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="font-serif text-sm font-bold text-[#1E3A5F] flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-[#D97706]" />
            Tok donacijske kampanje (kliknite fazu za izravan prijelaz)
          </h3>
          <span className="text-[11px] text-muted-foreground">
            Danas poslano: <strong>{stats.dailySentCount || 0}</strong> / {stats.dailyLimit || 150}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <button
            type="button"
            onClick={() => onNavigateTab("leads", { leadStatus: "new" })}
            className="text-left rounded-xl border bg-[#FBF9F6] hover:border-[#1E3A5F]/40 hover:bg-[#EFF5FB] p-4 transition-all group"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-blue-700">
              <span>1. NOVI KONTAKTI</span>
              <ArrowRight className="h-3.5 w-3.5 opacity-60 group-hover:translate-x-0.5 transition-transform" />
            </div>
            <div className="text-2xl font-bold mt-1 text-foreground">{stats.newCount}</div>
            <div className="text-[11px] text-muted-foreground mt-1">
              Čekaju AI ili predložak · Razred A spremno: {tierA}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab("leads", { leadStatus: "draft_ready" })}
            className="text-left rounded-xl border bg-[#FEFCE8]/70 hover:border-[#D97706] hover:bg-[#FEFCE8] p-4 transition-all group"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-[#7C2D12]">
              <span>2. NACRTI SPREMNI</span>
              <ArrowRight className="h-3.5 w-3.5 opacity-60 group-hover:translate-x-0.5 transition-transform" />
            </div>
            <div className="text-2xl font-bold mt-1 text-foreground">{stats.draftCount}</div>
            <div className="text-[11px] text-muted-foreground mt-1">
              Odobri i pošalji pojedinačno ili skupno
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab("sent", { sentFilterMode: "waiting" })}
            className="text-left rounded-xl border bg-emerald-50/40 hover:border-emerald-500 hover:bg-emerald-50/80 p-4 transition-all group"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-700">
              <span>3. POSLANI POZIVI</span>
              <ArrowRight className="h-3.5 w-3.5 opacity-60 group-hover:translate-x-0.5 transition-transform" />
            </div>
            <div className="text-2xl font-bold mt-1 text-foreground">{stats.registrySentTotal}</div>
            <div className="text-[11px] text-muted-foreground mt-1">
              Spremno za podsjetnik: {stats.followUpEligibleCount || 0}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab("ledger")}
            className="text-left rounded-xl border bg-rose-50/40 hover:border-rose-500 hover:bg-rose-50/80 p-4 transition-all group"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-rose-700">
              <span>4. UPLAĆENE DONACIJE</span>
              <ArrowRight className="h-3.5 w-3.5 opacity-60 group-hover:translate-x-0.5 transition-transform" />
            </div>
            <div className="text-2xl font-bold mt-1 text-foreground">{donorCount}</div>
            <div className="text-[11px] text-muted-foreground mt-1">
              Ukupno {donatedEur.toFixed(2)} EUR u Knjizi donacija
            </div>
          </button>
        </div>
      </div>

      {/* Što sada zahtijeva pažnju + Mjesečni graf */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-xl border bg-card p-5 shadow-sm space-y-3">
          <h3 className="font-serif text-sm font-bold text-[#1E3A5F] flex items-center gap-2 border-b pb-2.5">
            <CheckCircle2 className="h-4 w-4 text-[#D97706]" />
            Što sada zahtijeva pažnju
          </h3>

          <div className="space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2 p-3 rounded-lg border bg-[#FEFCE8]/70 border-amber-200">
              <div>
                <div className="font-semibold text-[#7C2D12]">Zahvale donatorima na čekanju</div>
                <div className="text-[11px] text-muted-foreground">
                  Donatori kojima još nije poslana zahvalnica
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs border-[#D97706] text-[#7C2D12]"
                onClick={() => onNavigateTab("ledger", { ledgerFilter: "thank_pending" })}
              >
                {stats.thankYouPendingCount || 0} →
              </Button>
            </div>

            <div className="flex items-center justify-between gap-2 p-3 rounded-lg border bg-muted/30">
              <div>
                <div className="font-semibold text-foreground">Kratki podsjetnici spremni</div>
                <div className="text-[11px] text-muted-foreground">
                  Kontakti kojima je prošlo razdoblje čekanja
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={() => onNavigateTab("sent", { sentFilterMode: "followup" })}
              >
                <RotateCcw className="h-3 w-3 mr-1" />
                {stats.followUpEligibleCount || 0}
              </Button>
            </div>

            <div className="flex items-center justify-between gap-2 p-3 rounded-lg border bg-muted/30">
              <div>
                <div className="font-semibold text-foreground flex items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
                  Neispravne / bounce adrese
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Otkriveno neisporučivih: {stats.bouncedCount || 0} · Odjavljenih: {stats.optOutCount || 0}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  disabled={scanningBounces}
                  onClick={onScanBounces}
                  title="Provjeri Gmail sandučić za automatskim obavijestima o neisporuci"
                >
                  <RefreshCw className={`h-3 w-3 mr-1 ${scanningBounces ? "animate-spin" : ""}`} />
                  {scanningBounces ? "Skeniram..." : "Skeniraj Gmail"}
                </Button>
                {(stats.bouncedCount || 0) > 0 && (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 text-xs text-rose-600"
                    onClick={() => onNavigateTab("sent", { sentFilterMode: "bounced" })}
                  >
                    Prikaži
                  </Button>
                )}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 p-3 rounded-lg border bg-emerald-50/50 border-emerald-200">
              <div>
                <div className="font-semibold text-emerald-900">Najkvalitetniji kandidati (Razred A)</div>
                <div className="text-[11px] text-emerald-800/80">
                  Vlastita domena, kontakt osoba i provjeren OIB
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="h-7 text-xs border-emerald-400 text-emerald-800"
                onClick={() => onNavigateTab("leads", { leadStatus: "pending", leadTier: "A" })}
              >
                Otvori ({tierA})
              </Button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border bg-card p-5 shadow-sm flex flex-col justify-between gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
            <h3 className="font-serif text-sm font-bold text-[#1E3A5F] flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#D97706]" />
              Mjesečni pregled uplaćenih donacija (zadnjih 6 mjeseci)
            </h3>
            <div className="flex items-center gap-1.5 text-[11px]">
              <Badge variant="outline">Kampanja: {stats.donorBreakdown?.campaign || 0}</Badge>
              <Badge variant="outline">Članovi: {stats.donorBreakdown?.member || 0}</Badge>
              <Badge variant="outline">Direktno: {stats.donorBreakdown?.direct || 0}</Badge>
            </div>
          </div>

          <DonationsMonthlyChart data={stats.monthlyDonations || []} />

          <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-2 border-t">
            <span className="flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              Potvrde za knjigovodstvo na čekanju: <strong>{stats.receiptPendingCount || 0}</strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigateTab("ledger")}
              className="font-semibold text-[#1E3A5F] hover:underline"
            >
              Otvori cijelu Knjigu donacija →
            </button>
          </div>
        </div>
      </div>

      {/* API kvote panel */}
      <DonationsQuotaPanel refreshTrigger={quotaRefreshTick} />
    </div>
  )
}
