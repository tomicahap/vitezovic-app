import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService } from '@/lib/database'
import { inferCityFromLocationOrTitle } from '@/lib/croatia-cities'
import { TrashService, extractActor } from '@/lib/trash'
import { parseExternalAttendees } from '@/lib/attendance'
import {
  ensureEventDriveFolder,
  isGoogleDriveConfigured,
  trashDriveItem,
} from '@/lib/event-drive'

const db = DatabaseService as any

function parseLecture(row: any) {
  if (!row) return row
  let attendee_ids = []
  let attachments = []
  let hosts = []
  try { attendee_ids = typeof row.attendee_ids === 'string' ? JSON.parse(row.attendee_ids || '[]') : (row.attendee_ids || []) } catch {}
  try { attachments = typeof row.attachments === 'string' ? JSON.parse(row.attachments || '[]') : (row.attachments || []) } catch {}
  try { hosts = typeof row.hosts === 'string' ? JSON.parse(row.hosts || '[]') : (row.hosts || []) } catch {}
  const external_attendees = parseExternalAttendees(row.external_attendees)

  const resolvedCity = (row.city && row.city.trim())
    ? row.city.trim()
    : (inferCityFromLocationOrTitle(row.location, row.title) || null)

  return {
    ...row,
    city: resolvedCity,
    attendee_ids,
    external_attendees,
    attachments,
    hosts,
    notification_sent_at: row.notification_sent_at || null,
    notification_recipients: row.notification_recipients || null,
  }
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    if (id) {
      const lecture = db.getLecture(parseInt(id))
      if (!lecture) return NextResponse.json({ error: 'Predavanje nije pronađeno.' }, { status: 404 })
      return NextResponse.json(parseLecture(lecture))
    }
    const lectures = db.getAllLectures().map(parseLecture)
    return NextResponse.json({ lectures })
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const { action, ...data } = body
    const id = body.id ? parseInt(body.id.toString()) : null

    if (action === 'add') {
      const resolvedCity = (data.city && data.city.trim())
        ? data.city.trim()
        : (inferCityFromLocationOrTitle(data.location, data.title) || null)

      const lectureId = db.insertLecture({
        title: data.title,
        type: data.type ?? 'lecture',
        date: data.date,
        start_time: data.start_time ?? null,
        end_time: data.end_time ?? null,
        city: resolvedCity,
        location: data.location ?? null,
        description: data.description ?? null,
        host: data.host ?? null,
        hosts: data.hosts ?? [],
        attendee_ids: JSON.stringify(data.attendee_ids ?? []),
        external_attendees: JSON.stringify(parseExternalAttendees(data.external_attendees)),
        attachments: JSON.stringify(data.attachments ?? []),
        status: data.status ?? 'scheduled',
        youtube_url: data.youtube_url ?? null,
        created_by: data.created_by ?? null,
      })
      let lecture = db.getLecture(lectureId)
      if (lecture && isGoogleDriveConfigured()) {
        try {
          await ensureEventDriveFolder('lecture', lecture)
          lecture = db.getLecture(lectureId)
        } catch (driveErr) {
          console.warn('[Lectures] Automatsko kreiranje Drive mape pri dodavanju predavanja nije uspjelo:', driveErr)
        }
      }
      return NextResponse.json({ success: true, lecture: parseLecture(lecture) })
    }

    if (action === 'update' && id) {
      const actor = extractActor(request, body)
      const oldLecture = db.getLecture(id)
      TrashService.checkAndTrashLectureUpdates(id, oldLecture, data, actor)

      const resolvedCity = (data.city !== undefined && data.city !== null && String(data.city).trim() !== '')
        ? String(data.city).trim()
        : (inferCityFromLocationOrTitle(data.location, data.title) || null)

      const updatePayload: any = {
        title: data.title,
        type: data.type,
        date: data.date,
        start_time: data.start_time ?? null,
        end_time: data.end_time ?? null,
        city: resolvedCity,
        location: data.location ?? null,
        description: data.description ?? null,
        host: data.host ?? null,
        hosts: data.hosts ?? [],
        attendee_ids: JSON.stringify(data.attendee_ids ?? []),
        attachments: JSON.stringify(data.attachments ?? []),
        status: data.status,
        youtube_url: data.youtube_url ?? null,
      }
      if (data.external_attendees !== undefined) {
        updatePayload.external_attendees = JSON.stringify(parseExternalAttendees(data.external_attendees))
      }
      if (data.notification_sent_at !== undefined) {
        updatePayload.notification_sent_at = data.notification_sent_at
      }
      if (data.notification_recipients !== undefined) {
        updatePayload.notification_recipients = typeof data.notification_recipients === 'string'
          ? data.notification_recipients
          : JSON.stringify(data.notification_recipients || [])
      }
      db.updateLecture(id, updatePayload)
      if (oldLecture && data.attachments !== undefined) {
        try {
          const oldAtts = typeof oldLecture.attachments === 'string'
            ? JSON.parse(oldLecture.attachments || '[]')
            : (oldLecture.attachments || [])
          const nextAtts = Array.isArray(data.attachments) ? data.attachments : []
          const remainingDriveIds = new Set(
            nextAtts.map((a: any) => String(a?.driveFileId || '').trim()).filter(Boolean)
          )
          for (const oldAtt of Array.isArray(oldAtts) ? oldAtts : []) {
            const oldDriveId = String(oldAtt?.driveFileId || '').trim()
            if (oldDriveId && !remainingDriveIds.has(oldDriveId)) {
              await trashDriveItem(oldDriveId)
            }
          }
        } catch {}
      }
      return NextResponse.json({ success: true })
    }

    if (action === 'delete' && id) {
      const actor = extractActor(request, body)
      const oldLecture = db.getLecture(id)
      TrashService.trashLecture(id, actor)
      if (oldLecture?.drive_folder_id) {
        await trashDriveItem(String(oldLecture.drive_folder_id))
      }
      return NextResponse.json({ success: true })
    }

    return NextResponse.json({ error: 'Nepoznata akcija.' }, { status: 400 })
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
