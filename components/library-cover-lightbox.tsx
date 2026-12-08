"use client"

import { useEffect, useState } from "react"
import { X, ZoomIn, ZoomOut } from "lucide-react"

export function CoverLightbox({
  url,
  name,
  subtitle,
  onClose,
}: {
  url: string
  name: string
  subtitle?: string
  onClose: () => void
}) {
  const [zoom, setZoom] = useState(false)

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col items-center justify-center bg-black/90 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Prikaz naslovnice: ${name}`}
    >
      <div
        className="absolute right-4 top-4 z-10 flex items-center gap-2"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => setZoom((z) => !z)}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-2 text-xs font-medium text-white hover:bg-white/25 transition-colors"
          title={zoom ? "Smanji prikaz" : "Uvećaj prikaz"}
        >
          {zoom ? <ZoomOut className="h-4 w-4" /> : <ZoomIn className="h-4 w-4" />}
          <span>{zoom ? "Smanji" : "Uvećaj"}</span>
        </button>
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-2 text-xs font-medium text-white hover:bg-white/25 transition-colors"
          aria-label="Zatvori prikaz"
        >
          <X className="h-4 w-4" />
          <span>Zatvori</span>
        </button>
      </div>

      <div
        className="flex max-h-[82vh] max-w-[92vw] items-center justify-center overflow-auto p-2"
        onClick={(e) => e.stopPropagation()}
      >
        <img
          src={url}
          alt={name}
          referrerPolicy="no-referrer"
          onClick={() => setZoom((z) => !z)}
          className={`max-h-[80vh] max-w-[90vw] rounded-xl object-contain shadow-2xl transition-transform duration-200 bg-white/5 ${
            zoom ? "scale-125 sm:scale-135 cursor-zoom-out" : "cursor-zoom-in"
          }`}
        />
      </div>

      <div
        className="mt-3 max-w-xl rounded-full bg-black/60 px-4 py-1.5 text-center text-xs text-white backdrop-blur"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="font-semibold">{name}</span>
        {subtitle && (
          <span className="ml-2 text-amber-300/90">· {subtitle}</span>
        )}
      </div>
    </div>
  )
}
