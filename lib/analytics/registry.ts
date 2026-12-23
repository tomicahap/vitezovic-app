/**
 * Središnji registar svih projekata i portala uključenih u jedinstvenu metriku (/metrics).
 *
 * KAKO UKLJUČITI BUDUĆI PROJEKT U STATISTIKU (AGENTS.md, Sekcija 11):
 * 1. Dodajte novi zapis u ANALYTICS_PROJECTS u ovoj datoteci (slug, label, routePrefixes, colorHex, publicUrl...).
 * 2. Gotovo! <GlobalAnalyticsTracker /> automatski bilježi sve posjete, jedinstvene posjetitelje, sesije,
 *    uređaje, preglednike i izvore prometa na tim rutama bez dodatnog koda.
 * 3. (Opcionalno) Za ključne akcije pozovite trackAnalyticsEvent(slug, 'naziv_akcije', 'opis')
 *    i dodajte domenski adapter u lib/analytics/domain-stats.ts.
 */

export interface AnalyticsProjectSpec {
  slug: string
  label: string
  shortLabel: string
  description: string
  routePrefixes: string[]
  colorHex: string
  accentHex: string
  publicUrl: string
  adminUrl?: string
  hasDomainStats: boolean
  category: 'portal' | 'javni_modul' | 'buduci_projekt'
}

export const ANALYTICS_PROJECTS: AnalyticsProjectSpec[] = [
  {
    slug: 'digitalna_knjiznica',
    label: 'Digitalna knjižnica',
    shortLabel: 'Digitalna knj.',
    description: 'Samostalni članski portal (/knjiznica) i modul za pretragu digitaliziranih knjiga i OCR stranica (/digital-library).',
    routePrefixes: ['/knjiznica', '/digital-library'],
    colorHex: '#1E3A5F',
    accentHex: '#CEA369',
    publicUrl: '/knjiznica',
    adminUrl: '/digital-library',
    hasDomainStats: true,
    category: 'portal',
  },
  {
    slug: 'karta_istrazivanja',
    label: 'Karta rodoslovnih istraživanja',
    shortLabel: 'Karta istraž.',
    description: 'Javna interaktivna karta istraživača (/karta), samoupis (/karta/prijava), izmjena (/karta/izmjena) i zahtjevi za kontakt.',
    routePrefixes: ['/karta'],
    colorHex: '#0288D1',
    accentHex: '#D97706',
    publicUrl: '/karta',
    adminUrl: '/admin/karta',
    hasDomainStats: true,
    category: 'javni_modul',
  },
  {
    slug: 'rodoslovni_indeks',
    label: 'Rodoslovni indeks',
    shortLabel: 'Indeks',
    description: 'Javna stranica s objašnjenjem Hrvatskog rodoslovnog indeksa i dostavom GEDCOM/ZIP/ostalih datoteka (/indeks).',
    routePrefixes: ['/indeks'],
    colorHex: '#7C2D12',
    accentHex: '#CEA369',
    publicUrl: '/indeks',
    adminUrl: '/admin/indeks',
    hasDomainStats: true,
    category: 'javni_modul',
  },
  {
    slug: 'treelab',
    label: 'TreeLab (vanjski alat)',
    shortLabel: 'TreeLab',
    description: 'Javna međustranica za GEDCOM alat TreeLab (/treelab) uz praćenje posjeta i odlaznih klikova na treelab.jernealogy.com.',
    routePrefixes: ['/treelab'],
    colorHex: '#0D9488',
    accentHex: '#CEA369',
    publicUrl: '/treelab',
    hasDomainStats: true,
    category: 'javni_modul',
  },
]

export const ANALYTICS_PROJECT_SLUGS = ANALYTICS_PROJECTS.map((p) => p.slug)

export function getAnalyticsProject(slug: string): AnalyticsProjectSpec | undefined {
  return ANALYTICS_PROJECTS.find((p) => p.slug === slug)
}

/**
 * Automatski prepoznaje projekt prema URL putanji (najdulji prefiks).
 * Ignorira /api/* i /admin/* rute kako se administracija ne bi miješala s posjetima korisnika.
 */
export function matchProjectByPath(pathname?: string | null): AnalyticsProjectSpec | null {
  if (!pathname) return null
  const clean = pathname.split('?')[0].split('#')[0]
  if (!clean || clean.startsWith('/api/') || clean.startsWith('/admin/')) {
    return null
  }

  let best: { spec: AnalyticsProjectSpec; len: number } | null = null
  for (const spec of ANALYTICS_PROJECTS) {
    for (const prefix of spec.routePrefixes) {
      const exact = clean === prefix
      const nested = clean.startsWith(prefix + '/')
      if (exact || nested) {
        if (!best || prefix.length > best.len) {
          best = { spec, len: prefix.length }
        }
      }
    }
  }
  return best ? best.spec : null
}
