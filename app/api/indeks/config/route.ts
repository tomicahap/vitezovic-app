import { NextResponse } from 'next/server'
import { isTurnstileConfigured } from '@/lib/karta/security'
import {
  INDEKS_EMAIL_ATTACH_MAX_BYTES,
  INDEKS_EXTERNAL_URL,
  INDEKS_GUIDE_URL,
  INDEKS_MAX_FILE_BYTES,
} from '@/lib/indeks/service'

export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json(
    {
      turnstileSiteKey: isTurnstileConfigured() ? process.env.TURNSTILE_SITE_KEY || null : null,
      maxFileSizeMB: Math.round(INDEKS_MAX_FILE_BYTES / (1024 * 1024)),
      emailAttachMaxMB: Math.round(INDEKS_EMAIL_ATTACH_MAX_BYTES / (1024 * 1024)),
      externalIndexUrl: INDEKS_EXTERNAL_URL,
      guideUrl: INDEKS_GUIDE_URL,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
