"use client"

import React, { useEffect, useRef, useState } from "react"
import Link from "next/link"
import {
  BookOpen,
  CheckCircle2,
  ExternalLink,
  FileArchive,
  FileUp,
  GitBranch,
  GitFork,
  Info,
  Link2,
  Loader2,
  Map as MapIcon,
  Send,
  ShieldCheck,
  Users,
  X,
} from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { TurnstileWidget } from "@/components/karta/turnstile-widget"
import { getOrCreateAnalyticsSessionId } from "@/lib/analytics/client"

const EXTERNAL_INDEX_URL = "https://indeks.rodoslovlje.hr/"
const EXTERNAL_GUIDE_URL = "https://indeks.rodoslovlje.hr/guide"

const SOFTWARE_SUGGESTIONS = [
  "MyHeritage",
  "Ancestry",
  "Gramps",
  "Family Tree Maker",
  "Heredis",
  "GenoPro",
  "RootsMagic",
  "Ahnenblatt",
  "Webtrees / TNG",
  "Ostalo",
]

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 B"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

interface SubmissionReceipt {
  id: number
  mailSent: boolean
  attachedInMail: boolean
  confirmationSent: boolean
  originalFilename: string | null
}

export function PublicIndeksClient() {
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [city, setCity] = useState("")
  const [software, setSoftware] = useState("")
  const [note, setNote] = useState("")
  const [fileLink, setFileLink] = useState("")
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const [gdprConsent, setGdprConsent] = useState(false)
  const [hpField, setHpField] = useState("")
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [maxFileSizeMB, setMaxFileSizeMB] = useState(25)
  const [emailAttachMaxMB, setEmailAttachMaxMB] = useState(15)
  const [submitting, setSubmitting] = useState(false)
  const [receipt, setReceipt] = useState<SubmissionReceipt | null>(null)

  useEffect(() => {
    fetch("/api/indeks/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return
        if (d.turnstileSiteKey) setTurnstileSiteKey(d.turnstileSiteKey)
        if (Number(d.maxFileSizeMB) > 0) setMaxFileSizeMB(Number(d.maxFileSizeMB))
        if (Number(d.emailAttachMaxMB) > 0) setEmailAttachMaxMB(Number(d.emailAttachMaxMB))
      })
      .catch(() => {})
  }, [])

  const applySelectedFile = (file: File | null | undefined) => {
    if (!file) return
    const maxBytes = maxFileSizeMB * 1024 * 1024
    if (file.size > maxBytes) {
      toast.error(
        `Datoteka je veća od ${maxFileSizeMB} MB. Za veće arhive koristite polje „Poveznica za preuzimanje”.`
      )
      return
    }
    setSelectedFile(file)
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setIsDragging(false)
    const dropped = e.dataTransfer.files?.[0]
    applySelectedFile(dropped)
  }

  const handleReset = () => {
    setSelectedFile(null)
    setFileLink("")
    setNote("")
    setReceipt(null)
    setTurnstileToken(null)
    if (fileInputRef.current) fileInputRef.current.value = ""
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (firstName.trim().length < 2 || lastName.trim().length < 2) {
      toast.error("Molimo unesite ime i prezime.")
      return
    }
    if (!email.trim() || !email.includes("@")) {
      toast.error("Molimo unesite valjanu e-mail adresu.")
      return
    }
    if (!selectedFile && !fileLink.trim()) {
      toast.error("Priložite GEDCOM/ZIP/rodoslovnu datoteku ili upišite poveznicu za preuzimanje.")
      return
    }
    if (!gdprConsent) {
      toast.error("Molimo potvrdite privolu za slanje datoteke i kontakt podataka društvu.")
      return
    }

    setSubmitting(true)
    try {
      const fd = new FormData()
      fd.append("first_name", firstName.trim())
      fd.append("last_name", lastName.trim())
      fd.append("email", email.trim())
      fd.append("phone", phone.trim())
      fd.append("city", city.trim())
      fd.append("software", software.trim())
      fd.append("note", note.trim())
      fd.append("file_link", fileLink.trim())
      fd.append("gdpr_consent", gdprConsent ? "1" : "0")
      fd.append("website", hpField)
      if (turnstileToken) fd.append("turnstile_token", turnstileToken)
      try {
        fd.append("session_id", getOrCreateAnalyticsSessionId())
      } catch {}
      if (selectedFile) {
        fd.append("file", selectedFile)
      }

      const res = await fetch("/api/indeks/submit", {
        method: "POST",
        body: fd,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(data.error || "Slanje nije uspjelo. Pokušajte ponovno.")
        return
      }

      setReceipt({
        id: Number(data.id || 0),
        mailSent: Boolean(data.mailSent),
        attachedInMail: Boolean(data.attachedInMail),
        confirmationSent: Boolean(data.confirmationSent),
        originalFilename: data.originalFilename || null,
      })
      toast.success("Vaša prijava i datoteka uspješno su zaprimljene!")
      window.scrollTo({ top: 0, behavior: "smooth" })
    } catch {
      toast.error("Došlo je do mrežne pogreške. Provjerite vezu i pokušajte ponovno.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#F2EFE9] text-[#1B2B36]">
      {/* Institucionalno zaglavlje */}
      <header className="bg-[#1B2B36] text-[#F2EFE9] border-b-4 border-[#CEA369] shadow-md">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs uppercase tracking-[0.18em] text-[#CEA369] font-semibold">
                <GitFork className="h-4 w-4" />
                <span>Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”</span>
              </div>
              <h1 className="font-serif text-2xl sm:text-4xl font-bold leading-tight text-white">
                Hrvatski rodoslovni indeks
              </h1>
              <p className="text-sm sm:text-base text-[#F2EFE9]/85 max-w-2xl">
                Upoznajte centraliziranu rodoslovnu bazu i dostavite svoju GEDCOM, ZIP ili drugu
                rodoslovnu datoteku za uvrštavanje u indeks.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <a
                href={EXTERNAL_INDEX_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-full bg-[#CEA369] hover:bg-[#b98d52] text-[#1B2B36] font-bold text-sm px-5 py-2.5 shadow-sm transition-colors"
              >
                Otvori indeks.rodoslovlje.hr
                <ExternalLink className="h-4 w-4" />
              </a>
              <Link
                href="/karta"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold px-4 py-2.5 transition-colors"
              >
                <MapIcon className="h-3.5 w-3.5" />
                Javna karta istraživanja
              </Link>
              <Link
                href="/treelab"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/30 bg-white/10 hover:bg-white/20 text-white text-xs font-semibold px-4 py-2.5 transition-colors"
              >
                <GitBranch className="h-3.5 w-3.5" />
                TreeLab
              </Link>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6">
        {/* Potvrda nakon uspješnog slanja */}
        {receipt && (
          <Card className="border-2 border-emerald-500/50 bg-emerald-50/90 shadow-md rounded-2xl">
            <CardContent className="p-6 space-y-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-7 w-7 text-emerald-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="font-serif text-xl font-bold text-emerald-950">
                    Hvala Vam! Prijava #{receipt.id} uspješno je zaprimljena.
                  </h2>
                  <p className="text-sm text-emerald-900">
                    {receipt.originalFilename
                      ? `Datoteka „${receipt.originalFilename}” zaprimljena je i spremljena u evidenciju društva.`
                      : "Vaša poveznica za preuzimanje zaprimljena je i spremljena u evidenciju društva."}
                    {receipt.mailSent
                      ? receipt.attachedInMail
                        ? " Obavijest s priloženom datotekom poslana je voditeljima projekta."
                        : " Obavijest je poslana voditeljima projekta uz pristup datoteci u evidenciji."
                      : " Prijava je sigurno evidentirana u sustavu (e-mail obavijest će biti naknadno proslijeđena iz administracije)."}
                  </p>
                  {receipt.confirmationSent && (
                    <p className="text-xs text-emerald-800">
                      Potvrdu primitka poslali smo i na Vašu e-mail adresu (<strong>{email}</strong>).
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2.5 pt-2">
                <a
                  href={EXTERNAL_INDEX_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-full bg-[#1B2B36] text-[#F2EFE9] border-2 border-[#CEA369] px-5 py-2 text-sm font-bold"
                >
                  Posjeti indeks.rodoslovlje.hr
                  <ExternalLink className="h-4 w-4" />
                </a>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleReset}
                  className="rounded-full border-2 border-slate-300 bg-white text-slate-800 font-semibold"
                >
                  Pošalji još jednu datoteku
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Objašnjenje projekta */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <Card className="bg-white border border-[#E8E4DE] rounded-2xl shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2 text-[#7C2D12] mb-1">
                <Users className="h-5 w-5" />
                <span className="text-xs font-bold uppercase tracking-wider">O projektu</span>
              </div>
              <CardTitle className="font-serif text-xl text-[#1B2B36]">
                Što je Hrvatski rodoslovni indeks?
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-[#1F2937] space-y-3 leading-relaxed">
              <p>
                <strong>Hrvatski rodoslovni indeks</strong> centralizirana je arhivska zbirka podataka
                o osobama i obiteljima koju Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”
                razvija u suradnji sa <strong>Slovenskim rodoslovnim društvom</strong>.
              </p>
              <p>
                Cilj indeksa je olakšati istraživanje obiteljskih korijena, pretraživanje osoba,
                obitelji i izvora te otkrivanje podudaranja s radovima drugih rodoslovaca.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <a
                  href={EXTERNAL_INDEX_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1E3A5F] hover:text-[#7C2D12] underline underline-offset-4"
                >
                  Pretraživač indeksa (indeks.rodoslovlje.hr)
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <span className="text-slate-300">•</span>
                <a
                  href={EXTERNAL_GUIDE_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1E3A5F] hover:text-[#7C2D12] underline underline-offset-4"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Upute za korištenje
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </CardContent>
          </Card>

          <Card className="bg-white border border-[#E8E4DE] rounded-2xl shadow-sm">
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2 text-[#7C2D12] mb-1">
                <FileArchive className="h-5 w-5" />
                <span className="text-xs font-bold uppercase tracking-wider">GEDCOM &amp; datoteke</span>
              </div>
              <CardTitle className="font-serif text-xl text-[#1B2B36]">
                Kako poslati svoju datoteku?
              </CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-[#1F2937] space-y-3 leading-relaxed">
              <p>
                <strong>GEDCOM</strong> (<code>.ged</code> / <code>.gedcom</code>) standardni je
                format za razmjenu obiteljskih stabala između rodoslovnih programa (MyHeritage,
                Ancestry, Gramps, Family Tree Maker, Heredis, GenoPro i dr.).
              </p>
              <p>
                Putem obrasca ispod možete poslati <strong>GEDCOM, ZIP, RAR, 7z</strong> ili drugu
                rodoslovnu datoteku do <strong>{maxFileSizeMB} MB</strong> (ili upisati poveznicu za
                preuzimanje ako je datoteka veća). Preporučujemo da prije izvoza isključite osjetljive
                podatke o živim osobama.
              </p>
              <div className="rounded-xl bg-[#FEFCE8] border-l-4 border-[#D97706] p-3 text-xs text-[#7C2D12] flex items-start gap-2">
                <Info className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" />
                <span>
                  <strong>Važna napomena:</strong> Ovaj obrazac služi isključivo za sigurnu dostavu
                  datoteke Hrvatskom rodoslovnom društvu. Sustav <strong>Rodoslovac</strong> ne
                  čita i ne obrađuje dalje sadržaj poslane datoteke.
                </span>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Forma za slanje GEDCOM / ZIP / ostalih datoteka */}
        {!receipt && (
          <Card className="bg-white border-2 border-[#E8E4DE] rounded-3xl shadow-md overflow-hidden">
            <CardHeader className="bg-[#1E3A5F] text-white border-b-2 border-[#D97706] px-6 py-5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <CardTitle className="font-serif text-2xl font-bold text-white flex items-center gap-2.5">
                    <FileUp className="h-6 w-6 text-[#CEA369]" />
                    Dostava datoteke za Rodoslovni indeks
                  </CardTitle>
                  <CardDescription className="text-white/80 mt-1 text-sm">
                    Ispunite osnovne kontakt podatke i priložite datoteku. Sve zaprimljene prijave
                    stižu društvu na e-mail i spremaju se u sigurnu evidenciju.
                  </CardDescription>
                </div>
                <Badge className="bg-[#CEA369]/20 text-[#F3D19C] border border-[#CEA369]/50 font-mono text-xs">
                  Max {maxFileSizeMB} MB
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="p-6 sm:p-8">
              <form onSubmit={handleSubmit} className="space-y-6">
                {/* Honeypot (skriveno za ljude) */}
                <div className="hidden" aria-hidden="true">
                  <label htmlFor="indeks-website">Website</label>
                  <input
                    id="indeks-website"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={hpField}
                    onChange={(e) => setHpField(e.target.value)}
                  />
                </div>

                {/* Osnovni kontakt podaci */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="indeks-first-name" className="font-semibold text-[#1B2B36]">
                      Ime <span className="text-red-600">*</span>
                    </Label>
                    <Input
                      id="indeks-first-name"
                      required
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                      placeholder="npr. Ivan"
                      className="bg-[#FBF9F6] border-[#D6D1C8]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="indeks-last-name" className="font-semibold text-[#1B2B36]">
                      Prezime <span className="text-red-600">*</span>
                    </Label>
                    <Input
                      id="indeks-last-name"
                      required
                      value={lastName}
                      onChange={(e) => setLastName(e.target.value)}
                      placeholder="npr. Horvat"
                      className="bg-[#FBF9F6] border-[#D6D1C8]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="indeks-email" className="font-semibold text-[#1B2B36]">
                      E-mail adresa <span className="text-red-600">*</span>
                    </Label>
                    <Input
                      id="indeks-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="ime.prezime@primjer.hr"
                      className="bg-[#FBF9F6] border-[#D6D1C8]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="indeks-phone" className="font-semibold text-[#1B2B36]">
                      Telefon / mobitel (opcionalno)
                    </Label>
                    <Input
                      id="indeks-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+385 9x xxx xxxx"
                      className="bg-[#FBF9F6] border-[#D6D1C8]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="indeks-city" className="font-semibold text-[#1B2B36]">
                      Grad / mjesto (opcionalno)
                    </Label>
                    <Input
                      id="indeks-city"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="npr. Zagreb"
                      className="bg-[#FBF9F6] border-[#D6D1C8]"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="indeks-software" className="font-semibold text-[#1B2B36]">
                      Program iz kojeg je izvezena datoteka (opcionalno)
                    </Label>
                    <Input
                      id="indeks-software"
                      list="indeks-software-list"
                      value={software}
                      onChange={(e) => setSoftware(e.target.value)}
                      placeholder="npr. MyHeritage, Gramps, Ancestry…"
                      className="bg-[#FBF9F6] border-[#D6D1C8]"
                    />
                    <datalist id="indeks-software-list">
                      {SOFTWARE_SUGGESTIONS.map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  </div>
                </div>

                {/* Zona za odabir datoteke */}
                <div className="space-y-2">
                  <Label className="font-semibold text-[#1B2B36] flex items-center gap-2">
                    <FileArchive className="h-4 w-4 text-[#7C2D12]" />
                    Datoteka za slanje (.ged, .gedcom, .zip, .rar, .7z i ostale datoteke)
                  </Label>

                  <div
                    onDragOver={(e) => {
                      e.preventDefault()
                      setIsDragging(true)
                    }}
                    onDragLeave={() => setIsDragging(false)}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                    className={`cursor-pointer rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
                      isDragging
                        ? "border-[#D97706] bg-[#FEFCE8]"
                        : selectedFile
                        ? "border-emerald-500 bg-emerald-50/50"
                        : "border-[#C9C2B6] bg-[#FBF9F6] hover:border-[#1E3A5F] hover:bg-[#EFF5FB]/50"
                    }`}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      className="hidden"
                      onChange={(e) => applySelectedFile(e.target.files?.[0])}
                    />

                    {selectedFile ? (
                      <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                        <CheckCircle2 className="h-6 w-6 text-emerald-700 shrink-0" />
                        <div className="text-left">
                          <p className="text-sm font-bold text-[#1B2B36] break-all">
                            {selectedFile.name}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Veličina: {formatFileSize(selectedFile.size)}
                            {selectedFile.size > emailAttachMaxMB * 1024 * 1024
                              ? ` • Zbog veličine (> ${emailAttachMaxMB} MB) prenijet će se sigurno u evidenciju društva.`
                              : " • Spremljeno za slanje uz prijavu."}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={(ev) => {
                            ev.stopPropagation()
                            setSelectedFile(null)
                            if (fileInputRef.current) fileInputRef.current.value = ""
                          }}
                          className="rounded-full border-slate-300 bg-white gap-1"
                        >
                          <X className="h-3.5 w-3.5" />
                          Ukloni
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <FileUp className="h-8 w-8 mx-auto text-[#1E3A5F]/70" />
                        <p className="text-sm font-semibold text-[#1B2B36]">
                          Kliknite za odabir datoteke ili je prevucite ovdje
                        </p>
                        <p className="text-xs text-muted-foreground">
                          Dopuštene su sve rodoslovne i arhivske datoteke do {maxFileSizeMB} MB
                          (osim izvršnih datoteka).
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                {/* Alternativna poveznica za veće datoteke */}
                <div className="space-y-1.5">
                  <Label htmlFor="indeks-file-link" className="font-semibold text-[#1B2B36] flex items-center gap-1.5">
                    <Link2 className="h-4 w-4 text-[#7C2D12]" />
                    Ili poveznica za preuzimanje veće datoteke (WeTransfer, Google Drive, OneDrive…)
                  </Label>
                  <Input
                    id="indeks-file-link"
                    type="url"
                    value={fileLink}
                    onChange={(e) => setFileLink(e.target.value)}
                    placeholder="https://..."
                    className="bg-[#FBF9F6] border-[#D6D1C8]"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Obavezno je priložiti datoteku ili upisati poveznicu za preuzimanje.
                  </p>
                </div>

                {/* Napomena */}
                <div className="space-y-1.5">
                  <Label htmlFor="indeks-note" className="font-semibold text-[#1B2B36]">
                    Napomena, glavna prezimena i područje istraživanja (opcionalno)
                  </Label>
                  <Textarea
                    id="indeks-note"
                    rows={4}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Npr. obuhvaćena prezimena, župe ili razdoblje koje obiteljsko stablo pokriva…"
                    className="bg-[#FBF9F6] border-[#D6D1C8]"
                  />
                </div>

                {/* GDPR privola */}
                <div className="rounded-2xl border border-[#E8E4DE] bg-[#FBF9F6] p-4 flex items-start gap-3">
                  <Checkbox
                    id="indeks-gdpr"
                    checked={gdprConsent}
                    onCheckedChange={(v) => setGdprConsent(Boolean(v))}
                    className="mt-0.5"
                  />
                  <label htmlFor="indeks-gdpr" className="text-xs sm:text-sm text-[#1F2937] leading-relaxed cursor-pointer">
                    <ShieldCheck className="h-4 w-4 inline-block mr-1 text-emerald-700 -mt-0.5" />
                    Potvrđujem da dobrovoljno dostavljam navedene podatke i priloženu datoteku
                    Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović” radi uvrštavanja u projekt{" "}
                    <strong>Hrvatski rodoslovni indeks</strong> te sam suglasan/a da me društvo
                    kontaktira vezano uz ovu prijavu.
                  </label>
                </div>

                {turnstileSiteKey && (
                  <TurnstileWidget
                    siteKey={turnstileSiteKey}
                    onToken={(tok) => setTurnstileToken(tok)}
                  />
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-[#E8E4DE]">
                  <p className="text-xs text-muted-foreground">
                    Polja označena sa <span className="text-red-600 font-bold">*</span> su obavezna.
                  </p>
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="rounded-full min-h-11 px-7 bg-[#1B2B36] hover:bg-[#142029] text-[#F2EFE9] border-2 border-[#CEA369] font-bold shadow-md gap-2"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Slanje prijave…
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4 text-[#CEA369]" />
                        Pošalji datoteku društvu
                      </>
                    )}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        <footer className="text-center text-xs text-muted-foreground pt-2 pb-6 space-y-1">
          <p>
            Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” • Projekt:{" "}
            <a
              href={EXTERNAL_INDEX_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="underline hover:text-[#1B2B36]"
            >
              indeks.rodoslovlje.hr
            </a>
          </p>
          <p>Rodoslovac služi isključivo za zaprimanje i evidenciju datoteka — bez automatske obrade sadržaja.</p>
        </footer>
      </main>
    </div>
  )
}
