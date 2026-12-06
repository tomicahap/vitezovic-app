import { NextRequest, NextResponse } from 'next/server'
import {
  getCampaignSettings,
  getDonationPublicStats,
  getLinkedLeadForSentItem,
  getSentById,
  isOptedOut,
  recordSentMail,
} from '@/lib/mailcrawl/db'
import { buildSmartFollowUpEmail } from '@/lib/mailcrawl/ai'
import { evaluateReminderEligibilityServer } from '@/lib/mailcrawl/followup-rules-server'
import { sendDonationEmail } from '@/lib/mailcrawl/mailer'
import { requireMailcrawlAdmin } from '@/lib/mailcrawl/auth'
import { assertEmailsAllowedToContact, DoNotContactBlockedError } from '@/lib/do-not-contact'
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

  try {
    const { id } = await params
    const sent = getSentById(id)
    if (!sent) {
      return NextResponse.json({ ok: false, error: 'Zapis poslanog maila nije pronađen.' }, { status: 404 })
    }

    const body = await req.json().catch(() => ({}))
    const recipient = String(
      body.recipient || body.recipient_email || body.email || sent.recipient_email || sent.email_norm || ''
    ).trim()
    const contactPerson = String(
      body.contact_person !== undefined ? body.contact_person : sent.contact_person || ''
    ).trim()
    const forceOverridePolicy = Boolean(body.forceOverridePolicy)

    const settings = getCampaignSettings()
    const eligibility = evaluateReminderEligibilityServer(
      { ...sent, recipient_email: recipient },
      settings,
      {
        ignoreCooldown: forceOverridePolicy,
        ignoreMaxResends: forceOverridePolicy,
        ignoreReplied: forceOverridePolicy,
        checkDailyLimit: true,
      }
    )

    if (!eligibility.eligible) {
      if (eligibility.isHardBlocked) {
        const status =
          eligibility.blockCode === 'donor' ||
          eligibility.blockCode === 'do_not_contact' ||
          eligibility.blockCode === 'opted_out'
            ? 403
            : 400
        return NextResponse.json(
          { ok: false, error: eligibility.blockReason, code: eligibility.blockCode, eligibility },
          { status }
        )
      }
      if (eligibility.blockCode === 'daily_limit') {
        return NextResponse.json(
          { ok: false, error: eligibility.blockReason, code: eligibility.blockCode, eligibility },
          { status: 429 }
        )
      }
      return NextResponse.json(
        { ok: false, error: eligibility.blockReason, code: eligibility.blockCode, eligibility },
        { status: 409 }
      )
    }

    if (!recipient || !recipient.includes('@')) {
      return NextResponse.json({ ok: false, error: 'Primatelj nema važeću e-mail adresu.' }, { status: 400 })
    }

    assertEmailsAllowedToContact(recipient)
    const optCheck = isOptedOut({ email: recipient, website: sent.domain_norm, oib: sent.oib })
    if (optCheck.optedOut) {
      return NextResponse.json(
        { ok: false, error: optCheck.reason || 'Subjekt je na listi odjava (Ne kontaktirati).' },
        { status: 403 }
      )
    }

    const linkedLead = getLinkedLeadForSentItem(sent)
    let subject = String(body.subject || sent.followup_subject || '').trim()
    let emailBody = String(body.emailBody || body.body || sent.followup_body || '').trim()

    if (!subject || !emailBody) {
      const fb = buildSmartFollowUpEmail(
        { ...sent, recipient_email: recipient, contact_person: contactPerson },
        settings,
        getDonationPublicStats(),
        linkedLead,
        eligibility.nextStage
      )
      if (!subject) subject = fb.subject
      if (!emailBody) emailBody = fb.body
    }

    const leadObj: Partial<Lead> = {
      ...(linkedLead || {}),
      name: sent.company_name || linkedLead?.name || 'Poštovani',
      email: recipient,
      oib: sent.oib || linkedLead?.oib || '',
      website: sent.domain_norm ? `https://${sent.domain_norm}` : linkedLead?.website || '',
      contact_person: contactPerson,
      email_subject: subject,
      email_body: emailBody,
    }

    await sendDonationEmail(leadObj, settings)

    const nowStr = new Date().toLocaleString('hr-HR')
    recordSentMail({
      leadId: sent.lead_id,
      recipientEmail: recipient,
      companyName: sent.company_name || leadObj.name || '',
      oib: sent.oib,
      website: leadObj.website,
      contactPerson,
      contactRole: leadObj.contact_role,
      subject,
      body: emailBody,
      timestamp: nowStr,
    })

    try {
      DatabaseService.insertLog({
        userId: auth.actor.id || 'system',
        userName: auth.actor.name || 'Administrator',
        userRole: auth.actor.role || 'admin',
        action: 'Poslan podsjetnik za donaciju',
        details: `Poslan ${eligibility.nextStage}. podsjetnik ne-donatoru "${sent.company_name || recipient}" na ${recipient}${forceOverridePolicy ? ' [Ručna iznimka pravila]' : ''}. Predmet: "${subject}"`,
        timestamp: new Date().toISOString(),
      })
    } catch {}

    const updatedSent = getSentById(sent.id!)
    return NextResponse.json({
      ok: true,
      message: `Osobni podsjetnik uspješno poslan na ${recipient}!`,
      sentItem: updatedSent,
    })
  } catch (err: any) {
    if (err instanceof DoNotContactBlockedError) {
      return NextResponse.json({ ok: false, error: err.message }, { status: 403 })
    }
    return NextResponse.json({ ok: false, error: err?.message || 'Greška pri slanju podsjetnika.' }, { status: 500 })
  }
}
