import { NextRequest, NextResponse } from 'next/server'
import { requireMailcrawlAdmin } from '@/lib/mailcrawl/auth'
import {
  getCampaignSettings,
  getDonationPublicStats,
  getLinkedLeadForSentItem,
  getSentById,
} from '@/lib/mailcrawl/db'
import { buildSmartFollowUpEmail } from '@/lib/mailcrawl/ai'
import { sendDonationEmail } from '@/lib/mailcrawl/mailer'
import { isGoogleWorkspaceMailConfigured } from '@/lib/mail'
import { DatabaseService } from '@/lib/database'
import type { Lead } from '@/lib/mailcrawl/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireMailcrawlAdmin(req)
  if (!auth.ok) return auth.response

  let settings: any = {}
  try {
    const { id } = await params
    const sentItem = getSentById(id)
    if (!sentItem) {
      return NextResponse.json({ ok: false, error: 'Zapis poslanog maila nije pronađen.' }, { status: 404 })
    }

    const body = await req.json().catch(() => ({}))
    settings = getCampaignSettings()
    const targetEmail = String(
      body?.testEmail || auth.actor.email || settings.sender_email || ''
    ).trim()

    if (!targetEmail || !targetEmail.includes('@')) {
      return NextResponse.json(
        { ok: false, error: 'Unesite valjanu e-mail adresu za primanje testnog podsjetnika.' },
        { status: 400 }
      )
    }

    const contactPerson = String(
      body?.contact_person !== undefined ? body.contact_person : sentItem.contact_person || ''
    ).trim()
    const recipientEmail = String(
      body?.recipient_email || sentItem.recipient_email || sentItem.email_norm || ''
    ).trim()

    let rawSubject = String(body?.subject ?? sentItem.followup_subject ?? '').trim()
    let rawBody = String(body?.body ?? sentItem.followup_body ?? '').trim()

    const linkedLead = getLinkedLeadForSentItem(sentItem)
    if (!rawSubject || !rawBody) {
      const fb = buildSmartFollowUpEmail(
        { ...sentItem, contact_person: contactPerson, recipient_email: recipientEmail },
        settings,
        getDonationPublicStats(),
        linkedLead
      )
      if (!rawSubject) rawSubject = fb.subject
      if (!rawBody) rawBody = fb.body
    }

    const testSubject = rawSubject.toUpperCase().startsWith('[TEST]')
      ? rawSubject
      : `[TEST] ${rawSubject}`

    const virtualLead: Partial<Lead> = {
      ...(linkedLead || {}),
      name: sentItem.company_name || linkedLead?.name || 'Poštovani',
      email: recipientEmail,
      oib: sentItem.oib || linkedLead?.oib || '',
      website: sentItem.domain_norm ? `https://${sentItem.domain_norm}` : linkedLead?.website || '',
      contact_person: contactPerson,
      email_subject: testSubject,
      email_body: rawBody,
    }

    await sendDonationEmail(virtualLead, settings, targetEmail)

    try {
      DatabaseService.insertLog({
        userId: auth.actor.id || 'system',
        userName: auth.actor.name || 'Administrator',
        userRole: auth.actor.role || 'admin',
        action: 'Testni podsjetnik za donaciju',
        details: `Poslan [TEST] podsjetnik (uzorak: "${sentItem.company_name || recipientEmail}") na ${targetEmail}.`,
        timestamp: new Date().toISOString(),
      })
    } catch {}

    return NextResponse.json({
      ok: true,
      testOnly: true,
      message: `Testni podsjetnik poslan je na ${targetEmail}!`,
    })
  } catch (err: any) {
    if (isGoogleWorkspaceMailConfigured()) {
      return NextResponse.json({ ok: false, error: err?.message || 'Greška pri slanju testnog podsjetnika putem Google Workspace API-ja.' }, { status: 500 })
    }
    let friendlyMessage = err?.message || 'Greška pri slanju testnog podsjetnika.'
    const host = (settings.smtp_host || '').toLowerCase()
    if (err?.code === 'EAUTH' || /535|authentication|badcredentials|invalid login/i.test(friendlyMessage)) {
      friendlyMessage = host.includes('gmail')
        ? 'Autentifikacija nije uspjela (535): Za Gmail morate koristiti „Lozinku aplikacije” (16 znakova).'
        : `Autentifikacija nije uspjela (535) za SMTP račun "${settings.smtp_user}".`
    }
    return NextResponse.json({ ok: false, error: friendlyMessage }, { status: 500 })
  }
}
