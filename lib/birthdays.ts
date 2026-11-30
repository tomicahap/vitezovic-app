import { inspectMemberDate } from "@/lib/date-validation"
import { formatDateDMY } from "@/lib/utils"
import { isAdminAccountEntry, type Member } from "@/contexts/members-context"

export interface BirthdayWindowMatch {
  id: number
  name: string
  birthDate: string
  dateLabel: string
  celebrationDate: string
  diffDays: number
  turningAge?: number
  member: Member
}

export interface BirthdayOffsetInfo {
  diffDays: number
  celebrationYear: number
  month: number
  day: number
  birthYear: number
}

const MS_PER_DAY = 1000 * 60 * 60 * 24

function resolveCelebrationMonthDay(year: number, month: number, day: number): { month: number; day: number } {
  if (month === 2 && day === 29) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    if (!isLeap) {
      return { month: 2, day: 28 }
    }
  }
  return { month, day }
}

/**
 * Računa najbliži pomak rođendana u danima u odnosu na referentni datum.
 * Negativne vrijednosti označavaju prošle dane (npr. -1 = jučer), 0 = danas,
 * a pozitivne nadolazeće dane (npr. +1 = sutra).
 */
export function getBirthdayOffsetDays(
  birthDate?: string | null,
  referenceDate: Date = new Date()
): BirthdayOffsetInfo | null {
  if (!birthDate) return null
  const inspected = inspectMemberDate(birthDate)
  if (!inspected.isoDate) return null

  const parts = inspected.isoDate.split("-").map(Number)
  if (parts.length !== 3) return null
  const [birthYear, month, day] = parts
  if (!month || !day) return null

  const refYear = referenceDate.getFullYear()
  const todayUtc = Date.UTC(refYear, referenceDate.getMonth(), referenceDate.getDate())

  let best: BirthdayOffsetInfo | null = null
  for (const candidateYear of [refYear - 1, refYear, refYear + 1]) {
    const resolved = resolveCelebrationMonthDay(candidateYear, month, day)
    const candidateUtc = Date.UTC(candidateYear, resolved.month - 1, resolved.day)
    const diffDays = Math.round((candidateUtc - todayUtc) / MS_PER_DAY)

    if (
      !best ||
      Math.abs(diffDays) < Math.abs(best.diffDays) ||
      (Math.abs(diffDays) === Math.abs(best.diffDays) && diffDays >= 0 && best.diffDays < 0)
    ) {
      best = {
        diffDays,
        celebrationYear: candidateYear,
        month,
        day,
        birthYear,
      }
    }
  }

  return best
}

/**
 * Vraća sve živuće i neispisane članove kojima je rođendan unutar ±windowDays dana.
 * Sortiranje: Danas! (0) prvi, zatim nadolazeći (+1, +2...), zatim nedavni (-1, -2...), pa abecedno.
 */
export function getMembersInBirthdayWindow(
  members: Member[],
  windowDays = 2,
  referenceDate: Date = new Date()
): BirthdayWindowMatch[] {
  if (!Array.isArray(members) || members.length === 0) return []

  const matches: BirthdayWindowMatch[] = []
  for (const m of members) {
    if (!m || isAdminAccountEntry(m) || m.deceased || m.expelled || !m.birthDate) continue
    const offset = getBirthdayOffsetDays(m.birthDate, referenceDate)
    if (!offset) continue
    if (offset.diffDays < -windowDays || offset.diffDays > windowDays) continue

    const resolved = resolveCelebrationMonthDay(offset.celebrationYear, offset.month, offset.day)
    const dateLabel = `${String(offset.day).padStart(2, "0")}/${String(offset.month).padStart(2, "0")}`
    const celebrationIso = `${String(offset.celebrationYear).padStart(4, "0")}-${String(resolved.month).padStart(2, "0")}-${String(resolved.day).padStart(2, "0")}`
    const celebrationDate = formatDateDMY(celebrationIso, dateLabel)
    const turningAge =
      offset.birthYear >= 1900 && offset.birthYear <= offset.celebrationYear
        ? offset.celebrationYear - offset.birthYear
        : undefined

    matches.push({
      id: m.id,
      name: m.name,
      birthDate: m.birthDate,
      dateLabel,
      celebrationDate,
      diffDays: offset.diffDays,
      turningAge,
      member: m,
    })
  }

  const priority = (diff: number) => {
    if (diff === 0) return 0
    if (diff > 0) return diff
    return 100 + Math.abs(diff)
  }

  return matches.sort(
    (a, b) => priority(a.diffDays) - priority(b.diffDays) || a.name.localeCompare(b.name, "hr")
  )
}

export function getBirthdayRelativeLabel(diffDays: number): string {
  if (diffDays === 0) return "Danas!"
  if (diffDays === 1) return "Sutra"
  if (diffDays === -1) return "Jučer"
  if (diffDays > 1) return `Za ${diffDays} dana`
  return `Prije ${Math.abs(diffDays)} dana`
}

export function getBirthdayWindowRangeLabel(windowDays = 2, referenceDate: Date = new Date()): string {
  const start = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate() - windowDays)
  const end = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate() + windowDays)
  return `${formatDateDMY(start)} – ${formatDateDMY(end)}`
}
