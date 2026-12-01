import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { DatabaseService, getAppDb } from '@/lib/database'
import { resolveAuthorizedActor } from '@/lib/inquiry-auth-server'
import {
  type EventDriveEntityType,
  buildEventDriveFileProxyUrl,
  ensureEventDriveFolder,
  isGoogleDriveConfigured,
  resolveEventTypeLabel,
  uploadBufferToEventDriveFolder,
} from '@/lib/event-drive'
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

function parseAttachments(raw: any): any[] {
  if (!raw) return []
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function isLocalFileReferencedAnywhere(filenameOnDisk: string): boolean {
  if (!filenameOnDisk) return true
  const db = getAppDb()
  const targetNeedle = `/api/uploads/${filenameOnDisk}`
  const targetNeedleEncoded = `/api/uploads/${encodeURIComponent(filenameOnDisk)}`

  const tablesToCheck = [
    { table: 'meetings', cols: ['attachments'] },
    { table: 'lectures', cols: ['attachments'] },
    { table: 'research_inquiries', cols: ['attachments'] },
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
      } catch {}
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

    const { searchParams } = new URL(request.url)
    const scope = (searchParams.get('scope') || 'all').toLowerCase()

    const settings = DatabaseService.getSettings()
    const driveConfigured = isGoogleDriveConfigured()
    const uploadDir = getUploadDir()
    const db = getAppDb()

    const meetingRows =
      scope === 'lecture'
        ? []
        : (db.prepare('SELECT * FROM meetings ORDER BY date DESC, id DESC').all() as any[])
    const lectureRows =
      scope === 'meeting'
        ? []
        : (db.prepare('SELECT * FROM lectures ORDER BY date DESC, id DESC').all() as any[])

    let withoutDriveFolder = 0
    let withLocalFiles = 0
    let totalLocalAttachments = 0
    let existingLocalFiles = 0
    let missingLocalFiles = 0
    let totalLocalBytes = 0

    const items: Array<{
      entityType: EventDriveEntityType
      entityId: number
      title: string
      date: string
      typeLabel: string
      hasDriveFolder: boolean
      driveFolderUrl: string | null
      localFilesCount: number
      existingLocalFilesCount: number
      missingLocalFilesCount: number
      localBytes: number
      needsMigration: boolean
    }> = []

    const inspectRows = (entityType: EventDriveEntityType, rows: any[]) => {
      for (const row of rows) {
        const hasDriveFolder = Boolean(row.drive_folder_id && String(row.drive_folder_id).trim())
        if (!hasDriveFolder) withoutDriveFolder++

        const atts = parseAttachments(row.attachments)
        const localAtts = atts.filter(isLocalUploadAttachment)
        let evExisting = 0
        let evMissing = 0
        let evBytes = 0

        if (localAtts.length > 0) {
          withLocalFiles++
          totalLocalAttachments += localAtts.length
          for (const att of localAtts) {
            const fname = extractUploadFilename(att.url)
            const fpath = fname ? path.join(uploadDir, fname) : ''
            if (fpath && fs.existsSync(fpath)) {
              existingLocalFiles++
              evExisting++
              try {
                const stat = fs.statSync(fpath)
                evBytes += stat.size
                totalLocalBytes += stat.size
              } catch {}
            } else {
              missingLocalFiles++
              evMissing++
            }
          }
        }

        const needsMigration = !hasDriveFolder || localAtts.length > 0
        if (needsMigration) {
          items.push({
            entityType,
            entityId: Number(row.id),
            title: row.title || `${entityType === 'meeting' ? 'Sjednica' : 'Predavanje'} #${row.id}`,
            date: row.date || '',
            typeLabel: resolveEventTypeLabel(entityType, row.type),
            hasDriveFolder,
            driveFolderUrl: row.drive_folder_url || null,
            localFilesCount: localAtts.length,
            existingLocalFilesCount: evExisting,
            missingLocalFilesCount: evMissing,
            localBytes: evBytes,
            needsMigration,
          })
        }
      }
    }

    inspectRows('meeting', meetingRows)
    inspectRows('lecture', lectureRows)

    return NextResponse.json({
      driveConfigured,
      eventsRootFolderId: settings?.googleDriveEventsFolderId || null,
      summary: {
        totalEvents: meetingRows.length + lectureRows.length,
        totalMeetings: meetingRows.length,
        totalLectures: lectureRows.length,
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
    console.error('[Events Drive Migrate GET Error]:', error)
    return NextResponse.json(
      { error: error?.message || 'Greška pri analizi sjednica i predavanja za migraciju.' },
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

    const rawType = String(body.entityType || '').trim().toLowerCase()
    if (rawType !== 'meeting' && rawType !== 'lecture') {
      return NextResponse.json({ error: 'Neispravna vrsta događaja (entityType).' }, { status: 400 })
    }
    const entityType: EventDriveEntityType = rawType
    const entityId = Number(body.entityId)
    const deleteLocalAfterVerify = body.deleteLocalAfterVerify !== false

    if (!Number.isInteger(entityId) || entityId <= 0) {
      return NextResponse.json({ error: 'Nedostaje valjani ID događaja (entityId).' }, { status: 400 })
    }

    const db = getAppDb()
    const table = entityType === 'meeting' ? 'meetings' : 'lectures'
    const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(entityId) as any
    if (!row) {
      return NextResponse.json({ error: `Zapis #${entityId} nije pronađen.` }, { status: 404 })
    }

    const folderResult = await ensureEventDriveFolder(entityType, row)

    const uploadDir = getUploadDir()
    const attachments = parseAttachments(row.attachments)
    const existingDriveShaMap = new Map<string, any>()
    for (const att of attachments) {
      if (att?.driveFileId && att?.sha256) {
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
      if (!isLocalUploadAttachment(att)) continue

      const filenameOnDisk = extractUploadFilename(att.url)
      const filePath = filenameOnDisk ? path.join(uploadDir, filenameOnDisk) : ''

      if (!filePath || !fs.existsSync(filePath)) {
        missingFiles.push(att.name || filenameOnDisk || 'nepoznata datoteka')
        continue
      }

      const buffer = fs.readFileSync(filePath)
      const sha256 = att.sha256 || crypto.createHash('sha256').update(buffer).digest('hex')

      const existingSameHash = existingDriveShaMap.get(sha256)
      if (existingSameHash?.driveFileId) {
        attachments[i] = {
          ...att,
          storage: 'google_drive',
          driveFileId: existingSameHash.driveFileId,
          driveWebViewLink: existingSameHash.driveWebViewLink || null,
          driveFolderId: folderResult.folderId,
          url: buildEventDriveFileProxyUrl(entityType, entityId, existingSameHash.driveFileId),
          sha256,
          size: att.size || buffer.length,
        }
        filesSkipped++
        filesToCheckDelete.push({ filename: filenameOnDisk, size: buffer.length })
        continue
      }

      const uploaded = await uploadBufferToEventDriveFolder({
        entityType,
        event: {
          ...row,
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
      }
      attachments[i] = migratedAtt
      existingDriveShaMap.set(sha256, migratedAtt)
      filesMigrated++
      filesToCheckDelete.push({ filename: filenameOnDisk, size: buffer.length })
    }

    if (filesMigrated > 0 || filesSkipped > 0) {
      db.prepare(
        `UPDATE ${table} SET attachments = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`
      ).run(JSON.stringify(attachments), entityId)
    }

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
            console.warn(`[Events Migration] Ne mogu obrisati lokalnu datoteku ${item.filename}:`, unlinkErr)
          }
        }
      }
    }

    if (folderResult.created || filesMigrated > 0 || deletedLocalFiles.length > 0) {
      try {
        DatabaseService.insertLog({
          userId: actor.id || 'admin',
          userName: actor.name || dbUser.name || 'Administrator',
          userRole: actor.role || dbUser.role || 'admin',
          action: 'Migracija sjednica/predavanja na Google Drive',
          details: `${entityType === 'meeting' ? 'Sjednica' : 'Predavanje/događaj'} #${entityId} ("${row.title}"): mapa ${
            folderResult.created ? 'kreirana' : 'povezana'
          } u SJEDNICE I PREDAVANJA, preneseno priloga: ${filesMigrated}, obrisano sa servera: ${deletedLocalFiles.length}.`,
          timestamp: new Date().toISOString(),
        })
      } catch {}
    }

    return NextResponse.json({
      success: true,
      entityType,
      entityId,
      folderCreated: folderResult.created,
      folderId: folderResult.folderId,
      folderUrl: folderResult.folderUrl,
      folderName: folderResult.folderName,
      filesMigrated,
      filesSkipped,
      missingFiles,
      deletedLocalFiles,
      freedBytes,
    })
  } catch (error: any) {
    console.error('[Events Drive Migrate POST Error]:', error)
    const settings = DatabaseService.getSettings()
    return NextResponse.json(
      {
        error:
          formatDriveError(error, settings?.gmailMailbox || undefined) ||
          error?.message ||
          'Greška pri migraciji na Google Drive.',
      },
      { status: 500 }
    )
  }
}
