import type {
  CampaignSettings,
  ReminderBlockCode,
  ReminderEligibilityResult,
  ReminderRuleOptions,
  SentRegistryItem,
} from './types'

export interface ResolvedReminderPolicy {
  cooldownDays: number
  maxResends: number
  dailyLimit: number
  enforceDailyLimit: boolean
}

export function resolveReminderPolicy(settings?: Partial<CampaignSettings> | null): ResolvedReminderPolicy {
  const cooldownParsed = parseInt(String(settings?.resend_cooldown_days ?? '10'), 10)
  const cooldownDays = Number.isFinite(cooldownParsed) && cooldownParsed >= 0 ? cooldownParsed : 10

  const maxParsed = parseInt(String(settings?.resend_max_count ?? '2'), 10)
  const maxResends = Number.isFinite(maxParsed) && maxParsed >= 1 ? maxParsed : 2

  const limitParsed = parseInt(String(settings?.bulk_send_daily_limit ?? '150'), 10)
  const dailyLimit = Number.isFinite(limitParsed) && limitParsed > 0 ? limitParsed : 150

  const enforceDailyLimit = String(settings?.enforce_daily_limit ?? 'true') !== 'false'

  return {
    cooldownDays,
    maxResends,
    dailyLimit,
    enforceDailyLimit,
  }
}

export function getReminderStageLabel(stage: number, maxResends: number): string {
  if (stage <= 1) return '1. podsjetnik (toplo podsjećanje)'
  if (stage >= maxResends && maxResends >= 2) {
    return `${stage}. završni podsjetnik (posljednja provjera)`
  }
  return `${stage}. podsjetnik`
}

export function evaluateReminderEligibilityPure(
  item: Partial<SentRegistryItem>,
  settings?: Partial<CampaignSettings> | null,
  opts?: ReminderRuleOptions & {
    externalBlockedReason?: string | null
    externalBlockedCode?: 'opted_out' | 'do_not_contact'
    dailySentCount?: number
  }
): ReminderEligibilityResult {
  const policy = resolveReminderPolicy(settings)
  const sendCount = Math.max(1, Number(item.send_count || 1))
  const remindersSentCount = Math.max(0, sendCount - 1)
  const nextStage = Math.min(policy.maxResends, remindersSentCount + 1)

  const rawEmail = String(item.recipient_email || item.email_norm || '').trim()
  const cleanEmail = rawEmail.replace(/#don-.*$/, '').trim()
  const hasSavedDraft = Boolean(
    String(item.followup_subject || '').trim() && String(item.followup_body || '').trim()
  )

  const nowMs = opts?.nowMs ?? Date.now()
  const lastIso = item.last_sent_at_iso || item.sent_at_iso || ''
  let daysSinceLastSend: number | null = null
  let lastTs = NaN
  if (lastIso) {
    lastTs = new Date(lastIso).getTime()
    if (Number.isFinite(lastTs)) {
      daysSinceLastSend = Math.max(0, Math.floor((nowMs - lastTs) / (24 * 60 * 60 * 1000)))
    }
  }

  const makeBlocked = (
    blockCode: ReminderBlockCode,
    blockReason: string,
    isHardBlocked: boolean,
    extra?: { daysUntilEligible?: number; nextEligibleDateIso?: string | null }
  ): ReminderEligibilityResult => ({
    eligible: false,
    isHardBlocked,
    blockCode,
    blockReason,
    nextStage,
    maxResends: policy.maxResends,
    cooldownDays: policy.cooldownDays,
    sendCount,
    remindersSentCount,
    daysSinceLastSend,
    daysUntilEligible: extra?.daysUntilEligible ?? 0,
    nextEligibleDateIso: extra?.nextEligibleDateIso ?? null,
    hasSavedDraft,
  })

  // 1. Tvrde blokade (NIKADA se ne mogu zaobići)
  if (item.status === 'donor' || Boolean(String(item.donated_amount || '').trim())) {
    return makeBlocked(
      'donor',
      'Primatelj je već upisan kao donator — slanje podsjetnika je trajno zabranjeno.',
      true
    )
  }

  if (item.is_invalid_email === 1 || item.delivery_status === 'bounced') {
    return makeBlocked(
      'bounced',
      'E-mail adresa je označena kao neispravna ili je odbijena (bounce).',
      true
    )
  }

  if (item.delivery_status === 'opted_out') {
    return makeBlocked(
      'opted_out',
      'Primatelj se odjavio od primanja donacijskih poruka.',
      true
    )
  }

  if (opts?.externalBlockedReason) {
    return makeBlocked(
      opts.externalBlockedCode || 'opted_out',
      opts.externalBlockedReason,
      true
    )
  }

  if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.endsWith('@manual.local')) {
    return makeBlocked(
      'missing_email',
      'Nedostaje valjana e-mail adresa primatelja.',
      true
    )
  }

  // 2. Pravila politike kampanje (moguća je ručna iznimka samo uz eksplicitnu potvrdu)
  if (item.delivery_status === 'replied' && !opts?.ignoreReplied) {
    return makeBlocked(
      'replied',
      'Primatelj je već odgovorio na poruku — automatski podsjetnik je pauziran.',
      false
    )
  }

  if (sendCount >= 1 + policy.maxResends && !opts?.ignoreMaxResends) {
    return makeBlocked(
      'max_resends',
      `Dosegnut je maksimalan broj podsjetnika (${policy.maxResends}/${policy.maxResends}).`,
      false
    )
  }

  if (!opts?.ignoreCooldown && policy.cooldownDays > 0 && Number.isFinite(lastTs)) {
    const cooldownMs = policy.cooldownDays * 24 * 60 * 60 * 1000
    const elapsedMs = nowMs - lastTs
    if (elapsedMs < cooldownMs) {
      const daysUntilEligible = Math.max(1, Math.ceil((cooldownMs - elapsedMs) / (24 * 60 * 60 * 1000)))
      const nextEligibleDateIso = new Date(lastTs + cooldownMs).toISOString()
      return makeBlocked(
        'cooldown',
        `Razdoblje hlađenja: pričekati još ${daysUntilEligible} d. (pravilo: ${policy.cooldownDays} dana od zadnjeg slanja).`,
        false,
        { daysUntilEligible, nextEligibleDateIso }
      )
    }
  }

  if (
    opts?.dailySentCount !== undefined &&
    policy.enforceDailyLimit &&
    opts.dailySentCount >= policy.dailyLimit
  ) {
    return makeBlocked(
      'daily_limit',
      `Dosegnut je dnevni limit slanja (${opts.dailySentCount}/${policy.dailyLimit} u zadnja 24 h).`,
      false
    )
  }

  return {
    eligible: true,
    isHardBlocked: false,
    blockCode: null,
    blockReason: '',
    nextStage,
    maxResends: policy.maxResends,
    cooldownDays: policy.cooldownDays,
    sendCount,
    remindersSentCount,
    daysSinceLastSend,
    daysUntilEligible: 0,
    nextEligibleDateIso: null,
    hasSavedDraft,
  }
}
