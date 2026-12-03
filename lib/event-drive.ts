import 'server-only'
import { Readable } from 'stream'
import { DatabaseService, getAppDb } from '@/lib/database'
import { getGoogleWorkspaceClients } from '@/lib/google-auth'
import {
  buildInquiryDriveFolderUrl,
  isGoogleDriveConfigured,
  streamDriveFile,
  trashDriveItem,
  untrashDriveItem,
} from '@/lib/inquiry-drive'

export { isGoogleDriveConfigured, streamDriveFile, trashDriveItem, untrashDriveItem }

export const EVENTS_ROOT_FOLDER_NAME = 'SJEDNICE I PREDAVANJA'

export type EventDriveEntityType = 'meeting' | 'lecture'

const MEETING_TYPE_LABELS: Record<string, string> = {
  general: 'Opća sjednica',
  board: 'Sjednica uprave',
  committee: 'Posebni odbor',
  workshop: 'Radionica',
  emergency: 'Izvanredna sjednica',
  extraordinary: 'Izvanredna sjednica',
}

const LECTURE_TYPE_LABELS: Record<string, string> = {
  lecture: 'Predavanje',
  gathering: 'Rodoslovno druženje',
  visit: 'Gostovanje',
  guest: 'Gost predavač',
  workshop: 'Radionica',
  excursion: 'Izlet',
}

function cleanFolderSegment(raw: string | null | undefined, maxLen: number, fallback: string): string {
  const cleaned = String(raw || '')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return fallback
  if (cleaned.length <= maxLen) return cleaned
  return cleaned.slice(0, maxLen).trim()
}

function normalizeDatePrefix(rawDate?: string | null): string {
  const s = String(rawDate || '').trim()
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`
  }
  const ym = s.match(/^(\d{4})-(\d{1,2})$/)
  if (ym) {
    return `${ym[1]}-${ym[2].padStart(2, '0')}`
  }
  const dmy = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/)
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
  }
  return new Date().toISOString().slice(0, 10)
}

export function resolveEventTypeLabel(entityType: EventDriveEntityType, rawType?: string | null): string {
  const key = String(rawType || '').trim()
  const lower = key.toLowerCase()
  if (entityType === 'meeting') {
    return MEETING_TYPE_LABELS[lower] || (key || 'Sjednica')
  }
  return LECTURE_TYPE_LABELS[lower] || (key || 'Predavanje')
}

export function buildEventDriveFolderName(
  entityType: EventDriveEntityType,
  event: {
    id: number
    date?: string | null
    type?: string | null
    title?: string | null
  }
): string {
  const datePart = normalizeDatePrefix(event.date)
  const typePart = cleanFolderSegment(
    resolveEventTypeLabel(entityType, event.type),
    30,
    entityType === 'meeting' ? 'Sjednica' : 'Predavanje'
  )
  const titlePart = cleanFolderSegment(event.title, 70, `${typePart} ${event.id}`)
  return `${datePart} - ${typePart} - ${titlePart} (#${event.id})`
}

export function buildEventDriveFileProxyUrl(
  entityType: EventDriveEntityType,
  entityId: number,
  driveFileId: string,
  download = false
): string {
  return `/api/events/drive?action=file&entityType=${entityType}&entityId=${entityId}&fileId=${encodeURIComponent(
    driveFileId
  )}${download ? '&download=1' : ''}`
}

export async function ensureEventsRootFolder(options?: {
  forceRefresh?: boolean
}): Promise<{ id: string; name: string; webViewLink: string }> {
  const { drive, settings } = getGoogleWorkspaceClients({ requireTargetEmail: false })
  const parentFolderId = String(settings?.googleDriveFolderId || '').trim()
  if (!parentFolderId) {
    throw new Error('Google Drive glavna mapa (googleDriveFolderId) nije postavljena u Postavkama.')
  }

  const savedEventsFolderId = String(settings?.googleDriveEventsFolderId || '').trim()
  if (savedEventsFolderId && !options?.forceRefresh) {
    try {
      const existing = await drive.files.get({
        fileId: savedEventsFolderId,
        fields: 'id, name, mimeType, trashed, webViewLink',
        supportsAllDrives: true,
      })
      if (
        existing?.data?.id &&
        !existing.data.trashed &&
        existing.data.mimeType === 'application/vnd.google-apps.folder'
      ) {
        return {
          id: existing.data.id,
          name: existing.data.name || EVENTS_ROOT_FOLDER_NAME,
          webViewLink: existing.data.webViewLink || buildInquiryDriveFolderUrl(existing.data.id),
        }
      }
    } catch {
      // Re-discover or create below
    }
  }

  const escapedParent = parentFolderId.replace(/'/g, "\\'")
  const listRes = await drive.files.list({
    q: `'${escapedParent}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: 'files(id, name, webViewLink)',
    pageSize: 200,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  })

  const targetLower = EVENTS_ROOT_FOLDER_NAME.toLowerCase()
  const matched = (listRes.data.files || []).find(
    (f) => String(f.name || '').trim().toLowerCase() === targetLower
  )

  if (matched?.id) {
    DatabaseService.updateSettings({ googleDriveEventsFolderId: matched.id })
    return {
      id: matched.id,
      name: matched.name || EVENTS_ROOT_FOLDER_NAME,
      webViewLink: matched.webViewLink || buildInquiryDriveFolderUrl(matched.id),
    }
  }

  const created = await drive.files.create({
    requestBody: {
      name: EVENTS_ROOT_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentFolderId],
    },
    fields: 'id, name, webViewLink',
    supportsAllDrives: true,
  })

  const createdId = created.data.id
  if (!createdId) {
    throw new Error('Google Drive nije vratio ID novo kreirane mape "SJEDNICE I PREDAVANJA".')
  }

  DatabaseService.updateSettings({ googleDriveEventsFolderId: createdId })
  return {
    id: createdId,
    name: created.data.name || EVENTS_ROOT_FOLDER_NAME,
    webViewLink: created.data.webViewLink || buildInquiryDriveFolderUrl(createdId),
  }
}

function persistEventFolderMetadata(
  entityType: EventDriveEntityType,
  entityId: number,
  folderId: string,
  folderUrl: string
) {
  const db = getAppDb()
  const table = entityType === 'meeting' ? 'meetings' : 'lectures'
  db.prepare(
    `UPDATE ${table} SET drive_folder_id = ?, drive_folder_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
  ).run(folderId, folderUrl, entityId)
}

export async function ensureEventDriveFolder(
  entityType: EventDriveEntityType,
  event: {
    id: number
    title?: string | null
    date?: string | null
    type?: string | null
    drive_folder_id?: string | null
    drive_folder_url?: string | null
  }
): Promise<{
  folderId: string
  folderUrl: string
  folderName: string
  created: boolean
}> {
  const { drive } = getGoogleWorkspaceClients({ requireTargetEmail: false })
  const existingFolderId = String(event.drive_folder_id || '').trim()

  if (existingFolderId) {
    try {
      const existing = await drive.files.get({
        fileId: existingFolderId,
        fields: 'id, name, trashed, webViewLink, mimeType',
        supportsAllDrives: true,
      })
      if (
        existing?.data?.id &&
        !existing.data.trashed &&
        existing.data.mimeType === 'application/vnd.google-apps.folder'
      ) {
        const folderUrl =
          String(event.drive_folder_url || '').trim() ||
          existing.data.webViewLink ||
          buildInquiryDriveFolderUrl(existing.data.id)
        if (!event.drive_folder_url) {
          persistEventFolderMetadata(entityType, Number(event.id), existing.data.id, folderUrl)
        }
        return {
          folderId: existing.data.id,
          folderUrl,
          folderName: existing.data.name || buildEventDriveFolderName(entityType, event),
          created: false,
        }
      }
    } catch {
      // Recreate if trashed or missing
    }
  }

  const root = await ensureEventsRootFolder()
  const folderName = buildEventDriveFolderName(entityType, event)

  // Idempotency guard: reuse subfolder with exact same name inside SJEDNICE I PREDAVANJA if present
  const escapedRoot = root.id.replace(/'/g, "\\'")
  const escapedName = folderName.replace(/\\/g, '\\\\').replace(/'/g, "\\'")
  try {
    const existingList = await drive.files.list({
      q: `'${escapedRoot}' in parents and name = '${escapedName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: 'files(id, name, webViewLink)',
      pageSize: 5,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    })
    const existingByName = (existingList.data.files || [])[0]
    if (existingByName?.id) {
      const folderUrl = existingByName.webViewLink || buildInquiryDriveFolderUrl(existingByName.id)
      persistEventFolderMetadata(entityType, Number(event.id), existingByName.id, folderUrl)
      return {
        folderId: existingByName.id,
        folderUrl,
        folderName: existingByName.name || folderName,
        created: false,
      }
    }
  } catch {
    // Proceed to create
  }

  // Option A: Private folder inheriting society Drive permissions
  const created = await drive.files.create({
    requestBody: {
      name: folderName,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [root.id],
    },
    fields: 'id, name, webViewLink',
    supportsAllDrives: true,
  })

  const folderId = created.data.id
  if (!folderId) {
    throw new Error(`Google Drive nije vratio ID mape za događaj #${event.id}.`)
  }

  const folderUrl = created.data.webViewLink || buildInquiryDriveFolderUrl(folderId)
  persistEventFolderMetadata(entityType, Number(event.id), folderId, folderUrl)

  return {
    folderId,
    folderUrl,
    folderName: created.data.name || folderName,
    created: true,
  }
}

export async function uploadBufferToEventDriveFolder(params: {
  entityType: EventDriveEntityType
  event: {
    id: number
    title?: string | null
    date?: string | null
    type?: string | null
    drive_folder_id?: string | null
    drive_folder_url?: string | null
  }
  buffer: Buffer
  fileName: string
  mimeType?: string | null
}): Promise<{
  folderId: string
  folderUrl: string
  driveFileId: string
  driveWebViewLink: string
  size: number
  url: string
}> {
  const { drive } = getGoogleWorkspaceClients({ requireTargetEmail: false })
  const folder = await ensureEventDriveFolder(params.entityType, params.event)

  const res = await drive.files.create({
    requestBody: {
      name: params.fileName,
      parents: [folder.folderId],
    },
    media: {
      mimeType: params.mimeType || 'application/octet-stream',
      body: Readable.from(params.buffer),
    },
    fields: 'id, name, size, mimeType, webViewLink, webContentLink',
    supportsAllDrives: true,
  })

  const driveFileId = res.data.id
  if (!driveFileId) {
    throw new Error(`Google Drive nije potvrdio spremanje datoteke "${params.fileName}".`)
  }

  const driveWebViewLink =
    res.data.webViewLink || `https://drive.google.com/file/d/${driveFileId}/view`

  return {
    folderId: folder.folderId,
    folderUrl: folder.folderUrl,
    driveFileId,
    driveWebViewLink,
    size: Number(res.data.size || params.buffer.length),
    url: buildEventDriveFileProxyUrl(params.entityType, Number(params.event.id), driveFileId),
  }
}
