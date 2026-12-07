import 'server-only'
import type { NextRequest } from 'next/server'
import { getAppDb } from './database'
import { getVerifiedSession } from './session-auth'
import {
  getEffectiveModuleRight,
  getMemberActionPermissions,
  getUserAccessRights,
} from './inquiry-permissions'
import { isBoardMember } from './utils'

export interface ReportsActor {
  id: string
  name: string
  role: string
  email: string
}

export type ReportsAccessResult =
  | {
      ok: true
      actor: ReportsActor
    }
  | {
      ok: false
      status: 401 | 403
      error: string
    }

export function requireReportsAccess(
  request: NextRequest,
  options?: { requireEdit?: boolean; requireBoardSend?: boolean }
): ReportsAccessResult {
  const session = getVerifiedSession(request)
  if (!session) {
    return {
      ok: false,
      status: 401,
      error: 'Niste prijavljeni ili je sesija istekla.',
    }
  }

  const roleLower = String(session.role || '').trim().toLowerCase()
  const actor: ReportsActor = {
    id: String(session.id),
    name: String(session.name || (roleLower === 'admin' ? 'Administrator' : 'Član')),
    role: roleLower || 'member',
    email: String(session.email || ''),
  }

  if (roleLower === 'admin' || roleLower === 'moderator') {
    return { ok: true, actor }
  }

  if (roleLower === 'external') {
    return {
      ok: false,
      status: 403,
      error: 'Vanjski suradnici nemaju ovlast pristupa modulu Izvješća.',
    }
  }

  const db = getAppDb()
  const numericId = Number(session.id)
  const emailLower = String(session.email || '').trim().toLowerCase()

  let member: any = null
  if (Number.isFinite(numericId) && numericId > 0 && numericId !== 2579) {
    member = db.prepare('SELECT * FROM members WHERE id = ? LIMIT 1').get(numericId)
  }
  if (!member && emailLower) {
    member = db
      .prepare('SELECT * FROM members WHERE LOWER(TRIM(email)) = ? LIMIT 1')
      .get(emailLower)
  }

  if (!member) {
    return {
      ok: false,
      status: 403,
      error: 'Korisnički račun nije pronađen u evidenciji članova.',
    }
  }

  const right = getEffectiveModuleRight(getUserAccessRights(member), 'reports')
  if (!right.view) {
    return {
      ok: false,
      status: 403,
      error: 'Nemate ovlast za pregled modula Izvješća.',
    }
  }

  if (options?.requireEdit && !right.edit) {
    return {
      ok: false,
      status: 403,
      error: 'Nemate ovlast za uređivanje ili izmjenu podataka u modulu Izvješća.',
    }
  }

  if (options?.requireBoardSend) {
    const canSendBoard =
      getMemberActionPermissions(member).obavijest_tijelima ||
      (!member.deceased && !member.expelled && isBoardMember(member))
    if (!canSendBoard) {
      return {
        ok: false,
        status: 403,
        error: 'Nemate ovlast za slanje izvješća članovima tijela društva.',
      }
    }
  }

  return { ok: true, actor }
}
