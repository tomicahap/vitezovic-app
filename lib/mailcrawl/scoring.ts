import type { Lead } from './types'

const FREEMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'yahoo.hr',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'icloud.com',
  'me.com',
  't-com.hr',
  'net.hr',
  'iskon.hr',
  'vip.hr',
  'optinet.hr',
  'a1.hr',
  'ht.hr',
  'email.t-com.hr',
  'hi.t-com.hr',
  'zg.t-com.hr',
  'inet.hr',
])

const GENERIC_ACTIVITY_PATTERNS = [
  /^opće poslovanje$/i,
  /^poslovni subjekt\b/i,
  /^subjekt pronađen u registru/i,
  /^nije specificirano$/i,
  /^ručni unos$/i,
]

function extractRootHost(urlOrDomain?: string | null): string {
  const raw = String(urlOrDomain || '').trim().toLowerCase()
  if (!raw) return ''
  try {
    const withProto = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`
    return new URL(withProto).hostname.replace(/^www\./, '')
  } catch {
    return raw.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]
  }
}

function getEmailDomain(email?: string | null): string {
  const clean = String(email || '').trim().toLowerCase()
  const idx = clean.lastIndexOf('@')
  return idx > 0 ? clean.slice(idx + 1) : ''
}

export function isFreemailDomain(domain?: string | null): boolean {
  const d = String(domain || '').trim().toLowerCase()
  if (!d) return false
  return FREEMAIL_DOMAINS.has(d)
}

export interface LeadQualityResult {
  score: number
  tier: 'A' | 'B' | 'C'
  reasons: string[]
}

/**
 * Procjenjuje kvalitetu i vjerojatnost uspješne donacijske konverzije za kontakt (0-100, razred A/B/C).
 * Čista klijentska/serverska funkcija bez pristupa bazi.
 */
export function computeLeadQuality(lead: Partial<Lead>): LeadQualityResult {
  let score = 15
  const reasons: string[] = []

  const emailDomain = getEmailDomain(lead.email)
  const webHost = extractRootHost(lead.website || lead.domain_norm)
  const isFree = isFreemailDomain(emailDomain)

  if (emailDomain && webHost && !isFree && (emailDomain === webHost || emailDomain.endsWith(`.${webHost}`) || webHost.endsWith(`.${emailDomain}`))) {
    score += 30
    reasons.push('Vlastita domena podudara se s webom (+30)')
  } else if (emailDomain && !isFree) {
    score += 10
    reasons.push('Poslovna e-mail domena (+10)')
  } else if (isFree) {
    score -= 15
    reasons.push('Besplatni freemail račun (-15)')
  }

  const contact = String(lead.contact_person || '').trim()
  if (contact.length >= 4 && /\s+/.test(contact)) {
    score += 20
    reasons.push('Poznata kontakt osoba (+20)')
  }

  const summary = String(lead.activity_summary || '').trim()
  const isGenericSummary =
    summary.length < 50 || GENERIC_ACTIVITY_PATTERNS.some((rx) => rx.test(summary))
  if (!isGenericSummary) {
    score += 20
    reasons.push('Bogat opis djelatnosti (+20)')
  }

  const cleanOib = String(lead.oib || '').trim()
  if (/^\d{11}$/.test(cleanOib)) {
    score += 15
    reasons.push('Potvrđen OIB (+15)')
  }

  const entityType = String(lead.entity_type || '').toLowerCase()
  if (entityType === 'tvrtka' || entityType === 'obrt') {
    score += 15
    reasons.push(entityType === 'tvrtka' ? 'Trgovačko društvo (+15)' : 'Obrt (+15)')
  } else if (entityType === 'udruga') {
    score -= 5
    reasons.push('Neprofitna udruga (-5)')
  }

  const name = String(lead.name || '').trim()
  if (name.length > 65 || (name.length > 0 && !name.includes(' ') && name.includes('.'))) {
    score -= 15
    reasons.push('Naziv izgleda kao web naslov ili domena (-15)')
  }

  if (Number(lead.is_hrd_member) === 1) {
    score -= 20
    reasons.push('Adresa pripada članu Društva (-20)')
  }

  const clamped = Math.max(0, Math.min(100, score))
  const tier: 'A' | 'B' | 'C' = clamped >= 70 ? 'A' : clamped >= 45 ? 'B' : 'C'

  return { score: clamped, tier, reasons }
}
