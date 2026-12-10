import { NextRequest, NextResponse } from 'next/server'
import {
  applyKwicExcerpts,
  buildBookOccurrencesSummary,
  checkUserDailyBookIndexQuota,
  generateCombinedContextOverview,
  getBookIndexConfig,
  matchCatalogForSearchResults,
  normalizeBookMatchKey,
  normalizeSearchResultItem,
  openBookIndexSearchStream,
  recordBookIndexSearchUsage,
  stripCroatianDiacritics,
  type BookIndexSearchMode,
} from '@/lib/book-index-server'
import { requireModuleAccess } from '@/lib/module-auth-server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function normalizeModeParam(raw?: string | null): BookIndexSearchMode {
  const v = String(raw || '').trim().toLowerCase()
  if (v === 'exact' || v === 'descriptive') return v
  return 'auto'
}

function clampSimParam(val: unknown, fallback = 60): number {
  const n = Number(val)
  if (!Number.isFinite(n)) return fallback
  return Math.max(35, Math.min(95, Math.round(n)))
}

async function runUpstreamPass(params: {
  query: string
  mode: BookIndexSearchMode
  minSimilarity: number
  limit: number
  callerUserRef: string
  onProgress?: (percent: number, message: string) => void
}): Promise<any> {
  const payloadText = JSON.stringify({
    query: params.query,
    mode: params.mode,
    min_similarity: params.minSimilarity,
    limit: params.limit,
  })

  const upstream = await openBookIndexSearchStream(payloadText, params.callerUserRef)
  if (!upstream.ok || !upstream.body) {
    const errText = await upstream.text().catch(() => '')
    let detail = `Servis pretrage vratio status ${upstream.status}.`
    try {
      const parsed = JSON.parse(errText)
      if (parsed?.detail) detail = String(parsed.detail)
    } catch {
      if (errText.trim()) detail = errText.slice(0, 200)
    }
    throw new Error(detail)
  }

  const reader = upstream.body.getReader()
  const decoder = new TextDecoder('utf-8')
  let buffer = ''
  let resultData: any = null

  const processLine = (line: string) => {
    const clean = line.trim()
    if (!clean) return
    let ev: any
    try {
      ev = JSON.parse(clean)
    } catch {
      return
    }
    if (ev?.type === 'progress') {
      params.onProgress?.(Number(ev.percent ?? 25), String(ev.message ?? 'Pretražujem...'))
    } else if (ev?.type === 'result' && ev?.data) {
      resultData = ev.data
    } else if (ev?.type === 'error') {
      throw new Error(ev?.detail || 'Greška prilikom pretrage na AI servisu.')
    }
  }

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''
    for (const line of lines) processLine(line)
  }

  const tail = buffer + decoder.decode()
  if (tail.trim()) processLine(tail)

  if (!resultData) {
    throw new Error('AI servis nije vratio završni rezultat pretrage.')
  }
  return resultData
}

function filterBySelectedBooks(
  results: any[],
  bookCodes: string[],
  bookTitles: string[]
): any[] {
  if (bookCodes.length === 0 && bookTitles.length === 0) return results
  const codeSet = new Set(bookCodes.map((c) => c.trim().toLowerCase()).filter(Boolean))
  const titleSet = new Set(bookTitles.map((t) => normalizeBookMatchKey(t)).filter(Boolean))

  return results.filter((item) => {
    const itemCode = String(item?.book_code || '').trim().toLowerCase()
    const itemTitle = normalizeBookMatchKey(item?.book_title || item?.title || '')
    if (itemCode && codeSet.has(itemCode)) return true
    if (itemTitle && titleSet.has(itemTitle)) return true
    return false
  })
}

export async function POST(request: NextRequest) {
  const auth = requireModuleAccess(request, 'ai_library')
  if (!auth.ok) {
    return NextResponse.json(
      { detail: auth.error || 'Nemate ovlast za korištenje AI Knjižnice.' },
      { status: auth.status }
    )
  }

  const cfg = getBookIndexConfig()
  if (!cfg.enabled) {
    return NextResponse.json(
      { detail: 'AI Knjižnica trenutno je onemogućena u postavkama sustava.' },
      { status: 503 }
    )
  }
  if (!cfg.apiUrl) {
    return NextResponse.json(
      {
        detail:
          'Book Index servis još nije povezan. Administrator može upisati URL u Postavke → Integracije.',
      },
      { status: 503 }
    )
  }

  const callerUserRef = String(
    auth.actor.email || auth.actor.name || auth.actor.id || 'user'
  )
  const isAdmin = auth.actor.role === 'admin'
  const quota = checkUserDailyBookIndexQuota(auth.actor.id, callerUserRef, isAdmin)
  if (!quota.allowed) {
    return NextResponse.json(
      {
        detail: `Dosegli ste dnevni limit upita za AI Knjižnicu (${quota.usedToday}/${quota.dailyLimit}). Pokušajte ponovno sutra ili se obratite administratoru.`,
      },
      { status: 429 }
    )
  }

  let parsedReq: {
    query?: string
    mode?: string
    min_similarity?: number
    limit?: number
    book_codes?: string[]
    book_titles?: string[]
  } = {}
  try {
    parsedReq = await request.json()
  } catch {
    return NextResponse.json({ detail: 'Neispravan zahtjev.' }, { status: 400 })
  }

  const rawQuery = String(parsedReq.query || '').trim()
  if (rawQuery.length < 2) {
    return NextResponse.json(
      { detail: 'Upišite najmanje 2 znaka za pretragu.' },
      { status: 400 }
    )
  }

  const requestedMode = normalizeModeParam(parsedReq.mode || cfg.defaultMode)
  const requestedSim = clampSimParam(parsedReq.min_similarity, cfg.defaultMinSimilarity)
  const bookCodes = Array.isArray(parsedReq.book_codes)
    ? parsedReq.book_codes.map((c) => String(c || '').trim()).filter(Boolean)
    : []
  const bookTitles = Array.isArray(parsedReq.book_titles)
    ? parsedReq.book_titles.map((t) => String(t || '').trim()).filter(Boolean)
    : []
  const bookFilterActive = bookCodes.length > 0 || bookTitles.length > 0
  const passLimit = bookFilterActive
    ? 30
    : Math.max(5, Math.min(25, Math.trunc(Number(parsedReq.limit ?? 10) || 10)))

  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const sendEvent = (obj: any) => {
        controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`))
      }

      const startedAt = Date.now()

      try {
        sendEvent({
          type: 'progress',
          percent: 12,
          message:
            requestedMode === 'descriptive'
              ? 'Pokrećem opisnu pretragu sadržaja knjiga...'
              : requestedMode === 'exact'
                ? 'Tražim točan pojam u indeksiranim knjigama...'
                : 'Pretražujem indeksirane knjige...',
        })

        let activeData = await runUpstreamPass({
          query: rawQuery,
          mode: requestedMode,
          minSimilarity: requestedSim,
          limit: passLimit,
          callerUserRef,
          onProgress: (pct, msg) => {
            sendEvent({
              type: 'progress',
              percent: Math.min(68, Math.max(15, Math.round(pct * 0.7))),
              message: msg,
            })
          },
        })

        let activeResults = filterBySelectedBooks(
          Array.isArray(activeData?.results) ? activeData.results : [],
          bookCodes,
          bookTitles
        )
        let activeMode: BookIndexSearchMode = requestedMode
        let activeSim: number = requestedSim
        let fallbackApplied = false
        let fallbackNote: string | null = null

        const unfilteredFirstCount = Array.isArray(activeData?.results)
          ? activeData.results.length
          : 0

        if (activeResults.length === 0) {
          const fallbackSteps: Array<{
            query: string
            mode: BookIndexSearchMode
            sim: number
            progressMsg: string
            note: string
          }> = []

          const strippedQuery = stripCroatianDiacritics(rawQuery)
          const hasDiacritics = strippedQuery !== rawQuery

          if (requestedMode === 'descriptive') {
            if (requestedSim > 35 || Number(activeData?.filtered_out_count ?? 0) > 0) {
              fallbackSteps.push({
                query: rawQuery,
                mode: 'descriptive',
                sim: 35,
                progressMsg: 'Širim opisnu pretragu na prag sličnosti ≥ 35%...',
                note: `Za opisni upit nije bilo pogodaka iznad ${requestedSim}%, pa je automatski primijenjen širi prag (≥ 35%).`,
              })
            }
            fallbackSteps.push({
              query: rawQuery,
              mode: 'auto',
              sim: 35,
              progressMsg: 'Pokušavam hibridni način pretrage radi pronalaska konteksta...',
              note: 'Opisni način nije vratio izravan rezultat, pa je sustav automatski proširio pretragu na hibridni način (≥ 35%) kako bi pronašao relevantni kontekst.',
            })
            if (hasDiacritics) {
              fallbackSteps.push({
                query: strippedQuery,
                mode: 'auto',
                sim: 35,
                progressMsg: 'Provjeravam i varijantu bez dijakritičkih znakova...',
                note: 'Sustav je automatski uključio i pretragu bez hrvatskih dijakritičkih znakova (OCR varijanta) na pragu ≥ 35%.',
              })
            }
          } else if (requestedMode === 'exact') {
            const lowerSim = Math.min(requestedSim, 40)
            fallbackSteps.push({
              query: rawQuery,
              mode: 'auto',
              sim: lowerSim,
              progressMsg: 'Širim točnu pretragu na hibridni kontekst knjiga...',
              note: `Točno podudaranje nije dalo rezultat u načinu „Točan podatak”, pa je sustav automatski prebacio na hibridnu pretragu (≥ ${lowerSim}%) radi pronalaska konteksta.`,
            })
            if (hasDiacritics) {
              fallbackSteps.push({
                query: strippedQuery,
                mode: 'auto',
                sim: 35,
                progressMsg: 'Provjeravam OCR varijantu bez dijakritičkih znakova...',
                note: 'Sustav je automatski uključio hibridnu pretragu bez dijakritičkih znakova (≥ 35%) radi mogućih razlika u skeniranom tekstu.',
              })
            } else if (lowerSim > 35) {
              fallbackSteps.push({
                query: rawQuery,
                mode: 'auto',
                sim: 35,
                progressMsg: 'Dodatno snižavam prag sličnosti na 35%...',
                note: 'Sustav je automatski snizio prag na ≥ 35% u hibridnom načinu kako bi pronašao širi kontekst pojma.',
              })
            }
          } else {
            if (requestedSim > 35) {
              fallbackSteps.push({
                query: rawQuery,
                mode: 'auto',
                sim: 35,
                progressMsg: 'Širim pretragu na prag sličnosti ≥ 35%...',
                note: `Nije bilo rezultata iznad ${requestedSim}%, pa je prag automatski snižen na ≥ 35%.`,
              })
            }
            if (hasDiacritics) {
              fallbackSteps.push({
                query: strippedQuery,
                mode: 'auto',
                sim: 35,
                progressMsg: 'Provjeravam varijantu bez dijakritičkih znakova...',
                note: 'Sustav je automatski proširio pretragu bez dijakritičkih znakova (≥ 35%).',
              })
            }
          }

          for (let i = 0; i < fallbackSteps.length; i++) {
            const step = fallbackSteps[i]
            sendEvent({
              type: 'progress',
              percent: Math.min(82, 70 + i * 5),
              message: step.progressMsg,
            })

            try {
              const candidateData = await runUpstreamPass({
                query: step.query,
                mode: step.mode,
                minSimilarity: step.sim,
                limit: passLimit,
                callerUserRef,
              })
              const candidateResults = filterBySelectedBooks(
                Array.isArray(candidateData?.results) ? candidateData.results : [],
                bookCodes,
                bookTitles
              )
              if (candidateResults.length > 0) {
                activeData = candidateData
                activeResults = candidateResults
                activeMode = step.mode
                activeSim = step.sim
                fallbackApplied = true
                fallbackNote = step.note
                break
              }
            } catch {
              // Nastavi sa sljedećim fallback korakom ako pojedini prolaz ne uspije
            }
          }

          if (activeResults.length === 0 && bookFilterActive && unfilteredFirstCount > 0) {
            fallbackNote = `U općoj bazi pronađeno je ${unfilteredFirstCount} pogodaka, ali nijedan nije u trenutno odabranim knjigama.`
          }
        }

        sendEvent({
          type: 'progress',
          percent: 85,
          message: 'Pripremam izvatke konteksta i poveznice na katalog...',
        })

        const normalizedItems = activeResults.map((item) => normalizeSearchResultItem(item))
        const withKwic = applyKwicExcerpts(rawQuery, normalizedItems)
        const enrichedWithCatalog = matchCatalogForSearchResults(withKwic)
        const occurrences = buildBookOccurrencesSummary(enrichedWithCatalog)

        let aiOverview: {
          summary: string
          model: string
          cached: boolean
          usage: { inputTokens: number; outputTokens: number; totalTokens: number }
        } | null = null

        if (requestedMode === 'descriptive' && enrichedWithCatalog.length > 0) {
          sendEvent({
            type: 'progress',
            percent: 92,
            message: 'Pripremam skupni AI pregled konteksta (top 5 odlomaka)...',
          })
          const ov = await generateCombinedContextOverview(
            rawQuery,
            activeMode,
            enrichedWithCatalog
          )
          if (ov.ok && ov.summary) {
            aiOverview = {
              summary: ov.summary,
              model: ov.model || 'gemini',
              cached: Boolean(ov.cached),
              usage: ov.usage || { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
            }
          }
        }

        const totalTookMs = Math.max(
          Number(activeData?.took_ms ?? 0),
          Date.now() - startedAt
        )

        const upInput = Number(
          activeData?.input_tokens ??
            activeData?.prompt_tokens ??
            activeData?.usage?.input_tokens ??
            activeData?.usage?.prompt_tokens ??
            0
        )
        const upOutput = Number(
          activeData?.output_tokens ??
            activeData?.completion_tokens ??
            activeData?.usage?.output_tokens ??
            activeData?.usage?.completion_tokens ??
            0
        )
        const upEmbed = Number(
          activeData?.embedding_tokens ?? activeData?.usage?.embedding_tokens ?? 0
        )
        const ovInput = aiOverview && !aiOverview.cached ? aiOverview.usage.inputTokens : 0
        const ovOutput = aiOverview && !aiOverview.cached ? aiOverview.usage.outputTokens : 0
        const combinedInput = upInput + upEmbed + ovInput
        const combinedOutput = upOutput + ovOutput
        const combinedTotal =
          combinedInput + combinedOutput > 0
            ? combinedInput + combinedOutput
            : Number(activeData?.total_tokens ?? activeData?.usage?.total_tokens ?? 0)

        const finalPayload = {
          query: rawQuery,
          mode: activeMode,
          requested_mode: requestedMode,
          min_similarity: activeSim,
          requested_min_similarity: requestedSim,
          filtered_out_count: Number(activeData?.filtered_out_count ?? 0),
          ai_enabled: Boolean(activeData?.ai_enabled || aiOverview),
          model_used: activeData?.model_used || aiOverview?.model || null,
          took_ms: totalTookMs,
          fallback_applied: fallbackApplied,
          fallback_note: fallbackNote,
          ai_overview: aiOverview,
          occurrences,
          results: enrichedWithCatalog,
          usage: activeData?.usage,
          input_tokens: combinedInput > 0 ? combinedInput : undefined,
          output_tokens: combinedOutput > 0 ? combinedOutput : undefined,
          total_tokens: combinedTotal > 0 ? combinedTotal : undefined,
          cost_usd: activeData?.cost_usd,
          estimated_cost_usd: activeData?.estimated_cost_usd,
        }

        recordBookIndexSearchUsage({
          userId: auth.actor.id,
          userRef: callerUserRef,
          queryText: rawQuery,
          searchMode: activeMode,
          minSimilarity: activeSim,
          resultData: finalPayload,
        })

        sendEvent({ type: 'result', data: finalPayload })
      } catch (err: any) {
        sendEvent({
          type: 'error',
          detail:
            err?.message ||
            'Nije moguće kontaktirati Book Index servis na poslužitelju.',
        })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    status: 200,
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}
