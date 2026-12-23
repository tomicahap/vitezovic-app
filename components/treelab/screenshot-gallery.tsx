"use client"

import React, { useCallback, useEffect, useState } from "react"
import { ChevronLeft, ChevronRight, X, ZoomIn } from "lucide-react"

export interface TreeLabScreenshotItem {
  src: string
  alt: string
  title: string
  caption: string
  badge: string
}

interface TreeLabScreenshotGalleryProps {
  items: TreeLabScreenshotItem[]
}

export function TreeLabScreenshotGallery({ items }: TreeLabScreenshotGalleryProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null)

  const close = useCallback(() => setActiveIndex(null), [])
  const prev = useCallback(() => {
    setActiveIndex((i) => (i === null ? null : (i - 1 + items.length) % items.length))
  }, [items.length])
  const next = useCallback(() => {
    setActiveIndex((i) => (i === null ? null : (i + 1) % items.length))
  }, [items.length])

  useEffect(() => {
    if (activeIndex === null) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close()
      else if (e.key === "ArrowLeft") prev()
      else if (e.key === "ArrowRight") next()
    }
    const origOverflow = document.body.style.overflow
    document.body.style.overflow = "hidden"
    window.addEventListener("keydown", onKeyDown)
    return () => {
      document.body.style.overflow = origOverflow
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [activeIndex, close, prev, next])

  const activeItem = activeIndex !== null ? items[activeIndex] : null

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {items.map((item, idx) => (
          <figure
            key={item.src}
            className="group bg-white border border-[#E8E4DE] rounded-2xl overflow-hidden shadow-xs hover:shadow-md transition-shadow flex flex-col"
          >
            <button
              type="button"
              onClick={() => setActiveIndex(idx)}
              className="relative block w-full overflow-hidden bg-slate-100 border-b border-[#E8E4DE] text-left cursor-zoom-in focus:outline-none focus-visible:ring-2 focus-visible:ring-[#CEA369]"
              aria-label={`Uvećaj snimku zaslona: ${item.title}`}
            >
              <img
                src={item.src}
                alt={item.alt}
                loading="lazy"
                className="w-full aspect-[16/10] object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
              />
              <span className="absolute top-3 left-3 inline-flex items-center rounded-full bg-[#1B2B36]/90 border border-[#CEA369]/70 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F3D19C] shadow-xs">
                {item.badge}
              </span>
              <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-white/95 border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-[#1B2B36] shadow-sm opacity-90 group-hover:opacity-100 transition-opacity">
                <ZoomIn className="h-3.5 w-3.5 text-[#1E3A5F]" />
                Uvećaj
              </span>
            </button>
            <figcaption className="p-4 space-y-1.5 flex-1">
              <h3 className="font-serif text-base font-bold text-[#1B2B36]">{item.title}</h3>
              <p className="text-xs sm:text-sm leading-relaxed text-[#4B5563]">{item.caption}</p>
            </figcaption>
          </figure>
        ))}
      </div>

      {activeItem && activeIndex !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activeItem.title}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-xs flex flex-col items-center justify-center p-4 sm:p-6"
          onClick={close}
        >
          <div
            className="relative w-full max-w-6xl bg-[#1B2B36] border border-[#CEA369]/50 rounded-2xl overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-white/10">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center rounded-full bg-[#CEA369]/20 border border-[#CEA369]/60 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F3D19C]">
                    {activeItem.badge}
                  </span>
                  <span className="text-xs text-white/60 font-mono">
                    {activeIndex + 1} / {items.length}
                  </span>
                </div>
                <h4 className="font-serif text-sm sm:text-base font-bold text-white truncate mt-0.5">
                  {activeItem.title}
                </h4>
              </div>
              <button
                type="button"
                onClick={close}
                aria-label="Zatvori uvećani prikaz"
                className="shrink-0 inline-flex items-center justify-center h-9 w-9 rounded-full bg-white/10 hover:bg-white/20 text-white border border-white/20 transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="relative bg-black/40 flex items-center justify-center p-2 sm:p-4">
              <button
                type="button"
                onClick={prev}
                aria-label="Prethodna snimka"
                className="absolute left-3 sm:left-4 z-10 inline-flex items-center justify-center h-10 w-10 rounded-full bg-[#1B2B36]/90 hover:bg-[#1B2B36] text-white border border-[#CEA369]/60 shadow-lg transition-colors cursor-pointer"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>

              <img
                src={activeItem.src}
                alt={activeItem.alt}
                className="max-h-[75vh] w-auto max-w-full object-contain rounded-lg"
              />

              <button
                type="button"
                onClick={next}
                aria-label="Sljedeća snimka"
                className="absolute right-3 sm:right-4 z-10 inline-flex items-center justify-center h-10 w-10 rounded-full bg-[#1B2B36]/90 hover:bg-[#1B2B36] text-white border border-[#CEA369]/60 shadow-lg transition-colors cursor-pointer"
              >
                <ChevronRight className="h-5 w-5" />
              </button>
            </div>

            <div className="px-4 sm:px-5 py-3 bg-[#142029] border-t border-white/10 text-xs sm:text-sm text-[#F2EFE9]/90 text-center">
              {activeItem.caption}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
