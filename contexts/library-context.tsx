"use client"

import React, { createContext, useContext, useEffect, useState, useCallback, useRef, ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { useActivityLog } from './activity-log-context'
import { useAuth } from './auth-context'

export interface Book {
  id: number
  broj?: number
  autor?: string
  naslov: string
  podnaslov?: string
  izdavac?: string
  mjesto?: string
  godina?: string
  isbn?: string
  uvez?: string
  stranice?: number
  jezik?: string
  signatura?: string
  polica?: string
  napomena?: string
  cover_url?: string
  ai_enriched_fields?: string[]
  ai_enriched_at?: string
  ai_enriched_source?: string
  source_url?: string
  loan_member_id?: number
  loan_member_name?: string
  loan_date?: string
  loan_return_date?: string
  loan_notes?: string
  rights_contacted?: number
  rights_contact_date?: string
  rights_responded?: number
  rights_response_date?: string
  rights_consent?: number
  rights_attachment?: string
  is_scanned?: number
  is_digitized?: number
  in_digital_library?: number
  digital_book_id?: number | null
  digital_synced_at?: string | null
  is_digital?: number
  is_digital_only?: number
  in_ai_index?: number
  ai_book_code?: string
  local_book_id?: string | null
  google_file_search_doc_name?: string | null
  digital_page_count?: number | null
  udk?: string | null
  digital_metadata?: {
    udk?: string
    inventory_number?: string
    summary?: string
    keywords?: string[]
    surnames?: string[]
    places?: string[]
    synced_at?: string
  } | null
  missing_from_collection?: number
  missing_location_note?: string
  attachments?: { id: string; name: string; url: string; fileType: string; size?: number }[]
}

export interface Journal {
  id: number
  broj?: number
  naslov: string
  svesci?: string
  podrucje?: string
  izdavac?: string
  issn?: string
  napomena?: string
  attachments?: { id: string; name: string; url: string; fileType: string; size?: number }[]
}

interface LibraryContextType {
  books: Book[]
  journals: Journal[]
  isLoadingBooks: boolean
  isLoadingJournals: boolean
  addBook: (data: Omit<Book, 'id'>) => Promise<Book | null>
  updateBook: (id: number, data: Partial<Book>) => Promise<{ ok: boolean; book?: Book; digitalSync?: any }>
  deleteBook: (id: number) => Promise<void>
  addJournal: (data: Omit<Journal, 'id'>) => Promise<Journal | null>
  updateJournal: (id: number, data: Partial<Journal>) => Promise<void>
  deleteJournal: (id: number) => Promise<void>
  refreshBooks: () => Promise<void>
  refreshJournals: () => Promise<void>
  ensureLoaded: () => Promise<void>
}

const LibraryContext = createContext<LibraryContextType | undefined>(undefined)

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [books, setBooks] = useState<Book[]>([])
  const [journals, setJournals] = useState<Journal[]>([])
  const [isLoadingBooks, setIsLoadingBooks] = useState(false)
  const [isLoadingJournals, setIsLoadingJournals] = useState(false)
  const { addLog } = useActivityLog()
  const { user } = useAuth()
  const pathname = usePathname()
  const hasTriggeredInitialLoadRef = useRef(false)
  const inFlightRef = useRef<Promise<void> | null>(null)

  const fetchBooks = useCallback(async () => {
    setIsLoadingBooks(true)
    try {
      const res = await fetch('/api/library?type=books')
      if (res.ok) { const d = await res.json(); setBooks(d.books ?? []) }
    } catch (e) { console.error(e) }
    finally { setIsLoadingBooks(false) }
  }, [])

  const fetchJournals = useCallback(async () => {
    setIsLoadingJournals(true)
    try {
      const res = await fetch('/api/library?type=journals')
      if (res.ok) { const d = await res.json(); setJournals(d.journals ?? []) }
    } catch (e) { console.error(e) }
    finally { setIsLoadingJournals(false) }
  }, [])

  const ensureLoaded = useCallback(async () => {
    if (hasTriggeredInitialLoadRef.current) return
    if (inFlightRef.current) return inFlightRef.current
    hasTriggeredInitialLoadRef.current = true
    const p = Promise.all([fetchBooks(), fetchJournals()])
      .then(() => undefined)
      .finally(() => {
        inFlightRef.current = null
      })
    inFlightRef.current = p
    return p
  }, [fetchBooks, fetchJournals])

  useEffect(() => {
    if (
      pathname?.startsWith('/dopuna-podataka') ||
      pathname?.startsWith('/pozivnica') ||
      pathname?.startsWith('/knjiznica') ||
      pathname?.startsWith('/pristupnica') ||
      pathname?.startsWith('/registracija')
    ) return
    if (!user) {
      hasTriggeredInitialLoadRef.current = false
      inFlightRef.current = null
      setBooks([])
      setJournals([])
      setIsLoadingBooks(false)
      setIsLoadingJournals(false)
      return
    }
    const isLibraryRoute = pathname?.startsWith('/library')
    if (isLibraryRoute) {
      ensureLoaded()
    }
  }, [user, pathname, ensureLoaded])

  const addBook = async (data: Omit<Book, 'id'>): Promise<Book | null> => {
    try {
      const res = await fetch('/api/library', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'add', type: 'books', ...data }) })
      if (res.ok) {
        const { book } = await res.json()
        setBooks(prev => [...prev, book].sort((a, b) => (a.broj ?? 0) - (b.broj ?? 0)))
        if (user) addLog({ userId: user.id.toString(), userName: user.name, userRole: user.role, action: 'Dodavanje knjige', details: `Dodana knjiga: ${book.naslov} (${book.autor || 'Neznatno'})` })
        return book
      }
    } catch (e) { console.error(e) }
    return null
  }

  const updateBook = async (
    id: number,
    data: Partial<Book>
  ): Promise<{ ok: boolean; book?: Book; digitalSync?: any }> => {
    setBooks(prev => prev.map(b => b.id === id ? { ...b, ...data } : b))
    try {
      const res = await fetch('/api/library', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update', type: 'books', id, ...data }),
      })
      if (!res.ok) {
        await fetchBooks()
        return { ok: false }
      }
      const resJson = await res.json().catch(() => ({}))
      const serverBook: Book | undefined = resJson?.book
      if (serverBook && serverBook.id) {
        setBooks(prev => prev.map(b => b.id === id ? serverBook : b))
      }
      if (user) {
        const book = books.find(b => b.id === id)
        addLog({
          userId: user.id.toString(),
          userName: user.name,
          userRole: user.role,
          action: 'Ažuriranje knjige',
          details: `Ažurirana knjiga: ${data.naslov || book?.naslov || id}`,
        })
      }
      return { ok: true, book: serverBook, digitalSync: resJson?.digitalSync }
    } catch (e) {
      console.error(e)
      await fetchBooks()
      return { ok: false }
    }
  }

  const deleteBook = async (id: number) => {
    setBooks(prev => prev.filter(b => b.id !== id))
    try {
      const book = books.find(b => b.id === id)
      const res = await fetch('/api/library', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', type: 'books', id }) })
      if (res.ok && user) {
        addLog({ userId: user.id.toString(), userName: user.name, userRole: user.role, action: 'Brisanje knjige', details: `Obrisana knjiga: ${book?.naslov || id}` })
      }
    } catch (e) { console.error(e); await fetchBooks() }
  }

  const addJournal = async (data: Omit<Journal, 'id'>): Promise<Journal | null> => {
    try {
      const res = await fetch('/api/library', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'add', type: 'journals', ...data }) })
      if (res.ok) {
        const { journal } = await res.json()
        setJournals(prev => [...prev, journal].sort((a, b) => (a.broj ?? 0) - (b.broj ?? 0)))
        if (user) addLog({ userId: user.id.toString(), userName: user.name, userRole: user.role, action: 'Dodavanje časopisa', details: `Dodan časopis: ${journal.naslov}` })
        return journal
      }
    } catch (e) { console.error(e) }
    return null
  }

  const updateJournal = async (id: number, data: Partial<Journal>) => {
    setJournals(prev => prev.map(j => j.id === id ? { ...j, ...data } : j))
    try {
      const res = await fetch('/api/library', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'update', type: 'journals', id, ...data }) })
      if (res.ok && user) {
        const journal = journals.find(j => j.id === id)
        addLog({ userId: user.id.toString(), userName: user.name, userRole: user.role, action: 'Ažuriranje časopisa', details: `Ažuriran časopis: ${journal?.naslov || id}` })
      }
    } catch (e) { console.error(e); await fetchJournals() }
  }

  const deleteJournal = async (id: number) => {
    setJournals(prev => prev.filter(j => j.id !== id))
    try {
      const journal = journals.find(j => j.id === id)
      const res = await fetch('/api/library', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'delete', type: 'journals', id }) })
      if (res.ok && user) {
        addLog({ userId: user.id.toString(), userName: user.name, userRole: user.role, action: 'Brisanje časopisa', details: `Obrisan časopis: ${journal?.naslov || id}` })
      }
    } catch (e) { console.error(e); await fetchJournals() }
  }

  return (
    <LibraryContext.Provider value={{ books, journals, isLoadingBooks, isLoadingJournals, addBook, updateBook, deleteBook, addJournal, updateJournal, deleteJournal, refreshBooks: fetchBooks, refreshJournals: fetchJournals, ensureLoaded }}>
      {children}
    </LibraryContext.Provider>
  )
}

export function useLibrary() {
  const ctx = useContext(LibraryContext)
  if (!ctx) throw new Error('useLibrary must be used within LibraryProvider')
  return ctx
}
