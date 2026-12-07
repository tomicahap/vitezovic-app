import { NextRequest, NextResponse } from 'next/server'
import { db, getCampaignSettings, updateLead } from '@/lib/mailcrawl/db'
import { buildSmartFallbackEmail, generatePersonalizedEmailsBatch } from '@/lib/mailcrawl/ai'
import { GEMINI_MIN_INTERVAL_MS } from '@/lib/mailcrawl/gemini-rate-limiter'
import { getGeminiQuotaGuard } from '@/lib/mailcrawl/usage'
import { createNdjsonStreamResponse } from '@/lib/ndjson-stream'
import { requireMailcrawlAdmin } from '@/lib/mailcrawl/auth'
import type { Lead } from '@/lib/mailcrawl/types'

export async function POST(req: NextRequest) {
  const auth = requireMailcrawlAdmin(req)
  if (!auth.ok) return auth.response

  try {
    const body = await req.json().catch(() => ({}))
    const { ids, mode = 'gemini', stream = false } = body || {}
    const useTemplateOnly = mode === 'template'
    let leadsToProcess: Lead[] = []

    if (Array.isArray(ids) && ids.length > 0) {
      const cleanIds = ids.map((x: any) => Number(x)).filter((x: number) => Number.isFinite(x) && x > 0)
      if (cleanIds.length > 0) {
        const placeholders = cleanIds.map(() => '?').join(',')
        leadsToProcess = db
          .prepare(`SELECT * FROM leads WHERE id IN (${placeholders}) AND status NOT IN ('sent', 'donor', 'rejected')`)
          .all(...cleanIds) as Lead[]
      }
    } else {
      leadsToProcess = db.prepare("SELECT * FROM leads WHERE status = 'new'").all() as Lead[]
    }

    const settings = getCampaignSettings()
    const total = leadsToProcess.length

    const runGeneration = async (emit?: (obj: Record<string, any>) => void) => {
      let generated = 0
      let failed = 0
      let processed = 0
      let cancelled = false

      emit?.({
        type: 'start',
        total,
        skipped: 0,
        delayMs: useTemplateOnly ? 0 : GEMINI_MIN_INTERVAL_MS,
        startedAt: new Date().toISOString(),
      })

      if (useTemplateOnly) {
        for (const lead of leadsToProcess) {
          if (req.signal.aborted) {
            cancelled = true
            break
          }
          const fallback = buildSmartFallbackEmail(lead, settings)
          updateLead(lead.id!, {
            email_subject: fallback.subject,
            email_body: fallback.body,
            ai_personalization_note: fallback.personalization_note,
            status: 'draft_ready',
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
            skipped: 0,
            currentName: lead.name,
            currentEmail: lead.email || '',
          })
        }
      } else {
        // Batch generiranje (6 kontakata po Gemini pozivu, 5-6x brže uz poštivanje RPM limitera)
        const BATCH_SIZE = 6
        for (let i = 0; i < leadsToProcess.length; i += BATCH_SIZE) {
          if (req.signal.aborted) {
            cancelled = true
            break
          }
          const chunk = leadsToProcess.slice(i, i + BATCH_SIZE)
          const firstLead = chunk[0]
          const bulkQuota = getGeminiQuotaGuard('bulk')
          if (!bulkQuota.allowed) {
            for (const lead of chunk) {
              const fallback = buildSmartFallbackEmail(lead, settings)
              updateLead(lead.id!, {
                email_subject: fallback.subject,
                email_body: fallback.body,
                ai_personalization_note: `${fallback.personalization_note} (${bulkQuota.reason || 'Zaštićena operativna kvota'})`,
                status: 'draft_ready',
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
                skipped: 0,
                currentName: lead.name,
                currentEmail: lead.email || '',
                pausedReason: bulkQuota.reason || null,
              })
            }
            continue
          }
          try {
            const batchResults = await generatePersonalizedEmailsBatch(chunk, settings, {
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
                    skipped: 0,
                    currentName: `${firstLead.name} (+${Math.max(0, chunk.length - 1)})`,
                    currentEmail: firstLead.email || '',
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
                    skipped: 0,
                    currentName: `${firstLead.name} (+${Math.max(0, chunk.length - 1)})`,
                    currentEmail: firstLead.email || '',
                    pausedReason: null,
                  })
                }
              },
            })

            const resultMap = new Map(batchResults.map((r) => [r.leadId, r]))
            for (const lead of chunk) {
              const resItem = resultMap.get(Number(lead.id))
              if (resItem) {
                updateLead(lead.id!, {
                  email_subject: resItem.subject,
                  email_body: resItem.body,
                  ai_personalization_note: resItem.personalization_note,
                  status: 'draft_ready',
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
                skipped: 0,
                currentName: lead.name,
                currentEmail: lead.email || '',
                pausedReason: null,
              })
            }
          } catch (err: any) {
            if (err?.name === 'AbortError' || req.signal.aborted) {
              cancelled = true
              break
            }
            for (const lead of chunk) {
              failed++
              processed++
              emit?.({
                type: 'progress',
                total,
                processed,
                prepared: generated,
                sent: generated,
                failed,
                skipped: 0,
                currentName: lead.name,
                currentEmail: lead.email || '',
                pausedReason: null,
                lastError: `${lead.name}: ${err?.message || 'Greška'}`,
              })
            }
          }
        }
      }

      const hasExplicitIds = Array.isArray(ids) && ids.length > 0
      const message =
        total === 0
          ? hasExplicitIds
            ? 'Među odabranim kontaktima nema zapisa koji čekaju pripremu nacrta (već poslani, donatori i odbijeni se preskaču).'
            : 'Nema novih subjekata koji čekaju pripremu nacrta.'
          : `Pripremljeno ${generated} od ${total} nacrta (nijedan e-mail nije poslan).${failed > 0 ? ` Neuspjelo: ${failed}.` : ''}`

      return {
        ok: true,
        cancelled,
        generated,
        failed,
        total,
        message,
      }
    }

    if (stream) {
      return createNdjsonStreamResponse(async (emit) => {
        const res = await runGeneration(emit)
        emit({
          type: 'done',
          cancelled: res.cancelled,
          prepared: res.generated,
          sent: res.generated,
          failed: res.failed,
          skipped: 0,
          processed: res.generated + res.failed,
          total,
          finishedAt: new Date().toISOString(),
          result: res,
        })
      })
    }

    const res = await runGeneration()
    return NextResponse.json(res)
  } catch (err: any) {
    return NextResponse.json({ ok: false, error: err.message }, { status: 500 })
  }
}
