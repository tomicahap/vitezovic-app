import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import path from 'path'
import { DatabaseService, ResearchInquiriesDB } from '@/lib/database'
import { getInquiryCaseCapabilities } from '@/lib/inquiry-permissions'
import { parseInquiryRow, resolveAuthorizedActor } from '@/lib/inquiry-auth-server'
import {
  isGoogleDriveConfigured,
  uploadBufferToInquiryDriveFolder,
} from '@/lib/inquiry-drive'
import {
  buildUniqueAttachmentName,
  type InquiryAttachment,
} from '@/lib/inquiry-grouping'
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
  '.ged',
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

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024 // 50 MB (pohrana izravno na Google Drive)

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

export async function POST(request: NextRequest) {
  try {
    const { actor, dbUser } = await resolveAuthorizedActor(request)
    if (!dbUser) {
      return NextResponse.json({ error: 'Potrebna je prijava u sustav.' }, { status: 401 })
    }

    const formData = await request.formData()
    const file = formData.get('file') as File | null
    const rawInquiryId = formData.get('inquiryId')
    const inquiryId = Number(rawInquiryId)

    if (!file) {
      return NextResponse.json({ error: 'Datoteka nije priložena.' }, { status: 400 })
    }
    if (!Number.isInteger(inquiryId) || inquiryId <= 0) {
      return NextResponse.json({ error: 'Nedostaje valjani ID istraživačkog predmeta (inquiryId).' }, { status: 400 })
    }

    const existingRaw = ResearchInquiriesDB.get(inquiryId)
    if (!existingRaw) {
      return NextResponse.json({ error: 'Istraživački predmet nije pronađen.' }, { status: 404 })
    }

    const inquiry = parseInquiryRow(existingRaw)
    if (inquiry.status === 'completed') {
      return NextResponse.json(
        { error: 'Predmet je trajno zatvoren i zaključan. Dodavanje novih datoteka nije dopušteno.' },
        { status: 403 }
      )
    }

    const caps = getInquiryCaseCapabilities(inquiry, dbUser)
    if (!caps.canUploadFiles) {
      return NextResponse.json(
        { error: 'Nemate ovlast za dodavanje datoteka u ovaj istraživački predmet.' },
        { status: 403 }
      )
    }

    if (!isGoogleDriveConfigured()) {
      return NextResponse.json(
        {
          error:
            'Google Drive nije konfiguriran u Postavkama (nedostaje Service Account JSON ili ID glavne mape). Konfigurirajte Google Drive prije prijenosa datoteka u Istraživanja.',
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
            'Nepodržana vrsta datoteke. Dozvoljeni su: slike, PDF, Word, Excel, PowerPoint, ODT/ODS, TXT, CSV, RTF, GEDCOM (.ged) i ZIP.',
        },
        { status: 400 }
      )
    }
    if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
      return NextResponse.json(
        {
          error: `Nepodržana ekstenzija datoteke (${ext}). Dozvoljeni su: slike, PDF, Word, Excel, PowerPoint, ODT/ODS, TXT, CSV, RTF, GEDCOM (.ged) i ZIP.`,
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

    const buffer = Buffer.from(await file.arrayBuffer())
    const sha256 = crypto.createHash('sha256').update(buffer).digest('hex')
    const existingAttachments: InquiryAttachment[] = Array.isArray(inquiry.attachments)
      ? inquiry.attachments
      : []

    const duplicateAtt = existingAttachments.find((a) => a.sha256 && a.sha256 === sha256)
    if (duplicateAtt) {
      return NextResponse.json({
        success: true,
        duplicate: true,
        attachment: duplicateAtt,
        inquiry,
      })
    }

    const existingNamesLower = new Set(
      existingAttachments.map((a) => String(a.name || '').trim().toLowerCase()).filter(Boolean)
    )
    const uniqueDisplayName = buildUniqueAttachmentName(safeOrigName, existingNamesLower, existingAttachments.length + 1)

    const uploaded = await uploadBufferToInquiryDriveFolder({
      inquiry,
      buffer,
      fileName: uniqueDisplayName,
      mimeType: mime || 'application/octet-stream',
    })

    const newAttachment: InquiryAttachment = {
      id: generateId(),
      name: uniqueDisplayName,
      url: uploaded.url,
      fileType: resolveFileType(uniqueDisplayName, mime, ext),
      size: uploaded.size,
      mimeType: mime || 'application/octet-stream',
      sha256,
      storage: 'google_drive',
      driveFileId: uploaded.driveFileId,
      driveWebViewLink: uploaded.driveWebViewLink,
      driveFolderId: uploaded.folderId,
      source_date: new Date().toISOString().slice(0, 10),
    }

    const nextAttachments = [...existingAttachments, newAttachment]
    ResearchInquiriesDB.update(inquiryId, {
      attachments: JSON.stringify(nextAttachments),
    })

    const updatedInquiry = parseInquiryRow(ResearchInquiriesDB.get(inquiryId))

    try {
      DatabaseService.insertLog({
        userId: actor.id || 'admin',
        userName: actor.name || dbUser.name || 'Administrator',
        userRole: actor.role || dbUser.role || 'admin',
        action: 'Dodana datoteka na Google Drive istraživanja',
        details: `Predmet #${inquiryId} ("${inquiry.subject}"): datoteka "${uniqueDisplayName}" prenesena izravno u Google Drive mapu predmeta.`,
        timestamp: new Date().toISOString(),
      })
    } catch {}

    return NextResponse.json({
      success: true,
      duplicate: false,
      attachment: newAttachment,
      inquiry: updatedInquiry,
    })
  } catch (error: any) {
    console.error('[Inquiries Drive Upload Error]:', error)
    const settings = DatabaseService.getSettings()
    return NextResponse.json(
      { error: formatDriveError(error, settings?.gmailMailbox || undefined) || error?.message || 'Greška pri prijenosu datoteke na Google Drive.' },
      { status: 500 }
    )
  }
}
