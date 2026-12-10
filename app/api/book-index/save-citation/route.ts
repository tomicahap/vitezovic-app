import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService, ResearchInquiriesDB, getAppDb } from '@/lib/database'
import { getInquiryCaseCapabilities } from '@/lib/inquiry-permissions'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { formatDateDMY } from '@/lib/utils'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function buildUserContextForInquiry(actor: {
  id: string
  name: string
  role: string
  email: string
  member?: any
}) {
  if (actor.member) {
    let parsedRights = actor.member.access_rights
    if (typeof parsedRights === 'string') {
      try {
        parsedRights = JSON.parse(parsedRights)
      } catch {
        parsedRights = {}
      }
    }
    return {
      ...actor.member,
      id: actor.member.id ?? actor.id,
      name: actor.member.name ?? actor.name,
      role: actor.role,
      email: actor.member.email ?? actor.email,
      accessRights: parsedRights,
    }
  }
  return {
    id: Number(actor.id) || actor.id,
    name: actor.name,
    role: actor.role,
    email: actor.email,
  }
}

export async function GET(request: NextRequest) {
  const auth = requireModuleAccess(request, 'ai_library')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  const userObj = buildUserContextForInquiry(auth.actor)
  const all = ResearchInquiriesDB.getAll('all')
  const editable = all
    .filter((inq) => {
      const caps = getInquiryCaseCapabilities(inq, userObj)
      return !caps.isClosedLocked && caps.canEdit
    })
    .slice(0, 80)
    .map((inq) => ({
      id: Number(inq.id),
      subject: String(inq.subject || 'Bez predmeta'),
      requester_name: String(inq.requester_name || ''),
      status: String(inq.status || 'unassigned'),
      inquiry_date: String(inq.inquiry_date || ''),
    }))

  return NextResponse.json({ inquiries: editable }, { headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: NextRequest) {
  const auth = requireModuleAccess(request, 'ai_library')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const body = await request.json()
    const target = body?.target === 'inquiry' ? 'inquiry' : 'personal'
    const citationText = String(body?.citationText || '').trim()
    if (!citationText) {
      return NextResponse.json({ error: 'Tekst citata ne može biti prazan.' }, { status: 400 })
    }

    const todayLabel = formatDateDMY(new Date())
    const formattedEntry = `[AI Knjižnica • ${todayLabel}]\n${citationText}`

    if (target === 'personal') {
      if (auth.actor.role === 'admin') {
        const currentSettings = DatabaseService.getSettings() || {}
        const prevNotes = String(currentSettings.adminPersonalNotes || '').trim()
        const nextNotes = prevNotes ? `${prevNotes}\n\n${formattedEntry}` : formattedEntry
        DatabaseService.updateSettings({ adminPersonalNotes: nextNotes })
      } else {
        const db = getAppDb()
        const memberId = Number(auth.actor.member?.id ?? auth.actor.id)
        if (!Number.isFinite(memberId) || memberId <= 0) {
          return NextResponse.json(
            { error: 'Korisnički profil nije pronađen za spremanje bilješke.' },
            { status: 404 }
          )
        }
        const row = db
          .prepare('SELECT personal_notes FROM members WHERE id = ? LIMIT 1')
          .get(memberId) as { personal_notes?: string } | undefined
        const prevNotes = String(row?.personal_notes || '').trim()
        const nextNotes = prevNotes ? `${prevNotes}\n\n${formattedEntry}` : formattedEntry
        db.prepare('UPDATE members SET personal_notes = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
          nextNotes,
          memberId
        )
      }

      try {
        DatabaseService.insertLog({
          userId: auth.actor.id,
          userName: auth.actor.name,
          userRole: auth.actor.role,
          action: 'AI Knjižnica — spremljen citat u Moj kutak',
          details: citationText.slice(0, 180),
        })
      } catch {}

      return NextResponse.json({ ok: true, target: 'personal' })
    }

    // Spremanje u predmet Istraživanja
    const inquiryId = Number(body?.inquiryId)
    if (!Number.isFinite(inquiryId) || inquiryId <= 0) {
      return NextResponse.json({ error: 'Odaberite predmet istraživanja.' }, { status: 400 })
    }

    const inquiry = ResearchInquiriesDB.get(inquiryId)
    if (!inquiry) {
      return NextResponse.json({ error: 'Predmet istraživanja nije pronađen.' }, { status: 404 })
    }

    const userObj = buildUserContextForInquiry(auth.actor)
    const caps = getInquiryCaseCapabilities(inquiry, userObj)
    if (caps.isClosedLocked) {
      return NextResponse.json(
        { error: 'Predmet je zatvoren i zaključan za izmjene.' },
        { status: 403 }
      )
    }
    if (!caps.canEdit) {
      return NextResponse.json(
        { error: 'Nemate ovlast za uređivanje odabranog predmeta istraživanja.' },
        { status: 403 }
      )
    }

    const field =
      body?.inquiryField === 'research_result' ? 'research_result' : 'actions_taken'
    const prevValue = String(inquiry[field] || '').trim()
    const nextValue = prevValue ? `${prevValue}\n\n${formattedEntry}` : formattedEntry

    ResearchInquiriesDB.update(inquiryId, { [field]: nextValue })

    try {
      DatabaseService.insertLog({
        userId: auth.actor.id,
        userName: auth.actor.name,
        userRole: auth.actor.role,
        action: 'AI Knjižnica — citat dodan u istraživanje',
        details: `Predmet #${inquiryId} (${inquiry.subject}): ${citationText.slice(0, 140)}`,
      })
    } catch {}

    return NextResponse.json({ ok: true, target: 'inquiry', inquiryId, field })
  } catch (err: any) {
    return NextResponse.json(
      { error: err?.message || 'Spremanje citata nije uspjelo.' },
      { status: 500 }
    )
  }
}
