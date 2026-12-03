"use client"

import React, { createContext, useContext, useEffect, useState, useRef, ReactNode, useCallback } from 'react'
import { usePathname } from 'next/navigation'
import { useAuth } from './auth-context'
import { useActivityLog } from './activity-log-context'
import type { ExternalAttendee } from '@/lib/attendance'
import { formatPlannedMonthLabel, isLectureAnnouncement } from '@/lib/lecture-schedule'
import { formatDateDMY } from '@/lib/utils'

export type { ExternalAttendee }

export interface LectureAttachment {
  id: string
  name: string
  url: string
  fileType: string
  size?: number
  mimeType?: string
  sha256?: string | null
  storage?: 'google_drive' | 'local'
  driveFileId?: string | null
  driveWebViewLink?: string | null
  driveFolderId?: string | null
}

export interface Lecture {
  id: number
  title: string
  type: string       // 'lecture' | 'visit' | 'guest' | 'workshop'
  date: string
  start_time?: string
  end_time?: string
  city?: string
  location?: string
  description?: string
  host?: string
  hosts?: { name: string; memberId?: number }[]
  attendee_ids: number[]
  external_attendees?: ExternalAttendee[]
  attachments: LectureAttachment[]
  status: 'announced' | 'scheduled' | 'completed' | 'cancelled'
  date_tbd?: boolean
  planned_month?: string | null
  youtube_url?: string
  drive_folder_id?: string | null
  drive_folder_url?: string | null
  notification_sent_at?: string
  notification_recipients?: string | any[]
  created_by?: string
  created_at?: string
}

interface LecturesContextType {
  lectures: Lecture[]
  isLoading: boolean
  addLecture: (data: Omit<Lecture, 'id' | 'created_at'>) => Promise<number | null>
  updateLecture: (id: number, data: Partial<Lecture>) => Promise<void>
  deleteLecture: (id: number) => Promise<void>
  refreshLectures: () => Promise<void>
  ensureLoaded: () => Promise<void>
}

const LecturesContext = createContext<LecturesContextType | undefined>(undefined)

export function LecturesProvider({ children }: { children: ReactNode }) {
  const [lectures, setLectures] = useState<Lecture[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const pathname = usePathname()
  const hasLoadedRef = useRef(false)
  const inFlightRef = useRef<Promise<void> | null>(null)
  const { user } = useAuth()
  const { addLog } = useActivityLog()

  const fetchLectures = useCallback(async () => {
    setIsLoading(true)
    try {
      const res = await fetch('/api/lectures')
      if (res.ok) {
        const data = await res.json()
        setLectures(data.lectures ?? [])
        hasLoadedRef.current = true
      }
    } catch (e) {
      console.error('Failed to load lectures', e)
    } finally {
      setIsLoading(false)
    }
  }, [])

  const ensureLoaded = useCallback(async () => {
    if (hasLoadedRef.current) return
    if (inFlightRef.current) return inFlightRef.current
    const p = fetchLectures().finally(() => {
      inFlightRef.current = null
    })
    inFlightRef.current = p
    return p
  }, [fetchLectures])

  useEffect(() => {
    if (!user) {
      hasLoadedRef.current = false
      inFlightRef.current = null
      setLectures([])
      setIsLoading(false)
      return
    }
    const needsLectures =
      pathname === '/' ||
      pathname?.startsWith('/lectures') ||
      pathname?.startsWith('/reports')
    if (needsLectures) {
      ensureLoaded()
    }
  }, [user, pathname, ensureLoaded])

  const addLecture = async (data: Omit<Lecture, 'id' | 'created_at'>): Promise<number | null> => {
    try {
      const res = await fetch('/api/lectures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'add', ...data }),
      })
      if (res.ok) {
        const { lecture } = await res.json()
        setLectures(prev => [lecture, ...prev])
        if (user) {
          const isAnn = isLectureAnnouncement(data)
          addLog({
            userId: user.id.toString(),
            userName: user.name,
            userRole: user.role,
            action: isAnn ? 'Najava predavanja' : 'Novo predavanje',
            details: isAnn
              ? `Dodana najava predavanja za ${formatPlannedMonthLabel(data.planned_month || data.date)}: ${data.title}`
              : `Dodano predavanje: ${data.title}`,
          })
        }
        return lecture.id
      }
    } catch (e) { console.error(e) }
    return null
  }

  const updateLecture = async (id: number, data: Partial<Lecture>) => {
    const prevLecture = lectures.find(l => l.id === id)
    const wasAnnouncement = isLectureAnnouncement(prevLecture)
    setLectures(prev => prev.map(l => l.id === id ? { ...l, ...data } : l))
    try {
      const res = await fetch('/api/lectures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update', id, ...data }),
      })
      if (res.ok) {
        const json = await res.json().catch(() => null)
        if (json?.lecture) {
          setLectures(prev => prev.map(l => l.id === id ? json.lecture : l))
        }
        if (user) {
          const merged = json?.lecture || { ...prevLecture, ...data }
          const isNowAnnouncement = isLectureAnnouncement(merged)
          const confirmedDate = wasAnnouncement && !isNowAnnouncement
          addLog({
            userId: user.id.toString(),
            userName: user.name,
            userRole: user.role,
            action: confirmedDate ? 'Potvrđen datum predavanja' : 'Ažuriranje predavanja',
            details: confirmedDate
              ? `Potvrđen točan datum (${formatDateDMY(merged.date)}) za predavanje: ${merged.title || id}`
              : `Ažurirano predavanje: ${prevLecture?.title || id}`,
          })
        }
      }
    } catch (e) { console.error(e); await fetchLectures() }
  }

  const deleteLecture = async (id: number) => {
    setLectures(prev => prev.filter(l => l.id !== id))
    try {
      const lecture = lectures.find(l => l.id === id)
      const res = await fetch('/api/lectures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', id }),
      })
      if (res.ok && user) {
        addLog({ userId: user.id.toString(), userName: user.name, userRole: user.role, action: 'Brisanje predavanja', details: `Obrisano predavanje: ${lecture?.title || id}` })
      }
    } catch (e) { console.error(e); await fetchLectures() }
  }

  return (
    <LecturesContext.Provider value={{ lectures, isLoading, addLecture, updateLecture, deleteLecture, refreshLectures: fetchLectures, ensureLoaded }}>
      {children}
    </LecturesContext.Provider>
  )
}

export function useLectures() {
  const ctx = useContext(LecturesContext)
  if (!ctx) throw new Error('useLectures must be used within LecturesProvider')
  return ctx
}
