import type { Metadata } from "next"
import Link from "next/link"
import {
  ArrowLeft,
  BarChart3,
  ExternalLink,
  GitBranch,
  Map as MapIcon,
  SearchCheck,
  ShieldCheck,
} from "lucide-react"
import { CopyLinkButton } from "@/components/treelab/copy-link-button"
import { TreeLabOutboundLink } from "@/components/treelab/outbound-link"
import {
  TreeLabScreenshotGallery,
  type TreeLabScreenshotItem,
} from "@/components/treelab/screenshot-gallery"

const TREELAB_URL = "https://treelab.jernealogy.com/"
const BASE_URL = (process.env.APP_PUBLIC_URL || "https://cms.rodoslovlje.hr").replace(/\/+$/, "")
const PAGE_URL = `${BASE_URL}/treelab`

export const metadata: Metadata = {
  title: "TreeLab | Rodoslovac",
  description:
    "Saznajte što je TreeLab (treelab.jernealogy.com), pogledajte stvarne snimke zaslona i otvorite besplatni web-alat za analizu GEDCOM obiteljskih stabala.",
  alternates: {
    canonical: PAGE_URL,
  },
  openGraph: {
    title: "TreeLab | Rodoslovac",
    description:
      "Besplatni web-alat za analizu i vizualizaciju GEDCOM obiteljskih stabala (treelab.jernealogy.com) — pregled mogućnosti i snimke zaslona.",
    url: PAGE_URL,
    type: "website",
    siteName: "Rodoslovac",
    locale: "hr_HR",
    images: [
      {
        url: `${BASE_URL}/treelab/treelab-pregled.png`,
        width: 1280,
        height: 800,
        alt: "TreeLab — pregled obiteljskog stabla i statistike",
      },
    ],
  },
}

const FEATURES = [
  {
    icon: BarChart3,
    title: "Pregled i statistika stabla",
    subtitle: "Overview & Person Stats",
    description:
      "Automatski prikaz broja osoba, prezimena, generacija, prosječnog životnog vijeka, vremenskih crta, rođaka, najčešćih prezimena te izvještaja o cjelovitosti stabla (Tree Health Report) s prijedlozima za dopunu.",
  },
  {
    icon: GitBranch,
    title: "Interaktivni grafikoni",
    subtitle: "Charts",
    description:
      "Lepezasti prikazi (Fan Chart, Half Fan, Butterfly), stabla predaka i potomaka, Bowtie i pregled podrijetla (Origins). Prikaz 3–8 generacija, 7 shema bojenja te izvoz gotovog grafikona u PNG ili PDF.",
  },
  {
    icon: MapIcon,
    title: "Karte i povijesni zemljovidi",
    subtitle: "Maps & Map Room",
    description:
      "Karta predaka, potomaka, prezimena i migracija, alati Where & When i Neighbors te zbirka Map Room s 251 usklađenim povijesnim zemljovidom (1618.–1965.) iz 55 zemalja.",
  },
  {
    icon: SearchCheck,
    title: "Istraživanje, srodstvo i izvoz",
    subtitle: "Research, Relationships & Export",
    description:
      "Otkrivanje duplikata, praznina u istraživanju i „slijepih ulica” (Brick Walls), izračun točne rodbinske veze između bilo koje dvije osobe (Relationship Finder), kalendar obljetnica te izvoz izvještaja i Excel tablica.",
  },
]

const SCREENSHOTS: TreeLabScreenshotItem[] = [
  {
    src: "/treelab/treelab-pocetna.png",
    alt: "TreeLab početna stranica s poljem za učitavanje GEDCOM datoteke i popisom alata",
    badge: "1. Početni zaslon",
    title: "Učitavanje GEDCOM datoteke i demo stabla",
    caption:
      "Jednostavno povucite .ged datoteku iz svog rodoslovnog programa ili odmah isprobajte ugrađena demo stabla bez registracije. Datoteka se čita lokalno u Vašem pregledniku.",
  },
  {
    src: "/treelab/treelab-pregled.png",
    alt: "TreeLab pregled obiteljskog stabla s ključnim brojkama, mini grafikonom i kartom",
    badge: "2. Pregled stabla",
    title: "Nadzorna ploča i Tree Health Report",
    caption:
      "Odmah po učitavanju prikazuju se ključne brojke (osobe, prezimena, generacije, prosječni vijek, najranija godina), pretpregled lepezastog prikaza, karta mjesta rođenja i izvještaj o cjelovitosti podataka.",
  },
  {
    src: "/treelab/treelab-grafikoni.png",
    alt: "TreeLab interaktivni lepezasti grafikon Fan Chart za više generacija",
    badge: "3. Grafikoni",
    title: "Interaktivni Fan Chart i ostali prikazi",
    caption:
      "Prikaz 3 do 8 generacija uz 7 shema bojenja, brzo ponovno centriranje na bilo koju osobu, pregled nedostajućih predaka te izravan izvoz grafikona u PNG ili PDF format.",
  },
  {
    src: "/treelab/treelab-karte.png",
    alt: "TreeLab Map Room zbirka povijesnih zemljovida i podkartica za mapiranje",
    badge: "4. Karte i Map Room",
    title: "Zbirka povijesnih zemljovida i alati za karte",
    caption:
      "10 specijaliziranih pogleda za prostornu analizu (Ancestor Map, Surname Map, Migration Map, Where & When, Neighbors…) te katalog Map Room s 251 povijesnim zemljovidom (1618.–1965.).",
  },
]

const STEPS = [
  {
    number: "1",
    title: "Pripremite .ged datoteku",
    text: "Izvezite obiteljsko stablo u standardnom GEDCOM (.ged) formatu iz programa MyHeritage, Ancestry, Family Tree Maker, RootsMagic, Gramps i sl. — ili na početnom zaslonu odaberite jedno od 3 gotova demo stabla.",
  },
  {
    number: "2",
    title: "Otvorite TreeLab u novoj kartici",
    text: "Kliknite gumb „Otvori TreeLab ↗” na ovoj stranici. Alat se otvara izravno na izvornoj adresi radi potpunog prikaza te ispravnog rada prijave, kolačića i preuzimanja datoteka.",
  },
  {
    number: "3",
    title: "Učitajte datoteku u preglednik",
    text: "Povucite .ged datoteku u označeno polje i odmah istražujte grafikone, karte i statistiku. Datoteka se obrađuje lokalno u Vašem pregledniku — opcionalni besplatni račun ili Pro paket otključavaju dodatno spremanje i ispis.",
  },
]

export default function TreeLabPage() {
  return (
    <main className="min-h-screen bg-[#F2EFE9] text-[#1B2B36] px-4 py-8 sm:py-12">
      <div className="w-full max-w-5xl mx-auto space-y-8">
        {/* Hero kartica */}
        <section className="bg-white border border-[#E8E4DE] rounded-3xl shadow-lg overflow-hidden">
          <div className="bg-[#1B2B36] text-[#F2EFE9] border-b-4 border-[#CEA369] px-6 sm:px-10 py-7 sm:py-9">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="inline-flex items-center rounded-full bg-[#CEA369]/20 border border-[#CEA369]/60 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-[#F3D19C]">
                Vanjski alat
              </span>
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#F2EFE9]/90 hover:text-[#CEA369] transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Natrag na Rodoslovac</span>
              </Link>
            </div>
            <h1 className="font-serif text-3xl sm:text-5xl font-bold text-white mt-4 tracking-tight">
              TreeLab
            </h1>
            <p className="text-sm sm:text-lg text-[#F2EFE9]/85 mt-2 max-w-3xl leading-relaxed">
              Besplatni web-alat za analizu i vizualizaciju GEDCOM obiteljskih stabala (autor:{" "}
              <em>Jernealogy</em>, adresa{" "}
              <code className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[13px] text-[#F3D19C]">
                treelab.jernealogy.com
              </code>
              ).
            </p>
          </div>

          <div className="px-6 sm:px-10 py-7 sm:py-8 space-y-6">
            <p className="text-sm sm:text-base leading-relaxed text-[#1F2937]">
              TreeLab pretvara standardnu <strong>GEDCOM (.ged)</strong> datoteku izvezenu iz
              programa poput <em>MyHeritage</em>, <em>Ancestry</em>, <em>Family Tree Maker</em>,{" "}
              <em>RootsMagic</em> ili <em>Gramps</em> u pregledne interaktivne grafikone,
              zemljopisne karte, statistiku životnog vijeka i istraživačke alate za pronalaženje
              grešaka i duplikata. Prema navodima izvornog alata, Vaša se datoteka čita izravno u
              Vašem pregledniku i ne prenosi se trajno na vanjski poslužitelj. Za brzo isprobavanje
              bez prijave dostupna su i tri ugrađena demo stabla (<em>The Hartleys</em>,{" "}
              <em>U.S. Presidents</em> i <em>Royal Family</em>).
            </p>

            <div className="flex items-start gap-2.5 rounded-2xl bg-[#FEFCE8] border border-[#D97706]/30 border-l-4 border-l-[#D97706] px-4 py-3 text-xs sm:text-sm text-[#7C2D12]">
              <ShieldCheck className="h-4 w-4 shrink-0 mt-0.5 text-[#D97706]" />
              <p>
                Sam alat otvara se u <strong>novoj kartici preglednika</strong> na izvornoj domeni{" "}
                <code>treelab.jernealogy.com</code> radi potpunog prikaza te ispravnog rada prijave,
                kolačića i preuzimanja datoteka (PNG, PDF i Excel izvještaja).
              </p>
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3">
              <TreeLabOutboundLink
                href={TREELAB_URL}
                placement="hero_cta"
                className="inline-flex items-center justify-center gap-2 rounded-full min-h-11 px-7 bg-[#1B2B36] hover:bg-[#142029] text-[#F2EFE9] border-2 border-[#CEA369] text-sm font-bold shadow-md transition-colors"
              >
                <span>Otvori TreeLab</span>
                <span aria-hidden="true">↗</span>
              </TreeLabOutboundLink>

              <CopyLinkButton fallbackUrl={PAGE_URL} />
            </div>
          </div>
        </section>

        {/* Što dobivate */}
        <section className="space-y-4">
          <div className="space-y-1">
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#1B2B36]">
              Što dobivate u TreeLabu
            </h2>
            <p className="text-sm text-[#6B7280]">
              Glavni moduli koje alat pruža odmah nakon učitavanja .ged datoteke ili odabira demo
              stabla (sučelje je na engleskom jeziku).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {FEATURES.map((f) => {
              const Icon = f.icon
              return (
                <div
                  key={f.title}
                  className="bg-white border border-[#E8E4DE] rounded-2xl p-5 shadow-xs space-y-2.5"
                >
                  <div className="flex items-start gap-3">
                    <div className="h-10 w-10 rounded-xl bg-[#1B2B36] text-[#CEA369] flex items-center justify-center shrink-0">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div>
                      <h3 className="font-serif text-base font-bold text-[#1B2B36]">{f.title}</h3>
                      <p className="text-[11px] font-mono text-[#6B7280]">{f.subtitle}</p>
                    </div>
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed text-[#374151]">
                    {f.description}
                  </p>
                </div>
              )
            })}
          </div>
        </section>

        {/* Galerija snimki zaslona */}
        <section className="space-y-4">
          <div className="space-y-1">
            <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[#1B2B36]">
              Kako TreeLab izgleda u praksi
            </h2>
            <p className="text-sm text-[#6B7280]">
              Kliknite na bilo koju snimku zaslona za uvećani prikaz i pregled svih dijelova sučelja.
            </p>
          </div>

          <TreeLabScreenshotGallery items={SCREENSHOTS} />

          <p className="text-xs text-[#6B7280] italic">
            Snimke zaslona prikazuju stvarno sučelje alata TreeLab na javnom demo stablu (U.S.
            Presidents, bez osobnih podataka članova društva).
          </p>
        </section>

        {/* Kako započeti */}
        <section className="bg-white border border-[#E8E4DE] rounded-3xl p-6 sm:p-8 shadow-sm space-y-5">
          <h2 className="font-serif text-xl sm:text-2xl font-bold text-[#1B2B36]">
            Kako započeti u 3 koraka
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {STEPS.map((s) => (
              <div
                key={s.number}
                className="rounded-2xl bg-[#FBF9F6] border border-[#E8E4DE] p-4 space-y-2"
              >
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#1B2B36] text-[#CEA369] border border-[#CEA369] font-mono text-sm font-bold">
                  {s.number}
                </span>
                <h3 className="font-serif text-sm sm:text-base font-bold text-[#1B2B36]">
                  {s.title}
                </h3>
                <p className="text-xs sm:text-sm leading-relaxed text-[#4B5563]">{s.text}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Izvor i napomena */}
        <footer className="bg-white border border-[#E8E4DE] rounded-3xl p-6 sm:p-7 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-2 text-xs sm:text-sm">
              <div className="flex flex-wrap items-center gap-1.5 text-[#1F2937]">
                <span className="font-semibold text-[#1B2B36]">Izvor:</span>
                <TreeLabOutboundLink
                  href={TREELAB_URL}
                  placement="izvor_link"
                  className="inline-flex items-center gap-1 text-[#1F77C5] hover:underline font-medium break-all"
                >
                  {TREELAB_URL}
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                </TreeLabOutboundLink>
              </div>
              <p className="text-xs leading-relaxed text-[#6B7280] max-w-2xl">
                Rodoslovac nije autor niti upravitelj navedene vanjske stranice. Alat podliježe
                vlastitim uvjetima korištenja i pravilima privatnosti izvornog poslužitelja.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <TreeLabOutboundLink
                href={TREELAB_URL}
                placement="footer_cta"
                className="inline-flex items-center justify-center gap-2 rounded-full min-h-10 px-6 bg-[#1B2B36] hover:bg-[#142029] text-[#F2EFE9] border-2 border-[#CEA369] text-sm font-bold shadow-sm transition-colors"
              >
                <span>Otvori TreeLab</span>
                <span aria-hidden="true">↗</span>
              </TreeLabOutboundLink>
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#1B2B36] hover:text-[#7C2D12] transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Natrag na Rodoslovac</span>
              </Link>
            </div>
          </div>
        </footer>
      </div>
    </main>
  )
}
