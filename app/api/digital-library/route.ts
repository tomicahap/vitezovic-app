import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService } from '@/lib/database'
import { DigitalLibraryDB, DigitalLibraryTelemetryDB } from '@/lib/digital-library-db'
import { linkDigitalBookToMatchingPhysicalBook } from '@/lib/library-migration'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { TrashService, extractActor } from '@/lib/trash'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireModuleAccess(request, 'digital_library')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const { searchParams } = new URL(request.url)
    const id = searchParams.get('id')
    const search = searchParams.get('search') ?? undefined

    if (id) {
      const book = DigitalLibraryDB.getBook(Number(id))
      if (!book) return NextResponse.json({ error: 'Digitalna knjiga nije pronađena.' }, { status: 404 })
      return NextResponse.json(book, { headers: { 'Cache-Control': 'no-store' } })
    }

    const books = DigitalLibraryDB.getAllBooks(search)
    const stats = DigitalLibraryTelemetryDB.getPublicLibraryStats()
    return NextResponse.json(
      { books, stats },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    console.error('[Digital Library GET Error]:', error)
    return NextResponse.json(
      { error: error?.message || 'Greška pri dohvaćanju Digitalne knjižnice.' },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  const auth = requireModuleAccess(request, 'digital_library', { requireEdit: true })
  if (!auth.ok) {
    return NextResponse.json(
      { error: auth.error || 'Nemate ovlast za uređivanje Digitalne knjižnice.' },
      { status: auth.status }
    )
  }

  try {
    const body = await request.json()
    const { action, id, ...data } = body
    const actor = extractActor(request, body)

    if (action === 'add') {
      const naslov = String(data.naslov || '').trim()
      if (!naslov) {
        return NextResponse.json({ error: 'Naslov knjige je obavezan.' }, { status: 400 })
      }
      const newId = DigitalLibraryDB.insertBook({ ...data, naslov })
      let created = DigitalLibraryDB.getBook(newId)
      if (created && data.link_matching_physical !== false) {
        try {
          linkDigitalBookToMatchingPhysicalBook(created)
          created = DigitalLibraryDB.getBook(newId)
        } catch {}
      }

      try {
        DatabaseService.insertLog({
          userId: auth.actor.id,
          userName: auth.actor.name,
          userRole: auth.actor.role,
          action: 'Dodavanje knjige u Digitalnu knjižnicu',
          details: `Dodana digitalna knjiga #${newId}: „${naslov}”`,
        })
      } catch {}

      return NextResponse.json({ success: true, book: created })
    }

    if (action === 'update') {
      const numId = Number(id)
      const oldBook = DigitalLibraryDB.getBook(numId)
      if (!oldBook) {
        return NextResponse.json({ error: 'Digitalna knjiga nije pronađena.' }, { status: 404 })
      }

      TrashService.checkAndTrashDigitalBookUpdates(numId, oldBook, data, actor)
      DigitalLibraryDB.updateBook(numId, data)
      const updated = DigitalLibraryDB.getBook(numId)

      try {
        DatabaseService.insertLog({
          userId: auth.actor.id,
          userName: auth.actor.name,
          userRole: auth.actor.role,
          action: 'Ažuriranje knjige u Digitalnoj knjižnici',
          details: `Ažurirana digitalna knjiga #${numId}: „${updated?.naslov || oldBook.naslov}”`,
        })
      } catch {}

      return NextResponse.json({ success: true, book: updated })
    }

    if (action === 'delete') {
      const numId = Number(id)
      const oldBook = DigitalLibraryDB.getBook(numId)
      const res = TrashService.trashDigitalBook(numId, actor)
      if (res.notFound) {
        return NextResponse.json({ error: 'Digitalna knjiga nije pronađena.' }, { status: 404 })
      }

      try {
        DatabaseService.insertLog({
          userId: auth.actor.id,
          userName: auth.actor.name,
          userRole: auth.actor.role,
          action: 'Brisanje knjige iz Digitalne knjižnice',
          details: `Obrisana digitalna knjiga #${numId}: „${oldBook?.naslov || numId}” (premješteno u Smeće).`,
        })
      } catch {}

      return NextResponse.json({ success: true })
    }

    return NextResponse.json({ error: 'Nepoznata akcija.' }, { status: 400 })
  } catch (error: any) {
    console.error('[Digital Library POST Error]:', error)
    return NextResponse.json(
      { error: error?.message || 'Greška pri spremanju podataka Digitalne knjižnice.' },
      { status: 500 }
    )
  }
}
