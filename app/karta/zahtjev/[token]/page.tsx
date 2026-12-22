"use client"

import React, { useEffect, useState } from "react"
import Link from "next/link"
import { useParams } from "next/navigation"
import { CheckCircle2, Loader2, ShieldCheck, XCircle } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { formatDateDMY } from "@/lib/utils"

interface ContactRequestView {
  id: number
  ir_code: string
  place_name: string
  requester_name: string
  message: string
  status: string
  has_phone: boolean
  share_phone_allowed: boolean
  expires_at: string
  created_at: string
}

export default function KartaZahtjevTokenPage() {
  const params = useParams<{ token: string }>()
  const token = String(params?.token || "")

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reqData, setReqData] = useState<ContactRequestView | null>(null)
  const [mode, setMode] = useState<"EMAIL_ONLY" | "EMAIL_AND_PHONE">("EMAIL_ONLY")
  const [note, setNote] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [doneMsg, setDoneMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!token) return
    // Strogo read-only GET (nikad ne mijenja status!)
    fetch(`/api/karta/contact-requests/${encodeURIComponent(token)}`, { cache: "no-store" })
      .then(async (res) => {
        const d = await res.json()
        if (!res.ok) {
          setError(d?.error || "Poveznica nije valjana.")
          return
        }
        setReqData(d.request)
      })
      .catch(() => setError("Greška pri učitavanju zahtjeva."))
      .finally(() => setLoading(false))
  }, [token])

  const submitDecision = async (decision: "APPROVE" | "REJECT") => {
    setSubmitting(true)
    try {
      const res = await fetch(`/api/karta/contact-requests/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          shared_contact_mode: mode,
          researcher_note: note || null,
        }),
      })
      const d = await res.json()
      if (!res.ok) {
        toast.error(d?.error || "Nije moguće obraditi odluku.")
        return
      }
      setDoneMsg(d.message)
      toast.success("Odluka je spremljena!")
    } catch {
      toast.error("Greška pri slanju odluke.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#F2EFE9] text-[#1B2B36]">
      <header className="bg-[#1B2B36] text-white border-b-4 border-[#CEA369]">
        <div className="mx-auto max-w-2xl px-4 sm:px-6 py-4">
          <p className="text-[11px] uppercase tracking-widest text-[#F3D19C] font-semibold">
            HRD „Pavao Ritter Vitezović” — Zahtjev za kontakt
          </p>
          <h1 className="font-serif text-xl font-bold">Odobrenje dijeljenja kontakta</h1>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 sm:px-6 py-10">
        {loading ? (
          <Card className="bg-white">
            <CardContent className="p-8 text-center text-sm text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin inline mr-2" />
              Učitavanje zahtjeva…
            </CardContent>
          </Card>
        ) : error ? (
          <Card className="bg-white border-red-300">
            <CardContent className="p-8 text-center space-y-3">
              <XCircle className="h-10 w-10 text-red-600 mx-auto" />
              <p className="font-semibold text-red-800">{error}</p>
              <Link href="/karta">
                <Button variant="outline" className="rounded-full">Otvori Kartu</Button>
              </Link>
            </CardContent>
          </Card>
        ) : doneMsg ? (
          <Card className="bg-white border-emerald-300 border-2">
            <CardContent className="p-8 text-center space-y-3">
              <CheckCircle2 className="h-12 w-12 text-emerald-700 mx-auto" />
              <h2 className="font-serif text-xl font-bold">Odluka je uspješno zabilježena</h2>
              <p className="text-sm text-muted-foreground">{doneMsg}</p>
              <Link href="/karta">
                <Button className="rounded-full bg-[#1E3A5F] text-white border border-[#D97706]">
                  Povratak na Kartu
                </Button>
              </Link>
            </CardContent>
          </Card>
        ) : reqData ? (
          <Card className="bg-white border-border shadow-md">
            <CardHeader className="bg-[#FBF9F6] border-b border-border/60">
              <CardTitle className="font-serif text-lg flex items-center gap-2">
                <ShieldCheck className="h-5 w-5 text-[#D97706]" />
                Upit za {reqData.ir_code} — {reqData.place_name}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-6 space-y-5">
              <div className="rounded-xl bg-[#FEFCE8] border border-amber-200 p-4 space-y-2 text-sm">
                <div><span className="font-bold">Tražitelj:</span> {reqData.requester_name}</div>
                <div><span className="font-bold">Rok za odluku:</span> {formatDateDMY(reqData.expires_at)}</div>
                <div className="pt-1 border-t border-amber-200/70">
                  <span className="font-bold block mb-1">Poruka tražitelja:</span>
                  <p className="whitespace-pre-wrap text-[#1F2937]">{reqData.message || "(bez poruke)"}</p>
                </div>
              </div>

              <div className="space-y-2">
                <Label className="font-bold text-xs uppercase text-muted-foreground">
                  Što želite podijeliti ako odobrite?
                </Label>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <label
                    className={`rounded-xl border-2 p-3 text-xs cursor-pointer ${
                      mode === "EMAIL_ONLY"
                        ? "border-[#1E3A5F] bg-sky-50/70 font-bold"
                        : "border-border bg-white"
                    }`}
                  >
                    <input
                      type="radio"
                      name="share_mode"
                      checked={mode === "EMAIL_ONLY"}
                      onChange={() => setMode("EMAIL_ONLY")}
                      className="mr-2 accent-[#1E3A5F]"
                    />
                    Samo e-mail adresa
                  </label>
                  <label
                    className={`rounded-xl border-2 p-3 text-xs ${
                      reqData.has_phone && reqData.share_phone_allowed
                        ? mode === "EMAIL_AND_PHONE"
                          ? "border-[#1E3A5F] bg-sky-50/70 font-bold cursor-pointer"
                          : "border-border bg-white cursor-pointer"
                        : "border-border bg-slate-50 text-muted-foreground opacity-60 cursor-not-allowed"
                    }`}
                  >
                    <input
                      type="radio"
                      name="share_mode"
                      disabled={!reqData.has_phone || !reqData.share_phone_allowed}
                      checked={mode === "EMAIL_AND_PHONE"}
                      onChange={() => setMode("EMAIL_AND_PHONE")}
                      className="mr-2 accent-[#1E3A5F]"
                    />
                    E-mail i telefon
                    {(!reqData.has_phone || !reqData.share_phone_allowed) && (
                      <span className="block text-[10px] font-normal mt-0.5">
                        (telefon nije unesen ili nije dopušten)
                      </span>
                    )}
                  </label>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="r-note">Kratka napomena tražitelju (opcionalno)</Label>
                <Textarea
                  id="r-note"
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="npr. Najbolje me kontaktirajte navečer..."
                />
              </div>

              <div className="flex flex-col sm:flex-row justify-between gap-3 pt-3 border-t border-border">
                <Button
                  type="button"
                  disabled={submitting}
                  variant="outline"
                  onClick={() => submitDecision("REJECT")}
                  className="min-h-10 rounded-full border-2 border-red-300 bg-red-50/70 text-red-700 hover:bg-red-600 hover:text-white font-bold px-5"
                >
                  <XCircle className="h-4 w-4 mr-1.5" />
                  Odbij zahtjev
                </Button>
                <Button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitDecision("APPROVE")}
                  className="min-h-10 rounded-full bg-emerald-700 hover:bg-emerald-800 text-white font-bold px-6 shadow-md"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 mr-1.5" />
                  )}
                  Odobri i pošalji kontakt
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}
      </main>
    </div>
  )
}
