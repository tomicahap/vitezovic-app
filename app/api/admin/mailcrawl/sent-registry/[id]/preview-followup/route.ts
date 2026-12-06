import { NextRequest, NextResponse } from 'next/server'
import { requireMailcrawlAdmin } from '@/lib/mailcrawl/auth'
import {
  getCampaignSettings,
  getDonationPublicStats,
  getLinkedLeadForSentItem,
  getSentById,
} from '@/lib/mailcrawl/db'
import { buildSmartFollowUpEmail } from '@/lib/mailcrawl/ai'
import { composeEmailContent } from '@/lib/mailcrawl/mailer'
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
    const sentItem = getSentById(id)
    if (!sentItem) {
      return NextResponse.json({ ok: false, error: 'Zapis poslanog maila nije pronađen.' }, { status: 404 })
    }

    const body = await req.json().catch(() => ({}))
    const settings = getCampaignSettings()
    const linkedLead = getLinkedLeadForSentItem(sentItem)

    const recipient = String(
      body?.recipient_email ?? body?.email ?? sentItem.recipient_email ?? sentItem.email_norm ?? ''
    ).trim()
    const contactPerson = String(
      body?.contact_person !== undefined ? body.contact_person : sentItem.contact_person || ''
    ).trim()

    let subject = String(body?.subject ?? sentItem.followup_subject ?? '').trim()
    let textBody = String(body?.body ?? sentItem.followup_body ?? '').trim()

    if (!subject || !textBody) {
      const fb = buildSmartFollowUpEmail(
        {
          ...sentItem,
          contact_person: contactPerson,
          recipient_email: recipient,
        },
        settings,
        getDonationPublicStats(),
        linkedLead
      )
      if (!subject) subject = fb.subject
      if (!textBody) textBody = fb.body
    }

    const virtualLead: Partial<Lead> = {
      ...(linkedLead || {}),
      name: sentItem.company_name || linkedLead?.name || 'Poštovani',
      email: recipient,
      oib: sentItem.oib || linkedLead?.oib || '',
      website: sentItem.domain_norm ? `https://${sentItem.domain_norm}` : linkedLead?.website || '',
      contact_person: contactPerson,
      email_subject: subject,
      email_body: textBody,
    }

    const { html, plainText, barcodeDataUrl } = await composeEmailContent(virtualLead, settings, false)

    const company = String(virtualLead.name || '').trim()
    let formattedTo = recipient
    if (contactPerson && company) {
      formattedTo = `${contactPerson} (${company}) <${recipient}>`
    } else if (contactPerson) {
      formattedTo = `${contactPerson} <${recipient}>`
    } else if (company) {
      formattedTo = `${company} <${recipient}>`
    }

    return NextResponse.json({
      ok: true,
      html,
      plainText,
      barcodeDataUrl,
      from: `${settings.sender_name} <${settings.sender_email}>`,
      to: formattedTo,
      subject,
      body: textBody,
    })
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Greška pri generiranju pretpregleda.' },
      { status: 500 }
    )
  }
}
