"use client"

import React, { useState } from "react"
import { Mail, Loader2, ShieldCheck } from "lucide-react"
import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Button } from "@/components/ui/button"
import { CloseActionButton, ModalActionFooter } from "@/components/ui/action-bar"
import { TurnstileWidget } from "./turnstile-widget"

interface ContactRequestModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  irCode: string | null
  entryId?: number | null
  placeName?: string | null
  turnstileSiteKey?: string | null
}

export function ContactRequestModal({
  open,
  onOpenChange,
  irCode,
  entryId,
  placeName,
  turnstileSiteKey,
}: ContactRequestModalProps) {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [message, setMessage] = useState("")
  const [hpField, setHpField] = useState("")
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!irCode) return
    setSubmitting(true)
    try {
      const res = await fetch("/api/karta/contact-requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ir_code: irCode,
          entry_id: entryId || null,
          requester_name: name,
          requester_email: email,
          requester_phone: phone || null,
          message,
          hp_field: hpField,
          turnstileToken,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error(data?.error || "Nije moguće poslati zahtjev.")
        return
      }
      toast.success(data?.message || "Zahtjev za kontakt je poslan!")
      setName("")
      setEmail("")
      setPhone("")
      setMessage("")
      setHpField("")
      onOpenChange(false)
    } catch {
      toast.error("Greška pri spajanju na poslužitelj.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg p-0 overflow-hidden gap-0">
        <DialogHeader className="bg-[#1E3A5F] border-b-2 border-[#D97706] text-white p-5">
          <DialogTitle className="font-serif text-lg flex items-center gap-2 text-white">
            <Mail className="h-5 w-5 text-[#F3D19C]" />
            Zatraži kontakt ({irCode})
          </DialogTitle>
          <DialogDescription className="text-slate-200 text-xs">
            {placeName
              ? `Vezano uz mjesto: ${placeName}`
              : "Opći upit za sva istraživanja ovog istraživača"}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col max-h-[80vh]">
          <div className="p-5 space-y-4 overflow-y-auto">
            <div className="rounded-lg border border-amber-200 bg-[#FEFCE8] p-3 text-xs text-[#7C2D12] flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" />
              <span>
                Radi zaštite privatnosti, Vaš e-mail i telefon neće biti vidljivi istraživaču dok on ne odobri kontakt. Po njegovom odobrenju primit ćete službeni e-mail s kontakt podacima.
              </span>
            </div>

            {/* Honeypot polje */}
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
              <Label htmlFor="cr-name">Vaše ime i prezime *</Label>
              <Input
                id="cr-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="npr. Ivan Horvat"
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="cr-email">Vaša e-mail adresa *</Label>
                <Input
                  id="cr-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ivan@primjer.hr"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cr-phone">Telefon (opcionalno)</Label>
                <Input
                  id="cr-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="091 234 5678"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cr-msg">Poruka istraživaču *</Label>
              <Textarea
                id="cr-msg"
                required
                rows={4}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Kratko opišite koja prezimena ili grane obitelji povezujete s ovim istraživanjem..."
              />
            </div>

            <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} />
          </div>

          <ModalActionFooter
            right={
              <>
                <CloseActionButton
                  label="Odustani"
                  onClick={() => onOpenChange(false)}
                  disabled={submitting}
                />
                <Button
                  type="submit"
                  disabled={submitting}
                  className="min-h-10 rounded-full bg-[#1E3A5F] hover:bg-[#162C49] border border-[#D97706] text-white font-semibold px-5"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Mail className="h-4 w-4 mr-2" />
                  )}
                  Pošalji zahtjev za kontakt
                </Button>
              </>
            }
          />
        </form>
      </DialogContent>
    </Dialog>
  )
}
