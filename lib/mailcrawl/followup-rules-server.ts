import 'server-only'
import { assertEmailsAllowedToContact, DoNotContactBlockedError } from '@/lib/do-not-contact'
import { getCampaignSettings, getDailySentCount, isOptedOut, normalizeEmail } from './db'
import { evaluateReminderEligibilityPure } from './followup-rules'
import type {
  CampaignSettings,
  ReminderEligibilityResult,
  ReminderRuleOptions,
  SentRegistryItem,
} from './types'

export function evaluateReminderEligibilityServer(
  item: SentRegistryItem,
  settings?: CampaignSettings | null,
  opts?: ReminderRuleOptions & { checkDailyLimit?: boolean }
): ReminderEligibilityResult {
  const effectiveSettings = settings || getCampaignSettings()
  const rawEmail = String(item.recipient_email || item.email_norm || '').trim()
  const emailNorm = normalizeEmail(rawEmail)

  let externalBlockedReason: string | null = null
  let externalBlockedCode: 'opted_out' | 'do_not_contact' | undefined

  if (emailNorm && emailNorm.includes('@')) {
    try {
      assertEmailsAllowedToContact(emailNorm)
    } catch (err: any) {
      externalBlockedReason =
        err instanceof DoNotContactBlockedError
          ? err.message
          : 'Član ima aktivnu zabranu kontaktiranja (Ne kontaktirati).'
      externalBlockedCode = 'do_not_contact'
    }

    if (!externalBlockedReason) {
      const opt = isOptedOut({
        email: emailNorm,
        website: item.domain_norm,
        oib: item.oib,
      })
      if (opt.optedOut) {
        externalBlockedReason =
          opt.reason || 'Subjekt je na listi odjava (Ne kontaktirati).'
        externalBlockedCode = 'opted_out'
      }
    }
  }

  const dailySentCount = opts?.checkDailyLimit !== false ? getDailySentCount() : undefined

  return evaluateReminderEligibilityPure(item, effectiveSettings, {
    ...opts,
    externalBlockedReason,
    externalBlockedCode,
    dailySentCount,
  })
}
