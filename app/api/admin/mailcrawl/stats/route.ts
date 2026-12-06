import { NextRequest, NextResponse } from 'next/server'
import { db, getCampaignSettings, getDailySentCount } from '@/lib/mailcrawl/db'
import { requireMailcrawlAdmin } from '@/lib/mailcrawl/auth'

const MONTH_NAMES_HR = [
  'Sij', 'Velj', 'Ožu', 'Tra', 'Svi', 'Lip',
  'Srp', 'Kol', 'Ruj', 'Lis', 'Stu', 'Pro',
]

export async function GET(req: NextRequest) {
  const auth = requireMailcrawlAdmin(req)
  if (!auth.ok) return auth.response

  try {
    const total = (db.prepare('SELECT COUNT(*) as c FROM leads').get() as any).c
    const newCount = (db.prepare("SELECT COUNT(*) as c FROM leads WHERE status = 'new'").get() as any).c
    const draftCount = (db.prepare("SELECT COUNT(*) as c FROM leads WHERE status = 'draft_ready'").get() as any).c
    const sentCount = (db.prepare("SELECT COUNT(*) as c FROM leads WHERE status = 'sent'").get() as any).c
    const donorCount = (db.prepare("SELECT COUNT(*) as c FROM leads WHERE status = 'donor'").get() as any).c
    const rejectedCount = (db.prepare("SELECT COUNT(*) as c FROM leads WHERE status = 'rejected'").get() as any).c
    const registrySentTotal = (db.prepare('SELECT COUNT(*) as c FROM sent_registry').get() as any).c
    const optOutCount = (db.prepare('SELECT COUNT(*) as c FROM opt_out_registry').get() as any).c

    const settings = getCampaignSettings()
    const parsedTarget = parseFloat(String(settings.campaign_target_eur || '5000').replace(',', '.'))
    const targetEur = Number.isFinite(parsedTarget) && parsedTarget > 0 ? parsedTarget : 5000

    const donorRows = db
      .prepare(
        `SELECT id, member_id, status, donated_amount, donated_at, thank_you_sent_at, receipt_issued
         FROM sent_registry
         WHERE status = 'donor' OR (donated_amount != '' AND donated_amount IS NOT NULL)`
      )
      .all() as Array<{
      id: number
      member_id?: number | null
      donated_amount?: string
      donated_at?: string
      thank_you_sent_at?: string
      receipt_issued?: number
    }>

    let totalDonatedEur = 0
    let thankYouPendingCount = 0
    let receiptPendingCount = 0
    const donorBreakdown = { campaign: 0, member: 0, direct: 0 }
    const monthBuckets = new Map<string, { amount: number; count: number }>()

    const leadSourceRows = db
      .prepare("SELECT id, source, member_id FROM leads WHERE status = 'donor'")
      .all() as Array<{ id: number; source?: string; member_id?: number | null }>
    const leadSourceMap = new Map(leadSourceRows.map((l) => [Number(l.id), l]))

    const sentWithLead = db
      .prepare("SELECT id, lead_id, member_id FROM sent_registry WHERE status = 'donor'")
      .all() as Array<{ id: number; lead_id?: number; member_id?: number | null }>
    const sentLeadMap = new Map(sentWithLead.map((s) => [Number(s.id), s]))

    for (const r of donorRows) {
      const num = parseFloat(String(r.donated_amount || '0').replace(',', '.'))
      const amt = Number.isFinite(num) && num > 0 ? num : 0
      totalDonatedEur += amt

      if (!r.thank_you_sent_at) thankYouPendingCount++
      if (!r.receipt_issued) receiptPendingCount++

      const link = sentLeadMap.get(Number(r.id))
      const leadMeta = link?.lead_id ? leadSourceMap.get(Number(link.lead_id)) : undefined
      if (r.member_id || link?.member_id || leadMeta?.member_id || leadMeta?.source === 'member_direct') {
        donorBreakdown.member++
      } else if (leadMeta?.source === 'manual_direct') {
        donorBreakdown.direct++
      } else {
        donorBreakdown.campaign++
      }

      const rawDate = String(r.donated_at || '').trim()
      let monthKey = ''
      if (/^\d{4}-\d{2}/.test(rawDate)) {
        monthKey = rawDate.slice(0, 7)
      } else if (/^\d{2}\/\d{2}\/\d{4}/.test(rawDate)) {
        monthKey = `${rawDate.slice(6, 10)}-${rawDate.slice(3, 5)}`
      }
      if (monthKey) {
        const cur = monthBuckets.get(monthKey) || { amount: 0, count: 0 }
        cur.amount = Math.round((cur.amount + amt) * 100) / 100
        cur.count += 1
        monthBuckets.set(monthKey, cur)
      }
    }

    // Fallback ako postoje stari donatori samo u leads bez zapisa u sent_registry
    if (donorRows.length === 0) {
      const fallbackDonors = db
        .prepare("SELECT donated_amount FROM leads WHERE status = 'donor' AND donated_amount != ''")
        .all() as any[]
      for (const r of fallbackDonors) {
        const num = parseFloat(String(r.donated_amount).replace(',', '.'))
        if (!isNaN(num)) totalDonatedEur += num
      }
    }

    // Zadnjih 6 mjeseci za grafikon
    const now = new Date()
    const monthlyDonations: Array<{ month: string; label: string; amount: number; count: number }> = []
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(now.getFullYear(), now.getMonth() - offset, 1)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const bucket = monthBuckets.get(key) || { amount: 0, count: 0 }
      monthlyDonations.push({
        month: key,
        label: `${MONTH_NAMES_HR[d.getMonth()]} ${String(d.getFullYear()).slice(-2)}`,
        amount: bucket.amount,
        count: bucket.count,
      })
    }

    const bouncedCount =
      (db.prepare("SELECT COUNT(*) as c FROM sent_registry WHERE is_invalid_email = 1 OR delivery_status = 'bounced'").get() as any)?.c || 0
    const optedOutCount =
      (db.prepare("SELECT COUNT(*) as c FROM sent_registry WHERE delivery_status = 'opted_out'").get() as any)?.c || 0

    const cooldownDays = Math.max(1, parseInt(String(settings.resend_cooldown_days || '10'), 10) || 10)
    const maxResends = Math.max(1, parseInt(String(settings.resend_max_count || '2'), 10) || 2)
    const cooldownCutoffIso = new Date(Date.now() - cooldownDays * 24 * 60 * 60 * 1000).toISOString()
    const followUpEligibleCount =
      (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM sent_registry
             WHERE status != 'donor'
               AND is_invalid_email = 0
               AND COALESCE(delivery_status, 'sent') NOT IN ('bounced', 'opted_out', 'donated')
               AND COALESCE(send_count, 1) < ?
               AND COALESCE(NULLIF(last_sent_at_iso, ''), sent_at_iso, '') != ''
               AND COALESCE(NULLIF(last_sent_at_iso, ''), sent_at_iso) <= ?`
          )
          .get(1 + maxResends, cooldownCutoffIso) as any
      )?.c || 0

    const tierCounts = {
      A: (db.prepare("SELECT COUNT(*) as c FROM leads WHERE status NOT IN ('sent', 'donor', 'rejected') AND quality_tier = 'A'").get() as any)?.c || 0,
      B: (db.prepare("SELECT COUNT(*) as c FROM leads WHERE status NOT IN ('sent', 'donor', 'rejected') AND quality_tier = 'B'").get() as any)?.c || 0,
      C: (db.prepare("SELECT COUNT(*) as c FROM leads WHERE status NOT IN ('sent', 'donor', 'rejected') AND quality_tier = 'C'").get() as any)?.c || 0,
    }

    const byType = {
      tvrtka: (db.prepare("SELECT COUNT(*) as c FROM leads WHERE entity_type = 'tvrtka'").get() as any).c,
      obrt: (db.prepare("SELECT COUNT(*) as c FROM leads WHERE entity_type = 'obrt'").get() as any).c,
      udruga: (db.prepare("SELECT COUNT(*) as c FROM leads WHERE entity_type = 'udruga'").get() as any).c,
    }

    const parsedLimit = parseInt(String(settings.bulk_send_daily_limit || '150'), 10)
    const dailyLimit = Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 150
    const effectiveDonorCount = Math.max(donorCount, donorRows.length)
    const conversionRate =
      registrySentTotal > 0 ? Math.round((effectiveDonorCount / registrySentTotal) * 1000) / 10 : 0

    return NextResponse.json({
      total,
      newCount,
      draftCount,
      remainingCount: newCount + draftCount,
      sentCount,
      donorCount: effectiveDonorCount,
      totalDonatedEur: Math.round(totalDonatedEur * 100) / 100,
      targetEur,
      conversionRate,
      rejectedCount,
      registrySentTotal,
      optOutCount,
      bouncedCount,
      optedOutCount,
      followUpEligibleCount,
      thankYouPendingCount,
      receiptPendingCount,
      tierCounts,
      monthlyDonations,
      donorBreakdown,
      dailySentCount: getDailySentCount(),
      dailyLimit,
      serperConfigured: Boolean((settings.serper_api_key || process.env.SERPER_API_KEY || '').trim()),
      tavilyConfigured: Boolean((settings.tavily_api_key || process.env.TAVILY_API_KEY || '').trim()),
      firecrawlConfigured: Boolean((settings.firecrawl_api_key || process.env.FIRECRAWL_API_KEY || '').trim()),
      byType,
    })
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
