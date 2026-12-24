"use client"

import React, { useEffect, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2, MapPin, Plus, ShieldCheck, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import {
  KARTA_RELIGION_OPTIONS,
  KARTA_SOURCE_OPTIONS,
  SINGLE_PLACE_ERROR_MESSAGE,
  cleanCountry,
  normalizeParishName,
  normalizePersonName,
  normalizePlaceName,
  normalizeSurnamesRaw,
  validateSinglePlaceName,
} from "@/lib/karta/normalize"
import { KartaCountrySelect } from "@/components/karta/karta-country-select"
import { TurnstileWidget } from "@/components/karta/turnstile-widget"

const MiniPinPickerMap = dynamic(() => import("@/components/karta/mini-pin-picker-map"), {
  ssr: false,
})

interface EntryDraft {
  id: string
  country: string
  place_name: string
  parish: string
  religions: string[]
  surnames_raw: string
  sources: string[]
  latitude: number | null
  longitude: number | null
}

function makeEmptyEntry(): EntryDraft {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    country: "Hrvatska",
    place_name: "",
    parish: "",
    religions: ["Rimokatolička"],
    surnames_raw: "",
    sources: [],
    latitude: null,
    longitude: null,
  }
}

export default function KartaPrijavaPage() {
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [startYear, setStartYear] = useState<string>(String(new Date().getFullYear()))
  const [sharePhoneAllowed, setSharePhoneAllowed] = useState(false)
  const [gdprConsent, setGdprConsent] = useState(false)
  const [entries, setEntries] = useState<EntryDraft[]>([makeEmptyEntry()])
  const [hpField, setHpField] = useState("")
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submittedMessage, setSubmittedMessage] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/karta/public")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.turnstileSiteKey) setTurnstileSiteKey(d.turnstileSiteKey)
      })
      .catch(() => {})
  }, [])

  const updateEntry = (id: string, patch: Partial<EntryDraft>) => {
    setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...patch } : e)))
  }

  const toggleInArray = (arr: string[], val: string) =>
    arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!gdprConsent) {
      toast.error("Morate potvrditi GDPR privolu za obradu osobnih podataka.")
      return
    }
    const invalidIdx = entries.findIndex((en) => !validateSinglePlaceName(en.place_name).valid)
    if (invalidIdx !== -1) {
      toast.error(`Mjesto #${invalidIdx + 1}: ${SINGLE_PLACE_ERROR_MESSAGE}`)
      return
    }
    const normFirst = normalizePersonName(firstName)
    const normLast = normalizePersonName(lastName)
    setFirstName(normFirst)
    setLastName(normLast)
    setSubmitting(true)
    try {
      const res = await fetch("/api/karta/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          first_name: normFirst,
          last_name: normLast,
          email,
          phone: phone || null,
          start_year: Number(startYear),
          share_phone_allowed: phone.trim() ? sharePhoneAllowed : false,
          gdpr_consent: gdprConsent,
          entries: entries.map((en) => ({
            country: cleanCountry(en.country),
            place_name: normalizePlaceName(en.place_name),
            parish: normalizeParishName(en.parish) || null,
            religions: en.religions,
            surnames_raw: normalizeSurnamesRaw(en.surnames_raw) || null,
            sources: en.sources,
            latitude: en.latitude,
            longitude: en.longitude,
          })),
          hp_field: hpField,
          turnstileToken,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data?.error || "Provjerite unesena polja.")
        return
      }
      setSubmittedMessage(data.message)
      toast.success("Prijava je uspješno poslana!")
    } catch {
      toast.error("Greška pri slanju prijave.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#F2EFE9] text-[#1B2B36]">
      <header className="bg-[#1B2B36] text-white border-b-4 border-[#CEA369]">
        <div className="mx-auto max-w-4xl px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-[11px] uppercase tracking-widest text-[#F3D19C] font-semibold">
              Karta rodoslovnih istraživanja
            </p>
            <h1 className="font-serif text-xl sm:text-2xl font-bold">Prijava novog istraživanja</h1>
          </div>
          <Link href="/karta">
            <Button variant="outline" className="rounded-full bg-white/10 text-white border-white/40 hover:bg-white/20">
              <ArrowLeft className="h-4 w-4 mr-1.5" />
              Natrag na kartu
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 sm:px-6 py-8">
        {submittedMessage ? (
          <Card className="border-2 border-emerald-300 bg-white shadow-md">
            <CardContent className="p-8 text-center space-y-4">
              <CheckCircle2 className="h-12 w-12 text-emerald-700 mx-auto" />
              <h2 className="font-serif text-2xl font-bold text-[#1B2B36]">Prijava zaprimljena!</h2>
              <p className="text-sm text-muted-foreground max-w-xl mx-auto">{submittedMessage}</p>
              <Link href="/karta">
                <Button className="rounded-full bg-[#1E3A5F] text-white border border-[#D97706] mt-2">
                  Povratak na Kartu istraživanja
                </Button>
              </Link>
            </CardContent>
          </Card>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            <input
              type="text"
              name="hp_field"
              value={hpField}
              onChange={(e) => setHpField(e.target.value)}
              tabIndex={-1}
              autoComplete="off"
              className="hidden"
              aria-hidden="true"
            />

            <Card className="bg-white border-border shadow-sm">
              <CardHeader className="pb-3 border-b border-border/60">
                <CardTitle className="font-serif text-lg">1. Osobni podaci (ostaju strogo privatni)</CardTitle>
              </CardHeader>
              <CardContent className="p-5 grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label htmlFor="p-fname">Ime *</Label>
                  <Input
                    id="p-fname"
                    required
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    onBlur={() => setFirstName((v) => normalizePersonName(v))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="p-lname">Prezime *</Label>
                  <Input
                    id="p-lname"
                    required
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    onBlur={() => setLastName((v) => normalizePersonName(v))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="p-email">E-mail adresa *</Label>
                  <Input id="p-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="p-phone">Broj telefona (opcionalno)</Label>
                  <Input id="p-phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="091 234 5678" />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="p-year">Od kada se bavite rodoslovljem? (godina) *</Label>
                  <Input
                    id="p-year"
                    type="number"
                    min={1940}
                    max={new Date().getFullYear()}
                    required
                    value={startYear}
                    onChange={(e) => setStartYear(e.target.value)}
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-2 text-xs text-[#1B2B36] cursor-pointer">
                    <Checkbox
                      checked={sharePhoneAllowed}
                      onCheckedChange={(v) => setSharePhoneAllowed(Boolean(v))}
                      disabled={!phone.trim()}
                    />
                    <span>U slučaju mog odobrenja kontakta dopusti dijeljenje i telefona (inače samo e-mail)</span>
                  </label>
                </div>
              </CardContent>
            </Card>

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-serif text-lg font-bold text-[#1B2B36]">2. Mjesta rodoslovnih istraživanja</h2>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setEntries((prev) => [...prev, makeEmptyEntry()])}
                  className="rounded-full bg-white border-[#CEA369] text-[#1B2B36] font-semibold"
                >
                  <Plus className="h-4 w-4 mr-1.5" />
                  Dodaj još jedno mjesto
                </Button>
              </div>

              {entries.map((en, idx) => {
                const placeCheck = validateSinglePlaceName(en.place_name)
                return (
                <Card key={en.id} className="bg-white border-border shadow-sm">
                  <CardHeader className="py-3 px-5 bg-[#FBF9F6] border-b border-border/60 flex flex-row items-center justify-between space-y-0">
                    <CardTitle className="text-sm font-bold flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-[#0288D1]" />
                      Mjesto #{idx + 1}
                    </CardTitle>
                    {entries.length > 1 && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setEntries((prev) => prev.filter((x) => x.id !== en.id))}
                        className="h-7 rounded-full border-red-200 text-red-700 hover:bg-red-50 text-xs"
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1" />
                        Ukloni
                      </Button>
                    )}
                  </CardHeader>
                  <CardContent className="p-5 space-y-4">
                    <div className="grid sm:grid-cols-3 gap-3">
                      <div className="space-y-1.5">
                        <Label>Država *</Label>
                        <KartaCountrySelect
                          required
                          value={en.country}
                          onChange={(val) => updateEntry(en.id, { country: val })}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label>Mjesto *</Label>
                        <Input
                          required
                          value={en.place_name}
                          onChange={(e) => updateEntry(en.id, { place_name: e.target.value })}
                          onBlur={() => {
                            if (validateSinglePlaceName(en.place_name).valid) {
                              updateEntry(en.id, { place_name: normalizePlaceName(en.place_name) })
                            }
                          }}
                          placeholder="npr. Samobor"
                          className={!placeCheck.valid ? "border-red-500 focus-visible:ring-red-500" : undefined}
                        />
                        {placeCheck.valid ? (
                          <p className="text-[11px] text-muted-foreground">Unesite samo jedno mjesto po unosu.</p>
                        ) : (
                          <div className="rounded-lg border border-red-300 bg-red-50 p-2 text-[11px] text-red-800 space-y-1.5">
                            <div className="flex items-start gap-1.5">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-red-600" />
                              <span>{placeCheck.error}</span>
                            </div>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => setEntries((prev) => [...prev, makeEmptyEntry()])}
                              className="h-6 rounded-full border-red-300 bg-white text-red-800 hover:bg-red-100 text-[11px] px-2.5"
                            >
                              <Plus className="h-3 w-3 mr-1" />
                              Dodaj još jedno mjesto
                            </Button>
                          </div>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <Label>Župa (opcionalno)</Label>
                        <Input
                          value={en.parish}
                          onChange={(e) => updateEntry(en.id, { parish: e.target.value })}
                          onBlur={() => updateEntry(en.id, { parish: normalizeParishName(en.parish) })}
                          placeholder="npr. Sv. Anastazije"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Vjera * (možete odabrati više)</Label>
                      <div className="flex flex-wrap gap-2">
                        {KARTA_RELIGION_OPTIONS.map((rel) => (
                          <label
                            key={rel}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs cursor-pointer transition-colors ${
                              en.religions.includes(rel)
                                ? "bg-[#1E3A5F] text-white border-[#CEA369]"
                                : "bg-[#FBF9F6] text-[#1B2B36] border-border"
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="sr-only"
                              checked={en.religions.includes(rel)}
                              onChange={() =>
                                updateEntry(en.id, { religions: toggleInArray(en.religions, rel) })
                              }
                            />
                            {rel}
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <Label>Prezimena (odvojena zarezom)</Label>
                      <Input
                        value={en.surnames_raw}
                        onChange={(e) => updateEntry(en.id, { surnames_raw: e.target.value })}
                        onBlur={() => updateEntry(en.id, { surnames_raw: normalizeSurnamesRaw(en.surnames_raw) })}
                        placeholder="npr. Horvat, Kovač, Šikić"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label>Izvori podataka (opcionalno)</Label>
                      <div className="flex flex-wrap gap-2">
                        {KARTA_SOURCE_OPTIONS.map((src) => (
                          <label
                            key={src}
                            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs cursor-pointer transition-colors ${
                              en.sources.includes(src)
                                ? "bg-amber-100 text-[#7C2D12] border-[#D97706] font-semibold"
                                : "bg-[#FBF9F6] text-[#1B2B36] border-border"
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="sr-only"
                              checked={en.sources.includes(src)}
                              onChange={() =>
                                updateEntry(en.id, { sources: toggleInArray(en.sources, src) })
                              }
                            />
                            {src}
                          </label>
                        ))}
                      </div>
                    </div>

                    <div className="pt-2 border-t border-border/60">
                      <Label className="block mb-2">Točna lokacija na karti (automatski se pronalazi po mjestu — pin možete povući)</Label>
                      <MiniPinPickerMap
                        latitude={en.latitude}
                        longitude={en.longitude}
                        placeName={en.place_name}
                        country={en.country}
                        autoLocate={true}
                        placeInvalid={!placeCheck.valid}
                        onChange={(lat, lng) => updateEntry(en.id, { latitude: lat, longitude: lng })}
                      />
                    </div>
                  </CardContent>
                </Card>
                )
              })}
            </div>

            <Card className="bg-[#FEFCE8] border-2 border-[#D97706]/50">
              <CardContent className="p-5 space-y-3">
                <div className="flex items-start gap-2.5 text-xs text-[#7C2D12]">
                  <ShieldCheck className="h-5 w-5 shrink-0 text-[#D97706]" />
                  <div>
                    <p className="font-bold">Zaštita osobnih podataka (GDPR)</p>
                    <p className="mt-1">
                      Vaše ime, prezime, e-mail i telefon čuvaju se isključivo u evidenciji HRD „Pavao Ritter Vitezović” i <strong>nikad se ne objavljuju javno na karti</strong>. Na karti se prikazuje samo dodijeljena oznaka (<code>IR-xxxx</code>) te podaci o istraživanjima.
                    </p>
                  </div>
                </div>

                <label className="flex items-start gap-2.5 text-xs font-semibold text-[#1B2B36] cursor-pointer">
                  <Checkbox
                    checked={gdprConsent}
                    onCheckedChange={(v) => setGdprConsent(Boolean(v))}
                    className="mt-0.5"
                  />
                  <span>
                    Pristajem da HRD „Pavao Ritter Vitezović” obrađuje moje osobne podatke u svrhu vođenja Karte rodoslovnih istraživanja i posredovanja upita za kontakt uz moje prethodno odobrenje. *
                  </span>
                </label>

                <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} />

                <div className="flex justify-end pt-2">
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="min-h-11 rounded-full bg-[#1B2B36] hover:bg-[#14222B] text-[#F2EFE9] border-2 border-[#CEA369] px-7 font-bold shadow-md"
                  >
                    {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    Pošalji prijavu na odobrenje
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>
        )}
      </main>
    </div>
  )
}
