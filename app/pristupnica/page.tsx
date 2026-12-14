"use client"

import React, { useEffect, useState } from "react"
import Link from "next/link"
import { BookOpen, CheckCircle2, CreditCard, FileText, Lock } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { MembershipApplicationForm } from "@/components/membership-application-form"

interface PublicPortalInfo {
  societyName: string
  logoUrl: string | null
}

export default function PristupnicaPage() {
  const [info, setInfo] = useState<PublicPortalInfo>({
    societyName: "Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”",
    logoUrl: null,
  })

  useEffect(() => {
    fetch("/api/knjiznica/public-stats", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) {
          setInfo({
            societyName:
              data.societyName ||
              "Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”",
            logoUrl: data.logoUrl || null,
          })
        }
      })
      .catch(() => {})
  }, [])

  return (
    <div className="min-h-screen bg-[#F2EFE9] text-[#1B2B36] flex flex-col">
      <header className="border-b border-[#E8E4DE] bg-[#FBF9F6]">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {info.logoUrl ? (
              <img
                src={info.logoUrl}
                alt="Grb HRD"
                className="h-11 w-11 rounded-full object-cover border border-[#CEA369]"
              />
            ) : (
              <div className="h-11 w-11 rounded-full bg-[#1B2B36] text-[#CEA369] flex items-center justify-center border border-[#CEA369]">
                <BookOpen className="h-5 w-5" />
              </div>
            )}
            <div>
              <h1 className="font-serif text-lg sm:text-xl font-bold text-[#1B2B36] leading-tight">
                Pristupnica za članstvo
              </h1>
              <p className="text-xs text-[#6B7280]">{info.societyName}</p>
            </div>
          </div>

          <Link href="/knjiznica">
            <Badge
              variant="outline"
              className="inline-flex items-center gap-1.5 border-[#CEA369]/70 bg-white hover:bg-amber-50 px-3 py-1 text-xs font-semibold text-[#1B2B36] cursor-pointer"
            >
              <Lock className="h-3.5 w-3.5 text-[#CEA369]" />
              Digitalna knjižnica
            </Badge>
          </Link>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-4xl px-4 sm:px-6 py-6 sm:py-10 space-y-6">
        <div className="text-center space-y-2">
          <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#1B2B36]">
            Učlanjenje u Hrvatsko rodoslovno društvo
          </h2>
          <p className="text-xs sm:text-sm text-[#6B7280] max-w-2xl mx-auto leading-relaxed">
            Ispunite mrežnu pristupnicu za upis u članstvo Društva. Odmah po slanju primit ćete e-poštu s pregledom podataka i svim uputama za uplatu članarine.
          </p>
        </div>

        {/* 3 koraka upisa */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-2xl border border-[#E8E4DE] bg-white p-4 flex items-start gap-3 shadow-2xs">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1B2B36] text-[#CEA369] font-mono text-xs font-bold">
              1
            </div>
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-[#1B2B36] flex items-center gap-1">
                <FileText className="h-3.5 w-3.5 text-[#CEA369]" />
                Ispunite pristupnicu
              </p>
              <p className="text-[11px] text-[#6B7280]">
                Upišite osobne podatke i prihvatite Statut Društva.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E8E4DE] bg-white p-4 flex items-start gap-3 shadow-2xs">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1B2B36] text-[#CEA369] font-mono text-xs font-bold">
              2
            </div>
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-[#1B2B36] flex items-center gap-1">
                <CreditCard className="h-3.5 w-3.5 text-[#CEA369]" />
                Primite upute za uplatu
              </p>
              <p className="text-[11px] text-[#6B7280]">
                Sustav Vam odmah šalje podatke, HUB-3 uplatnicu i 2D QR kod.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-[#E8E4DE] bg-white p-4 flex items-start gap-3 shadow-2xs">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1B2B36] text-[#CEA369] font-mono text-xs font-bold">
              3
            </div>
            <div className="space-y-0.5">
              <p className="text-xs font-bold text-[#1B2B36] flex items-center gap-1">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                Aktivacija članstva
              </p>
              <p className="text-[11px] text-[#6B7280]">
                Po evidenciji uplate administrator aktivira Vaše članstvo i knjižnicu.
              </p>
            </div>
          </div>
        </div>

        <MembershipApplicationForm mode="page" />
      </main>
    </div>
  )
}
