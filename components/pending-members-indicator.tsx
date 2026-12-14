"use client"

import * as React from "react"
import Link from "next/link"
import { toast } from "sonner"
import { CheckCircle2, Loader2, UserCheck, UserPlus, Users } from "lucide-react"
import { cn, formatDateDMY } from "@/lib/utils"
import { useAuth } from "@/contexts/auth-context"
import { useMembers } from "@/contexts/members-context"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CloseActionButton, ModalActionFooter } from "@/components/ui/action-bar"

interface PendingMembersIndicatorProps {
  compact?: boolean
  className?: string
}

export function PendingMembersIndicator({
  compact = false,
  className,
}: PendingMembersIndicatorProps) {
  const { user } = useAuth()
  const { members, reloadMembers } = useMembers()

  const [mounted, setMounted] = React.useState(false)
  const [open, setOpen] = React.useState(false)
  const [approvingId, setApprovingId] = React.useState<number | null>(null)

  React.useEffect(() => {
    setMounted(true)
  }, [])

  const pendingMembers = React.useMemo(() => {
    if (!mounted || !user || user.role !== "admin") return []
    return members
      .filter((m) => m.membershipApplicationStatus === "pending_payment")
      .sort((a, b) => Number(b.id) - Number(a.id))
  }, [mounted, user, members])

  if (!mounted || !user || user.role !== "admin" || pendingMembers.length === 0) {
    return null
  }

  const handleApprove = async (memberId: number, memberName: string) => {
    setApprovingId(memberId)
    try {
      const res = await fetch("/api/admin/members/approve-membership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data?.error || "Odobrenje članstva nije uspjelo.")
        return
      }
      toast.success(
        data?.message ||
          `Članstvo je aktivirano za ${memberName} i poslana je obavijest e-poštom.`
      )
      await reloadMembers()
    } catch {
      toast.error("Mrežna pogreška pri odobravanju članstva.")
    } finally {
      setApprovingId(null)
    }
  }

  const tooltipText = `Nove prijave za članstvo (${pendingMembers.length}): ${pendingMembers
    .slice(0, 4)
    .map((m) => m.name)
    .join(", ")}${pendingMembers.length > 4 ? ` i još ${pendingMembers.length - 4}` : ""}`

  return (
    <>
      {compact ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={tooltipText}
          aria-label={`Nove prijave za članstvo (${pendingMembers.length})`}
          className={cn(
            "relative inline-flex h-8 w-8 items-center justify-center rounded-full border border-amber-400 bg-amber-100 text-amber-900 hover:bg-amber-200 transition-all shadow-2xs ring-2 ring-amber-400/40 shrink-0 cursor-pointer",
            className
          )}
        >
          <UserPlus className="h-4 w-4 text-amber-800" />
          <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-red-600 text-white text-[9px] font-bold font-mono leading-none flex items-center justify-center ring-2 ring-background animate-pulse">
            {pendingMembers.length}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={tooltipText}
          aria-label={`Nove prijave za članstvo (${pendingMembers.length})`}
          className={cn(
            "inline-flex items-center gap-1.5 h-8 px-3 rounded-full border-2 border-amber-400 bg-amber-100 text-amber-950 hover:bg-amber-200 transition-all shadow-xs ring-2 ring-amber-400/25 shrink-0 cursor-pointer",
            className
          )}
        >
          <UserPlus className="h-3.5 w-3.5 text-amber-800 shrink-0" />
          <span className="text-[11px] font-bold leading-none whitespace-nowrap">
            Nove prijave: {pendingMembers.length}
          </span>
        </button>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl p-0 overflow-hidden gap-0">
          <DialogHeader className="border-b border-border bg-[#FBF9F6] px-6 py-4 text-left">
            <div className="flex items-center gap-3 pr-8">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-amber-300 bg-amber-100 text-amber-800">
                <UserCheck className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="font-serif text-xl font-bold text-[#1B2B36]">
                  Nove prijave za članstvo na čekanju ({pendingMembers.length})
                </DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                  Kandidati su podnijeli pristupnicu i dobili upute za uplatu članarine. Po evidenciji uplate odobrite pristup i aktivirajte članstvo.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="max-h-[60vh] overflow-y-auto px-6 py-4 space-y-2.5 bg-background/40">
            {pendingMembers.map((m) => {
              const paymentsCount = Array.isArray(m.payments) ? m.payments.length : 0
              return (
                <div
                  key={m.id}
                  className="rounded-2xl border border-amber-200 bg-white p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        href={`/members/${m.id}`}
                        onClick={() => setOpen(false)}
                        className="font-serif text-sm font-bold text-[#1B2B36] hover:underline truncate"
                      >
                        {m.name}
                      </Link>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        Br. {m.registryNumber || m.membershipNumber || "—"}
                      </Badge>
                      <Badge
                        className={
                          paymentsCount > 0
                            ? "bg-emerald-100 text-emerald-900 border border-emerald-300 text-[10px]"
                            : "bg-amber-100 text-amber-900 border border-amber-300 text-[10px]"
                        }
                      >
                        {paymentsCount > 0
                          ? `Uplata evidentirana (${paymentsCount})`
                          : "Čeka uplatu"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {m.email}
                      {m.phone ? ` • ${m.phone}` : ""}
                      {m.joinDate ? ` • Prijava: ${formatDateDMY(m.joinDate)}` : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Link
                      href={`/members/${m.id}`}
                      onClick={() => setOpen(false)}
                      className="inline-flex items-center rounded-full border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#1B2B36] hover:bg-slate-50"
                    >
                      Karton člana
                    </Link>
                    <Button
                      type="button"
                      size="sm"
                      disabled={approvingId === m.id}
                      onClick={() => handleApprove(m.id, m.name)}
                      className="h-8 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold gap-1.5"
                    >
                      {approvingId === m.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      )}
                      Odobri članstvo
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>

          <ModalActionFooter
            right={
              <>
                <Link
                  href="/members?status=pending"
                  onClick={() => setOpen(false)}
                  className="inline-flex items-center gap-1.5 rounded-full h-10 px-4 text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 transition-colors"
                >
                  <Users className="h-3.5 w-3.5 shrink-0" />
                  Prikaži u Članovima
                </Link>
                <CloseActionButton label="Zatvori" onClick={() => setOpen(false)} />
              </>
            }
          />
        </DialogContent>
      </Dialog>
    </>
  )
}
