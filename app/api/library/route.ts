import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService } from '@/lib/database'
import { PhysicalLibraryDB } from '@/lib/physical-library-db'
import {
  syncPhysicalBookToDigitalLibrary,
  unlinkPhysicalBookFromDigitalLibrary,
} from '@/lib/library-migration'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { TrashService, extractActor } from '@/lib/trash'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireModuleAccess(request, 'library')
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const { searchParams } = new URL(request.url)
    const type = searchParams.get('type') ?? 'books' // 'books' | 'journals'
    const search = searchParams.get('search') ?? undefined
    const loaned = searchParams.get('loaned') === 'true'
    const id = searchParams.get('id')

    if (type === 'journals') {
      if (id) {
        const j = PhysicalLibraryDB.getJournal(parseInt(id))
        if (!j) return NextResponse.json({ error: 'Nije pronađeno.' }, { status: 404 })
        return NextResponse.json(j)
      }
      const journals = PhysicalLibraryDB.getAllJournals(search)
      return NextResponse.json({ journals })
    }

    if (id) {
      const book = PhysicalLibraryDB.getBook(parseInt(id))
      if (!book) return NextResponse.json({ error: 'Nije pronađeno.' }, { status: 404 })
      return NextResponse.json(book)
    }
    const books = PhysicalLibraryDB.getAllBooks(search, loaned)
    return NextResponse.json({ books })
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const auth = requireModuleAccess(request, 'library', { requireEdit: true })
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }

  try {
    const body = await request.json()
    const { action, type, id, ...data } = body

    const actor = extractActor(request, body)

    if (type === 'journals') {
      if (action === 'add') {
        const jId = PhysicalLibraryDB.insertJournal(data)
        return NextResponse.json({ success: true, journal: PhysicalLibraryDB.getJournal(jId) })
      }
      if (action === 'update') {
        const oldJournal = PhysicalLibraryDB.getJournal(Number(id))
        TrashService.checkAndTrashLibraryUpdates('journals', Number(id), oldJournal, data, actor)
        PhysicalLibraryDB.updateJournal(Number(id), data)
        return NextResponse.json({ success: true, journal: PhysicalLibraryDB.getJournal(Number(id)) })
      }
      if (action === 'delete') {
        TrashService.trashLibraryJournal(Number(id), actor)
        return NextResponse.json({ success: true })
      }
    } else {
      if (action === 'add') {
        const bId = PhysicalLibraryDB.insertBook(data)
        let savedBook = PhysicalLibraryDB.getBook(bId)
        let digitalSync: any = null

        const wantsDigital =
          savedBook &&
          (Number(savedBook.in_digital_library || 0) === 1 ||
            data.in_digital_library === true ||
            Number(data.in_digital_library || 0) === 1)

        if (wantsDigital && savedBook) {
          digitalSync = syncPhysicalBookToDigitalLibrary(savedBook)
          savedBook = PhysicalLibraryDB.getBook(bId)
          try {
            DatabaseService.insertLog({
              userId: auth.actor.id,
              userName: auth.actor.name,
              userRole: auth.actor.role,
              action: 'Sinkronizacija fizičke knjige u Digitalnu knjižnicu',
              details: `Fizička knjiga #${savedBook.id} „${savedBook.naslov}” automatski dodana u Digitalnu knjižnicu (Digital ID #${digitalSync.digitalBookId}).`,
            })
          } catch {}
        }

        return NextResponse.json({ success: true, book: savedBook, digitalSync })
      }

      if (action === 'update') {
        const numId = Number(id)
        const oldBook = PhysicalLibraryDB.getBook(numId)
        if (!oldBook) {
          return NextResponse.json({ error: 'Knjiga nije pronađena.' }, { status: 404 })
        }

        const wasInDigital = Number(oldBook.in_digital_library || 0) === 1
        TrashService.checkAndTrashLibraryUpdates('books', numId, oldBook, data, actor)
        PhysicalLibraryDB.updateBook(numId, data)

        let updatedBook = PhysicalLibraryDB.getBook(numId)
        let digitalSync: any = null

        const explicitToggle =
          data.in_digital_library !== undefined
            ? data.in_digital_library === true || Number(data.in_digital_library) === 1
            : data.is_digital !== undefined
              ? data.is_digital === true || Number(data.is_digital) === 1
              : undefined

        const isNowInDigital =
          explicitToggle !== undefined
            ? explicitToggle
            : Number(updatedBook?.in_digital_library || 0) === 1

        if (isNowInDigital && updatedBook) {
          digitalSync = syncPhysicalBookToDigitalLibrary(updatedBook)
          updatedBook = PhysicalLibraryDB.getBook(numId)
          if (!wasInDigital) {
            try {
              DatabaseService.insertLog({
                userId: auth.actor.id,
                userName: auth.actor.name,
                userRole: auth.actor.role,
                action: 'Uvrštenje fizičke knjige u Digitalnu knjižnicu',
                details: `Knjiga #${updatedBook.id} „${updatedBook.naslov}” označena za pretragu i automatski sinkronizirana u bazu Digitalne knjižnice (Digital ID #${digitalSync.digitalBookId}).`,
              })
            } catch {}
          }
        } else if (wasInDigital && explicitToggle === false) {
          digitalSync = unlinkPhysicalBookFromDigitalLibrary(numId, {
            onTrashEmptyDigital: (digId) => TrashService.trashDigitalBook(digId, actor),
          })
          updatedBook = PhysicalLibraryDB.getBook(numId)
          try {
            DatabaseService.insertLog({
              userId: auth.actor.id,
              userName: auth.actor.name,
              userRole: auth.actor.role,
              action: 'Uklanjanje oznake Digitalne knjižnice na fizičkoj knjizi',
              details: digitalSync.keptWithData
                ? `Odvezana poveznica fizičke knjige #${numId} „${oldBook.naslov}” od Digitalne knjižnice (digitalni zapis #${digitalSync.digitalBookId} ima obrađene podatke i ostaje sačuvan).`
                : `Uklonjena oznaka Digitalne knjižnice za fizičku knjigu #${numId} „${oldBook.naslov}”.`,
            })
          } catch {}
        }

        return NextResponse.json({ success: true, book: updatedBook, digitalSync })
      }

      if (action === 'delete') {
        TrashService.trashLibraryBook(Number(id), actor)
        return NextResponse.json({ success: true })
      }
    }

    return NextResponse.json({ error: 'Nepoznata akcija.' }, { status: 400 })
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
