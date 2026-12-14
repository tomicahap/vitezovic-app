import 'server-only'
import { getAppDb } from './database'
import { getCampaignSettings } from './mailcrawl/db'
import { enqueueGeminiRequest, getGeminiRateLimiter } from './mailcrawl/gemini-rate-limiter'
import { getGeminiQuotaGuard, recordApiUsage, type GeminiQuotaGuardResult } from './mailcrawl/usage'
import {
  executeWithGeminiModelFailover,
  normalizeGeminiModelId,
} from './gemini-model-manager'

function ensureAiCacheTable() {
  const db = getAppDb()
  db.exec(`
    CREATE TABLE IF NOT EXISTS ai_cache (
      cache_key TEXT PRIMARY KEY,
      namespace TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      model TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ai_cache_namespace ON ai_cache(namespace);
  `)
  return db
}

export function getAiCache<T = any>(
  cacheKey: string
): { payload: T; model: string; updatedAt: string } | null {
  try {
    const db = ensureAiCacheTable()
    const row = db
      .prepare('SELECT payload_json, model, updated_at FROM ai_cache WHERE cache_key = ? LIMIT 1')
      .get(cacheKey) as { payload_json?: string; model?: string; updated_at?: string } | undefined
    if (!row?.payload_json) return null
    return {
      payload: JSON.parse(row.payload_json) as T,
      model: String(row.model || ''),
      updatedAt: String(row.updated_at || ''),
    }
  } catch {
    return null
  }
}

export function setAiCache(
  cacheKey: string,
  namespace: string,
  payload: any,
  model = ''
): void {
  try {
    const db = ensureAiCacheTable()
    db.prepare(
      `INSERT INTO ai_cache (cache_key, namespace, payload_json, model, updated_at)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(cache_key) DO UPDATE SET
         namespace = excluded.namespace,
         payload_json = excluded.payload_json,
         model = excluded.model,
         updated_at = CURRENT_TIMESTAMP`
    ).run(cacheKey, namespace, JSON.stringify(payload), model)
  } catch (err) {
    console.warn('[AI Cache] Warning saving cache entry:', err)
  }
}

function extractJsonValue(raw: string): any | null {
  const cleaned = String(raw || '')
    .replace(/```json|```/gi, '')
    .trim()
  if (!cleaned) return null
  try {
    return JSON.parse(cleaned)
  } catch {
    const firstObj = cleaned.indexOf('{')
    const lastObj = cleaned.lastIndexOf('}')
    if (firstObj >= 0 && lastObj > firstObj) {
      try {
        return JSON.parse(cleaned.slice(firstObj, lastObj + 1))
      } catch {}
    }
    const firstArr = cleaned.indexOf('[')
    const lastArr = cleaned.lastIndexOf(']')
    if (firstArr >= 0 && lastArr > firstArr) {
      try {
        return JSON.parse(cleaned.slice(firstArr, lastArr + 1))
      } catch {}
    }
    return null
  }
}

export interface CallGeminiJsonParams {
  operation: string
  prompt: string
  inlineImageBase64?: string
  inlineImageMimeType?: string
  temperature?: number
  priority?: 'operational' | 'bulk'
  timeoutMs?: number
  useGoogleSearch?: boolean
}

export type CallGeminiJsonResult<T> =
  | {
      ok: true
      data: T
      model: string
      quota: GeminiQuotaGuardResult
      usage?: { inputTokens: number; outputTokens: number; totalTokens: number }
      groundingUrls?: Array<{ title: string; url: string }>
    }
  | {
      ok: false
      reason: string
      quotaExhausted?: boolean
      unconfigured?: boolean
      quota: GeminiQuotaGuardResult
    }

export async function callGeminiJson<T = any>(
  params: CallGeminiJsonParams
): Promise<CallGeminiJsonResult<T>> {
  const priority = params.priority || 'operational'
  const quotaBefore = getGeminiQuotaGuard(priority)

  let settings: any = {}
  try {
    settings = getCampaignSettings()
  } catch {}

  const apiKey = String(settings?.gemini_api_key || process.env.GEMINI_API_KEY || '').trim()
  const preferredModel = normalizeGeminiModelId(
    settings?.gemini_model || process.env.GEMINI_MODEL || 'auto'
  ) || 'auto'

  if (!apiKey) {
    return {
      ok: false,
      unconfigured: true,
      reason: 'Gemini API ključ nije konfiguriran u postavkama.',
      quota: quotaBefore,
    }
  }

  if (!quotaBefore.allowed) {
    return {
      ok: false,
      quotaExhausted: true,
      reason: quotaBefore.reason || 'Dosegnuto dnevno ograničenje Gemini kvote.',
      quota: quotaBefore,
    }
  }

  getGeminiRateLimiter().configureFromRpm(Number(settings?.quota_gemini_rpm_limit || 10))

  const parts: any[] = [{ text: params.prompt }]
  if (params.inlineImageBase64 && params.inlineImageMimeType) {
    parts.push({
      inlineData: {
        mimeType: params.inlineImageMimeType,
        data: params.inlineImageBase64,
      },
    })
  }

  const sendRequest = async (
    targetModel: string,
    opts: { withZeroThinking: boolean; withJsonMime: boolean; withGoogleSearch: boolean }
  ) => {
    const generationConfig: Record<string, any> = {
      temperature: params.temperature ?? 0.2,
    }
    if (opts.withJsonMime && !opts.withGoogleSearch) {
      generationConfig.responseMimeType = 'application/json'
    }
    if (opts.withZeroThinking && /(?:2\.5|3\.|gemini-3)/i.test(targetModel)) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 }
    }

    const requestBody: Record<string, any> = {
      contents: [{ parts }],
      generationConfig,
    }
    if (opts.withGoogleSearch) {
      requestBody.tools = [{ google_search: {} }]
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      targetModel
    )}:generateContent?key=${encodeURIComponent(apiKey)}`

    return enqueueGeminiRequest(
      () =>
        fetch(url, {
          method: 'POST',
          signal: AbortSignal.timeout(params.timeoutMs ?? 25000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
        }),
      { label: `${params.operation}:${targetModel}`, retryOn429: false }
    )
  }

  let activeModel = preferredModel

  try {
    const failoverResult = await executeWithGeminiModelFailover<any>({
      apiKey,
      preferredModel,
      operation: params.operation,
      runAttempt: async (candidateModel) => {
        activeModel = candidateModel
        let usedZeroThinking = /(?:2\.5|3\.|gemini-3)/i.test(candidateModel)
        let usedGoogleSearch = Boolean(params.useGoogleSearch)

        let res = await sendRequest(candidateModel, {
          withZeroThinking: usedZeroThinking,
          withJsonMime: !usedGoogleSearch,
          withGoogleSearch: usedGoogleSearch,
        })

        if ((res.status === 400 || res.status === 403 || res.status === 404) && usedGoogleSearch) {
          usedGoogleSearch = false
          res = await sendRequest(candidateModel, {
            withZeroThinking: usedZeroThinking,
            withJsonMime: true,
            withGoogleSearch: false,
          })
        }

        if (res.status === 400 && usedZeroThinking) {
          usedZeroThinking = false
          res = await sendRequest(candidateModel, {
            withZeroThinking: false,
            withJsonMime: true,
            withGoogleSearch: false,
          })
        }

        if (res.status === 400) {
          res = await sendRequest(candidateModel, {
            withZeroThinking: false,
            withJsonMime: false,
            withGoogleSearch: false,
          })
        }

        if (!res.ok) {
          const errText = await res.text().catch(() => '')
          let detail = ''
          try {
            const errJson = JSON.parse(errText)
            detail = String(errJson?.error?.message || '').trim()
          } catch {
            detail = errText.trim()
          }
          const shortDetail = detail ? `: ${detail.slice(0, 140)}` : ''
          recordApiUsage({
            provider: 'gemini',
            operation: params.operation,
            model: candidateModel,
            statusCode: res.status,
            success: false,
            errorMessage: `HTTP ${res.status}${shortDetail}`,
          })
          return {
            ok: false,
            statusCode: res.status,
            reason: `Gemini API greška (${res.status})${shortDetail}`,
            retryable: res.status === 429 || res.status === 503 || res.status === 500 || res.status === 404,
          }
        }

        const json = await res.json()
        return { ok: true, data: json }
      },
    })

    if (!failoverResult.ok) {
      return {
        ok: false,
        quotaExhausted: failoverResult.quotaExhausted,
        reason: failoverResult.reason,
        quota: getGeminiQuotaGuard(priority),
      }
    }

    activeModel = failoverResult.model
    const json = failoverResult.data
    const usageMeta = json?.usageMetadata || {}
    const inputTokens = Number(usageMeta.promptTokenCount || 0)
    const outputTokens = Number(usageMeta.candidatesTokenCount || 0)
    const totalTokens = Number(usageMeta.totalTokenCount || inputTokens + outputTokens)
    recordApiUsage({
      provider: 'gemini',
      operation: params.operation,
      model: activeModel,
      inputTokens,
      outputTokens,
      statusCode: 200,
      success: true,
    })

    const rawText = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim()
    const parsed = extractJsonValue(rawText)
    if (!parsed) {
      return {
        ok: false,
        reason: 'Gemini nije vratio valjan JSON odgovor.',
        quota: getGeminiQuotaGuard(priority),
      }
    }

    const groundingChunks = Array.isArray(json?.candidates?.[0]?.groundingMetadata?.groundingChunks)
      ? json.candidates[0].groundingMetadata.groundingChunks
      : []
    const groundingUrls: Array<{ title: string; url: string }> = []
    const seenGroundingUrls = new Set<string>()
    for (const chunk of groundingChunks) {
      const uri = String(chunk?.web?.uri || '').trim()
      if (!uri || !/^https?:\/\//i.test(uri) || seenGroundingUrls.has(uri)) continue
      seenGroundingUrls.add(uri)
      groundingUrls.push({
        title: String(chunk?.web?.title || '').trim(),
        url: uri,
      })
    }

    return {
      ok: true,
      data: parsed as T,
      model: activeModel,
      quota: getGeminiQuotaGuard(priority),
      usage: { inputTokens, outputTokens, totalTokens },
      ...(groundingUrls.length > 0 ? { groundingUrls } : {}),
    }
  } catch (err: any) {
    recordApiUsage({
      provider: 'gemini',
      operation: params.operation,
      model: activeModel,
      statusCode: 500,
      success: false,
      errorMessage: err?.message || 'Mrežna greška pri pozivu Gemini API-ja.',
    })
    return {
      ok: false,
      reason: err?.message || 'Greška pri komunikaciji s Gemini API-jem.',
      quota: getGeminiQuotaGuard(priority),
    }
  }
}
