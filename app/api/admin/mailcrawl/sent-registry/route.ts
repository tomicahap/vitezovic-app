import { NextRequest, NextResponse } from 'next/server'
import {
  db,
  recordDonation,
  markSentItemInvalidEmail,
  updateSentItemEmail,
  unmarkSentItemInvalidEmail,
  updateDonationLedgerFields,
  updateSentFollowUpDraft,
} from '@/lib/mailcrawl/db'
import { requireMailcrawlAdmin } from '@/lib/mailcrawl/auth'

export async function GET(req: NextRequest) {
  const auth = requireMailcrawlAdmin(req)
  if (!auth.ok) return auth.response
  try {
    const rows = db.prepare('SELECT * FROM sent_registry ORDER BY id DESC').all()
    return NextResponse.json(rows)
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const auth = requireMailcrawlAdmin(req)
  if (!auth.ok) return auth.response
  try {
    const body = await req.json().catch(() => ({}))
    const {
      action,
      id,
      sentId,
      leadId,
      donorName,
      donatedAmount,
      donorAmount,
      donatedAt,
      donorDate,
      donationNote,
      donorNote,
      paymentMethod,
      receiptIssued,
      publicAckConsent,
      deliveryStatus,
      reason,
      newEmail,
      followupSubject,
      followupBody,
      followupAiNote,
      followupStatus,
      contactPerson,
      recipientEmail,
    } = body || {}

    const targetSentId = Number(id || sentId) || undefined

    if (action === 'record_donation') {
      const amount = donatedAmount || donorAmount
      if (!amount) {
        return NextResponse.json({ error: 'Unesite iznos donacije.' }, { status: 400 })
      }
      const res = recordDonation({
        sentId: targetSentId,
        leadId: Number(leadId) || undefined,
        donorName: donorName || '',
        donatedAmount: String(amount),
        donatedAt: donatedAt || donorDate || new Date().toISOString().split('T')[0],
        donationNote: donationNote || donorNote || '',
        paymentMethod,
        receiptIssued,
        publicAckConsent,
      })
      const updatedSent = targetSentId ? db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(targetSentId) : null
      return NextResponse.json({ ok: true, sentItem: updatedSent, res })
    }

    if (action === 'update_donation_meta') {
      if (!targetSentId) {
        return NextResponse.json({ error: 'Nedostaje ID zapisa donacije.' }, { status: 400 })
      }
      const updated = updateDonationLedgerFields(targetSentId, {
        donor_name: donorName,
        donated_amount: donatedAmount !== undefined ? String(donatedAmount) : undefined,
        donated_at: donatedAt,
        donation_note: donationNote,
        payment_method: paymentMethod,
        receipt_issued: receiptIssued,
        public_ack_consent: publicAckConsent,
      })
      if (!updated) {
        return NextResponse.json({ error: 'Zapis donacije nije pronađen.' }, { status: 404 })
      }
      return NextResponse.json({ ok: true, item: updated })
    }

    if (action === 'update_delivery_status') {
      if (!targetSentId || !deliveryStatus) {
        return NextResponse.json({ error: 'Nedostaje ID ili novi status isporuke.' }, { status: 400 })
      }
      const allowed = new Set(['sent', 'replied', 'bounced', 'opted_out', 'donated'])
      if (!allowed.has(String(deliveryStatus))) {
        return NextResponse.json({ error: 'Nevažeći status isporuke.' }, { status: 400 })
      }
      db.prepare('UPDATE sent_registry SET delivery_status = ? WHERE id = ?').run(String(deliveryStatus), targetSentId)
      const updated = db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(targetSentId)
      return NextResponse.json({ ok: true, item: updated })
    }

    if (action === 'mark_invalid_email') {
      if (!targetSentId) {
        return NextResponse.json({ error: 'Nedostaje ID zapisa.' }, { status: 400 })
      }
      const updated = markSentItemInvalidEmail(targetSentId, reason)
      return NextResponse.json({ ok: true, item: updated })
    }

    if (action === 'update_email') {
      if (!targetSentId || !newEmail) {
        return NextResponse.json({ error: 'Nedostaje ID ili nova e-mail adresa.' }, { status: 400 })
      }
      try {
        const updated = updateSentItemEmail(targetSentId, newEmail)
        return NextResponse.json({ ok: true, item: updated })
      } catch (validationErr: any) {
        return NextResponse.json({ error: validationErr.message || 'Neispravna e-mail adresa.' }, { status: 400 })
      }
    }

    if (action === 'unmark_invalid_email') {
      if (!targetSentId) {
        return NextResponse.json({ error: 'Nedostaje ID zapisa.' }, { status: 400 })
      }
      const updated = unmarkSentItemInvalidEmail(targetSentId)
      return NextResponse.json({ ok: true, item: updated })
    }

    if (action === 'save_followup_draft') {
      if (!targetSentId) {
        return NextResponse.json({ error: 'Nedostaje ID zapisa.' }, { status: 400 })
      }
      try {
        const updated = updateSentFollowUpDraft(targetSentId, {
          followup_subject: followupSubject !== undefined ? String(followupSubject) : undefined,
          followup_body: followupBody !== undefined ? String(followupBody) : undefined,
          followup_ai_note: followupAiNote !== undefined ? String(followupAiNote) : undefined,
          followup_status:
            followupStatus !== undefined
              ? String(followupStatus)
              : followupSubject && followupBody
              ? 'draft_ready'
              : undefined,
          contact_person: contactPerson !== undefined ? String(contactPerson) : undefined,
          recipient_email: recipientEmail !== undefined ? String(recipientEmail) : undefined,
        })
        if (!updated) {
          return NextResponse.json({ error: 'Zapis poslanog maila nije pronađen.' }, { status: 404 })
        }
        return NextResponse.json({ ok: true, item: updated })
      } catch (draftErr: any) {
        return NextResponse.json(
          { error: draftErr?.message || 'Greška pri spremanju nacrta podsjetnika.' },
          { status: 400 }
        )
      }
    }

    return NextResponse.json({ error: 'Nepoznata akcija.' }, { status: 400 })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
