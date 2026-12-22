export const AMBIG_PLACE_RE = /[,()/\-]|kod |okolica|župa|više|razn|nepoznat|\?/i

export const STATS_SURNAME_STOPWORDS = new Set([
  'drugi',
  'druga',
  'ostali',
  'ostala',
  'itd',
  'itd.',
  'i dr',
  'i dr.',
  'razni',
  'razna',
  'razno',
])

export const KARTA_RELIGION_OPTIONS = [
  'Rimokatolička',
  'Pravoslavna',
  'Grkokatolička',
  'Evangelička',
  'Reformska / Kalvinska',
  'Židovska',
  'Islamska',
  'Ostalo',
  'Nepoznato',
]

export const KARTA_SOURCE_OPTIONS = [
  'Matične knjige',
  'Status Animarum',
  'Groblja',
  'Usmena predaja',
  'Katastar',
  'Popis stanovništva',
  'Sudski spisi',
  'Vojni spisi',
  'Ostalo',
]

export interface SurnameToken {
  display: string
  norm: string
}

export function cleanWs(value: unknown): string {
  if (value === null || value === undefined) return ''
  return String(value)
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function normalizeHr(value: unknown): string {
  const s = cleanWs(value).toLowerCase()
  if (!s) return ''
  return s
    .replace(/đ/g, 'd')
    .replace(/ž/g, 'z')
    .replace(/š/g, 's')
    .replace(/ć/g, 'c')
    .replace(/č/g, 'c')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ä/g, 'a')
    .replace(/ß/g, 'ss')
}

export function cleanCountry(value: unknown): string {
  const c = cleanWs(value)
  if (c.toLowerCase() === 'ostale zemlje') return 'Ostale zemlje'
  return c
}

export function parseSources(value: unknown): string[] {
  if (value === null || value === undefined) return []
  if (Array.isArray(value)) {
    const out: string[] = []
    const seen = new Set<string>()
    for (const item of value) {
      let p = cleanWs(item)
      if (!p) continue
      if (p.toLowerCase() === 'sudski spis') p = 'Sudski spisi'
      const k = p.toLowerCase()
      if (!seen.has(k)) {
        seen.add(k)
        out.push(p)
      }
    }
    return out
  }
  const out: string[] = []
  const seen = new Set<string>()
  for (const part of String(value).split(/[\r\n;]+/)) {
    let p = cleanWs(part)
    if (!p) continue
    if (p.toLowerCase() === 'sudski spis') p = 'Sudski spisi'
    const k = p.toLowerCase()
    if (!seen.has(k)) {
      seen.add(k)
      out.push(p)
    }
  }
  return out
}

export function parseReligions(value: unknown): string[] {
  if (value === null || value === undefined) return []
  if (Array.isArray(value)) {
    const out: string[] = []
    const seen = new Set<string>()
    for (const item of value) {
      const p = cleanWs(item)
      if (p && !seen.has(p.toLowerCase())) {
        seen.add(p.toLowerCase())
        out.push(p)
      }
    }
    return out
  }
  const out: string[] = []
  const seen = new Set<string>()
  for (const part of String(value).split(',')) {
    const p = cleanWs(part)
    if (p && !seen.has(p.toLowerCase())) {
      seen.add(p.toLowerCase())
      out.push(p)
    }
  }
  return out
}

/**
 * Pretvara razne oblike datuma (ISO, DD.MM.YYYY., DD/MM/YYYY, Excel serial) u 'YYYY-MM-DD'.
 */
export function parseHrDate(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const y = value.getUTCFullYear()
    const m = String(value.getUTCMonth() + 1).padStart(2, '0')
    const d = String(value.getUTCDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 20000 && value < 90000) {
    // Excel serial date (epoch 1899-12-30)
    const utcMs = Math.round((value - 25569) * 86400 * 1000)
    const dt = new Date(utcMs)
    if (!Number.isNaN(dt.getTime())) {
      const y = dt.getUTCFullYear()
      const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
      const d = String(dt.getUTCDate()).padStart(2, '0')
      return `${y}-${m}-${d}`
    }
  }
  const s = cleanWs(value)
  if (!s) return null

  // Excel serial passed as string
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const num = Number(s)
    if (num > 20000 && num < 90000) {
      return parseHrDate(num)
    }
  }

  const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (mIso) return `${mIso[1]}-${mIso[2]}-${mIso[3]}`

  const mHr = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})\.?$/)
  if (mHr) {
    return `${mHr[3]}-${mHr[2].padStart(2, '0')}-${mHr[1].padStart(2, '0')}`
  }

  const mSlash = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (mSlash) {
    return `${mSlash[3]}-${mSlash[2].padStart(2, '0')}-${mSlash[1].padStart(2, '0')}`
  }

  // Fallback with date string like "Mar 17, 2025" or timestamp
  const parsed = Date.parse(s)
  if (!Number.isNaN(parsed)) {
    const dt = new Date(parsed)
    const y = dt.getFullYear()
    if (y >= 1900 && y <= 2100) {
      return `${y}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
    }
  }

  return null
}

/**
 * 1:1 TypeScript port logike parse_surnames iz _karta_paket/scripts/import_parser.py.
 * Razbija zareze, " i ", segmente od >=6 riječi bez zareza, zagrade (...) i "/" varijante.
 */
export function parseSurnames(value: unknown): { raw: string; tokens: SurnameToken[] } {
  const raw = cleanWs(value).replace(/,\s*$/, '').trim()
  if (!raw) return { raw: '', tokens: [] }

  const tokens: SurnameToken[] = []
  const seen = new Set<string>()
  const expandedParts: string[] = []

  for (const rp of raw.split(/,|\s+i\s+/)) {
    const rpC = cleanWs(rp)
    if (!rpC) continue
    const words = rpC.split(/\s+/).filter(Boolean)
    if (words.length >= 6) {
      expandedParts.push(...words)
    } else {
      expandedParts.push(rpC)
    }
  }

  for (const part of expandedParts) {
    const p = cleanWs(part)
    if (!p) continue
    const cands: string[] = []
    const parens: string[] = []
    let match: RegExpExecArray | null
    const parenRe = /\(([^)]+)\)/g
    while ((match = parenRe.exec(p)) !== null) {
      parens.push(match[1])
    }
    const base = p.replace(/\([^)]*\)/g, '').trim()
    if (base) cands.push(base)
    for (const pm of parens) {
      const pmC = pm.replace(/^(rođ\.?|rod\.?)\s*/i, '').trim()
      if (pmC) cands.push(pmC)
    }

    const expanded: string[] = []
    for (const c of cands) {
      if (c.includes('/')) {
        const sp = c.split('/').map((x) => x.trim()).filter(Boolean)
        if (sp.length >= 2 && sp.slice(1).every((x) => x.length <= 2)) {
          const stem = sp[0]
          expanded.push(stem)
          for (const suf of sp.slice(1)) {
            expanded.push(stem + suf)
          }
        } else {
          expanded.push(...sp)
        }
      } else {
        expanded.push(c)
      }
    }

    for (const fc of expanded) {
      const fcC = fc.replace(/^[.\s\-]+|[.\s\-]+$/g, '').trim()
      const nrm = normalizeHr(fcC)
      if (nrm && !seen.has(nrm)) {
        seen.add(nrm)
        tokens.push({ display: fcC, norm: nrm })
      }
    }
  }

  return { raw, tokens }
}

/**
 * Čisti token prezimena za javnu statistiku top prezimena:
 * uklanja sufiks " itd" / " itd." te preskače generičke riječi (drugi, druga, ostali, ostala, itd).
 */
export function cleanSurnameForStats(display: string, norm: string): { display: string; norm: string } | null {
  let cleanNorm = normalizeHr(norm).replace(/\s+itd\.?$/i, '').trim()
  let cleanDisp = cleanWs(display).replace(/\s+itd\.?$/i, '').trim()
  if (!cleanNorm || cleanNorm.length < 2) return null
  if (STATS_SURNAME_STOPWORDS.has(cleanNorm)) return null
  return { display: cleanDisp || cleanNorm, norm: cleanNorm }
}

export function cleanEmailInput(value: unknown): string {
  let s = cleanWs(value).toLowerCase()
  if (!s) return ''
  // Ukloni eventualne mailto: prefikse
  if (s.startsWith('mailto:')) s = s.slice(7).trim()
  // Ako sadrži razmak ili %20, uzmi prvi email-like token ako postoji
  const m = s.match(/[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+/)
  return m ? m[0].toLowerCase() : s
}

export function escapeHtmlText(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

export function formatIsoDateToDMY(iso?: string | null): string {
  if (!iso) return '—'
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return String(iso)
  return `${m[3]}/${m[2]}/${m[1]}`
}
