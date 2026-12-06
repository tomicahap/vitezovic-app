import { NextRequest, NextResponse } from 'next/server'
import { requireMailcrawlAdmin } from '@/lib/mailcrawl/auth'
import {
  getCampaignSettings,
  getDonationPublicStats,
  getLinkedLeadForSentItem,
  getSentById,
  updateSentFollowUpDraft,
} from '@/lib/mailcrawl/db'
import { evaluateReminderEligibilityServer } from '@/lib/mailcrawl/followup-rules-server'
import {
  buildSmartFollowUpEmail,
  generatePersonalizedFollowUpEmail,
} from '@/lib/mailcrawl/ai'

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
    const mode = body?.mode === 'template' ? 'template' : 'ai'
    const customInstruction = String(body?.customInstruction || '').trim()

    const settings = getCampaignSettings()
    const eligibility = evaluateReminderEligibilityServer(sentItem, settings, {
      ignoreCooldown: true,
      ignoreMaxResends: true,
      ignoreReplied: true,
      checkDailyLimit: false,
    })

    if (eligibility.isHardBlocked) {
      const status =
        eligibility.blockCode === 'donor' ||
        eligibility.blockCode === 'do_not_contact' ||
        eligibility.blockCode === 'opted_out'
          ? 403
          : 400
      return NextResponse.json(
        { ok: false, error: eligibility.blockReason, code: eligibility.blockCode },
        { status }
      )
    }

    const linkedLead = getLinkedLeadForSentItem(sentItem)
    const stats = getDonationPublicStats()

    let draft: {
      subject: string
      body: string
      personalization_note: string
      used_model?: string
      fromFallback?: boolean
    }

    if (mode === 'template') {
      const fb = buildSmartFollowUpEmail(sentItem, settings, stats, linkedLead, eligibility.nextStage)
      draft = {
        ...fb,
        used_model: 'smart-followup-template',
        fromFallback: true,
      }
    } else {
      draft = await generatePersonalizedFollowUpEmail(
        sentItem,
        linkedLead,
        settings,
        customInstruction,
        {
          stage: eligibility.nextStage,
          stats,
          signal: req.signal,
        }
      )
    }

    const updated = updateSentFollowUpDraft(sentItem.id!, {
      followup_subject: draft.subject,
      followup_body: draft.body,
      followup_ai_note: draft.personalization_note,
      followup_status: 'draft_ready',
    })

    const fullEligibility = evaluateReminderEligibilityServer(updated || sentItem, settings, {
      checkDailyLimit: true,
    })

    return NextResponse.json({
      ok: true,
      item: updated,
      draft,
      eligibility: fullEligibility,
    })
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Greška pri generiranju osobnog podsjetnika.' },
      { status: 500 }
    )
  }
}
