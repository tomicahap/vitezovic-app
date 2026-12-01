import 'server-only'
import { Readable } from 'stream'
import { DatabaseService, ResearchInquiriesDB } from '@/lib/database'
import { getGoogleWorkspaceClients, validateServiceAccountJson } from '@/lib/google-auth'

export const RESEARCH_ROOT_FOLDER_NAME = 'Istraživanja društva'

export function isGoogleDriveConfigured(): boolean {
  const settings = DatabaseService.getSettings()
  if (!settings?.googleDriveFolderId || !String(settings.googleDriveFolderId).trim()) {
    return false
  }
  const validation = validateServiceAccountJson(settings.googleServiceAccountJson)
  return validation.valid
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

export function buildInquiryDriveFolderName(
  id: number,
  requesterName?: string | null,
  subject?: string | null
): string {
  const safeName = cleanFolderSegment(requesterName, 40, 'Nepoznati podnositelj')
  const safeSubject = cleanFolderSegment(subject, 65, 'Rodoslovno istraživanje')
  return `#${id} - ${safeName} - ${safeSubject}`
}

export function buildInquiryDriveFolderUrl(folderId: string): string {
  return `https://drive.google.com/drive/folders/${folderId}`
}

export function buildInquiryDriveFileProxyUrl(
  inquiryId: number,
  driveFileId: string,
  download = false
): string {
  return `/api/projects/inquiries/drive?action=file&inquiryId=${inquiryId}&fileId=${encodeURIComponent(
    driveFileId
  )}${download ? '&download=1' : ''}`
}

export async function ensureResearchRootFolder(options?: {
  forceRefresh?: boolean
}): Promise<{ id: string; name: string; webViewLink: string }> {
  const { drive, settings } = getGoogleWorkspaceClients({ requireTargetEmail: false })
  const parentFolderId = String(settings?.googleDriveFolderId || '').trim()
  if (!parentFolderId) {
    throw new Error('Google Drive glavna mapa (googleDriveFolderId) nije postavljena u Postavkama.')
  }

  const savedResearchFolderId = String(settings?.googleDriveResearchFolderId || '').trim()
  if (savedResearchFolderId && !options?.forceRefresh) {
    try {
      const existing = await drive.files.get({
        fileId: savedResearchFolderId,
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
          name: existing.data.name || RESEARCH_ROOT_FOLDER_NAME,
          webViewLink: existing.data.webViewLink || buildInquiryDriveFolderUrl(existing.data.id),
        }
      }
    } catch {
      // Saved folder ID missing or inaccessible; re-discover or create below
    }
  }

  // Search inside main society Drive folder for "Istraživanja društva"
  const escapedParent = parentFolderId.replace(/'/g, "\\'")
  const listRes = await drive.files.list({
    q: `'${escapedParent}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
    fields: 'files(id, name, webViewLink)',
    pageSize: 200,
    supportsAllDrives: true,
    includeItemsFromAllDrives: true,
  })

  const targetLower = RESEARCH_ROOT_FOLDER_NAME.toLowerCase()
  const matched = (listRes.data.files || []).find(
    (f) => String(f.name || '').trim().toLowerCase() === targetLower
  )

  if (matched?.id) {
    DatabaseService.updateSettings({ googleDriveResearchFolderId: matched.id })
    return {
      id: matched.id,
      name: matched.name || RESEARCH_ROOT_FOLDER_NAME,
      webViewLink: matched.webViewLink || buildInquiryDriveFolderUrl(matched.id),
    }
  }

  // Create root folder "Istraživanja društva" inside main society Drive folder
  const created = await drive.files.create({
    requestBody: {
      name: RESEARCH_ROOT_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
      parents: [parentFolderId],
    },
    fields: 'id, name, webViewLink',
    supportsAllDrives: true,
  })

  const createdId = created.data.id
  if (!createdId) {
    throw new Error('Google Drive nije vratio ID novo kreirane mape "Istraživanja društva".')
  }

  DatabaseService.updateSettings({ googleDriveResearchFolderId: createdId })
  return {
    id: createdId,
    name: created.data.name || RESEARCH_ROOT_FOLDER_NAME,
    webViewLink: created.data.webViewLink || buildInquiryDriveFolderUrl(createdId),
  }
}

export async function ensureInquiryDriveFolder(inquiry: {
  id: number
  requester_name?: string | null
  subject?: string | null
  drive_folder_id?: string | null
  drive_folder_url?: string | null
  external_link?: string | null
}): Promise<{
  folderId: string
  folderUrl: string
  folderName: string
  created: boolean
}> {
  const { drive } = getGoogleWorkspaceClients({ requireTargetEmail: false })
  const existingFolderId = String(inquiry.drive_folder_id || '').trim()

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
          String(inquiry.drive_folder_url || '').trim() ||
          existing.data.webViewLink ||
          buildInquiryDriveFolderUrl(existing.data.id)
        const patch: Record<string, any> = {}
        if (!inquiry.drive_folder_url) patch.drive_folder_url = folderUrl
        if (!inquiry.external_link || !String(inquiry.external_link).trim()) {
          patch.external_link = folderUrl
        }
        if (Object.keys(patch).length > 0) {
          ResearchInquiriesDB.update(Number(inquiry.id), patch)
        }
        return {
          folderId: existing.data.id,
          folderUrl,
          folderName: existing.data.name || buildInquiryDriveFolderName(inquiry.id, inquiry.requester_name, inquiry.subject),
          created: false,
        }
      }
    } catch {
      // Folder was deleted or inaccessible — recreate below
    }
  }

  const root = await ensureResearchRootFolder()
  const folderName = buildInquiryDriveFolderName(inquiry.id, inquiry.requester_name, inquiry.subject)

  // Check if a folder with exact same name already exists in root (idempotency guard)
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
      const patch: Record<string, any> = {
        drive_folder_id: existingByName.id,
        drive_folder_url: folderUrl,
      }
      if (!inquiry.external_link || !String(inquiry.external_link).trim()) {
        patch.external_link = folderUrl
      }
      ResearchInquiriesDB.update(Number(inquiry.id), patch)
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

  // Option A: Private folder (inherits society Drive permissions, no public 'anyone' permission added)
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
    throw new Error(`Google Drive nije vratio ID mape za predmet #${inquiry.id}.`)
  }

  const folderUrl = created.data.webViewLink || buildInquiryDriveFolderUrl(folderId)
  const updatePayload: Record<string, any> = {
    drive_folder_id: folderId,
    drive_folder_url: folderUrl,
  }
  if (!inquiry.external_link || !String(inquiry.external_link).trim()) {
    updatePayload.external_link = folderUrl
  }
  ResearchInquiriesDB.update(Number(inquiry.id), updatePayload)

  return {
    folderId,
    folderUrl,
    folderName: created.data.name || folderName,
    created: true,
  }
}

export async function uploadBufferToInquiryDriveFolder(params: {
  inquiry: {
    id: number
    requester_name?: string | null
    subject?: string | null
    drive_folder_id?: string | null
    drive_folder_url?: string | null
    external_link?: string | null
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
  const folder = await ensureInquiryDriveFolder(params.inquiry)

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
    url: buildInquiryDriveFileProxyUrl(params.inquiry.id, driveFileId),
  }
}

export async function downloadDriveFileBuffer(fileId: string): Promise<Buffer> {
  const { drive } = getGoogleWorkspaceClients({ requireTargetEmail: false })
  const response = await drive.files.get(
    { fileId, alt: 'media', supportsAllDrives: true },
    { responseType: 'arraybuffer' }
  )
  return Buffer.from(response.data as ArrayBuffer)
}

export async function streamDriveFile(fileId: string): Promise<{
  name: string
  mimeType: string
  size?: string | null
  stream: Readable
}> {
  const { drive } = getGoogleWorkspaceClients({ requireTargetEmail: false })
  const [meta, media] = await Promise.all([
    drive.files.get({
      fileId,
      fields: 'id, name, mimeType, size, trashed',
      supportsAllDrives: true,
    }),
    drive.files.get(
      { fileId, alt: 'media', supportsAllDrives: true },
      { responseType: 'stream' }
    ),
  ])

  return {
    name: meta.data.name || 'datoteka',
    mimeType: meta.data.mimeType || 'application/octet-stream',
    size: meta.data.size || null,
    stream: media.data as unknown as Readable,
  }
}

export async function moveDriveFileToFolder(fileId: string, targetFolderId: string): Promise<void> {
  if (!fileId || !targetFolderId) return
  const { drive } = getGoogleWorkspaceClients({ requireTargetEmail: false })
  const info = await drive.files.get({
    fileId,
    fields: 'parents',
    supportsAllDrives: true,
  })
  const currentParents = info.data.parents || []
  if (currentParents.includes(targetFolderId)) return
  await drive.files.update({
    fileId,
    addParents: targetFolderId,
    removeParents: currentParents.join(',') || undefined,
    fields: 'id, parents',
    supportsAllDrives: true,
  })
}

export async function trashDriveItem(fileId?: string | null): Promise<boolean> {
  if (!fileId) return false
  try {
    const { drive } = getGoogleWorkspaceClients({ requireTargetEmail: false })
    await drive.files.update({
      fileId,
      requestBody: { trashed: true },
      supportsAllDrives: true,
    })
    return true
  } catch (err) {
    console.warn(`[InquiryDrive] Nije moguće premjestiti ${fileId} u Drive smeće:`, err)
    return false
  }
}

export async function untrashDriveItem(fileId?: string | null): Promise<boolean> {
  if (!fileId) return false
  try {
    const { drive } = getGoogleWorkspaceClients({ requireTargetEmail: false })
    await drive.files.update({
      fileId,
      requestBody: { trashed: false },
      supportsAllDrives: true,
    })
    return true
  } catch (err) {
    console.warn(`[InquiryDrive] Nije moguće vratiti ${fileId} iz Drive smeća:`, err)
    return false
  }
}
