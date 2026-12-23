import { NextRequest, NextResponse } from 'next/server'
import { getKartaDb } from '@/lib/karta/db'
import { cleanEmailInput, cleanWs } from '@/lib/karta/normalize'
import {
  checkRateLimit,
  getClientIp,
  getPublicBaseUrl,
  isHoneypotTriggered,
  verifyTurnstileIfConfigured,
} from '@/lib/karta/security'
import { generateActionToken } from '@/lib/karta/tokens'
import { sendSelfEditTokenEmail } from '@/lib/karta/emails'

const NEUTRAL_MESSAGE =
  'Ako se unesena e-mail adresa podudara s registriranim istraživačem, na nju smo poslali poveznicu za izmjenu podataka.'

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request)
    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Neispravan zahtjev.' }, { status: 400 })
    }

    if (isHoneypotTriggered(body)) {
      return NextResponse.json({ ok: true, message: NEUTRAL_MESSAGE })
    }

    const email = cleanEmailInput(body.email)
    const irFilter = cleanWs(body.ir_code || '').toUpperCase()

    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      return NextResponse.json({ error: 'Unesite ispravnu e-mail adresu.' }, { status: 400 })
    }

    // Strogi rate-limit (max 3 zahtjeva po IP i po e-mailu u satu)
    const rlIp = checkRateLimit(`karta_edit_ip:${ip}`, 3, 60 * 60 * 1000)
    const rlEm = checkRateLimit(`karta_edit_em:${email}`, 3, 60 * 60 * 1000)
    if (!rlIp.allowed || !rlEm.allowed) {
      return NextResponse.json(
        { error: 'Prekoračen je dopušteni broj zahtjeva u sat vremena. Pokušajte kasnije.' },
        { status: 429 }
      )
    }

    const turnstile = await verifyTurnstileIfConfigured(body.turnstileToken, ip)
    if (!turnstile.ok) {
      return NextResponse.json({ error: turnstile.error }, { status: 400 })
    }

    const db = getKartaDb()
    let matches = db
      .prepare(
        `SELECT id, ir_code, first_name, last_name, email
         FROM map_researchers
         WHERE lower(email) = lower(?) AND status != 'ARCHIVED' AND COALESCE(is_deceased, 0) = 0
         ORDER BY ir_code ASC`
      )
      .all(email) as Array<{ id: number; ir_code: string; first_name: string; last_name: string; email: string }>

    if (irFilter) {
      matches = matches.filter((m) => m.ir_code.toUpperCase() === irFilter)
    }

    if (matches.length > 0) {
      const baseUrl = getPublicBaseUrl(request)
      const links = matches.map((m) => {
        const { rawToken, expiresAt } = generateActionToken('SELF_EDIT', m.id, 24, db)
        return {
          irCode: m.ir_code,
          name: `${m.first_name} ${m.last_name}`.trim(),
          editUrl: `${baseUrl}/karta/izmjena/${rawToken}`,
          expiresAtIso: expiresAt,
        }
      })

      try {
        await sendSelfEditTokenEmail({ email, links })
      } catch (mailErr) {
        console.error('[POST /api/karta/self-edit/request] Mail greška:', mailErr)
      }
    }

    // Anti-enumeration: UVIJEK ista neutralna poruka i status 200
    return NextResponse.json({
      ok: true,
      message: NEUTRAL_MESSAGE,
    })
  } catch (err: any) {
    console.error('[POST /api/karta/self-edit/request] Greška:', err)
    return NextResponse.json({ ok: true, message: NEUTRAL_MESSAGE })
  }
}
