import 'server-only'
import type { NextRequest } from 'next/server'
import { getAppDb } from './database'
import { getVerifiedSession } from './session-auth'
import {
  canManageKarta,
  getDigitalLibraryPermissions,
  getEffectiveModuleRight,
  getMemberActionPermissions,
  getPhysicalLibraryPermissions,
  getUserAccessRights,
  type AppModulePermissionKey,
  type MemberActionPermissions,
} from './inquiry-permissions'

export interface ModuleActor {
  id: string
  name: string
  role: string
  email: string
  member?: any
}

export type ModuleAccessResult =
  | { ok: true; actor: ModuleActor }
  | { ok: false; status: 401 | 403; error: string }

export function requireModuleAccess(
  request: NextRequest,
  moduleKey: AppModulePermissionKey,
  options?: {
    requireEdit?: boolean
    allowMemberAction?: Exclude<keyof MemberActionPermissions, 'hasAnyMemberAction'>
    allowModerator?: boolean
  }
): ModuleAccessResult {
  const session = getVerifiedSession(request)
  if (!session) {
    return {
      ok: false,
      status: 401,
      error: 'Niste prijavljeni ili je sesija istekla.',
    }
  }

  const roleLower = String(session.role || '').trim().toLowerCase()
  const baseActor: ModuleActor = {
    id: String(session.id),
    name: String(session.name || (roleLower === 'admin' ? 'Administrator' : 'Član')),
    role: roleLower || 'member',
    email: String(session.email || ''),
  }

  if (roleLower === 'admin') {
    return { ok: true, actor: baseActor }
  }

  if (roleLower === 'moderator' && options?.allowModerator !== false) {
    return { ok: true, actor: baseActor }
  }

  if (roleLower === 'external') {
    return {
      ok: false,
      status: 403,
      error: 'Vanjski suradnici nemaju ovlast za ovu radnju.',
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

  if (
    member.deceased === 1 ||
    member.deceased === true ||
    String(member.membership_application_status || '').trim() === 'pending_payment'
  ) {
    return {
      ok: false,
      status: 403,
      error: 'Pristup nije aktivan ili čeka odobrenje administratora.',
    }
  }

  if (options?.allowMemberAction) {
    const actionPerms = getMemberActionPermissions(member)
    if (actionPerms[options.allowMemberAction]) {
      return { ok: true, actor: { ...baseActor, member } }
    }
  }

  const right =
    moduleKey === 'digital_library'
      ? getDigitalLibraryPermissions(member)
      : moduleKey === 'library'
        ? getPhysicalLibraryPermissions(member)
        : getEffectiveModuleRight(getUserAccessRights(member), moduleKey)
  if (!right.view || (options?.requireEdit && !right.edit)) {
    return {
      ok: false,
      status: 403,
      error: 'Nemate ovlast za ovu funkciju u sustavu.',
    }
  }

  return { ok: true, actor: { ...baseActor, member } }
}

/**
 * Stroga provjera ovlasti `can_manage_karta` na serveru.
 * Vraća 401 bez valjane sesije i 403 za svakog korisnika (uključujući moderatora) bez izričite ovlasti.
 */
export function requireKartaAdminAccess(request: NextRequest): ModuleAccessResult {
  const session = getVerifiedSession(request)
  if (!session) {
    return {
      ok: false,
      status: 401,
      error: 'Niste prijavljeni ili je sesija istekla.',
    }
  }

  const roleLower = String(session.role || '').trim().toLowerCase()
  const baseActor: ModuleActor = {
    id: String(session.id),
    name: String(session.name || (roleLower === 'admin' ? 'Administrator' : 'Član')),
    role: roleLower || 'member',
    email: String(session.email || ''),
  }

  if (roleLower === 'admin') {
    return { ok: true, actor: baseActor }
  }

  if (roleLower === 'external') {
    return {
      ok: false,
      status: 403,
      error: 'Nemate ovlast can_manage_karta za upravljanje Kartom rodoslovnih istraživanja.',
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

  if (
    member.deceased === 1 ||
    member.deceased === true ||
    String(member.membership_application_status || '').trim() === 'pending_payment'
  ) {
    return {
      ok: false,
      status: 403,
      error: 'Pristup nije aktivan ili čeka odobrenje administratora.',
    }
  }

  if (!canManageKarta({ ...member, role: roleLower })) {
    return {
      ok: false,
      status: 403,
      error: 'Nemate ovlast can_manage_karta za upravljanje Kartom rodoslovnih istraživanja.',
    }
  }

  return { ok: true, actor: { ...baseActor, member } }
}
