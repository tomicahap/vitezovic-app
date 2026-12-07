"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useAuth } from "@/contexts/auth-context";
import {
  canAccessFinancesModule,
  getInquiryPermissions,
  getUserAccessRights,
} from "@/lib/inquiry-permissions";
import { Badge } from "@/components/ui/badge";
import {
  ShieldCheck,
  AlertTriangle,
  Sparkles,
  CopyCheck,
  CalendarX2,
  Hourglass,
  Euro,
  Users,
  RefreshCw,
} from "lucide-react";

interface HealthGuardianPayload {
  restricted?: boolean;
  health?: {
    duplicateMembersCount: number;
    invalidDatesCount: number;
    missingOibCount: number;
    missingEmailCount: number;
    expiringMandatesCount: number;
    expiringMandateNames: string[];
    stalledInquiriesCount: number;
    secondReminderReadyCount: number;
    cooldownDays: number;
  };
  quota?: {
    usedToday: number;
    dailyLimit: number;
    reservedForOperational: number;
    bulkCap: number;
    remainingTotal: number;
    remainingBulk: number;
    remainingOperational: number;
  };
}

export function DashboardHealthGuardian() {
  const { user } = useAuth();
  const [data, setData] = useState<HealthGuardianPayload | null>(null);
  const [loading, setLoading] = useState(false);

  async function load() {
    if (!user || (user.role as string) === "external") return;
    setLoading(true);
    try {
      const res = await fetch(`/api/dashboard/health-guardian?_t=${Date.now()}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const json = await res.json();
        if (!json?.restricted) {
          setData(json);
        }
      }
    } catch {
      // tiho ignoriraj privremenu grešku
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!user || (user.role as string) === "external") return;
    load();
  }, [user?.id, user?.role]);

  if (!user || (user.role as string) === "external" || !data?.health || !data?.quota) {
    return null;
  }

  const isAdmin = user.role === "admin";
  const isMod = user.role === "moderator";
  const ar = getUserAccessRights(user);
  const canViewMembers = isAdmin || isMod || Boolean(ar.members?.view || ar.members?.edit);
  const canViewFunctions = isAdmin || isMod || Boolean(ar.functions?.view === true || ar.functions?.edit === true);
  const canViewResearch = isAdmin || isMod || getInquiryPermissions(user).canViewAny;
  const canViewFinances = canAccessFinancesModule(user);

  if (!canViewMembers && !canViewFunctions && !canViewResearch && !canViewFinances && !isAdmin) {
    return null;
  }

  const h = data.health;
  const q = data.quota;
  const pct = Math.min(100, Math.round((q.usedToday / Math.max(1, q.dailyLimit)) * 100));
  const bulkReached = q.remainingBulk <= 0;

  const totalAlerts =
    (canViewMembers ? h.duplicateMembersCount + h.invalidDatesCount : 0) +
    (canViewResearch ? h.stalledInquiriesCount : 0) +
    (canViewFunctions ? h.expiringMandatesCount : 0);

  return (
    <div className="rounded-2xl border border-[#CEA369]/50 bg-[#FBF9F6] p-4 shadow-2xs space-y-3">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="h-8 w-8 rounded-xl bg-[#1B2B36] text-[#CEA369] flex items-center justify-center shrink-0">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-serif text-sm font-bold text-[#1B2B36]">
                {isAdmin ? "Čuvar kvalitete baze i AI operativna kvota" : "Brzi operativni pregled dopuštenih modula"}
              </h3>
              {totalAlerts === 0 ? (
                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300 text-[10px]">
                  Uredno
                </Badge>
              ) : (
                <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-[10px]">
                  {totalAlerts} stavki za provjeru
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {isAdmin
                ? `Automatska lokalna provjera baze (0 AI kredita) i nadzor dnevne besplatne kvote od ${q.dailyLimit} upita.`
                : "Pregled pokazatelja isključivo za module za koje imate odobren pristup."}
            </p>
          </div>
        </div>

        {/* Mjerač Gemini kvote — samo za Administratora */}
        {isAdmin && (
          <div className="flex items-center gap-3 rounded-xl border border-border bg-white px-3 py-2 shrink-0">
            <Sparkles className={`h-4 w-4 shrink-0 ${bulkReached ? "text-amber-600" : "text-[#D97706]"}`} />
            <div className="min-w-[190px] space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium">
                <span className="text-[#1B2B36]">Gemini AI danas: {q.usedToday} / {q.dailyLimit}</span>
                <span className="text-[10px] text-muted-foreground">
                  Rezerva: {q.reservedForOperational}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                <div
                  className={`h-full transition-all ${
                    bulkReached ? "bg-amber-600" : "bg-[#CEA369]"
                  }`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-[10px] text-muted-foreground">
                <span>Kampanje: {q.remainingBulk} preostalo</span>
                <span>Operativa: {q.remainingOperational}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={load}
              disabled={loading}
              title="Osvježi pokazatelje"
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>
        )}
      </div>

      {/* Brze značke / upozorenja — strogo po dozvolama */}
      <div className="flex flex-wrap gap-2">
        {canViewMembers && (
          <>
            <Link
              href="/members"
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                h.duplicateMembersCount > 0
                  ? "border-red-300 bg-red-50 text-red-800 hover:bg-red-100"
                  : "border-border bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <CopyCheck className="h-3.5 w-3.5" />
              Duplikati članova: <strong>{h.duplicateMembersCount}</strong>
            </Link>

            <Link
              href="/members"
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                h.invalidDatesCount > 0
                  ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                  : "border-border bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              <CalendarX2 className="h-3.5 w-3.5" />
              Krivi datumi: <strong>{h.invalidDatesCount}</strong>
            </Link>

            <Link
              href="/members"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
            >
              <Users className="h-3.5 w-3.5 text-slate-500" />
              Aktivni bez OIB-a: <strong>{h.missingOibCount}</strong> • bez e-maila: <strong>{h.missingEmailCount}</strong>
            </Link>
          </>
        )}

        {canViewFunctions && h.expiringMandatesCount > 0 && (
          <Link
            href="/members?tab=organization"
            className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-900 hover:bg-amber-100 transition-colors"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Mandati istječu (&lt;60 d.): <strong>{h.expiringMandatesCount}</strong>
          </Link>
        )}

        {canViewResearch && (
          <Link
            href="/research"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              h.stalledInquiriesCount > 0
                ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                : "border-border bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Hourglass className="h-3.5 w-3.5" />
            Istraživanja u zastoju (&gt;30 d.): <strong>{h.stalledInquiriesCount}</strong>
          </Link>
        )}

        {canViewFinances && (
          <Link
            href="/finances?tab=reminders&filter=ready_second"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
              h.secondReminderReadyCount > 0
                ? "border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-100"
                : "border-border bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <Euro className="h-3.5 w-3.5" />
            Spremni za 2. podsjetnik (&ge;{h.cooldownDays} d.): <strong>{h.secondReminderReadyCount}</strong>
          </Link>
        )}
      </div>
    </div>
  );
}
