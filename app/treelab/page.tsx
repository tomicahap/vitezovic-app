import type { Metadata } from "next"
import Link from "next/link"
import { ArrowLeft, ExternalLink } from "lucide-react"
import { CopyLinkButton } from "@/components/treelab/copy-link-button"

const TREELAB_URL = "https://treelab.jernealogy.com/"
const BASE_URL = (process.env.APP_PUBLIC_URL || "https://cms.rodoslovlje.hr").replace(/\/+$/, "")
const PAGE_URL = `${BASE_URL}/treelab`

export const metadata: Metadata = {
  title: "TreeLab | Rodoslovac",
  description: "Pristup vanjskom alatu TreeLab (treelab.jernealogy.com) putem Rodoslovca.",
  alternates: {
    canonical: PAGE_URL,
  },
  openGraph: {
    title: "TreeLab | Rodoslovac",
    description: "Pristup vanjskom alatu TreeLab (treelab.jernealogy.com) putem Rodoslovca.",
    url: PAGE_URL,
    type: "website",
    siteName: "Rodoslovac",
    locale: "hr_HR",
  },
}

export default function TreeLabPage() {
  return (
    <main className="min-h-screen bg-[#F2EFE9] text-[#1B2B36] flex items-center justify-center px-4 py-10 sm:py-16">
      <div className="w-full max-w-2xl">
        <div className="bg-white border border-[#E8E4DE] rounded-3xl shadow-lg overflow-hidden">
          <div className="bg-[#1B2B36] text-[#F2EFE9] border-b-4 border-[#CEA369] px-6 sm:px-8 py-6">
            <span className="inline-flex items-center rounded-full bg-[#CEA369]/20 border border-[#CEA369]/60 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#F3D19C]">
              Vanjski alat
            </span>
            <h1 className="font-serif text-3xl sm:text-4xl font-bold text-white mt-3 tracking-tight">
              TreeLab
            </h1>
          </div>

          <div className="px-6 sm:px-8 py-7 sm:py-8 space-y-6">
            <p className="text-sm sm:text-base leading-relaxed text-[#1F2937]">
              TreeLab je vanjski rodoslovni alat dostupan na adresi{" "}
              <code className="rounded bg-[#F2EFE9] px-1.5 py-0.5 font-mono text-[13px] text-[#1B2B36]">
                treelab.jernealogy.com
              </code>
              . Kroz ovu stranicu možete mu izravno pristupiti, dok se sam alat otvara u novoj
              kartici preglednika radi potpunog prikaza te ispravnog rada prijave, kolačića i
              preuzimanja datoteka.
            </p>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
              <a
                href={TREELAB_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-full min-h-11 px-7 bg-[#1B2B36] hover:bg-[#142029] text-[#F2EFE9] border-2 border-[#CEA369] text-sm font-bold shadow-md transition-colors"
              >
                <span>Otvori TreeLab</span>
                <span aria-hidden="true">↗</span>
              </a>

              <CopyLinkButton fallbackUrl={PAGE_URL} />
            </div>

            <div className="pt-4 border-t border-[#E8E4DE] space-y-3 text-xs sm:text-sm">
              <div className="flex flex-wrap items-center gap-1.5 text-[#1F2937]">
                <span className="font-semibold text-[#1B2B36]">Izvor:</span>
                <a
                  href={TREELAB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#1F77C5] hover:underline font-medium break-all"
                >
                  {TREELAB_URL}
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                </a>
              </div>

              <p className="text-xs leading-relaxed text-[#6B7280]">
                Rodoslovac nije autor niti upravitelj navedene vanjske stranice. Alat podliježe
                vlastitim uvjetima korištenja i pravilima privatnosti izvornog poslužitelja.
              </p>
            </div>

            <div className="pt-2">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1B2B36] hover:text-[#7C2D12] transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Natrag na Rodoslovac</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </main>
  )
}
