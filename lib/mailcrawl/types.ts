export interface Lead {
  id?: number
  member_id?: number | null
  name: string
  name_norm?: string
  entity_type?: 'tvrtka' | 'obrt' | 'udruga' | 'fizicka_osoba' | 'clan' | string
  oib?: string
  city?: string
  address?: string
  website?: string
  domain_norm?: string
  email?: string
  email_norm?: string
  all_emails?: string
  phone?: string
  contact_person?: string
  contact_role?: string
  activity_category?: string
  activity_summary?: string
  raw_scraped_text?: string
  source?: string
  source_url?: string
  email_subject?: string
  email_body?: string
  ai_personalization_note?: string
  status?: 'new' | 'draft_ready' | 'sent' | 'donor' | 'rejected'
  sent_at?: string
  send_count?: number
  sent_history?: string
  donated_at?: string
  donated_amount?: string
  donation_note?: string
  thank_you_sent_at?: string
  thank_you_sent_to?: string
  thank_you_count?: number
  thank_you_subject?: string
  thank_you_body?: string
  is_invalid_email?: number
  invalid_reason?: string
  quality_score?: number
  quality_tier?: 'A' | 'B' | 'C' | string
  is_hrd_member?: number
  campaign_tag?: string
  error_message?: string
  created_at?: string
  updated_at?: string
}

export interface SentRegistryItem {
  id?: number
  lead_id?: number
  member_id?: number | null
  email_norm: string
  recipient_email?: string
  domain_norm?: string
  oib?: string
  company_name?: string
  contact_person?: string
  contact_role?: string
  subject?: string
  body?: string
  sent_at?: string
  sent_at_iso?: string
  last_sent_at_iso?: string
  followup_stage?: number
  delivery_status?: 'sent' | 'bounced' | 'opted_out' | 'replied' | 'donated' | string
  send_count?: number
  sent_history?: string // JSON array: [{ sent_at: string, sent_at_iso?: string, recipient?: string, subject?: string }] or string[]
  donated_at?: string
  donated_amount?: string
  donor_name?: string
  donation_note?: string
  payment_method?: string
  receipt_issued?: number
  public_ack_consent?: number
  campaign_tag?: string
  thank_you_sent_at?: string
  thank_you_sent_to?: string
  thank_you_count?: number
  thank_you_subject?: string
  thank_you_body?: string
  followup_subject?: string
  followup_body?: string
  followup_ai_note?: string
  followup_status?: '' | 'draft_ready' | string
  status?: 'sent' | 'donor'
  is_invalid_email?: number
  invalid_reason?: string
}

export interface ReminderRuleOptions {
  ignoreCooldown?: boolean
  ignoreMaxResends?: boolean
  ignoreReplied?: boolean
  nowMs?: number
}

export type ReminderBlockCode =
  | 'donor'
  | 'bounced'
  | 'opted_out'
  | 'do_not_contact'
  | 'missing_email'
  | 'replied'
  | 'max_resends'
  | 'cooldown'
  | 'daily_limit'

export interface ReminderEligibilityResult {
  eligible: boolean
  isHardBlocked: boolean
  blockCode: ReminderBlockCode | null
  blockReason: string
  nextStage: number
  maxResends: number
  cooldownDays: number
  sendCount: number
  remindersSentCount: number
  daysSinceLastSend: number | null
  daysUntilEligible: number
  nextEligibleDateIso: string | null
  hasSavedDraft: boolean
}

export interface OptOutItem {
  id?: number
  email_norm: string
  domain_norm: string
  oib: string
  company_name: string
  reason: string
  created_at?: string
}

export interface CampaignSettings {
  org_name: string
  org_street: string
  org_city: string
  org_oib: string
  org_iban: string
  payment_model: string
  payment_reference: string
  payment_purpose: string
  payment_description: string
  suggested_amount_eur: string
  include_hub3_barcode: string
  campaign_goal: string
  sender_name: string
  sender_email: string
  email_signature: string
  gemini_api_key: string
  gemini_model: string
  serper_api_key?: string
  tavily_api_key?: string
  firecrawl_api_key?: string
  bulk_send_delay_sec?: string
  bulk_send_daily_limit?: string
  smtp_host: string
  smtp_port: string
  smtp_secure: string
  smtp_user: string
  smtp_pass: string
  custom_logo?: string
  quota_gemini_daily_limit?: string
  quota_gemini_rpm_limit?: string
  quota_serper_total_limit?: string
  quota_serper_offset?: string
  quota_tavily_monthly_limit?: string
  quota_tavily_offset?: string
  quota_tavily_offset_month?: string
  quota_firecrawl_total_limit?: string
  quota_firecrawl_offset?: string
  quota_firecrawl_live_cache?: string
  campaign_target_eur?: string
  campaign_unit_impact?: string
  campaign_url?: string
  hub3_open_amount?: string
  include_sepa_qr?: string
  include_tax_deduction_note?: string
  include_public_ack_offer?: string
  sender_person_name?: string
  sender_person_role?: string
  resend_cooldown_days?: string
  resend_max_count?: string
  enforce_daily_limit?: string
  public_base_url?: string
}

export type ApiQuotaProviderKey = 'gemini' | 'serper' | 'tavily' | 'firecrawl'

export interface ApiProviderQuotaItem {
  provider: ApiQuotaProviderKey
  label: string
  subtitle: string
  configured: boolean
  mode: 'live' | 'tracked'
  status: 'unconfigured' | 'exhausted' | 'critical' | 'warning' | 'ok'
  limit: number
  used: number
  remaining: number
  percentRemaining: number
  percentUsed: number
  unitLabel: string
  periodLabel: string
  dashboardUrl: string
  liveSyncedAt?: string | null
  billingPeriodStart?: string | null
  billingPeriodEnd?: string | null
  lastCallAt?: string | null
  lastErrorAt?: string | null
  lastErrorMessage?: string | null
  note?: string
  extra?: {
    rpmCurrent?: number
    rpmLimit?: number
    rpmSafeLimit?: number
    queueLength?: number
    isRateLimitWaiting?: boolean
    limiterStatusMessage?: string | null
    retries429Session?: number
    inputTokensToday?: number
    outputTokensToday?: number
    rateLimitErrorsToday?: number
    configuredModel?: string
    totalCalls?: number
  }
}

export interface ApiQuotaSummaryResponse {
  checkedAt: string
  providers: ApiProviderQuotaItem[]
}

export interface BulkSendLogItem {
  time: string
  message: string
  type: 'info' | 'success' | 'warn' | 'error' | 'done'
}

export interface BulkSendJobState {
  running: boolean
  cancelled: boolean
  mode: 'initial' | 'resend'
  total: number
  processed: number
  sent: number
  failed: number
  skipped: number
  currentLeadId: number | null
  currentName: string
  currentEmail: string
  delaySec: number
  startedAt: string | null
  finishedAt: string | null
  pausedReason: string | null
  consecutiveErrors: number
  dailySentCount: number
  dailyLimit: number
  logs: BulkSendLogItem[]
}

export interface PreflightSummary {
  totalRequested: number
  eligibleCount: number
  skippedCount: number
  skippedAlreadySent: number
  skippedBlocked: number
  skippedMissingEmail: number
  skippedMissingDraft: number
  skippedInvalidOrRejected: number
  skippedCooldown?: number
  skippedMaxResends?: number
  skippedReplied?: number
  skippedHrdMember?: number
  savedDraftCount?: number
  fallbackTemplateCount?: number
  dailyLimitRemaining?: number
}
