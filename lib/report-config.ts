export type ReportSectionKey =
  | 'narrative'
  | 'trends'
  | 'membership'
  | 'finances'
  | 'donations'
  | 'events'
  | 'research'
  | 'projects_library_polls'
  | 'archive_board'
  | 'governance_hygiene'
  | 'communication_logs'

export type ReportTemplateId =
  | 'assembly'
  | 'financial'
  | 'board'
  | 'operations'
  | 'custom'

export type ReportCompareMode = 'previous' | 'yoy' | 'none'

export type ReportDatePresetId =
  | 'last30'
  | 'prevMonth'
  | 'currentQuarter'
  | 'prevQuarter'
  | 'last90'
  | 'thisYear'
  | 'lastYear'

export interface ReportSectionMeta {
  key: ReportSectionKey
  label: string
  description: string
}

export const REPORT_SECTIONS: ReportSectionMeta[] = [
  {
    key: 'narrative',
    label: 'Uvodni sažetak za zapisnik (AI / urednik)',
    description: 'Službeni narativni uvod spreman za Skupštinu, zapisnik i Ljetopis društva',
  },
  {
    key: 'trends',
    label: 'Trendovi i mjesečni grafikoni',
    description: 'Usporedba s prethodnim ili lanjskim razdobljem te mjesečna raspodjela prihoda i aktivnosti',
  },
  {
    key: 'membership',
    label: 'Članstvo, reaktivacije i matica',
    description: 'Novi članovi, reaktivirani članovi, živi statusi, dopune podataka, rođendani i pozivnice',
  },
  {
    key: 'finances',
    label: 'Članarine, naplativost i opomene',
    description: 'Uplaćene članarine, stopa naplativosti, 1. i 2. faza podsjetnika te konverzija uplata',
  },
  {
    key: 'donations',
    label: 'Donacije i lijevak kampanje',
    description: 'Prikupljene donacije (članovi i vanjski), cilj kampanje, poslani mailovi, potvrde i zahvale',
  },
  {
    key: 'events',
    label: 'Sjednice, predavanja i prisutnost',
    description: 'Održane sjednice i predavanja s brojem prisutnih članova i vanjskih gostiju',
  },
  {
    key: 'research',
    label: 'Istraživački upiti i ankete zadovoljstva',
    description: 'Zaprimljeni i zatvoreni predmeti, prosječno vrijeme rješavanja, rad po istraživačima i ocjene',
  },
  {
    key: 'projects_library_polls',
    label: 'Projekti, knjižnica (digitalizacija) i glasovanja',
    description: 'Napredak projekata, fond knjiga/časopisa, status skeniranja/autorskih prava i provedena glasovanja',
  },
  {
    key: 'archive_board',
    label: 'Arhiv kontaktiranja i obavijesti tijelima',
    description: 'Evidencija kontaktiranja članova za arhivsku građu i službene obavijesti poslane tijelima društva',
  },
  {
    key: 'governance_hygiene',
    label: 'Tijela društva, mandati i higijena podataka',
    description: 'Aktivni sastav tijela, mandati pred istekom, zabrane kontakta, adresar, linkovi i Smeće',
  },
  {
    key: 'communication_logs',
    label: 'E-pošta, nadogradnje sustava i dnevnik rada',
    description: 'Gmail statistika, poslani e-mailovi, verzije aplikacije u razdoblju i sažetak aktivnosti',
  },
]

export const DEFAULT_REPORT_SECTIONS: ReportSectionKey[] = REPORT_SECTIONS.map((s) => s.key)

export interface ReportTemplateMeta {
  id: Exclude<ReportTemplateId, 'custom'>
  label: string
  shortLabel: string
  description: string
  recommendedType: 'summary' | 'detailed'
  sections: ReportSectionKey[]
}

export const REPORT_TEMPLATES: ReportTemplateMeta[] = [
  {
    id: 'assembly',
    label: 'Opće izvješće za Skupštinu',
    shortLabel: 'Za Skupštinu',
    description: 'Cjelovito izvješće o radu svih modula društva (članstvo, financije, program, istraživanja, knjižnica, upravljanje)',
    recommendedType: 'detailed',
    sections: [...DEFAULT_REPORT_SECTIONS],
  },
  {
    id: 'financial',
    label: 'Financijsko i donatorsko izvješće',
    shortLabel: 'Financije i donacije',
    description: 'Fokus na uplate članarina, naplativost, 1./2. podsjetnike i cjeloviti lijevak donatorske kampanje',
    recommendedType: 'detailed',
    sections: ['narrative', 'trends', 'membership', 'finances', 'donations'],
  },
  {
    id: 'board',
    label: 'Izvješće Upravnog odbora',
    shortLabel: 'Upravni odbor',
    description: 'Sjednice, prisutnost, glasovanja, obavijesti tijelima, mandati, projekti i nadzor sustava',
    recommendedType: 'detailed',
    sections: [
      'narrative',
      'trends',
      'events',
      'projects_library_polls',
      'archive_board',
      'governance_hygiene',
      'communication_logs',
    ],
  },
  {
    id: 'operations',
    label: 'Operativno izvješće istraživanja i matice',
    shortLabel: 'Istraživanja i matica',
    description: 'Zaprimljeni i zatvoreni rodoslovni upiti, istraživači, ankete, arhiv kontaktiranja i dopune matice',
    recommendedType: 'detailed',
    sections: [
      'narrative',
      'membership',
      'research',
      'archive_board',
      'projects_library_polls',
    ],
  },
]

export function isSectionEnabled(
  selectedSections: ReportSectionKey[] | undefined | null,
  key: ReportSectionKey
): boolean {
  if (!selectedSections || selectedSections.length === 0) return true
  return selectedSections.includes(key)
}

export function resolveTemplateLabel(
  templateId: ReportTemplateId | string | undefined | null
): string {
  const found = REPORT_TEMPLATES.find((t) => t.id === templateId)
  if (found) return found.label
  if (templateId === 'custom') return 'Prilagođeno izvješće'
  return 'Opće izvješće o radu'
}

export function normalizeSelectedSections(raw: any): ReportSectionKey[] {
  if (!Array.isArray(raw) || raw.length === 0) return [...DEFAULT_REPORT_SECTIONS]
  const valid = new Set<ReportSectionKey>(DEFAULT_REPORT_SECTIONS)
  const filtered = raw.filter((item): item is ReportSectionKey => valid.has(item))
  return filtered.length > 0 ? filtered : [...DEFAULT_REPORT_SECTIONS]
}

function toIsoDateLocal(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function getReportDatePreset(
  preset: ReportDatePresetId,
  now: Date = new Date()
): { startDate: string; endDate: string } {
  const y = now.getFullYear()
  const m = now.getMonth() // 0-indexed

  if (preset === 'last30') {
    const start = new Date(now)
    start.setMonth(start.getMonth() - 1)
    return { startDate: toIsoDateLocal(start), endDate: toIsoDateLocal(now) }
  }
  if (preset === 'prevMonth') {
    const first = new Date(y, m - 1, 1)
    const last = new Date(y, m, 0)
    return { startDate: toIsoDateLocal(first), endDate: toIsoDateLocal(last) }
  }
  if (preset === 'currentQuarter') {
    const qStartMonth = Math.floor(m / 3) * 3
    const first = new Date(y, qStartMonth, 1)
    return { startDate: toIsoDateLocal(first), endDate: toIsoDateLocal(now) }
  }
  if (preset === 'prevQuarter') {
    const qStartMonth = Math.floor(m / 3) * 3 - 3
    const first = new Date(y, qStartMonth, 1)
    const last = new Date(y, qStartMonth + 3, 0)
    return { startDate: toIsoDateLocal(first), endDate: toIsoDateLocal(last) }
  }
  if (preset === 'last90') {
    const start = new Date(now)
    start.setDate(start.getDate() - 90)
    return { startDate: toIsoDateLocal(start), endDate: toIsoDateLocal(now) }
  }
  if (preset === 'thisYear') {
    return { startDate: `${y}-01-01`, endDate: toIsoDateLocal(now) }
  }
  return { startDate: `${y - 1}-01-01`, endDate: `${y - 1}-12-31` }
}
