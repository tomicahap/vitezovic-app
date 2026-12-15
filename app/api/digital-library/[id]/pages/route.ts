import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService, getAppDb } from '@/lib/database'
import { DigitalBookPagesDB, DigitalLibraryDB } from '@/lib/digital-library-db'
import { getDigitalLibraryPermissions } from '@/lib/inquiry-permissions'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { isBoardMember } from '@/lib/utils'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function canSeeFullPageText(actor: { id: string; email?: string; role: string; member?: any }): boolean {
  const role = String(actor.role || '').trim().toLowerCase()
  if (role === 'admin' || role === 'moderator') return true
  if (actor.member && getDigitalLibraryPermissions(actor.member).edit) return true

  try {
    const db = getAppDb()
    const numId = Number(actor.id)
    let memberRow: any = actor.member || null
    if (!memberRow && Number.isFinite(numId) && numId > 0 && numId !== 2579) {
      memberRow = db
        .prepare('SELECT id, functions, expelled, deceased, access_rights, accessRights FROM members WHERE id = ? LIMIT 1')
        .get(numId)
    }
    if (!memberRow && actor.email) {
      memberRow = db
        .prepare(
          'SELECT id, functions, expelled, deceased, access_rights, accessRights FROM members WHERE lower(trim(email)) = ? LIMIT 1'
        )
        .get(actor.email.trim().toLowerCase())
    }
    if (!memberRow) return false
    if (memberRow.deceased === 1 || memberRow.expelled === 1) return false
    if (getDigitalLibraryPermissions(memberRow).edit) return true
    return isBoardMember(memberRow)
  } catch {
    return false
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireModuleAccess(request, 'digital_library')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const { id } = await context.params
    const bookId = Number(id)
    if (!Number.isFinite(bookId) || bookId <= 0) {
      return NextResponse.json({ error: 'Neispravan ID digitalne knjige.' }, { status: 400 })
    }

    const book = DigitalLibraryDB.getBook(bookId)
    if (!book) {
      return NextResponse.json({ error: 'Digitalna knjiga nije pronađena.' }, { status: 404 })
    }

    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search') || ''
    const limit = Number(searchParams.get('limit') || 50)
    const offset = Number(searchParams.get('offset') || 0)
    const canSeeText = canSeeFullPageText(auth.actor)

    const result = DigitalBookPagesDB.listPagesForBook(bookId, {
      search,
      limit,
      offset,
    })

    return NextResponse.json(
      {
        bookId,
        total: result.total,
        canSeeFullText: canSeeText,
        pages: result.pages.map((p) =>
          canSeeText
            ? p
            : {
                id: p.id,
                book_id: p.book_id,
                printed_page_label: p.printed_page_label,
                content: '',
                updated_at: p.updated_at,
              }
        ),
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    console.error('[Digital Library Pages GET Error]:', error)
    return NextResponse.json(
      { error: error?.message || 'Greška pri dohvaćanju OCR stranica knjige.' },
      { status: 500 }
    )
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = requireModuleAccess(request, 'digital_library', { requireEdit: true })
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error || 'Nemate ovlast za uređivanje stranica Digitalne knjižnice.' },
      { status: auth.status }
    )
  }

  try {
    const { id } = await context.params
    const bookId = Number(id)
    if (!Number.isFinite(bookId) || bookId <= 0) {
      return NextResponse.json({ error: 'Neispravan ID digitalne knjige.' }, { status: 400 })
    }

    const book = DigitalLibraryDB.getBook(bookId)
    if (!book) {
      return NextResponse.json({ error: 'Digitalna knjiga nije pronađena.' }, { status: 404 })
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, any>
    const action = String(body.action || 'upsert').trim()

    if (action === 'delete') {
      const pdfPage = Number(body.pdf_page)
      if (!Number.isFinite(pdfPage) || pdfPage < 1) {
        return NextResponse.json({ error: 'Neispravan broj PDF stranice.' }, { status: 400 })
      }
      DigitalBookPagesDB.deleteSinglePage(bookId, pdfPage)
      const total = DigitalBookPagesDB.countPagesForBook(bookId)
      const prevMeta =
        book.digital_metadata && typeof book.digital_metadata === 'object'
          ? book.digital_metadata
          : {}
      DigitalLibraryDB.updateBook(bookId, {
        digital_metadata: {
          ...prevMeta,
          indexed_pages_count: total,
        },
      })

      try {
        DatabaseService.insertLog({
          userId: auth.actor.id,
          userName: auth.actor.name,
          userRole: auth.actor.role,
          action: 'Brisanje OCR stranice digitalne knjige',
          details: `Obrisana PDF str. ${pdfPage} iz digitalne knjige #${bookId} „${book.naslov}”.`,
        })
      } catch {}

      return NextResponse.json({ success: true, totalPages: total })
    }

    if (action === 'upsert') {
      const pdfPage = Number(body.pdf_page)
      if (!Number.isFinite(pdfPage) || pdfPage < 1) {
        return NextResponse.json(
          { error: 'Unesite valjani pozitivan broj PDF stranice.' },
          { status: 400 }
        )
      }
      const printedLabel = String(body.printed_page_label ?? '').trim()
      const content = String(body.content ?? '').trim()

      DigitalBookPagesDB.upsertSinglePage(bookId, {
        pdf_page: pdfPage,
        printed_page_label: printedLabel,
        content,
      })

      const total = DigitalBookPagesDB.countPagesForBook(bookId)
      const prevMeta =
        book.digital_metadata && typeof book.digital_metadata === 'object'
          ? book.digital_metadata
          : {}
      DigitalLibraryDB.updateBook(bookId, {
        digital_metadata: {
          ...prevMeta,
          indexed_pages_count: total,
        },
      })

      try {
        DatabaseService.insertLog({
          userId: auth.actor.id,
          userName: auth.actor.name,
          userRole: auth.actor.role,
          action: 'Uređivanje OCR stranice digitalne knjige',
          details: `Spremljena PDF str. ${pdfPage} (knjiga: ${printedLabel || '—'}) za digitalnu knjigu #${bookId} „${book.naslov}”.`,
        })
      } catch {}

      return NextResponse.json({ success: true, totalPages: total })
    }

    return NextResponse.json({ error: 'Nepoznata akcija.' }, { status: 400 })
  } catch (error: any) {
    console.error('[Digital Library Pages POST Error]:', error)
    return NextResponse.json(
      { error: error?.message || 'Greška pri spremanju OCR stranice.' },
      { status: 500 }
    )
  }
}
