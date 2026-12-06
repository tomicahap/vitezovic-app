import crypto from 'crypto'

export interface UnsubscribeTokenPayload {
  e: string
  d?: string
  o?: string
  n?: string
}

function getUnsubscribeSecret(): string {
  const base =
    process.env.SESSION_SECRET ||
    process.env.MAILCRAWL_UNSUBSCRIBE_SECRET ||
    'hrd-pavao-ritter-vitezovic-mailcrawl-opt-out-2026'
  return crypto.createHash('sha256').update(`mailcrawl-unsubscribe:${base}`).digest('hex')
}

export function createUnsubscribeToken(payload: UnsubscribeTokenPayload): string {
  const cleanPayload: UnsubscribeTokenPayload = {
    e: String(payload.e || '').trim().toLowerCase(),
    d: payload.d ? String(payload.d).trim().toLowerCase() : undefined,
    o: payload.o ? String(payload.o).trim() : undefined,
    n: payload.n ? String(payload.n).trim().slice(0, 120) : undefined,
  }
  const encoded = Buffer.from(JSON.stringify(cleanPayload), 'utf8').toString('base64url')
  const sig = crypto
    .createHmac('sha256', getUnsubscribeSecret())
    .update(encoded)
    .digest('base64url')
  return `${encoded}.${sig}`
}

export function verifyUnsubscribeToken(token: string): UnsubscribeTokenPayload | null {
  try {
    const clean = String(token || '').trim()
    const parts = clean.split('.')
    if (parts.length !== 2) return null
    const [encoded, sig] = parts
    const expectedSig = crypto
      .createHmac('sha256', getUnsubscribeSecret())
      .update(encoded)
      .digest('base64url')

    const a = Buffer.from(sig, 'utf8')
    const b = Buffer.from(expectedSig, 'utf8')
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null

    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as UnsubscribeTokenPayload
    if (!parsed || !parsed.e || !parsed.e.includes('@')) return null
    return parsed
  } catch {
    return null
  }
}

export function resolvePublicUnsubscribeUrl(
  baseOrigin: string | undefined | null,
  payload: UnsubscribeTokenPayload
): string | null {
  const rawBase = String(
    baseOrigin || process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || ''
  )
    .trim()
    .replace(/\/+$/, '')
  if (!rawBase || !/^https?:\/\//i.test(rawBase)) return null
  const token = createUnsubscribeToken(payload)
  return `${rawBase}/api/public/mailcrawl/unsubscribe?token=${encodeURIComponent(token)}`
}
