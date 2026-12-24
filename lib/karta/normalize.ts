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

export const KARTA_PRIMARY_COUNTRIES = [
  'Hrvatska',
  'Bosna i Hercegovina',
  'Slovenija',
  'Srbija',
  'Crna Gora',
  'Austrija',
  'Mađarska',
  'Italija',
  'Njemačka',
  'Češka',
  'Slovačka',
] as const

export const KARTA_OTHER_COUNTRIES = [
  'Albanija',
  'Argentina',
  'Australija',
  'Belgija',
  'Bjelorusija',
  'Brazil',
  'Bugarska',
  'Cipar',
  'Čile',
  'Danska',
  'Estonija',
  'Finska',
  'Francuska',
  'Grčka',
  'Irska',
  'Island',
  'Izrael',
  'Južna Afrika',
  'Kanada',
  'Kosovo',
  'Latvija',
  'Lihtenštajn',
  'Litva',
  'Luksemburg',
  'Malta',
  'Meksiko',
  'Moldavija',
  'Nizozemska',
  'Norveška',
  'Novi Zeland',
  'Poljska',
  'Portugal',
  'Rumunjska',
  'Rusija',
  'Sjeverna Makedonija',
  'Sjedinjene Američke Države',
  'Španjolska',
  'Švedska',
  'Švicarska',
  'Turska',
  'Ujedinjeno Kraljevstvo',
  'Ukrajina',
  'Urugvaj',
  'Venezuela',
  'Ostale zemlje',
] as const

export const KARTA_COUNTRY_OPTIONS: readonly string[] = [
  ...KARTA_PRIMARY_COUNTRIES,
  ...KARTA_OTHER_COUNTRIES,
]

export const SINGLE_PLACE_ERROR_MESSAGE =
  'U polje „Mjesto” nije dopušteno unositi više naziva mjesta odjednom. Za svako mjesto potrebno je unijeti zaseban unos (kliknite „Dodaj još jedno mjesto”).'

const COUNTRY_ALIAS_MAP: Record<string, string> = {
  hr: 'Hrvatska',
  hrv: 'Hrvatska',
  cro: 'Hrvatska',
  croatia: 'Hrvatska',
  'republika hrvatska': 'Hrvatska',
  rh: 'Hrvatska',
  bih: 'Bosna i Hercegovina',
  'b i h': 'Bosna i Hercegovina',
  'b.i.h.': 'Bosna i Hercegovina',
  'b. i h.': 'Bosna i Hercegovina',
  bosnia: 'Bosna i Hercegovina',
  'bosnia and herzegovina': 'Bosna i Hercegovina',
  'bosna i hercegovina': 'Bosna i Hercegovina',
  bosna: 'Bosna i Hercegovina',
  slo: 'Slovenija',
  svn: 'Slovenija',
  slovenia: 'Slovenija',
  srb: 'Srbija',
  serbia: 'Srbija',
  cg: 'Crna Gora',
  mne: 'Crna Gora',
  montenegro: 'Crna Gora',
  aut: 'Austrija',
  at: 'Austrija',
  austria: 'Austrija',
  hun: 'Mađarska',
  hu: 'Mađarska',
  hungary: 'Mađarska',
  madarska: 'Mađarska',
  madjarska: 'Mađarska',
  ita: 'Italija',
  it: 'Italija',
  italy: 'Italija',
  ger: 'Njemačka',
  deu: 'Njemačka',
  de: 'Njemačka',
  germany: 'Njemačka',
  njemacka: 'Njemačka',
  cze: 'Češka',
  cz: 'Češka',
  czechia: 'Češka',
  'czech republic': 'Češka',
  ceska: 'Češka',
  'ceska republika': 'Češka',
  svk: 'Slovačka',
  sk: 'Slovačka',
  slovakia: 'Slovačka',
  slovacka: 'Slovačka',
  usa: 'Sjedinjene Američke Države',
  us: 'Sjedinjene Američke Države',
  sad: 'Sjedinjene Američke Države',
  's.a.d.': 'Sjedinjene Američke Države',
  'united states': 'Sjedinjene Američke Države',
  'united states of america': 'Sjedinjene Američke Države',
  amerika: 'Sjedinjene Američke Države',
  uk: 'Ujedinjeno Kraljevstvo',
  gb: 'Ujedinjeno Kraljevstvo',
  'velika britanija': 'Ujedinjeno Kraljevstvo',
  engleska: 'Ujedinjeno Kraljevstvo',
  'united kingdom': 'Ujedinjeno Kraljevstvo',
  svicarska: 'Švicarska',
  switzerland: 'Švicarska',
  spanjolska: 'Španjolska',
  spain: 'Španjolska',
  svedska: 'Švedska',
  sweden: 'Švedska',
  francuska: 'Francuska',
  france: 'Francuska',
  australija: 'Australija',
  australia: 'Australija',
  kanada: 'Kanada',
  canada: 'Kanada',
  makedonija: 'Sjeverna Makedonija',
  'north macedonia': 'Sjeverna Makedonija',
  'sjeverna makedonija': 'Sjeverna Makedonija',
  'juzna afrika': 'Južna Afrika',
  'south africa': 'Južna Afrika',
  'novi zeland': 'Novi Zeland',
  'new zealand': 'Novi Zeland',
  poljska: 'Poljska',
  poland: 'Poljska',
  rumunjska: 'Rumunjska',
  romania: 'Rumunjska',
  bugarska: 'Bugarska',
  bulgaria: 'Bugarska',
  ukrajina: 'Ukrajina',
  ukraine: 'Ukrajina',
  rusija: 'Rusija',
  russia: 'Rusija',
  nizozemska: 'Nizozemska',
  netherlands: 'Nizozemska',
  holland: 'Nizozemska',
  belgija: 'Belgija',
  belgium: 'Belgija',
  danska: 'Danska',
  denmark: 'Danska',
  norveska: 'Norveška',
  norway: 'Norveška',
  finska: 'Finska',
  finland: 'Finska',
  irska: 'Irska',
  ireland: 'Irska',
  grcka: 'Grčka',
  greece: 'Grčka',
  turska: 'Turska',
  turkey: 'Turska',
  cile: 'Čile',
  chile: 'Čile',
  argentina: 'Argentina',
  brazil: 'Brazil',
  ostalo: 'Ostale zemlje',
  'ostale zemlje': 'Ostale zemlje',
  'druge zemlje': 'Ostale zemlje',
  'druga drzava': 'Ostale zemlje',
  'ostale drzave': 'Ostale zemlje',
}

const LOWERCASE_CONNECTORS = new Set([
  'na',
  'u',
  'od',
  'pod',
  'nad',
  'pri',
  'za',
  'i',
  'do',
  'iz',
  'o',
  'k',
  'ka',
  'kod',
  'po',
  'sa',
  's',
  'ili',
  'te',
  'ob',
  'am',
  'an',
  'im',
  'in',
  'a',
  'de',
  'del',
  'della',
  'di',
  'da',
  'von',
  'van',
  'der',
  'la',
  'le',
  'du',
  'des',
])

const LOWERCASE_DESCRIPTORS = new Set([
  'okolica',
  'općina',
  'opština',
  'županija',
  'nekad',
  'dio',
  'naselje',
  'susjednih',
  'mjesta',
  'rođ.',
  'rod.',
  'itd.',
  'itd',
  'dr.',
])

const LOWERCASE_SURNAME_WORDS = new Set([
  'drugi',
  'druga',
  'ostali',
  'ostala',
  'razni',
  'razna',
  'razno',
  'itd',
  'itd.',
  'dr.',
  'rođ.',
  'rod.',
])

const PRESERVED_ACRONYMS: Record<string, string> = {
  bdm: 'BDM',
  'b.d.m.': 'B.D.M.',
}

const ROMAN_NUMERAL_RE = /^(?:I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)$/i
const SV_PRECEDING_LOWER = new Set(['od', 'župa', 'zupa', 'u', 'na', 'kod', 'pri', 'pod', 'nad', 'za', 'i', 'crkva', 'kapela', 'samostan'])

const VALID_SAINT_PAIR_RE =
  /^(?:sveti|sveta|sveto|sv\.?)\s+[\p{L}-]+\s+i\s+[\p{L}-]+$/iu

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

const CANONICAL_COUNTRY_BY_NORM = new Map<string, string>()
for (const c of KARTA_COUNTRY_OPTIONS) {
  CANONICAL_COUNTRY_BY_NORM.set(normalizeHr(c), c)
}

function upperFirstHr(str: string): string {
  if (!str) return ''
  return str.charAt(0).toLocaleUpperCase('hr-HR') + str.slice(1)
}

function capitalizeSubword(raw: string): string {
  if (!raw) return ''
  const lower = raw.toLocaleLowerCase('hr-HR')
  if (PRESERVED_ACRONYMS[lower]) return PRESERVED_ACRONYMS[lower]
  // Čuva rimske brojeve samo ako su izvorno napisani kao rimski ili tipični rimski brojevi uz točku/samostalno
  const dotMatch = raw.match(/^(.*?)(\.+)$/)
  const core = dotMatch ? dotMatch[1] : raw
  const trailingDots = dotMatch ? dotMatch[2] : ''
  const coreLower = core.toLocaleLowerCase('hr-HR')
  if (core.length >= 2 && core === core.toLocaleUpperCase('hr-HR') && ROMAN_NUMERAL_RE.test(core)) {
    return core.toLocaleUpperCase('hr-HR') + trailingDots
  }
  if (ROMAN_NUMERAL_RE.test(core) && trailingDots === '.' && coreLower !== 'i') {
    return core.toLocaleUpperCase('hr-HR') + trailingDots
  }
  // Apostrofi (O'Brien, L'Aquila, D'Annunzio)
  if (core.includes("'")) {
    return (
      core
        .split("'")
        .map((part, idx) => {
          if (!part) return ''
          const pl = part.toLocaleLowerCase('hr-HR')
          if (idx === 0 && (pl === 'd' || pl === 'l' || pl === 'o' || pl === 's')) {
            return pl.toLocaleUpperCase('hr-HR')
          }
          return upperFirstHr(pl)
        })
        .join("'") + trailingDots
    )
  }
  return upperFirstHr(coreLower) + trailingDots
}

interface CapitalizeOptions {
  isFirst: boolean
  mode: 'person' | 'place' | 'parish' | 'surname'
  prevWordLower?: string
  hasFollowingWord?: boolean
}

function capitalizeToken(word: string, opts: CapitalizeOptions): string {
  if (!word) return ''
  // Sačuvaj početne/završne zagrade ili interpunkciju
  const match = word.match(/^([("„']*)(.*?)([)"“',;:]*)$/)
  if (!match) return word
  const [, prefix, inner, suffix] = match
  if (!inner) return word

  const lower = inner.toLocaleLowerCase('hr-HR')
  const startsNewSegment = opts.isFirst || prefix.includes('(')

  // Poznate kratice
  if (PRESERVED_ACRONYMS[lower]) {
    return prefix + PRESERVED_ACRONYMS[lower] + suffix
  }

  // Kratice sv. / Sv.
  if (lower === 'sv.' || lower === 'sv') {
    const useDot = inner.endsWith('.') || lower === 'sv.'
    const svLower = useDot ? 'sv.' : 'sv'
    const svUpper = useDot ? 'Sv.' : 'Sv'
    if (startsNewSegment) return prefix + svUpper + suffix
    if (opts.prevWordLower && SV_PRECEDING_LOWER.has(opts.prevWordLower.replace(/[.,;:()]/g, ''))) {
      return prefix + svLower + suffix
    }
    return prefix + svUpper + suffix
  }

  // "rođ." / "rod." / "itd." / "dr." i opisne riječi
  if (
    opts.mode === 'surname' &&
    (LOWERCASE_SURNAME_WORDS.has(lower) || LOWERCASE_DESCRIPTORS.has(lower))
  ) {
    if (!opts.isFirst || lower === 'rođ.' || lower === 'rod.' || lower === 'itd.' || lower === 'itd' || lower === 'drugi' || lower === 'druga' || lower === 'ostali' || lower === 'ostala') {
      return prefix + lower + suffix
    }
  }
  if ((opts.mode === 'place' || opts.mode === 'parish') && LOWERCASE_DESCRIPTORS.has(lower)) {
    return prefix + lower + suffix
  }

  // Prijedlozi, veznici i plemićke čestice
  if (opts.mode === 'person' || opts.mode === 'surname') {
    const nobleParticles = new Set(['von', 'van', 'de', 'di', 'da', 'del', 'della', 'der', 'la', 'le', 'du', 'des'])
    if (nobleParticles.has(lower) && opts.hasFollowingWord) {
      return prefix + lower + suffix
    }
    if (!startsNewSegment && lower === 'i' && opts.hasFollowingWord) {
      return prefix + lower + suffix
    }
  } else if (!startsNewSegment && LOWERCASE_CONNECTORS.has(lower)) {
    return prefix + lower + suffix
  }

  // Spojene crtice (Ivanić-Grad, Kloštar-Ivanić, Ana-Marija, Knežević-Lekić)
  if (inner.includes('-') && !/^-+$/.test(inner)) {
    const parts = inner.split('-').map((part) => capitalizeSubword(part))
    return prefix + parts.join('-') + suffix
  }

  // Kose crte u prezimenima (Barić/a -> Barić/a, Kovač/Kovačević -> Kovač/Kovačević)
  if (inner.includes('/')) {
    const slashParts = inner.split('/').map((part, idx) => {
      if (!part) return ''
      if (idx > 0 && part.length <= 2) {
        return part.toLocaleLowerCase('hr-HR')
      }
      return capitalizeSubword(part)
    })
    return prefix + slashParts.join('/') + suffix
  }

  return prefix + capitalizeSubword(inner) + suffix
}

function normalizePhraseWords(
  phrase: string,
  mode: 'person' | 'place' | 'parish' | 'surname',
  forceFirstWordStart = true
): string {
  const words = phrase.split(' ').filter(Boolean)
  let prevLower = ''
  return words
    .map((w, idx) => {
      const result = capitalizeToken(w, {
        isFirst: forceFirstWordStart && idx === 0,
        mode,
        prevWordLower: prevLower,
        hasFollowingWord: idx < words.length - 1,
      })
      prevLower = w.replace(/^[("„']+|[)"“',;:]+$/g, '').toLocaleLowerCase('hr-HR')
      return result
    })
    .join(' ')
}

function cleanTrailingPunctuation(s: string): string {
  // Ukloni zalutale završne zareze, točka-zareze i točke (osim skraćenice sv. / itd. / dr.)
  let out = s.replace(/[,;:\s]+$/g, '').trim()
  if (out.endsWith('.') && !/(^|\s)(sv|itd|dr|rođ|rod|st|god|br)\.?$/i.test(out)) {
    out = out.replace(/\.+$/g, '').trim()
  }
  return out
}

export function normalizePersonName(value: unknown): string {
  const s = cleanTrailingPunctuation(cleanWs(value))
  if (!s) return ''
  return normalizePhraseWords(s, 'person', true)
}

export function normalizePlaceName(value: unknown): string {
  let s = cleanWs(value)
  if (!s) return ''
  // Normaliziraj razmake oko zareza i zagrada (zbog postojećih legacy zapisa)
  s = s
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s*\(\s*/g, ' (')
    .replace(/\s*\)\s*/g, ') ')
    .replace(/\s*-\s*/g, (m) => (/\s/.test(m) ? ' - ' : '-'))
    .replace(/\s+/g, ' ')
    .trim()
  s = cleanTrailingPunctuation(s)
  if (!s) return ''

  // Ako postoji razmaknuta crtica ili zarez (legacy zapisi), svaki segment počinje velikim slovom
  const segments = s.split(/(,\s+|\s+-\s+)/)
  return segments
    .map((seg) => {
      if (seg === ', ' || seg === ' - ') return seg
      return normalizePhraseWords(seg, 'place', true)
    })
    .join('')
}

export function normalizeParishName(value: unknown): string {
  let s = cleanWs(value)
  if (!s) return ''
  s = s
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s*\(\s*/g, ' (')
    .replace(/\s*\)\s*/g, ') ')
    .replace(/\s*-\s*/g, (m) => (/\s/.test(m) ? ' - ' : '-'))
    .replace(/\s+/g, ' ')
    .trim()
  s = cleanTrailingPunctuation(s)
  if (!s) return ''

  const segments = s.split(/(,\s+|\s+-\s+)/)
  return segments
    .map((seg) => {
      if (seg === ', ' || seg === ' - ') return seg
      return normalizePhraseWords(seg, 'parish', true)
    })
    .join('')
}

export function normalizeSurnamesRaw(value: unknown): string {
  let s = cleanWs(value)
  if (!s) return ''
  // Zamijeni točka-zarez sa zarezom i ujednači razmake oko zareza/zagrada
  s = s
    .replace(/\s*;\s*/g, ', ')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s*\(\s*/g, ' (')
    .replace(/\s*\)\s*/g, ') ')
    .replace(/,+/g, ',')
    .replace(/\s*,\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^,\s*|,\s*$/g, '')
    .trim()
  if (!s) return ''

  const parts = s.split(', ').map((part) => {
    const p = part.trim()
    if (!p) return ''
    return normalizePhraseWords(p, 'surname', true)
  })
  return parts.filter(Boolean).join(', ')
}

export function cleanCountry(value: unknown): string {
  const c = cleanWs(value)
  if (!c) return ''
  const norm = normalizeHr(c)
  const canonical = CANONICAL_COUNTRY_BY_NORM.get(norm)
  if (canonical) return canonical
  const alias = COUNTRY_ALIAS_MAP[norm]
  if (alias) return alias
  return normalizePlaceName(c)
}

/**
 * Provjerava da se u polje „Mjesto” ne unosi više naziva mjesta odjednom.
 */
export function validateSinglePlaceName(value: unknown): { valid: boolean; error?: string } {
  const raw = value === null || value === undefined ? '' : String(value)
  if (!raw.trim()) return { valid: true }

  // 1. Novi red
  if (/[\r\n]/.test(raw.trim())) {
    return { valid: false, error: SINGLE_PLACE_ERROR_MESSAGE }
  }

  const s = cleanWs(raw)
  if (!s) return { valid: true }

  // 2. Explicit separators for multiple places: , ; / \ & +
  if (/[,;/\\&+]/.test(s)) {
    return { valid: false, error: SINGLE_PLACE_ERROR_MESSAGE }
  }

  // 3. Spaced hyphen or en/em dash (allows attached hyphens like Ivanić-Grad, Herceg-Novi)
  if (/\s+-\s+|[–—]/.test(s)) {
    return { valid: false, error: SINGLE_PLACE_ERROR_MESSAGE }
  }

  // 4. Descriptive multi-place phrases
  if (/\b(okolica|više\s+mjesta|vise\s+mjesta|razna\s+mjesta|ostala\s+mjesta|susjednih\s+mjesta|itd\.?|i\s+dr\.?)\b/i.test(s)) {
    return { valid: false, error: SINGLE_PLACE_ERROR_MESSAGE }
  }

  // 5. Conjunctions " ili ", " te ", " i " (except valid saint pairs like "Sveti Filip i Jakov")
  if (/\s+(ili|te)\s+/i.test(s)) {
    return { valid: false, error: SINGLE_PLACE_ERROR_MESSAGE }
  }
  if (/\s+i\s+/i.test(s) && !VALID_SAINT_PAIR_RE.test(s)) {
    return { valid: false, error: SINGLE_PLACE_ERROR_MESSAGE }
  }

  return { valid: true }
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
 * 1:1 TypeScript port logike parse_surnames iz _karta_paket/scripts/import_parser.py,
 * uz standardizaciju velikog/malog slova i razmaka.
 */
export function parseSurnames(value: unknown): { raw: string; tokens: SurnameToken[] } {
  const raw = normalizeSurnamesRaw(value)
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
            expanded.push(stem + suf.toLocaleLowerCase('hr-HR'))
          }
        } else {
          expanded.push(...sp)
        }
      } else {
        expanded.push(c)
      }
    }

    for (const fc of expanded) {
      const fcC = normalizePhraseWords(
        fc.replace(/^[.\s\-]+|[.\s\-]+$/g, '').trim(),
        'surname',
        true
      )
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
  const cleanNorm = normalizeHr(norm).replace(/\s+itd\.?$/i, '').trim()
  const cleanDisp = normalizePhraseWords(
    cleanWs(display).replace(/\s+itd\.?$/i, '').trim(),
    'surname',
    true
  )
  if (!cleanNorm || cleanNorm.length < 2) return null
  if (STATS_SURNAME_STOPWORDS.has(cleanNorm)) return null
  return { display: cleanDisp || cleanNorm, norm: cleanNorm }
}

export function cleanEmailInput(value: unknown): string {
  let s = cleanWs(value).toLowerCase()
  if (!s) return ''
  if (s.startsWith('mailto:')) s = s.slice(7).trim()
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
