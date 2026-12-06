import { inspectMemberDate } from '@/lib/date-validation'
import { formatDateDMY } from '@/lib/utils'

export const DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS = 21

export const DEFAULT_SECOND_PAYMENT_REMINDER_SUBJECT =
  'Kratko i srdačno podsjećanje na članarinu — HRD „Pavao Ritter Vitezović”'

export const DEFAULT_SECOND_PAYMENT_REMINDER_BODY = `Poštovani/a {{name}},

nadamo se da ste dobro. Ljubazno i kratko Vam se javljamo kao nastavak na našu prethodnu obavijest o članarini{{lastReminderDatePhrase}}, jer se u svakodnevnoj pošti takve poruke lako zagube.

Kao neprofitna udruga, Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” u svom svakodnevnom radu — organizaciji predavanja, održavanju knjižnice i arhive, izdavaštvu te očuvanju hrvatske rodoslovne baštine — izravno ovisi upravo o članarinama naših članova. Svaka podmirena članarina za nas znači konkretan doprinos opstanku i nastavku rada Društva.

Ako ste u mogućnosti podmiriti godišnju članarinu, u nastavku Vam radi lakše uplate ponovno dostavljamo podatke, uplatnicu i 2D barkod za brzo plaćanje mobilnim bankarstvom.

Ukoliko ste uplatu u međuvremenu već izvršili, od srca Vam zahvaljujemo i molimo da zanemarite ovaj podsjetnik. Ako pak imate bilo kakvih pitanja ili poteškoća, slobodno nam odgovorite izravno na ovaj e-mail.

Hvala Vam što ste dio naše zajednice i što podržavate rad Društva.`

export interface MemberPaymentReminderHistoryItem {
  sentAt: string
  stage: number
  subject?: string
  sentBy?: string
}

export interface MemberReminderCandidateLike {
  id?: number
  name?: string
  email?: string
  registryNumber?: string
  membershipNumber?: string
  deceased?: boolean
  expelled?: boolean
  honorary?: boolean
  exemptFromPayment?: boolean
  doNotContact?: boolean
  status?: 'active' | 'expired' | 'pending' | string
  paymentStatus?: 'paid' | 'overdue' | 'pending' | string
  status_clana?: 'AKTIVAN' | 'DUG' | 'ISPISAN' | string
  datum_zadnje_uplate?: string | null
  payments?: Array<{ date?: string }>
  lastPaymentReminderAt?: string | null
  paymentReminderCount?: number
  paymentReminderHistory?: MemberPaymentReminderHistoryItem[]
}

export interface MemberPaymentReminderState {
  isUnpaid: boolean
  isExpelledOrExpired: boolean
  hasEmail: boolean
  isEligibleTarget: boolean
  hasPaymentAfterReminder: boolean
  hasActiveReminder: boolean
  activeCycleCount: number
  lastReminderAt: string | null
  daysSinceLastReminder: number | null
  cooldownDays: number
  daysUntilCooldownEnds: number
  isInCooldown: boolean
  isReadyForSecond: boolean
  hasSecondSent: boolean
  recommendedStage: 1 | 2
}

export function isMemberUnpaidForReminder(member: MemberReminderCandidateLike | null | undefined): boolean {
  if (!member) return false
  if (member.deceased) return false
  if (member.honorary || member.exemptFromPayment) return false
  const isExpelledOrExpired = Boolean(
    member.expelled || member.status === 'expired' || member.status_clana === 'ISPISAN'
  )
  const hasDebt = Boolean(member.paymentStatus === 'overdue' || member.status_clana === 'DUG')
  return isExpelledOrExpired || hasDebt
}

export function hasPaymentAfterLastReminder(member: MemberReminderCandidateLike | null | undefined): boolean {
  if (!member?.lastPaymentReminderAt) return false
  const reminderDt = new Date(member.lastPaymentReminderAt)
  if (Number.isNaN(reminderDt.getTime())) return false

  const reminderIso = `${reminderDt.getFullYear()}-${String(reminderDt.getMonth() + 1).padStart(2, '0')}-${String(reminderDt.getDate()).padStart(2, '0')}`
  const paymentDates: string[] = []
  if (member.datum_zadnje_uplate) {
    const iso = inspectMemberDate(member.datum_zadnje_uplate).isoDate
    if (iso) paymentDates.push(iso)
  }
  for (const p of member.payments || []) {
    const iso = inspectMemberDate(p.date).isoDate
    if (iso) paymentDates.push(iso)
  }
  return paymentDates.some((d) => d >= reminderIso)
}

export function getMemberPaymentReminderState(
  member: MemberReminderCandidateLike | null | undefined,
  cooldownDaysInput: number = DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS,
  nowMs: number = Date.now()
): MemberPaymentReminderState {
  const cooldownDays =
    Number.isFinite(Number(cooldownDaysInput)) && Number(cooldownDaysInput) >= 0
      ? Number(cooldownDaysInput)
      : DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS

  const isExpelledOrExpired = Boolean(
    member?.expelled || member?.status === 'expired' || member?.status_clana === 'ISPISAN'
  )
  const isUnpaid = isMemberUnpaidForReminder(member)
  const hasEmail = Boolean(member?.email && String(member.email).trim().includes('@'))
  const isEligibleTarget = Boolean(isUnpaid && !member?.doNotContact && hasEmail)

  const lastReminderAt = member?.lastPaymentReminderAt ? String(member.lastPaymentReminderAt) : null
  const paidAfter = hasPaymentAfterLastReminder(member)
  const hasActiveReminder = Boolean(lastReminderAt && !paidAfter && isUnpaid)

  const rawCount = Number(member?.paymentReminderCount || 0)
  const activeCycleCount = hasActiveReminder ? Math.max(1, rawCount) : 0

  let daysSinceLastReminder: number | null = null
  if (lastReminderAt) {
    const ts = new Date(lastReminderAt).getTime()
    if (Number.isFinite(ts)) {
      daysSinceLastReminder = Math.max(0, Math.floor((nowMs - ts) / (24 * 60 * 60 * 1000)))
    }
  }

  let daysUntilCooldownEnds = 0
  let isInCooldown = false
  if (hasActiveReminder && cooldownDays > 0 && lastReminderAt) {
    const ts = new Date(lastReminderAt).getTime()
    if (Number.isFinite(ts)) {
      const cooldownMs = cooldownDays * 24 * 60 * 60 * 1000
      const elapsed = nowMs - ts
      if (elapsed < cooldownMs) {
        isInCooldown = true
        daysUntilCooldownEnds = Math.max(1, Math.ceil((cooldownMs - elapsed) / (24 * 60 * 60 * 1000)))
      }
    }
  }

  const isReadyForSecond = Boolean(
    isEligibleTarget && hasActiveReminder && activeCycleCount === 1 && !isInCooldown
  )
  const hasSecondSent = Boolean(hasActiveReminder && activeCycleCount >= 2)
  const recommendedStage: 1 | 2 = hasActiveReminder ? 2 : 1

  return {
    isUnpaid,
    isExpelledOrExpired,
    hasEmail,
    isEligibleTarget,
    hasPaymentAfterReminder: paidAfter,
    hasActiveReminder,
    activeCycleCount,
    lastReminderAt,
    daysSinceLastReminder,
    cooldownDays,
    daysUntilCooldownEnds,
    isInCooldown,
    isReadyForSecond,
    hasSecondSent,
    recommendedStage,
  }
}

export function renderMemberPaymentTemplate(
  template: string,
  member: MemberReminderCandidateLike | null | undefined,
  fallbackName = 'Ivan Horvat'
): string {
  const name = (member?.name || fallbackName).trim()
  const email = (member?.email || '').trim()
  const registryNumber = (member?.registryNumber || '—').trim()
  const membershipNumber = (member?.membershipNumber || '—').trim()

  const rawDate = member?.lastPaymentReminderAt ? formatDateDMY(member.lastPaymentReminderAt) : ''
  const validDate = rawDate && rawDate !== '—' ? rawDate : ''
  const lastReminderDate = validDate || 'ranije'
  const lastReminderDatePhrase = validDate ? ` od ${validDate}` : ''
  const currentYear = String(new Date().getFullYear())

  return String(template || '')
    .replace(/{{name}}/gi, name)
    .replace(/{{ime}}/gi, name)
    .replace(/{{email}}/gi, email)
    .replace(/{{registryNumber}}/gi, registryNumber)
    .replace(/{{membershipNumber}}/gi, membershipNumber)
    .replace(/{{lastReminderDatePhrase}}/gi, lastReminderDatePhrase)
    .replace(/{{lastReminderDate}}/gi, lastReminderDate)
    .replace(/{{year}}/gi, currentYear)
}
