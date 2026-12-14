import 'server-only'
import crypto from 'crypto'
import { DatabaseService } from './database'

export const GEMINI_MODEL_AUTO = 'auto'
export const MODEL_CACHE_TTL_MS = 45 * 60 * 1000 // 45 minuta

export const FAILOVER_COOLDOWN_MS = {
  429: 3 * 60 * 1000, // 3 minute za rate limit / kvotu
  503: 3 * 60 * 1000, // 3 minute za preopterećenje
  500: 2 * 60 * 1000, // 2 minute za internu grešku
  404: 15 * 60 * 1000, // 15 minuta za ukinut / nedostupan model
} as const

export interface GeminiModelInfo {
  id: string
  displayName: string
  description?: string
  supportedMethods?: string[]
  fileSearchCompatible: boolean
  score: number
}

export interface GeminiFailoverEvent {
  fromModel: string
  toModel: string | null
  statusCode: number
  reason: string
  timestampIso: string
}

export type GeminiAttemptResult<T> =
  | { ok: true; data: T }
  | {
      ok: false
      statusCode: number
      reason: string
      retryable?: boolean
    }

export interface ExecuteFailoverParams<T> {
  apiKey: string
  preferredModel?: string | null
  requireFileSearch?: boolean
  operation: string
  signal?: AbortSignal
  logFailoverToDb?: boolean
  runAttempt: (
    modelId: string,
    ctx: { attemptIndex: number; totalCandidates: number }
  ) => Promise<GeminiAttemptResult<T>>
}

export type ExecuteFailoverOutcome<T> =
  | {
      ok: true
      model: string
      data: T
      failoverOccurred: boolean
      triedModels: string[]
      failoverEvents: GeminiFailoverEvent[]
    }
  | {
      ok: false
      statusCode: number
      reason: string
      quotaExhausted: boolean
      triedModels: string[]
      failoverEvents: GeminiFailoverEvent[]
    }

interface CachedModelList {
  fetchedAt: number
  models: GeminiModelInfo[]
}

interface BusyModelEntry {
  untilMs: number
  statusCode: number
  reason: string
}

interface GeminiModelManagerState {
  modelListCache: Map<string, CachedModelList>
  busyModels: Map<string, BusyModelEntry>
  lastActiveModel: string | null
}

const globalForModelManager = globalThis as unknown as {
  __hrdGeminiModelManagerState?: GeminiModelManagerState
}

function getState(): GeminiModelManagerState {
  if (!globalForModelManager.__hrdGeminiModelManagerState) {
    globalForModelManager.__hrdGeminiModelManagerState = {
      modelListCache: new Map(),
      busyModels: new Map(),
      lastActiveModel: null,
    }
  }
  return globalForModelManager.__hrdGeminiModelManagerState
}

export function clearGeminiModelManagerStateForTests(): void {
  const st = getState()
  st.modelListCache.clear()
  st.busyModels.clear()
  st.lastActiveModel = null
}

export function getLastActiveGeminiModel(): string | null {
  return getState().lastActiveModel
}

export function normalizeGeminiModelId(raw?: string | null): string {
  return String(raw || '')
    .replace(/^models\//i, '')
    .trim()
}

export function isAutoModelValue(raw?: string | null): boolean {
  const clean = normalizeGeminiModelId(raw).toLowerCase()
  return !clean || clean === 'auto' || clean === 'latest'
}

export function scoreGeminiModelId(rawId: string): number {
  const id = normalizeGeminiModelId(rawId).toLowerCase()
  if (!id) return -1

  let score = 0
  const verMatch = id.match(/gemini-(\d+)(?:\.(\d+))?/)
  if (verMatch) {
    const major = Number(verMatch[1] || 0)
    const minor = Number(verMatch[2] || 0)
    score += major * 1000 + minor * 100
  } else if (id === 'gemini-flash-latest') {
    score += 2450
  } else if (id === 'gemini-flash-lite-latest') {
    score += 2420
  } else if (id === 'gemini-pro-latest') {
    score += 2400
  }

  // Unutar iste verzije: flash (bez lite) > flash-lite > pro
  if (id.includes('flash') && !id.includes('lite')) {
    score += 30
  } else if (id.includes('flash-lite') || id.includes('lite')) {
    score += 20
  } else if (id.includes('pro')) {
    score += 10
  }

  // Stabilni modeli imaju blagu prednost ispred eksperimentalnih/preview/aliasa iste verzije
  if (/-exp|-preview/i.test(id)) {
    score -= 3
  }
  if (id.endsWith('-latest') && verMatch) {
    score -= 2
  }
  // Numerički prefiksirano izdanje s datumom (-001, -002) blago ispod canonical naziva ili slično
  if (/-\d{3,}$/.test(id)) {
    score -= 1
  }

  return score
}

export function isFileSearchCompatibleModel(rawId: string): boolean {
  const id = normalizeGeminiModelId(rawId).toLowerCase()
  if (!id) return false
  if (id === 'gemini-flash-latest' || id === 'gemini-pro-latest' || id === 'gemini-flash-lite-latest') {
    return true
  }
  const verMatch = id.match(/gemini-(\d+)(?:\.(\d+))?/)
  if (!verMatch) return false
  const major = Number(verMatch[1] || 0)
  const minor = Number(verMatch[2] || 0)
  if (major >= 3) return true
  if (major === 2 && minor >= 5) return true
  return false
}

export function isFailoverStatusCode(code?: number): boolean {
  return code === 429 || code === 503 || code === 500 || code === 404
}

export function classifyGeminiThrownError(err: any): {
  statusCode: number
  failover: boolean
  message: string
} {
  const message = String(err?.message || err || 'Nepoznata Gemini greška').trim()
  const rawCode = Number(err?.statusCode || err?.status || err?.code || 0)
  if (isFailoverStatusCode(rawCode)) {
    return { statusCode: rawCode, failover: true, message }
  }

  const lower = message.toLowerCase()
  if (
    lower.includes('429') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  ) {
    return { statusCode: 429, failover: true, message }
  }
  if (
    lower.includes('503') ||
    lower.includes('unavailable') ||
    lower.includes('overloaded') ||
    lower.includes('service unavailable')
  ) {
    return { statusCode: 503, failover: true, message }
  }
  if (
    lower.includes('404') ||
    lower.includes('not_found') ||
    lower.includes('not found') ||
    lower.includes('is not supported for generatecontent') ||
    lower.includes('deprecated')
  ) {
    return { statusCode: 404, failover: true, message }
  }
  if (
    lower.includes('500') ||
    lower.includes('internal error') ||
    lower.includes('"internal"')
  ) {
    return { statusCode: 500, failover: true, message }
  }

  return {
    statusCode: rawCode >= 400 && rawCode < 600 ? rawCode : 502,
    failover: false,
    message,
  }
}

function getKeyHash(apiKey: string): string {
  return crypto.createHash('sha256').update(apiKey.trim()).digest('hex').slice(0, 16)
}

export function markGeminiModelBusy(
  modelId: string,
  statusCode: number,
  reason: string
): void {
  const clean = normalizeGeminiModelId(modelId)
  if (!clean) return
  const cooldownMs =
    statusCode === 404
      ? FAILOVER_COOLDOWN_MS[404]
      : statusCode === 500
        ? FAILOVER_COOLDOWN_MS[500]
        : statusCode === 503
          ? FAILOVER_COOLDOWN_MS[503]
          : FAILOVER_COOLDOWN_MS[429]

  getState().busyModels.set(clean, {
    untilMs: Date.now() + cooldownMs,
    statusCode,
    reason,
  })
}

export function isGeminiModelBusy(modelId: string, nowMs = Date.now()): boolean {
  const clean = normalizeGeminiModelId(modelId)
  const entry = getState().busyModels.get(clean)
  if (!entry) return false
  if (entry.untilMs <= nowMs) {
    getState().busyModels.delete(clean)
    return false
  }
  return true
}

function isUsefulChatGeminiModel(rawId: string, methods: string[]): boolean {
  const id = normalizeGeminiModelId(rawId).toLowerCase()
  if (!id.startsWith('gemini-')) return false
  if (Array.isArray(methods) && methods.length > 0 && !methods.includes('generateContent')) {
    return false
  }
  if (
    /tts|image|embedding|vision|audio|veo|learnlm|robotics|computer-use|deep-research|aqa|gemma/i.test(
      id
    )
  ) {
    return false
  }
  return true
}

export async function listGeminiModelsCached(
  apiKey: string,
  options?: {
    forceRefresh?: boolean
    signal?: AbortSignal
  }
): Promise<GeminiModelInfo[]> {
  const cleanKey = (apiKey || process.env.GEMINI_API_KEY || '').trim()
  if (!cleanKey) return []

  const keyHash = getKeyHash(cleanKey)
  const cache = getState().modelListCache
  const existing = cache.get(keyHash)

  if (
    !options?.forceRefresh &&
    existing &&
    Date.now() - existing.fetchedAt < MODEL_CACHE_TTL_MS
  ) {
    return existing.models
  }

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`
    const signals: AbortSignal[] = [AbortSignal.timeout(10000)]
    if (options?.signal) signals.push(options.signal)
    const combinedSignal =
      typeof AbortSignal.any === 'function' ? AbortSignal.any(signals) : signals[0]

    const res = await fetch(url, { signal: combinedSignal })
    if (!res.ok) {
      if (existing?.models?.length) return existing.models
      const txt = await res.text().catch(() => '')
      if (options?.forceRefresh) {
        throw new Error(`Greška pri dohvatu modela (${res.status}): ${txt.slice(0, 180)}`)
      }
      return []
    }

    const data = await res.json().catch(() => ({}))
    const rawModels = Array.isArray(data?.models) ? data.models : []
    const parsed: GeminiModelInfo[] = rawModels
      .filter((m: any) =>
        isUsefulChatGeminiModel(
          String(m?.name || ''),
          Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : []
        )
      )
      .map((m: any) => {
        const id = normalizeGeminiModelId(String(m?.name || ''))
        return {
          id,
          displayName: String(m?.displayName || id).trim(),
          description: String(m?.description || '').trim(),
          supportedMethods: Array.isArray(m?.supportedGenerationMethods)
            ? m.supportedGenerationMethods
            : [],
          fileSearchCompatible: isFileSearchCompatibleModel(id),
          score: scoreGeminiModelId(id),
        }
      })
      .sort((a: GeminiModelInfo, b: GeminiModelInfo) => b.score - a.score)

    if (parsed.length > 0) {
      cache.set(keyHash, { fetchedAt: Date.now(), models: parsed })
      return parsed
    }

    return existing?.models || []
  } catch (err: any) {
    if (err?.name === 'AbortError' && options?.signal?.aborted) {
      throw err
    }
    if (existing?.models?.length) return existing.models
    if (options?.forceRefresh) throw err
    return []
  }
}

const STATIC_FILE_SEARCH_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
]

const STATIC_GENERAL_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-2.0-flash',
]

export async function getOrderedCandidateModels(params: {
  apiKey: string
  preferredModel?: string | null
  requireFileSearch?: boolean
  signal?: AbortSignal
}): Promise<string[]> {
  const requireFileSearch = Boolean(params.requireFileSearch)
  const rawPreferred = normalizeGeminiModelId(params.preferredModel)
  const hasExplicitPreferred = Boolean(rawPreferred) && !isAutoModelValue(rawPreferred)

  let discovered: GeminiModelInfo[] = []
  try {
    discovered = await listGeminiModelsCached(params.apiKey, { signal: params.signal })
  } catch (err: any) {
    if (err?.name === 'AbortError' && params.signal?.aborted) throw err
  }

  const ordered: string[] = []
  const seen = new Set<string>()
  const pushUnique = (modelId: string) => {
    const clean = normalizeGeminiModelId(modelId)
    if (!clean) return
    const key = clean.toLowerCase()
    if (seen.has(key)) return
    seen.add(key)
    ordered.push(clean)
  }

  if (hasExplicitPreferred) {
    if (!requireFileSearch || isFileSearchCompatibleModel(rawPreferred)) {
      pushUnique(rawPreferred)
    }
  }

  for (const m of discovered) {
    if (requireFileSearch && !m.fileSearchCompatible) continue
    pushUnique(m.id)
  }

  const staticPool = requireFileSearch
    ? STATIC_FILE_SEARCH_FALLBACK_MODELS
    : STATIC_GENERAL_FALLBACK_MODELS
  for (const fb of staticPool) {
    pushUnique(fb)
  }

  const nowMs = Date.now()
  const available = ordered.filter((m) => !isGeminiModelBusy(m, nowMs))
  if (available.length > 0) {
    return available
  }

  // Ako su svi modeli trenutno označeni kao privremeno zauzeti, vrati onaj kojem najranije istječe cooldown
  const stateBusy = getState().busyModels
  const sortedByEarliestExpiry = [...ordered].sort((a, b) => {
    const expA = stateBusy.get(a)?.untilMs ?? 0
    const expB = stateBusy.get(b)?.untilMs ?? 0
    return expA - expB
  })
  return sortedByEarliestExpiry.slice(0, 2)
}

function recordFailoverWarning(
  operation: string,
  event: GeminiFailoverEvent,
  logToDb: boolean
) {
  const msg = `[Gemini Failover] (${operation}) ${event.fromModel} -> ${
    event.toModel || 'nema zamjene'
  } (HTTP ${event.statusCode}): ${event.reason}`
  console.warn(msg)

  if (logToDb && event.toModel) {
    try {
      DatabaseService.insertLog({
        userId: 'system-ai',
        userName: 'AI Model Manager',
        userRole: 'system',
        action: 'Automatska promjena AI modela',
        details: `Operacija ${operation}: model ${event.fromModel} vratio HTTP ${event.statusCode}, automatski prebačeno na ${event.toModel}.`,
      })
    } catch {}
  }
}

export async function executeWithGeminiModelFailover<T>(
  params: ExecuteFailoverParams<T>
): Promise<ExecuteFailoverOutcome<T>> {
  const candidates = await getOrderedCandidateModels({
    apiKey: params.apiKey,
    preferredModel: params.preferredModel,
    requireFileSearch: params.requireFileSearch,
    signal: params.signal,
  })

  if (candidates.length === 0) {
    return {
      ok: false,
      statusCode: 503,
      reason: 'Nema dostupnih Gemini modela za konfigurirani API ključ.',
      quotaExhausted: false,
      triedModels: [],
      failoverEvents: [],
    }
  }

  const triedModels: string[] = []
  const failoverEvents: GeminiFailoverEvent[] = []
  let lastStatusCode = 502
  let lastReason = 'Gemini API trenutno nije dostupan.'
  let saw429 = false

  for (let idx = 0; idx < candidates.length; idx++) {
    if (params.signal?.aborted) {
      const abortErr = new Error('Zahtjev prema Gemini API-ju je prekinut.')
      abortErr.name = 'AbortError'
      throw abortErr
    }

    const modelId = candidates[idx]
    const nextModel = idx + 1 < candidates.length ? candidates[idx + 1] : null
    triedModels.push(modelId)

    let attemptResult: GeminiAttemptResult<T>
    try {
      attemptResult = await params.runAttempt(modelId, {
        attemptIndex: idx,
        totalCandidates: candidates.length,
      })
    } catch (err: any) {
      if (err?.name === 'AbortError' || params.signal?.aborted) {
        throw err
      }
      const classified = classifyGeminiThrownError(err)
      attemptResult = {
        ok: false,
        statusCode: classified.statusCode,
        reason: classified.message,
        retryable: classified.failover,
      }
    }

    if (attemptResult.ok) {
      getState().lastActiveModel = modelId
      return {
        ok: true,
        model: modelId,
        data: attemptResult.data,
        failoverOccurred: triedModels.length > 1,
        triedModels,
        failoverEvents,
      }
    }

    lastStatusCode = attemptResult.statusCode || 502
    lastReason = attemptResult.reason || lastReason
    if (lastStatusCode === 429) saw429 = true

    const shouldFailover =
      Boolean(attemptResult.retryable) || isFailoverStatusCode(lastStatusCode)

    if (!shouldFailover) {
      return {
        ok: false,
        statusCode: lastStatusCode,
        reason: lastReason,
        quotaExhausted: lastStatusCode === 429,
        triedModels,
        failoverEvents,
      }
    }

    markGeminiModelBusy(modelId, lastStatusCode, lastReason)
    const evt: GeminiFailoverEvent = {
      fromModel: modelId,
      toModel: nextModel,
      statusCode: lastStatusCode,
      reason: lastReason.slice(0, 180),
      timestampIso: new Date().toISOString(),
    }
    failoverEvents.push(evt)
    recordFailoverWarning(
      params.operation,
      evt,
      Boolean(params.logFailoverToDb ?? true)
    )
  }

  return {
    ok: false,
    statusCode: saw429 ? 429 : lastStatusCode,
    reason: `Svi dostupni Gemini modeli su trenutno preopterećeni ili nedostupni (${triedModels.join(', ')}). Zadnja greška: ${lastReason}`,
    quotaExhausted: saw429,
    triedModels,
    failoverEvents,
  }
}
