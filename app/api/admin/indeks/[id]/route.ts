import { NextRequest, NextResponse } from 'next/server'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { DatabaseService, getAppDb } from '@/lib/database'
import { TrashService } from '@/lib/trash'
import {
  getIndeksSubmissionById,
  readIndeksStoredFileBuffer,
  updateIndeksSubmission,
  type IndeksSubmissionStatus,
} from '@/lib/indeks/service'
import { sendIndeksSubmissionToSociety } from '@/lib/indeks/emails'

export const dynamic = 'force-dynamic'

const VALID_STATUSES = new Set<IndeksSubmissionStatus>(['received', 'forwarded', 'imported', 'archived'])
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireModuleAccess(request, 'indeks', { requireEdit: true })
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const { id: idStr } = await params
    const id = Number(idStr)
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ error: 'Neispravan ID prijave.' }, { status: 400 })
    }

    const existing = getIndeksSubmissionById(id)
    if (!existing) {
      return NextResponse.json({ error: 'Prijava nije pronađena.' }, { status: 404 })
    }

    const body = await request.json().catch(() => ({}))

    if (body?.action === 'resend_email') {
      const testOnly = Boolean(body.testOnly)
      const testEmail = String(body.testEmail || '').trim()
      if (testOnly && !EMAIL_RE.test(testEmail)) {
        return NextResponse.json({ error: 'Unesite valjanu testnu e-mail adresu.' }, { status: 400 })
      }
      const fileBuffer = readIndeksStoredFileBuffer(existing.stored_filename)
      const sent = await sendIndeksSubmissionToSociety({
        submission: existing,
        fileBuffer,
        testOnly,
        overrideRecipient: testOnly ? testEmail : undefined,
      })

      if (!testOnly) {
        const updated = updateIndeksSubmission(id, {
          mail_sent: 1,
          mail_sent_at: new Date().toISOString(),
          mail_recipient: sent.recipient,
          mail_attached_file: sent.attachedFile ? 1 : 0,
          mail_error: '',
          processed_by: auth.actor.name,
        })
        return NextResponse.json({
          ok: true,
          testOnly: false,
          attachedFile: sent.attachedFile,
          recipient: sent.recipient,
          submission: updated,
        })
      }

      return NextResponse.json({
        ok: true,
        testOnly: true,
        attachedFile: sent.attachedFile,
        recipient: sent.recipient,
        submission: existing,
      })
    }

    const patch: any = { processed_by: auth.actor.name }
    if (body?.status !== undefined) {
      const st = String(body.status).trim().toLowerCase() as IndeksSubmissionStatus
      if (!VALID_STATUSES.has(st)) {
        return NextResponse.json({ error: 'Neispravan status prijave.' }, { status: 400 })
      }
      patch.status = st
    }
    if (body?.admin_note !== undefined) {
      patch.admin_note = String(body.admin_note || '').slice(0, 3000)
    }

    const updated = updateIndeksSubmission(id, patch)
    try {
      DatabaseService.insertLog({
        action: 'Rodoslovni indeks: Ažuriranje prijave',
        user: auth.actor.name,
        userId: auth.actor.id,
        role: auth.actor.role,
        details: `Prijava #${id} (${existing.first_name} ${existing.last_name}) — status: ${updated?.status}.`,
        timestamp: new Date().toISOString(),
      })
    } catch {}

    return NextResponse.json({ ok: true, submission: updated })
  } catch (err: any) {
    console.error('[PATCH /api/admin/indeks/[id]] Greška:', err)
    return NextResponse.json({ error: err?.message || 'Greška pri ažuriranju prijave.' }, { status: 500 })
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = requireModuleAccess(request, 'indeks', { requireEdit: true })
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const { id: idStr } = await params
    const id = Number(idStr)
    if (!Number.isFinite(id) || id <= 0) {
      return NextResponse.json({ error: 'Neispravan ID prijave.' }, { status: 400 })
    }

    const existing = getIndeksSubmissionById(id)
    if (!existing) {
      return NextResponse.json({ error: 'Prijava nije pronađena.' }, { status: 404 })
    }

    // Sigurno brisanje u Smeće — datoteka na disku ostaje sačuvana radi mogućeg povrata (Undelete)
    const trashId = TrashService.trashIndeksSubmission(existing, auth.actor)
    const db = getAppDb()
    db.prepare('DELETE FROM indeks_submissions WHERE id = ?').run(id)

    try {
      DatabaseService.insertLog({
        action: 'Rodoslovni indeks: Prijava premještena u Smeće',
        user: auth.actor.name,
        userId: auth.actor.id,
        role: auth.actor.role,
        details: `Prijava #${id} (${existing.first_name} ${existing.last_name}, ${existing.original_filename || 'poveznica'}) premještena u Smeće (trash #${trashId}).`,
        timestamp: new Date().toISOString(),
      })
    } catch {}

    return NextResponse.json({ ok: true, trashId })
  } catch (err: any) {
    console.error('[DELETE /api/admin/indeks/[id]] Greška:', err)
    return NextResponse.json({ error: err?.message || 'Greška pri brisanju prijave.' }, { status: 500 })
  }
}
