"use client"

import React, { useEffect, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useParams } from "next/navigation"
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2, Plus, Trash2, Undo2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Textarea } from "@/components/ui/textarea"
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

const MiniPinPickerMap = dynamic(() => import("@/components/karta/mini-pin-picker-map"), {
  ssr: false,
})

interface EditableEntry {
  key: string
  id: number | null
  action: "UPDATE" | "ADD" | "DELETE"
  country: string
  place_name: string
  parish: string
  religions: string[]
  surnames_raw: string
  sources: string[]
  latitude: number | null
  longitude: number | null
}

export default function KartaIzmjenaTokenPage() {
  const params = useParams<{ token: string }>()
  const token = String(params?.token || "")

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [irCode, setIrCode] = useState("")
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [email, setEmail] = useState("")
  const [requestedEmailChange, setRequestedEmailChange] = useState("")
  const [phone, setPhone] = useState("")
  const [startYear, setStartYear] = useState(2020)
  const [sharePhoneAllowed, setSharePhoneAllowed] = useState(false)
  const [note, setNote] = useState("")
  const [entries, setEntries] = useState<EditableEntry[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [doneMsg, setDoneMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!token) return
    fetch(`/api/karta/self-edit/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (res) => {
        const d = await res.json()
        if (!res.ok) {
          setError(d?.error || "Poveznica nije valjana.")
          return
        }
        setIrCode(d.researcher.ir_code)
        setFirstName(d.researcher.first_name)
        setLastName(d.researcher.last_name)
        setEmail(d.researcher.email)
        setPhone(d.researcher.phone || "")
        setStartYear(d.researcher.start_year)
        setSharePhoneAllowed(Boolean(d.researcher.share_phone_allowed))
        setEntries(
          (d.entries || []).map((e: any) => ({
            key: `existing-${e.id}`,
            id: e.id,
            action: "UPDATE" as const,
            country: e.country || "",
            place_name: e.place_name || "",
            parish: e.parish || "",
            religions: Array.isArray(e.religions) ? e.religions : [],
            surnames_raw: e.surnames_raw || "",
            sources: Array.isArray(e.sources) ? e.sources : [],
            latitude: e.latitude ?? null,
            longitude: e.longitude ?? null,
          }))
        )
      })
      .catch(() => setError("Greška pri učitavanju poveznice."))
      .finally(() => setLoading(false))
  }, [token])

  const updateEntry = (key: string, patch: Partial<EditableEntry>) => {
    setEntries((prev) => prev.map((e) => (e.key === key ? { ...e, ...patch } : e)))
  }

  const toggleVal = (arr: string[], val: string) =>
    arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const invalidEntry = entries.find(
      (en) => en.action !== "DELETE" && !validateSinglePlaceName(en.place_name).valid
    )
    if (invalidEntry) {
      toast.error(SINGLE_PLACE_ERROR_MESSAGE)
      return
    }
    const normFirst = normalizePersonName(firstName)
    const normLast = normalizePersonName(lastName)
    setFirstName(normFirst)
    setLastName(normLast)
    setSubmitting(true)
    try {
      const res = await fetch(`/api/karta/self-edit/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          first_name: normFirst,
          last_name: normLast,
          requested_email_change: requestedEmailChange || null,
          phone: phone || null,
          start_year: Number(startYear),
          share_phone_allowed: sharePhoneAllowed,
          note: note || null,
          entries: entries.map(({ key: _k, ...rest }) => ({
            ...rest,
            country: cleanCountry(rest.country),
            place_name: rest.action === "DELETE" ? rest.place_name : normalizePlaceName(rest.place_name),
            parish: normalizeParishName(rest.parish),
            surnames_raw: normalizeSurnamesRaw(rest.surnames_raw),
          })),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data?.error || "Nije moguće spremiti izmjene.")
        return
      }
      setDoneMsg(data.message)
      toast.success("Zahtjev za izmjenu je poslan!")
    } catch {
      toast.error("Greška pri slanju izmjena.")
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
              Samoposlužna izmjena podataka
            </p>
            <h1 className="font-serif text-xl font-bold">{irCode || "Uređivanje upisa"}</h1>
          </div>
          <Link href="/karta">
            <Button variant="outline" className="rounded-full bg-white/10 text-white border-white/40">
              <ArrowLeft className="h-4 w-4 mr-1.5" />
              Karta
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 sm:px-6 py-8">
        {loading ? (
          <Card className="bg-white">
            <CardContent className="p-8 text-center text-sm text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin inline mr-2" />
              Provjera poveznice…
            </CardContent>
          </Card>
        ) : error ? (
          <Card className="bg-white border-red-300">
            <CardContent className="p-8 text-center space-y-3">
              <p className="font-semibold text-red-700">{error}</p>
              <Link href="/karta/izmjena">
                <Button className="rounded-full bg-[#1E3A5F] text-white">Zatraži novu poveznicu</Button>
              </Link>
            </CardContent>
          </Card>
        ) : doneMsg ? (
          <Card className="bg-white border-emerald-300 border-2">
            <CardContent className="p-8 text-center space-y-3">
              <CheckCircle2 className="h-12 w-12 text-emerald-700 mx-auto" />
              <h2 className="font-serif text-xl font-bold">Izmjene poslane na pregled</h2>
              <p className="text-sm text-muted-foreground">{doneMsg}</p>
              <Link href="/karta">
                <Button className="rounded-full bg-[#1E3A5F] text-white border border-[#D97706]">
                  Povratak na kartu
                </Button>
              </Link>
            </CardContent>
          </Card>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-5">
            <Card className="bg-white">
              <CardHeader className="pb-3 border-b border-border/60">
                <CardTitle className="font-serif text-base">Osnovni podaci ({irCode})</CardTitle>
              </CardHeader>
              <CardContent className="p-5 grid sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <Label>Ime</Label>
                  <Input
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    onBlur={() => setFirstName((v) => normalizePersonName(v))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Prezime</Label>
                  <Input
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    onBlur={() => setLastName((v) => normalizePersonName(v))}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Trenutni e-mail (zaključan)</Label>
                  <Input value={email} disabled className="bg-muted" />
                </div>
                <div className="space-y-1.5">
                  <Label>Zahtjev za promjenu e-maila (napomena adminu)</Label>
                  <Input
                    type="email"
                    value={requestedEmailChange}
                    onChange={(e) => setRequestedEmailChange(e.target.value)}
                    placeholder="nova.adresa@primjer.hr"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Telefon</Label>
                  <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Godina početka bavljenja rodoslovljem</Label>
                  <Input
                    type="number"
                    min={1940}
                    max={new Date().getFullYear()}
                    value={startYear}
                    onChange={(e) => setStartYear(Number(e.target.value))}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="flex items-center gap-2 text-xs">
                    <Checkbox
                      checked={sharePhoneAllowed}
                      onCheckedChange={(v) => setSharePhoneAllowed(Boolean(v))}
                    />
                    Dopusti dijeljenje telefona kad odobrim kontakt
                  </label>
                </div>
              </CardContent>
            </Card>

            <div className="flex items-center justify-between">
              <h2 className="font-serif text-lg font-bold">Mjesta istraživanja</h2>
              <Button
                type="button"
                variant="outline"
                className="rounded-full bg-white border-[#CEA369]"
                onClick={() =>
                  setEntries((prev) => [
                    ...prev,
                    {
                      key: `new-${Date.now()}`,
                      id: null,
                      action: "ADD",
                      country: "Hrvatska",
                      place_name: "",
                      parish: "",
                      religions: ["Rimokatolička"],
                      surnames_raw: "",
                      sources: [],
                      latitude: null,
                      longitude: null,
                    },
                  ])
                }
              >
                <Plus className="h-4 w-4 mr-1" />
                Dodaj novo mjesto
              </Button>
            </div>

            {entries.map((en) => {
              const isDeleted = en.action === "DELETE"
              const placeCheck = validateSinglePlaceName(en.place_name)
              return (
                <Card
                  key={en.key}
                  className={isDeleted ? "bg-red-50/60 border-red-300 opacity-75" : "bg-white"}
                >
                  <CardHeader className="py-2.5 px-4 flex flex-row items-center justify-between space-y-0 border-b border-border/60">
                    <span className="text-xs font-bold">
                      {en.action === "ADD"
                        ? "Novo mjesto"
                        : isDeleted
                          ? "Označeno za uklanjanje"
                          : `Postojeće mjesto (#${en.id})`}
                    </span>
                    {en.action === "ADD" ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 rounded-full border-red-200 text-red-700"
                        onClick={() => setEntries((prev) => prev.filter((x) => x.key !== en.key))}
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1" />
                        Ukloni
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 rounded-full text-xs"
                        onClick={() =>
                          updateEntry(en.key, { action: isDeleted ? "UPDATE" : "DELETE" })
                        }
                      >
                        {isDeleted ? (
                          <>
                            <Undo2 className="h-3.5 w-3.5 mr-1" />
                            Vrati
                          </>
                        ) : (
                          <>
                            <Trash2 className="h-3.5 w-3.5 mr-1 text-red-600" />
                            Označi za uklanjanje
                          </>
                        )}
                      </Button>
                    )}
                  </CardHeader>
                  {!isDeleted && (
                    <CardContent className="p-4 space-y-3">
                      <div className="grid sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <Label className="text-xs">Država *</Label>
                          <KartaCountrySelect
                            required
                            value={en.country}
                            onChange={(val) => updateEntry(en.key, { country: val })}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Mjesto *</Label>
                          <Input
                            required
                            value={en.place_name}
                            onChange={(e) => updateEntry(en.key, { place_name: e.target.value })}
                            onBlur={() => {
                              if (validateSinglePlaceName(en.place_name).valid) {
                                updateEntry(en.key, { place_name: normalizePlaceName(en.place_name) })
                              }
                            }}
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
                                className="h-6 rounded-full border-red-300 bg-white text-red-800 hover:bg-red-100 text-[11px] px-2.5"
                                onClick={() =>
                                  setEntries((prev) => [
                                    ...prev,
                                    {
                                      key: `new-${Date.now()}`,
                                      id: null,
                                      action: "ADD",
                                      country: "Hrvatska",
                                      place_name: "",
                                      parish: "",
                                      religions: ["Rimokatolička"],
                                      surnames_raw: "",
                                      sources: [],
                                      latitude: null,
                                      longitude: null,
                                    },
                                  ])
                                }
                              >
                                <Plus className="h-3 w-3 mr-1" />
                                Dodaj još jedno mjesto
                              </Button>
                            </div>
                          )}
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs">Župa</Label>
                          <Input
                            value={en.parish}
                            onChange={(e) => updateEntry(en.key, { parish: e.target.value })}
                            onBlur={() => updateEntry(en.key, { parish: normalizeParishName(en.parish) })}
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Prezimena</Label>
                        <Input
                          value={en.surnames_raw}
                          onChange={(e) => updateEntry(en.key, { surnames_raw: e.target.value })}
                          onBlur={() => updateEntry(en.key, { surnames_raw: normalizeSurnamesRaw(en.surnames_raw) })}
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {KARTA_RELIGION_OPTIONS.map((rel) => (
                          <label
                            key={rel}
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] cursor-pointer ${
                              en.religions.includes(rel)
                                ? "bg-[#1E3A5F] text-white border-[#CEA369]"
                                : "bg-[#FBF9F6]"
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="sr-only"
                              checked={en.religions.includes(rel)}
                              onChange={() =>
                                updateEntry(en.key, { religions: toggleVal(en.religions, rel) })
                              }
                            />
                            {rel}
                          </label>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {KARTA_SOURCE_OPTIONS.map((src) => (
                          <label
                            key={src}
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] cursor-pointer ${
                              en.sources.includes(src)
                                ? "bg-amber-100 text-[#7C2D12] border-[#D97706]"
                                : "bg-[#FBF9F6]"
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="sr-only"
                              checked={en.sources.includes(src)}
                              onChange={() =>
                                updateEntry(en.key, { sources: toggleVal(en.sources, src) })
                              }
                            />
                            {src}
                          </label>
                        ))}
                      </div>
                      <div className="pt-2 border-t border-border/60">
                        <Label className="block mb-2 text-xs">Točna lokacija na karti (automatski se pronalazi po mjestu — pin možete povući)</Label>
                        <MiniPinPickerMap
                          latitude={en.latitude}
                          longitude={en.longitude}
                          placeName={en.place_name}
                          country={en.country}
                          autoLocate={true}
                          placeInvalid={!placeCheck.valid}
                          onChange={(lat, lng) => updateEntry(en.key, { latitude: lat, longitude: lng })}
                          height={210}
                        />
                      </div>
                    </CardContent>
                  )}
                </Card>
              )
            })}

            <Card className="bg-white">
              <CardContent className="p-4 space-y-2">
                <Label>Napomena administratoru (opcionalno)</Label>
                <Textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  rows={2}
                  placeholder="Kratko pojašnjenje izmjena..."
                />
                <div className="flex justify-end pt-2">
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="min-h-10 rounded-full bg-[#1B2B36] text-[#F2EFE9] border-2 border-[#CEA369] px-6 font-bold"
                  >
                    {submitting && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    Pošalji izmjene na odobrenje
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
