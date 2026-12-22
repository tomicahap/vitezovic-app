"use client"

import React, { useEffect, useState } from "react"
import Link from "next/link"
import { ArrowLeft, CheckCircle2, Loader2, Mail, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { TurnstileWidget } from "@/components/karta/turnstile-widget"

export default function KartaIzmjenaRequestPage() {
  const [email, setEmail] = useState("")
  const [irCode, setIrCode] = useState("")
  const [hpField, setHpField] = useState("")
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null)
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [responseMsg, setResponseMsg] = useState<string | null>(null)

  useEffect(() => {
    fetch("/api/karta/public")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.turnstileSiteKey) setTurnstileSiteKey(d.turnstileSiteKey)
      })
      .catch(() => {})
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitting(true)
    try {
      const res = await fetch("/api/karta/self-edit/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          ir_code: irCode || null,
          hp_field: hpField,
          turnstileToken,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data?.error || "Nije moguće obraditi zahtjev.")
        return
      }
      setResponseMsg(data.message)
    } catch {
      toast.error("Greška pri spajanju na poslužitelj.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#F2EFE9] text-[#1B2B36]">
      <header className="bg-[#1B2B36] text-white border-b-4 border-[#CEA369]">
        <div className="mx-auto max-w-2xl px-4 sm:px-6 py-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-[11px] uppercase tracking-widest text-[#F3D19C] font-semibold">
              Karta rodoslovnih istraživanja
            </p>
            <h1 className="font-serif text-xl font-bold">Ažuriraj moje podatke</h1>
          </div>
          <Link href="/karta">
            <Button variant="outline" className="rounded-full bg-white/10 text-white border-white/40 hover:bg-white/20">
              <ArrowLeft className="h-4 w-4 mr-1.5" />
              Natrag na kartu
            </Button>
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-2xl px-4 sm:px-6 py-10">
        <Card className="bg-white border-border shadow-md">
          <CardHeader className="border-b border-border/60 bg-[#FBF9F6]">
            <CardTitle className="font-serif text-lg flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-[#D97706]" />
              Zatražite sigurnu poveznicu za izmjenu
            </CardTitle>
          </CardHeader>
          <CardContent className="p-6">
            {responseMsg ? (
              <div className="space-y-4 text-center py-4">
                <CheckCircle2 className="h-10 w-10 text-emerald-700 mx-auto" />
                <p className="text-sm font-medium text-[#1B2B36]">{responseMsg}</p>
                <p className="text-xs text-muted-foreground">
                  Poveznica je jednokratna i vrijedi 24 sata.
                </p>
                <Link href="/karta">
                  <Button variant="outline" className="rounded-full mt-2">
                    Povratak na kartu
                  </Button>
                </Link>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  Upišite e-mail adresu s kojom ste evidentirani na Karti rodoslovnih istraživanja. Na nju ćemo poslati jednokratnu poveznicu za uređivanje postojećih mjesta ili dodavanje novih. Ako isti e-mail dijeli više oznaka (<code>IR-</code>), dobit ćete zasebnu poveznicu za svaku.
                </p>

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

                <div className="space-y-1.5">
                  <Label htmlFor="se-email">Vaša e-mail adresa *</Label>
                  <Input
                    id="se-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ime.prezime@primjer.hr"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="se-ir">Oznaka istraživača (opcionalno)</Label>
                  <Input
                    id="se-ir"
                    value={irCode}
                    onChange={(e) => setIrCode(e.target.value)}
                    placeholder="npr. IR-0027"
                    className="font-mono uppercase"
                  />
                </div>

                <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} />

                <div className="flex justify-end pt-2">
                  <Button
                    type="submit"
                    disabled={submitting}
                    className="min-h-10 rounded-full bg-[#1E3A5F] hover:bg-[#162C49] text-white border border-[#D97706] font-bold px-6"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    ) : (
                      <Mail className="h-4 w-4 mr-2" />
                    )}
                    Pošalji poveznicu za izmjenu
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      </main>
    </div>
  )
}
