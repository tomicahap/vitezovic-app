import { formatDateDMY, formatDateLong } from "./utils"

export interface CroatianMonthOption {
  value: string
  label: string
  short: string
}

export const CROATIAN_MONTHS: CroatianMonthOption[] = [
  { value: "01", label: "Siječanj", short: "SIJ" },
  { value: "02", label: "Veljača", short: "VEL" },
  { value: "03", label: "Ožujak", short: "OŽU" },
  { value: "04", label: "Travanj", short: "TRA" },
  { value: "05", label: "Svibanj", short: "SVI" },
  { value: "06", label: "Lipanj", short: "LIP" },
  { value: "07", label: "Srpanj", short: "SRP" },
  { value: "08", label: "Kolovoz", short: "KOL" },
  { value: "09", label: "Rujan", short: "RUJ" },
  { value: "10", label: "Listopad", short: "LIS" },
  { value: "11", label: "Studeni", short: "STU" },
  { value: "12", label: "Prosinac", short: "PRO" },
]

export interface LectureScheduleLike {
  date_tbd?: boolean | number | null
  planned_month?: string | null
  status?: string | null
  date?: string | null
}

/**
 * Provjerava je li predavanje u najavi za određeni mjesec bez još dogovorenog točnog datuma.
 */
export function isLectureAnnouncement(lecture?: LectureScheduleLike | null): boolean {
  if (!lecture) return false
  if (Number(lecture.date_tbd) === 1 || lecture.date_tbd === true) return true
  if (lecture.status === "announced") return true
  const rawDate = String(lecture.date || "").trim()
  return /^\d{4}-\d{2}$/.test(rawDate)
}

/**
 * Vraća planirani mjesec u formatu YYYY-MM ako postoji, inače null.
 */
export function getLecturePlannedMonth(lecture?: LectureScheduleLike | null): string | null {
  if (!lecture) return null
  const pm = String(lecture.planned_month || "").trim()
  const pmMatch = pm.match(/^(\d{4})-(\d{1,2})/)
  if (pmMatch) {
    return `${pmMatch[1]}-${pmMatch[2].padStart(2, "0")}`
  }
  const rawDate = String(lecture.date || "").trim()
  const dateMatch = rawDate.match(/^(\d{4})-(\d{1,2})/)
  if (dateMatch) {
    return `${dateMatch[1]}-${dateMatch[2].padStart(2, "0")}`
  }
  return null
}

/**
 * Formatira YYYY-MM u čitljivi hrvatski naziv mjeseca i godine (npr. "Svibanj 2026").
 */
export function formatPlannedMonthLabel(ym?: string | null): string {
  const raw = String(ym || "").trim()
  const match = raw.match(/^(\d{4})-(\d{1,2})/)
  if (!match) return raw || "Nepoznat mjesec"
  const year = match[1]
  const monthNum = match[2].padStart(2, "0")
  const found = CROATIAN_MONTHS.find((m) => m.value === monthNum)
  return found ? `${found.label} ${year}` : `${monthNum}/${year}`
}

/**
 * Vraća kratku oznaku mjeseca, godine i punog naziva za kartice i bedževe.
 */
export function formatPlannedMonthShort(ym?: string | null): {
  shortMonth: string
  year: string
  monthName: string
} {
  const raw = String(ym || "").trim()
  const match = raw.match(/^(\d{4})-(\d{1,2})/)
  if (!match) return { shortMonth: "—", year: "—", monthName: "Nepoznat mjesec" }
  const year = match[1]
  const monthNum = match[2].padStart(2, "0")
  const found = CROATIAN_MONTHS.find((m) => m.value === monthNum)
  return {
    shortMonth: found ? found.short : monthNum,
    year,
    monthName: found ? found.label : monthNum,
  }
}

/**
 * Formatira prikaz datuma predavanja za detalje, liste i zaglavlja.
 */
export function formatLectureDateDisplay(lecture?: LectureScheduleLike | null): string {
  if (!lecture) return "Nepoznat datum"
  if (isLectureAnnouncement(lecture)) {
    const ym = getLecturePlannedMonth(lecture)
    return ym ? `${formatPlannedMonthLabel(ym)} (u najavi)` : "U najavi (čeka se datum)"
  }
  return formatDateLong(lecture.date)
}

/**
 * Formatira kraći prikaz datuma predavanja za kartice, brzu pretragu i kartu.
 */
export function formatLectureDateShort(lecture?: LectureScheduleLike | null): string {
  if (!lecture) return "Nepoznat datum"
  if (isLectureAnnouncement(lecture)) {
    const ym = getLecturePlannedMonth(lecture)
    return ym ? `${formatPlannedMonthLabel(ym)} • u najavi` : "U najavi"
  }
  return formatDateDMY(lecture.date, "Nepoznat datum")
}

/**
 * Određuje hitnost podsjetnika za najavljeno predavanje u odnosu na trenutni mjesec.
 */
export function getAnnouncementUrgency(
  plannedMonth?: string | null,
  now: Date = new Date()
): {
  level: "overdue" | "current" | "upcoming"
  label: string
  cls: string
} {
  const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`
  const ym = String(plannedMonth || "").trim().slice(0, 7)

  if (ym && /^\d{4}-\d{2}$/.test(ym)) {
    if (ym < currentYM) {
      return {
        level: "overdue",
        label: "Prošao planirani mjesec — postavi datum!",
        cls: "border-red-300 bg-red-100 text-red-800",
      }
    }
    if (ym === currentYM) {
      return {
        level: "current",
        label: "Tekući mjesec — dogovori datum",
        cls: "border-amber-400 bg-amber-100 text-amber-900",
      }
    }
  }

  return {
    level: "upcoming",
    label: "U najavi — čeka se datum",
    cls: "border-amber-300 bg-amber-50 text-amber-800",
  }
}

/**
 * Vraća predloženi točan datum (YYYY-MM-DD) prilikom potvrde najavljenog predavanja.
 */
export function getDefaultExactDateForMonth(
  plannedMonth?: string | null,
  now: Date = new Date()
): string {
  const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`
  const currentYM = todayIso.slice(0, 7)
  const ym = String(plannedMonth || "").trim().slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(ym)) return todayIso
  if (ym === currentYM) return todayIso
  return `${ym}-01`
}

/**
 * Vraća zadani mjesec i godinu kod unosa nove najave (tekući mjesec do 15., inače sljedeći).
 */
export function getDefaultAnnouncementMonth(now: Date = new Date()): {
  year: string
  month: string
} {
  const day = now.getDate()
  const target = day <= 15
    ? new Date(now.getFullYear(), now.getMonth(), 1)
    : new Date(now.getFullYear(), now.getMonth() + 1, 1)
  return {
    year: String(target.getFullYear()),
    month: String(target.getMonth() + 1).padStart(2, "0"),
  }
}
