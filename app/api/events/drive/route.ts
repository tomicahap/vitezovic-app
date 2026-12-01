import { NextRequest, NextResponse } from 'next/server'
import { Readable } from 'stream'
import path from 'path'
import { DatabaseService, getAppDb } from '@/lib/database'
import { resolveAuthorizedActor } from '@/lib/inquiry-auth-server'
import { getUserAccessRights } from '@/lib/inquiry-permissions'
import {
  type EventDriveEntityType,
  ensureEventDriveFolder,
  isGoogleDriveConfigured,
  streamDriveFile,
} from '@/lib/event-drive'
import { formatDriveError } from '@/lib/google-auth'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function buildAsciiFallbackName(name: string): string {
  return (
    name
      .replace(/[čć]/gi, 'c')
      .replace(/ž/gi, 'z')
      .replace(/š/gi, 's')
      .replace(/đ/gi, 'd')
      .replace(/["\\\r\n]/g, '')
      .replace(/[^\x20-\x7E]/g, '_') || 'prilog'
  )
}

function canViewEventsModule(dbUser: any): boolean {
  if (!dbUser) return false
  const role = String(dbUser.role || '').toLowerCase()
  return role !== 'external'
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

export async function GET(request: NextRequest) {
  try {
    const { dbUser } = await resolveAuthorizedActor(request)
    if (!dbUser) {
      return NextResponse.json({ error: 'Potrebna je prijava u sustav.' }, { status: 401 })
    }
    if (!canViewEventsModule(dbUser)) {
      return NextResponse.json({ error: 'Nemate ovlast za pregled ovog sadržaja.' }, { status: 403 })
    }

    const { searchParams } = new URL(request.url)
    const action = searchParams.get('action') || 'file'
    const rawEntityType = String(searchParams.get('entityType') || '').trim().toLowerCase()
    const entityId = Number(searchParams.get('entityId'))
    const fileId = String(searchParams.get('fileId') || '').trim()
    const downloadFlag = searchParams.get('download')

    if (action !== 'file') {
      return NextResponse.json({ error: 'Nepodržana akcija.' }, { status: 400 })
    }
    if (rawEntityType !== 'meeting' && rawEntityType !== 'lecture') {
      return NextResponse.json({ error: 'Neispravna vrsta događaja (entityType).' }, { status: 400 })
    }
    if (!Number.isInteger(entityId) || entityId <= 0 || !fileId) {
      return NextResponse.json({ error: 'Nedostaje entityId ili fileId.' }, { status: 400 })
    }

    const db = getAppDb()
    const table = rawEntityType === 'meeting' ? 'meetings' : 'lectures'
    const row = db.prepare(`SELECT id, attachments FROM ${table} WHERE id = ?`).get(entityId) as any
    if (!row) {
      return NextResponse.json({ error: 'Zapis nije pronađen.' }, { status: 404 })
    }

    let attachments: any[] = []
    try {
      attachments = row.attachments
        ? typeof row.attachments === 'string'
          ? JSON.parse(row.attachments)
          : row.attachments
        : []
    } catch {
      attachments = []
    }

    const matchedAttachment = (Array.isArray(attachments) ? attachments : []).find(
      (att: any) => String(att?.driveFileId || '').trim() === fileId
    )
    if (!matchedAttachment) {
      return NextResponse.json(
        { error: 'Tražena datoteka ne pripada ovom događaju.' },
        { status: 403 }
      )
    }

    if (!isGoogleDriveConfigured()) {
      return NextResponse.json({ error: 'Google Drive nije konfiguriran u Postavkama.' }, { status: 400 })
    }

    const { name, mimeType, size, stream } = await streamDriveFile(fileId)
    const displayName =
      path.basename(matchedAttachment.name || name || 'datoteka').replace(/[\r\n]/g, '') || 'datoteka'
    const asciiFallback = buildAsciiFallbackName(displayName)
    const isDownload = downloadFlag === '1' || downloadFlag === 'true'

    const headers: Record<string, string> = {
      'Content-Type': matchedAttachment.mimeType || mimeType || 'application/octet-stream',
      'Cache-Control': 'private, max-age=3600',
      'Content-Disposition': `${
        isDownload ? 'attachment' : 'inline'
      }; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(displayName)}`,
    }
    if (size) {
      headers['Content-Length'] = String(size)
    }

    const webStream = Readable.toWeb(stream) as unknown as ReadableStream
    return new Response(webStream, { headers })
  } catch (error: any) {
    console.error('[Events Drive GET Error]:', error)
    const settings = DatabaseService.getSettings()
    return NextResponse.json(
      {
        error:
          formatDriveError(error, settings?.gmailMailbox || undefined) ||
          error?.message ||
          'Greška pri dohvaćanju datoteke s Google Drivea.',
      },
      { status: error?.code === 404 || error?.status === 404 ? 404 : 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { actor, dbUser } = await resolveAuthorizedActor(request, body)
    if (!dbUser) {
      return NextResponse.json({ error: 'Potrebna je prijava u sustav.' }, { status: 401 })
    }

    const { action, entityType: rawType, entityId } = body
    if (action !== 'ensure-folder') {
      return NextResponse.json({ error: 'Nepoznata akcija.' }, { status: 400 })
    }

    const rawEntityType = String(rawType || '').trim().toLowerCase()
    if (rawEntityType !== 'meeting' && rawEntityType !== 'lecture') {
      return NextResponse.json({ error: 'Neispravna vrsta događaja (entityType).' }, { status: 400 })
    }
    const entityType: EventDriveEntityType = rawEntityType
    const idNum = Number(entityId)
    if (!Number.isInteger(idNum) || idNum <= 0) {
      return NextResponse.json({ error: 'Nedostaje valjani ID događaja.' }, { status: 400 })
    }

    if (!canEditEventsModule(dbUser, entityType)) {
      return NextResponse.json(
        { error: 'Nemate ovlast za povezivanje Google Drive mape.' },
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

    const db = getAppDb()
    const table = entityType === 'meeting' ? 'meetings' : 'lectures'
    const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(idNum) as any
    if (!row) {
      return NextResponse.json({ error: 'Zapis nije pronađen.' }, { status: 404 })
    }

    const result = await ensureEventDriveFolder(entityType, row)

    try {
      DatabaseService.insertLog({
        userId: actor.id || 'admin',
        userName: actor.name || dbUser.name || 'Administrator',
        userRole: actor.role || dbUser.role || 'admin',
        action: result.created
          ? `Kreirana Google Drive mapa (${entityType === 'meeting' ? 'Sjednica' : 'Predavanje'})`
          : `Povezana Google Drive mapa (${entityType === 'meeting' ? 'Sjednica' : 'Predavanje'})`,
        details: `${entityType === 'meeting' ? 'Sjednica' : 'Događaj'} #${idNum} ("${row.title}"): mapa "${result.folderName}" (${result.folderUrl})`,
        timestamp: new Date().toISOString(),
      })
    } catch {}

    return NextResponse.json({
      success: true,
      created: result.created,
      folderId: result.folderId,
      folderUrl: result.folderUrl,
      folderName: result.folderName,
    })
  } catch (error: any) {
    console.error('[Events Drive POST Error]:', error)
    const settings = DatabaseService.getSettings()
    return NextResponse.json(
      {
        error:
          formatDriveError(error, settings?.gmailMailbox || undefined) ||
          error?.message ||
          'Greška pri radu s Google Drive mapom.',
      },
      { status: 500 }
    )
  }
}
