import type { Lead } from './types'

export interface GroundedLeadFacts {
  cleanName: string
  entityLabel: 'tvrtka' | 'obrt' | 'udruga' | 'fizička osoba' | 'član Društva'
  verifiedActivity: string
  hasVerifiedActivity: boolean
  groundingCorpus: string
}

export interface AiDraftValidationResult {
  valid: boolean
  issues: string[]
}

const GENERIC_ACTIVITY_PHRASES = [
  'opće poslovanje',
  'poslovni subjekt',
  'subjekt pronađen u registru',
  'poslovni web',
  'ručni unos',
  'uvoz iz tablice',
  'nije specificirano',
]

/**
 * Čisti naziv subjekta od SEO/web sufiksa poput "| Početna", "- Naslovnica" itd.
 */
export function sanitizeLeadNameForEmail(rawName?: string): string {
  let name = String(rawName || '').replace(/\s+/g, ' ').trim()
  if (!name) return 'Vaša organizacija'

  name = name
    .replace(/^https?:\/\/(?:www\.)?/i, '')
    .replace(/^www\./i, '')
    .replace(
      /\s*[|\-–—•:]\s*(?:početna|naslovnica|home|kontakt|o nama|dobrodošli|fininfo|companywall|žute stranice|mojkvart|tvrtke\.hr|poslovna hrvatska|croatia\.biz).*$/i,
      ''
    )
    .replace(/^(?:početna|naslovnica|home|kontakt|o nama)\s*[|\-–—•:]\s*/i, '')
    .trim()

  if (name.length > 90) {
    name = name.split(/[|\-–—]/)[0].trim()
  }
  return name || 'Vaša organizacija'
}

/**
 * Uklanja navigacijski, GDPR/cookie i reklamni šum iz preuzetog teksta s weba
 * kako AI ne bi zaključivao pogrešne činjenice iz tehničkog teksta stranice.
 */
export function cleanScrapedContextForAi(rawText?: string, maxLen: number = 900): string {
  const normalized = String(rawText || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!normalized) return ''

  const noisePattern =
    /\b(?:kolačić\w*|cookie\w*|gdpr|pravila privatnosti|uvjeti korištenja|sva prava pridržana|all rights reserved|košarica|prijava|registracija|zaboravljena lozinka|newsletter|prijavite se na|accept all|reject all|manage consent|webshop|dodaj u košaricu|cijena s pdv)\b/i

  const segments = normalized
    .split(/(?<=[.!?|•])\s+|\s+\|\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12 && !noisePattern.test(s))

  const joined = (segments.length > 0 ? segments.join(' ') : normalized)
    .replace(/\s+/g, ' ')
    .trim()

  return joined.slice(0, maxLen)
}

export function isGenericActivityText(text?: string): boolean {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().toLowerCase()
  if (!clean || clean.length < 20) return true
  if (GENERIC_ACTIVITY_PHRASES.some((p) => clean === p)) return true
  if (/^poslovni subjekt \([^)]+\) iz djelatnosti:\s*opće poslovanje\.?$/i.test(clean)) return true
  if (/^subjekt pronađen u registru/i.test(clean)) return true
  return false
}

function resolveEntityLabel(entityType?: string): GroundedLeadFacts['entityLabel'] {
  const et = String(entityType || '').trim().toLowerCase()
  if (et === 'obrt') return 'obrt'
  if (et === 'udruga') return 'udruga'
  if (et === 'fizicka_osoba') return 'fizička osoba'
  if (et === 'clan') return 'član Društva'
  return 'tvrtka'
}

/**
 * Priprema isključivo provjerene činjenice o subjektu za AI i predloške.
 * Namjerno izostavlja mjesto/grad i ulicu kako AI ne bi nagađao ili halucinirao lokacije.
 */
export function buildGroundedLeadFacts(lead: Partial<Lead>): GroundedLeadFacts {
  const cleanName = sanitizeLeadNameForEmail(lead.name)
  const entityLabel = resolveEntityLabel(lead.entity_type)

  const catClean = cleanScrapedContextForAi(lead.activity_category, 160)
  const sumClean = cleanScrapedContextForAi(lead.activity_summary, 700)
  const rawClean = cleanScrapedContextForAi(lead.raw_scraped_text, 850)

  const parts: string[] = []
  if (catClean && !isGenericActivityText(catClean)) {
    parts.push(catClean)
  }
  if (sumClean && !isGenericActivityText(sumClean)) {
    if (!parts.some((p) => sumClean.toLowerCase().includes(p.toLowerCase()))) {
      parts.push(sumClean)
    }
  } else if (rawClean && !isGenericActivityText(rawClean)) {
    parts.push(rawClean)
  }

  const verifiedActivity = parts.join(' — ').slice(0, 850).trim()
  const hasVerifiedActivity = verifiedActivity.length >= 18

  const groundingCorpus = [
    lead.name || '',
    lead.activity_category || '',
    lead.activity_summary || '',
    lead.raw_scraped_text || '',
  ]
    .filter(Boolean)
    .join(' ')

  return {
    cleanName,
    entityLabel,
    verifiedActivity,
    hasVerifiedActivity,
    groundingCorpus,
  }
}

interface LocationRule {
  label: string
  pattern: RegExp
  allowToken: RegExp
}

const LOCATION_RULES: LocationRule[] = [
  { label: 'Zagreb', pattern: /\bzagreb(?:a|u|om|e)?\b|\bzagrebačk\w*/i, allowToken: /zagreb|zagrebačk/i },
  { label: 'Split', pattern: /\bsplit(?:a|u|om)?\b|\bsplićan\w*|\bsplitsk\w*/i, allowToken: /split|splićan/i },
  { label: 'Rijeka', pattern: /\b(?:u|iz|kroz|oko|za|od|do|prema|na)\s+rijek(?:e|u|om|a)\b|\b(?:u|iz|pri)\s+rijeci\b|\briječk\w*/i, allowToken: /rijek|rijeci|riječk/i },
  { label: 'Osijek', pattern: /\bosijek(?:a|u|om)?\b|\bosječk\w*/i, allowToken: /osijek|osječk/i },
  { label: 'Zadar', pattern: /\bzad(?:ar|ra|ru|rom)\b|\bzadarsk\w*/i, allowToken: /zadar|zadra|zadru|zadarsk/i },
  { label: 'Pula', pattern: /\b(?:u|iz|kroz|za|od|do|prema)\s+pul[aeu]\b|\b(?:u|iz|pri)\s+puli\b|\bpulsk\w*/i, allowToken: /pula|puli|pule|pulu|pulsk/i },
  { label: 'Varaždin', pattern: /\bvaraždin(?:a|u|om|sk\w*)?\b/i, allowToken: /varaždin/i },
  { label: 'Šibenik', pattern: /\bšibenik(?:a|u|om)?\b|\bšibensk\w*/i, allowToken: /šibenik|šibensk/i },
  { label: 'Dubrovnik', pattern: /\bdubrovnik(?:a|u|om)?\b|\bdubrovačk\w*/i, allowToken: /dubrovnik|dubrovačk/i },
  { label: 'Karlovac', pattern: /\bkarlov(?:ac|ca|cu|cem)\b|\bkarlovačk\w*/i, allowToken: /karlov/i },
  { label: 'Slavonski Brod', pattern: /\bslavonsk\w*\s+brod(?:a|u|om)?\b|\bbrodsk\w*/i, allowToken: /slavonsk\w*\s+brod|brodsk/i },
  { label: 'Velika Gorica', pattern: /\bvelik\w*\s+goric\w*|\bgoričk\w*/i, allowToken: /velik\w*\s+goric|goričk/i },
  { label: 'Bjelovar', pattern: /\bbjelovar(?:a|u|om|sk\w*)?\b/i, allowToken: /bjelovar/i },
  { label: 'Kaštela', pattern: /\bkaštel(?:a|ima|anski\w*)?\b/i, allowToken: /kaštel/i },
  { label: 'Samobor', pattern: /\bsamobor(?:a|u|om|sk\w*)?\b/i, allowToken: /samobor/i },
  { label: 'Vinkovci', pattern: /\bvinkov(?:ci|aca|cima|ce)\b|\bvinkovačk\w*/i, allowToken: /vinkov/i },
  { label: 'Koprivnica', pattern: /\bkoprivnic(?:a|e|i|u|om)\b|\bkoprivničk\w*/i, allowToken: /koprivni/i },
  { label: 'Đakovo', pattern: /\bđakov(?:o|a|u|om|ačk\w*)\b/i, allowToken: /đakov/i },
  { label: 'Vukovar', pattern: /\bvukovar(?:a|u|om|sk\w*)?\b/i, allowToken: /vukovar/i },
  { label: 'Čakovec', pattern: /\bčakov(?:ec|ca|cu|cem|ečk\w*)\b/i, allowToken: /čakov/i },
  { label: 'Požega', pattern: /\bpožeg(?:a|e|i|u|om)\b|\bpožešk\w*/i, allowToken: /požeg|požešk/i },
  { label: 'Zaprešić', pattern: /\bzaprešić(?:a|u|em|k\w*)?\b/i, allowToken: /zaprešić/i },
  { label: 'Sisak', pattern: /\bsis(?:ak|ka|ku|kom)\b|\bsisačk\w*/i, allowToken: /sisak|siska|sisku|sisačk/i },
  { label: 'Petrinja', pattern: /\bpetrinj(?:a|e|i|u|om|sk\w*)\b/i, allowToken: /petrinj/i },
  { label: 'Sinj', pattern: /\bsinj(?:a|u|em|sk\w*)?\b/i, allowToken: /sinj/i },
  { label: 'Solin', pattern: /\bsolin(?:a|u|om|sk\w*)?\b/i, allowToken: /solin/i },
  { label: 'Kutina', pattern: /\bkutin(?:a|e|i|u|om|sk\w*)\b/i, allowToken: /kutin/i },
  { label: 'Virovitica', pattern: /\bvirovitic(?:a|e|i|u|om)\b|\bvirovitičk\w*/i, allowToken: /viroviti/i },
  { label: 'Križevci', pattern: /\bkrižev(?:ci|aca|cima|ce|ačk\w*)\b/i, allowToken: /križev/i },
  { label: 'Makarska', pattern: /\bmakarsk(?:a|e|oj|u|om)\b/i, allowToken: /makarsk/i },
  { label: 'Rovinj', pattern: /\brovinj(?:a|u|em|sk\w*)?\b/i, allowToken: /rovinj/i },
  { label: 'Poreč', pattern: /\bporeč(?:a|u|em|k\w*)?\b/i, allowToken: /poreč/i },
  { label: 'Trogir', pattern: /\btrogir(?:a|u|om|sk\w*)?\b/i, allowToken: /trogir/i },
  { label: 'Krapina', pattern: /\bkrapin(?:a|e|i|u|om|sk\w*)\b/i, allowToken: /krapin/i },
  { label: 'Gospić', pattern: /\bgospić(?:a|u|em|k\w*)?\b/i, allowToken: /gospić/i },
  { label: 'Pazin', pattern: /\bpazin(?:a|u|om|sk\w*)?\b/i, allowToken: /pazin/i },
  { label: 'Čazma', pattern: /\bčazm(?:a|e|i|u|om|ansk\w*)\b/i, allowToken: /čazm/i },
  { label: 'Dugo Selo', pattern: /\bdug(?:o|og|om)\s+sel(?:o|a|u|om)\b/i, allowToken: /dug\w*\s+sel/i },
  { label: 'Sveta Nedelja', pattern: /\bsvet(?:a|e|oj|u|om)\s+nedelj\w*\b/i, allowToken: /svet\w*\s+nedelj/i },
  { label: 'Ivanić-Grad', pattern: /\bivanić[\s\-]grad\w*/i, allowToken: /ivanić/i },
  { label: 'Jastrebarsko', pattern: /\bjastrebarsk\w*/i, allowToken: /jastrebarsk/i },
  { label: 'Zabok', pattern: /\bzabok(?:a|u|om)?\b|\bzabočk\w*/i, allowToken: /zabok|zabočk/i },
  { label: 'Prelog', pattern: /\bprelog(?:a|u|om|šk\w*)?\b/i, allowToken: /prelog/i },
  { label: 'Mursko Središće', pattern: /\bmursk(?:o|og|om)\s+središć\w*/i, allowToken: /mursk\w*\s+središć/i },
  { label: 'Opatija', pattern: /\bopatij(?:a|e|i|u|om|sk\w*)\b/i, allowToken: /opatij/i },
  { label: 'Crikvenica', pattern: /\bcrikvenic(?:a|e|i|u|om)\b|\bcrikveničk\w*/i, allowToken: /crikvenic|crikveničk/i },
  { label: 'Umag', pattern: /\bumag(?:a|u|om)?\b|\bumašk\w*/i, allowToken: /umag|umašk/i },
  { label: 'Labin', pattern: /\blabin(?:a|u|om|sk\w*)?\b/i, allowToken: /labin/i },
  { label: 'Metković', pattern: /\bmetković(?:a|u|em|k\w*)?\b/i, allowToken: /metković/i },
  { label: 'Imotski', pattern: /\bimotsk\w*/i, allowToken: /imotsk/i },
  { label: 'Knin', pattern: /\bknin(?:a|u|om|sk\w*)?\b/i, allowToken: /knin/i },
  { label: 'Vodice', pattern: /\b(?:u|iz|kod|kraj|od|do)\s+vodic(?:ama|a|e)\b|\bvodičk\w*/i, allowToken: /vodic|vodičk/i },
  { label: 'Biograd na Moru', pattern: /\bbiograd(?:a|u|om)?(?:\s+na\s+moru)?\b/i, allowToken: /biograd/i },
  { label: 'Nova Gradiška', pattern: /\bnov(?:a|e|oj|u|om)\s+gradišk\w*/i, allowToken: /gradišk/i },
  { label: 'Našice', pattern: /\bnašic(?:a|ama|e)\b|\bnašičk\w*/i, allowToken: /našic|našičk/i },
  { label: 'Pakrac', pattern: /\bpakrac(?:a|u|om)?\b|\bpakračk\w*/i, allowToken: /pakrac|pakračk/i },
  { label: 'Daruvar', pattern: /\bdaruvar(?:a|u|om|sk\w*)?\b/i, allowToken: /daruvar/i },
  { label: 'Slatina', pattern: /\bslatin(?:a|e|i|u|om|sk\w*)\b/i, allowToken: /slatin/i },
  { label: 'Valpovo', pattern: /\bvalpov(?:o|a|u|om|ačk\w*)\b/i, allowToken: /valpov/i },
  { label: 'Ogulin', pattern: /\bogulin(?:a|u|om|sk\w*)?\b/i, allowToken: /ogulin/i },
  { label: 'Otočac', pattern: /\botoč(?:ac|ca|cu|cem|k\w*)\b/i, allowToken: /otoč/i },
  { label: 'Krk', pattern: /\b(?:u|na|s|iz|otok\w*)\s+krk(?:a|u|om)?\b|\bkrčk\w*/i, allowToken: /krk|krčk/i },
  { label: 'Kastav', pattern: /\bkast(?:av|va|vu|vom|avsk\w*)\b/i, allowToken: /kastav|kastv/i },
  // Regije
  { label: 'Dalmacija', pattern: /\bdalmacij\w*|\bdalmatinsk\w*/i, allowToken: /dalmacij|dalmatin/i },
  { label: 'Slavonija', pattern: /\bslavonij\w*|\bslavonsk\w*/i, allowToken: /slavon/i },
  { label: 'Istra', pattern: /\bistr(?:a|e|i|u|om)\b|\bistarsk\w*/i, allowToken: /\bistr|istarsk/i },
  { label: 'Zagorje', pattern: /\bzagorj\w*|\bzagorsk\w*/i, allowToken: /zagor/i },
  { label: 'Međimurje', pattern: /\bmeđimur\w*/i, allowToken: /međimur/i },
  { label: 'Podravina', pattern: /\bpodravin\w*|\bpodravsk\w*/i, allowToken: /podrav/i },
  { label: 'Lika', pattern: /\b(?:u|iz|kroz|po)\s+lic[ie]\b|\bličk\w*/i, allowToken: /lik[aeiu]|lici|ličk/i },
  { label: 'Kvarner', pattern: /\bkvarner\w*/i, allowToken: /kvarner/i },
  { label: 'Gorski kotar', pattern: /\bgorsk\w*\s+kotar\w*/i, allowToken: /gorsk\w*\s+kotar/i },
  { label: 'Primorje', pattern: /\bprimorj\w*|\bprimorsk\w*/i, allowToken: /primor/i },
  { label: 'Turopolje', pattern: /\bturopolj\w*/i, allowToken: /turopolj/i },
  { label: 'Moslavina', pattern: /\bmoslavin\w*|\bmoslavačk\w*/i, allowToken: /moslav/i },
  { label: 'Baranja', pattern: /\bbaranj\w*/i, allowToken: /baranj/i },
  { label: 'Srijem', pattern: /\bsrijem\w*/i, allowToken: /srijem/i },
  { label: 'Banovina', pattern: /\bbanovin\w*/i, allowToken: /banovin/i },
  { label: 'Kordun', pattern: /\bkordun\w*/i, allowToken: /kordun/i },
]

/**
 * Otkriva spomenuta mjesta/gradove/regije koji nisu dio naziva subjekta niti izričite upute administratora.
 */
export function detectUnauthorizedLocations(text: string, allowedContext: string = ''): string[] {
  const source = String(text || '').trim()
  if (!source) return []
  const allowed = String(allowedContext || '')
  const found = new Set<string>()

  for (const rule of LOCATION_RULES) {
    if (rule.pattern.test(source) && !rule.allowToken.test(allowed)) {
      found.add(rule.label)
    }
  }

  const genericPlaceMatches = source.matchAll(
    /\b(?:u\s+mjestu|u\s+gradu|sa\s+sjedištem\s+u|iz\s+grada|iz\s+mjesta)\s+([A-ZČĆŽŠĐ][a-zčćžšđ]+(?:\s+[A-ZČĆŽŠĐ][a-zčćžšđ]+)?)/g
  )
  for (const m of genericPlaceMatches) {
    const placeName = (m[1] || '').trim()
    if (placeName && !allowed.toLowerCase().includes(placeName.toLowerCase())) {
      found.add(placeName)
    }
  }

  if (/\bu\s+Vašem\s+(?:gradu|mjestu|kraju)\b/i.test(source) && !/grad|mjest|kraj/i.test(allowed)) {
    found.add('u Vašem gradu/mjestu')
  }

  return Array.from(found)
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Provjerava AI generirani tekst protiv halucinacija lokacija, izmišljenih godina/brojki,
 * lažne familijarnosti i nepopunjenih oznaka predloška.
 */
export function validateAiDraft(params: {
  subject: string
  text: string
  leadName?: string
  customInstruction?: string
  groundingCorpus?: string
  minWords?: number
  maxWords?: number
}): AiDraftValidationResult {
  const issues: string[] = []
  const fullOutput = `${params.subject || ''}\n${params.text || ''}`.trim()
  const allowedLocationContext = `${params.leadName || ''} ${params.customInstruction || ''}`
  const groundingAll = `${params.groundingCorpus || ''} ${params.leadName || ''} ${params.customInstruction || ''}`

  // 1. Neovlašteno spominjanje mjesta, gradova ili regija
  const unauthorizedLocs = detectUnauthorizedLocations(fullOutput, allowedLocationContext)
  if (unauthorizedLocs.length > 0) {
    issues.push(`Nedopušteno spominjanje mjesta/lokacije: ${unauthorizedLocs.join(', ')}`)
  }

  // 2. Neprovjerene godine (19xx / 20xx) i tvrdnje o godinama/desetljećima
  const yearMatches = fullOutput.match(/\b(?:19|20)\d{2}\b/g) || []
  for (const yr of yearMatches) {
    if (!groundingAll.includes(yr)) {
      issues.push(`Neprovjerena godina (${yr}) koja ne postoji u ulaznim podacima`)
    }
  }

  const durationMatches = fullOutput.matchAll(/\b(\d{1,3})\s+godin[aeu]?\b/gi)
  for (const dm of durationMatches) {
    const num = dm[1]
    if (num && !new RegExp(`\\b${escapeRegExp(num)}\\b`).test(groundingAll)) {
      issues.push(`Neprovjerena tvrdnja o trajanju (${dm[0]})`)
    }
  }

  if (
    /\b(?:višedesetljetn\w*|desetljećima|dugogodišnj\w*\s+tradicij\w*|duga\s+tradicija|generacijama\s+(?:njegujete|gradite|stvarate))\b/i.test(
      fullOutput
    ) &&
    !/\b(?:tradicij|osnovan|godin|obiteljsk|naslijeđ|generacij)/i.test(groundingAll)
  ) {
    issues.push('Neprovjerena tvrdnja o dugogodišnjoj tradiciji')
  }

  // 3. Lažna familijarnost
  if (/\b(?:prateći\s+(?:rad|vaš)|već\s+dugo\s+pratimo|dugo\s+pratimo|pomno\s+pratimo)\b/i.test(fullOutput)) {
    issues.push('Lažna familijarnost („Prateći rad…”) — izbjegavati takve tvrdnje')
  }

  // 4. Curenje predloška, JSON-a ili birokratskih fraza
  if (
    /\{\{[^}]+\}\}|\[(?:ime|prezime|tvrtk|grad|mjesto|datum|iznos|naziv)[^\]]*\]|\b(?:undefined|null|CREO)\b/i.test(
      fullOutput
    )
  ) {
    issues.push('Otkriven nepopunjen placeholder ili ostaci primjera u tekstu')
  }
  if (/[{}]/.test(fullOutput) || /"personalized_intro"|"subject"|```/i.test(fullOutput)) {
    issues.push('Otkriveno curenje sirovog JSON/markdown formata u tekstu')
  }
  if (/\b(?:subjekt\s+vaša\s+organizacija|opće\s+poslovanje|subjekt\s+pronađen\s+u\s+registru)\b/i.test(fullOutput)) {
    issues.push('Otkrivena neobrađena generička fraza iz baze')
  }
  const subjTrimmed = String(params.subject || '').trim()
  if (subjTrimmed.length > 95) {
    issues.push(`Predmet e-maila je predug (${subjTrimmed.length} znakova, preporučeno do 70)`)
  }

  // 5. Provjera duljine tijela (bez predmeta)
  const words = String(params.text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  const minW = params.minWords ?? 20
  const maxW = params.maxWords ?? 160
  if (words.length < minW) {
    issues.push(`Prekratak tekst (${words.length} riječi, minimum ${minW})`)
  } else if (words.length > maxW) {
    issues.push(`Predug tekst (${words.length} riječi, maksimum ${maxW})`)
  }

  return {
    valid: issues.length === 0,
    issues,
  }
}
