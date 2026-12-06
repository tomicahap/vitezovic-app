import type { Lead } from './types'

/**
 * Automatski ispravlja i osigurava velika početna slova za zamjenice iz poštovanja u hrvatskom jeziku:
 * Vi, Vas, Vam, Vama, Vaš, Vaša, Vaše, Vašeg, Vašega, Vašem, Vašemu, Vašu, Vašim, Vašima, Vaših, Vašom.
 * Ne mijenja email adrese, URL-ove i web poveznice.
 */
export function capitalizeRespectfulPronouns(text: string): string {
  if (!text) return ''

  const pronounsMap: Record<string, string> = {
    'vi': 'Vi',
    'vas': 'Vas',
    'vam': 'Vam',
    'vama': 'Vama',
    'vaš': 'Vaš',
    'vaša': 'Vaša',
    'vase': 'Vaše',
    'vaše': 'Vaše',
    'vašeg': 'Vašeg',
    'vašega': 'Vašega',
    'vašem': 'Vašem',
    'vašemu': 'Vašemu',
    'vašu': 'Vašu',
    'vašim': 'Vašim',
    'vašima': 'Vašima',
    'vaših': 'Vaših',
    'vašom': 'Vašom',
  }

  return text.replace(/(?<![a-zA-ZčćžšđČĆŽŠĐ@./:])(vi|vas|vam|vama|vaš|vaša|vaše|vašeg|vašega|vašem|vašemu|vašu|vašim|vašima|vaših|vašom)(?![a-zA-ZčćžšđČĆŽŠĐ@./:])/gi, (match) => {
    const lower = match.toLowerCase()
    return pronounsMap[lower] || (match.charAt(0).toUpperCase() + match.slice(1))
  })
}

/**
 * Osigurava puni službeni naziv: Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”
 * bez dupliciranja kad je „Pavao Ritter Vitezović” već naveden u navodnicima („...”, "...", '...').
 */
export function normalizeOrganizationName(text: string): string {
  if (!text) return ''
  let res = text
  const lookahead = '(?!\\s*["„“”\'‚‘’«»\\-–—]?\\s*Pavao\\s+Ritter\\s+Vitezovi[ćc])'
  res = res.replace(
    new RegExp(`Hrvatskom rodoslovnom društvu${lookahead}`, 'gi'),
    'Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović”'
  )
  res = res.replace(
    new RegExp(`Hrvatsko rodoslovno društvo${lookahead}`, 'gi'),
    'Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”'
  )
  res = res.replace(
    new RegExp(`Hrvatskog rodoslovnog društva${lookahead}`, 'gi'),
    'Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”'
  )
  res = res.replace(
    new RegExp(`(?<!Hrvatskom\\s+)Rodoslovnom društvu${lookahead}`, 'gi'),
    'Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović”'
  )
  // Ukloni eventualna uzastopna ponavljanja (npr. Pavao Ritter Vitezović „Pavao Ritter Vitezović”)
  res = res.replace(
    /(["„“'«]?)\s*Pavao\s+Ritter\s+Vitezovi[ćc]\s*(["”’»]?)(?:[\s,–—\-]*)(["„“'«]?)\s*Pavao\s+Ritter\s+Vitezovi[ćc]\s*(["”’»]?)/gi,
    (_m, qOpen1, _qClose1, qOpen2) =>
      qOpen1 || qOpen2 ? '„Pavao Ritter Vitezović”' : 'Pavao Ritter Vitezović'
  )
  return res
}

const GREETING_STOP_WORDS = new Set([
  'opći', 'uvjeti', 'pravila', 'privatnosti', 'zaštita', 'podataka', 'radno', 'vrijeme',
  'hrvatska', 'zagreb', 'split', 'rijeka', 'osijek', 'društvo', 'udruga', 'obrt',
  'ime', 'prezime', 'vaše', 'tvrtke', 'je', 'naziv', 'adresa', 'poruka', 'kontakt',
  'osoba', 'podaci', 'uprava', 'telefon', 'mobitel', 'pošalji', 'upit', 'korisnik',
  'odgovorna', 'ovlaštena', 'zastupanje', 'direktor', 'vlasnik', 'predsjednik',
  'pravo', 'obrta', 'ima', 'može', 'sva', 'naš', 'tim', 'osobni', 'kolačići', 'web', 'mail',
])

const MALE_NAMES_ENDING_IN_A = new Set([
  'luka', 'nikola', 'matija', 'ilija', 'andrija', 'borna', 'saša', 'vanja', 'noa', 'toma',
  'ivica', 'jurica', 'perica', 'joza', 'peja', 'nikša', 'miša', 'sava', 'jura', 'miha', 'antica',
])

const FEMALE_NAMES_NOT_ENDING_IN_A = new Set([
  'ines', 'nives', 'iris', 'doris', 'ingrid', 'astrid', 'karmen', 'mirjam', 'dolores',
  'ester', 'ruth', 'agnez', 'judit', 'karen', 'beatrice', 'edith', 'janet', 'helen',
])

export function buildGreeting(lead: Partial<Lead>): string {
  const raw = (lead.contact_person || '').replace(/\s+/g, ' ').trim()
  if (!raw) return 'Poštovani,'

  const words = raw.split(/\s+/).filter(Boolean)
  if (words.length === 0) return 'Poštovani,'
  if (words.some((w) => GREETING_STOP_WORDS.has(w.toLowerCase()) || !/^[A-ZČĆŽŠĐa-zčćžšđ\-]+$/.test(w))) {
    return 'Poštovani,'
  }

  const firstName = words[0].toLowerCase()
  const isFemale =
    FEMALE_NAMES_NOT_ENDING_IN_A.has(firstName) ||
    (firstName.endsWith('a') && !MALE_NAMES_ENDING_IN_A.has(firstName))

  if (words.length >= 2) {
    // U hrvatskom poslovnom dopisivanju formalno se obraća s titulom + prezimenom u nominativu/vokativu
    const lastName = words[words.length - 1]
    return isFemale
      ? `Poštovana gospođo ${lastName},`
      : `Poštovani gospodine ${lastName},`
  }

  // Jedna riječ — koristi samo ako pouzdano prepoznajemo osobno ime
  if (FEMALE_NAMES_NOT_ENDING_IN_A.has(firstName)) {
    return `Poštovana ${words[0]},`
  }
  return 'Poštovani,'
}

/**
 * Uklanja eventualni dupli pozdrav na početku i završnu frazu na kraju AI-generiranog uvoda.
 */
export function stripDuplicateGreetingAndSignoff(text: string): string {
  if (!text) return ''
  let clean = text.trim()
  clean = clean.replace(
    /^(?:poštovan[iaeo]?(?:\s+(?:gospodine|gospođo|gospodo|koleg[ae]))?(?:\s+[A-ZČĆŽŠĐ][a-zčćžšđ\-]+){0,3}\s*[,!:]?\s*\n*)+/i,
    ''
  )
  clean = clean.replace(
    /\n*(?:srdačan\s+pozdrav|s\s+poštovanjem|lijep\s+pozdrav)[,.!]?\s*$/i,
    ''
  )
  return clean.trim()
}
