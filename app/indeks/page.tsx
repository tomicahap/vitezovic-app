import type { Metadata } from "next"
import { PublicIndeksClient } from "@/components/indeks/public-indeks-client"

export const dynamic = "force-dynamic"

export const metadata: Metadata = {
  title: "Hrvatski rodoslovni indeks — Dostava GEDCOM datoteke | HRD Pavao Ritter Vitezović",
  description:
    "Saznajte što je Hrvatski rodoslovni indeks (indeks.rodoslovlje.hr) i pošaljite svoju GEDCOM, ZIP ili drugu rodoslovnu datoteku Hrvatskom rodoslovnom društvu Pavao Ritter Vitezović.",
}

export default function IndeksPublicPage() {
  return <PublicIndeksClient />
}
