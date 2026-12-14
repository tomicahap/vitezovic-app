"use client"

import React, { useState } from "react"
import Link from "next/link"
import { toast } from "sonner"
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Mail,
  UserPlus,
} from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { DateOrYearInput } from "@/components/ui/date-or-year-input"
import {
  CloseActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"

export interface MembershipApplicationFormState {
  name: string
  maidenName: string
  email: string
  oib: string
  birthDate: string
  birthPlace: string
  birthCountry: string
  phone: string
  landlinePhone: string
  address: string
  occupation: string
  workExperience: string
  hobbiesSkills: string
  foreignLanguages: string
  researchAreas: string
  note: string
  statuteAccepted: boolean
}

export const EMPTY_MEMBERSHIP_APPLICATION_FORM: MembershipApplicationFormState = {
  name: "",
  maidenName: "",
  email: "",
  oib: "",
  birthDate: "",
  birthPlace: "",
  birthCountry: "Hrvatska",
  phone: "",
  landlinePhone: "",
  address: "",
  occupation: "",
  workExperience: "",
  hobbiesSkills: "",
  foreignLanguages: "",
  researchAreas: "",
  note: "",
  statuteAccepted: false,
}

export interface MembershipSubmitResult {
  memberId?: number
  membershipNumber?: string
  registryNumber?: string
  emailSent?: boolean
  emailWarning?: string | null
  hasMissingFields?: boolean
  message?: string
  submittedEmail?: string
  submittedName?: string
}

interface MembershipApplicationFormProps {
  mode: "page" | "modal"
  onCancel?: () => void
  onSuccess?: (result: MembershipSubmitResult) => void
}

export function MembershipApplicationForm({
  mode,
  onCancel,
  onSuccess,
}: MembershipApplicationFormProps) {
  const [form, setForm] = useState<MembershipApplicationFormState>(
    EMPTY_MEMBERSHIP_APPLICATION_FORM
  )
  const [error, setError] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [submittedResult, setSubmittedResult] =
    useState<MembershipSubmitResult | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")

    if (!form.name.trim() || !form.email.trim()) {
      setError("Ime i prezime te adresa e-pošte su obvezna polja.")
      return
    }
    if (!form.statuteAccepted) {
      setError(
        "Morate označiti da prihvaćate Statut, etički kodeks te prava i obveze člana Društva."
      )
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch("/api/knjiznica/apply-membership", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          source: mode === "page" ? "web_pristupnica" : "knjiznica",
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data?.error || "Slanje pristupnice nije uspjelo.")
        return
      }

      const resultPayload: MembershipSubmitResult = {
        ...data,
        submittedEmail: form.email.trim(),
        submittedName: form.name.trim(),
      }
      toast.success("Pristupnica je uspješno poslana!")
      setForm(EMPTY_MEMBERSHIP_APPLICATION_FORM)
      if (mode === "page") {
        setSubmittedResult(resultPayload)
      }
      onSuccess?.(resultPayload)
    } catch {
      setError("Mrežna pogreška pri slanju pristupnice. Pokušajte ponovno.")
    } finally {
      setSubmitting(false)
    }
  }

  if (mode === "page" && submittedResult) {
    return (
      <div className="rounded-3xl border-2 border-emerald-300 bg-white p-6 sm:p-8 shadow-md space-y-5">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700 border border-emerald-300">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#1B2B36]">
              Pristupnica je uspješno zaprimljena!
            </h2>
            <p className="text-sm text-[#1B2B36]/85 leading-relaxed">
              Poštovani/a <strong>{submittedResult.submittedName}</strong>, Vaši podaci za upis u Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” uspješno su evidentirani.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl border border-[#E8E4DE] bg-[#FBF9F6] p-4 text-xs sm:text-sm">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
              Dodijeljeni redni broj / matica
            </p>
            <p className="font-mono text-base font-bold text-[#1B2B36] mt-0.5">
              {submittedResult.registryNumber || submittedResult.membershipNumber || "—"}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280]">
              Adresa e-pošte za obavijesti
            </p>
            <p className="font-semibold text-[#1B2B36] mt-0.5 break-all">
              {submittedResult.submittedEmail}
            </p>
          </div>
        </div>

        <div className="rounded-2xl border border-[#CEA369]/60 bg-amber-50/70 p-4 space-y-2 text-xs sm:text-sm text-[#1B2B36]">
          <p className="font-bold flex items-center gap-2 text-[#7C2D12]">
            <Mail className="h-4 w-4 text-[#D97706]" />
            Što se dogodilo i što je sljedeće?
          </p>
          <ul className="list-disc pl-5 space-y-1 leading-relaxed">
            <li>
              Na Vašu adresu e-pošte poslan je sažetak svih upisanih podataka{submittedResult.hasMissingFields ? " zajedno s jednokratnom poveznicom za naknadnu dopunu praznih polja" : ""}.
            </li>
            <li>
              U istom e-mailu nalaze se kompletne upute za uplatu članarine (HUB-3 uplatnica i 2D m-banking barkod).
            </li>
            <li>
              Administrator Društva zaprimio je obavijest o Vašoj prijavi; nakon evidencije uplate članarine aktivirat će Vaše članstvo i poslati Vam pristupne podatke za Digitalnu knjižnicu.
            </li>
          </ul>
          {submittedResult.emailWarning && (
            <p className="text-xs font-semibold text-red-700 pt-1">
              Napomena sustava e-pošte: {submittedResult.emailWarning}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E8E4DE]">
          <a
            href="https://www.rodoslovlje.hr"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#1F77C5] hover:underline"
          >
            Povratak na www.rodoslovlje.hr <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/knjiznica"
              className="inline-flex items-center gap-1.5 rounded-full border-2 border-[#CEA369] bg-[#1B2B36] px-4 py-2 text-xs font-bold text-[#F2EFE9] hover:bg-[#1B2B36]/90"
            >
              <BookOpen className="h-3.5 w-3.5 text-[#CEA369]" />
              Otvori Digitalnu knjižnicu
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const formFields = (
    <>
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 flex items-start gap-2">
          <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="rounded-xl border border-[#CEA369]/50 bg-amber-50/60 px-4 py-2.5 text-xs text-[#1B2B36]">
        <strong>Automatsko numeriranje:</strong> Redni broj upisa i broj u matici automatski se nastavljaju na postojeći registar članova nakon predaje pristupnice. Prazna polja možete naknadno dopuniti putem jednokratne poveznice koju ćete dobiti e-poštom.
      </div>

      {/* Osobni podaci */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="app-name">Ime i prezime *</Label>
          <Input
            id="app-name"
            required
            value={form.name}
            onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            placeholder="npr. Ivan Horvat"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="app-maiden">Djevojačko prezime</Label>
          <Input
            id="app-maiden"
            value={form.maidenName}
            onChange={(e) => setForm((p) => ({ ...p, maidenName: e.target.value }))}
            placeholder="ako je primjenjivo"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="app-email">E-mail adresa *</Label>
          <Input
            id="app-email"
            type="email"
            required
            value={form.email}
            onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
            placeholder="ime.prezime@domena.hr"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="app-oib">OIB</Label>
          <Input
            id="app-oib"
            value={form.oib}
            onChange={(e) => setForm((p) => ({ ...p, oib: e.target.value }))}
            placeholder="11 znamenki"
          />
        </div>
        <div className="space-y-1.5">
          <DateOrYearInput
            id="app-birthDate"
            label="Datum rođenja (DD/MM/GGGG)"
            value={form.birthDate}
            onChange={(val) => setForm((p) => ({ ...p, birthDate: val }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="app-birthPlace">Mjesto rođenja</Label>
          <Input
            id="app-birthPlace"
            value={form.birthPlace}
            onChange={(e) => setForm((p) => ({ ...p, birthPlace: e.target.value }))}
            placeholder="npr. Zagreb"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="app-birthCountry">Država rođenja</Label>
          <Input
            id="app-birthCountry"
            value={form.birthCountry}
            onChange={(e) => setForm((p) => ({ ...p, birthCountry: e.target.value }))}
            placeholder="npr. Hrvatska"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="app-phone">Mobitel</Label>
          <Input
            id="app-phone"
            value={form.phone}
            onChange={(e) => setForm((p) => ({ ...p, phone: e.target.value }))}
            placeholder="+385 9x xxx xxxx"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="app-landline">Fiksni telefon</Label>
          <Input
            id="app-landline"
            value={form.landlinePhone}
            onChange={(e) => setForm((p) => ({ ...p, landlinePhone: e.target.value }))}
            placeholder="+385 1 xxx xxxx"
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="app-address">
            Adresa stanovanja (ulica, kućni broj, poštanski broj i grad)
          </Label>
          <Input
            id="app-address"
            value={form.address}
            onChange={(e) => setForm((p) => ({ ...p, address: e.target.value }))}
            placeholder="npr. Ilica 1, 10000 Zagreb"
          />
        </div>
      </div>

      {/* Stručni i rodoslovni podaci */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E8E4DE]">
        <div className="space-y-1.5">
          <Label htmlFor="app-occupation">Zanimanje / struka</Label>
          <Input
            id="app-occupation"
            value={form.occupation}
            onChange={(e) => setForm((p) => ({ ...p, occupation: e.target.value }))}
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="app-languages">Strani jezici</Label>
          <Input
            id="app-languages"
            value={form.foreignLanguages}
            onChange={(e) =>
              setForm((p) => ({ ...p, foreignLanguages: e.target.value }))
            }
            placeholder="npr. engleski, njemački, latinski"
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="app-workExp">Radno iskustvo</Label>
          <Textarea
            id="app-workExp"
            rows={2}
            value={form.workExperience}
            onChange={(e) =>
              setForm((p) => ({ ...p, workExperience: e.target.value }))
            }
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="app-hobbies">Hobiji, interesi i vještine</Label>
          <Textarea
            id="app-hobbies"
            rows={2}
            value={form.hobbiesSkills}
            onChange={(e) =>
              setForm((p) => ({ ...p, hobbiesSkills: e.target.value }))
            }
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="app-research">
            Istraživačka područja (prezimena i zemljopisni krajevi, odvojeno zarezom)
          </Label>
          <Input
            id="app-research"
            value={form.researchAreas}
            onChange={(e) =>
              setForm((p) => ({ ...p, researchAreas: e.target.value }))
            }
            placeholder="npr. Kovačević (Lika), Horvat (Međimurje)"
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="app-note">Dodatna napomena</Label>
          <Textarea
            id="app-note"
            rows={2}
            value={form.note}
            onChange={(e) => setForm((p) => ({ ...p, note: e.target.value }))}
          />
        </div>
      </div>

      {/* Obvezna suglasnost sa Statutom i etičkim kodeksom */}
      <div className="rounded-2xl border-2 border-[#1B2B36]/20 bg-[#FBF9F6] p-4 space-y-2">
        <div className="flex items-start gap-3">
          <Checkbox
            id="app-statute"
            checked={form.statuteAccepted}
            onCheckedChange={(checked) =>
              setForm((p) => ({ ...p, statuteAccepted: Boolean(checked) }))
            }
            className="mt-0.5 border-[#1B2B36]"
          />
          <Label
            htmlFor="app-statute"
            className="text-xs sm:text-sm font-semibold text-[#1B2B36] leading-relaxed cursor-pointer"
          >
            Prihvaćam Statut, etički kodeks te prava i obveze člana Hrvatskog rodoslovnog društva &quot;Pavao Ritter Vitezović&quot;.
          </Label>
        </div>
        <p className="pl-7 text-[11px] text-[#6B7280] leading-relaxed">
          Dokumente (Statut, etički kodeks te prava i obveze člana) možete pronaći i pročitati na službenim mrežnim stranicama Društva:{" "}
          <a
            href="https://www.rodoslovlje.hr"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-[#1F77C5] underline inline-flex items-center gap-0.5"
          >
            www.rodoslovlje.hr
            <ExternalLink className="h-3 w-3" />
          </a>
          .
        </p>
      </div>
    </>
  )

  if (mode === "modal") {
    return (
      <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">{formFields}</div>
        <ModalActionFooter
          right={
            <>
              <CloseActionButton
                label="Odustani"
                onClick={() => onCancel?.()}
              />
              <SaveActionButton
                type="submit"
                label="Pošalji pristupnicu"
                loading={submitting}
                loadingLabel="Slanje pristupnice…"
              />
            </>
          }
        />
      </form>
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-3xl border border-[#E8E4DE] bg-white shadow-lg overflow-hidden"
    >
      <div className="h-1.5 bg-gradient-to-r from-[#1B2B36] via-[#CEA369] to-[#1B2B36]" />
      <div className="p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-2.5 pb-3 border-b border-[#E8E4DE]">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1B2B36] text-[#CEA369]">
            <UserPlus className="h-4 w-4" />
          </div>
          <div>
            <h2 className="font-serif text-lg sm:text-xl font-bold text-[#1B2B36]">
              Obrazac pristupnice za članstvo
            </h2>
            <p className="text-xs text-[#6B7280]">
              Polja označena zvjezdicom (*) su obvezna.
            </p>
          </div>
        </div>
        {formFields}
      </div>
      <div className="bg-[#FBF9F6] border-t-2 border-[#E8E4DE] px-6 py-4 flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/knjiznica"
          className="text-xs font-semibold text-[#1E3A5F] hover:underline"
        >
          ← Natrag na Digitalnu knjižnicu
        </Link>
        <SaveActionButton
          type="submit"
          label="Pošalji pristupnicu"
          loading={submitting}
          loadingLabel="Slanje pristupnice…"
        />
      </div>
    </form>
  )
}
