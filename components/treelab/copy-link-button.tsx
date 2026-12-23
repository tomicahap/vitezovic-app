"use client"

import React, { useState } from "react"
import { Check, Copy } from "lucide-react"
import { toast } from "sonner"

interface CopyLinkButtonProps {
  fallbackUrl: string
}

export function CopyLinkButton({ fallbackUrl }: CopyLinkButtonProps) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    const url = typeof window !== "undefined" ? window.location.href : fallbackUrl
    let ok = false

    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(url)
        ok = true
      }
    } catch {
      ok = false
    }

    if (!ok) {
      try {
        const ta = document.createElement("textarea")
        ta.value = url
        ta.setAttribute("readonly", "")
        ta.style.position = "fixed"
        ta.style.left = "-9999px"
        document.body.appendChild(ta)
        ta.select()
        ok = document.execCommand("copy")
        document.body.removeChild(ta)
      } catch {
        ok = false
      }
    }

    if (ok) {
      setCopied(true)
      toast.success("Poveznica kopirana")
      window.setTimeout(() => setCopied(false), 2500)
    } else {
      toast.error("Kopiranje nije uspjelo. Kopirajte adresu ručno iz preglednika.")
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center justify-center gap-2 rounded-full min-h-10 px-5 border-2 border-slate-300 bg-white text-slate-800 hover:bg-slate-100 hover:border-slate-400 text-sm font-semibold transition-colors cursor-pointer"
    >
      {copied ? (
        <>
          <Check className="h-4 w-4 text-emerald-700" />
          <span>Poveznica kopirana</span>
        </>
      ) : (
        <>
          <Copy className="h-4 w-4" />
          <span>Kopiraj poveznicu</span>
        </>
      )}
    </button>
  )
}
