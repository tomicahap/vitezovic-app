"use client"

import React, { useEffect, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2, Plus, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { SaveActionButton } from "@/components/ui/action-bar"
import { KARTA_RELIGION_OPTIONS, KARTA_SOURCE_OPTIONS } from "@/lib/karta/normalize"

const MiniPinPickerMap = dynamic(() => import("./mini-pin-picker-map"), { ssr: false })

interface DraftEntry {
  key: string
  country: string
  place_name: string
  parish: string
  religions: string[]
  surnames_raw: string
  sources: string[]
  latitude: number | null
  longitude: number | null
  status: "ACTIVE" | "NEEDS_REVIEW" | "HIDDEN"
}

function emptyEntry(): DraftEntry {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    country: "Hrvatska",
    place_name: "",
    parish: "",
    religions: ["Rimokatolička"],
    surnames_raw: "",
    sources: [],
    latitude: null,
    longitude: null,
    status: "ACTIVE",
  }
}

export function AdminKartaSingleEntry() {
  const [mode, setMode] = useState<"new" | "existing">("new")
  const [searchQ, setSearchQ] = useState("")
  const [researchers, setResearchers] = useState<any[]>([])
  const [selectedRes, setSelectedRes] = useState<any | null>(null)

  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [startYear, setStartYear] = useState(String(new Date().getFullYear()))
  const [sharePhoneAllowed, setSharePhoneAllowed] = useState(true)
  const [adminNote, setAdminNote] = useState("")
  const [sendEmail, setSendEmail] = useState(false)
  const [entries, setEntries] = useState<DraftEntry[]>([emptyEntry()])
  const [dupWarning, setDupWarning] = useState<{ emailDup: any[]; entryDup: any[] }>({ emailDup: [], entryDup: [] })
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (mode !== "existing") return
    const t = setTimeout(async () => {
      const res = await fetch(`/api/admin/karta/researchers?q=${encodeURIComponent(searchQ)}`)
      if (res.ok) setResearchers((await res.json()).researchers || [])
    }, 200)
    return () => clearTimeout(t)
  }, [mode, searchQ])

  useEffect(() => {
    const first = entries[0]
    const sp = new URLSearchParams()
    if (mode === "new" && email.includes("@")) sp.set("email", email)
    if (mode === "existing" && selectedRes?.ir_code) sp.set("ir", selectedRes.ir_code)
    if (first?.place_name) sp.set("place", first.place_name)
    if (first?.parish) sp.set("parish", first.parish)
    if (!sp.toString()) {
      setDupWarning({ emailDup: [], entryDup: [] })
      return
    }
    const t = setTimeout(async () => {
      const res = await fetch(`/api/admin/karta/single-entry?${sp}`)
      if (res.ok) setDupWarning(await res.json())
    }, 350)
    return () => clearTimeout(t)
  }, [mode, email, selectedRes, entries])

  const updateEntry = (key: string, patch: Partial<DraftEntry>) => {
    setEntries((prev) => prev.map((e) => (e.key === key ? { ...e, ...patch } : e)))
  }

  const toggleVal = (arr: string[], val: string) =>
    arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSaving(true)
    try {
      const res = await fetch("/api/admin/karta/single-entry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode,
          researcher_id: selectedRes?.id,
          first_name: firstName,
          last_name: lastName,
          email,
          phone,
          start_year: Number(startYear),
          share_phone_allowed: sharePhoneAllowed,
          admin_note: adminNote,
          send_email: sendEmail,
          entries: entries.map(({ key: _k, ...rest }) => rest),
        }),
      })
      const d = await res.json()
      if (!res.ok) {
        toast.error(d?.error || "Spremanje nije uspjelo.")
        return
      }
      toast.success(`Spremljeno! ${d.irCode} (${d.insertedEntries} upisa, batch #${d.batchId}).`)
      setFirstName("")
      setLastName("")
      setEmail("")
      setPhone("")
      setAdminNote("")
      setEntries([emptyEntry()])
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h1 className="font-serif text-2xl font-bold text-[#1B2B36]">Ručni unos — jedan po jedan</h1>
          <p className="text-sm text-muted-foreground">Dodajte novog istraživača (atomska IR- oznaka) ili nova mjesta postojećem istraživaču.</p>
        </div>
        <Link href="/admin/karta">
          <Button variant="outline" className="rounded-full bg-white">
            <ArrowLeft className="h-4 w-4 mr-1.5" />
            Natrag na administraciju
          </Button>
        </Link>
      </div>

      <div className="inline-flex rounded-full bg-[#ECE9E3] p-1 border border-[#1E3A5F]/15">
        <button
          type="button"
          onClick={() => setMode("new")}
          className={`px-4 py-1.5 rounded-full text-xs font-bold ${mode === "new" ? "bg-[#1E3A5F] text-white border border-[#CEA369]" : "text-[#1E3A5F]"}`}
        >
          Novi istraživač (dodjeljuje IR-)
        </button>
        <button
          type="button"
          onClick={() => setMode("existing")}
          className={`px-4 py-1.5 rounded-full text-xs font-bold ${mode === "existing" ? "bg-[#1E3A5F] text-white border border-[#CEA369]" : "text-[#1E3A5F]"}`}
        >
          Postojeći istraživač
        </button>
      </div>

      {(dupWarning.emailDup.length > 0 || dupWarning.entryDup.length > 0) && (
        <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-xs text-amber-950 flex items-start gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-700" />
          <div className="space-y-1">
            <p className="font-bold">Upozorenje na mogući duplikat:</p>
            {dupWarning.emailDup.map((m) => (
              <div key={m.id}>Isti e-mail: <strong>{m.ir_code}</strong> ({m.first_name} {m.last_name})</div>
            ))}
            {dupWarning.entryDup.map((m) => (
              <div key={m.id}>Isti par IR+Mjesto+Župa: <strong>{m.ir_code}</strong> — {m.place_name} {m.parish || ""}</div>
            ))}
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <Card className="bg-white">
          <CardHeader className="pb-3 border-b border-border/60">
            <CardTitle className="font-serif text-base">
              {mode === "new" ? "Podaci novog istraživača" : "Odaberi postojećeg istraživača"}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-5 space-y-4">
            {mode === "existing" ? (
              <div className="space-y-3">
                <Input
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Pretraži po IR- oznaci, imenu ili e-mailu..."
                />
                {selectedRes && (
                  <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs flex items-center justify-between">
                    <span>
                      Odabrano: <strong className="font-mono">{selectedRes.ir_code}</strong> — {selectedRes.first_name} {selectedRes.last_name} ({selectedRes.email}) • {selectedRes.entry_count} upisa
                    </span>
                    <Button type="button" size="sm" variant="outline" onClick={() => setSelectedRes(null)}>Promijeni</Button>
                  </div>
                )}
                {!selectedRes && (
                  <div className="max-h-56 overflow-y-auto border border-border rounded-lg divide-y">
                    {researchers.slice(0, 25).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setSelectedRes(r)}
                        className="w-full text-left px-3 py-2 hover:bg-[#FBF9F6] text-xs flex justify-between"
                      >
                        <span><strong className="font-mono text-[#1E3A5F]">{r.ir_code}</strong> — {r.first_name} {r.last_name}</span>
                        <span className="text-muted-foreground">{r.email} ({r.entry_count})</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-1"><Label>Ime *</Label><Input required value={firstName} onChange={(e) => setFirstName(e.target.value)} /></div>
                <div className="space-y-1"><Label>Prezime *</Label><Input required value={lastName} onChange={(e) => setLastName(e.target.value)} /></div>
                <div className="space-y-1"><Label>E-mail *</Label><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
                <div className="space-y-1"><Label>Telefon</Label><Input value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
                <div className="space-y-1"><Label>Godina početka *</Label><Input type="number" min={1940} max={new Date().getFullYear()} value={startYear} onChange={(e) => setStartYear(e.target.value)} /></div>
                <div className="space-y-1"><Label>Interna napomena</Label><Input value={adminNote} onChange={(e) => setAdminNote(e.target.value)} /></div>
                <div className="sm:col-span-2">
                  <label className="flex items-center gap-2 text-xs">
                    <Checkbox checked={sharePhoneAllowed} onCheckedChange={(v) => setSharePhoneAllowed(Boolean(v))} />
                    Dopušta dijeljenje telefona pri odobrenju kontakta
                  </label>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        <div className="flex items-center justify-between">
          <h2 className="font-serif text-lg font-bold">Mjesta istraživanja</h2>
          <Button type="button" variant="outline" className="rounded-full bg-white border-[#CEA369]" onClick={() => setEntries((p) => [...p, emptyEntry()])}>
            <Plus className="h-4 w-4 mr-1" />
            Dodaj još jedno mjesto
          </Button>
        </div>

        {entries.map((en, i) => (
          <Card key={en.key} className="bg-white">
            <CardHeader className="py-2.5 px-5 bg-[#FBF9F6] border-b border-border/60 flex flex-row items-center justify-between space-y-0">
              <span className="text-xs font-bold">Mjesto #{i + 1}</span>
              {entries.length > 1 && (
                <Button type="button" size="sm" variant="outline" className="h-7 rounded-full border-red-200 text-red-700" onClick={() => setEntries((p) => p.filter((x) => x.key !== en.key))}>
                  <Trash2 className="h-3.5 w-3.5 mr-1" /> Ukloni
                </Button>
              )}
            </CardHeader>
            <CardContent className="p-5 space-y-4">
              <div className="grid sm:grid-cols-4 gap-3">
                <div className="space-y-1"><Label className="text-xs">Država *</Label><Input required value={en.country} onChange={(e) => updateEntry(en.key, { country: e.target.value })} /></div>
                <div className="space-y-1"><Label className="text-xs">Mjesto *</Label><Input required value={en.place_name} onChange={(e) => updateEntry(en.key, { place_name: e.target.value })} /></div>
                <div className="space-y-1"><Label className="text-xs">Župa</Label><Input value={en.parish} onChange={(e) => updateEntry(en.key, { parish: e.target.value })} /></div>
                <div className="space-y-1">
                  <Label className="text-xs">Status</Label>
                  <select value={en.status} onChange={(e) => updateEntry(en.key, { status: e.target.value as any })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs">
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
                    <option value="HIDDEN">HIDDEN</option>
                  </select>
                </div>
              </div>
              <div className="space-y-1"><Label className="text-xs">Prezimena</Label><Input value={en.surnames_raw} onChange={(e) => updateEntry(en.key, { surnames_raw: e.target.value })} /></div>
              <div className="flex flex-wrap gap-1.5">
                {KARTA_RELIGION_OPTIONS.map((rel) => (
                  <label key={rel} className={`rounded-full border px-2.5 py-0.5 text-[11px] cursor-pointer ${en.religions.includes(rel) ? "bg-[#1E3A5F] text-white border-[#CEA369]" : "bg-[#FBF9F6]"}`}>
                    <input type="checkbox" className="sr-only" checked={en.religions.includes(rel)} onChange={() => updateEntry(en.key, { religions: toggleVal(en.religions, rel) })} />
                    {rel}
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {KARTA_SOURCE_OPTIONS.map((src) => (
                  <label key={src} className={`rounded-full border px-2.5 py-0.5 text-[11px] cursor-pointer ${en.sources.includes(src) ? "bg-amber-100 text-[#7C2D12] border-[#D97706]" : "bg-[#FBF9F6]"}`}>
                    <input type="checkbox" className="sr-only" checked={en.sources.includes(src)} onChange={() => updateEntry(en.key, { sources: toggleVal(en.sources, src) })} />
                    {src}
                  </label>
                ))}
              </div>
              <MiniPinPickerMap
                latitude={en.latitude}
                longitude={en.longitude}
                searchQuery={`${en.place_name}, ${en.country}`}
                onChange={(lat, lng) => updateEntry(en.key, { latitude: lat, longitude: lng })}
              />
            </CardContent>
          </Card>
        ))}

        <div className="flex flex-wrap items-center justify-between gap-3 bg-[#FBF9F6] border-2 border-border rounded-2xl p-4">
          <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            <Checkbox checked={sendEmail} onCheckedChange={(v) => setSendEmail(Boolean(v))} />
            Pošalji istraživaču e-mail potvrdu s IR oznakom
          </label>
          <SaveActionButton type="submit" label="Spremi upis" loading={saving} disabled={mode === "existing" && !selectedRes} />
        </div>
      </form>
    </div>
  )
}
