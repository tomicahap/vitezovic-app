import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import path from 'path'
import { DatabaseService, getAppDb } from '@/lib/database'
import { resolveAuthorizedActor } from '@/lib/inquiry-auth-server'
import { getUserAccessRights } from '@/lib/inquiry-permissions'
import { buildUniqueAttachmentName } from '@/lib/inquiry-grouping'
import {
  type EventDriveEntityType,
  isGoogleDriveConfigured,
  uploadBufferToEventDriveFolder,
} from '@/lib/event-drive'
import { formatDriveError } from '@/lib/google-auth'
import { generateId } from '@/lib/utils'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.bmp',
  '.tif',
  '.tiff',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.odt',
  '.ods',
  '.odp',
  '.rtf',
  '.txt',
  '.csv',
  '.zip',
])

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/tiff',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/rtf',
  'text/rtf',
  'text/plain',
  'text/csv',
  'application/csv',
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
])

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024 // 50 MB (izravno na Google Drive)

function resolveFileType(safeOrigName: string, mime: string, ext: string): string {
  if (mime.startsWith('image/') || /\.(jpg|jpeg|png|gif|webp|bmp|tif|tiff)$/i.test(safeOrigName)) {
    return 'image'
  }
  if (mime === 'application/pdf' || ext === '.pdf') {
    return 'pdf'
  }
  if (
    /\.(doc|docx|odt|rtf)$/i.test(safeOrigName) ||
    mime.includes('word') ||
    mime.includes('opendocument.text')
  ) {
    return 'word'
  }
  if (
    /\.(xls|xlsx|ods|csv)$/i.test(safeOrigName) ||
    mime.includes('excel') ||
    mime.includes('spreadsheet')
  ) {
    return 'excel'
  }
  if (ext === '.zip' || mime.includes('zip')) {
    return 'archive'
  }
  return 'document'
}

function canEditEventsModule(dbUser: any, entityType: EventDriveEntityType): boolean {
  if (!dbUser) return false
  const role = String(dbUser.role || '').toLowerCase()
  if (role === 'external') return false
  if (role === 'admin' || role === 'moderator') return true
  const ar = getUserAccessRights(dbUser)
  const key = entityType === 'meeting' ? 'meetings' : 'lectures'
  return ar?.[key]?.edit === true
}

export async function POST(request: NextRequest) {
  try {
    const { actor, dbUser } = await resolveAuthorizedActor(request)
    if (!dbUser) {
      return NextResponse.json({ error: 'Potrebna je prijava u sustav.' }, { status: 401 })
    }

    const formData = await request.formData()
    const file = formData.get('file') as File | null
    const rawEntityType = String(formData.get('entityType') || '').trim().toLowerCase()
    const entityId = Number(formData.get('entityId'))

    if (!file) {
      return NextResponse.json({ error: 'Datoteka nije priložena.' }, { status: 400 })
    }
    if (rawEntityType !== 'meeting' && rawEntityType !== 'lecture') {
      return NextResponse.json({ error: 'Neispravna vrsta događaja (entityType).' }, { status: 400 })
    }
    const entityType: EventDriveEntityType = rawEntityType
    if (!Number.isInteger(entityId) || entityId <= 0) {
      return NextResponse.json({ error: 'Nedostaje valjani ID događaja (entityId).' }, { status: 400 })
    }

    if (!canEditEventsModule(dbUser, entityType)) {
      return NextResponse.json(
        { error: 'Nemate ovlast za dodavanje priloga u ovaj modul.' },
        { status: 403 }
      )
    }

    const db = getAppDb()
    const table = entityType === 'meeting' ? 'meetings' : 'lectures'
    const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(entityId) as any
    if (!row) {
      return NextResponse.json(
        { error: entityType === 'meeting' ? 'Sjednica nije pronađena.' : 'Predavanje / događaj nije pronađen.' },
        { status: 404 }
      )
    }

    if (!isGoogleDriveConfigured()) {
      return NextResponse.json(
        {
          error:
            'Google Drive nije konfiguriran u Postavkama (nedostaje Service Account JSON ili ID glavne mape). Konfigurirajte Google Drive prije prijenosa priloga.',
        },
        { status: 400 }
      )
    }

    const safeOrigName = path.basename(file.name || 'datoteka').replace(/[\r\n]/g, '') || 'datoteka'
    const ext = path.extname(safeOrigName).toLowerCase()
    const mime = (file.type || '').toLowerCase().trim()
    const isExtAllowed = Boolean(ext && ALLOWED_EXTENSIONS.has(ext))
    const isMimeAllowed = Boolean(mime && ALLOWED_MIME_TYPES.has(mime))

    if (!isExtAllowed && (!mime || mime === 'application/octet-stream' || !isMimeAllowed)) {
      return NextResponse.json(
        {
          error:
            'Nepodržana vrsta datoteke. Dozvoljeni su: slike, PDF, Word, Excel, PowerPoint, ODT/ODS, TXT, CSV, RTF i ZIP.',
        },
        { status: 400 }
      )
    }
    if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
      return NextResponse.json(
        {
          error: `Nepodržana ekstenzija datoteke (${ext}).`,
        },
        { status: 400 }
      )
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: 'Datoteka je prevelika. Maksimalna veličina po datoteci je 50 MB.' },
        { status: 400 }
      )
    }

    let existingAttachments: any[] = []
    try {
      existingAttachments = row.attachments
        ? typeof row.attachments === 'string'
          ? JSON.parse(row.attachments)
          : row.attachments
        : []
    } catch {
      existingAttachments = []
    }
    if (!Array.isArray(existingAttachments)) existingAttachments = []

    const buffer = Buffer.from(await file.arrayBuffer())
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex')

    const duplicateAtt = existingAttachments.find((a) => a?.sha256 && a.sha256 === sha256)
    if (duplicateAtt) {
      return NextResponse.json({
        success: true,
        duplicate: true,
        attachment: duplicateAtt,
        attachments: existingAttachments,
        drive_folder_id: row.drive_folder_id || null,
        drive_folder_url: row.drive_folder_url || null,
      })
    }

    const existingNamesLower = new Set(
      existingAttachments.map((a) => String(a?.name || '').trim().toLowerCase()).filter(Boolean)
    )
    const uniqueDisplayName = buildUniqueAttachmentName(
      safeOrigName,
      existingNamesLower,
      existingAttachments.length + 1
    )

    const uploaded = await uploadBufferToEventDriveFolder({
      entityType,
      event: {
        id: Number(row.id),
        title: row.title,
        date: row.date,
        type: row.type,
        drive_folder_id: row.drive_folder_id,
        drive_folder_url: row.drive_folder_url,
      },
      buffer,
      fileName: uniqueDisplayName,
      mimeType: mime || 'application/octet-stream',
    })

    const newAttachment = {
      id: generateId(),
      name: uniqueDisplayName,
      url: uploaded.url,
      fileType: resolveFileType(uniqueDisplayName, mime, ext),
      size: uploaded.size,
      mimeType: mime || 'application/octet-stream',
      sha256,
      storage: 'google_drive' as const,
      driveFileId: uploaded.driveFileId,
      driveWebViewLink: uploaded.driveWebViewLink,
      driveFolderId: uploaded.folderId,
    }

    const nextAttachments = [...existingAttachments, newAttachment]
    db.prepare(
      `UPDATE ${table} SET attachments = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
    ).run(JSON.stringify(nextAttachments), entityId)

    try {
      DatabaseService.insertLog({
        userId: actor.id || 'admin',
        userName: actor.name || dbUser.name || 'Administrator',
        userRole: actor.role || dbUser.role || 'admin',
        action:
          entityType === 'meeting'
            ? 'Dodan prilog sjednici na Google Drive'
            : 'Dodan prilog predavanju na Google Drive',
        details: `${
          entityType === 'meeting' ? 'Sjednica' : 'Predavanje/događaj'
        } #${entityId} ("${row.title}"): datoteka "${uniqueDisplayName}" prenesena u mapu SJEDNICE I PREDAVANJA.`,
        timestamp: new Date().toISOString(),
      })
    } catch {}

    return NextResponse.json({
      success: true,
      duplicate: false,
      attachment: newAttachment,
      attachments: nextAttachments,
      drive_folder_id: uploaded.folderId,
      drive_folder_url: uploaded.folderUrl,
    })
  } catch (error: any) {
    console.error('[Events Drive Upload Error]:', error)
    const settings = DatabaseService.getSettings()
    return NextResponse.json(
      {
        error:
          formatDriveError(error, settings?.gmailMailbox || undefined) ||
          error?.message ||
          'Greška pri prijenosu datoteke na Google Drive.',
      },
      { status: 500 }
    )
  }
}
