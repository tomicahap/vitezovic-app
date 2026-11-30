"use client"

import * as React from "react"
import Link from "next/link"
import { Cake, Mail, Ban, Users } from "lucide-react"
import { cn, formatDateDMY, formatDateTimeDMY } from "@/lib/utils"
import {
  getBirthdayRelativeLabel,
  getBirthdayWindowRangeLabel,
  getMembersInBirthdayWindow,
} from "@/lib/birthdays"
import { useAuth } from "@/contexts/auth-context"
import { Member, useMembers } from "@/contexts/members-context"
import { getMemberActionPermissions, getUserAccessRights } from "@/lib/inquiry-permissions"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { CloseActionButton, ModalActionFooter } from "@/components/ui/action-bar"
import { BirthdayEmailDialog } from "@/components/birthday-email-dialog"

interface BirthdayIndicatorButtonProps {
  compact?: boolean
  className?: string
}

function getLocalDateKey(d: Date = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

export function BirthdayIndicatorButton({ compact = false, className }: BirthdayIndicatorButtonProps) {
  const { user } = useAuth()
  const { members } = useMembers()

  const [mounted, setMounted] = React.useState(false)
  const [todayKey, setTodayKey] = React.useState("")
  const [open, setOpen] = React.useState(false)
  const [selectedBirthdayMember, setSelectedBirthdayMember] = React.useState<Member | null>(null)

  React.useEffect(() => {
    setMounted(true)
    setTodayKey(getLocalDateKey())

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        const nextKey = getLocalDateKey()
        setTodayKey((prev) => (prev === nextKey ? prev : nextKey))
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [])

  const referenceDate = React.useMemo(() => {
    if (!todayKey) return new Date()
    const [y, m, d] = todayKey.split("-").map(Number)
    return new Date(y, (m || 1) - 1, d || 1)
  }, [todayKey])

  const birthdayMatches = React.useMemo(() => {
    if (!mounted || !user || user.role === "external") return []
    return getMembersInBirthdayWindow(members, 2, referenceDate)
  }, [mounted, user, members, referenceDate])

  const rangeLabel = React.useMemo(() => {
    if (!mounted) return ""
    return getBirthdayWindowRangeLabel(2, referenceDate)
  }, [mounted, referenceDate])

  if (!mounted || !user || user.role === "external" || birthdayMatches.length === 0) {
    return null
  }

  const ar = getUserAccessRights(user)
  const memberActions = getMemberActionPermissions(user)
  const canViewMembers =
    user.role === "admin" ||
    user.role === "moderator" ||
    Boolean(ar.members?.view || ar.members?.edit)
  const canSendBirthdayGreeting =
    user.role === "admin" ||
    user.role === "moderator" ||
    memberActions.rodjendanske_cestitke

  const hasTodayBirthday = birthdayMatches.some((b) => b.diffDays === 0)
  const todayCount = birthdayMatches.filter((b) => b.diffDays === 0).length
  const currentYear = referenceDate.getFullYear()

  const tooltipText = `Rođendani (±2 dana): ${birthdayMatches
    .slice(0, 4)
    .map((b) => `${b.name} (${getBirthdayRelativeLabel(b.diffDays)})`)
    .join(", ")}${birthdayMatches.length > 4 ? ` i još ${birthdayMatches.length - 4}` : ""} — kliknite za pregled`

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={tooltipText}
          aria-label={`Rođendani članova u okviru ±2 dana (${birthdayMatches.length})`}
          className={cn(
            "relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-pink-300/90 bg-pink-50/95 text-pink-700 hover:bg-pink-100 hover:border-pink-400 transition-all shadow-2xs shrink-0 cursor-pointer",
            hasTodayBirthday && "ring-2 ring-pink-400/40",
            className
          )}
        >
          <Cake className="h-4 w-4 text-pink-600" />
          <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-pink-600 text-white text-[9px] font-bold font-mono leading-none flex items-center justify-center ring-2 ring-background">
            {birthdayMatches.length}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={tooltipText}
          aria-label={`Rođendani članova u okviru ±2 dana (${birthdayMatches.length})`}
          className={cn(
            "inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full border border-pink-300/90 bg-pink-50/95 text-pink-800 hover:bg-pink-100 hover:border-pink-400 transition-all shadow-2xs shrink-0 cursor-pointer",
            hasTodayBirthday && "ring-2 ring-pink-400/35",
            className
          )}
        >
          <Cake className="h-4 w-4 text-pink-600 shrink-0" />
          <span className="text-[11px] font-bold font-mono leading-none">
            {birthdayMatches.length}
          </span>
        </button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl p-0 overflow-hidden gap-0">
          <DialogHeader className="border-b border-border bg-[#FBF9F6] px-6 py-4 text-left">
            <div className="flex items-center gap-3 pr-8">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-pink-200 bg-pink-100 text-pink-700">
                <Cake className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="font-serif text-xl font-bold text-[#1B2B36]">
                  Rođendani članova (±2 dana)
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  Razdoblje: <span className="font-mono font-semibold text-foreground">{rangeLabel}</span> • Ukupno slavljenika:{" "}
                  <strong className="text-foreground">{birthdayMatches.length}</strong>
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="max-h-[60vh] overflow-y-auto px-6 py-4 space-y-2.5 bg-background/40">
            {birthdayMatches.map((b) => {
              const sentThisYear = b.member.lastBirthdayEmailAt
                ? new Date(b.member.lastBirthdayEmailAt).getFullYear() === currentYear
                : false
              const initials =
                b.member.initials ||
                b.name
                  .split(" ")
                  .filter(Boolean)
                  .slice(0, 2)
                  .map((p) => p[0])
                  .join("")
                  .toUpperCase()

              return (
                <div
                  key={b.id}
                  className={cn(
                    "rounded-2xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors",
                    b.diffDays === 0
                      ? "border-pink-300 bg-pink-50/75 ring-1 ring-pink-200"
                      : "border-border bg-white"
                  )}
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={cn(
                        "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold",
                        b.diffDays === 0
                          ? "bg-pink-600 text-white"
                          : "bg-pink-100 text-pink-800"
                      )}
                    >
                      {initials || "Č"}
                    </div>

                    <div className="min-w-0 space-y-0.5">
                      {canViewMembers ? (
                        <Link
                          href={`/members/${b.id}`}
                          onClick={() => setOpen(false)}
                          className="font-semibold text-sm text-[#1B2B36] hover:underline block truncate"
                        >
                          {b.name}
                        </Link>
                      ) : (
                        <span className="font-semibold text-sm text-[#1B2B36] block truncate">
                          {b.name}
                        </span>
                      )}

                      <p className="text-xs text-muted-foreground">
                        Datum rođenja:{" "}
                        <span className="font-medium text-foreground">
                          {formatDateDMY(b.birthDate, b.dateLabel)}
                        </span>
                        {b.turningAge !== undefined && (
                          <span className="text-pink-800 font-medium">
                            {" "}• {b.turningAge}. rođendan
                          </span>
                        )}
                      </p>

                      {b.member.lastBirthdayEmailAt && (
                        <p className="text-[11px] font-medium text-emerald-700">
                          Čestitka poslana: {formatDateTimeDMY(b.member.lastBirthdayEmailAt)}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0 sm:justify-end">
                    <Badge
                      variant="outline"
                      className={cn(
                        "rounded-full text-[11px] px-2.5 py-0.5",
                        b.diffDays === 0
                          ? "border-pink-600 bg-pink-600 text-white font-bold"
                          : b.diffDays > 0
                          ? "border-amber-300/80 bg-amber-100 text-amber-900 font-semibold"
                          : "border-slate-300/80 bg-slate-100 text-slate-700 font-medium"
                      )}
                    >
                      {getBirthdayRelativeLabel(b.diffDays)} ({b.dateLabel})
                    </Badge>

                    {b.member.doNotContact ? (
                      <span
                        className="inline-flex items-center gap-1 rounded-full border border-red-300 bg-red-100 px-2.5 py-1 text-[10px] font-bold text-red-800 cursor-help"
                        title={`Na izričitu napomenu član je zatražio da ga se ne kontaktira${
                          b.member.doNotContactDate
                            ? ` (${formatDateDMY(b.member.doNotContactDate, b.member.doNotContactDate)})`
                            : ""
                        }`}
                      >
                        <Ban className="h-3 w-3 shrink-0" />
                        Ne kontaktirati
                      </span>
                    ) : canSendBirthdayGreeting && b.member.email ? (
                      <button
                        type="button"
                        onClick={() => setSelectedBirthdayMember(b.member)}
                        title={
                          b.member.lastBirthdayEmailAt
                            ? `Zadnja čestitka poslana: ${formatDateTimeDMY(b.member.lastBirthdayEmailAt)}`
                            : "Pregledaj predložak i pošalji rođendansku čestitku"
                        }
                        className={cn(
                          "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer",
                          sentThisYear
                            ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200 border border-emerald-300/60"
                            : "bg-pink-600 text-white hover:bg-pink-700 shadow-2xs"
                        )}
                      >
                        <Mail className="h-3 w-3 shrink-0" />
                        {sentThisYear ? "Čestitka poslana" : "Pošalji čestitku"}
                      </button>
                    ) : null}
                  </div>
                </div>
              )
            })}
          </div>

          <ModalActionFooter
            left={
              <span className="text-xs font-medium text-muted-foreground">
                {todayCount > 0 ? (
                  <>
                    Danas slavi: <strong className="text-pink-700">{todayCount}</strong>
                  </>
                ) : (
                  <>
                    Ukupno u prozoru ±2 dana: <strong className="text-foreground">{birthdayMatches.length}</strong>
                  </>
                )}
              </span>
            }
            right={
              <>
                {canViewMembers && (
                  <Link
                    href="/members?birthday=1"
                    onClick={() => setOpen(false)}
                    className="inline-flex items-center gap-1.5 rounded-full h-10 px-4 text-xs font-semibold border border-pink-300 bg-pink-50 text-pink-800 hover:bg-pink-100 transition-colors"
                  >
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    Prikaži u Članovima
                  </Link>
                )}
                <CloseActionButton label="Zatvori" onClick={() => setOpen(false)} />
              </>
            }
          />
        </DialogContent>
      </Dialog>

      <BirthdayEmailDialog
        member={selectedBirthdayMember}
        open={!!selectedBirthdayMember}
        onOpenChange={(o) => !o && setSelectedBirthdayMember(null)}
      />
    </>
  )
}
