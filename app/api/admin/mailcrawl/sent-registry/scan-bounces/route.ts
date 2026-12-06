import { NextRequest, NextResponse } from 'next/server'
import { requireMailcrawlAdmin } from '@/lib/mailcrawl/auth'
import { scanGmailBouncesForDonations } from '@/lib/mailcrawl/bounce-scanner'
import { DatabaseService } from '@/lib/database'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const auth = requireMailcrawlAdmin(req)
  if (!auth.ok) return auth.response

  try {
    const result = await scanGmailBouncesForDonations()

    try {
      DatabaseService.insertLog({
        userId: auth.actor.id || 'admin',
        userName: auth.actor.name || 'Administrator',
        userRole: auth.actor.role || 'admin',
        action: 'Skeniranje neisporučenih mailova (Donacije)',
        details: `Pregledano ${result.scannedMessages} Gmail obavijesti o neisporuci; označeno neispravnih adresa: ${result.matchedCount}.`,
        timestamp: new Date().toISOString(),
      })
    } catch {}

    return NextResponse.json({
      ok: true,
      ...result,
      message:
        result.matchedCount > 0
          ? `Pronađeno i označeno ${result.matchedCount} neisporučivih e-mail adresa (pregledano ${result.scannedMessages} obavijesti).`
          : `Pregledano ${result.scannedMessages} Gmail obavijesti — nisu pronađene nove neisporučive adrese iz registra poslanih.`,
    })
  } catch (err: any) {
    return NextResponse.json(
      {
        ok: false,
        error: err?.message || 'Nije moguće skenirati Gmail za neisporučene poruke. Provjerite Gmail Workspace postavke.',
      },
      { status: 500 }
    )
  }
}
