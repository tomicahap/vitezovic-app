import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { DatabaseService, ResearchInquiriesDB, getAppDb } from '@/lib/database'
import { parseInquiryRow, resolveAuthorizedActor } from '@/lib/inquiry-auth-server'
import {
  buildInquiryDriveFileProxyUrl,
  ensureInquiryDriveFolder,
  isGoogleDriveConfigured,
  uploadBufferToInquiryDriveFolder,
} from '@/lib/inquiry-drive'
import { formatDriveError } from '@/lib/google-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function getUploadDir(): string {
  return process.env.UPLOAD_FOLDER || path.join(process.cwd(), 'data', 'uploads')
}

function isLocalUploadAttachment(att: any): boolean {
  if (!att) return false
  const url = String(att.url || '').trim()
  const hasDrive = Boolean(att.driveFileId && String(att.driveFileId).trim())
  return !hasDrive && url.startsWith('/api/uploads/')
}

function extractUploadFilename(urlStr: string): string {
  const cleanUrl = String(urlStr || '').split('?')[0]
  return path.basename(decodeURIComponent(cleanUrl.split('/').pop() || ''))
}

function isLocalFileReferencedAnywhere(filenameOnDisk: string): boolean {
  if (!filenameOnDisk) return true
  const db = getAppDb()
  const targetNeedle = `/api/uploads/${filenameOnDisk}`
  const targetNeedleEncoded = `/api/uploads/${encodeURIComponent(filenameOnDisk)}`

  const tablesToCheck = [
    { table: 'research_inquiries', cols: ['attachments'] },
    { table: 'meetings', cols: ['attachments'] },
    { table: 'lectures', cols: ['attachments'] },
    { table: 'projects', cols: ['attachments'] },
    { table: 'library_books', cols: ['attachments', 'rights_attachment'] },
    { table: 'library_journals', cols: ['attachments'] },
    { table: 'board_announcements', cols: ['attachments'] },
  ]

  for (const spec of tablesToCheck) {
    for (const col of spec.cols) {
      try {
        const hit = db
          .prepare(
            `SELECT 1 FROM ${spec.table} WHERE ${col} IS NOT NULL AND (${col} LIKE ? OR ${col} LIKE ?) LIMIT 1`
          )
          .get(`%${targetNeedle}%`, `%${targetNeedleEncoded}%`)
        if (hit) return true
      } catch {
        // Ignore missing table/col if older schema
      }
    }
  }
  return false
}

export async function GET(request: NextRequest) {
  try {
    const { dbUser } = await resolveAuthorizedActor(request)
    if (!dbUser || String(dbUser.role || '').toLowerCase() !== 'admin') {
      return NextResponse.json(
        { error: 'Samo administrator može analizirati i pokrenuti migraciju na Google Drive.' },
        { status: 403 }
      )
    }

    const settings = DatabaseService.getSettings()
    const driveConfigured = isGoogleDriveConfigured()
    const uploadDir = getUploadDir()
    const allInquiries = ResearchInquiriesDB.getAll('all').map(parseInquiryRow)

    let withoutDriveFolder = 0
    let withLocalFiles = 0
    let totalLocalAttachments = 0
    let existingLocalFiles = 0
    let missingLocalFiles = 0
    let totalLocalBytes = 0

    const items: Array<{
      id: number
      subject: string
      requester_name: string
      status: string
      hasDriveFolder: boolean
      driveFolderUrl: string | null
      localFilesCount: number
      existingLocalFilesCount: number
      missingLocalFilesCount: number
      localBytes: number
      needsMigration: boolean
    }> = []

    for (const inq of allInquiries) {
      const hasDriveFolder = Boolean(inq.drive_folder_id && String(inq.drive_folder_id).trim())
      if (!hasDriveFolder) withoutDriveFolder++

      const localAtts = (inq.attachments || []).filter(isLocalUploadAttachment)
      let inqExisting = 0
      let inqMissing = 0
      let inqBytes = 0

      if (localAtts.length > 0) {
        withLocalFiles++
        totalLocalAttachments += localAtts.length
        for (const att of localAtts) {
          const fname = extractUploadFilename(att.url)
          const fpath = fname ? path.join(uploadDir, fname) : ''
          if (fpath && fs.existsSync(fpath)) {
            existingLocalFiles++
            inqExisting++
            try {
              const stat = fs.statSync(fpath)
              inqBytes += stat.size
              totalLocalBytes += stat.size
            } catch {}
          } else {
            missingLocalFiles++
            inqMissing++
          }
        }
      }

      const needsMigration = !hasDriveFolder || localAtts.length > 0
      if (needsMigration) {
        items.push({
          id: Number(inq.id),
          subject: inq.subject || `Predmet #${inq.id}`,
          requester_name: inq.requester_name || '',
          status: inq.status || 'unassigned',
          hasDriveFolder,
          driveFolderUrl: inq.drive_folder_url || null,
          localFilesCount: localAtts.length,
          existingLocalFilesCount: inqExisting,
          missingLocalFilesCount: inqMissing,
          localBytes: inqBytes,
          needsMigration,
        })
      }
    }

    return NextResponse.json({
      driveConfigured,
      researchRootFolderId: settings?.googleDriveResearchFolderId || null,
      summary: {
        totalInquiries: allInquiries.length,
        pendingMigrationCount: items.length,
        withoutDriveFolder,
        withLocalFiles,
        totalLocalAttachments,
        existingLocalFiles,
        missingLocalFiles,
        totalLocalBytes,
        totalLocalMB: Math.round((totalLocalBytes / (1024 * 1024)) * 100) / 100,
      },
      items,
    })
  } catch (error: any) {
    console.error('[Inquiries Drive Migrate GET Error]:', error)
    return NextResponse.json(
      { error: error?.message || 'Greška pri analizi predmeta za migraciju.' },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { actor, dbUser } = await resolveAuthorizedActor(request, body)
    if (!dbUser || String(dbUser.role || '').toLowerCase() !== 'admin') {
      return NextResponse.json(
        { error: 'Samo administrator može izvršiti migraciju na Google Drive.' },
        { status: 403 }
      )
    }

    if (!isGoogleDriveConfigured()) {
      return NextResponse.json(
        {
          error:
            'Google Drive nije konfiguriran u Postavkama (nedostaje Service Account JSON ili ID glavne mape).',
        },
        { status: 400 }
      )
    }

    const inquiryId = Number(body.inquiryId)
    const deleteLocalAfterVerify = body.deleteLocalAfterVerify !== false

    if (!Number.isInteger(inquiryId) || inquiryId <= 0) {
      return NextResponse.json({ error: 'Nedostaje valjani ID predmeta (inquiryId).' }, { status: 400 })
    }

    const raw = ResearchInquiriesDB.get(inquiryId)
    if (!raw) {
      return NextResponse.json({ error: `Predmet #${inquiryId} nije pronađen.` }, { status: 404 })
    }

    const inquiry = parseInquiryRow(raw)
    const folderResult = await ensureInquiryDriveFolder(inquiry)

    const uploadDir = getUploadDir()
    const attachments: any[] = Array.isArray(inquiry.attachments) ? [...inquiry.attachments] : []
    const existingDriveShaMap = new Map<string, any>()
    for (const att of attachments) {
      if (att.driveFileId && att.sha256) {
        existingDriveShaMap.set(att.sha256, att)
      }
    }

    let filesMigrated = 0
    let filesSkipped = 0
    const missingFiles: string[] = []
    const deletedLocalFiles: string[] = []
    const filesToCheckDelete: Array<{ filename: string; size: number }> = []
    let freedBytes = 0

    for (let i = 0; i < attachments.length; i++) {
      const att = attachments[i]
      if (!isLocalUploadAttachment(att)) {
        continue
      }

      const filenameOnDisk = extractUploadFilename(att.url)
      const filePath = filenameOnDisk ? path.join(uploadDir, filenameOnDisk) : ''

      if (!filePath || !fs.existsSync(filePath)) {
        missingFiles.push(att.name || filenameOnDisk || 'nepoznata datoteka')
        continue
      }

      const buffer = fs.readFileSync(filePath)
      const sha256 = att.sha256 || crypto.createHash('sha256').update(buffer).digest('hex')

      // Idempotency: reuse existing Drive file if identical sha256 already uploaded in this inquiry
      const existingSameHash = existingDriveShaMap.get(sha256)
      if (existingSameHash?.driveFileId) {
        attachments[i] = {
          ...att,
          storage: 'google_drive',
          driveFileId: existingSameHash.driveFileId,
          driveWebViewLink: existingSameHash.driveWebViewLink || null,
          driveFolderId: folderResult.folderId,
          url: buildInquiryDriveFileProxyUrl(inquiryId, existingSameHash.driveFileId),
          sha256,
          size: att.size || buffer.length,
          migratedFromLocal: filenameOnDisk,
        }
        filesSkipped++
        filesToCheckDelete.push({ filename: filenameOnDisk, size: buffer.length })
        continue
      }

      const uploaded = await uploadBufferToInquiryDriveFolder({
        inquiry: {
          ...inquiry,
          drive_folder_id: folderResult.folderId,
          drive_folder_url: folderResult.folderUrl,
        },
        buffer,
        fileName: att.name || filenameOnDisk,
        mimeType: att.mimeType || 'application/octet-stream',
      })

      if (!uploaded.driveFileId || uploaded.size <= 0) {
        throw new Error(`Prijenos datoteke "${att.name || filenameOnDisk}" na Drive nije potvrđen.`)
      }

      const migratedAtt = {
        ...att,
        storage: 'google_drive',
        driveFileId: uploaded.driveFileId,
        driveWebViewLink: uploaded.driveWebViewLink,
        driveFolderId: uploaded.folderId,
        url: uploaded.url,
        sha256,
        size: uploaded.size || buffer.length,
        migratedFromLocal: filenameOnDisk,
      }
      attachments[i] = migratedAtt
      existingDriveShaMap.set(sha256, migratedAtt)
      filesMigrated++
      filesToCheckDelete.push({ filename: filenameOnDisk, size: buffer.length })
    }

    if (filesMigrated > 0 || filesSkipped > 0) {
      ResearchInquiriesDB.update(inquiryId, {
        attachments: JSON.stringify(attachments),
      })
    }

    // Delete local files ONLY after DB update succeeded and no other table/row references them
    if (deleteLocalAfterVerify && filesToCheckDelete.length > 0) {
      for (const item of filesToCheckDelete) {
        if (!isLocalFileReferencedAnywhere(item.filename)) {
          const fullPath = path.join(uploadDir, item.filename)
          try {
            if (fs.existsSync(fullPath)) {
              fs.unlinkSync(fullPath)
              deletedLocalFiles.push(item.filename)
              freedBytes += item.size
            }
          } catch (unlinkErr) {
            console.warn(`[Migration] Ne mogu obrisati lokalnu datoteku ${item.filename}:`, unlinkErr)
          }
        }
      }
    }

    const updatedInquiry = parseInquiryRow(ResearchInquiriesDB.get(inquiryId))

    if (folderResult.created || filesMigrated > 0 || deletedLocalFiles.length > 0) {
      try {
        DatabaseService.insertLog({
          userId: actor.id || 'admin',
          userName: actor.name || dbUser.name || 'Administrator',
          userRole: actor.role || 'admin',
          action: 'Migracija istraživanja na Google Drive',
          details: `Predmet #${inquiryId} ("${inquiry.subject}"): mapa ${
            folderResult.created ? 'kreirana' : 'povezana'
          }, preneseno datoteka: ${filesMigrated}, obrisano sa servera: ${deletedLocalFiles.length}.`,
          timestamp: new Date().toISOString(),
        })
      } catch {}
    }

    return NextResponse.json({
      success: true,
      inquiryId,
      folderCreated: folderResult.created,
      folderId: folderResult.folderId,
      folderUrl: folderResult.folderUrl,
      folderName: folderResult.folderName,
      filesMigrated,
      filesSkipped,
      missingFiles,
      deletedLocalFiles,
      freedBytes,
      inquiry: updatedInquiry,
    })
  } catch (error: any) {
    console.error('[Inquiries Drive Migrate POST Error]:', error)
    const settings = DatabaseService.getSettings()
    return NextResponse.json(
      {
        error:
          formatDriveError(error, settings?.gmailMailbox || undefined) ||
          error?.message ||
          'Greška pri migraciji predmeta na Google Drive.',
      },
      { status: 500 }
    )
  }
}
