import 'server-only'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { getAppDb } from '@/lib/database'

export const INDEKS_MAX_FILE_BYTES = 25 * 1024 * 1024 // 25 MB
export const INDEKS_EMAIL_ATTACH_MAX_BYTES = 15 * 1024 * 1024 // 15 MB
export const INDEKS_EXTERNAL_URL = 'https://indeks.rodoslovlje.hr/'
export const INDEKS_GUIDE_URL = 'https://indeks.rodoslovlje.hr/guide'

export const INDEKS_BLOCKED_EXTENSIONS = new Set([
  '.exe',
  '.bat',
  '.cmd',
  '.com',
  '.msi',
  '.scr',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.mjs',
  '.cjs',
  '.ps1',
  '.sh',
  '.bash',
  '.dll',
  '.so',
  '.dylib',
  '.php',
  '.phtml',
  '.jar',
  '.hta',
  '.reg',
  '.lnk',
])

export type IndeksSubmissionStatus = 'received' | 'forwarded' | 'imported' | 'archived'

export const INDEKS_STATUS_LABELS: Record<IndeksSubmissionStatus, string> = {
  received: 'Zaprimljeno',
  forwarded: 'Proslijeđeno voditelju',
  imported: 'Uvršteno u indeks',
  archived: 'Arhivirano',
}

export interface IndeksSubmissionRow {
  id: number
  first_name: string
  last_name: string
  email: string
  phone: string
  city: string
  software: string
  note: string
  file_link: string
  original_filename: string
  stored_filename: string
  file_url: string
  file_size: number
  file_mime: string
  file_ext: string
  gdpr_consent: number
  status: IndeksSubmissionStatus
  admin_note: string
  mail_sent: number
  mail_sent_at: string | null
  mail_recipient: string
  mail_attached_file: number
  mail_error: string
  confirmation_sent: number
  submitter_ip_hash: string
  processed_by: string
  created_at: string
  updated_at: string
}

export function getIndeksUploadDir(): string {
  const dir = process.env.UPLOAD_FOLDER || path.join(process.cwd(), 'data', 'uploads')
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true })
  }
  return dir
}

export function sanitizeDisplayFilename(raw: string): string {
  const base = path.basename(String(raw || 'datoteka'))
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
  return base.slice(0, 180) || 'datoteka'
}

export function formatBytesCompact(bytes: number): string {
  const n = Number(bytes || 0)
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

export interface SavedIndeksFile {
  originalFilename: string
  storedFilename: string
  fileUrl: string
  fileSize: number
  fileMime: string
  fileExt: string
  buffer: Buffer
}

export async function saveIndeksUploadedFile(file: File): Promise<SavedIndeksFile> {
  if (file.size <= 0) {
    throw new Error('Odabrana datoteka je prazna.')
  }
  if (file.size > INDEKS_MAX_FILE_BYTES) {
    throw new Error('Datoteka je prevelika. Najveća dopuštena veličina je 25 MB (za veće datoteke upišite poveznicu za preuzimanje).')
  }

  const originalFilename = sanitizeDisplayFilename(file.name)
  const rawExt = path.extname(originalFilename).toLowerCase()
  const safeExt = /^[.][a-z0-9]{1,12}$/.test(rawExt) ? rawExt : ''

  if (safeExt && INDEKS_BLOCKED_EXTENSIONS.has(safeExt)) {
    throw new Error(`Datoteke formata ${safeExt} nisu dopuštene iz sigurnosnih razloga.`)
  }

  const storedFilename = `indeks_${Date.now()}_${crypto.randomBytes(12).toString('hex')}${safeExt}`
  const uploadDir = getIndeksUploadDir()
  const targetPath = path.join(uploadDir, storedFilename)
  const buffer = Buffer.from(await file.arrayBuffer())
  fs.writeFileSync(targetPath, buffer)

  return {
    originalFilename,
    storedFilename,
    fileUrl: `/api/uploads/${storedFilename}`,
    fileSize: buffer.length,
    fileMime: String(file.type || 'application/octet-stream').slice(0, 120),
    fileExt: safeExt,
    buffer,
  }
}

export function readIndeksStoredFileBuffer(storedFilename?: string | null): Buffer | null {
  if (!storedFilename) return null
  const safeName = path.basename(String(storedFilename).trim())
  if (!safeName || !safeName.startsWith('indeks_') || safeName.includes('..')) {
    return null
  }
  const uploadDir = path.resolve(getIndeksUploadDir())
  const fullPath = path.resolve(uploadDir, safeName)
  if (!fullPath.startsWith(uploadDir + path.sep)) return null
  if (!fs.existsSync(fullPath)) return null
  try {
    return fs.readFileSync(fullPath)
  } catch {
    return null
  }
}

export function createIndeksSubmission(input: {
  first_name: string
  last_name: string
  email: string
  phone?: string
  city?: string
  software?: string
  note?: string
  file_link?: string
  original_filename?: string
  stored_filename?: string
  file_url?: string
  file_size?: number
  file_mime?: string
  file_ext?: string
  gdpr_consent: boolean
  submitter_ip_hash?: string
}): IndeksSubmissionRow {
  const db = getAppDb()
  const info = db
    .prepare(
      `INSERT INTO indeks_submissions (
        first_name, last_name, email, phone, city, software, note, file_link,
        original_filename, stored_filename, file_url, file_size, file_mime, file_ext,
        gdpr_consent, status, submitter_ip_hash, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'received', ?, datetime('now'), datetime('now'))`
    )
    .run(
      input.first_name.trim(),
      input.last_name.trim(),
      input.email.trim().toLowerCase(),
      (input.phone || '').trim(),
      (input.city || '').trim(),
      (input.software || '').trim(),
      (input.note || '').trim(),
      (input.file_link || '').trim(),
      input.original_filename || '',
      input.stored_filename || '',
      input.file_url || '',
      Number(input.file_size || 0),
      input.file_mime || '',
      input.file_ext || '',
      input.gdpr_consent ? 1 : 0,
      input.submitter_ip_hash || ''
    )

  return getIndeksSubmissionById(Number(info.lastInsertRowid))!
}

export function getIndeksSubmissionById(id: number): IndeksSubmissionRow | null {
  const db = getAppDb()
  const row = db
    .prepare('SELECT * FROM indeks_submissions WHERE id = ? LIMIT 1')
    .get(id) as IndeksSubmissionRow | undefined
  return row || null
}

export function listIndeksSubmissions(params?: {
  status?: string | null
  search?: string | null
}): IndeksSubmissionRow[] {
  const db = getAppDb()
  const where: string[] = []
  const args: any[] = []

  const status = String(params?.status || '').trim().toLowerCase()
  if (status && status !== 'all' && ['received', 'forwarded', 'imported', 'archived'].includes(status)) {
    where.push('status = ?')
    args.push(status)
  }

  const search = String(params?.search || '').trim().toLowerCase()
  if (search) {
    const like = `%${search}%`
    where.push(
      '(LOWER(first_name) LIKE ? OR LOWER(last_name) LIKE ? OR LOWER(email) LIKE ? OR LOWER(city) LIKE ? OR LOWER(original_filename) LIKE ? OR LOWER(note) LIKE ? OR LOWER(software) LIKE ?)'
    )
    args.push(like, like, like, like, like, like, like)
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  return db
    .prepare(`SELECT * FROM indeks_submissions ${whereSql} ORDER BY created_at DESC, id DESC`)
    .all(...args) as IndeksSubmissionRow[]
}

export function updateIndeksSubmission(
  id: number,
  patch: Partial<{
    status: IndeksSubmissionStatus
    admin_note: string
    mail_sent: number
    mail_sent_at: string | null
    mail_recipient: string
    mail_attached_file: number
    mail_error: string
    confirmation_sent: number
    processed_by: string
  }>
): IndeksSubmissionRow | null {
  const db = getAppDb()
  const sets: string[] = []
  const args: any[] = []

  const allowedKeys: Array<keyof typeof patch> = [
    'status',
    'admin_note',
    'mail_sent',
    'mail_sent_at',
    'mail_recipient',
    'mail_attached_file',
    'mail_error',
    'confirmation_sent',
    'processed_by',
  ]
  for (const key of allowedKeys) {
    if (patch[key] !== undefined) {
      sets.push(`${key} = ?`)
      args.push(patch[key])
    }
  }
  if (sets.length === 0) return getIndeksSubmissionById(id)

  sets.push("updated_at = datetime('now')")
  args.push(id)

  db.prepare(`UPDATE indeks_submissions SET ${sets.join(', ')} WHERE id = ?`).run(...args)
  return getIndeksSubmissionById(id)
}

export interface IndeksStats {
  total: number
  received: number
  forwarded: number
  imported: number
  archived: number
  withFile: number
  totalFileBytes: number
  mailSentCount: number
  lastSubmissionAt: string | null
}

export function getIndeksStats(): IndeksStats {
  try {
    const db = getAppDb()
    const row = db
      .prepare(
        `SELECT
          COUNT(*) as total,
          SUM(CASE WHEN status = 'received' THEN 1 ELSE 0 END) as received,
          SUM(CASE WHEN status = 'forwarded' THEN 1 ELSE 0 END) as forwarded,
          SUM(CASE WHEN status = 'imported' THEN 1 ELSE 0 END) as imported,
          SUM(CASE WHEN status = 'archived' THEN 1 ELSE 0 END) as archived,
          SUM(CASE WHEN stored_filename != '' THEN 1 ELSE 0 END) as withFile,
          COALESCE(SUM(file_size), 0) as totalFileBytes,
          SUM(CASE WHEN mail_sent = 1 THEN 1 ELSE 0 END) as mailSentCount,
          MAX(created_at) as lastSubmissionAt
         FROM indeks_submissions`
      )
      .get() as any
    return {
      total: Number(row?.total || 0),
      received: Number(row?.received || 0),
      forwarded: Number(row?.forwarded || 0),
      imported: Number(row?.imported || 0),
      archived: Number(row?.archived || 0),
      withFile: Number(row?.withFile || 0),
      totalFileBytes: Number(row?.totalFileBytes || 0),
      mailSentCount: Number(row?.mailSentCount || 0),
      lastSubmissionAt: row?.lastSubmissionAt || null,
    }
  } catch {
    return {
      total: 0,
      received: 0,
      forwarded: 0,
      imported: 0,
      archived: 0,
      withFile: 0,
      totalFileBytes: 0,
      mailSentCount: 0,
      lastSubmissionAt: null,
    }
  }
}
