import 'server-only'
import type { NextRequest } from 'next/server'

const globalForRateLimit = globalThis as unknown as {
  __hrdKartaRateLimits?: Map<string, number[]>
}

function getRateLimitMap(): Map<string, number[]> {
  if (!globalForRateLimit.__hrdKartaRateLimits) {
    globalForRateLimit.__hrdKartaRateLimits = new Map()
  }
  return globalForRateLimit.__hrdKartaRateLimits
}

export function getClientIp(request: NextRequest | Request): string {
  const fwd = request.headers.get('x-forwarded-for')
  if (fwd) {
    const first = fwd.split(',')[0]?.trim()
    if (first) return first
  }
  const realIp = request.headers.get('x-real-ip')
  if (realIp) return realIp.trim()
  return 'unknown'
}

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const map = getRateLimitMap()
  const now = Date.now()
  const cutoff = now - windowMs
  const existing = (map.get(key) || []).filter((ts) => ts > cutoff)
  if (existing.length >= maxRequests) {
    const oldest = existing[0] || now
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000))
    map.set(key, existing)
    return { allowed: false, retryAfterSec }
  }
  existing.push(now)
  map.set(key, existing)

  // Povremeno počisti stare ključeve
  if (map.size > 5000) {
    for (const [k, list] of map.entries()) {
      const fresh = list.filter((ts) => ts > cutoff)
      if (fresh.length === 0) map.delete(k)
      else map.set(k, fresh)
    }
  }

  return { allowed: true, retryAfterSec: 0 }
}

export function isHoneypotTriggered(body: Record<string, any> | null | undefined): boolean {
  if (!body || typeof body !== 'object') return false
  const candidates = [body.website, body.hp_field, body.company_url, body._hp]
  return candidates.some((v) => typeof v === 'string' && v.trim().length > 0)
}

export function isTurnstileConfigured(): boolean {
  return Boolean(
    process.env.TURNSTILE_SITE_KEY?.trim() && process.env.TURNSTILE_SECRET_KEY?.trim()
  )
}

export async function verifyTurnstileIfConfigured(
  token: string | undefined | null,
  ip?: string
): Promise<{ ok: boolean; error?: string }> {
  if (!isTurnstileConfigured()) {
    return { ok: true }
  }
  const secret = process.env.TURNSTILE_SECRET_KEY!.trim()
  if (!token || !String(token).trim()) {
    return { ok: false, error: 'Molimo potvrdite sigurnosnu provjeru (Turnstile).' }
  }
  try {
    const form = new URLSearchParams()
    form.set('secret', secret)
    form.set('response', String(token).trim())
    if (ip && ip !== 'unknown') form.set('remoteip', ip)

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(8000),
    })
    const data = (await res.json()) as { success?: boolean }
    if (!data?.success) {
      return { ok: false, error: 'Sigurnosna provjera (Turnstile) nije uspjela. Pokušajte ponovno.' }
    }
    return { ok: true }
  } catch (err) {
    console.warn('[Karta Turnstile] Greška pri provjeri:', err)
    return { ok: false, error: 'Trenutno nije moguće potvrditi sigurnosnu provjeru.' }
  }
}

export const MAX_KARTA_UPLOAD_BYTES = 10 * 1024 * 1024 // 10 MB

export function validateUploadFile(
  file: File,
  allowedExtensions: string[],
  allowedMimeFragments: string[],
  maxBytes: number = MAX_KARTA_UPLOAD_BYTES
): { ok: true; safeName: string; ext: string } | { ok: false; error: string } {
  if (!file || typeof file.size !== 'number' || file.size <= 0) {
    return { ok: false, error: 'Datoteka je prazna ili nije učitana.' }
  }
  if (file.size > maxBytes) {
    return {
      ok: false,
      error: `Datoteka premašuje dopuštenu veličinu od ${Math.round(maxBytes / (1024 * 1024))} MB.`,
    }
  }
  const origName = String(file.name || 'upload').replace(/[/\\]/g, '_')
  const dotIdx = origName.lastIndexOf('.')
  const ext = dotIdx >= 0 ? origName.slice(dotIdx).toLowerCase() : ''
  if (!allowedExtensions.includes(ext)) {
    return {
      ok: false,
      error: `Nepodržana ekstenzija (${ext || 'bez ekstenzije'}). Dopušteno: ${allowedExtensions.join(', ')}`,
    }
  }
  const mime = String(file.type || '').toLowerCase()
  if (mime && mime !== 'application/octet-stream') {
    const mimeOk = allowedMimeFragments.some((frag) => mime.includes(frag))
    if (!mimeOk) {
      return {
        ok: false,
        error: `Nepodržani MIME tip datoteke (${mime}).`,
      }
    }
  }
  const safeName = origName.replace(/[^a-zA-Z0-9._\-čćžšđČĆŽŠĐ ]/g, '_').slice(0, 140)
  return { ok: true, safeName, ext }
}

export function getPublicBaseUrl(request?: NextRequest | Request): string {
  const envUrl = process.env.APP_PUBLIC_URL?.trim()
  if (envUrl) return envUrl.replace(/\/+$/, '')

  if (request) {
    const proto = request.headers.get('x-forwarded-proto') || 'https'
    const host = request.headers.get('x-forwarded-host') || request.headers.get('host')
    if (host) {
      return `${proto.split(',')[0].trim()}://${host.split(',')[0].trim()}`.replace(/\/+$/, '')
    }
    try {
      const u = new URL(request.url)
      return u.origin
    } catch {}
  }

  return 'http://localhost:3000'
}
