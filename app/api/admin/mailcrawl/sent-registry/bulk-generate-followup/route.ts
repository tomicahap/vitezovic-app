import { NextRequest, NextResponse } from 'next/server'
import { requireMailcrawlAdmin } from '@/lib/mailcrawl/auth'
import {
  db,
  getCampaignSettings,
  getDonationPublicStats,
  getLinkedLeadForSentItem,
  updateSentFollowUpDraft,
} from '@/lib/mailcrawl/db'
import { evaluateReminderEligibilityServer } from '@/lib/mailcrawl/followup-rules-server'
import {
  buildSmartFollowUpEmail,
  generatePersonalizedFollowUpsBatch,
} from '@/lib/mailcrawl/ai'
import { GEMINI_MIN_INTERVAL_MS } from '@/lib/mailcrawl/gemini-rate-limiter'
import { getGeminiQuotaGuard } from '@/lib/mailcrawl/usage'
import { createNdjsonStreamResponse } from '@/lib/ndjson-stream'
import type { Lead, SentRegistryItem } from '@/lib/mailcrawl/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const auth = requireMailcrawlAdmin(req)
  if (!auth.ok) return auth.response

  try {
    const body = await req.json().catch(() => ({}))
    const {
      ids,
      mode = 'ai',
      onlyEligible = true,
      overwriteExisting = false,
      customInstruction = '',
      stream = true,
    } = body || {}

    const useTemplateOnly = mode === 'template'
    let rawRows: SentRegistryItem[] = []
    if (Array.isArray(ids) && ids.length > 0) {
      const cleanIds = ids.map((x: any) => Number(x)).filter((x: number) => Number.isFinite(x) && x > 0)
      if (cleanIds.length > 0) {
        const placeholders = cleanIds.map(() => '?').join(',')
        rawRows = db
          .prepare(`SELECT * FROM sent_registry WHERE id IN (${placeholders})`)
          .all(...cleanIds) as SentRegistryItem[]
      }
    } else {
      rawRows = db
        .prepare("SELECT * FROM sent_registry WHERE COALESCE(status, 'sent') != 'donor' ORDER BY id DESC")
        .all() as SentRegistryItem[]
    }

    const settings = getCampaignSettings()
    const stats = getDonationPublicStats()

    let skippedBlocked = 0
    let skippedExistingDraft = 0
    const entries: Array<{ item: SentRegistryItem; lead: Partial<Lead> | null; stage: number }> = []

    for (const row of rawRows) {
      const elig = evaluateReminderEligibilityServer(row, settings, {
        ignoreCooldown: !onlyEligible,
        ignoreMaxResends: !onlyEligible,
        ignoreReplied: !onlyEligible,
        checkDailyLimit: false,
      })

      if (elig.isHardBlocked || (onlyEligible && !elig.eligible)) {
        skippedBlocked++
        continue
      }

      if (!overwriteExisting && elig.hasSavedDraft && row.followup_status === 'draft_ready') {
        skippedExistingDraft++
        continue
      }

      entries.push({
        item: row,
        lead: getLinkedLeadForSentItem(row),
        stage: elig.nextStage,
      })
    }

    const total = entries.length

    const runBatch = async (emit?: (obj: Record<string, any>) => void) => {
      let generated = 0
      let failed = 0
      let processed = 0
      let cancelled = false

      emit?.({
        type: 'start',
        total,
        skipped: skippedBlocked + skippedExistingDraft,
        delayMs: useTemplateOnly ? 0 : GEMINI_MIN_INTERVAL_MS,
        startedAt: new Date().toISOString(),
      })

      if (useTemplateOnly) {
        for (const entry of entries) {
          if (req.signal.aborted) {
            cancelled = true
            break
          }
          const fb = buildSmartFollowUpEmail(entry.item, settings, stats, entry.lead, entry.stage)
          updateSentFollowUpDraft(entry.item.id!, {
            followup_subject: fb.subject,
            followup_body: fb.body,
            followup_ai_note: fb.personalization_note,
            followup_status: 'draft_ready',
          })
          generated++
          processed++
          emit?.({
            type: 'progress',
            total,
            processed,
            prepared: generated,
            sent: generated,
            failed,
            skipped: skippedBlocked + skippedExistingDraft,
            currentName: entry.item.company_name || entry.item.email_norm,
            currentEmail: entry.item.recipient_email || entry.item.email_norm,
          })
        }
      } else {
        const BATCH_SIZE = 6
        for (let i = 0; i < entries.length; i += BATCH_SIZE) {
          if (req.signal.aborted) {
            cancelled = true
            break
          }
          const chunk = entries.slice(i, i + BATCH_SIZE)
          const first = chunk[0].item
          const bulkQuota = getGeminiQuotaGuard('bulk')
          if (!bulkQuota.allowed) {
            for (const entry of chunk) {
              const fb = buildSmartFollowUpEmail(entry.item, settings, stats, entry.lead, entry.stage)
              updateSentFollowUpDraft(entry.item.id!, {
                followup_subject: fb.subject,
                followup_body: fb.body,
                followup_ai_note: `${fb.personalization_note} (${bulkQuota.reason || 'Zaštićena operativna kvota'})`,
                followup_status: 'draft_ready',
              })
              generated++
              processed++
              emit?.({
                type: 'progress',
                total,
                processed,
                prepared: generated,
                sent: generated,
                failed,
                skipped: skippedBlocked + skippedExistingDraft,
                currentName: entry.item.company_name || entry.item.email_norm,
                currentEmail: entry.item.recipient_email || entry.item.email_norm,
                pausedReason: bulkQuota.reason || null,
              })
            }
            continue
          }

          try {
            const batchResults = await generatePersonalizedFollowUpsBatch(chunk, settings, {
              customInstruction: String(customInstruction || '').trim(),
              stats,
              signal: req.signal,
              onRateLimitStatus: (evt) => {
                if (
                  evt.phase === 'queued' ||
                  evt.phase === 'pacing' ||
                  evt.phase === 'window_wait' ||
                  evt.phase === 'retry_429'
                ) {
                  emit?.({
                    type: 'progress',
                    total,
                    processed,
                    prepared: generated,
                    sent: generated,
                    failed,
                    skipped: skippedBlocked + skippedExistingDraft,
                    currentName: `${first.company_name || first.email_norm} (+${Math.max(0, chunk.length - 1)})`,
                    currentEmail: first.recipient_email || first.email_norm,
                    pausedReason: evt.message,
                  })
                } else if (evt.phase === 'running') {
                  emit?.({
                    type: 'progress',
                    total,
                    processed,
                    prepared: generated,
                    sent: generated,
                    failed,
                    skipped: skippedBlocked + skippedExistingDraft,
                    currentName: `${first.company_name || first.email_norm} (+${Math.max(0, chunk.length - 1)})`,
                    currentEmail: first.recipient_email || first.email_norm,
                    pausedReason: null,
                  })
                }
              },
            })

            const resultMap = new Map(batchResults.map((r) => [r.sentId, r]))
            for (const entry of chunk) {
              const resItem = resultMap.get(Number(entry.item.id))
              if (resItem) {
                updateSentFollowUpDraft(entry.item.id!, {
                  followup_subject: resItem.subject,
                  followup_body: resItem.body,
                  followup_ai_note: resItem.personalization_note,
                  followup_status: 'draft_ready',
                })
                generated++
              } else {
                failed++
              }
              processed++
              emit?.({
                type: 'progress',
                total,
                processed,
                prepared: generated,
                sent: generated,
                failed,
                skipped: skippedBlocked + skippedExistingDraft,
                currentName: entry.item.company_name || entry.item.email_norm,
                currentEmail: entry.item.recipient_email || entry.item.email_norm,
                pausedReason: null,
              })
            }
          } catch (err: any) {
            if (err?.name === 'AbortError' || req.signal.aborted) {
              cancelled = true
              break
            }
            for (const entry of chunk) {
              failed++
              processed++
              emit?.({
                type: 'progress',
                total,
                processed,
                prepared: generated,
                sent: generated,
                failed,
                skipped: skippedBlocked + skippedExistingDraft,
                currentName: entry.item.company_name || entry.item.email_norm,
                currentEmail: entry.item.recipient_email || entry.item.email_norm,
                pausedReason: null,
                lastError: `${entry.item.company_name || entry.item.email_norm}: ${err?.message || 'Greška'}`,
              })
            }
          }
        }
      }

      const message =
        total === 0
          ? `Nema novih ne-donatora za pripremu nacrta podsjetnika (preskočeno blokiranih/nepodobnih: ${skippedBlocked}, već s nacrtom: ${skippedExistingDraft}).`
          : `Pripremljeno ${generated} osobnih nacrta podsjetnika (nijedan e-mail nije poslan).`

      return {
        ok: true,
        cancelled,
        generated,
        failed,
        skipped: skippedBlocked + skippedExistingDraft,
        total,
        message,
      }
    }

    if (stream) {
      return createNdjsonStreamResponse(async (emit) => {
        const res = await runBatch(emit)
        emit({
          type: 'done',
          cancelled: res.cancelled,
          prepared: res.generated,
          sent: res.generated,
          failed: res.failed,
          skipped: res.skipped,
          processed: res.generated + res.failed,
          total,
          finishedAt: new Date().toISOString(),
          result: res,
        })
      })
    }

    const res = await runBatch()
    return NextResponse.json(res)
  } catch (err: any) {
    return NextResponse.json(
      { ok: false, error: err?.message || 'Greška pri skupnoj pripremi podsjetnika.' },
      { status: 500 }
    )
  }
}
