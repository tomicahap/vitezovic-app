"use client"

import React from "react"
import {
  KARTA_COUNTRY_OPTIONS,
  KARTA_OTHER_COUNTRIES,
  KARTA_PRIMARY_COUNTRIES,
  cleanCountry,
} from "@/lib/karta/normalize"
import { cn } from "@/lib/utils"

interface KartaCountrySelectProps {
  value: string
  onChange: (value: string) => void
  required?: boolean
  id?: string
  disabled?: boolean
  className?: string
}

export function KartaCountrySelect({
  value,
  onChange,
  required,
  id,
  disabled,
  className,
}: KartaCountrySelectProps) {
  const normalized = value ? cleanCountry(value) : ""
  const isKnown = !normalized || KARTA_COUNTRY_OPTIONS.includes(normalized)

  return (
    <select
      id={id}
      required={required}
      disabled={disabled}
      value={normalized}
      onChange={(e) => onChange(e.target.value)}
      className={cn(
        "h-9 w-full rounded-md border border-input bg-white px-3 text-sm text-[#1B2B36] focus:outline-none focus:ring-2 focus:ring-[#CEA369] disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
    >
      <option value="">Odaberite državu…</option>
      {!isKnown && normalized && (
        <option value={normalized}>{normalized}</option>
      )}
      <optgroup label="Najčešće države">
        {KARTA_PRIMARY_COUNTRIES.map((country) => (
          <option key={country} value={country}>
            {country}
          </option>
        ))}
      </optgroup>
      <optgroup label="Ostale države">
        {KARTA_OTHER_COUNTRIES.map((country) => (
          <option key={country} value={country}>
            {country}
          </option>
        ))}
      </optgroup>
    </select>
  )
}
