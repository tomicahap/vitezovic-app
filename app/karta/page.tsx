import type { Metadata } from "next"
import { PublicKartaClient } from "@/components/karta/public-karta-client"

export const metadata: Metadata = {
  title: "Karta rodoslovnih istraživanja — HRD Pavao Ritter Vitezović",
  description:
    "Javna interaktivna karta rodoslovnih istraživanja s pretragom prezimena, mjesta, župa i poveznicama na FamilySearch matične knjige.",
}

export default async function PublicKartaPage({
  searchParams,
}: {
  searchParams: Promise<{ ir?: string }>
}) {
  const sp = await searchParams
  const initialIr = sp?.ir ? String(sp.ir).trim().toUpperCase() : null

  return <PublicKartaClient initialIr={initialIr} />
}
