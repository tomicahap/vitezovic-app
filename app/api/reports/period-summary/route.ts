import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import DatabaseConstructor from 'better-sqlite3'
import { DatabaseService } from '@/lib/database'
import { getPhysicalLibraryDb } from '@/lib/physical-library-db'
import { getDigitalLibraryDb } from '@/lib/digital-library-db'
import { getMailcrawlDbPath } from '@/lib/db-path'
import { CHANGELOG_DATA } from '@/lib/changelog-data'
import { computeMemberStates, type MemberPayment } from '@/lib/member-status'
import { getInquiryStatusCategory } from '@/lib/inquiry-permissions'
import { INQUIRY_FEEDBACK_QUESTIONS } from '@/lib/inquiry-feedback'
import { getGoogleWorkspaceClients } from '@/lib/google-auth'
import { requireReportsAccess } from '@/lib/report-auth-server'
import {
  DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS,
  getMemberPaymentReminderState,
} from '@/lib/member-payment-reminders'
import { ENTITY_TYPE_LABELS } from '@/lib/trash'
import {
  formatDateDMY,
  getMemberActiveFunctions,
  isBoardMember,
} from '@/lib/utils'
import type { ReportCompareMode } from '@/lib/report-config'

const Database = (DatabaseConstructor as any).default || DatabaseConstructor

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const revalidate = 0

export interface NormalizedReportPayment {
  id: string
  memberId: number
  memberName: string
  registryNumber: string
  date: string // YYYY-MM-DD
  rawDate: string
  amount: number
  note: string
  forYear?: number
  source: 'member_json' | 'payments_table'
}

export interface ReactivatedMemberEntry {
  id: number
  name: string
  email: string
  registryNumber: string
  membershipNumber: string
  previousStatus: string
  previousCategory: 'expelled_inactive' | 'overdue'
  reactivatedAt: string
  previousPaymentDate: string | null
  gapDays: number | null
  paymentAmount: number
  method: 'uplata' | 'rucno'
  reason: string
  currentStatus: string
}

function isAdminRow(m: any): boolean {
  if (!m) return true
  const role = String(m.role || '').trim().toLowerCase()
  const email = String(m.email || '').trim().toLowerCase()
  const name = String(m.name || '').trim().toLowerCase()
  return (
    role === 'admin' ||
    email === 'admin' ||
    name === 'administrator' ||
    name === 'rezervni administrator'
  )
}

function parseAnyDateToIso(raw?: string | null): string | null {
  if (!raw) return null
  const trimmed = String(raw).trim()
  if (!trimmed || trimmed === '-' || trimmed === '—' || trimmed === '?') return null

  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (isoMatch) {
    const y = Number(isoMatch[1])
    const m = Number(isoMatch[2])
    const d = Number(isoMatch[3])
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }
  }

  const slashMatch = trimmed.match(/^(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(\d{4})/)
  if (slashMatch) {
    const d = Number(slashMatch[1])
    const m = Number(slashMatch[2])
    const y = Number(slashMatch[3])
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }
  }

  const dotMatch = trimmed.match(/^(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(\d{4})/)
  if (dotMatch) {
    const d = Number(dotMatch[1])
    const m = Number(dotMatch[2])
    const y = Number(dotMatch[3])
    if (y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    }
  }

  const parsed = new Date(trimmed)
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10)
  }
  return null
}

function extractPaymentAmount(rawAmount: any, rawDate?: string | null, rawNote?: string | null): number {
  const numeric = Number(String(rawAmount ?? '').replace(',', '.'))
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.round(numeric * 100) / 100
  }
  const sources = [String(rawDate || ''), String(rawNote || '')]
  for (const src of sources) {
    const match = src.match(/(\d+(?:[.,]\d{1,2})?)\s*(?:€|eur\b)/i)
    if (match) {
      const parsed = parseFloat(match[1].replace(',', '.'))
      if (Number.isFinite(parsed) && parsed > 0) {
        return Math.round(parsed * 100) / 100
      }
    }
  }
  return 0
}

function parseDonationAmount(raw: any): number {
  const cleaned = String(raw ?? '0').replace(',', '.').replace(/[^0-9.\-]/g, '')
  const num = parseFloat(cleaned)
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0
}

function daysBetweenIso(earlierIso: string, laterIso: string): number {
  const a = new Date(`${earlierIso}T12:00:00Z`).getTime()
  const b = new Date(`${laterIso}T12:00:00Z`).getTime()
  if (isNaN(a) || isNaN(b)) return 0
  return Math.floor((b - a) / (1000 * 60 * 60 * 24))
}

function addDaysIso(isoDate: string, deltaDays: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`)
  if (isNaN(d.getTime())) return isoDate
  d.setUTCDate(d.getUTCDate() + deltaDays)
  return d.toISOString().slice(0, 10)
}

function shiftYearIso(isoDate: string, deltaYears: number): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return isoDate
  const year = Number(m[1]) + deltaYears
  const month = Number(m[2])
  const day = Number(m[3])
  const lastDayOfTargetMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const clampedDay = Math.min(day, lastDayOfTargetMonth)
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(clampedDay).padStart(2, '0')}`
}

function safeJsonArray(raw: any): any[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return []
    try {
      const parsed = JSON.parse(trimmed)
      if (typeof parsed === 'string') {
        const parsed2 = JSON.parse(parsed)
        return Array.isArray(parsed2) ? parsed2 : []
      }
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function buildComparisonMetric(current: number, previous: number) {
  const cur = Math.round(current * 100) / 100
  const prev = Math.round(previous * 100) / 100
  const delta = Math.round((cur - prev) * 100) / 100
  const deltaPct =
    prev > 0 ? Math.round(((cur - prev) / prev) * 100) : cur > 0 ? 100 : 0
  return { current: cur, previous: prev, delta, deltaPct }
}

function extractNormalizedMemberPayments(
  member: any,
  sqlPaymentsForMember: any[]
): NormalizedReportPayment[] {
  const memberId = Number(member.id)
  const memberName = String(member.name || `Član #${memberId}`).trim()
  const registryNumber = String(member.registryNumber || member.membershipNumber || '').trim()

  const candidates: NormalizedReportPayment[] = []

  const jsonList = safeJsonArray(member.payments)
  for (let idx = 0; idx < jsonList.length; idx++) {
    const p = jsonList[idx]
    if (!p || typeof p !== 'object') continue
    const isoDate = parseAnyDateToIso(p.date)
    if (!isoDate) continue
    const amount = extractPaymentAmount(p.amount, p.date, p.note)
    const note = String(p.note || '').trim() || 'Godišnja članarina'
    const forYear =
      p.forYear !== undefined && p.forYear !== null && String(p.forYear).trim() !== ''
        ? Number(p.forYear)
        : undefined
    candidates.push({
      id: String(p.id || `json-${memberId}-${idx}`),
      memberId,
      memberName,
      registryNumber,
      date: isoDate,
      rawDate: String(p.date || isoDate),
      amount,
      note,
      forYear: Number.isInteger(forYear) ? forYear : undefined,
      source: 'member_json',
    })
  }

  for (const sp of sqlPaymentsForMember) {
    const isoDate = parseAnyDateToIso(sp.date) || parseAnyDateToIso(sp.created_at)
    if (!isoDate) continue
    const amount = extractPaymentAmount(sp.amount, sp.date, sp.note)
    const alreadyExists = candidates.some(
      (c) => c.date === isoDate && Math.abs(c.amount - amount) < 0.01
    )
    if (!alreadyExists) {
      candidates.push({
        id: `sql-${sp.id}`,
        memberId,
        memberName,
        registryNumber,
        date: isoDate,
        rawDate: String(sp.date || isoDate),
        amount,
        note: String(sp.note || '').trim() || 'Godišnja članarina',
        source: 'payments_table',
      })
    }
  }

  const byDate = new Map<string, NormalizedReportPayment[]>()
  for (const item of candidates) {
    const list = byDate.get(item.date) || []
    list.push(item)
    byDate.set(item.date, list)
  }

  const deduped: NormalizedReportPayment[] = []
  for (const [, list] of byDate.entries()) {
    const positiveItems = list.filter((i) => i.amount > 0)
    if (positiveItems.length > 0) {
      for (const pos of positiveItems) {
        deduped.push(pos)
      }
      for (const zero of list) {
        if (
          zero.amount <= 0 &&
          zero.note &&
          !/^(uvezeno|godišnja članarina)$/i.test(zero.note)
        ) {
          deduped.push(zero)
        }
      }
    } else {
      deduped.push(list[0])
    }
  }

  return deduped.sort((a, b) => a.date.localeCompare(b.date))
}

function tableExists(db: any, tableName: string): boolean {
  try {
    return Boolean(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
        .get(tableName)
    )
  } catch {
    return false
  }
}

export async function GET(request: NextRequest) {
  let db: any = null
  try {
    const auth = requireReportsAccess(request)
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status })
    }

    const { searchParams } = new URL(request.url)
    const startDate = searchParams.get('startDate') || ''
    const endDate = searchParams.get('endDate') || ''
    const rawCompare = (searchParams.get('compare') || 'previous').trim().toLowerCase()
    const compareMode: ReportCompareMode =
      rawCompare === 'yoy' || rawCompare === 'none' ? rawCompare : 'previous'

    if (!startDate || !endDate) {
      return NextResponse.json(
        { error: 'Parametri startDate i endDate su obavezni (YYYY-MM-DD).' },
        { status: 400 }
      )
    }

    const dbPath = DatabaseService.getDatabasePath()
    db = new Database(dbPath, { readonly: true })

    // Postavke pragova statusa članstva & podsjetnika
    let overdueAfterDays = 365
    let expiredAfterDays = 730
    let requirePaymentToBeActive = false
    let reminderCooldownDays = DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS
    try {
      const settingsCols = new Set(
        (db.prepare('PRAGMA table_info(settings)').all() as Array<{ name: string }>).map((c) => c.name)
      )
      const cooldownExpr = settingsCols.has('paymentReminderCooldownDays')
        ? 'paymentReminderCooldownDays'
        : `${DEFAULT_PAYMENT_REMINDER_COOLDOWN_DAYS} AS paymentReminderCooldownDays`
      const sRow = db
        .prepare(
          `SELECT overdueAfterDays, inactiveAfterDays, requirePaymentToBeActive, ${cooldownExpr} FROM settings WHERE id = 1`
        )
        .get() as any
      if (sRow) {
        if (Number(sRow.overdueAfterDays) > 0) overdueAfterDays = Number(sRow.overdueAfterDays)
        if (Number(sRow.inactiveAfterDays) > 0) expiredAfterDays = Number(sRow.inactiveAfterDays)
        requirePaymentToBeActive = Boolean(sRow.requirePaymentToBeActive)
        if (Number(sRow.paymentReminderCooldownDays) >= 1) {
          reminderCooldownDays = Number(sRow.paymentReminderCooldownDays)
        }
      }
    } catch {}
    const statusSettings = { overdueAfterDays, expiredAfterDays, requirePaymentToBeActive }

    // Dohvati eventualne uplate iz SQL tablice payments i poveži po memberId
    const sqlPaymentsByMember = new Map<number, any[]>()
    try {
      if (tableExists(db, 'payments')) {
        const sqlPayRows = db
          .prepare('SELECT id, memberId, date, amount, note, created_at FROM payments')
          .all() as any[]
        for (const sp of sqlPayRows) {
          const mid = Number(sp.memberId)
          if (!Number.isFinite(mid)) continue
          const arr = sqlPaymentsByMember.get(mid) || []
          arr.push(sp)
          sqlPaymentsByMember.set(mid, arr)
        }
      }
    } catch {}

    // Svi ne-admin članovi
    const rawMembers = db.prepare('SELECT * FROM members ORDER BY id ASC').all() as any[]
    const allNonAdminMembers = rawMembers.filter((m) => !isAdminRow(m))

    // Aktivnosti u razdoblju
    const allPeriodLogs = db
      .prepare(
        `SELECT id, userName, userRole, action, details, timestamp
         FROM activity_logs
         WHERE substr(timestamp, 1, 10) >= ? AND substr(timestamp, 1, 10) <= ?
         ORDER BY id DESC`
      )
      .all(startDate, endDate) as any[]

    // 1. OBRADA ČLANSTVA, NOVIH ČLANOVA, UPLATA, REAKTIVACIJA, PODSJETNIKA I HIGIJENE
    const newMembers: any[] = []
    const newMemberIds = new Set<number>()
    const periodPayments: NormalizedReportPayment[] = []
    const payingMemberIds = new Set<number>()
    const reactivatedMembers: ReactivatedMemberEntry[] = []
    const reactivatedMemberIds = new Set<number>()
    const memberById = new Map<number, any>()
    const memberByNameLower = new Map<string, any>()
    const allNormalizedPayments: Array<NormalizedReportPayment & { isNew?: boolean }> = []

    let activeMembersCount = 0
    let overdueMembersCount = 0
    let inactiveExpelledMembersCount = 0
    let deceasedMembersCount = 0
    let honoraryMembersCount = 0
    let billableMembersCount = 0

    let doNotContactCount = 0
    let missingEmailCount = 0
    let missingOibCount = 0

    let firstRemindersInPeriod = 0
    let secondRemindersInPeriod = 0
    let convertedAfterReminderCount = 0
    let eligibleForFirstReminder = 0
    let eligibleForSecondReminder = 0

    const activeBoardMembers: Array<{
      id: number
      name: string
      email: string
      functions: string[]
    }> = []

    const expiringMandates: Array<{
      memberId: number
      memberName: string
      functionName: string
      endDate: string
      daysRemaining: number
      isExpiredRecently: boolean
    }> = []

    const todayIso = new Date().toISOString().slice(0, 10)

    const completeness = {
      total: allNonAdminMembers.length,
      withOib: 0,
      withBirthDate: 0,
      withBirthPlace: 0,
      withPhone: 0,
      withAddress: 0,
      withOccupation: 0,
      withWorkExperience: 0,
      withHobbiesSkills: 0,
      withForeignLanguages: 0,
      withResearchAreas: 0,
    }

    const submittedMemberForms: Array<{
      id: number
      name: string
      submittedAt: string
      updatedFields: string[]
    }> = []
    let viewedMemberFormsCount = 0
    let dataRequestsSentCount = 0
    let birthdayEmailsSentCount = 0
    let invitationsSentCount = 0

    for (const m of allNonAdminMembers) {
      const mId = Number(m.id)
      const normalizedPayments = extractNormalizedMemberPayments(
        m,
        sqlPaymentsByMember.get(mId) || []
      )
      const isHonorary = Boolean(m.honorary === 1 || m.honorary === true)
      const isExempt = Boolean(
        m.exemptFromPayment === 1 ||
          m.exemptFromPayment === true ||
          m.exempt_from_payment === 1
      )
      const isExpelled = Boolean(m.expelled === 1 || m.expelled === true)
      const isDeceased = Boolean(m.deceased === 1 || m.deceased === true)
      const isDoNotContact = Boolean(
        m.do_not_contact === 1 || m.do_not_contact === true || m.doNotContact === true
      )

      const memberPaymentsForState: MemberPayment[] = normalizedPayments.map((p) => ({
        id: p.id,
        date: p.date,
        amount: p.amount,
        note: p.note,
        forYear: p.forYear,
      }))

      const liveState = computeMemberStates(
        {
          id: mId,
          name: m.name,
          joinDate: m.joinDate || '',
          payments: memberPaymentsForState,
          deceased: isDeceased,
          expelled: isExpelled,
          honorary: isHonorary,
          exemptFromPayment: isExempt,
          datum_zadnje_uplate: m.datum_zadnje_uplate,
        },
        statusSettings
      )

      const enrichedMember = {
        ...m,
        deceased: isDeceased,
        expelled: isExpelled,
        honorary: isHonorary,
        exemptFromPayment: isExempt,
        doNotContact: isDoNotContact,
        normalizedPayments,
        liveState,
      }
      memberById.set(mId, enrichedMember)
      if (m.name) {
        memberByNameLower.set(String(m.name).trim().toLowerCase(), enrichedMember)
      }

      if (isDeceased) {
        deceasedMembersCount++
      } else {
        if (isHonorary) honoraryMembersCount++
        if (liveState.status === 'expired') {
          inactiveExpelledMembersCount++
        } else if (liveState.paymentStatus === 'overdue') {
          overdueMembersCount++
          if (!isHonorary && !isExempt) billableMembersCount++
        } else {
          activeMembersCount++
          if (!isHonorary && !isExempt) billableMembersCount++
        }

        if (isDoNotContact) doNotContactCount++
        if (!String(m.email || '').trim()) missingEmailCount++
        if (!String(m.oib || '').trim()) missingOibCount++

        if (!isExpelled && isBoardMember(enrichedMember)) {
          activeBoardMembers.push({
            id: mId,
            name: m.name,
            email: m.email || '',
            functions: getMemberActiveFunctions(enrichedMember),
          })
        }

        // Provjera mandata koji istječu u narednih 60 dana (ili istekli u zadnjih 30 dana)
        if (!isExpelled) {
          const fnList = safeJsonArray(m.functions)
          for (const fn of fnList) {
            if (!fn || typeof fn !== 'object') continue
            const fnName = String(fn.functionName || fn.name || fn.naziv || '').trim()
            const rawEnd = String(fn.to ?? fn.toYear ?? fn.do ?? fn.endDate ?? fn.mandatDo ?? '').trim()
            if (!fnName || !rawEnd || rawEnd === '?' || rawEnd === '—') continue
            let endIso = parseAnyDateToIso(rawEnd)
            if (!endIso && /^\d{4}$/.test(rawEnd)) {
              endIso = `${rawEnd}-12-31`
            }
            if (!endIso) continue
            const daysRemaining = daysBetweenIso(todayIso, endIso)
            if (daysRemaining >= -30 && daysRemaining <= 60) {
              expiringMandates.push({
                memberId: mId,
                memberName: m.name,
                functionName: fnName,
                endDate: endIso,
                daysRemaining,
                isExpiredRecently: daysRemaining < 0,
              })
            }
          }
        }
      }

      // Novi članovi u razdoblju
      const joinIso = parseAnyDateToIso(m.joinDate)
      const createdIso = parseAnyDateToIso(m.created_at)
      const hasRawJoin = Boolean(
        m.joinDate && String(m.joinDate).trim() !== '' && String(m.joinDate).trim() !== '-'
      )
      const isNewMember =
        (joinIso && joinIso >= startDate && joinIso <= endDate) ||
        (!hasRawJoin &&
          createdIso &&
          createdIso >= startDate &&
          createdIso <= endDate &&
          !isExpelled &&
          !isDeceased &&
          liveState.status === 'active')

      if (isNewMember) {
        newMemberIds.add(mId)
        newMembers.push({
          id: mId,
          name: m.name,
          email: m.email || '',
          phone: m.phone || '',
          registryNumber: m.registryNumber || '',
          membershipNumber: m.membershipNumber || '',
          joinDate: joinIso || createdIso || '',
          created_at: m.created_at,
          status_clana: liveState.status_clana,
        })
      }

      for (const np of normalizedPayments) {
        allNormalizedPayments.push(np)
      }

      // Uplate članarina u razdoblju
      const paymentsInPeriod = normalizedPayments.filter(
        (p) => p.date >= startDate && p.date <= endDate
      )
      for (const p of paymentsInPeriod) {
        periodPayments.push(p)
        payingMemberIds.add(mId)
      }

      // Signal A za ponovno aktivirane članove: uplata nakon razdoblja neaktivnosti ili duga
      if (!isNewMember && !isDeceased && paymentsInPeriod.length > 0) {
        const firstPeriodPayment = paymentsInPeriod[0]
        const priorPayments = normalizedPayments.filter((p) => p.date < firstPeriodPayment.date)
        const lastPriorPayment =
          priorPayments.length > 0 ? priorPayments[priorPayments.length - 1] : null

        const referenceIso = lastPriorPayment?.date || joinIso || null
        let gapDays: number | null = referenceIso
          ? daysBetweenIso(referenceIso, firstPeriodPayment.date)
          : null

        if (lastPriorPayment?.forYear) {
          const forYearIso = `${lastPriorPayment.forYear}-01-01`
          const fyGap = daysBetweenIso(forYearIso, firstPeriodPayment.date)
          gapDays = Math.min(gapDays ?? fyGap, fyGap)
        }

        const isRecentlyJoined = Boolean(
          !lastPriorPayment &&
            joinIso &&
            daysBetweenIso(joinIso, firstPeriodPayment.date) <= overdueAfterDays
        )

        if (!isRecentlyJoined && !isHonorary && !isExempt) {
          let previousCategory: 'expelled_inactive' | 'overdue' | null = null
          let previousStatus = ''

          if (gapDays === null) {
            previousCategory = 'expelled_inactive'
            previousStatus = 'Neaktivan / Bez prijašnjih uplata'
          } else if (gapDays > expiredAfterDays) {
            previousCategory = 'expelled_inactive'
            previousStatus = 'Ispisan / Neaktivan'
          } else if (gapDays > overdueAfterDays) {
            previousCategory = 'overdue'
            previousStatus = 'Neaktivan (Dug članarine)'
          }

          if (previousCategory) {
            reactivatedMemberIds.add(mId)
            reactivatedMembers.push({
              id: mId,
              name: m.name,
              email: m.email || '',
              registryNumber: m.registryNumber || '',
              membershipNumber: m.membershipNumber || '',
              previousStatus,
              previousCategory,
              reactivatedAt: firstPeriodPayment.date,
              previousPaymentDate: lastPriorPayment?.date || null,
              gapDays,
              paymentAmount: firstPeriodPayment.amount,
              method: 'uplata',
              reason: lastPriorPayment
                ? `Ponovna uplata nakon ${gapDays} dana (prethodna uplata: ${formatDateDMY(lastPriorPayment.date)})`
                : joinIso
                ? `Uplata nakon ${gapDays} dana od upisa (${formatDateDMY(joinIso)})`
                : 'Ponovna uplata nakon statusa bez evidencije uplata',
              currentStatus: liveState.status_clana,
            })
          }
        }
      }

      // 1. i 2. faza podsjetnika za članarinu & konverzija nakon podsjetnika
      const historyItems = safeJsonArray(m.payment_reminder_history)
      const periodRemindersForMember: Array<{ date: string; stage: number }> = []
      for (const h of historyItems) {
        const hIso = parseAnyDateToIso(h.sentAt)
        if (hIso && hIso >= startDate && hIso <= endDate) {
          periodRemindersForMember.push({ date: hIso, stage: Number(h.stage || 1) })
        }
      }
      if (periodRemindersForMember.length === 0 && m.last_payment_reminder_at) {
        const lastRemIso = parseAnyDateToIso(m.last_payment_reminder_at)
        if (lastRemIso && lastRemIso >= startDate && lastRemIso <= endDate) {
          const fallbackStage = Number(m.payment_reminder_count || 1) >= 2 ? 2 : 1
          periodRemindersForMember.push({ date: lastRemIso, stage: fallbackStage })
        }
      }

      if (periodRemindersForMember.length > 0) {
        for (const rem of periodRemindersForMember) {
          if (rem.stage >= 2) secondRemindersInPeriod++
          else firstRemindersInPeriod++
        }
        const earliestRemInPeriod = periodRemindersForMember
          .map((r) => r.date)
          .sort((a, b) => a.localeCompare(b))[0]
        const paidAfterReminder = normalizedPayments.some((p) => p.date >= earliestRemInPeriod)
        if (paidAfterReminder) {
          convertedAfterReminderCount++
        }
      }

      const reminderState = getMemberPaymentReminderState(
        {
          id: mId,
          name: m.name,
          email: m.email || '',
          deceased: isDeceased,
          expelled: isExpelled,
          honorary: isHonorary,
          exemptFromPayment: isExempt,
          doNotContact: isDoNotContact,
          status: liveState.status,
          paymentStatus: liveState.paymentStatus,
          status_clana: liveState.status_clana,
          datum_zadnje_uplate: liveState.datum_zadnje_uplate,
          payments: memberPaymentsForState,
          lastPaymentReminderAt: m.last_payment_reminder_at || null,
          paymentReminderCount: Number(m.payment_reminder_count || 0),
          paymentReminderHistory: historyItems,
        },
        reminderCooldownDays
      )
      if (reminderState.isEligibleTarget) {
        if (reminderState.isReadyForSecond) eligibleForSecondReminder++
        else if (!reminderState.hasActiveReminder) eligibleForFirstReminder++
      }

      // Popunjenost matične knjige & forme
      if (String(m.oib || '').trim()) completeness.withOib++
      if (String(m.birthDate || '').trim()) completeness.withBirthDate++
      if (String(m.birth_place || '').trim()) completeness.withBirthPlace++
      if (String(m.phone || m.landline_phone || '').trim()) completeness.withPhone++
      if (String(m.address || '').trim()) completeness.withAddress++
      if (String(m.occupation || '').trim()) completeness.withOccupation++
      if (String(m.work_experience || '').trim()) completeness.withWorkExperience++
      if (String(m.hobbies_skills || '').trim()) completeness.withHobbiesSkills++
      if (String(m.foreign_languages || '').trim()) completeness.withForeignLanguages++
      const rAreas = m.researchAreas || m.research_areas || ''
      if (String(rAreas).replace(/[\[\]"\s]/g, '').length > 0) completeness.withResearchAreas++

      const subDate = m.data_form_submitted_at ? String(m.data_form_submitted_at).slice(0, 10) : ''
      if (subDate && subDate >= startDate && subDate <= endDate) {
        const parsedFields = safeJsonArray(m.data_form_updated_fields)
        submittedMemberForms.push({
          id: mId,
          name: m.name,
          submittedAt: m.data_form_submitted_at,
          updatedFields: parsedFields,
        })
      }

      const viewDate = m.data_form_viewed_at ? String(m.data_form_viewed_at).slice(0, 10) : ''
      if (viewDate && viewDate >= startDate && viewDate <= endDate) viewedMemberFormsCount++

      const reqDate = m.last_missing_data_email_at
        ? String(m.last_missing_data_email_at).slice(0, 10)
        : ''
      if (reqDate && reqDate >= startDate && reqDate <= endDate) dataRequestsSentCount++

      const bdayDate = m.last_birthday_email_at ? String(m.last_birthday_email_at).slice(0, 10) : ''
      if (bdayDate && bdayDate >= startDate && bdayDate <= endDate) birthdayEmailsSentCount++

      const invDate = m.invitation_sent_at ? String(m.invitation_sent_at).slice(0, 10) : ''
      if (invDate && invDate >= startDate && invDate <= endDate) invitationsSentCount++
    }

    expiringMandates.sort((a, b) => a.daysRemaining - b.daysRemaining)

    // Signal B za ponovno aktivirane članove: ručne promjene statusa u activity_logs
    for (const log of allPeriodLogs) {
      const act = String(log.action || '')
      const det = String(log.details || '')
      if (!act.match(/član|clan|status|reaktiv|obnov/i)) continue

      const fromExpelled =
        /expelled:\s*true\s*→\s*false/i.test(det) ||
        /status:\s*(?:expired|inactive)\s*→\s*active/i.test(det) ||
        /status_clana:\s*ISPISAN\s*→\s*AKTIVAN/i.test(det)
      const fromOverdue =
        /status_clana:\s*DUG\s*→\s*AKTIVAN/i.test(det) ||
        /paymentStatus:\s*overdue\s*→\s*paid/i.test(det)

      if (!fromExpelled && !fromOverdue) continue

      const nameMatch = det.match(/Ažuriran član\s+([^:]+):/i)
      const matchedName = nameMatch ? nameMatch[1].trim().toLowerCase() : ''
      const foundMember = matchedName ? memberByNameLower.get(matchedName) : null
      if (!foundMember) continue

      const fId = Number(foundMember.id)
      if (newMemberIds.has(fId) || reactivatedMemberIds.has(fId)) continue
      if (foundMember.deceased) continue

      reactivatedMemberIds.add(fId)
      reactivatedMembers.push({
        id: fId,
        name: foundMember.name,
        email: foundMember.email || '',
        registryNumber: foundMember.registryNumber || '',
        membershipNumber: foundMember.membershipNumber || '',
        previousStatus: fromExpelled ? 'Ispisan / Neaktivan' : 'Neaktivan (Dug članarine)',
        previousCategory: fromExpelled ? 'expelled_inactive' : 'overdue',
        reactivatedAt: String(log.timestamp || '').slice(0, 10) || startDate,
        previousPaymentDate: foundMember.liveState?.datum_zadnje_uplate || null,
        gapDays: null,
        paymentAmount: 0,
        method: 'rucno',
        reason: fromExpelled
          ? 'Ručna reaktivacija statusa člana (Ispisan -> Aktivan)'
          : 'Ručna reaktivacija statusa članarine (Dug -> Aktivan)',
        currentStatus: foundMember.liveState?.status_clana || 'AKTIVAN',
      })
    }

    periodPayments.sort((a, b) => a.date.localeCompare(b.date))
    reactivatedMembers.sort((a, b) => a.reactivatedAt.localeCompare(b.reactivatedAt))

    const paymentsTotalAmount =
      Math.round(periodPayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0) * 100) / 100
    const reactivatedFromInactiveCount = reactivatedMembers.filter(
      (r) => r.previousCategory === 'expelled_inactive'
    ).length
    const reactivatedFromOverdueCount = reactivatedMembers.filter(
      (r) => r.previousCategory === 'overdue'
    ).length

    const totalRemindersInPeriod = firstRemindersInPeriod + secondRemindersInPeriod
    const remindedUniqueInPeriod = Math.max(firstRemindersInPeriod, 0) + Math.max(secondRemindersInPeriod, 0)
    const paymentReminders = {
      firstRemindersInPeriod,
      secondRemindersInPeriod,
      totalRemindersInPeriod,
      convertedAfterReminderCount,
      conversionRatePct:
        remindedUniqueInPeriod > 0
          ? Math.min(100, Math.round((convertedAfterReminderCount / remindedUniqueInPeriod) * 100))
          : 0,
      currentlyOverdueCount: overdueMembersCount + inactiveExpelledMembersCount,
      eligibleForFirstReminder,
      eligibleForSecondReminder,
      cooldownDays: reminderCooldownDays,
    }

    const collectionStats = {
      billableMembersCount,
      paidUniqueMembersInPeriod: payingMemberIds.size,
      collectionRatePct:
        billableMembersCount > 0
          ? Math.min(100, Math.round((payingMemberIds.size / billableMembersCount) * 100))
          : 0,
      averagePaymentEur:
        periodPayments.length > 0
          ? Math.round((paymentsTotalAmount / periodPayments.length) * 100) / 100
          : 0,
    }

    // 3. DONACIJE I CIJELI LIJEVAK KAMPANJE (leads + sent_registry + opt_out_registry iz mailcrawl.db)
    let allMergedDonations: any[] = []
    let donations: any[] = []
    let donationsTotalAmount = 0
    let memberDonationsCount = 0
    let memberDonationsTotalAmount = 0
    let externalDonationsCount = 0
    let externalDonationsTotalAmount = 0

    const donationsCampaign = {
      initialEmailsSentInPeriod: 0,
      followUpEmailsSentInPeriod: 0,
      totalEmailsSentInPeriod: 0,
      bouncedInPeriod: 0,
      optOutsInPeriod: 0,
      thankYouSentInPeriod: 0,
      receiptsIssuedCount: 0,
      receiptsPendingCount: 0,
      publicAckConsentCount: 0,
      conversionRatePct: 0,
      campaignTargetEur: 5000,
      totalCollectedAllTimeEur: 0,
      targetProgressPct: 0,
    }

    const mailcrawlDbPath = getMailcrawlDbPath()
    if (fs.existsSync(mailcrawlDbPath)) {
      let mcDb: any = null
      try {
        mcDb = new Database(mailcrawlDbPath, { readonly: true })
        try {
          if (tableExists(mcDb, 'settings')) {
            const tRow = mcDb
              .prepare("SELECT value FROM settings WHERE key = 'campaign_target_eur'")
              .get() as any
            const parsedTarget = parseFloat(String(tRow?.value || '').replace(',', '.'))
            if (Number.isFinite(parsedTarget) && parsedTarget > 0) {
              donationsCampaign.campaignTargetEur = parsedTarget
            }
          }
        } catch {}

        const donationMap = new Map<string, any>()

        if (tableExists(mcDb, 'leads')) {
          const leadCols = new Set(
            (mcDb.prepare('PRAGMA table_info(leads)').all() as Array<{ name: string }>).map(
              (c) => c.name
            )
          )
          const selectFields = [
            'id',
            leadCols.has('member_id') ? 'member_id' : 'NULL AS member_id',
            'name',
            'entity_type',
            'donated_amount',
            'donated_at',
            'donation_note',
            'city',
            'email',
            leadCols.has('email_norm') ? 'email_norm' : "'' AS email_norm",
            leadCols.has('thank_you_sent_at') ? 'thank_you_sent_at' : "'' AS thank_you_sent_at",
          ]
          const rawLeadDonations = mcDb
            .prepare(
              `SELECT ${selectFields.join(', ')}
               FROM leads
               WHERE donated_at IS NOT NULL AND TRIM(donated_at) != ''`
            )
            .all() as any[]

          for (const d of rawLeadDonations) {
            const iso = parseAnyDateToIso(d.donated_at)
            if (!iso) continue
            const amt = parseDonationAmount(d.donated_amount)
            const emailNorm = String(d.email_norm || d.email || '').trim().toLowerCase()
            const key = `lead:${d.id}`
            donationMap.set(key, {
              id: Number(d.id),
              lead_id: Number(d.id),
              member_id: d.member_id || null,
              name: d.name || 'Donator',
              entity_type: d.entity_type || 'tvrtka',
              donated_amount: amt,
              donated_at: iso,
              donation_note: d.donation_note || '',
              city: d.city || '',
              email: d.email || '',
              email_norm: emailNorm,
              isMemberDonor: Boolean(
                d.member_id || String(d.entity_type || '').toLowerCase() === 'clan'
              ),
              payment_method: '',
              receipt_issued: false,
              public_ack_consent: false,
              thank_you_sent_at: parseAnyDateToIso(d.thank_you_sent_at) || '',
              source: 'leads',
            })
          }
        }

        if (tableExists(mcDb, 'sent_registry')) {
          const srCols = new Set(
            (mcDb.prepare('PRAGMA table_info(sent_registry)').all() as Array<{ name: string }>).map(
              (c) => c.name
            )
          )
          const srSelect = [
            'id',
            'email_norm',
            srCols.has('recipient_email') ? 'recipient_email' : "'' AS recipient_email",
            srCols.has('lead_id') ? 'lead_id' : '0 AS lead_id',
            srCols.has('member_id') ? 'member_id' : 'NULL AS member_id',
            srCols.has('company_name') ? 'company_name' : "'' AS company_name",
            srCols.has('donor_name') ? 'donor_name' : "'' AS donor_name",
            srCols.has('donated_at') ? 'donated_at' : "'' AS donated_at",
            srCols.has('donated_amount') ? 'donated_amount' : "'' AS donated_amount",
            srCols.has('donation_note') ? 'donation_note' : "'' AS donation_note",
            srCols.has('sent_at') ? 'sent_at' : "'' AS sent_at",
            srCols.has('sent_at_iso') ? 'sent_at_iso' : "'' AS sent_at_iso",
            srCols.has('last_sent_at_iso') ? 'last_sent_at_iso' : "'' AS last_sent_at_iso",
            srCols.has('sent_history') ? 'sent_history' : "'[]' AS sent_history",
            srCols.has('followup_stage') ? 'followup_stage' : '0 AS followup_stage',
            srCols.has('delivery_status') ? 'delivery_status' : "'sent' AS delivery_status",
            srCols.has('is_invalid_email') ? 'is_invalid_email' : '0 AS is_invalid_email',
            srCols.has('thank_you_sent_at') ? 'thank_you_sent_at' : "'' AS thank_you_sent_at",
            srCols.has('payment_method') ? 'payment_method' : "'' AS payment_method",
            srCols.has('receipt_issued') ? 'receipt_issued' : '0 AS receipt_issued',
            srCols.has('public_ack_consent') ? 'public_ack_consent' : '0 AS public_ack_consent',
          ]
          const srRows = mcDb
            .prepare(`SELECT ${srSelect.join(', ')} FROM sent_registry`)
            .all() as any[]

          const emailToDonationKey = new Map<string, string>()
          for (const [k, v] of donationMap.entries()) {
            if (v.email_norm) emailToDonationKey.set(v.email_norm, k)
          }

          for (const sr of srRows) {
            const initialIso = parseAnyDateToIso(sr.sent_at_iso || sr.sent_at)
            if (initialIso && initialIso >= startDate && initialIso <= endDate) {
              donationsCampaign.initialEmailsSentInPeriod++
            }

            const historyArr = safeJsonArray(sr.sent_history)
            let countedFollowUpInRow = 0
            for (let idx = 0; idx < historyArr.length; idx++) {
              const item = historyArr[idx]
              const itemStage = Number(item?.stage ?? idx)
              if (idx === 0 && itemStage === 0) continue
              const itemIso = parseAnyDateToIso(item?.sent_at_iso || item?.sent_at || item?.date)
              if (itemIso && itemIso >= startDate && itemIso <= endDate) {
                countedFollowUpInRow++
              }
            }
            if (countedFollowUpInRow === 0 && Number(sr.followup_stage || 0) >= 1) {
              const lastIso = parseAnyDateToIso(sr.last_sent_at_iso)
              if (
                lastIso &&
                lastIso >= startDate &&
                lastIso <= endDate &&
                lastIso !== initialIso
              ) {
                countedFollowUpInRow = 1
              }
            }
            donationsCampaign.followUpEmailsSentInPeriod += countedFollowUpInRow

            const isBounced =
              String(sr.delivery_status || '').toLowerCase() === 'bounced' ||
              Number(sr.is_invalid_email || 0) === 1
            if (isBounced) {
              const bounceDateIso = parseAnyDateToIso(
                sr.last_sent_at_iso || sr.sent_at_iso || sr.sent_at
              )
              if (bounceDateIso && bounceDateIso >= startDate && bounceDateIso <= endDate) {
                donationsCampaign.bouncedInPeriod++
              }
            }

            const tyIso = parseAnyDateToIso(sr.thank_you_sent_at)
            if (tyIso && tyIso >= startDate && tyIso <= endDate) {
              donationsCampaign.thankYouSentInPeriod++
            }

            const srDonatedIso = parseAnyDateToIso(sr.donated_at)
            if (srDonatedIso) {
              const srEmailNorm = String(sr.email_norm || sr.recipient_email || '')
                .trim()
                .toLowerCase()
              const existingKey =
                (Number(sr.lead_id) > 0 && donationMap.has(`lead:${sr.lead_id}`)
                  ? `lead:${sr.lead_id}`
                  : null) || (srEmailNorm ? emailToDonationKey.get(srEmailNorm) || null : null)

              if (existingKey && donationMap.has(existingKey)) {
                const ex = donationMap.get(existingKey)
                ex.payment_method = sr.payment_method || ex.payment_method || ''
                ex.receipt_issued = Boolean(sr.receipt_issued) || ex.receipt_issued
                ex.public_ack_consent = Boolean(sr.public_ack_consent) || ex.public_ack_consent
                if (!ex.thank_you_sent_at && tyIso) ex.thank_you_sent_at = tyIso
                if (sr.donor_name && (!ex.name || ex.name === 'Donator')) {
                  ex.name = sr.donor_name
                }
                const srAmt = parseDonationAmount(sr.donated_amount)
                if (ex.donated_amount <= 0 && srAmt > 0) ex.donated_amount = srAmt
              } else {
                const key = `sr:${sr.id}`
                donationMap.set(key, {
                  id: `sr-${sr.id}`,
                  lead_id: Number(sr.lead_id) || null,
                  member_id: sr.member_id || null,
                  name: sr.donor_name || sr.company_name || srEmailNorm || 'Donator',
                  entity_type: sr.member_id ? 'clan' : 'tvrtka',
                  donated_amount: parseDonationAmount(sr.donated_amount),
                  donated_at: srDonatedIso,
                  donation_note: sr.donation_note || '',
                  city: '',
                  email: sr.recipient_email || srEmailNorm || '',
                  email_norm: srEmailNorm,
                  isMemberDonor: Boolean(sr.member_id),
                  payment_method: sr.payment_method || '',
                  receipt_issued: Boolean(sr.receipt_issued),
                  public_ack_consent: Boolean(sr.public_ack_consent),
                  thank_you_sent_at: tyIso || '',
                  source: 'sent_registry',
                })
              }
            }
          }
        }

        if (tableExists(mcDb, 'opt_out_registry')) {
          const optRows = mcDb.prepare('SELECT created_at FROM opt_out_registry').all() as any[]
          for (const opt of optRows) {
            const iso = parseAnyDateToIso(opt.created_at)
            if (iso && iso >= startDate && iso <= endDate) {
              donationsCampaign.optOutsInPeriod++
            }
          }
        }

        allMergedDonations = Array.from(donationMap.values())
        donationsCampaign.totalCollectedAllTimeEur =
          Math.round(
            allMergedDonations.reduce((acc, d) => acc + (Number(d.donated_amount) || 0), 0) * 100
          ) / 100
        donationsCampaign.targetProgressPct =
          donationsCampaign.campaignTargetEur > 0
            ? Math.min(
                100,
                Math.round(
                  (donationsCampaign.totalCollectedAllTimeEur /
                    donationsCampaign.campaignTargetEur) *
                    100
                )
              )
            : 0

        donations = allMergedDonations
          .filter((d) => d.donated_at >= startDate && d.donated_at <= endDate)
          .sort((a, b) => String(a.donated_at).localeCompare(String(b.donated_at)))

        for (const d of donations) {
          const amt = Number(d.donated_amount) || 0
          donationsTotalAmount += amt
          if (d.isMemberDonor) {
            memberDonationsCount++
            memberDonationsTotalAmount += amt
          } else {
            externalDonationsCount++
            externalDonationsTotalAmount += amt
          }
          if (d.receipt_issued) donationsCampaign.receiptsIssuedCount++
          else donationsCampaign.receiptsPendingCount++
          if (d.public_ack_consent) donationsCampaign.publicAckConsentCount++
        }

        donationsTotalAmount = Math.round(donationsTotalAmount * 100) / 100
        memberDonationsTotalAmount = Math.round(memberDonationsTotalAmount * 100) / 100
        externalDonationsTotalAmount = Math.round(externalDonationsTotalAmount * 100) / 100
        donationsCampaign.totalEmailsSentInPeriod =
          donationsCampaign.initialEmailsSentInPeriod +
          donationsCampaign.followUpEmailsSentInPeriod
        donationsCampaign.conversionRatePct =
          donationsCampaign.initialEmailsSentInPeriod > 0
            ? Math.min(
                100,
                Math.round(
                  ((externalDonationsCount / donationsCampaign.initialEmailsSentInPeriod) * 100) * 10
                ) / 10
              )
            : 0
      } catch (mcErr) {
        console.warn('[Report] Error reading donations from mailcrawl.db:', mcErr)
      } finally {
        try {
          mcDb?.close()
        } catch {}
      }
    }

    // 4. SJEDNICE I PRISUTNOST
    const meetingParticipantsCounts = new Map<number, number>()
    try {
      if (tableExists(db, 'meeting_participants')) {
        const mpRows = db
          .prepare(
            "SELECT meeting_id, COUNT(*) as c FROM meeting_participants WHERE LOWER(COALESCE(status,'present')) = 'present' GROUP BY meeting_id"
          )
          .all() as Array<{ meeting_id: number; c: number }>
        for (const r of mpRows) {
          meetingParticipantsCounts.set(Number(r.meeting_id), Number(r.c || 0))
        }
      }
    } catch {}

    const rawMeetings = db
      .prepare(
        `SELECT id, title, type, date, start_time, location, attendee_ids, external_attendees, status
         FROM meetings
         WHERE date IS NOT NULL`
      )
      .all() as any[]
    const allMeetingsWithIso = rawMeetings.map((m) => {
      const memberIdsArr = safeJsonArray(m.attendee_ids)
      const extArr = safeJsonArray(m.external_attendees)
      const mpFallback = meetingParticipantsCounts.get(Number(m.id)) || 0
      const memberAttendeesCount = Math.max(memberIdsArr.length, mpFallback)
      const externalAttendeesCount = extArr.length
      return {
        ...m,
        _isoDate: parseAnyDateToIso(m.date),
        memberAttendeesCount,
        externalAttendeesCount,
        totalAttendeesCount: memberAttendeesCount + externalAttendeesCount,
      }
    })
    const meetings = allMeetingsWithIso
      .filter((m) => m._isoDate && m._isoDate >= startDate && m._isoDate <= endDate)
      .sort((a, b) => String(a._isoDate).localeCompare(String(b._isoDate)))

    // 5. PREDAVANJA I DRUŽENJA + PRISUTNOST
    let allLecturesWithIso: any[] = []
    try {
      if (tableExists(db, 'lectures')) {
        const rawLectures = db
          .prepare(
            `SELECT id, title, type, date, start_time, location, host, attendee_ids, external_attendees, status
             FROM lectures
             WHERE date IS NOT NULL
               AND COALESCE(date_tbd, 0) = 0
               AND COALESCE(status, '') != 'announced'`
          )
          .all() as any[]
        allLecturesWithIso = rawLectures.map((l) => {
          const memberAttendeesCount = safeJsonArray(l.attendee_ids).length
          const externalAttendeesCount = safeJsonArray(l.external_attendees).length
          return {
            ...l,
            _isoDate: parseAnyDateToIso(l.date),
            memberAttendeesCount,
            externalAttendeesCount,
            totalAttendeesCount: memberAttendeesCount + externalAttendeesCount,
          }
        })
      }
    } catch {}
    const lectures = allLecturesWithIso
      .filter((l) => l._isoDate && l._isoDate >= startDate && l._isoDate <= endDate)
      .sort((a, b) => String(a._isoDate).localeCompare(String(b._isoDate)))

    const meetingsTotalAttendees = meetings.reduce((s, m) => s + (m.totalAttendeesCount || 0), 0)
    const lecturesTotalAttendees = lectures.reduce((s, l) => s + (l.totalAttendeesCount || 0), 0)
    const attendanceStats = {
      meetingsTotalAttendees,
      meetingsAvgAttendees:
        meetings.length > 0 ? Math.round((meetingsTotalAttendees / meetings.length) * 10) / 10 : 0,
      lecturesTotalAttendees,
      lecturesAvgAttendees:
        lectures.length > 0 ? Math.round((lecturesTotalAttendees / lectures.length) * 10) / 10 : 0,
      eventsTotalAttendees: meetingsTotalAttendees + lecturesTotalAttendees,
    }

    // 5c. PROJEKTI (aktivni/svi + kreirani u razdoblju)
    let periodProjects: any[] = []
    let projectsCreatedInPeriod: any[] = []
    try {
      if (tableExists(db, 'projects')) {
        periodProjects = db
          .prepare(
            `SELECT id, title, description, status, priority, progress, lead_member_name, start_date, end_date, created_at, updated_at
             FROM projects
             ORDER BY id DESC`
          )
          .all() as any[]
        projectsCreatedInPeriod = periodProjects.filter((p) => {
          const cIso = parseAnyDateToIso(p.start_date) || parseAnyDateToIso(p.created_at)
          return Boolean(cIso && cIso >= startDate && cIso <= endDate)
        })
      }
    } catch {}
    const activeProjectsCount = periodProjects.filter(
      (p) => !['completed', 'završeno', 'zavrseno', 'archived'].includes(String(p.status || '').toLowerCase())
    ).length
    const completedProjectsCount = periodProjects.filter((p) =>
      ['completed', 'završeno', 'zavrseno'].includes(String(p.status || '').toLowerCase())
    ).length

    // 5d. RODOSLOVNI UPITI (Zaprimljeni + Zatvoreni u razdoblju) & ANKETE ZADOVOLJSTVA
    let rawInquiries: any[] = []
    let periodInquiries: any[] = []
    let closedInquiries: any[] = []
    let avgResolutionDays: number | null = null
    let forwardedInquiriesCount = 0
    let completedInquiriesCount = 0
    let activeInProgressInquiriesCount = 0
    let unassignedInquiriesCount = 0
    let inProgressInquiriesCount = 0
    const inquiriesByResearcher: Array<{
      researcherId: number | null
      researcherName: string
      totalAssigned: number
      inProgressCount: number
      completedCount: number
      closedInPeriodCount: number
      inquiries: Array<{
        id: number
        subject: string
        requester_name: string
        inquiry_date: string
        status: string
        stage: 'zaprimljeno' | 'uradu' | 'zavrseno'
        statusLabel: string
      }>
    }> = []

    const inquiryFeedbackReport: {
      totalSent: number
      sentInPeriodCount: number
      totalOpened: number
      totalSubmitted: number
      submittedInPeriodCount: number
      responseRatePct: number
      overallAverage: number
      questionAverages: Array<{
        key: string
        shortTitle: string
        average: number
        count: number
      }>
      financialSupport: {
        da: number
        mozda: number
        ne: number
        bezOdgovora: number
        paymentInfoSentCount: number
      }
      items: Array<{
        id: number
        inquiry_id: number
        subject: string
        requester_name: string
        researcher_name: string
        sent_at: string | null
        submitted_at: string | null
        average_rating: number | null
        financial_support: string | null
        payment_info_sent_at: string | null
        comment: string | null
      }>
      comments: Array<{
        id: number
        inquiry_id: number
        subject: string
        requester_name: string
        researcher_name: string
        submitted_at: string | null
        average_rating: number | null
        comment: string
      }>
    } = {
      totalSent: 0,
      sentInPeriodCount: 0,
      totalOpened: 0,
      totalSubmitted: 0,
      submittedInPeriodCount: 0,
      responseRatePct: 0,
      overallAverage: 0,
      questionAverages: INQUIRY_FEEDBACK_QUESTIONS.map((q) => ({
        key: q.key,
        shortTitle: q.shortTitle,
        average: 0,
        count: 0,
      })),
      financialSupport: {
        da: 0,
        mozda: 0,
        ne: 0,
        bezOdgovora: 0,
        paymentInfoSentCount: 0,
      },
      items: [],
      comments: [],
    }

    const feedbackByInquiryId = new Map<number, any>()

    try {
      const hasInqTable = tableExists(db, 'research_inquiries')
      const hasFbTable = tableExists(db, 'inquiry_feedback')

      if (hasFbTable) {
        const fbCols = new Set(
          (db.prepare('PRAGMA table_info(inquiry_feedback)').all() as Array<{ name: string }>).map(
            (c) => c.name
          )
        )
        const paySentAtExpr = fbCols.has('payment_info_sent_at')
          ? 'f.payment_info_sent_at'
          : 'NULL AS payment_info_sent_at'
        const allFbRows = db
          .prepare(
            `SELECT
              f.id, f.inquiry_id, f.sent_at, f.opened_at, f.submitted_at,
              f.rating_overall, f.rating_clarity, f.rating_communication,
              f.rating_timeliness, f.rating_recommendation, f.average_rating,
              f.financial_support, f.comment, ${paySentAtExpr},
              ri.subject AS inquiry_subject, ri.requester_name AS inquiry_requester_name,
              ri.assigned_to_name AS inquiry_researcher_name, ri.inquiry_date AS inquiry_date
             FROM inquiry_feedback f
             LEFT JOIN research_inquiries ri ON ri.id = f.inquiry_id
             ORDER BY COALESCE(f.submitted_at, f.sent_at, f.created_at) DESC, f.id DESC`
          )
          .all() as any[]

        for (const fb of allFbRows) {
          feedbackByInquiryId.set(Number(fb.inquiry_id), fb)
        }
      }

      if (hasInqTable) {
        const inqCols = new Set(
          (db.prepare('PRAGMA table_info(research_inquiries)').all() as Array<{ name: string }>).map(
            (c) => c.name
          )
        )
        const selectFields = [
          'id',
          'requester_name',
          'subject',
          'status',
          inqCols.has('assigned_to_id') ? 'assigned_to_id' : 'NULL AS assigned_to_id',
          'assigned_to_name',
          inqCols.has('assigned_date') ? 'assigned_date' : 'NULL AS assigned_date',
          'inquiry_date',
          'created_at',
          inqCols.has('updated_at') ? 'updated_at' : 'NULL AS updated_at',
          inqCols.has('email_logs') ? 'email_logs' : 'NULL AS email_logs',
        ]
        rawInquiries = db
          .prepare(`SELECT ${selectFields.join(', ')} FROM research_inquiries ORDER BY id DESC`)
          .all() as any[]

        const filteredRawInq = rawInquiries.filter((inq) => {
          const dIso = parseAnyDateToIso(inq.inquiry_date) || parseAnyDateToIso(inq.created_at)
          return Boolean(dIso && dIso >= startDate && dIso <= endDate)
        })

        const researcherMap = new Map<
          string,
          {
            researcherId: number | null
            researcherName: string
            totalAssigned: number
            inProgressCount: number
            completedCount: number
            closedInPeriodCount: number
            inquiries: Array<{
              id: number
              subject: string
              requester_name: string
              inquiry_date: string
              status: string
              stage: 'zaprimljeno' | 'uradu' | 'zavrseno'
              statusLabel: string
            }>
          }
        >()

        periodInquiries = filteredRawInq.map((inq) => {
          const stage = getInquiryStatusCategory(inq.status)
          const rawAssignedId =
            inq.assigned_to_id !== null &&
            inq.assigned_to_id !== undefined &&
            String(inq.assigned_to_id).trim() !== '' &&
            Number(inq.assigned_to_id) > 0
              ? Number(inq.assigned_to_id)
              : null
          const rawAssignedName = String(inq.assigned_to_name || '').trim()

          let forwardedViaEmail = false
          for (const el of safeJsonArray(inq.email_logs)) {
            if (String(el?.type || '').toLowerCase() === 'to_researcher') {
              forwardedViaEmail = true
              break
            }
          }

          const hasResearcher = Boolean(rawAssignedId || rawAssignedName)
          const isForwarded = hasResearcher || forwardedViaEmail
          const statusLabel =
            stage === 'zavrseno'
              ? 'Završeno'
              : stage === 'uradu'
              ? 'U postupku (u radu)'
              : isForwarded
              ? 'U postupku (dodijeljeno)'
              : 'U postupku (čeka dodjelu)'

          if (isForwarded) forwardedInquiriesCount++
          if (stage === 'zavrseno') completedInquiriesCount++
          else if (stage === 'uradu') activeInProgressInquiriesCount++
          else unassignedInquiriesCount++

          if (isForwarded) {
            const displayResearcherName = rawAssignedName || 'Dodijeljeni istraživač'
            const key = rawAssignedId
              ? `id:${rawAssignedId}`
              : `name:${displayResearcherName.toLowerCase()}`
            let group = researcherMap.get(key)
            if (!group) {
              group = {
                researcherId: rawAssignedId,
                researcherName: displayResearcherName,
                totalAssigned: 0,
                inProgressCount: 0,
                completedCount: 0,
                closedInPeriodCount: 0,
                inquiries: [],
              }
              researcherMap.set(key, group)
            }
            group.totalAssigned++
            if (stage === 'zavrseno') group.completedCount++
            else group.inProgressCount++
            group.inquiries.push({
              id: Number(inq.id),
              subject: inq.subject || '—',
              requester_name: inq.requester_name || '—',
              inquiry_date:
                parseAnyDateToIso(inq.inquiry_date) || parseAnyDateToIso(inq.created_at) || '',
              status: inq.status || 'unassigned',
              stage,
              statusLabel,
            })
          }

          const fb = feedbackByInquiryId.get(Number(inq.id))
          return {
            id: inq.id,
            requester_name: inq.requester_name,
            subject: inq.subject,
            status: inq.status,
            stage,
            statusLabel,
            assigned_to_id: rawAssignedId,
            assigned_to_name: rawAssignedName || null,
            assigned_date: inq.assigned_date || null,
            isForwarded,
            inquiry_date: inq.inquiry_date,
            created_at: inq.created_at,
            updated_at: inq.updated_at || null,
            feedback: fb
              ? {
                  sent_at: fb.sent_at || null,
                  submitted_at: fb.submitted_at || null,
                  average_rating:
                    typeof fb.average_rating === 'number'
                      ? Number(fb.average_rating.toFixed(2))
                      : null,
                  financial_support: fb.financial_support || null,
                  payment_info_sent_at: fb.payment_info_sent_at || null,
                }
              : null,
          }
        })

        // Zatvoreni/završeni predmeti u odabranom razdoblju (uključuje i ranije zaprimljene upite!)
        let resolutionSum = 0
        let resolutionCount = 0
        closedInquiries = rawInquiries
          .filter((inq) => {
            if (getInquiryStatusCategory(inq.status) !== 'zavrseno') return false
            const closedIso = parseAnyDateToIso(inq.updated_at)
            return Boolean(closedIso && closedIso >= startDate && closedIso <= endDate)
          })
          .map((inq) => {
            const receivedIso =
              parseAnyDateToIso(inq.inquiry_date) || parseAnyDateToIso(inq.created_at) || startDate
            const closedIso = parseAnyDateToIso(inq.updated_at) || endDate
            const resolutionDays = Math.max(0, daysBetweenIso(receivedIso, closedIso))
            resolutionSum += resolutionDays
            resolutionCount++

            const rawAssignedId =
              inq.assigned_to_id && Number(inq.assigned_to_id) > 0
                ? Number(inq.assigned_to_id)
                : null
            const rawAssignedName = String(inq.assigned_to_name || '').trim()
            if (rawAssignedId || rawAssignedName) {
              const displayResearcherName = rawAssignedName || 'Dodijeljeni istraživač'
              const key = rawAssignedId
                ? `id:${rawAssignedId}`
                : `name:${displayResearcherName.toLowerCase()}`
              let group = researcherMap.get(key)
              if (!group) {
                group = {
                  researcherId: rawAssignedId,
                  researcherName: displayResearcherName,
                  totalAssigned: 0,
                  inProgressCount: 0,
                  completedCount: 0,
                  closedInPeriodCount: 0,
                  inquiries: [],
                }
                researcherMap.set(key, group)
              }
              group.closedInPeriodCount++
            }

            return {
              id: Number(inq.id),
              subject: inq.subject || '—',
              requester_name: inq.requester_name || '—',
              assigned_to_name: rawAssignedName || 'Neraspoređeno',
              receivedDate: receivedIso,
              closedDate: closedIso,
              resolutionDays,
              receivedBeforePeriod: receivedIso < startDate,
              status: inq.status,
            }
          })
          .sort((a, b) => b.closedDate.localeCompare(a.closedDate))

        avgResolutionDays =
          resolutionCount > 0 ? Math.round((resolutionSum / resolutionCount) * 10) / 10 : null

        inProgressInquiriesCount = activeInProgressInquiriesCount + unassignedInquiriesCount

        inquiriesByResearcher.push(
          ...Array.from(researcherMap.values()).sort(
            (a, b) =>
              b.totalAssigned +
              b.closedInPeriodCount -
              (a.totalAssigned + a.closedInPeriodCount) ||
              a.researcherName.localeCompare(b.researcherName, 'hr')
          )
        )
      }

      if (hasFbTable) {
        const relevantIds = new Set([
          ...periodInquiries.map((inq) => Number(inq.id)),
          ...closedInquiries.map((inq) => Number(inq.id)),
        ])
        const fbValues = Array.from(feedbackByInquiryId.values())
        const relevantFb = fbValues.filter((fb) => {
          const sentIso = parseAnyDateToIso(fb.sent_at)
          const subIso = parseAnyDateToIso(fb.submitted_at)
          const inBySent = Boolean(sentIso && sentIso >= startDate && sentIso <= endDate)
          const inBySub = Boolean(subIso && subIso >= startDate && subIso <= endDate)
          const inByInq = relevantIds.has(Number(fb.inquiry_id))
          return inBySent || inBySub || inByInq
        })

        let ratingSum = 0
        let ratingCount = 0
        const qSums = new Map<string, { sum: number; count: number }>()
        for (const q of INQUIRY_FEEDBACK_QUESTIONS) {
          qSums.set(q.key, { sum: 0, count: 0 })
        }

        for (const fb of relevantFb) {
          const sentIso = parseAnyDateToIso(fb.sent_at)
          const subIso = parseAnyDateToIso(fb.submitted_at)
          if (fb.sent_at) inquiryFeedbackReport.totalSent++
          if (sentIso && sentIso >= startDate && sentIso <= endDate) {
            inquiryFeedbackReport.sentInPeriodCount++
          }
          if (fb.opened_at) inquiryFeedbackReport.totalOpened++
          if (fb.submitted_at) {
            inquiryFeedbackReport.totalSubmitted++
            if (subIso && subIso >= startDate && subIso <= endDate) {
              inquiryFeedbackReport.submittedInPeriodCount++
            }
            const avgVal =
              typeof fb.average_rating === 'number' && fb.average_rating > 0
                ? fb.average_rating
                : null
            if (avgVal !== null) {
              ratingSum += avgVal
              ratingCount++
            }
            for (const q of INQUIRY_FEEDBACK_QUESTIONS) {
              const val = Number(fb[q.key])
              if (val >= 1 && val <= 5) {
                const entry = qSums.get(q.key)!
                entry.sum += val
                entry.count++
              }
            }
            const sup = String(fb.financial_support || '').trim().toLowerCase()
            if (sup === 'da') inquiryFeedbackReport.financialSupport.da++
            else if (sup === 'mozda') inquiryFeedbackReport.financialSupport.mozda++
            else if (sup === 'ne') inquiryFeedbackReport.financialSupport.ne++
            else inquiryFeedbackReport.financialSupport.bezOdgovora++
          }
          if (fb.payment_info_sent_at) {
            inquiryFeedbackReport.financialSupport.paymentInfoSentCount++
          }

          const commentClean = String(fb.comment || '').trim()
          const itemObj = {
            id: Number(fb.id),
            inquiry_id: Number(fb.inquiry_id),
            subject: fb.inquiry_subject || `Upit #${fb.inquiry_id}`,
            requester_name: fb.inquiry_requester_name || '—',
            researcher_name: fb.inquiry_researcher_name || '—',
            sent_at: fb.sent_at || null,
            submitted_at: fb.submitted_at || null,
            average_rating:
              typeof fb.average_rating === 'number' ? Number(fb.average_rating.toFixed(2)) : null,
            financial_support: fb.financial_support || null,
            payment_info_sent_at: fb.payment_info_sent_at || null,
            comment: commentClean || null,
          }
          inquiryFeedbackReport.items.push(itemObj)
          if (commentClean) {
            inquiryFeedbackReport.comments.push({
              id: itemObj.id,
              inquiry_id: itemObj.inquiry_id,
              subject: itemObj.subject,
              requester_name: itemObj.requester_name,
              researcher_name: itemObj.researcher_name,
              submitted_at: itemObj.submitted_at,
              average_rating: itemObj.average_rating,
              comment: commentClean,
            })
          }
        }

        inquiryFeedbackReport.responseRatePct =
          inquiryFeedbackReport.totalSent > 0
            ? Math.min(
                100,
                Math.round(
                  (inquiryFeedbackReport.totalSubmitted / inquiryFeedbackReport.totalSent) * 100
                )
              )
            : 0
        inquiryFeedbackReport.overallAverage =
          ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(2)) : 0
        inquiryFeedbackReport.questionAverages = INQUIRY_FEEDBACK_QUESTIONS.map((q) => {
          const entry = qSums.get(q.key) || { sum: 0, count: 0 }
          return {
            key: q.key,
            shortTitle: q.shortTitle,
            average: entry.count > 0 ? Number((entry.sum / entry.count).toFixed(2)) : 0,
            count: entry.count,
          }
        })
      }
    } catch (inqErr) {
      console.warn('[Report] Error reading inquiries/feedback summary:', inqErr)
    }

    // 5e. KNJIŽNICA (knjige, časopisi, digitalizacija, autorska prava, vanjske knjižnice)
    let periodBooks: any[] = []
    let periodJournals: any[] = []
    const libraryStats = {
      totalBooks: 0,
      totalJournals: 0,
      booksAddedInPeriod: 0,
      journalsAddedInPeriod: 0,
      scannedBooksCount: 0,
      digitizedBooksCount: 0,
      rightsContactedCount: 0,
      rightsConsentCount: 0,
      activeLoansCount: 0,
      externalLibrariesCount: 0,
      libraryContactsInPeriodCount: 0,
    }
    try {
      const physDb = getPhysicalLibraryDb()
      if (tableExists(physDb, 'physical_books')) {
        periodBooks = physDb
          .prepare(
            `SELECT id, naslov as title, autor as author, izdavac as publisher, godina as year,
                    is_scanned, is_digitized, rights_contacted, rights_consent, created_at
             FROM physical_books
             WHERE substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?
             ORDER BY id DESC`
          )
          .all(startDate, endDate) as any[]
        const aggBooks = physDb
          .prepare(
            `SELECT
               COUNT(*) as totalBooks,
               SUM(CASE WHEN COALESCE(is_scanned, 0) = 1 THEN 1 ELSE 0 END) as scannedBooksCount,
               SUM(CASE WHEN COALESCE(is_digitized, 0) = 1 THEN 1 ELSE 0 END) as digitizedBooksCount,
               SUM(CASE WHEN COALESCE(rights_contacted, 0) = 1 THEN 1 ELSE 0 END) as rightsContactedCount,
               SUM(CASE WHEN COALESCE(rights_consent, 0) = 1 THEN 1 ELSE 0 END) as rightsConsentCount,
               SUM(CASE WHEN loan_member_id IS NOT NULL AND TRIM(COALESCE(loan_date,'')) != '' AND TRIM(COALESCE(loan_return_date,'')) = '' THEN 1 ELSE 0 END) as activeLoansCount
             FROM physical_books`
          )
          .get() as any
        if (aggBooks) {
          libraryStats.totalBooks = Number(aggBooks.totalBooks || 0)
          libraryStats.scannedBooksCount = Number(aggBooks.scannedBooksCount || 0)
          libraryStats.digitizedBooksCount = Number(aggBooks.digitizedBooksCount || 0)
          libraryStats.rightsContactedCount = Number(aggBooks.rightsContactedCount || 0)
          libraryStats.rightsConsentCount = Number(aggBooks.rightsConsentCount || 0)
          libraryStats.activeLoansCount = Number(aggBooks.activeLoansCount || 0)
        }
        libraryStats.booksAddedInPeriod = periodBooks.length
      }
      if (tableExists(physDb, 'physical_journals')) {
        periodJournals = physDb
          .prepare(
            `SELECT id, naslov as title, izdavac as publisher, svesci as issue, podrucje as category, created_at
             FROM physical_journals
             WHERE substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?
             ORDER BY id DESC`
          )
          .all(startDate, endDate) as any[]
        const aggJ = physDb.prepare('SELECT COUNT(*) as c FROM physical_journals').get() as any
        libraryStats.totalJournals = Number(aggJ?.c || 0)
        libraryStats.journalsAddedInPeriod = periodJournals.length
      }
      if (tableExists(physDb, 'external_libraries')) {
        const aggExt = physDb.prepare('SELECT COUNT(*) as c FROM external_libraries').get() as any
        libraryStats.externalLibrariesCount = Number(aggExt?.c || 0)
      }
      if (tableExists(physDb, 'library_contact_logs')) {
        const aggLogs = physDb
          .prepare(
            'SELECT COUNT(*) as c FROM library_contact_logs WHERE substr(contact_date, 1, 10) >= ? AND substr(contact_date, 1, 10) <= ?'
          )
          .get(startDate, endDate) as any
        libraryStats.libraryContactsInPeriodCount = Number(aggLogs?.c || 0)
      }
      try {
        const digDb = getDigitalLibraryDb()
        if (tableExists(digDb, 'digital_books')) {
          const aggDig = digDb.prepare('SELECT COUNT(*) as c FROM digital_books').get() as any
          ;(libraryStats as any).totalDigitalBooks = Number(aggDig?.c || 0)
        }
      } catch {}
    } catch {}

    // 5f. GLASOVANJA I ANKETE (votes + polls)
    let periodVotes: any[] = []
    try {
      const seenTitles = new Set<string>()
      if (tableExists(db, 'votes')) {
        const rawVotes = db
          .prepare(
            `SELECT id, title, description, options, status, created_at
             FROM votes
             WHERE substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?
             ORDER BY id DESC`
          )
          .all(startDate, endDate) as any[]
        for (const v of rawVotes) {
          let totalCast = 0
          let winningOption = ''
          try {
            const opts = safeJsonArray(v.options).map((o: any) =>
              typeof o === 'string' ? o : String(o?.label || o?.text || '')
            )
            const rows = db
              .prepare(
                'SELECT option_index, COUNT(*) as c FROM vote_results WHERE vote_id = ? GROUP BY option_index ORDER BY c DESC'
              )
              .all(v.id) as Array<{ option_index: number; c: number }>
            totalCast = rows.reduce((s, r) => s + Number(r.c || 0), 0)
            if (rows.length > 0 && opts[rows[0].option_index]) {
              winningOption = opts[rows[0].option_index]
            }
          } catch {}
          seenTitles.add(`${String(v.title || '').toLowerCase()}|${String(v.created_at || '').slice(0, 10)}`)
          periodVotes.push({ ...v, totalCast, winningOption, source: 'votes' })
        }
      }
      if (tableExists(db, 'polls')) {
        const rawPolls = db
          .prepare(
            `SELECT id, title, description, options, status, created_at
             FROM polls
             WHERE substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?
             ORDER BY id DESC`
          )
          .all(startDate, endDate) as any[]
        for (const p of rawPolls) {
          const key = `${String(p.title || '').toLowerCase()}|${String(p.created_at || '').slice(0, 10)}`
          if (seenTitles.has(key)) continue
          let totalCast = 0
          let winningOption = ''
          try {
            const opts = safeJsonArray(p.options).map((o: any) =>
              typeof o === 'string' ? o : String(o?.label || o?.text || '')
            )
            const rows = db
              .prepare(
                'SELECT option_index, COUNT(*) as c FROM poll_votes WHERE poll_id = ? GROUP BY option_index ORDER BY c DESC'
              )
              .all(p.id) as Array<{ option_index: number; c: number }>
            totalCast = rows.reduce((s, r) => s + Number(r.c || 0), 0)
            if (rows.length > 0 && opts[rows[0].option_index]) {
              winningOption = opts[rows[0].option_index]
            }
          } catch {}
          periodVotes.push({ ...p, totalCast, winningOption, source: 'polls' })
        }
      }
    } catch {}

    // 5g. ARHIV KONTAKTIRANJA ČLANOVA (archive_member_contacts)
    const archiveSummary = {
      contactedInPeriodCount: 0,
      totalEverContactedCount: 0,
      remainingUncontactedCount: allNonAdminMembers.length,
      byResult: [] as Array<{ result: string; count: number }>,
      byOperator: [] as Array<{ name: string; count: number }>,
    }
    const archiveContacts: Array<{
      memberId: number
      memberName: string
      contactedAt: string
      contactResult: string
      note: string
      updatedByName: string
    }> = []
    try {
      if (tableExists(db, 'archive_member_contacts')) {
        const allArchiveRows = db
          .prepare('SELECT * FROM archive_member_contacts WHERE contacted = 1')
          .all() as any[]
        archiveSummary.totalEverContactedCount = allArchiveRows.length
        archiveSummary.remainingUncontactedCount = Math.max(
          0,
          allNonAdminMembers.length - allArchiveRows.length
        )

        const resultMap = new Map<string, number>()
        const operatorMap = new Map<string, number>()

        for (const r of allArchiveRows) {
          const cIso = parseAnyDateToIso(r.contacted_at) || parseAnyDateToIso(r.updated_at)
          if (!cIso || cIso < startDate || cIso > endDate) continue
          archiveSummary.contactedInPeriodCount++
          const resLabel = String(r.contact_result || '').trim() || 'Kontaktirano (bez ishoda)'
          const opName = String(r.updated_by_name || '').trim() || 'Nepoznato'
          resultMap.set(resLabel, (resultMap.get(resLabel) || 0) + 1)
          operatorMap.set(opName, (operatorMap.get(opName) || 0) + 1)

          const mem = memberById.get(Number(r.member_id))
          archiveContacts.push({
            memberId: Number(r.member_id),
            memberName: mem?.name || `Član #${r.member_id}`,
            contactedAt: cIso,
            contactResult: resLabel,
            note: String(r.note || '').trim(),
            updatedByName: opName,
          })
        }

        archiveContacts.sort((a, b) => b.contactedAt.localeCompare(a.contactedAt))
        archiveSummary.byResult = Array.from(resultMap.entries())
          .map(([result, count]) => ({ result, count }))
          .sort((a, b) => b.count - a.count)
        archiveSummary.byOperator = Array.from(operatorMap.entries())
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count)
      }
    } catch {}

    // 5h. OBAVIJESTI TIJELIMA DRUŠTVA (board_announcements)
    let boardAnnouncements: Array<{
      id: number
      subject: string
      senderName: string
      sentAt: string
      sentCount: number
      failedCount: number
      totalRecipients: number
      attachmentsCount: number
    }> = []
    try {
      if (tableExists(db, 'board_announcements')) {
        const rawBa = db
          .prepare('SELECT * FROM board_announcements ORDER BY sent_at DESC, id DESC')
          .all() as any[]
        boardAnnouncements = rawBa
          .filter((b) => {
            const iso = parseAnyDateToIso(b.sent_at) || parseAnyDateToIso(b.created_at)
            return Boolean(iso && iso >= startDate && iso <= endDate)
          })
          .map((b) => ({
            id: Number(b.id),
            subject: b.subject || 'Obavijest tijelima društva',
            senderName: b.sender_name || 'Administrator',
            sentAt: b.sent_at || b.created_at || '',
            sentCount: Number(b.sent_count || 0),
            failedCount: Number(b.failed_count || 0),
            totalRecipients: Number(b.total_recipients || 0),
            attachmentsCount: safeJsonArray(b.attachments).length,
          }))
      }
    } catch {}

    // 5i. ADRESAR, LINKOVI, VANJSKI SURADNICI I SMEĆE (Revizija brisanja)
    let contactsAddedInPeriod: any[] = []
    let linksAddedInPeriod: any[] = []
    let activeExternalUsersCount = 0
    const trashSummary = {
      trashedInPeriodCount: 0,
      restoredInPeriodCount: 0,
      byEntityType: [] as Array<{ entityType: string; label: string; count: number }>,
    }

    try {
      if (tableExists(db, 'contacts')) {
        contactsAddedInPeriod = db
          .prepare(
            `SELECT id, name, category, workplace, email, city, created_at
             FROM contacts
             WHERE substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?
             ORDER BY id DESC`
          )
          .all(startDate, endDate) as any[]
      }
    } catch {
      try {
        contactsAddedInPeriod = db
          .prepare(
            `SELECT id, name, category, workplace, email, created_at
             FROM contacts
             WHERE substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?
             ORDER BY id DESC`
          )
          .all(startDate, endDate) as any[]
      } catch {}
    }

    try {
      if (tableExists(db, 'useful_links')) {
        linksAddedInPeriod = db
          .prepare(
            `SELECT id, title, category, url, created_at
             FROM useful_links
             WHERE substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?
             ORDER BY id DESC`
          )
          .all(startDate, endDate) as any[]
      }
    } catch {}

    try {
      if (tableExists(db, 'external_users')) {
        const extRow = db
          .prepare('SELECT COUNT(*) as c FROM external_users WHERE COALESCE(active, 1) = 1')
          .get() as any
        activeExternalUsersCount = Number(extRow?.c || 0)
      }
    } catch {}

    try {
      if (tableExists(db, 'trash_items')) {
        const trashedRows = db
          .prepare(
            `SELECT entity_type, COUNT(*) as c
             FROM trash_items
             WHERE substr(deleted_at, 1, 10) >= ? AND substr(deleted_at, 1, 10) <= ?
             GROUP BY entity_type
             ORDER BY c DESC`
          )
          .all(startDate, endDate) as Array<{ entity_type: string; c: number }>
        trashSummary.byEntityType = trashedRows.map((r) => ({
          entityType: r.entity_type,
          label: ENTITY_TYPE_LABELS[r.entity_type] || r.entity_type,
          count: Number(r.c || 0),
        }))
        trashSummary.trashedInPeriodCount = trashedRows.reduce((s, r) => s + Number(r.c || 0), 0)

        const restoredRow = db
          .prepare(
            `SELECT COUNT(*) as c
             FROM trash_items
             WHERE restored_at IS NOT NULL
               AND substr(restored_at, 1, 10) >= ? AND substr(restored_at, 1, 10) <= ?`
          )
          .get(startDate, endDate) as any
        trashSummary.restoredInPeriodCount = Number(restoredRow?.c || 0)
      }
    } catch {}

    // 5j. PROMJENE I NADOGRADNJE U APLIKACIJI
    const appChangesInPeriod = CHANGELOG_DATA.filter((entry) => {
      const m = entry.dateLabel.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
      if (!m) return false
      const iso = `${m[3]}-${m[2]}-${m[1]}`
      return iso >= startDate && iso <= endDate
    })

    // 6. E-MAIL KOMUNIKACIJA
    let mailSendersStats: any[] = []
    try {
      if (tableExists(db, 'mail_senders')) {
        mailSendersStats = db
          .prepare(
            `SELECT user_name, user_role, COUNT(*) as count, action_type
             FROM mail_senders
             WHERE substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?
             GROUP BY user_name, action_type
             ORDER BY count DESC`
          )
          .all(startDate, endDate) as any[]
      }
    } catch {}

    const internalSentRow = tableExists(db, 'mail_senders')
      ? (db
          .prepare(
            `SELECT COUNT(*) as internalSentCount
             FROM mail_senders
             WHERE substr(created_at, 1, 10) >= ? AND substr(created_at, 1, 10) <= ?`
          )
          .get(startDate, endDate) as any)
      : { internalSentCount: 0 }

    // 7. GMAIL API STATISTIKA (paginacija do 2500 poruka + ispravljen before datum)
    const gmailStats = {
      connected: false,
      mailbox: null as string | null,
      receivedEmailsCount: 0,
      sentEmailsCount: 0,
      sentTruncated: false,
      receivedTruncated: false,
      note: '',
    }

    const countGmailMessages = async (gmail: any, query: string): Promise<{ count: number; truncated: boolean }> => {
      let total = 0
      let pageToken: string | undefined = undefined
      let pages = 0
      let truncated = false
      while (pages < 5) {
        pages++
        const res: any = await gmail.users.messages
          .list({
            userId: 'me',
            q: query,
            maxResults: 500,
            pageToken,
            includeSpamTrash: false,
          })
          .catch(() => null)
        if (!res?.data) break
        const len = res.data.messages?.length || 0
        total += len
        if (res.data.nextPageToken) {
          pageToken = res.data.nextPageToken
        } else {
          pageToken = undefined
          break
        }
      }
      if (pageToken) truncated = true
      return { count: total, truncated }
    }

    try {
      const { gmail, targetEmail } = getGoogleWorkspaceClients({ requireTargetEmail: false })
      gmailStats.connected = true
      gmailStats.mailbox = targetEmail || null

      const startEpochSec = Math.floor(new Date(`${startDate}T00:00:00Z`).getTime() / 1000)
      const endEpochSec = Math.floor(new Date(`${endDate}T23:59:59Z`).getTime() / 1000) + 1

      const [sentCountRes, recvCountRes] = await Promise.all([
        countGmailMessages(gmail, `in:sent after:${startEpochSec} before:${endEpochSec}`),
        countGmailMessages(
          gmail,
          `-in:sent -in:trash -in:spam after:${startEpochSec} before:${endEpochSec}`
        ),
      ])

      gmailStats.sentEmailsCount = sentCountRes.count
      gmailStats.sentTruncated = sentCountRes.truncated
      gmailStats.receivedEmailsCount = recvCountRes.count
      gmailStats.receivedTruncated = recvCountRes.truncated
    } catch (gErr: any) {
      gmailStats.note = gErr?.message || 'Google Workspace / Gmail API nije povezan.'
    }

    // 8. SAŽETAK AKTIVNOSTI IZ LOGOVA
    const categorizeAction = (action: string, details: string): string => {
      const text = `${action || ''} ${details || ''}`.toLowerCase()
      if (text.match(/član|clan|uplata|članarin|clanarin|opomen|podsjetnik za član/)) {
        return 'Članstvo i evidencija članarina'
      }
      if (text.match(/mail|poruk|kampanj|donacij|poziv/)) {
        return 'E-pošta, donacije i komunikacija'
      }
      if (text.match(/istraživ|istraziv|upit|projekt|zadat/)) {
        return 'Upiti, istraživanja i projekti'
      }
      if (text.match(/sjednic|sastan|predavanj|arhiv|knjižnic|knjiznic|kronik|anket|dokument|drive|tijel/)) {
        return 'Sjednice, predavanja, arhiva i dokumenti'
      }
      return 'Sustav, administracija i prijave'
    }

    const userMap = new Map<
      string,
      {
        userName: string
        userRole: string
        totalCount: number
        lastTimestamp: string
        actionsMap: Map<string, number>
      }
    >()

    const actionMap = new Map<
      string,
      {
        action: string
        category: string
        count: number
        usersSet: Set<string>
        firstTimestamp: string
        lastTimestamp: string
        sampleDetails: string
      }
    >()

    const categoryMap = new Map<
      string,
      {
        category: string
        count: number
        uniqueActionsCount: number
        actionsSet: Set<string>
      }
    >()

    for (const log of allPeriodLogs) {
      const uName = (log.userName || 'Sustav').trim()
      const uRole = (log.userRole || '').trim()
      const act = (log.action || 'Aktivnost u sustavu').trim()
      const det = (log.details || '').trim()
      const ts = log.timestamp || ''
      const cat = categorizeAction(act, det)

      const existingUser = userMap.get(uName)
      if (!existingUser) {
        const aMap = new Map<string, number>()
        aMap.set(act, 1)
        userMap.set(uName, {
          userName: uName,
          userRole: uRole,
          totalCount: 1,
          lastTimestamp: ts,
          actionsMap: aMap,
        })
      } else {
        existingUser.totalCount += 1
        if (ts > existingUser.lastTimestamp) existingUser.lastTimestamp = ts
        if (!existingUser.userRole && uRole) existingUser.userRole = uRole
        existingUser.actionsMap.set(act, (existingUser.actionsMap.get(act) || 0) + 1)
      }

      const existingAction = actionMap.get(act)
      if (!existingAction) {
        actionMap.set(act, {
          action: act,
          category: cat,
          count: 1,
          usersSet: new Set([uName]),
          firstTimestamp: ts,
          lastTimestamp: ts,
          sampleDetails: det,
        })
      } else {
        existingAction.count += 1
        existingAction.usersSet.add(uName)
        if (ts < existingAction.firstTimestamp || !existingAction.firstTimestamp) {
          existingAction.firstTimestamp = ts
        }
        if (ts > existingAction.lastTimestamp) existingAction.lastTimestamp = ts
      }

      const existingCat = categoryMap.get(cat)
      if (!existingCat) {
        categoryMap.set(cat, {
          category: cat,
          count: 1,
          uniqueActionsCount: 1,
          actionsSet: new Set([act]),
        })
      } else {
        existingCat.count += 1
        existingCat.actionsSet.add(act)
        existingCat.uniqueActionsCount = existingCat.actionsSet.size
      }
    }

    const logsSummaryByUser = Array.from(userMap.values())
      .sort((a, b) => b.totalCount - a.totalCount)
      .map((u) => ({
        userName: u.userName,
        userRole: u.userRole,
        totalCount: u.totalCount,
        lastTimestamp: u.lastTimestamp,
        topActions: Array.from(u.actionsMap.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([action, count]) => ({ action, count })),
      }))

    const logsSummaryByAction = Array.from(actionMap.values())
      .sort((a, b) => b.count - a.count)
      .map((a) => ({
        action: a.action,
        category: a.category,
        count: a.count,
        users: Array.from(a.usersSet),
        firstTimestamp: a.firstTimestamp,
        lastTimestamp: a.lastTimestamp,
        sampleDetails: a.sampleDetails,
      }))

    const logsSummaryByCategory = Array.from(categoryMap.values())
      .sort((a, b) => b.count - a.count)
      .map((c) => ({
        category: c.category,
        count: c.count,
        uniqueActionsCount: c.uniqueActionsCount,
      }))

    const recentLogs = allPeriodLogs.slice(0, 15)

    // 9. USPOREDBA RAZDOBLJA (Prethodno ili Isto prošle godine)
    let comparison: any = null
    if (compareMode !== 'none') {
      let prevStartDate = ''
      let prevEndDate = ''
      if (compareMode === 'yoy') {
        prevStartDate = shiftYearIso(startDate, -1)
        prevEndDate = shiftYearIso(endDate, -1)
      } else {
        const span = Math.max(0, daysBetweenIso(startDate, endDate))
        prevEndDate = addDaysIso(startDate, -1)
        prevStartDate = addDaysIso(prevEndDate, -span)
      }

      const prevPayments = allNormalizedPayments.filter(
        (p) => p.date >= prevStartDate && p.date <= prevEndDate
      )
      const prevPaymentsTotal = prevPayments.reduce((s, p) => s + (Number(p.amount) || 0), 0)

      const prevDonations = allMergedDonations.filter(
        (d) => d.donated_at >= prevStartDate && d.donated_at <= prevEndDate
      )
      const prevDonationsTotal = prevDonations.reduce(
        (s, d) => s + (Number(d.donated_amount) || 0),
        0
      )

      let prevNewMembersCount = 0
      for (const m of allNonAdminMembers) {
        const jIso = parseAnyDateToIso(m.joinDate)
        const cIso = parseAnyDateToIso(m.created_at)
        const hasJoin = Boolean(m.joinDate && String(m.joinDate).trim() && String(m.joinDate).trim() !== '-')
        if (
          (jIso && jIso >= prevStartDate && jIso <= prevEndDate) ||
          (!hasJoin && cIso && cIso >= prevStartDate && cIso <= prevEndDate)
        ) {
          prevNewMembersCount++
        }
      }

      const prevMeetingsCount = allMeetingsWithIso.filter(
        (m) => m._isoDate && m._isoDate >= prevStartDate && m._isoDate <= prevEndDate
      ).length
      const prevLecturesCount = allLecturesWithIso.filter(
        (l) => l._isoDate && l._isoDate >= prevStartDate && l._isoDate <= prevEndDate
      ).length
      const prevInquiriesReceivedCount = rawInquiries.filter((inq) => {
        const dIso = parseAnyDateToIso(inq.inquiry_date) || parseAnyDateToIso(inq.created_at)
        return Boolean(dIso && dIso >= prevStartDate && dIso <= prevEndDate)
      }).length
      const prevInquiriesClosedCount = rawInquiries.filter((inq) => {
        if (getInquiryStatusCategory(inq.status) !== 'zavrseno') return false
        const cIso = parseAnyDateToIso(inq.updated_at)
        return Boolean(cIso && cIso >= prevStartDate && cIso <= prevEndDate)
      }).length

      comparison = {
        mode: compareMode,
        prevStartDate,
        prevEndDate,
        metrics: {
          paymentsTotalAmount: buildComparisonMetric(paymentsTotalAmount, prevPaymentsTotal),
          paymentsCount: buildComparisonMetric(periodPayments.length, prevPayments.length),
          donationsTotalAmount: buildComparisonMetric(donationsTotalAmount, prevDonationsTotal),
          donationsCount: buildComparisonMetric(donations.length, prevDonations.length),
          newMembersCount: buildComparisonMetric(newMembers.length, prevNewMembersCount),
          meetingsCount: buildComparisonMetric(meetings.length, prevMeetingsCount),
          lecturesCount: buildComparisonMetric(lectures.length, prevLecturesCount),
          inquiriesReceivedCount: buildComparisonMetric(
            periodInquiries.length,
            prevInquiriesReceivedCount
          ),
          inquiriesClosedCount: buildComparisonMetric(
            closedInquiries.length,
            prevInquiriesClosedCount
          ),
        },
      }
    }

    // 10. MJESEČNA RASPODJELA ZA GRAFIKONE (do 36 mjeseci)
    const monthlyMap = new Map<
      string,
      {
        monthKey: string
        label: string
        paymentsAmount: number
        donationsAmount: number
        totalRevenue: number
        newMembers: number
        eventsCount: number
        inquiriesReceived: number
        inquiriesClosed: number
      }
    >()

    const startYm = startDate.slice(0, 7)
    const endYm = endDate.slice(0, 7)
    if (startYm && endYm && startYm <= endYm) {
      let curY = Number(startYm.slice(0, 4))
      let curM = Number(startYm.slice(5, 7))
      for (let i = 0; i < 36; i++) {
        const ym = `${String(curY).padStart(4, '0')}-${String(curM).padStart(2, '0')}`
        if (ym > endYm) break
        monthlyMap.set(ym, {
          monthKey: ym,
          label: `${String(curM).padStart(2, '0')}/${curY}`,
          paymentsAmount: 0,
          donationsAmount: 0,
          totalRevenue: 0,
          newMembers: 0,
          eventsCount: 0,
          inquiriesReceived: 0,
          inquiriesClosed: 0,
        })
        curM++
        if (curM > 12) {
          curM = 1
          curY++
        }
      }
    }

    for (const p of periodPayments) {
      const slot = monthlyMap.get(p.date.slice(0, 7))
      if (slot) slot.paymentsAmount += Number(p.amount) || 0
    }
    for (const d of donations) {
      const slot = monthlyMap.get(String(d.donated_at).slice(0, 7))
      if (slot) slot.donationsAmount += Number(d.donated_amount) || 0
    }
    for (const nm of newMembers) {
      const d = parseAnyDateToIso(nm.joinDate) || parseAnyDateToIso(nm.created_at)
      const slot = d ? monthlyMap.get(d.slice(0, 7)) : undefined
      if (slot) slot.newMembers++
    }
    for (const ev of [...meetings, ...lectures]) {
      const slot = ev._isoDate ? monthlyMap.get(ev._isoDate.slice(0, 7)) : undefined
      if (slot) slot.eventsCount++
    }
    for (const inq of periodInquiries) {
      const d = parseAnyDateToIso(inq.inquiry_date) || parseAnyDateToIso(inq.created_at)
      const slot = d ? monthlyMap.get(d.slice(0, 7)) : undefined
      if (slot) slot.inquiriesReceived++
    }
    for (const ci of closedInquiries) {
      const slot = ci.closedDate ? monthlyMap.get(ci.closedDate.slice(0, 7)) : undefined
      if (slot) slot.inquiriesClosed++
    }

    const monthlySeries = Array.from(monthlyMap.values()).map((slot) => {
      const paymentsAmount = Math.round(slot.paymentsAmount * 100) / 100
      const donationsAmount = Math.round(slot.donationsAmount * 100) / 100
      return {
        ...slot,
        paymentsAmount,
        donationsAmount,
        totalRevenue: Math.round((paymentsAmount + donationsAmount) * 100) / 100,
      }
    })

    const effectiveSentCount = gmailStats.connected
      ? gmailStats.sentEmailsCount
      : (internalSentRow?.internalSentCount || 0) + totalRemindersInPeriod

    return NextResponse.json({
      startDate,
      endDate,
      generatedAt: new Date().toISOString(),
      summary: {
        newMembersCount: newMembers.length,
        reactivatedMembersCount: reactivatedMembers.length,
        reactivatedFromInactiveCount,
        reactivatedFromOverdueCount,
        totalMembers: allNonAdminMembers.length,
        activeMembers: activeMembersCount,
        overdueMembers: overdueMembersCount,
        inactiveExpelledMembers: inactiveExpelledMembersCount,
        deceasedMembers: deceasedMembersCount,
        honoraryMembers: honoraryMembersCount,
        paymentsCount: periodPayments.length,
        uniquePayingMembersCount: payingMemberIds.size,
        paymentsTotalAmount,
        collectionRatePct: collectionStats.collectionRatePct,
        donationsCount: donations.length,
        donationsTotalAmount,
        memberDonationsCount,
        memberDonationsTotalAmount,
        externalDonationsCount,
        externalDonationsTotalAmount,
        totalRevenue: Math.round((paymentsTotalAmount + donationsTotalAmount) * 100) / 100,
        meetingsCount: meetings.length,
        lecturesCount: lectures.length,
        meetingsTotalAttendees: attendanceStats.meetingsTotalAttendees,
        meetingsAvgAttendees: attendanceStats.meetingsAvgAttendees,
        lecturesTotalAttendees: attendanceStats.lecturesTotalAttendees,
        lecturesAvgAttendees: attendanceStats.lecturesAvgAttendees,
        eventsTotalAttendees: attendanceStats.eventsTotalAttendees,
        receivedEmailsCount: gmailStats.receivedEmailsCount,
        sentEmailsCount: effectiveSentCount,
        sentEmailsTruncated: gmailStats.sentTruncated,
        receivedEmailsTruncated: gmailStats.receivedTruncated,
        internalSentCount: internalSentRow?.internalSentCount || 0,
        paymentRemindersSent: totalRemindersInPeriod,
        firstPaymentRemindersSent: firstRemindersInPeriod,
        secondPaymentRemindersSent: secondRemindersInPeriod,
        birthdayEmailsSentCount,
        invitationsSentCount,
        dataRequestsSentCount,
        viewedMemberFormsCount,
        submittedMemberFormsCount: submittedMemberForms.length,
        inquiriesCount: periodInquiries.length,
        inquiriesClosedInPeriodCount: closedInquiries.length,
        avgResolutionDays,
        forwardedInquiriesCount,
        inProgressInquiriesCount,
        activeInProgressInquiriesCount,
        unassignedInquiriesCount,
        completedInquiriesCount,
        feedbackSentCount: inquiryFeedbackReport.totalSent,
        feedbackSubmittedCount: inquiryFeedbackReport.totalSubmitted,
        feedbackResponseRatePct: inquiryFeedbackReport.responseRatePct,
        feedbackOverallAverage: inquiryFeedbackReport.overallAverage,
        feedbackFinancialSupportYesCount: inquiryFeedbackReport.financialSupport.da,
        feedbackPaymentInfoSentCount: inquiryFeedbackReport.financialSupport.paymentInfoSentCount,
        projectsCount: periodProjects.length,
        projectsCreatedInPeriodCount: projectsCreatedInPeriod.length,
        activeProjectsCount,
        completedProjectsCount,
        newBooksCount: periodBooks.length,
        newJournalsCount: periodJournals.length,
        votesCount: periodVotes.length,
        archiveContactedInPeriodCount: archiveSummary.contactedInPeriodCount,
        boardAnnouncementsCount: boardAnnouncements.length,
        activeBoardMembersCount: activeBoardMembers.length,
        expiringMandatesCount: expiringMandates.length,
        doNotContactCount,
        missingEmailCount,
        missingOibCount,
        contactsAddedCount: contactsAddedInPeriod.length,
        linksAddedCount: linksAddedInPeriod.length,
        trashedInPeriodCount: trashSummary.trashedInPeriodCount,
        appVersionsCount: appChangesInPeriod.length,
        gmailConnected: gmailStats.connected,
        gmailMailbox: gmailStats.mailbox,
      },
      details: {
        newMembers,
        reactivatedMembers,
        payments: periodPayments,
        collectionStats,
        paymentReminders,
        donations,
        donationsCampaign,
        meetings,
        lectures,
        attendanceStats,
        submittedMemberForms,
        completeness,
        projects: periodProjects,
        projectsCreatedInPeriod,
        inquiries: periodInquiries,
        closedInquiries,
        avgResolutionDays,
        inquiriesByResearcher,
        inquiryFeedback: inquiryFeedbackReport,
        books: periodBooks,
        journals: periodJournals,
        libraryStats,
        votes: periodVotes,
        archiveSummary,
        archiveContacts: archiveContacts.slice(0, 200),
        boardAnnouncements,
        governance: {
          activeBoardMembers,
          expiringMandates,
          doNotContactCount,
          missingEmailCount,
          missingOibCount,
          activeExternalUsersCount,
          contactsAddedInPeriod,
          linksAddedInPeriod,
          trashSummary,
        },
        appChangesInPeriod,
        mailSendersStats,
        recentLogs,
        totalLogsCount: allPeriodLogs.length,
        logsSummaryByUser,
        logsSummaryByAction,
        logsSummaryByCategory,
        comparison,
        monthlySeries,
      },
    })
  } catch (err: any) {
    console.error('[Reports API] Error generating period report:', err)
    return NextResponse.json(
      { error: err.message || 'Greška pri generiranju izvješća.' },
      { status: 500 }
    )
  } finally {
    try {
      db?.close()
    } catch {}
  }
}
