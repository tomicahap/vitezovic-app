import 'server-only'
import type { NextRequest } from 'next/server'
import { ExternalUsersDB, getAppDb } from '@/lib/database'
import { extractActor, type TrashActor } from '@/lib/trash'
import { parseAccessRights } from '@/lib/inquiry-permissions'
import type { InquirySourceMessage } from '@/lib/inquiry-grouping'

export function extractEmailAddressFromRaw(raw: string): string {
  if (!raw) return ''
  const match = raw.match(/<([^>]+)>/)
  if (match) return match[1].trim().toLowerCase()
  const emailMatch = raw.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)
  return emailMatch ? emailMatch[0].trim().toLowerCase() : ''
}

export function parseInquiryRow(row: any) {
  if (!row) return row
  let attachments = []
  if (row.attachments) {
    try {
      attachments = typeof row.attachments === 'string' ? JSON.parse(row.attachments) : row.attachments
    } catch {
      attachments = []
    }
  }
  let emailLogs = []
  if (row.email_logs) {
    try {
      emailLogs = typeof row.email_logs === 'string' ? JSON.parse(row.email_logs) : row.email_logs
    } catch {
      emailLogs = []
    }
  }
  let sourceMessages: InquirySourceMessage[] = []
  if (row.source_messages) {
    try {
      sourceMessages = typeof row.source_messages === 'string' ? JSON.parse(row.source_messages) : row.source_messages
    } catch {
      sourceMessages = []
    }
  }

  let normalizedStatus = row.status || 'unassigned'
  if (normalizedStatus === 'pending') {
    normalizedStatus = 'unassigned'
  }

  let requesterEmail = (row.requester_email || '').trim()
  if (!requesterEmail && row.requester_contact) {
    requesterEmail = extractEmailAddressFromRaw(row.requester_contact)
  }

  return {
    ...row,
    status: normalizedStatus,
    requester_email: requesterEmail,
    attachments: Array.isArray(attachments) ? attachments : [],
    email_logs: Array.isArray(emailLogs) ? emailLogs : [],
    source_messages: Array.isArray(sourceMessages) ? sourceMessages : [],
  }
}

export async function resolveAuthorizedActor(
  request: NextRequest,
  body?: any
): Promise<{ actor: TrashActor; dbUser: any | null }> {
  const actor = extractActor(request, body)
  const roleLower = (actor.role || '').trim().toLowerCase()
  const hasId = Boolean(actor.id && actor.id !== 'unknown')
  const emailLower = (actor.email || '').trim().toLowerCase()

  if (roleLower === 'admin') {
    return {
      actor,
      dbUser: {
        id: Number.isFinite(Number(actor.id)) ? Number(actor.id) : 2579,
        name: actor.name || 'Administrator',
        email: actor.email || 'admin',
        role: 'admin',
        accessRights: null,
      },
    }
  }

  const db = getAppDb()
  const numericId = Number(actor.id)
  let member: any = null

  if (roleLower !== 'external') {
    if (hasId && Number.isFinite(numericId) && numericId > 0) {
      member = db
        .prepare('SELECT id, name, email, role, access_rights FROM members WHERE id = ? LIMIT 1')
        .get(numericId)
    }

    if (!member && emailLower) {
      member = db
        .prepare('SELECT id, name, email, role, access_rights FROM members WHERE lower(trim(email)) = ? LIMIT 1')
        .get(emailLower)
    }
  }

  if (!member) {
    const ext =
      (hasId && Number.isFinite(numericId) && numericId > 0
        ? ExternalUsersDB.getRawById(numericId)
        : null) || (emailLower ? ExternalUsersDB.getRawByEmail(emailLower) : null)

    if (!ext || ext.is_active === 0 || ext.is_active === false) {
      return { actor, dbUser: null }
    }

    const parsedExtRights = parseAccessRights(ext.access_rights)
    return {
      actor: {
        id: String(ext.id),
        name: ext.name || actor.name,
        role: 'external',
        email: ext.email || actor.email || '',
      },
      dbUser: {
        id: Number(ext.id),
        name: ext.name,
        email: ext.email,
        role: 'external',
        isExternal: true,
        organization: ext.organization || '',
        hasAssignedInquiries: true,
        accessRights: parsedExtRights,
        access_rights: parsedExtRights,
      },
    }
  }

  const parsedRights = parseAccessRights(member.access_rights)
  return {
    actor: {
      id: String(member.id),
      name: member.name || actor.name,
      role: member.role || actor.role || 'member',
      email: member.email || actor.email || '',
    },
    dbUser: {
      id: member.id,
      name: member.name,
      email: member.email,
      role: member.role || 'member',
      accessRights: parsedRights,
      access_rights: parsedRights,
    },
  }
}
