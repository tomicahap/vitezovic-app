import 'server-only'
import dns from 'dns/promises'

const MAX_MX_CACHE = 2000
const mxCache = new Map<string, boolean>()

function setCacheEntry(domain: string, valid: boolean) {
  if (mxCache.size >= MAX_MX_CACHE) {
    const firstKey = mxCache.keys().next().value
    if (firstKey) mxCache.delete(firstKey)
  }
  mxCache.set(domain, valid)
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DNS_TIMEOUT')), timeoutMs)
    promise
      .then((val) => {
        clearTimeout(timer)
        resolve(val)
      })
      .catch((err) => {
        clearTimeout(timer)
        reject(err)
      })
  })
}

const COMMON_DOMAIN_TYPOS = new Set([
  'gmail.con',
  'gmail.co',
  'gmal.com',
  'gmial.com',
  'gmaill.com',
  'gnail.com',
  'yahoo.con',
  'yaho.com',
  'hotmal.com',
  'hotmai.com',
  'outlook.con',
  'net.ht',
  't-com.ht',
  't-com.com',
])

export function isValidEmailSyntax(email: string): {
  valid: boolean
  reason?: string
  normalized: string
} {
  const raw = String(email || '').trim().toLowerCase()
  if (!raw || raw.length < 6 || raw.length > 100) {
    return { valid: false, reason: 'Neispravna duljina e-mail adrese.', normalized: raw }
  }
  if (/[\s<>()[\]\\,;:]|%20/.test(raw)) {
    return { valid: false, reason: 'E-mail sadrži nedopuštene znakove ili razmake.', normalized: raw }
  }
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}$/.test(raw)) {
    return { valid: false, reason: 'Neispravan format e-mail adrese.', normalized: raw }
  }
  if (raw.includes('..')) {
    return { valid: false, reason: 'E-mail sadrži uzastopne točke.', normalized: raw }
  }
  const [local, domain] = raw.split('@')
  if (!local || !domain || local.startsWith('.') || local.endsWith('.') || domain.startsWith('-') || domain.endsWith('-')) {
    return { valid: false, reason: 'Neispravan lokalni dio ili domena e-mail adrese.', normalized: raw }
  }
  if (COMMON_DOMAIN_TYPOS.has(domain)) {
    return { valid: false, reason: `Vjerojatan tipfeler u domeni (${domain}).`, normalized: raw }
  }
  return { valid: true, normalized: raw }
}

/**
 * Brza DNS MX / A provjera domene e-mail adrese (cache do 2000 domena, timeout 2500 ms).
 * Vraća false isključivo kad je sigurno da domena ne postoji (ENOTFOUND/ENODATA bez MX i A zapisa).
 */
export async function hasValidMailDomain(email: string): Promise<boolean> {
  const syntax = isValidEmailSyntax(email)
  if (!syntax.valid) return false

  const clean = syntax.normalized
  const atIdx = clean.lastIndexOf('@')
  if (atIdx <= 0) return false

  const domain = clean.slice(atIdx + 1)
  if (!domain || !domain.includes('.') || domain.length > 253) return false

  const cached = mxCache.get(domain)
  if (cached !== undefined) return cached

  try {
    const mxRecords = await withTimeout(dns.resolveMx(domain), 2500)
    if (Array.isArray(mxRecords) && mxRecords.length > 0) {
      setCacheEntry(domain, true)
      return true
    }
  } catch (err: any) {
    if (err?.message === 'DNS_TIMEOUT' || err?.code === 'ETIMEOUT' || err?.code === 'EAI_AGAIN') {
      // Privremeni DNS timeout ne odbacuje adresu
      return true
    }
  }

  // Fallback na A zapis (neki mali poslužitelji primaju poštu preko A zapisa bez eksplicitnog MX)
  try {
    const aRecords = await withTimeout(dns.resolve4(domain), 2000)
    if (Array.isArray(aRecords) && aRecords.length > 0) {
      setCacheEntry(domain, true)
      return true
    }
  } catch (err: any) {
    if (err?.message === 'DNS_TIMEOUT' || err?.code === 'ETIMEOUT' || err?.code === 'EAI_AGAIN') {
      return true
    }
    const code = String(err?.code || '')
    if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'NXDOMAIN' || code === 'ESERVFAIL') {
      setCacheEntry(domain, false)
      return false
    }
  }

  setCacheEntry(domain, false)
  return false
}
