"use client"

import React from "react"
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { formatDateDMY } from "@/lib/utils"
import { ArrowDownRight, ArrowUpRight, Minus, TrendingUp } from "lucide-react"

interface ComparisonMetric {
  current: number
  previous: number
  delta: number
  deltaPct: number
}

interface ReportsChartsProps {
  comparison?: {
    mode: string
    prevStartDate: string
    prevEndDate: string
    metrics: Record<string, ComparisonMetric>
  } | null
  monthlySeries?: Array<{
    monthKey: string
    label: string
    paymentsAmount: number
    donationsAmount: number
    totalRevenue: number
    newMembers: number
    eventsCount: number
    inquiriesReceived: number
    inquiriesClosed: number
  }>
}

function TrendBadge({ item, unit = "" }: { item?: ComparisonMetric; unit?: string }) {
  if (!item) return null
  const isUp = item.delta > 0
  const isDown = item.delta < 0
  const sign = isUp ? "+" : ""
  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        isUp
          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
          : isDown
          ? "bg-red-50 text-red-700 border border-red-200"
          : "bg-slate-100 text-slate-600 border border-slate-200"
      }`}
    >
      {isUp ? (
        <ArrowUpRight className="h-3 w-3" />
      ) : isDown ? (
        <ArrowDownRight className="h-3 w-3" />
      ) : (
        <Minus className="h-3 w-3" />
      )}
      {sign}
      {unit === " €" ? item.delta.toFixed(2) : item.delta}
      {unit} ({sign}
      {item.deltaPct}%)
    </span>
  )
}

export default function ReportsCharts({
  comparison,
  monthlySeries = [],
}: ReportsChartsProps) {
  const m = comparison?.metrics
  const hasMonthly = Array.isArray(monthlySeries) && monthlySeries.length > 0

  if (!comparison && !hasMonthly) return null

  return (
    <div className="space-y-4 print:break-inside-avoid">
      {comparison && m && (
        <Card className="border-slate-200 bg-white shadow-xs">
          <CardContent className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1B2B36]">
                <TrendingUp className="h-4 w-4 text-[#CEA369]" />
                Usporedba s prethodnim / referentnim razdobljem
              </div>
              <Badge variant="outline" className="text-[11px] bg-slate-50">
                Referenca: {formatDateDMY(comparison.prevStartDate)} –{" "}
                {formatDateDMY(comparison.prevEndDate)}
              </Badge>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
              <div className="rounded-lg border bg-slate-50/70 p-2.5 space-y-1">
                <div className="text-[11px] text-muted-foreground font-medium">Članarine</div>
                <div className="font-bold text-sm text-[#1B2B36]">
                  {Number(m.paymentsTotalAmount?.current || 0).toFixed(2)} €
                </div>
                <TrendBadge item={m.paymentsTotalAmount} unit=" €" />
              </div>

              <div className="rounded-lg border bg-slate-50/70 p-2.5 space-y-1">
                <div className="text-[11px] text-muted-foreground font-medium">Donacije</div>
                <div className="font-bold text-sm text-[#1B2B36]">
                  {Number(m.donationsTotalAmount?.current || 0).toFixed(2)} €
                </div>
                <TrendBadge item={m.donationsTotalAmount} unit=" €" />
              </div>

              <div className="rounded-lg border bg-slate-50/70 p-2.5 space-y-1">
                <div className="text-[11px] text-muted-foreground font-medium">Novi članovi</div>
                <div className="font-bold text-sm text-[#1B2B36]">
                  {m.newMembersCount?.current ?? 0}
                </div>
                <TrendBadge item={m.newMembersCount} />
              </div>

              <div className="rounded-lg border bg-slate-50/70 p-2.5 space-y-1">
                <div className="text-[11px] text-muted-foreground font-medium">Sjednice / Pred.</div>
                <div className="font-bold text-sm text-[#1B2B36]">
                  {m.meetingsCount?.current ?? 0} / {m.lecturesCount?.current ?? 0}
                </div>
                <TrendBadge
                  item={{
                    current:
                      (m.meetingsCount?.current ?? 0) + (m.lecturesCount?.current ?? 0),
                    previous:
                      (m.meetingsCount?.previous ?? 0) + (m.lecturesCount?.previous ?? 0),
                    delta: (m.meetingsCount?.delta ?? 0) + (m.lecturesCount?.delta ?? 0),
                    deltaPct:
                      (m.meetingsCount?.previous ?? 0) + (m.lecturesCount?.previous ?? 0) > 0
                        ? Math.round(
                            (((m.meetingsCount?.delta ?? 0) + (m.lecturesCount?.delta ?? 0)) /
                              ((m.meetingsCount?.previous ?? 0) + (m.lecturesCount?.previous ?? 0))) *
                              100
                          )
                        : (m.meetingsCount?.current ?? 0) + (m.lecturesCount?.current ?? 0) > 0
                        ? 100
                        : 0,
                  }}
                />
              </div>

              <div className="rounded-lg border bg-slate-50/70 p-2.5 space-y-1">
                <div className="text-[11px] text-muted-foreground font-medium">Upiti zaprimljeni</div>
                <div className="font-bold text-sm text-[#1B2B36]">
                  {m.inquiriesReceivedCount?.current ?? 0}
                </div>
                <TrendBadge item={m.inquiriesReceivedCount} />
              </div>

              <div className="rounded-lg border bg-slate-50/70 p-2.5 space-y-1">
                <div className="text-[11px] text-muted-foreground font-medium">Upiti zatvoreni</div>
                <div className="font-bold text-sm text-[#1B2B36]">
                  {m.inquiriesClosedCount?.current ?? 0}
                </div>
                <TrendBadge item={m.inquiriesClosedCount} />
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {hasMonthly && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 print:hidden">
          <Card className="border-slate-200 bg-white shadow-xs">
            <CardContent className="p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#1B2B36] mb-3">
                Mjesečni pregled prihoda (EUR)
              </div>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#475569" }} />
                    <YAxis tick={{ fontSize: 11, fill: "#475569" }} />
                    <Tooltip
                      formatter={(val: any, name: any) => [`${Number(val || 0).toFixed(2)} €`, name]}
                      contentStyle={{ fontSize: "12px", borderRadius: "8px" }}
                    />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                    <Bar
                      dataKey="paymentsAmount"
                      name="Članarine"
                      stackId="rev"
                      fill="#1B2B36"
                      radius={[0, 0, 0, 0]}
                    />
                    <Bar
                      dataKey="donationsAmount"
                      name="Donacije"
                      stackId="rev"
                      fill="#CEA369"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card className="border-slate-200 bg-white shadow-xs">
            <CardContent className="p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#1B2B36] mb-3">
                Mjesečni pregled rada (članovi, događanja i upiti)
              </div>
              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={monthlySeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#475569" }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#475569" }} />
                    <Tooltip contentStyle={{ fontSize: "12px", borderRadius: "8px" }} />
                    <Legend wrapperStyle={{ fontSize: "11px" }} />
                    <Bar dataKey="newMembers" name="Novi članovi" fill="#1E3A5F" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="eventsCount" name="Sjed./Pred." fill="#D97706" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="inquiriesReceived" name="Upiti zapr." fill="#6366F1" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="inquiriesClosed" name="Upiti zatv." fill="#059669" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
