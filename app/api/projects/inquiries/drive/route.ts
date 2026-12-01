import { NextRequest, NextResponse } from 'next/server'
import { Readable } from 'stream'
import path from 'path'
import { DatabaseService, ResearchInquiriesDB } from '@/lib/database'
import { getInquiryCaseCapabilities } from '@/lib/inquiry-permissions'
import { parseInquiryRow, resolveAuthorizedActor } from '@/lib/inquiry-auth-server'
import {
  ensureInquiryDriveFolder,
  isGoogleDriveConfigured,
  streamDriveFile,
} from '@/lib/inquiry-drive'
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

export async function GET(request: NextRequest) {
  try {
    const { dbUser } = await resolveAuthorizedActor(request)
    if (!dbUser) {
      return NextResponse.json({ error: 'Potrebna je prijava u sustav.' }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const action = searchParams.get('action') || 'file'
    const inquiryId = Number(searchParams.get('inquiryId'))
    const fileId = String(searchParams.get('fileId') || '').trim()
    const downloadFlag = searchParams.get('download')

    if (action !== 'file') {
      return NextResponse.json({ error: 'Nepodržana akcija.' }, { status: 400 })
    }

    if (!Number.isInteger(inquiryId) || inquiryId <= 0 || !fileId) {
      return NextResponse.json({ error: 'Nedostaje inquiryId ili fileId.' }, { status: 400 })
    }

    const rawInquiry = ResearchInquiriesDB.get(inquiryId)
    if (!rawInquiry) {
      return NextResponse.json({ error: 'Istraživački predmet nije pronađen.' }, { status: 404 })
    }

    const parsed = parseInquiryRow(rawInquiry)
    const caps = getInquiryCaseCapabilities(parsed, dbUser)
    if (!caps.canView) {
      return NextResponse.json(
        { error: 'Nemate ovlast za pregled datoteka ovog predmeta.' },
        { status: 403 }
      )
    }

    const matchedAttachment = (parsed.attachments || []).find(
      (att: any) => String(att?.driveFileId || '').trim() === fileId
    )
    if (!matchedAttachment) {
      return NextResponse.json(
        { error: 'Tražena datoteka ne pripada ovom istraživačkom predmetu.' },
        { status: 403 }
      )
    }

    if (!isGoogleDriveConfigured()) {
      return NextResponse.json(
        { error: 'Google Drive nije konfiguriran u Postavkama.' },
        { status: 400 }
      )
    }

    const { name, mimeType, size, stream } = await streamDriveFile(fileId)
    const displayName = path.basename(matchedAttachment.name || name || 'datoteka').replace(/[\r\n]/g, '') || 'datoteka'
    const asciiFallback = buildAsciiFallbackName(displayName)
    const isDownload = downloadFlag === '1' || downloadFlag === 'true'

    const headers: Record<string, string> = {
      'Content-Type': matchedAttachment.mimeType || mimeType || 'application/octet-stream',
      'Cache-Control': 'private, max-age=300',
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
    console.error('[Inquiries Drive GET Error]:', error)
    const settings = DatabaseService.getSettings()
    return NextResponse.json(
      { error: formatDriveError(error, settings?.gmailMailbox || undefined) || error?.message || 'Greška pri dohvaćanju datoteke s Google Drivea.' },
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

    const { action, inquiryId } = body
    if (action !== 'ensure-folder') {
      return NextResponse.json({ error: 'Nepoznata akcija.' }, { status: 400 })
    }

    const idNum = Number(inquiryId)
    if (!Number.isInteger(idNum) || idNum <= 0) {
      return NextResponse.json({ error: 'Nedostaje valjani ID predmeta.' }, { status: 400 })
    }

    const rawInquiry = ResearchInquiriesDB.get(idNum)
    if (!rawInquiry) {
      return NextResponse.json({ error: 'Istraživački predmet nije pronađen.' }, { status: 404 })
    }

    const parsed = parseInquiryRow(rawInquiry)
    const caps = getInquiryCaseCapabilities(parsed, dbUser)
    if (!caps.canEdit && !caps.isAdmin) {
      return NextResponse.json(
        { error: 'Nemate ovlast za kreiranje Google Drive mape ovog predmeta.' },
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

    const result = await ensureInquiryDriveFolder(parsed)
    const updatedInquiry = parseInquiryRow(ResearchInquiriesDB.get(idNum))

    try {
      DatabaseService.insertLog({
        userId: actor.id || 'admin',
        userName: actor.name || dbUser.name || 'Administrator',
        userRole: actor.role || dbUser.role || 'admin',
        action: result.created
          ? 'Kreirana Google Drive mapa istraživanja'
          : 'Povezana Google Drive mapa istraživanja',
        details: `Predmet #${idNum} ("${parsed.subject}"): mapa "${result.folderName}" (${result.folderUrl})`,
        timestamp: new Date().toISOString(),
      })
    } catch {}

    return NextResponse.json({
      success: true,
      created: result.created,
      folderId: result.folderId,
      folderUrl: result.folderUrl,
      folderName: result.folderName,
      inquiry: updatedInquiry,
    })
  } catch (error: any) {
    console.error('[Inquiries Drive POST Error]:', error)
    const settings = DatabaseService.getSettings()
    return NextResponse.json(
      { error: formatDriveError(error, settings?.gmailMailbox || undefined) || error?.message || 'Greška pri radu s Google Drive mapom.' },
      { status: 500 }
    )
  }
}
