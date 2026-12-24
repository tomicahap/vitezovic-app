import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { getKartaDb } from '@/lib/karta/db'
import {
  cleanCountry,
  cleanEmailInput,
  cleanWs,
  normalizeParishName,
  normalizePersonName,
  normalizePlaceName,
  normalizeSurnamesRaw,
  parseReligions,
  parseSources,
  validateSinglePlaceName,
} from '@/lib/karta/normalize'
import {
  checkRateLimit,
  getClientIp,
  getPublicBaseUrl,
  isHoneypotTriggered,
  verifyTurnstileIfConfigured,
} from '@/lib/karta/security'
import {
  sendAdminNewSubmissionNotification,
  sendResearcherSubmissionReceived,
} from '@/lib/karta/emails'
import { computeVisitorHash, recordAnalyticsEvent } from '@/lib/analytics/db'

const currentYear = new Date().getFullYear()

const entrySchema = z.object({
  country: z.string().min(1, 'Država je obavezna').max(120),
  place_name: z.string().min(1, 'Mjesto je obavezno').max(200),
  parish: z.string().max(200).optional().nullable(),
  religions: z.array(z.string()).min(1, 'Odaberite barem jednu vjeru').or(z.string().min(1)),
  surnames_raw: z.string().max(2000).optional().nullable(),
  sources: z.array(z.string()).optional().default([]),
  latitude: z.number().min(-90).max(90).optional().nullable(),
  longitude: z.number().min(-180).max(180).optional().nullable(),
})

const submissionSchema = z.object({
  first_name: z.string().min(1, 'Ime je obavezno').max(120),
  last_name: z.string().min(1, 'Prezime je obavezno').max(120),
  email: z.string().email('Unesite ispravnu e-mail adresu').max(200),
  phone: z.string().max(60).optional().nullable(),
  start_year: z.coerce
    .number()
    .int()
    .min(1940, 'Godina mora biti između 1940. i tekuće godine.')
    .max(currentYear, `Godina ne može biti veća od ${currentYear}.`),
  share_phone_allowed: z.boolean().optional().default(false),
  gdpr_consent: z.literal(true, {
    errorMap: () => ({ message: 'Privola za obradu osobnih podataka (GDPR) je obavezna.' }),
  }),
  entries: z.array(entrySchema).min(1, 'Dodajte barem jedno mjesto istraživanja.').max(50),
  turnstileToken: z.string().optional().nullable(),
  website: z.string().optional().nullable(),
  hp_field: z.string().optional().nullable(),
})

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request)
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Neispravan zahtjev.' }, { status: 400 })
    }

    if (isHoneypotTriggered(body)) {
      return NextResponse.json({ ok: true, message: 'Prijava je zaprimljena.' })
    }

    const rlIp = checkRateLimit(`karta_sub_ip:${ip}`, 10, 60 * 60 * 1000)
    if (!rlIp.allowed) {
      return NextResponse.json(
        { error: `Previše prijava s ove IP adrese. Pokušajte za ${Math.ceil(rlIp.retryAfterSec / 60)} min.` },
        { status: 429 }
      )
    }

    const parsed = submissionSchema.safeParse(body)
    if (!parsed.success) {
      const firstErr = parsed.error.issues[0]?.message || 'Provjerite unesene podatke.'
      return NextResponse.json({ error: firstErr, issues: parsed.error.issues }, { status: 400 })
    }

    const data = parsed.data
    const turnstile = await verifyTurnstileIfConfigured(data.turnstileToken, ip)
    if (!turnstile.ok) {
      return NextResponse.json({ error: turnstile.error }, { status: 400 })
    }

    const cleanEmail = cleanEmailInput(data.email)
    const rlEmail = checkRateLimit(`karta_sub_em:${cleanEmail}`, 5, 60 * 60 * 1000)
    if (!rlEmail.allowed) {
      return NextResponse.json(
        { error: 'Već ste poslali više prijava s ovom e-mail adresom u zadnjih sat vremena.' },
        { status: 429 }
      )
    }

    const cleanedPhone = cleanWs(data.phone || '') || null
    for (let i = 0; i < data.entries.length; i++) {
      const placeCheck = validateSinglePlaceName(data.entries[i].place_name)
      if (!placeCheck.valid) {
        return NextResponse.json(
          { error: `Mjesto #${i + 1}: ${placeCheck.error}` },
          { status: 400 }
        )
      }
    }
    const cleanedEntries = data.entries.map((e) => ({
      country: cleanCountry(e.country),
      place_name: normalizePlaceName(e.place_name),
      parish: normalizeParishName(e.parish || '') || null,
      religions: parseReligions(e.religions),
      surnames_raw: normalizeSurnamesRaw(e.surnames_raw || '') || null,
      sources: parseSources(e.sources || []),
      latitude: typeof e.latitude === 'number' && Number.isFinite(e.latitude) ? e.latitude : null,
      longitude: typeof e.longitude === 'number' && Number.isFinite(e.longitude) ? e.longitude : null,
    }))

    const payload = {
      first_name: normalizePersonName(data.first_name),
      last_name: normalizePersonName(data.last_name),
      email: cleanEmail,
      phone: cleanedPhone,
      start_year: data.start_year,
      share_phone_allowed: cleanedPhone ? Boolean(data.share_phone_allowed) : false,
      entries: cleanedEntries,
    }

    const db = getKartaDb()
    const gdprAt = new Date().toISOString()
    // IR- oznaka se NE dodjeljuje dok administrator ne odobri!
    const info = db
      .prepare(
        `INSERT INTO map_submissions (submission_type, researcher_id, payload_json, gdpr_consent_at, status)
         VALUES ('NEW_RESEARCHER', NULL, ?, ?, 'PENDING')`
      )
      .run(JSON.stringify(payload), gdprAt)

    const submissionId = Number(info.lastInsertRowid)
    recordAnalyticsEvent({
      projectSlug: 'karta_istrazivanja',
      eventType: 'submission_created',
      eventLabel: `Prijava #${submissionId}`,
      visitorHash: computeVisitorHash(ip, request.headers.get('user-agent') || ''),
      meta: { placesCount: payload.entries.length },
    })
    const adminUrl = `${getPublicBaseUrl(request)}/admin/karta?tab=prijave`

    await Promise.allSettled([
      sendAdminNewSubmissionNotification({
        submissionId,
        type: 'NEW_RESEARCHER',
        researcherName: `${payload.first_name} ${payload.last_name}`,
        researcherEmail: payload.email,
        placesCount: payload.entries.length,
        adminUrl,
      }),
      sendResearcherSubmissionReceived({
        email: payload.email,
        name: `${payload.first_name} ${payload.last_name}`,
        placesCount: payload.entries.length,
      }),
    ])

    return NextResponse.json({
      ok: true,
      submissionId,
      message:
        'Hvala Vam! Vaša prijava je zaprimljena i čeka odobrenje administratora. Potvrdu smo poslali na Vašu e-mail adresu.',
    })
  } catch (err: any) {
    console.error('[POST /api/karta/submissions] Greška:', err)
    return NextResponse.json(
      { error: 'Došlo je do pogreške pri spremanju prijave. Pokušajte ponovno.' },
      { status: 500 }
    )
  }
}
