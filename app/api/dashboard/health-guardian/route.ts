import { NextRequest, NextResponse } from "next/server";
import { getVerifiedSession } from "@/lib/session-auth";
import { DatabaseService, getAppDb } from "@/lib/database";
import { MemberService, isAdminRecord } from "@/src/services/member-service";
import { findDuplicateMemberIds } from "@/lib/member-duplicates";
import { getMemberDateIssues } from "@/lib/date-validation";
import {
  DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS,
  getMemberPaymentReminderState,
} from "@/lib/member-payment-reminders";
import { isMandateActive } from "@/lib/utils";
import { getGeminiQuotaGuard } from "@/lib/mailcrawl/usage";

export const dynamic = "force-dynamic";

const memberService = new MemberService();

function parseInquiryDays(dateStr?: string | null): number {
  if (!dateStr) return 0;
  const dt = new Date(dateStr);
  if (Number.isNaN(dt.getTime())) return 0;
  return Math.max(0, Math.floor((Date.now() - dt.getTime()) / (1000 * 60 * 60 * 24)));
}

export async function GET(request: NextRequest) {
  try {
    const session = getVerifiedSession(request);
    if (!session) {
      return NextResponse.json({ error: "Potrebna je prijava." }, { status: 401 });
    }

    if ((session.role || "").trim().toLowerCase() === "external") {
      return NextResponse.json({ restricted: true });
    }

    const opQuota = getGeminiQuotaGuard("operational");
    const bulkQuota = getGeminiQuotaGuard("bulk");

    const rawSettings = DatabaseService.getSettings() || {};
    const cooldownDays = Number(
      rawSettings.paymentReminderCooldownDays ?? DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS
    );

    const allMembers = (await memberService.getAllMembers()).filter((m: any) => !isAdminRecord(m));
    const duplicateMembersCount = findDuplicateMemberIds(allMembers).size;

    const now = new Date();
    const in60Days = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);

    let invalidDatesCount = 0;
    let missingOibCount = 0;
    let missingEmailCount = 0;
    let expiringMandatesCount = 0;
    let secondReminderReadyCount = 0;
    const expiringMandateNames: string[] = [];

    for (const m of allMembers) {
      if (getMemberDateIssues(m).length > 0) {
        invalidDatesCount++;
      }

      const isActiveMember = !m.deceased && !m.expelled && m.status === "active";
      if (isActiveMember) {
        if (!String(m.oib || "").trim()) missingOibCount++;
        if (!String(m.email || "").includes("@")) missingEmailCount++;
      }

      if (!m.deceased && !m.expelled && Array.isArray(m.functions)) {
        const hasExpiring = m.functions.some((f: any) => {
          if (!f || typeof f !== "object" || !f.toYear) return false;
          const activeNow = isMandateActive(f.toYear, now);
          const activeSoon = isMandateActive(f.toYear, in60Days);
          return activeNow && !activeSoon;
        });
        if (hasExpiring) {
          expiringMandatesCount++;
          if (expiringMandateNames.length < 3) {
            expiringMandateNames.push(String(m.name || ""));
          }
        }
      }

      const remState = getMemberPaymentReminderState(m, cooldownDays, now.getTime());
      if (remState.isReadyForSecond) {
        secondReminderReadyCount++;
      }
    }

    let stalledInquiriesCount = 0;
    try {
      const appDb = getAppDb();
      const openRows = appDb
        .prepare(
          `SELECT id, updated_at, inquiry_date, created_at
           FROM research_inquiries
           WHERE lower(COALESCE(status, '')) NOT IN ('completed', 'zavrseno', 'closed')`
        )
        .all() as Array<{ id: number; updated_at?: string; inquiry_date?: string; created_at?: string }>;

      for (const r of openRows) {
        const days = parseInquiryDays(r.updated_at || r.inquiry_date || r.created_at);
        if (days > 30) stalledInquiriesCount++;
      }
    } catch {}

    return NextResponse.json(
      {
        restricted: false,
        checkedAt: new Date().toISOString(),
        health: {
          duplicateMembersCount,
          invalidDatesCount,
          missingOibCount,
          missingEmailCount,
          expiringMandatesCount,
          expiringMandateNames,
          stalledInquiriesCount,
          secondReminderReadyCount,
          cooldownDays,
        },
        quota: {
          usedToday: opQuota.usedToday,
          dailyLimit: opQuota.dailyLimit,
          reservedForOperational: opQuota.reservedForOperational,
          bulkCap: bulkQuota.bulkCap,
          remainingTotal: opQuota.remainingTotal,
          remainingBulk: bulkQuota.remainingBulk,
          remainingOperational: opQuota.remainingForPriority,
        },
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error: any) {
    console.error("[Health Guardian] Greška:", error);
    return NextResponse.json(
      { error: error?.message || "Greška pri provjeri kvalitete baze." },
      { status: 500 }
    );
  }
}
