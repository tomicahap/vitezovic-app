import 'server-only'
import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import { getAppDbPath, getMailcrawlDbPath, getCompanyScraperDbPath } from './db-path'
import { inferCityFromLocationOrTitle } from './croatia-cities'

const dbPath = getAppDbPath()
const dbDir = path.dirname(dbPath)

if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true })
}

const DB_SCHEMA_VERSION = 45

const globalForDb = globalThis as unknown as {
  __hrdAppDb?: Database.Database
  __hrdAppDbInitialized?: boolean
}

function applySqlitePragmas(conn: Database.Database) {
  try { conn.pragma('journal_mode = WAL') } catch {}
  try { conn.pragma('foreign_keys = ON') } catch {}
  try { conn.pragma('busy_timeout = 5000') } catch {}
  try { conn.pragma('synchronous = NORMAL') } catch {}
  try { conn.pragma('temp_store = MEMORY') } catch {}
  try { conn.pragma('cache_size = -16000') } catch {}
}

function ensureRestoredMailcrawlSchema(mcDestPath: string) {
  const DatabaseConstructor = require('better-sqlite3')
  const mcDb = new DatabaseConstructor(mcDestPath)
  try {
    mcDb.exec(`
      CREATE TABLE IF NOT EXISTS opt_out_registry (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        email_norm TEXT DEFAULT '',
        domain_norm TEXT DEFAULT '',
        oib TEXT DEFAULT '',
        company_name TEXT DEFAULT '',
        reason TEXT DEFAULT '',
        created_at TEXT DEFAULT (datetime('now', 'localtime'))
      );
      CREATE INDEX IF NOT EXISTS idx_opt_out_email ON opt_out_registry(email_norm);
      CREATE INDEX IF NOT EXISTS idx_opt_out_domain ON opt_out_registry(domain_norm);
    `)
    const leadCols = (mcDb.pragma('table_info(leads)') as any[]).map((c: any) => c.name)
    if (leadCols.length > 0) {
      const addLeadCol = (name: string, ddl: string) => {
        if (!leadCols.includes(name)) {
          mcDb.prepare(`ALTER TABLE leads ADD COLUMN ${name} ${ddl}`).run()
        }
      }
      addLeadCol('name_norm', 'TEXT DEFAULT ""')
      addLeadCol('quality_score', 'INTEGER DEFAULT 0')
      addLeadCol('quality_tier', "TEXT DEFAULT 'B'")
      addLeadCol('is_hrd_member', 'INTEGER DEFAULT 0')
      addLeadCol('campaign_tag', 'TEXT DEFAULT ""')
      mcDb.exec('CREATE INDEX IF NOT EXISTS idx_leads_name_norm ON leads(name_norm)')
      mcDb.exec('CREATE INDEX IF NOT EXISTS idx_leads_quality_tier ON leads(quality_tier)')
    }
    const sentCols = (mcDb.pragma('table_info(sent_registry)') as any[]).map((c: any) => c.name)
    if (sentCols.length > 0) {
      const addSentCol = (name: string, ddl: string) => {
        if (!sentCols.includes(name)) {
          mcDb.prepare(`ALTER TABLE sent_registry ADD COLUMN ${name} ${ddl}`).run()
        }
      }
      addSentCol('sent_at_iso', 'TEXT DEFAULT ""')
      addSentCol('followup_stage', 'INTEGER DEFAULT 0')
      addSentCol('last_sent_at_iso', 'TEXT DEFAULT ""')
      addSentCol('delivery_status', "TEXT DEFAULT 'sent'")
      addSentCol('payment_method', 'TEXT DEFAULT ""')
      addSentCol('receipt_issued', 'INTEGER DEFAULT 0')
      addSentCol('public_ack_consent', 'INTEGER DEFAULT 0')
      addSentCol('campaign_tag', 'TEXT DEFAULT ""')
      addSentCol('followup_subject', 'TEXT DEFAULT ""')
      addSentCol('followup_body', 'TEXT DEFAULT ""')
      addSentCol('followup_ai_note', 'TEXT DEFAULT ""')
      addSentCol('followup_status', 'TEXT DEFAULT ""')
      mcDb.exec('CREATE INDEX IF NOT EXISTS idx_sent_registry_sent_at_iso ON sent_registry(sent_at_iso)')
      mcDb.exec('CREATE INDEX IF NOT EXISTS idx_sent_registry_delivery_status ON sent_registry(delivery_status)')
    }
  } finally {
    try { mcDb.close() } catch {}
  }
}

function ensurePerformanceIndexes(conn: Database.Database) {
  const indexStatements = [
    'CREATE INDEX IF NOT EXISTS idx_activity_logs_timestamp ON activity_logs(timestamp DESC)',
    'CREATE INDEX IF NOT EXISTS idx_activity_logs_user_action_ts ON activity_logs(userId, action, timestamp DESC)',
    'CREATE INDEX IF NOT EXISTS idx_research_inquiries_status_date ON research_inquiries(status, inquiry_date DESC)',
    'CREATE INDEX IF NOT EXISTS idx_research_inquiries_fifo ON research_inquiries(inquiry_date ASC, id ASC)',
    'CREATE INDEX IF NOT EXISTS idx_research_inquiries_gmail_msg ON research_inquiries(gmail_message_id)',
    'CREATE INDEX IF NOT EXISTS idx_research_inquiries_created_at ON research_inquiries(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_members_created_at ON members(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_members_invitation_token ON members(invitation_token)',
    'CREATE INDEX IF NOT EXISTS idx_payments_member_id ON payments(memberId)',
    'CREATE INDEX IF NOT EXISTS idx_payments_created_at ON payments(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_poll_votes_poll_member ON poll_votes(poll_id, member_id)',
    'CREATE INDEX IF NOT EXISTS idx_meetings_created_at ON meetings(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_lectures_created_at ON lectures(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_lectures_status_date_tbd ON lectures(status, date_tbd)',
    'CREATE INDEX IF NOT EXISTS idx_library_books_created_at ON library_books(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_library_books_ai_index ON library_books(in_ai_index, is_digital_only)',
    'CREATE INDEX IF NOT EXISTS idx_library_books_is_digital ON library_books(is_digital)',
    'CREATE INDEX IF NOT EXISTS idx_library_books_local_book_id ON library_books(local_book_id)',
    'CREATE INDEX IF NOT EXISTS idx_library_books_gfs_doc ON library_books(google_file_search_doc_name)',
    'CREATE INDEX IF NOT EXISTS idx_projects_created_at ON projects(created_at)',
    'CREATE INDEX IF NOT EXISTS idx_board_announcements_sent_at ON board_announcements(sent_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_archive_member_contacts_member_id ON archive_member_contacts(member_id)',
    'CREATE INDEX IF NOT EXISTS idx_archive_member_contacts_contacted ON archive_member_contacts(contacted)',
    'CREATE INDEX IF NOT EXISTS idx_inquiry_feedback_inquiry_id ON inquiry_feedback(inquiry_id)',
    'CREATE INDEX IF NOT EXISTS idx_inquiry_feedback_token ON inquiry_feedback(token)',
    'CREATE INDEX IF NOT EXISTS idx_inquiry_feedback_submitted_at ON inquiry_feedback(submitted_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_external_users_email ON external_users(email)',
    'CREATE INDEX IF NOT EXISTS idx_external_users_invitation_token ON external_users(invitation_token)',
    'CREATE INDEX IF NOT EXISTS idx_book_index_usage_created_at ON book_index_search_usage(created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_book_index_usage_user_ref ON book_index_search_usage(user_ref)',
    'CREATE INDEX IF NOT EXISTS idx_members_app_status ON members(membership_application_status)',
    'CREATE INDEX IF NOT EXISTS idx_dl_search_history_created ON digital_library_search_history(created_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_dl_search_history_user ON digital_library_search_history(user_id)',
    'CREATE INDEX IF NOT EXISTS idx_dl_presence_last_seen ON digital_library_presence(last_seen_at DESC)',
    'CREATE INDEX IF NOT EXISTS idx_digital_book_pages_book_id ON digital_book_pages(book_id)',
    'CREATE INDEX IF NOT EXISTS idx_digital_book_pages_book_pdf ON digital_book_pages(book_id, pdf_page)',
  ]
  for (const sql of indexStatements) {
    try { conn.exec(sql) } catch {}
  }
}

// Initialize shared singleton database connection
let db = globalForDb.__hrdAppDb ?? new Database(dbPath)
globalForDb.__hrdAppDb = db
applySqlitePragmas(db)

export function getAppDb() {
  return db
}

export const ProjectsDB = {
  getAll(): any[] {
    return db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all()
  },
  get(id: number): any | undefined {
    return db.prepare('SELECT * FROM projects WHERE id = ?').get(id)
  },
  insert(p: any): number {
    const cols = Object.keys(p)
    const vals = cols.map(c => `:${c}`)
    const res = db.prepare(`
      INSERT INTO projects (${cols.join(', ')})
      VALUES (${vals.join(', ')})
    `).run(p)
    return res.lastInsertRowid as number
  },
  update(id: number, p: any): void {
    const cols = Object.keys(p)
    const sets = cols.map(c => `${c}=:${c}`)
    db.prepare(`
      UPDATE projects SET ${sets.join(', ')}, updated_at=CURRENT_TIMESTAMP
      WHERE id=:id
    `).run({ ...p, id })
  },
  delete(id: number): void {
    db.prepare('DELETE FROM projects WHERE id = ?').run(id)
  }
}

const RESEARCH_INQUIRY_COLS = new Set([
  'requester_name',
  'requester_contact',
  'requester_email',
  'inquiry_date',
  'subject',
  'inquiry_text',
  'assigned_to_id',
  'assigned_to_name',
  'assigned_date',
  'researcher_response',
  'actions_taken',
  'collected_documents',
  'research_result',
  'status',
  'priority',
  'project_id',
  'project_name',
  'external_link',
  'attachments',
  'email_logs',
  'source_messages',
  'gmail_message_id',
  'gmail_thread_id',
  'notes',
  'created_by',
])

export const ResearchInquiriesDB = {
  getAll(status?: string, projectId?: string): any[] {
    let sql = 'SELECT * FROM research_inquiries WHERE 1=1'
    const params: any[] = []
    if (status && status !== 'all') {
      if (status === 'unassigned') {
        sql += " AND (status = 'unassigned' OR status = 'pending')"
      } else {
        sql += ' AND status = ?'
        params.push(status)
      }
    }
    if (projectId) {
      sql += ' AND project_id = ?'
      params.push(projectId)
    }
    sql += ' ORDER BY inquiry_date ASC, id ASC'
    return db.prepare(sql).all(...params)
  },
  get(id: number): any | undefined {
    return db.prepare('SELECT * FROM research_inquiries WHERE id = ?').get(id)
  },
  getByGmailMessageId(gmailMessageId: string): any | undefined {
    if (!gmailMessageId) return undefined
    const direct = db
      .prepare('SELECT * FROM research_inquiries WHERE gmail_message_id = ? LIMIT 1')
      .get(gmailMessageId)
    if (direct) return direct
    try {
      const candidates = db
        .prepare("SELECT * FROM research_inquiries WHERE source_messages IS NOT NULL AND source_messages LIKE ?")
        .all(`%${gmailMessageId}%`) as any[]
      for (const row of candidates) {
        try {
          const parsed = typeof row.source_messages === 'string'
            ? JSON.parse(row.source_messages)
            : row.source_messages
          if (
            Array.isArray(parsed) &&
            parsed.some((m: any) => m && String(m.gmail_message_id || '') === gmailMessageId)
          ) {
            return row
          }
        } catch {}
      }
    } catch {}
    return undefined
  },
  getByGmailMessageIds(
    ids: string[]
  ): Record<
    string,
    {
      id: number
      status: string
      subject: string
      assigned_to_name?: string | null
      isSupplement?: boolean
      sourceCount?: number
    }
  > {
    if (!ids || ids.length === 0) return {}
    const map: Record<string, any> = {}
    const idSet = new Set(ids.filter(Boolean))
    try {
      const placeholders = ids.map(() => '?').join(',')
      const rows = db
        .prepare(
          `SELECT id, status, subject, assigned_to_name, gmail_message_id, source_messages
           FROM research_inquiries
           WHERE gmail_message_id IN (${placeholders})`
        )
        .all(...ids) as any[]
      for (const r of rows) {
        if (r.gmail_message_id) {
          let sourceCount = 1
          try {
            const parsed =
              typeof r.source_messages === 'string'
                ? JSON.parse(r.source_messages)
                : r.source_messages
            if (Array.isArray(parsed) && parsed.length > 0) {
              sourceCount = parsed.length
            }
          } catch {}
          map[r.gmail_message_id] = {
            id: r.id,
            status: r.status,
            subject: r.subject,
            assigned_to_name: r.assigned_to_name || null,
            isSupplement: false,
            sourceCount,
          }
        }
      }

      const groupedRows = db
        .prepare(
          `SELECT id, status, subject, assigned_to_name, gmail_message_id, source_messages
           FROM research_inquiries
           WHERE source_messages IS NOT NULL AND source_messages != '' AND source_messages != '[]'`
        )
        .all() as any[]
      for (const r of groupedRows) {
        try {
          const parsed =
            typeof r.source_messages === 'string'
              ? JSON.parse(r.source_messages)
              : r.source_messages
          if (!Array.isArray(parsed) || parsed.length === 0) continue
          const sourceCount = parsed.length
          for (const m of parsed) {
            const msgId = String(m?.gmail_message_id || '').trim()
            if (!msgId || !idSet.has(msgId)) continue
            if (!map[msgId]) {
              map[msgId] = {
                id: r.id,
                status: r.status,
                subject: r.subject,
                assigned_to_name: r.assigned_to_name || null,
                isSupplement: String(r.gmail_message_id || '') !== msgId,
                sourceCount,
              }
            } else {
              map[msgId].sourceCount = Math.max(Number(map[msgId].sourceCount || 1), sourceCount)
            }
          }
        } catch {}
      }
      return map
    } catch {
      return map
    }
  },
  insert(item: any): number {
    const clean: Record<string, any> = {}
    for (const [k, v] of Object.entries(item || {})) {
      if (RESEARCH_INQUIRY_COLS.has(k) && v !== undefined) {
        clean[k] = v
      }
    }
    const cols = Object.keys(clean)
    const vals = cols.map(c => `:${c}`)
    const res = db.prepare(`
      INSERT INTO research_inquiries (${cols.join(', ')})
      VALUES (${vals.join(', ')})
    `).run(clean)
    return res.lastInsertRowid as number
  },
  update(id: number, item: any): void {
    const clean: Record<string, any> = {}
    for (const [k, v] of Object.entries(item || {})) {
      if (RESEARCH_INQUIRY_COLS.has(k) && v !== undefined) {
        clean[k] = v
      }
    }
    const cols = Object.keys(clean)
    if (cols.length === 0) return
    const sets = cols.map(c => `${c}=:${c}`)
    db.prepare(`
      UPDATE research_inquiries SET ${sets.join(', ')}, updated_at=CURRENT_TIMESTAMP
      WHERE id=:id
    `).run({ ...clean, id })
  },
  delete(id: number): void {
    db.prepare('DELETE FROM research_inquiries WHERE id = ?').run(id)
  },
  getAssignedStatsForMember(memberId: number, memberName?: string | null): { totalCount: number; activeCount: number } {
    try {
      const normalizedName = String(memberName || '').trim().toLowerCase()
      const row = db
        .prepare(
          `SELECT
             COUNT(*) as totalCount,
             SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) as activeCount
           FROM research_inquiries
           WHERE assigned_to_id = ?
              OR ((assigned_to_id IS NULL OR assigned_to_id = 0) AND ? != '' AND lower(trim(COALESCE(assigned_to_name, ''))) = ?)`
        )
        .get(memberId, normalizedName, normalizedName) as any
      return {
        totalCount: Number(row?.totalCount || 0),
        activeCount: Number(row?.activeCount || 0),
      }
    } catch {
      return { totalCount: 0, activeCount: 0 }
    }
  }
}

export const InquiryFeedbackDB = {
  getById(id: number): any | null {
    try {
      return db.prepare('SELECT * FROM inquiry_feedback WHERE id = ? LIMIT 1').get(id) || null
    } catch {
      return null
    }
  },
  getByInquiryId(inquiryId: number): any | null {
    try {
      return db.prepare('SELECT * FROM inquiry_feedback WHERE inquiry_id = ? LIMIT 1').get(inquiryId) || null
    } catch {
      return null
    }
  },
  getByInquiryIds(ids: number[]): Record<number, any> {
    if (!ids || ids.length === 0) return {}
    try {
      const cleanIds = ids.filter((id) => Number.isFinite(id) && id > 0)
      if (cleanIds.length === 0) return {}
      const placeholders = cleanIds.map(() => '?').join(',')
      const rows = db
        .prepare(`SELECT * FROM inquiry_feedback WHERE inquiry_id IN (${placeholders})`)
        .all(...cleanIds) as any[]
      const map: Record<number, any> = {}
      for (const row of rows) {
        if (row && row.inquiry_id) {
          map[Number(row.inquiry_id)] = row
        }
      }
      return map
    } catch {
      return {}
    }
  },
  getByToken(token: string): any | null {
    try {
      if (!token || !String(token).trim()) return null
      return db.prepare('SELECT * FROM inquiry_feedback WHERE token = ? LIMIT 1').get(String(token).trim()) || null
    } catch {
      return null
    }
  },
  getAllWithInquiries(): any[] {
    try {
      return db
        .prepare(
          `SELECT
             f.*,
             i.subject AS inquiry_subject,
             i.requester_name AS inquiry_requester_name,
             i.requester_email AS inquiry_requester_email,
             i.assigned_to_name AS inquiry_researcher_name,
             i.inquiry_date AS inquiry_date,
             i.status AS inquiry_status
           FROM inquiry_feedback f
           INNER JOIN research_inquiries i ON i.id = f.inquiry_id
           ORDER BY COALESCE(f.submitted_at, f.sent_at, f.created_at) DESC`
        )
        .all() as any[]
    } catch {
      return []
    }
  },
  upsertSentSurvey(params: {
    inquiryId: number
    token: string
    sentAt: string
    sentById: string
    sentByName: string
    recipientName: string
    recipientEmail: string
  }): any {
    const existing = this.getByInquiryId(params.inquiryId)
    if (existing && existing.submitted_at && String(existing.submitted_at).trim() !== '') {
      throw new Error('Korisnik je već predao ocjenu zadovoljstva za ovaj predmet.')
    }
    if (existing) {
      db.prepare(
        `UPDATE inquiry_feedback
         SET token = :token,
             sent_at = :sentAt,
             sent_by_id = :sentById,
             sent_by_name = :sentByName,
             recipient_name = :recipientName,
             recipient_email = :recipientEmail,
             opened_at = NULL,
             updated_at = CURRENT_TIMESTAMP
         WHERE inquiry_id = :inquiryId`
      ).run(params)
    } else {
      db.prepare(
        `INSERT INTO inquiry_feedback (
           inquiry_id, token, sent_at, sent_by_id, sent_by_name, recipient_name, recipient_email
         ) VALUES (
           :inquiryId, :token, :sentAt, :sentById, :sentByName, :recipientName, :recipientEmail
         )`
      ).run(params)
    }
    return this.getByInquiryId(params.inquiryId)
  },
  markOpened(id: number, openedAt: string): void {
    try {
      db.prepare(
        `UPDATE inquiry_feedback
         SET opened_at = COALESCE(NULLIF(opened_at, ''), :openedAt),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = :id`
      ).run({ id, openedAt })
    } catch {}
  },
  submitFeedback(params: {
    id: number
    submittedAt: string
    ratingOverall: number
    ratingClarity: number
    ratingCommunication: number
    ratingTimeliness: number
    ratingRecommendation: number
    averageRating: number
    financialSupport: string
    comment: string
  }): any {
    db.prepare(
      `UPDATE inquiry_feedback
       SET token = NULL,
           submitted_at = :submittedAt,
           rating_overall = :ratingOverall,
           rating_clarity = :ratingClarity,
           rating_communication = :ratingCommunication,
           rating_timeliness = :ratingTimeliness,
           rating_recommendation = :ratingRecommendation,
           average_rating = :averageRating,
           financial_support = :financialSupport,
           comment = :comment,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = :id`
    ).run(params)
    return db.prepare('SELECT * FROM inquiry_feedback WHERE id = ? LIMIT 1').get(params.id) || null
  },
  markPaymentInfoSent(id: number, sentAt: string, sentTo: string): void {
    try {
      db.prepare(
        `UPDATE inquiry_feedback
         SET payment_info_sent_at = :sentAt,
             payment_info_sent_to = :sentTo,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = :id`
      ).run({ id, sentAt, sentTo })
    } catch {}
  },
}

const EXTERNAL_USER_UPDATABLE_COLS = new Set([
  'name',
  'email',
  'phone',
  'organization',
  'notes',
  'password',
  'is_temp_password',
  'is_active',
  'access_rights',
  'invitation_sent',
  'invitation_sent_at',
  'invitation_token',
  'invitation_token_expires_at',
  'last_login_at',
])

export function sanitizeExternalUser(row: any): any {
  if (!row) return null
  const { password, invitation_token, invitation_token_expires_at, ...rest } = row
  let parsedRights: Record<string, any> = {}
  if (row.access_rights) {
    try {
      parsedRights =
        typeof row.access_rights === 'string'
          ? JSON.parse(row.access_rights)
          : row.access_rights
    } catch {
      parsedRights = {}
    }
  }
  return {
    ...rest,
    id: Number(row.id),
    isExternal: true,
    is_active: row.is_active === 1 || row.is_active === true,
    isActive: row.is_active === 1 || row.is_active === true,
    isTempPassword: row.is_temp_password === 1 || row.is_temp_password === true,
    invitationSent: row.invitation_sent === 1 || row.invitation_sent === true,
    invitationSentAt: row.invitation_sent_at || null,
    lastLoginAt: row.last_login_at || null,
    hasPassword: Boolean(password && String(password).trim() !== ''),
    accessRights: parsedRights,
    access_rights: parsedRights,
  }
}

export const ExternalUsersDB = {
  getAll(): any[] {
    try {
      const rows = db.prepare('SELECT * FROM external_users ORDER BY name COLLATE NOCASE ASC').all() as any[]
      return rows.map(sanitizeExternalUser)
    } catch {
      return []
    }
  },
  getActiveForResearchPicker(): Array<{
    id: number
    name: string
    email: string
    phone: string
    organization: string
    isExternal: true
  }> {
    try {
      const rows = db
        .prepare(
          'SELECT id, name, email, phone, organization FROM external_users WHERE is_active = 1 ORDER BY name COLLATE NOCASE ASC'
        )
        .all() as any[]
      return rows.map((r) => ({
        id: Number(r.id),
        name: r.name,
        email: r.email,
        phone: r.phone || '',
        organization: r.organization || '',
        isExternal: true as const,
      }))
    } catch {
      return []
    }
  },
  getById(id: number): any | null {
    const raw = this.getRawById(id)
    return raw ? sanitizeExternalUser(raw) : null
  },
  getRawById(id: number): any | null {
    try {
      return db.prepare('SELECT * FROM external_users WHERE id = ? LIMIT 1').get(id) || null
    } catch {
      return null
    }
  },
  getRawByEmail(email: string): any | null {
    try {
      const norm = String(email || '').trim().toLowerCase()
      if (!norm) return null
      return (
        db.prepare('SELECT * FROM external_users WHERE lower(trim(email)) = ? LIMIT 1').get(norm) ||
        null
      )
    } catch {
      return null
    }
  },
  getRawByInvitationToken(token: string): any | null {
    try {
      const clean = String(token || '').trim()
      if (!clean) return null
      return (
        db.prepare('SELECT * FROM external_users WHERE invitation_token = ? LIMIT 1').get(clean) ||
        null
      )
    } catch {
      return null
    }
  },
  create(data: {
    name: string
    email: string
    phone?: string
    organization?: string
    notes?: string
    passwordHash: string
    accessRights?: Record<string, any>
    isActive?: boolean
    createdBy?: string
  }): any {
    const cleanEmail = String(data.email || '').trim()
    const emailLower = cleanEmail.toLowerCase()
    const cleanName = String(data.name || '').trim()
    if (!cleanName || !cleanEmail) {
      throw new Error('Ime i prezime te e-mail adresa su obavezni.')
    }

    const existingMember = db
      .prepare('SELECT id, name FROM members WHERE lower(trim(email)) = ? LIMIT 1')
      .get(emailLower) as any
    if (existingMember) {
      throw new Error(
        `Osoba s ovom e-mail adresom već postoji na popisu članova (${existingMember.name}) — prava joj dodijelite na kartici Članovi Društva.`
      )
    }

    const existingExternal = this.getRawByEmail(emailLower)
    if (existingExternal) {
      throw new Error(
        `Vanjski suradnik s e-mail adresom "${cleanEmail}" već postoji (${existingExternal.name}).`
      )
    }

    const maxRow = db
      .prepare('SELECT COALESCE(MAX(id), 100000) AS maxId FROM external_users')
      .get() as any
    const nextId = Math.max(100001, Number(maxRow?.maxId || 100000) + 1)

    const rightsJson = JSON.stringify(data.accessRights || {})
    db.prepare(
      `INSERT INTO external_users (
        id, name, email, phone, organization, notes, password,
        is_temp_password, is_active, access_rights, created_by
      ) VALUES (
        :id, :name, :email, :phone, :organization, :notes, :password,
        1, :isActive, :accessRights, :createdBy
      )`
    ).run({
      id: nextId,
      name: cleanName,
      email: cleanEmail,
      phone: String(data.phone || '').trim(),
      organization: String(data.organization || '').trim(),
      notes: String(data.notes || '').trim(),
      password: data.passwordHash,
      isActive: data.isActive === false ? 0 : 1,
      accessRights: rightsJson,
      createdBy: data.createdBy || 'Administrator',
    })

    return this.getById(nextId)
  },
  update(id: number, data: Record<string, any>): any {
    const existing = this.getRawById(id)
    if (!existing) {
      throw new Error('Vanjski suradnik nije pronađen.')
    }

    const clean: Record<string, any> = {}
    for (const [k, v] of Object.entries(data || {})) {
      if (EXTERNAL_USER_UPDATABLE_COLS.has(k) && v !== undefined) {
        clean[k] = v
      }
    }

    if (clean.email !== undefined) {
      const nextEmail = String(clean.email || '').trim()
      const nextLower = nextEmail.toLowerCase()
      if (!nextEmail) throw new Error('E-mail adresa je obavezna.')
      const conflictMember = db
        .prepare('SELECT id, name FROM members WHERE lower(trim(email)) = ? LIMIT 1')
        .get(nextLower) as any
      if (conflictMember) {
        throw new Error(
          `E-mail adresa "${nextEmail}" pripada članu Društva (${conflictMember.name}).`
        )
      }
      const conflictExt = db
        .prepare('SELECT id FROM external_users WHERE lower(trim(email)) = ? AND id != ? LIMIT 1')
        .get(nextLower, id) as any
      if (conflictExt) {
        throw new Error(`Drugi vanjski suradnik već koristi e-mail adresu "${nextEmail}".`)
      }
      clean.email = nextEmail
    }

    if (clean.access_rights !== undefined && typeof clean.access_rights !== 'string') {
      clean.access_rights = JSON.stringify(clean.access_rights || {})
    }

    const cols = Object.keys(clean)
    if (cols.length > 0) {
      const sets = cols.map((c) => `${c} = :${c}`)
      db.prepare(
        `UPDATE external_users SET ${sets.join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = :id`
      ).run({ ...clean, id })
    }
    return this.getById(id)
  },
  delete(id: number): void {
    db.prepare('DELETE FROM external_users WHERE id = ?').run(id)
  },
}

applySqlitePragmas(db)

// Create base tables if missing (fast no-op once created)
if (!globalForDb.__hrdAppDbInitialized) {
db.exec(`
  CREATE TABLE IF NOT EXISTS members (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    phone TEXT,
    birthDate TEXT,
    address TEXT,
    membershipNumber TEXT,
    registryNumber TEXT,
    joinDate TEXT,
    functions TEXT, -- JSON string array
    note TEXT,
    invitationSent INTEGER DEFAULT 0,
    is_temp_password INTEGER DEFAULT 0,
    access_rights TEXT, -- JSON
    role TEXT DEFAULT 'member',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    userId TEXT NOT NULL,
    userName TEXT NOT NULL,
    userRole TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT,
    userAgent TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    adminName TEXT,
    logoUrl TEXT,
    overdueAfterDays INTEGER DEFAULT 365,
    inactiveAfterDays INTEGER DEFAULT 730,
    requirePaymentToBeActive INTEGER DEFAULT 0,
    maintenanceMode INTEGER DEFAULT 0,
    adminInactivityEnabled INTEGER DEFAULT 0,
    adminInactivityDays INTEGER DEFAULT 30,
    lastAdminLoginAt TEXT,
    adminInactivityAlertSentAt TEXT,
    availableFunctions TEXT, -- JSON string
    googleDriveUrl TEXT,
    meetingTypes TEXT,    -- JSON string array
    meetingLocations TEXT, -- JSON string array
    adminBackupEmail TEXT,
    adminBackupPassword TEXT,
    vaultNotes TEXT,
    smtpHost TEXT,
    smtpPort INTEGER,
    smtpUser TEXT,
    smtpPass TEXT,
    smtpSecure INTEGER DEFAULT 1,
    smtpFrom TEXT,
    googleDriveOnlyDownload INTEGER DEFAULT 0,
    dropboxAppKey TEXT,
    dropboxAppSecret TEXT,
    dropboxRefreshToken TEXT,
    dropboxFolderPath TEXT,
    lastBackupTimestamp TEXT,
    lastBackupStatus TEXT,
    backupIntervalDays INTEGER DEFAULT 7,
    meetingNotificationSubject TEXT,
    meetingNotificationBody TEXT,
    meetingSummarySubject TEXT,
    meetingSummaryBody TEXT,
    lectureNotificationSubject TEXT,
    lectureNotificationBody TEXT,
    lectureSummarySubject TEXT,
    lectureSummaryBody TEXT,
    gmailMailbox TEXT,
    googleServiceAccountJson TEXT,
    googleDriveFolderId TEXT,
    googleDriveResearchFolderId TEXT,
    googleDriveEventsFolderId TEXT,
    paymentEmailSubject TEXT DEFAULT 'Obavijest o članarini',
    paymentEmailBody TEXT,
    paymentSlipUrl TEXT,
    paymentQrUrl TEXT,
    paymentEmailSignature TEXT,
    projectContributorTemplates TEXT,
    digital_library_stats TEXT
  );

  CREATE TABLE IF NOT EXISTS meetings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'general',
    date TEXT NOT NULL,
    start_time TEXT,
    end_time TEXT,
    location TEXT,
    minutes TEXT,
    attendee_ids TEXT, -- JSON
    external_attendees TEXT, -- JSON
    agenda TEXT,       -- JSON
    attachments TEXT,  -- JSON
    status TEXT DEFAULT 'scheduled',
    next_meeting_date TEXT,
    next_meeting_time TEXT,
    next_meeting_location TEXT,
    next_meeting_agenda TEXT, -- JSON
    youtube_url TEXT,
    drive_folder_id TEXT,
    drive_folder_url TEXT,
    created_by TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS attendance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meeting_id INTEGER NOT NULL,
    member_id INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'present', -- present, absent, excused
    FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    meeting_id INTEGER, -- Nullable
    title TEXT NOT NULL,
    description TEXT,
    options TEXT NOT NULL, -- JSON array of options
    target_member_ids TEXT, -- JSON
    status TEXT DEFAULT 'active', -- active, archived
    created_by TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS vote_results (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    vote_id INTEGER NOT NULL,
    member_id INTEGER NOT NULL,
    option_index INTEGER NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (vote_id) REFERENCES votes (id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
    UNIQUE(vote_id, member_id)
  );

  CREATE TABLE IF NOT EXISTS vault (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    username TEXT,
    password TEXT,
    url TEXT,
    category TEXT,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    memberId INTEGER NOT NULL,
    date TEXT NOT NULL,
    amount REAL NOT NULL,
    note TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (memberId) REFERENCES members (id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    address TEXT,
    email TEXT,
    phone TEXT,
    workplace TEXT,
    category TEXT,
    notes TEXT,
    website TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS useful_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    description TEXT,
    category TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS library_books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      broj INTEGER,
      autor TEXT,
      naslov TEXT NOT NULL,
      podnaslov TEXT,
      izdavac TEXT,
      mjesto TEXT,
      godina TEXT,
      isbn TEXT,
      uvez TEXT,
      stranice INTEGER,
      jezik TEXT DEFAULT 'Hrvatski',
      signatura TEXT,
      polica TEXT,
      napomena TEXT,
      cover_url TEXT,
      ai_enriched_fields TEXT,
      ai_enriched_at TEXT,
      ai_enriched_source TEXT,
      source_url TEXT,
      attachments TEXT, -- JSON
      loan_member_id INTEGER,
      loan_member_name TEXT,
      loan_date TEXT,
      loan_return_date TEXT,
      loan_notes TEXT,
      rights_contacted INTEGER DEFAULT 0,
      rights_contact_date TEXT,
      rights_responded INTEGER DEFAULT 0,
      rights_response_date TEXT,
      rights_consent INTEGER DEFAULT 0,
      rights_attachment TEXT,
      is_scanned INTEGER DEFAULT 0,
      is_digitized INTEGER DEFAULT 0,
      is_digital INTEGER DEFAULT 0,
      is_digital_only INTEGER DEFAULT 0,
      in_ai_index INTEGER DEFAULT 0,
      ai_book_code TEXT DEFAULT '',
      local_book_id TEXT,
      google_file_search_doc_name TEXT,
      digital_page_count INTEGER,
      udk TEXT,
      digital_metadata TEXT,
      missing_from_collection INTEGER DEFAULT 0,
      missing_location_note TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS library_journals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      broj INTEGER,
      naslov TEXT NOT NULL,
      svesci TEXT,
      podrucje TEXT,
      izdavac TEXT,
      issn TEXT,
      napomena TEXT,
      cover_url TEXT,
      ai_enriched_fields TEXT,
      ai_enriched_at TEXT,
      ai_enriched_source TEXT,
      source_url TEXT,
      attachments TEXT, -- JSON
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    status TEXT DEFAULT 'active',
    priority TEXT DEFAULT 'medium',
    progress INTEGER DEFAULT 0,
    start_date TEXT,
    end_date TEXT,
    lead_member_id INTEGER,
    lead_member_name TEXT,
    member_ids TEXT, -- JSON
    goals TEXT,      -- JSON
    attachments TEXT, -- JSON
    records TEXT,     -- JSON
    notes TEXT,
    created_by TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS external_libraries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    k_kod TEXT,
    naziv TEXT NOT NULL,
    postanski_broj TEXT,
    mjesto TEXT,
    adresa TEXT,
    email_sluzbeni TEXT,
    email_direktni TEXT,
    telefon TEXT,
    odgovorna_osoba TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS library_contact_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    library_id INTEGER NOT NULL,
    contact_date TEXT NOT NULL,
    contact_person_id INTEGER, -- CMS member id
    contact_person_name TEXT,  -- Name of person who contacted
    library_contact_person TEXT,
    notes TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (library_id) REFERENCES external_libraries (id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS research_inquiries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    requester_name TEXT NOT NULL,
    requester_contact TEXT,
    requester_email TEXT,
    inquiry_date TEXT NOT NULL,
    subject TEXT NOT NULL,
    inquiry_text TEXT NOT NULL,
    assigned_to_id INTEGER,
    assigned_to_name TEXT,
    assigned_date TEXT,
    researcher_response TEXT,
    actions_taken TEXT,
    collected_documents TEXT,
    research_result TEXT,
    status TEXT DEFAULT 'unassigned',
    priority TEXT DEFAULT 'normal',
    external_link TEXT,
    attachments TEXT,
    email_logs TEXT,
    source_messages TEXT,
    gmail_message_id TEXT,
    gmail_thread_id TEXT,
    drive_folder_id TEXT,
    drive_folder_url TEXT,
    notes TEXT,
    created_by TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS meeting_participants (
    meeting_id INTEGER NOT NULL,
    member_id INTEGER NOT NULL,
    status TEXT DEFAULT 'present',
    PRIMARY KEY (meeting_id, member_id),
    FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS polls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT,
    options TEXT NOT NULL,
    target_member_ids TEXT,
    status TEXT DEFAULT 'active',
    created_by TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS poll_votes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    poll_id INTEGER NOT NULL,
    member_id INTEGER NOT NULL,
    option_index INTEGER NOT NULL,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS google_drive_assets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_id TEXT,
    name TEXT,
    mime_type TEXT,
    web_view_link TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS mail_senders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id TEXT NOT NULL,
    thread_id TEXT,
    user_id TEXT,
    user_name TEXT NOT NULL,
    user_role TEXT,
    user_color TEXT,
    action_type TEXT DEFAULT 'send',
    recipient TEXT,
    subject TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_mail_senders_msg ON mail_senders(message_id);
  CREATE INDEX IF NOT EXISTS idx_mail_senders_thread ON mail_senders(thread_id);

  CREATE TABLE IF NOT EXISTS mail_reads (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    message_id TEXT NOT NULL,
    thread_id TEXT,
    user_id TEXT,
    user_name TEXT NOT NULL,
    user_role TEXT,
    read_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(message_id, user_name)
  );

  CREATE INDEX IF NOT EXISTS idx_mail_reads_msg ON mail_reads(message_id);
  CREATE INDEX IF NOT EXISTS idx_mail_reads_thread ON mail_reads(thread_id);

  CREATE TABLE IF NOT EXISTS user_login_tracking (
    user_id TEXT PRIMARY KEY,
    current_login_at TEXT,
    previous_login_at TEXT,
    last_acknowledged_at TEXT,
    updated_at TEXT
  );

  CREATE TABLE IF NOT EXISTS trash_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL,
    entity_table TEXT NOT NULL,
    original_id TEXT NOT NULL,
    parent_id TEXT,
    title TEXT NOT NULL,
    subtitle TEXT,
    data_json TEXT NOT NULL,
    related_json TEXT,
    deleted_by_id TEXT,
    deleted_by_name TEXT NOT NULL,
    deleted_by_role TEXT,
    deleted_by_email TEXT,
    deleted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    status TEXT DEFAULT 'trashed',
    restored_at DATETIME,
    restored_by_id TEXT,
    restored_by_name TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_trash_items_status ON trash_items(status);
  CREATE INDEX IF NOT EXISTS idx_trash_items_entity_type ON trash_items(entity_type);
  CREATE INDEX IF NOT EXISTS idx_trash_items_deleted_at ON trash_items(deleted_at);

  CREATE TABLE IF NOT EXISTS board_announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    sender_id TEXT,
    sender_name TEXT NOT NULL,
    sender_role TEXT,
    sender_email TEXT,
    recipients_json TEXT NOT NULL DEFAULT '[]',
    attachments TEXT NOT NULL DEFAULT '[]',
    sent_count INTEGER NOT NULL DEFAULT 0,
    failed_count INTEGER NOT NULL DEFAULT 0,
    total_recipients INTEGER NOT NULL DEFAULT 0,
    synced_board_notice INTEGER NOT NULL DEFAULT 0,
    sent_at TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_board_announcements_sent_at ON board_announcements(sent_at DESC);

  CREATE TABLE IF NOT EXISTS archive_member_contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id INTEGER UNIQUE NOT NULL,
    contacted INTEGER NOT NULL DEFAULT 0,
    contacted_at TEXT DEFAULT '',
    contact_result TEXT DEFAULT '',
    note TEXT DEFAULT '',
    updated_by_id TEXT DEFAULT '',
    updated_by_name TEXT DEFAULT '',
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_archive_member_contacts_member_id ON archive_member_contacts(member_id);
  CREATE INDEX IF NOT EXISTS idx_archive_member_contacts_contacted ON archive_member_contacts(contacted);

  CREATE TABLE IF NOT EXISTS ai_cache (
    cache_key TEXT PRIMARY KEY,
    namespace TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    model TEXT DEFAULT '',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_ai_cache_namespace ON ai_cache(namespace);

  CREATE TABLE IF NOT EXISTS book_index_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER NOT NULL DEFAULT 1,
    api_url TEXT NOT NULL DEFAULT '',
    service_token TEXT NOT NULL DEFAULT '',
    admin_token TEXT NOT NULL DEFAULT '',
    default_mode TEXT NOT NULL DEFAULT 'auto',
    default_min_similarity INTEGER NOT NULL DEFAULT 60,
    daily_user_query_limit INTEGER NOT NULL DEFAULT 0,
    daily_token_warning_threshold INTEGER NOT NULL DEFAULT 0,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS book_index_search_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT DEFAULT '',
    user_ref TEXT DEFAULT '',
    query_text TEXT NOT NULL DEFAULT '',
    search_mode TEXT NOT NULL DEFAULT 'auto',
    min_similarity INTEGER NOT NULL DEFAULT 60,
    results_count INTEGER NOT NULL DEFAULT 0,
    filtered_out_count INTEGER NOT NULL DEFAULT 0,
    model_used TEXT DEFAULT '',
    took_ms INTEGER NOT NULL DEFAULT 0,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    total_tokens INTEGER NOT NULL DEFAULT 0,
    is_estimated INTEGER NOT NULL DEFAULT 1,
    estimated_cost_usd REAL DEFAULT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_book_index_usage_created_at ON book_index_search_usage(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_book_index_usage_user_ref ON book_index_search_usage(user_ref);

  -- Initialize default settings
  INSERT OR IGNORE INTO settings (id, overdueAfterDays, inactiveAfterDays) 
  VALUES (1, 365, 730);
`)

// Ensure optional runtime tables always exist
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS user_login_tracking (
      user_id TEXT PRIMARY KEY,
      current_login_at TEXT,
      previous_login_at TEXT,
      last_acknowledged_at TEXT,
      updated_at TEXT
    );
    CREATE TABLE IF NOT EXISTS lectures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'lecture',
      date TEXT NOT NULL,
      start_time TEXT,
      end_time TEXT,
      location TEXT,
      description TEXT,
      host TEXT,
      hosts TEXT,
      attendee_ids TEXT,
      external_attendees TEXT,
      attachments TEXT,
      status TEXT DEFAULT 'scheduled',
      date_tbd INTEGER DEFAULT 0,
      planned_month TEXT,
      youtube_url TEXT,
      drive_folder_id TEXT,
      drive_folder_url TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS board_announcements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      sender_id TEXT,
      sender_name TEXT NOT NULL,
      sender_role TEXT,
      sender_email TEXT,
      recipients_json TEXT NOT NULL DEFAULT '[]',
      attachments TEXT NOT NULL DEFAULT '[]',
      sent_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      total_recipients INTEGER NOT NULL DEFAULT 0,
      synced_board_notice INTEGER NOT NULL DEFAULT 0,
      sent_at TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_board_announcements_sent_at ON board_announcements(sent_at DESC);

    CREATE TABLE IF NOT EXISTS archive_member_contacts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER UNIQUE NOT NULL,
      contacted INTEGER NOT NULL DEFAULT 0,
      contacted_at TEXT DEFAULT '',
      contact_result TEXT DEFAULT '',
      note TEXT DEFAULT '',
      updated_by_id TEXT DEFAULT '',
      updated_by_name TEXT DEFAULT '',
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_archive_member_contacts_member_id ON archive_member_contacts(member_id);
    CREATE INDEX IF NOT EXISTS idx_archive_member_contacts_contacted ON archive_member_contacts(contacted);

    CREATE TABLE IF NOT EXISTS inquiry_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inquiry_id INTEGER NOT NULL UNIQUE,
      token TEXT,
      sent_at TEXT,
      sent_by_id TEXT,
      sent_by_name TEXT,
      recipient_name TEXT,
      recipient_email TEXT,
      opened_at TEXT,
      submitted_at TEXT,
      rating_overall INTEGER,
      rating_clarity INTEGER,
      rating_communication INTEGER,
      rating_timeliness INTEGER,
      rating_recommendation INTEGER,
      average_rating REAL,
      financial_support TEXT,
      comment TEXT,
      payment_info_sent_at TEXT,
      payment_info_sent_to TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (inquiry_id) REFERENCES research_inquiries (id) ON DELETE CASCADE
    );
    CREATE INDEX IF NOT EXISTS idx_inquiry_feedback_inquiry_id ON inquiry_feedback(inquiry_id);
    CREATE INDEX IF NOT EXISTS idx_inquiry_feedback_token ON inquiry_feedback(token);
    CREATE INDEX IF NOT EXISTS idx_inquiry_feedback_submitted_at ON inquiry_feedback(submitted_at DESC);

    CREATE TABLE IF NOT EXISTS external_users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT DEFAULT '',
      organization TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      password TEXT NOT NULL,
      is_temp_password INTEGER DEFAULT 1,
      is_active INTEGER DEFAULT 1,
      access_rights TEXT DEFAULT '{}',
      invitation_sent INTEGER DEFAULT 0,
      invitation_sent_at TEXT,
      invitation_token TEXT,
      invitation_token_expires_at TEXT,
      last_login_at TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_external_users_email ON external_users(email);
    CREATE INDEX IF NOT EXISTS idx_external_users_invitation_token ON external_users(invitation_token);
    CREATE TABLE IF NOT EXISTS ai_cache (
      cache_key TEXT PRIMARY KEY,
      namespace TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      model TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ai_cache_namespace ON ai_cache(namespace);
    CREATE TABLE IF NOT EXISTS book_index_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      api_url TEXT NOT NULL DEFAULT '',
      service_token TEXT NOT NULL DEFAULT '',
      admin_token TEXT NOT NULL DEFAULT '',
      default_mode TEXT NOT NULL DEFAULT 'auto',
      default_min_similarity INTEGER NOT NULL DEFAULT 60,
      daily_user_query_limit INTEGER NOT NULL DEFAULT 0,
      daily_token_warning_threshold INTEGER NOT NULL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS book_index_search_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT DEFAULT '',
      user_ref TEXT DEFAULT '',
      query_text TEXT NOT NULL DEFAULT '',
      search_mode TEXT NOT NULL DEFAULT 'auto',
      min_similarity INTEGER NOT NULL DEFAULT 60,
      results_count INTEGER NOT NULL DEFAULT 0,
      filtered_out_count INTEGER NOT NULL DEFAULT 0,
      model_used TEXT DEFAULT '',
      took_ms INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      is_estimated INTEGER NOT NULL DEFAULT 1,
      estimated_cost_usd REAL DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_book_index_usage_created_at ON book_index_search_usage(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_book_index_usage_user_ref ON book_index_search_usage(user_ref);
    CREATE TABLE IF NOT EXISTS digital_library_search_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_email TEXT,
      user_role TEXT DEFAULT 'member',
      query TEXT NOT NULL,
      google_doc_name TEXT,
      filtered_book_title TEXT,
      sources_count INTEGER DEFAULT 0,
      took_ms INTEGER DEFAULT 0,
      model_used TEXT,
      answer_preview TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS digital_library_presence (
      session_key TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_email TEXT,
      user_role TEXT DEFAULT 'member',
      status TEXT DEFAULT 'browsing',
      current_query TEXT,
      last_query TEXT,
      connected_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS digital_book_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL,
      pdf_page INTEGER NOT NULL,
      printed_page_label TEXT DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (book_id) REFERENCES library_books(id) ON DELETE CASCADE,
      UNIQUE(book_id, pdf_page)
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS digital_book_pages_fts USING fts5(
      content,
      printed_page_label,
      content='digital_book_pages',
      content_rowid='id',
      tokenize='unicode61 remove_diacritics 2'
    );
    CREATE TRIGGER IF NOT EXISTS digital_book_pages_ai AFTER INSERT ON digital_book_pages BEGIN
      INSERT INTO digital_book_pages_fts(rowid, content, printed_page_label)
      VALUES (new.id, new.content, new.printed_page_label);
    END;
    CREATE TRIGGER IF NOT EXISTS digital_book_pages_ad AFTER DELETE ON digital_book_pages BEGIN
      INSERT INTO digital_book_pages_fts(digital_book_pages_fts, rowid, content, printed_page_label)
      VALUES ('delete', old.id, old.content, old.printed_page_label);
    END;
    CREATE TRIGGER IF NOT EXISTS digital_book_pages_au AFTER UPDATE ON digital_book_pages BEGIN
      INSERT INTO digital_book_pages_fts(digital_book_pages_fts, rowid, content, printed_page_label)
      VALUES ('delete', old.id, old.content, old.printed_page_label);
      INSERT INTO digital_book_pages_fts(rowid, content, printed_page_label)
      VALUES (new.id, new.content, new.printed_page_label);
    END;
  `);
} catch (e) {}

const currentUserVersion = Number(db.pragma('user_version', { simple: true }) || 0)
if (currentUserVersion < DB_SCHEMA_VERSION) {
try { db.exec('ALTER TABLE settings ADD COLUMN adminName TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN adminPassword TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN adminPersonalNotes TEXT DEFAULT ""') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN adminPersonalTodos TEXT DEFAULT "[]"') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN boardNotice TEXT DEFAULT ""') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN boardNoticeAuthor TEXT DEFAULT ""') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN boardNoticeDate TEXT DEFAULT ""') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN attendee_ids TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN external_attendees TEXT DEFAULT "[]"') } catch (e) {}
try { db.exec('ALTER TABLE lectures ADD COLUMN external_attendees TEXT DEFAULT "[]"') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN agenda TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN attachments TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN status TEXT DEFAULT "scheduled"') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN next_meeting_date TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN next_meeting_time TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN next_meeting_location TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN next_meeting_agenda TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN created_by TEXT') } catch (e) {}

try { db.exec('ALTER TABLE library_books ADD COLUMN attachments TEXT') } catch (e) {}
try { db.exec('ALTER TABLE library_journals ADD COLUMN attachments TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN invitationSent INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN overdueAfterDays INTEGER DEFAULT 365') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN inactiveAfterDays INTEGER DEFAULT 730') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN requirePaymentToBeActive INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN maintenanceMode INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN adminInactivityEnabled INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN adminInactivityDays INTEGER DEFAULT 30') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN lastAdminLoginAt TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN adminInactivityAlertSentAt TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN password TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN personal_notes TEXT DEFAULT ""') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN personal_todos TEXT DEFAULT "[]"') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN googleDriveUrl TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN googleServiceAccountJson TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN googleDriveFolderId TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN googleDriveResearchFolderId TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN googleDriveEventsFolderId TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN drive_folder_id TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN drive_folder_url TEXT') } catch (e) {}
try { db.exec('ALTER TABLE lectures ADD COLUMN drive_folder_id TEXT') } catch (e) {}
try { db.exec('ALTER TABLE lectures ADD COLUMN drive_folder_url TEXT') } catch (e) {}
try { db.exec('ALTER TABLE lectures ADD COLUMN date_tbd INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE lectures ADD COLUMN planned_month TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN googleDriveOnlyDownload INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN dropboxAppKey TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN dropboxAppSecret TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN dropboxRefreshToken TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN dropboxFolderPath TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN lastBackupTimestamp TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN lastBackupStatus TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN backupIntervalDays INTEGER DEFAULT 7') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN status_clana TEXT DEFAULT "AKTIVAN"') } catch(e) {}
try { db.exec('ALTER TABLE members ADD COLUMN datum_zadnje_uplate TEXT') } catch(e) {}
try { db.exec('ALTER TABLE votes ADD COLUMN target_member_ids TEXT') } catch(e) {}
try { db.exec('ALTER TABLE votes ADD COLUMN created_by TEXT') } catch(e) {}
try {
  // Fix NOT NULL constraint on meeting_id if it exists
  const info = db.prepare('PRAGMA table_info(votes)').all();
  const meetingIdCol = info.find((c: any) => c.name === 'meeting_id') as any;
  if (meetingIdCol && meetingIdCol.notnull === 1) {
    db.exec(`
      CREATE TABLE votes_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        meeting_id INTEGER, -- Now nullable
        title TEXT NOT NULL,
        description TEXT,
        options TEXT NOT NULL,
        target_member_ids TEXT,
        status TEXT DEFAULT 'active',
        created_by TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (meeting_id) REFERENCES meetings (id) ON DELETE SET NULL
      );
      INSERT INTO votes_new (id, meeting_id, title, description, options, status, created_at, target_member_ids, created_by)
      SELECT id, meeting_id, title, description, options, status, created_at, target_member_ids, created_by FROM votes;
      DROP TABLE votes;
      ALTER TABLE votes_new RENAME TO votes;
    `);
  }
} catch (e) {
  console.error('Migration error on votes table:', e);
}

// Migration for vote_results: rename option to option_index if needed
try {
  const info = db.prepare('PRAGMA table_info(vote_results)').all();
  if (info.some((c: any) => c.name === 'option')) {
    db.exec(`
      CREATE TABLE vote_results_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        vote_id INTEGER NOT NULL,
        member_id INTEGER NOT NULL,
        option_index INTEGER NOT NULL,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (vote_id) REFERENCES votes (id) ON DELETE CASCADE,
        FOREIGN KEY (member_id) REFERENCES members (id) ON DELETE CASCADE,
        UNIQUE(vote_id, member_id)
      );
      INSERT INTO vote_results_new (id, vote_id, member_id, option_index, timestamp)
      SELECT id, vote_id, member_id, CAST(option AS INTEGER), timestamp FROM vote_results;
      DROP TABLE vote_results;
      ALTER TABLE vote_results_new RENAME TO vote_results;
    `);
  }
} catch (e) {
  console.error('Migration error on vote_results table:', e);
}
try { db.exec('ALTER TABLE members ADD COLUMN is_temp_password INTEGER DEFAULT 0') } catch(e) {}
try { db.exec('ALTER TABLE members ADD COLUMN access_rights TEXT') } catch(e) {}

// Lectures table
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS lectures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'lecture',
      date TEXT NOT NULL,
      start_time TEXT,
      end_time TEXT,
      location TEXT,
      description TEXT,
      host TEXT,
      hosts TEXT, -- JSON
      attendee_ids TEXT, -- JSON
      external_attendees TEXT, -- JSON
      attachments TEXT,  -- JSON
      status TEXT DEFAULT 'scheduled',
      date_tbd INTEGER DEFAULT 0,
      planned_month TEXT,
      youtube_url TEXT,
      drive_folder_id TEXT,
      drive_folder_url TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `)
} catch (e) {}
try { db.exec('ALTER TABLE lectures ADD COLUMN youtube_url TEXT') } catch (e) {}
try { db.exec('ALTER TABLE lectures ADD COLUMN hosts TEXT') } catch (e) {}
try { db.exec('ALTER TABLE lectures ADD COLUMN city TEXT') } catch (e) {}
try {
  const existingLectures = db.prepare("SELECT id, title, location, city FROM lectures WHERE city IS NULL OR city = ''").all() as any[]
  const updateCityStmt = db.prepare("UPDATE lectures SET city = ? WHERE id = ?")
  for (const row of existingLectures) {
    const inferred = inferCityFromLocationOrTitle(row.location, row.title)
    if (inferred) updateCityStmt.run(inferred, row.id)
  }
} catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN youtube_url TEXT') } catch (e) {}

// Migration to add 'Online (Meet)' to default meeting locations if not present
try {
  const row = db.prepare('SELECT meetingLocations FROM settings WHERE id = 1').get() as any;
  if (row && row.meetingLocations) {
    const locs = JSON.parse(row.meetingLocations);
    if (Array.isArray(locs) && !locs.includes('Online (Meet)')) {
      locs.push('Online (Meet)');
      db.prepare('UPDATE settings SET meetingLocations = ? WHERE id = 1').run(JSON.stringify(locs));
    }
  }
} catch (e) {
  console.error('Migration error on meetingLocations:', e);
}

// Migration to add email template fields
try { db.prepare('ALTER TABLE settings ADD COLUMN invitationEmailSubject TEXT').run(); } catch(e) {}
try { db.prepare('ALTER TABLE settings ADD COLUMN invitationEmailBody TEXT').run(); } catch(e) {}
try { db.prepare('ALTER TABLE settings ADD COLUMN pollEmailSubject TEXT').run(); } catch(e) {}
try { db.prepare('ALTER TABLE settings ADD COLUMN pollEmailBody TEXT').run(); } catch(e) {}
try { db.prepare('ALTER TABLE settings ADD COLUMN meetingNotificationSubject TEXT').run(); } catch(e) {}
try { db.prepare('ALTER TABLE settings ADD COLUMN meetingNotificationBody TEXT').run(); } catch(e) {}
try { db.prepare('ALTER TABLE settings ADD COLUMN meetingSummarySubject TEXT').run(); } catch(e) {}
try { db.prepare('ALTER TABLE settings ADD COLUMN meetingSummaryBody TEXT').run(); } catch(e) {}
try { db.prepare('ALTER TABLE settings ADD COLUMN lectureNotificationSubject TEXT').run(); } catch(e) {}
try { db.prepare('ALTER TABLE settings ADD COLUMN lectureNotificationBody TEXT').run(); } catch(e) {}
try { db.prepare('ALTER TABLE settings ADD COLUMN lectureSummarySubject TEXT').run(); } catch(e) {}
try { db.prepare('ALTER TABLE settings ADD COLUMN lectureSummaryBody TEXT').run(); } catch(e) {}
try { db.exec('ALTER TABLE research_inquiries ADD COLUMN project_id TEXT') } catch (e) {}
try { db.exec('ALTER TABLE research_inquiries ADD COLUMN project_name TEXT') } catch (e) {}
try { db.exec('ALTER TABLE research_inquiries ADD COLUMN requester_email TEXT') } catch (e) {}
try { db.exec('ALTER TABLE research_inquiries ADD COLUMN email_logs TEXT') } catch (e) {}
try { db.exec('ALTER TABLE research_inquiries ADD COLUMN gmail_message_id TEXT') } catch (e) {}
try { db.exec('ALTER TABLE research_inquiries ADD COLUMN gmail_thread_id TEXT') } catch (e) {}
try { db.exec('ALTER TABLE research_inquiries ADD COLUMN source_messages TEXT') } catch (e) {}
try { db.exec('ALTER TABLE research_inquiries ADD COLUMN drive_folder_id TEXT') } catch (e) {}
try { db.exec('ALTER TABLE research_inquiries ADD COLUMN drive_folder_url TEXT') } catch (e) {}
try {
  // Normalize existing pending or unassigned active inquiries to 'unassigned'
  db.exec(`
    UPDATE research_inquiries
    SET status = 'unassigned'
    WHERE status = 'pending'
       OR (status = 'active' AND (assigned_to_id IS NULL OR assigned_to_id = 0) AND (assigned_to_name IS NULL OR TRIM(assigned_to_name) = ''))
  `)
  // Extract email from requester_contact if requester_email is empty
  const rowsWithoutEmail = db.prepare("SELECT id, requester_contact FROM research_inquiries WHERE (requester_email IS NULL OR requester_email = '') AND requester_contact IS NOT NULL AND requester_contact != ''").all() as any[]
  const updateEmailStmt = db.prepare("UPDATE research_inquiries SET requester_email = ? WHERE id = ?")
  for (const r of rowsWithoutEmail) {
    const m = String(r.requester_contact).match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/)
    if (m) {
      updateEmailStmt.run(m[0].toLowerCase(), r.id)
    }
  }
} catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN last_login_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN previous_login_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN last_summary_acknowledged_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN invitation_sent_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN invitation_token TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN invitation_token_expires_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN last_payment_reminder_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN payment_reminder_count INTEGER DEFAULT 0') } catch (e) {}
try { db.exec("ALTER TABLE members ADD COLUMN payment_reminder_history TEXT DEFAULT '[]'") } catch (e) {}
try {
  db.exec(`
    UPDATE members
    SET payment_reminder_count = 1
    WHERE last_payment_reminder_at IS NOT NULL
      AND TRIM(last_payment_reminder_at) != ''
      AND COALESCE(payment_reminder_count, 0) = 0
  `)
} catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN last_birthday_email_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN last_missing_data_email_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN data_form_token TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN data_form_viewed_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN data_form_submitted_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN data_form_updated_fields TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN data_form_single_use INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN data_form_session_nonce TEXT') } catch (e) {}
try {
  db.exec(`
    UPDATE members
    SET data_form_token = NULL,
        data_form_session_nonce = NULL,
        data_form_single_use = 0
    WHERE data_form_submitted_at IS NOT NULL
      AND TRIM(data_form_submitted_at) != ''
      AND (data_form_token IS NOT NULL OR data_form_session_nonce IS NOT NULL OR COALESCE(data_form_single_use, 0) != 0)
  `)
} catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN maiden_name TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN oib TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN birth_place TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN birth_country TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN landline_phone TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN occupation TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN work_experience TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN hobbies_skills TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN foreign_languages TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN do_not_contact INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN do_not_contact_date TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN do_not_contact_note TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN statute_accepted INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN statute_accepted_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN membership_application_status TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN membership_approved_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE members ADD COLUMN membership_approved_by TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN birthdayEmailSubject TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN birthdayEmailBody TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN missingDataEmailSubject TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN missingDataEmailBody TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN secondPaymentEmailSubject TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN secondPaymentEmailBody TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN paymentReminderCooldownDays INTEGER DEFAULT 21') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN chairperson TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN minute_taker TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN notification_sent_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE meetings ADD COLUMN notification_recipients TEXT') } catch (e) {}
try { db.exec('ALTER TABLE lectures ADD COLUMN notification_sent_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE lectures ADD COLUMN notification_recipients TEXT') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN is_scanned INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN is_digitized INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN is_digital INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN is_digital_only INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN in_ai_index INTEGER DEFAULT 0') } catch (e) {}
try { db.exec("ALTER TABLE library_books ADD COLUMN ai_book_code TEXT DEFAULT ''") } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN local_book_id TEXT') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN google_file_search_doc_name TEXT') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN digital_page_count INTEGER') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN udk TEXT') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN digital_metadata TEXT') } catch (e) {}
try { db.exec('UPDATE library_books SET is_digital = 1 WHERE COALESCE(is_digital_only, 0) = 1 AND COALESCE(is_digital, 0) = 0') } catch (e) {}
try { db.exec('ALTER TABLE book_index_settings ADD COLUMN daily_user_query_limit INTEGER NOT NULL DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE book_index_settings ADD COLUMN daily_token_warning_threshold INTEGER NOT NULL DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN cover_url TEXT') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN ai_enriched_fields TEXT') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN ai_enriched_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN ai_enriched_source TEXT') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN missing_from_collection INTEGER DEFAULT 0') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN missing_location_note TEXT') } catch (e) {}
try { db.exec('ALTER TABLE library_books ADD COLUMN source_url TEXT') } catch (e) {}
try { db.exec('ALTER TABLE projects ADD COLUMN contributors TEXT') } catch (e) {}
try { db.exec('ALTER TABLE projects ADD COLUMN contributor_template_id TEXT') } catch (e) {}
try { db.exec("ALTER TABLE board_announcements ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]'") } catch (e) {}
try { db.exec('ALTER TABLE inquiry_feedback ADD COLUMN payment_info_sent_at TEXT') } catch (e) {}
try { db.exec('ALTER TABLE inquiry_feedback ADD COLUMN payment_info_sent_to TEXT') } catch (e) {}
try { db.exec('ALTER TABLE settings ADD COLUMN digital_library_stats TEXT') } catch (e) {}
try {
  const baselineStats = JSON.stringify({
    totalSourcePages: 29910,
    totalOcrPages: 29304,
    source: 'scanner_baseline',
    updatedAt: new Date().toISOString(),
  })
  db.prepare(
    `UPDATE settings SET digital_library_stats = ? WHERE id = 1 AND (digital_library_stats IS NULL OR TRIM(digital_library_stats) = '')`
  ).run(baselineStats)
} catch (e) {}
try {
  db.exec(`
    CREATE TABLE IF NOT EXISTS inquiry_feedback (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inquiry_id INTEGER NOT NULL UNIQUE,
      token TEXT,
      sent_at TEXT,
      sent_by_id TEXT,
      sent_by_name TEXT,
      recipient_name TEXT,
      recipient_email TEXT,
      opened_at TEXT,
      submitted_at TEXT,
      rating_overall INTEGER,
      rating_clarity INTEGER,
      rating_communication INTEGER,
      rating_timeliness INTEGER,
      rating_recommendation INTEGER,
      average_rating REAL,
      financial_support TEXT,
      comment TEXT,
      payment_info_sent_at TEXT,
      payment_info_sent_to TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (inquiry_id) REFERENCES research_inquiries (id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS external_users (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      phone TEXT DEFAULT '',
      organization TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      password TEXT NOT NULL,
      is_temp_password INTEGER DEFAULT 1,
      is_active INTEGER DEFAULT 1,
      access_rights TEXT DEFAULT '{}',
      invitation_sent INTEGER DEFAULT 0,
      invitation_sent_at TEXT,
      invitation_token TEXT,
      invitation_token_expires_at TEXT,
      last_login_at TEXT,
      created_by TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_external_users_email ON external_users(email);
    CREATE INDEX IF NOT EXISTS idx_external_users_invitation_token ON external_users(invitation_token);
    CREATE TABLE IF NOT EXISTS ai_cache (
      cache_key TEXT PRIMARY KEY,
      namespace TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      model TEXT DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ai_cache_namespace ON ai_cache(namespace);
    CREATE TABLE IF NOT EXISTS book_index_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      enabled INTEGER NOT NULL DEFAULT 1,
      api_url TEXT NOT NULL DEFAULT '',
      service_token TEXT NOT NULL DEFAULT '',
      admin_token TEXT NOT NULL DEFAULT '',
      default_mode TEXT NOT NULL DEFAULT 'auto',
      default_min_similarity INTEGER NOT NULL DEFAULT 60,
      daily_user_query_limit INTEGER NOT NULL DEFAULT 0,
      daily_token_warning_threshold INTEGER NOT NULL DEFAULT 0,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS book_index_search_usage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT DEFAULT '',
      user_ref TEXT DEFAULT '',
      query_text TEXT NOT NULL DEFAULT '',
      search_mode TEXT NOT NULL DEFAULT 'auto',
      min_similarity INTEGER NOT NULL DEFAULT 60,
      results_count INTEGER NOT NULL DEFAULT 0,
      filtered_out_count INTEGER NOT NULL DEFAULT 0,
      model_used TEXT DEFAULT '',
      took_ms INTEGER NOT NULL DEFAULT 0,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      is_estimated INTEGER NOT NULL DEFAULT 1,
      estimated_cost_usd REAL DEFAULT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_book_index_usage_created_at ON book_index_search_usage(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_book_index_usage_user_ref ON book_index_search_usage(user_ref);
    CREATE TABLE IF NOT EXISTS digital_library_search_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_email TEXT,
      user_role TEXT DEFAULT 'member',
      query TEXT NOT NULL,
      google_doc_name TEXT,
      filtered_book_title TEXT,
      sources_count INTEGER DEFAULT 0,
      took_ms INTEGER DEFAULT 0,
      model_used TEXT,
      answer_preview TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS digital_library_presence (
      session_key TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_email TEXT,
      user_role TEXT DEFAULT 'member',
      status TEXT DEFAULT 'browsing',
      current_query TEXT,
      last_query TEXT,
      connected_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS digital_book_pages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      book_id INTEGER NOT NULL,
      pdf_page INTEGER NOT NULL,
      printed_page_label TEXT DEFAULT '',
      content TEXT NOT NULL DEFAULT '',
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (book_id) REFERENCES library_books(id) ON DELETE CASCADE,
      UNIQUE(book_id, pdf_page)
    );
    CREATE VIRTUAL TABLE IF NOT EXISTS digital_book_pages_fts USING fts5(
      content,
      printed_page_label,
      content='digital_book_pages',
      content_rowid='id',
      tokenize='unicode61 remove_diacritics 2'
    );
    CREATE TRIGGER IF NOT EXISTS digital_book_pages_ai AFTER INSERT ON digital_book_pages BEGIN
      INSERT INTO digital_book_pages_fts(rowid, content, printed_page_label)
      VALUES (new.id, new.content, new.printed_page_label);
    END;
    CREATE TRIGGER IF NOT EXISTS digital_book_pages_ad AFTER DELETE ON digital_book_pages BEGIN
      INSERT INTO digital_book_pages_fts(digital_book_pages_fts, rowid, content, printed_page_label)
      VALUES ('delete', old.id, old.content, old.printed_page_label);
    END;
    CREATE TRIGGER IF NOT EXISTS digital_book_pages_au AFTER UPDATE ON digital_book_pages BEGIN
      INSERT INTO digital_book_pages_fts(digital_book_pages_fts, rowid, content, printed_page_label)
      VALUES ('delete', old.id, old.content, old.printed_page_label);
      INSERT INTO digital_book_pages_fts(rowid, content, printed_page_label)
      VALUES (new.id, new.content, new.printed_page_label);
    END;
  `)
} catch (e) {}
try { db.pragma(`user_version = ${DB_SCHEMA_VERSION}`) } catch (e) {}
} // end currentUserVersion < DB_SCHEMA_VERSION

ensurePerformanceIndexes(db)

// Automatska inicijalizacija popisa vanjskih knjižnica i ustanova ako je tablica prazna
try {
  const hasAnyLib = db.prepare('SELECT 1 FROM external_libraries LIMIT 1').get()
  if (!hasAnyLib) {
    const seedPath = path.join(process.cwd(), 'lib', 'seed-libraries.json')
    if (fs.existsSync(seedPath)) {
      const seedLibraries = JSON.parse(fs.readFileSync(seedPath, 'utf8'))
      if (Array.isArray(seedLibraries) && seedLibraries.length > 0) {
        const insertStmt = db.prepare(`
          INSERT INTO external_libraries (id, k_kod, naziv, postanski_broj, mjesto, adresa, email_sluzbeni, email_direktni, telefon, odgovorna_osoba)
          VALUES (@id, @k_kod, @naziv, @postanski_broj, @mjesto, @adresa, @email_sluzbeni, @email_direktni, @telefon, @odgovorna_osoba)
        `)
        const seedTx = db.transaction((list: any[]) => {
          for (const item of list) {
            insertStmt.run({
              id: item.id,
              k_kod: item.k_kod || null,
              naziv: item.naziv,
              postanski_broj: item.postanski_broj || null,
              mjesto: item.mjesto || null,
              adresa: item.adresa || null,
              email_sluzbeni: item.email_sluzbeni || null,
              email_direktni: item.email_direktni || null,
              telefon: item.telefon || null,
              odgovorna_osoba: item.odgovorna_osoba || null,
            })
          }
        })
        seedTx(seedLibraries)
        console.log(`[Database] Uspješno inicijalizirano ${seedLibraries.length} vanjskih knjižnica i ustanova.`)
      }
    }
  }
} catch (e) {
  console.error('[Database Seed Error]', e)
}
globalForDb.__hrdAppDbInitialized = true
} // end !globalForDb.__hrdAppDbInitialized

export interface Member {
  id: number; name: string; email: string; phone: string | null; birthDate: string | null;
  address: string | null; membershipNumber: string | null; registryNumber: string | null;
  joinDate: string | null; functions: any[]; note: string | null; invitationSent: boolean;
  is_temp_password: boolean; accessRights?: any; access_rights?: string | null;
  role: string; password?: string | null; personal_notes?: string; personal_todos?: string;
  status_clana?: string; datum_zadnje_uplate?: string; membershipStatus?: string;
  paymentStatus?: string; payments?: any[];
}

export function serializeMember(m: any): any {
  return { ...m, functions: JSON.stringify(m.functions || []), personal_todos: JSON.stringify(m.personal_todos || []), invitationSent: m.invitationSent ? 1 : 0 }
}
export function deserializeMember(m: any): any {
  if (!m) return m
  let funcs = m.functions
  if (typeof funcs === 'string') {
    try {
      funcs = JSON.parse(funcs)
      if (typeof funcs === 'string') funcs = JSON.parse(funcs)
    } catch {}
  }
  return { ...m, functions: Array.isArray(funcs) ? funcs : [], personal_todos: typeof m.personal_todos === 'string' ? JSON.parse(m.personal_todos) : (m.personal_todos || []), invitationSent: m.invitationSent === 1 }
}

export class DatabaseService {
  // Members (Administrator je uvijek isključen iz evidencije članova)
  static getAllMembers(): Member[] {
    return db
      .prepare(
        `SELECT * FROM members 
         WHERE LOWER(TRIM(COALESCE(role, ''))) != 'admin'
           AND LOWER(TRIM(COALESCE(email, ''))) != 'admin'
           AND LOWER(TRIM(COALESCE(name, ''))) NOT IN ('administrator', 'rezervni administrator')
         ORDER BY name ASC`
      )
      .all()
      .map(this.mapMember)
  }
  static getMemberNames(): {id: number, name: string}[] {
    return db
      .prepare(
        `SELECT id, name FROM members 
         WHERE LOWER(TRIM(COALESCE(role, ''))) != 'admin'
           AND LOWER(TRIM(COALESCE(email, ''))) != 'admin'
           AND LOWER(TRIM(COALESCE(name, ''))) NOT IN ('administrator', 'rezervni administrator')
         ORDER BY name ASC`
      )
      .all() as {id: number, name: string}[]
  }
  static getMemberById(id: number): Member | undefined { const row = db.prepare('SELECT * FROM members WHERE id = ?').get(id); return row ? this.mapMember(row) : undefined }
  static createMember(m: any): number { return db.prepare('INSERT INTO members (name, email, phone, birthDate, address, membershipNumber, registryNumber, joinDate, note) VALUES (?,?,?,?,?,?,?,?,?)').run(m.name, m.email, m.phone, m.birthDate, m.address, m.membershipNumber, m.registryNumber, m.joinDate, m.note).lastInsertRowid as number }
  static insertMember(m: any): number { return this.createMember(m) }
  static getMember(id: number): Member | undefined { return this.getMemberById(id) }
  static updateMember(id: number, m: any): void {
    const cur = this.getMemberById(id); if (!cur) return
    const rawAccess = m.accessRights !== undefined ? m.accessRights : m.access_rights;
    const accessStr = rawAccess !== undefined ? (typeof rawAccess === 'string' ? rawAccess : JSON.stringify(rawAccess)) : (cur.access_rights || cur.accessRights || null);
    try {
      db.prepare('UPDATE members SET accessRights=? WHERE id=?').run(accessStr, id);
    } catch {}
    db.prepare('UPDATE members SET name=?,email=?,phone=?,birthDate=?,address=?,membershipNumber=?,registryNumber=?,joinDate=?,functions=?,note=?,invitationSent=?,is_temp_password=?,access_rights=?,role=?,password=?,personal_notes=?,personal_todos=?,status_clana=?,datum_zadnje_uplate=? WHERE id=?').run(m.name??cur.name,m.email??cur.email,m.phone===undefined?cur.phone:m.phone,m.birthDate===undefined?cur.birthDate:m.birthDate,m.address===undefined?cur.address:m.address,m.membershipNumber===undefined?cur.membershipNumber:m.membershipNumber,m.registryNumber===undefined?cur.registryNumber:m.registryNumber,m.joinDate===undefined?cur.joinDate:m.joinDate,m.functions?JSON.stringify(m.functions):JSON.stringify(cur.functions),m.note===undefined?cur.note:m.note,m.invitationSent!==undefined?(m.invitationSent?1:0):cur.invitationSent?1:0,m.is_temp_password!==undefined?(m.is_temp_password?1:0):cur.is_temp_password?1:0,accessStr,m.role??cur.role,m.password===undefined?cur.password:m.password,m.personal_notes===undefined?cur.personal_notes:m.personal_notes,m.personal_todos===undefined?cur.personal_todos:m.personal_todos,m.status_clana===undefined?cur.status_clana:m.status_clana,m.datum_zadnje_uplate===undefined?cur.datum_zadnje_uplate:m.datum_zadnje_uplate,id)
  }
  static deleteMember(id: number): void { db.prepare('DELETE FROM members WHERE id = ?').run(id) }
  private static mapMember(row: any): Member {
    const s = db.prepare('SELECT overdueAfterDays, inactiveAfterDays FROM settings WHERE id = 1').get() as any
    const p = db.prepare('SELECT * FROM payments WHERE memberId = ? ORDER BY date DESC').all(row.id) as any[]
    const last = p.length ? new Date(p[0].date) : null; const now = new Date()
    let ms = 'active', ps = 'none'
    if (last) { const d = Math.ceil(Math.abs(now.getTime()-last.getTime())/(1000*3600*24)); if (d>(s?.inactiveAfterDays??730)) ms='inactive'; if (d>(s?.overdueAfterDays??365)) ps='overdue'; else ps='paid' }
    let parsedFunctions: any[] = []
    if (row.functions) {
      try {
        let f = typeof row.functions === 'string' ? JSON.parse(row.functions) : row.functions
        if (typeof f === 'string') f = JSON.parse(f)
        if (Array.isArray(f)) parsedFunctions = f
      } catch {}
    }
    const rawAccess = (row.accessRights && row.accessRights !== '{}') ? row.accessRights : (row.access_rights || row.accessRights);
    let parsedAccessRights = null;
    if (rawAccess) {
      try {
        parsedAccessRights = typeof rawAccess === 'string' ? JSON.parse(rawAccess) : rawAccess;
      } catch {}
    }
    return { ...row, invitationSent: row.invitationSent === 1, functions: parsedFunctions, accessRights: parsedAccessRights, membershipStatus: ms, paymentStatus: ps, payments: p }
  }

  // Payments
  static addPayment(mId: number, p: any): number { const rs = db.prepare('INSERT INTO payments (memberId, date, amount, note) VALUES (?,?,?,?)').run(mId, p.date, p.amount, p.note); db.prepare('UPDATE members SET datum_zadnje_uplate=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run(p.date, mId); return rs.lastInsertRowid as number }
  
  // Settings
  static getSettings(): any { return db.prepare('SELECT * FROM settings WHERE id = 1').get() }
  static updateSettings(s: any): void { const cols = Object.keys(s); const sets = cols.map(c => `${c}=:${c}`); db.prepare(`UPDATE settings SET ${sets.join(',')} WHERE id=1`).run(s) }
  
  // Lectures
  static getAllLectures(): any[] { return db.prepare('SELECT * FROM lectures ORDER BY date DESC').all() }
  static getLecture(id: number): any { return db.prepare('SELECT * FROM lectures WHERE id = ?').get(id) }
  static insertLecture(l: any): number { 
    const clean: any = {}
    for (const [k, v] of Object.entries(l)) {
      if (v !== undefined) clean[k] = v
    }
    if (clean.hosts && typeof clean.hosts !== 'string') clean.hosts = JSON.stringify(clean.hosts)
    if (clean.external_attendees && typeof clean.external_attendees !== 'string') clean.external_attendees = JSON.stringify(clean.external_attendees)
    const cols = Object.keys(clean); const vals = cols.map(c => `:${c}`); return db.prepare(`INSERT INTO lectures (${cols.join(',')}) VALUES (${vals.join(',')})`).run(clean).lastInsertRowid as number 
  }
  static updateLecture(id: number, l: any): void { 
    const clean: any = {}
    for (const [k, v] of Object.entries(l)) {
      if (v !== undefined) clean[k] = v
    }
    if (clean.hosts && typeof clean.hosts !== 'string') clean.hosts = JSON.stringify(clean.hosts)
    if (clean.external_attendees && typeof clean.external_attendees !== 'string') clean.external_attendees = JSON.stringify(clean.external_attendees)
    const cols = Object.keys(clean)
    if (cols.length === 0) return
    const sets = cols.map(c => `${c}=:${c}`)
    db.prepare(`UPDATE lectures SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=:id`).run({ ...clean, id }) 
  }
  static deleteLecture(id: number): void { db.prepare('DELETE FROM lectures WHERE id = ?').run(id) }

  // Logs
  static getLogs(limit: number = 1000): any[] { return db.prepare('SELECT * FROM activity_logs ORDER BY timestamp DESC LIMIT ?').all(limit) }
  static insertLog(l: any): number { const { id, ...dataToInsert } = l; const cols = Object.keys(dataToInsert); const vals = cols.map(c => `:${c}`); return db.prepare(`INSERT INTO activity_logs (${cols.join(',')}) VALUES (${vals.join(',')})`).run(dataToInsert).lastInsertRowid as number }

  // Board announcements history (Obavijesti tijelima društva)
  static ensureBoardAnnouncementsTable(): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS board_announcements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        sender_id TEXT,
        sender_name TEXT NOT NULL,
        sender_role TEXT,
        sender_email TEXT,
        recipients_json TEXT NOT NULL DEFAULT '[]',
        attachments TEXT NOT NULL DEFAULT '[]',
        sent_count INTEGER NOT NULL DEFAULT 0,
        failed_count INTEGER NOT NULL DEFAULT 0,
        total_recipients INTEGER NOT NULL DEFAULT 0,
        synced_board_notice INTEGER NOT NULL DEFAULT 0,
        sent_at TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_board_announcements_sent_at ON board_announcements(sent_at DESC);
    `)
    try { db.exec("ALTER TABLE board_announcements ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]'") } catch {}
  }

  static insertBoardAnnouncement(record: {
    subject: string
    message: string
    senderId?: string
    senderName: string
    senderRole?: string
    senderEmail?: string
    recipientsJson: string
    attachmentsJson?: string
    sentCount: number
    failedCount: number
    totalRecipients: number
    syncedBoardNotice?: boolean
    sentAt: string
  }): number {
    DatabaseService.ensureBoardAnnouncementsTable()
    const res = db
      .prepare(`
        INSERT INTO board_announcements (
          subject, message, sender_id, sender_name, sender_role, sender_email,
          recipients_json, attachments, sent_count, failed_count, total_recipients,
          synced_board_notice, sent_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        record.subject,
        record.message,
        record.senderId || '',
        record.senderName,
        record.senderRole || '',
        record.senderEmail || '',
        record.recipientsJson,
        record.attachmentsJson || '[]',
        record.sentCount,
        record.failedCount,
        record.totalRecipients,
        record.syncedBoardNotice ? 1 : 0,
        record.sentAt
      )
    return res.lastInsertRowid as number
  }

  static getBoardAnnouncements(limit: number = 200): any[] {
    DatabaseService.ensureBoardAnnouncementsTable()
    return db
      .prepare('SELECT * FROM board_announcements ORDER BY sent_at DESC, id DESC LIMIT ?')
      .all(limit)
  }

  // Archive member contacts (Arhiv — evidencija kontaktiranja članova i prikupljanja građe)
  static ensureArchiveMemberContactsTable(): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS archive_member_contacts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        member_id INTEGER UNIQUE NOT NULL,
        contacted INTEGER NOT NULL DEFAULT 0,
        contacted_at TEXT DEFAULT '',
        contact_result TEXT DEFAULT '',
        note TEXT DEFAULT '',
        updated_by_id TEXT DEFAULT '',
        updated_by_name TEXT DEFAULT '',
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_archive_member_contacts_member_id ON archive_member_contacts(member_id);
      CREATE INDEX IF NOT EXISTS idx_archive_member_contacts_contacted ON archive_member_contacts(contacted);
    `)
  }

  static getArchiveMembersList(): any[] {
    DatabaseService.ensureArchiveMemberContactsTable()
    const colSet = new Set(
      (db.prepare('PRAGMA table_info(members)').all() as any[]).map((c: any) => c.name)
    )
    const landlineExpr = colSet.has('landline_phone') ? "COALESCE(m.landline_phone, '')" : "''"
    const deceasedExpr = colSet.has('deceased') ? 'COALESCE(m.deceased, 0)' : '0'
    const doNotContactExpr = colSet.has('do_not_contact') ? 'COALESCE(m.do_not_contact, 0)' : '0'
    const doNotContactDateExpr = colSet.has('do_not_contact_date')
      ? "COALESCE(m.do_not_contact_date, '')"
      : "''"
    const doNotContactNoteExpr = colSet.has('do_not_contact_note')
      ? "COALESCE(m.do_not_contact_note, '')"
      : "''"
    const deathDateExpr =
      colSet.has('death_date') && colSet.has('deathDate')
        ? "COALESCE(NULLIF(m.death_date, ''), NULLIF(m.deathDate, ''), '')"
        : colSet.has('death_date')
        ? "COALESCE(m.death_date, '')"
        : colSet.has('deathDate')
        ? "COALESCE(m.deathDate, '')"
        : "''"

    return db
      .prepare(
        `
        SELECT
          m.id AS memberId,
          m.name AS name,
          COALESCE(m.email, '') AS email,
          COALESCE(m.phone, '') AS phone,
          ${landlineExpr} AS landlinePhone,
          COALESCE(m.address, '') AS address,
          ${deceasedExpr} AS deceased,
          ${deathDateExpr} AS deathDate,
          ${doNotContactExpr} AS doNotContact,
          ${doNotContactDateExpr} AS doNotContactDate,
          ${doNotContactNoteExpr} AS doNotContactNote,
          COALESCE(a.contacted, 0) AS contacted,
          COALESCE(a.contacted_at, '') AS contactedAt,
          COALESCE(a.contact_result, '') AS contactResult,
          COALESCE(a.note, '') AS note,
          COALESCE(a.updated_by_id, '') AS updatedById,
          COALESCE(a.updated_by_name, '') AS updatedByName,
          COALESCE(a.updated_at, '') AS updatedAt
        FROM members m
        LEFT JOIN archive_member_contacts a ON a.member_id = m.id
        WHERE LOWER(TRIM(COALESCE(m.role, ''))) != 'admin'
          AND LOWER(TRIM(COALESCE(m.email, ''))) != 'admin'
          AND LOWER(TRIM(COALESCE(m.name, ''))) NOT IN ('administrator', 'rezervni administrator')
        ORDER BY m.name COLLATE NOCASE ASC
      `
      )
      .all()
  }

  static upsertArchiveMemberContact(payload: {
    memberId: number
    contacted: boolean
    contactedAt: string
    contactResult: string
    note: string
    updatedById?: string
    updatedByName?: string
  }): any {
    DatabaseService.ensureArchiveMemberContactsTable()
    const nowIso = new Date().toISOString()
    db.prepare(
      `
      INSERT INTO archive_member_contacts (
        member_id, contacted, contacted_at, contact_result, note,
        updated_by_id, updated_by_name, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(member_id) DO UPDATE SET
        contacted = excluded.contacted,
        contacted_at = excluded.contacted_at,
        contact_result = excluded.contact_result,
        note = excluded.note,
        updated_by_id = excluded.updated_by_id,
        updated_by_name = excluded.updated_by_name,
        updated_at = excluded.updated_at
    `
    ).run(
      payload.memberId,
      payload.contacted ? 1 : 0,
      payload.contactedAt || '',
      payload.contactResult || '',
      payload.note || '',
      payload.updatedById || '',
      payload.updatedByName || '',
      nowIso
    )
    const row = db
      .prepare('SELECT * FROM archive_member_contacts WHERE member_id = ?')
      .get(payload.memberId) as any
    return {
      memberId: payload.memberId,
      contacted: Boolean(row?.contacted),
      contactedAt: row?.contacted_at || '',
      contactResult: row?.contact_result || '',
      note: row?.note || '',
      updatedById: row?.updated_by_id || '',
      updatedByName: row?.updated_by_name || '',
      updatedAt: row?.updated_at || nowIso,
    }
  }
  static clearLogs(actor?: { id?: string; name?: string; role?: string; email?: string }): void {
    try {
      const existing = db.prepare('SELECT * FROM activity_logs ORDER BY id ASC').all() as any[]
      if (existing.length > 0) {
        db.prepare(`
          INSERT INTO trash_items (
            entity_type, entity_table, original_id, parent_id, title, subtitle,
            data_json, related_json, deleted_by_id, deleted_by_name, deleted_by_role, deleted_by_email,
            deleted_at, status
          ) VALUES (?, ?, ?, NULL, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 'trashed')
        `).run(
          'activity_logs_batch',
          'activity_logs',
          `batch_${Date.now()}`,
          `Arhiva logova aktivnosti (${existing.length} zapisa)`,
          `Obrisan dnevnik aktivnosti (${existing.length} zapisa)`,
          JSON.stringify(existing),
          actor?.id || 'system',
          actor?.name || 'Nepoznati korisnik',
          actor?.role || 'unknown',
          actor?.email || '',
          new Date().toISOString()
        )
      }
    } catch (e) {
      console.error('Error archiving cleared logs to trash:', e)
    }
    db.prepare('DELETE FROM activity_logs').run()
  }

  // Meetings (Bridge)
  static getAllMeetings(): any[] { return MeetingsDB.getAll() }
  static getMeeting(id: number): any { return MeetingsDB.getById(id) }
  static insertMeeting(m: any): number { return MeetingsDB.insert(m) }
  static updateMeeting(id: number, m: any): void { MeetingsDB.update(id, m) }
  static deleteMeeting(id: number): void { MeetingsDB.delete(id) }

  // Polls / Voting
  static getPolls(status?: string): any[] { 
    let sql = 'SELECT * FROM votes'
    if (status) sql += ` WHERE status = '${status}'`
    sql += ' ORDER BY created_at DESC'
    return db.prepare(sql).all()
  }
  
  private static parsePollTargets(targetStr: any): any {
    if (!targetStr) return "all"
    if (typeof targetStr !== 'string') return targetStr
    
    try {
      const parsed = JSON.parse(targetStr)
      if (typeof parsed === 'string') {
        return this.parsePollTargets(parsed)
      }
      return parsed
    } catch (e) {
      return targetStr
    }
  }

  static getPollsForMember(memberId: number): any[] {
    const polls = db.prepare('SELECT * FROM votes').all()
    return polls.filter((p: any) => {
      const targets = this.parsePollTargets(p.target_member_ids)
      const mid = Number(memberId)
      return targets === "all" || (Array.isArray(targets) && targets.some((id: any) => Number(id) === mid))
    })
  }
  static getActivePollsForMember(memberId: number): any[] {
    const polls = db.prepare("SELECT * FROM votes WHERE (status = 'active' OR status = 'open')").all()
    return polls.filter((p: any) => {
      // Check if member is a target
      const targets = this.parsePollTargets(p.target_member_ids)
      const mid = Number(memberId)
      const isTarget = targets === "all" || (Array.isArray(targets) && targets.some((id: any) => Number(id) === mid))
      
      console.log(`[DB] Poll ${p.id} target check for member ${memberId}: isTarget=${isTarget}, targets=${JSON.stringify(targets)}`)

      if (!isTarget) return false
      
      // Check if member already voted
      const hasVoted = this.hasMemberVoted(p.id, memberId)
      console.log(`[DB] Poll ${p.id} vote check for member ${memberId}: hasVoted=${hasVoted}`)
      return !hasVoted
    })
  }
  static getPoll(id: number): any { return db.prepare('SELECT * FROM votes WHERE id = ?').get(id) }
  static insertPoll(p: any): number { return VotesDB.insert(p) }
  static updatePoll(id: number, p: any): void {
    const allowed = ['title', 'description', 'options', 'target_member_ids', 'meeting_id', 'status']
    const clean: any = {}
    for (const k of Object.keys(p)) {
      if (allowed.includes(k)) clean[k] = p[k]
    }
    if (clean.options && typeof clean.options !== 'string') clean.options = JSON.stringify(clean.options)
    if (clean.target_member_ids && typeof clean.target_member_ids !== 'string') clean.target_member_ids = JSON.stringify(clean.target_member_ids)
    
    const sets = Object.keys(clean).map(c => `${c}=:${c}`)
    if (sets.length === 0) return

    let updateClause = ''
    try {
      const votesInfo = db.prepare("PRAGMA table_info(votes)").all() as any[]
      if (votesInfo.some((c: any) => c.name === 'updated_at')) {
        updateClause = ', updated_at=CURRENT_TIMESTAMP'
      }
    } catch (e) {}

    db.prepare(`UPDATE votes SET ${sets.join(',')}${updateClause} WHERE id=:id`).run({ ...clean, id })
  }

  static deletePoll(id: number): void { VotesDB.delete(id) }
  static hasMemberVoted(pollId: number, memberId: number): boolean {
    const res = db.prepare('SELECT id FROM vote_results WHERE vote_id = ? AND member_id = ?').get(pollId, memberId)
    return !!res
  }
  static insertVote(pollId: number, memberId: number, optionIndex: number): void {
    VoteResultsDB.vote(pollId, memberId, optionIndex)
  }
  static getVotesForPoll(pollId: number): any[] {
    return VoteResultsDB.getForVote(pollId)
  }

  // Backup methods
  static getDatabasePath() {
    return dbPath
  }

  static listBackups() {
    const backupDir = path.join(process.cwd(), 'data', 'backups')
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true })
      return []
    }
    const files = fs.readdirSync(backupDir)
    return files
      .filter(f => f.endsWith('.db'))
      .map(f => {
        const stat = fs.statSync(path.join(backupDir, f))
        return {
          name: f,
          size: stat.size,
          createdAt: stat.birthtime.toISOString()
        }
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  }

  static async backupDatabase() {
    const backupDir = path.join(process.cwd(), 'data', 'backups')
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true })
    }
    try {
      db.pragma('wal_checkpoint(TRUNCATE)')
    } catch (e) {}
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').split('T')[0]
    const backupName = `backup_${timestamp}_${Date.now()}.db`
    const backupPath = path.join(backupDir, backupName)
    
    fs.copyFileSync(dbPath, backupPath)
    return backupPath
  }

  static async restoreDatabase(buffer: Buffer, fileName: string = '') {
    // 1. Zatvori trenutnu bazu
    try {
      db.close()
    } catch (err) {
      console.warn('[DB] Upozorenje prilikom zatvaranja baze za restore:', err)
    }

    try {
      if (fs.existsSync(dbPath + '-wal')) fs.unlinkSync(dbPath + '-wal')
      if (fs.existsSync(dbPath + '-shm')) fs.unlinkSync(dbPath + '-shm')

      if (fileName.toLowerCase().endsWith('.zip')) {
        // Restore iz ZIP-a
        // @ts-ignore
        const AdmZip = require('adm-zip')
        const tempZipPath = path.join(dbDir, `temp_restore_${Date.now()}.zip`)
        fs.writeFileSync(tempZipPath, buffer)
        
        const zip = new AdmZip(tempZipPath)
        const zipEntries = zip.getEntries()
        
        // 1. Pokušaj pročitati manifest.json (Novi standardni backup format)
        const manifestEntry = zipEntries.find((e: any) => e.entryName === 'manifest.json')
        if (manifestEntry) {
          const manifestData = manifestEntry.getData().toString('utf8')
          const manifest = JSON.parse(manifestData)
          
          if (!manifest.database) throw new Error('Manifest ne sadrži putanju do baze.')
          
          const dbEntry = zipEntries.find((e: any) => e.entryName === manifest.database)
          if (!dbEntry) throw new Error(`Baza podataka nije pronađena na propisanoj putanji: ${manifest.database}`)
          
          fs.writeFileSync(dbPath, dbEntry.getData())
          console.log('[DB] ZIP Restore: Baza je uspješno prebrisana preko manifesta.')

          // Restore mailcrawl.db ako je prisutna u backupu
          const mcPathInZip = manifest.mailcrawlDatabase || 'database/mailcrawl.db'
          const mcEntry = zipEntries.find((e: any) => e.entryName === mcPathInZip || e.entryName === 'mailcrawl.db')
          if (mcEntry) {
            try {
              const mcDestPath = process.env.MAILCRAWL_DATABASE_PATH || getMailcrawlDbPath()
              const mcDestDir = path.dirname(mcDestPath)
              if (!fs.existsSync(mcDestDir)) fs.mkdirSync(mcDestDir, { recursive: true })
              if (fs.existsSync(mcDestPath + '-wal')) fs.unlinkSync(mcDestPath + '-wal')
              if (fs.existsSync(mcDestPath + '-shm')) fs.unlinkSync(mcDestPath + '-shm')
              fs.writeFileSync(mcDestPath, mcEntry.getData())
              ensureRestoredMailcrawlSchema(mcDestPath)
              console.log('[DB] ZIP Restore: Baza donacija (mailcrawl.db) uspješno vraćena.')
            } catch (mcErr) {
              console.warn('[DB] Upozorenje pri vraćanju mailcrawl.db:', mcErr)
            }
          }

          // Restore company_scraper.db ako je prisutna u backupu
          const csPathInZip = manifest.companyScraperDatabase || 'database/company_scraper.db'
          const csEntry = zipEntries.find((e: any) => e.entryName === csPathInZip || e.entryName === 'company_scraper.db')
          if (csEntry) {
            try {
              const csDestPath = getCompanyScraperDbPath()
              const csDestDir = path.dirname(csDestPath)
              if (!fs.existsSync(csDestDir)) fs.mkdirSync(csDestDir, { recursive: true })
              if (fs.existsSync(csDestPath + '-wal')) fs.unlinkSync(csDestPath + '-wal')
              if (fs.existsSync(csDestPath + '-shm')) fs.unlinkSync(csDestPath + '-shm')
              fs.writeFileSync(csDestPath, csEntry.getData())
              console.log('[DB] ZIP Restore: Baza tvrtki (company_scraper.db) uspješno vraćena.')
            } catch (csErr) {
              console.warn('[DB] Upozorenje pri vraćanju company_scraper.db:', csErr)
            }
          }
          
          if (manifest.uploads) {
            const uploadsPath = process.env.UPLOAD_FOLDER || path.join(process.cwd(), 'data', 'uploads')
            if (!fs.existsSync(uploadsPath)) {
              fs.mkdirSync(uploadsPath, { recursive: true })
            }
            const hasUploadFiles = zipEntries.some((e: any) => e.entryName.startsWith('uploads/'))
            if (hasUploadFiles) {
              zip.extractEntryTo('uploads/', path.dirname(uploadsPath), true, true)
              console.log('[DB] ZIP Restore: Uploads folder uspješno raspakiran preko manifesta.')
            }
          }
        } else {
          // 2. Fallback za stare backupe (Legacy)
          const dbEntry = zipEntries.find((e: any) => e.entryName === 'db' || e.entryName === 'database/app.db' || (e.entryName.endsWith('.db') && !e.entryName.includes('mailcrawl') && !e.entryName.includes('company_scraper')) || e.entryName.endsWith('.sqlite'))
          if (dbEntry) {
            fs.writeFileSync(dbPath, dbEntry.getData())
            console.log('[DB] ZIP Restore (Legacy): Baza je uspješno prebrisana.')
          } else {
            throw new Error('Glavna datoteka baze podataka (db) nije pronađena u ZIP arhivi.')
          }

          const mcEntry = zipEntries.find((e: any) => e.entryName.endsWith('mailcrawl.db'))
          if (mcEntry) {
            try {
              const mcDestPath = process.env.MAILCRAWL_DATABASE_PATH || getMailcrawlDbPath()
              const mcDestDir = path.dirname(mcDestPath)
              if (!fs.existsSync(mcDestDir)) fs.mkdirSync(mcDestDir, { recursive: true })
              if (fs.existsSync(mcDestPath + '-wal')) fs.unlinkSync(mcDestPath + '-wal')
              if (fs.existsSync(mcDestPath + '-shm')) fs.unlinkSync(mcDestPath + '-shm')
              fs.writeFileSync(mcDestPath, mcEntry.getData())
              ensureRestoredMailcrawlSchema(mcDestPath)
            } catch {}
          }

          const csEntry = zipEntries.find((e: any) => e.entryName.endsWith('company_scraper.db'))
          if (csEntry) {
            try {
              const csDestPath = getCompanyScraperDbPath()
              const csDestDir = path.dirname(csDestPath)
              if (!fs.existsSync(csDestDir)) fs.mkdirSync(csDestDir, { recursive: true })
              if (fs.existsSync(csDestPath + '-wal')) fs.unlinkSync(csDestPath + '-wal')
              if (fs.existsSync(csDestPath + '-shm')) fs.unlinkSync(csDestPath + '-shm')
              fs.writeFileSync(csDestPath, csEntry.getData())
            } catch {}
          }

          const hasUploads = zipEntries.some((e: any) => e.entryName.startsWith('uploads/'))
          if (hasUploads) {
            const uploadsPath = process.env.UPLOAD_FOLDER || path.join(process.cwd(), 'data', 'uploads')
            if (!fs.existsSync(uploadsPath)) {
              fs.mkdirSync(uploadsPath, { recursive: true })
            }
            zip.extractEntryTo('uploads/', path.dirname(uploadsPath), true, true)
            console.log('[DB] ZIP Restore (Legacy): Uploads folder uspješno raspakiran.')
          }
        }
        
        // Obrisi temp zip
        fs.unlinkSync(tempZipPath)
      } else {
        // Običan .db datoteka
        fs.writeFileSync(dbPath, buffer)
        console.log('[DB] File Restore: Baza je uspješno prebrisana (.db datotekom).')
      }
    } catch (error) {
      console.error('[DB] Greška prilikom prepisivanja baze:', error)
      throw error
    } finally {
      // 3. Ponovno otvori bazu, učitaj pragme i primijeni sve migracije nad vraćenom bazom
      const DatabaseConstructor = require('better-sqlite3')
      db = new DatabaseConstructor(dbPath)
      globalForDb.__hrdAppDb = db
      applySqlitePragmas(db)
      const postRestoreCols = [
        'ALTER TABLE meetings ADD COLUMN attendee_ids TEXT',
        'ALTER TABLE meetings ADD COLUMN external_attendees TEXT DEFAULT "[]"',
        'ALTER TABLE meetings ADD COLUMN agenda TEXT',
        'ALTER TABLE meetings ADD COLUMN attachments TEXT',
        'ALTER TABLE meetings ADD COLUMN status TEXT DEFAULT "scheduled"',
        'ALTER TABLE meetings ADD COLUMN next_meeting_date TEXT',
        'ALTER TABLE meetings ADD COLUMN next_meeting_time TEXT',
        'ALTER TABLE meetings ADD COLUMN next_meeting_location TEXT',
        'ALTER TABLE meetings ADD COLUMN next_meeting_agenda TEXT',
        'ALTER TABLE meetings ADD COLUMN chairperson TEXT',
        'ALTER TABLE meetings ADD COLUMN minute_taker TEXT',
        'ALTER TABLE meetings ADD COLUMN youtube_url TEXT',
        'ALTER TABLE meetings ADD COLUMN notification_sent_at TEXT',
        'ALTER TABLE meetings ADD COLUMN notification_recipients TEXT',
        'ALTER TABLE meetings ADD COLUMN created_by TEXT',
        'ALTER TABLE lectures ADD COLUMN youtube_url TEXT',
        'ALTER TABLE lectures ADD COLUMN hosts TEXT',
        'ALTER TABLE lectures ADD COLUMN city TEXT',
        'ALTER TABLE lectures ADD COLUMN notification_sent_at TEXT',
        'ALTER TABLE lectures ADD COLUMN notification_recipients TEXT',
        'ALTER TABLE lectures ADD COLUMN attendee_ids TEXT',
        'ALTER TABLE lectures ADD COLUMN external_attendees TEXT DEFAULT "[]"',
        'ALTER TABLE lectures ADD COLUMN attachments TEXT',
        'ALTER TABLE lectures ADD COLUMN status TEXT DEFAULT "scheduled"',
        'ALTER TABLE lectures ADD COLUMN created_by TEXT',
        'ALTER TABLE votes ADD COLUMN updated_at DATETIME',
        'ALTER TABLE votes ADD COLUMN target_member_ids TEXT',
        'ALTER TABLE votes ADD COLUMN created_by TEXT',
        'ALTER TABLE members ADD COLUMN last_login_at TEXT',
        'ALTER TABLE members ADD COLUMN previous_login_at TEXT',
        'ALTER TABLE members ADD COLUMN last_summary_acknowledged_at TEXT',
        'ALTER TABLE members ADD COLUMN invitation_sent_at TEXT',
        'ALTER TABLE members ADD COLUMN invitation_token TEXT',
        'ALTER TABLE members ADD COLUMN invitation_token_expires_at TEXT',
        'ALTER TABLE members ADD COLUMN last_payment_reminder_at TEXT',
        'ALTER TABLE members ADD COLUMN payment_reminder_count INTEGER DEFAULT 0',
        "ALTER TABLE members ADD COLUMN payment_reminder_history TEXT DEFAULT '[]'",
        'ALTER TABLE members ADD COLUMN last_birthday_email_at TEXT',
        'ALTER TABLE members ADD COLUMN last_missing_data_email_at TEXT',
        'ALTER TABLE members ADD COLUMN data_form_token TEXT',
        'ALTER TABLE members ADD COLUMN data_form_viewed_at TEXT',
        'ALTER TABLE members ADD COLUMN data_form_submitted_at TEXT',
        'ALTER TABLE members ADD COLUMN data_form_updated_fields TEXT',
        'ALTER TABLE members ADD COLUMN data_form_single_use INTEGER DEFAULT 0',
        'ALTER TABLE members ADD COLUMN data_form_session_nonce TEXT',
        'ALTER TABLE members ADD COLUMN maiden_name TEXT',
        'ALTER TABLE members ADD COLUMN oib TEXT',
        'ALTER TABLE members ADD COLUMN birth_place TEXT',
        'ALTER TABLE members ADD COLUMN birth_country TEXT',
        'ALTER TABLE members ADD COLUMN landline_phone TEXT',
        'ALTER TABLE members ADD COLUMN occupation TEXT',
        'ALTER TABLE members ADD COLUMN work_experience TEXT',
        'ALTER TABLE members ADD COLUMN hobbies_skills TEXT',
        'ALTER TABLE members ADD COLUMN foreign_languages TEXT',
        'ALTER TABLE members ADD COLUMN do_not_contact INTEGER DEFAULT 0',
        'ALTER TABLE members ADD COLUMN do_not_contact_date TEXT',
        'ALTER TABLE members ADD COLUMN do_not_contact_note TEXT',
        'ALTER TABLE members ADD COLUMN statute_accepted INTEGER DEFAULT 0',
        'ALTER TABLE members ADD COLUMN statute_accepted_at TEXT',
        'ALTER TABLE members ADD COLUMN membership_application_status TEXT',
        'ALTER TABLE members ADD COLUMN membership_approved_at TEXT',
        'ALTER TABLE members ADD COLUMN membership_approved_by TEXT',
        'ALTER TABLE members ADD COLUMN status_clana TEXT DEFAULT "AKTIVAN"',
        'ALTER TABLE members ADD COLUMN datum_zadnje_uplate TEXT',
        'ALTER TABLE members ADD COLUMN is_temp_password INTEGER DEFAULT 0',
        'ALTER TABLE members ADD COLUMN access_rights TEXT',
        'ALTER TABLE members ADD COLUMN personal_notes TEXT DEFAULT ""',
        'ALTER TABLE members ADD COLUMN personal_todos TEXT DEFAULT "[]"',
        'ALTER TABLE members ADD COLUMN research_areas TEXT DEFAULT "[]"',
        'ALTER TABLE members ADD COLUMN exempt_from_payment TEXT',
        'ALTER TABLE members ADD COLUMN expulsion_date TEXT',
        'ALTER TABLE members ADD COLUMN expulsion_reason TEXT',
        'ALTER TABLE members ADD COLUMN death_date TEXT',
        'ALTER TABLE library_books ADD COLUMN attachments TEXT',
        'ALTER TABLE library_books ADD COLUMN is_scanned INTEGER DEFAULT 0',
        'ALTER TABLE library_books ADD COLUMN is_digitized INTEGER DEFAULT 0',
        'ALTER TABLE library_books ADD COLUMN is_digital INTEGER DEFAULT 0',
        'ALTER TABLE library_books ADD COLUMN is_digital_only INTEGER DEFAULT 0',
        'ALTER TABLE library_books ADD COLUMN in_ai_index INTEGER DEFAULT 0',
        "ALTER TABLE library_books ADD COLUMN ai_book_code TEXT DEFAULT ''",
        'ALTER TABLE library_books ADD COLUMN local_book_id TEXT',
        'ALTER TABLE library_books ADD COLUMN google_file_search_doc_name TEXT',
        'ALTER TABLE library_books ADD COLUMN digital_page_count INTEGER',
        'ALTER TABLE library_books ADD COLUMN udk TEXT',
        'ALTER TABLE library_books ADD COLUMN digital_metadata TEXT',
        'ALTER TABLE book_index_settings ADD COLUMN daily_user_query_limit INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE book_index_settings ADD COLUMN daily_token_warning_threshold INTEGER NOT NULL DEFAULT 0',
        'ALTER TABLE library_books ADD COLUMN rights_contacted INTEGER DEFAULT 0',
        'ALTER TABLE library_books ADD COLUMN rights_contact_date TEXT',
        'ALTER TABLE library_books ADD COLUMN rights_responded INTEGER DEFAULT 0',
        'ALTER TABLE library_books ADD COLUMN rights_response_date TEXT',
        'ALTER TABLE library_books ADD COLUMN rights_consent INTEGER DEFAULT 0',
        'ALTER TABLE library_books ADD COLUMN rights_attachment TEXT',
        'ALTER TABLE library_books ADD COLUMN cover_url TEXT',
        'ALTER TABLE library_books ADD COLUMN ai_enriched_fields TEXT',
        'ALTER TABLE library_books ADD COLUMN ai_enriched_at TEXT',
        'ALTER TABLE library_books ADD COLUMN ai_enriched_source TEXT',
        'ALTER TABLE library_books ADD COLUMN missing_from_collection INTEGER DEFAULT 0',
        'ALTER TABLE library_books ADD COLUMN missing_location_note TEXT',
        'ALTER TABLE library_books ADD COLUMN source_url TEXT',
        'ALTER TABLE projects ADD COLUMN contributors TEXT',
        'ALTER TABLE projects ADD COLUMN contributor_template_id TEXT',
        'ALTER TABLE research_inquiries ADD COLUMN project_id TEXT',
        'ALTER TABLE research_inquiries ADD COLUMN project_name TEXT',
        'ALTER TABLE research_inquiries ADD COLUMN requester_email TEXT',
        'ALTER TABLE research_inquiries ADD COLUMN email_logs TEXT',
        'ALTER TABLE research_inquiries ADD COLUMN gmail_message_id TEXT',
        'ALTER TABLE research_inquiries ADD COLUMN gmail_thread_id TEXT',
        'ALTER TABLE research_inquiries ADD COLUMN source_messages TEXT',
        'ALTER TABLE research_inquiries ADD COLUMN drive_folder_id TEXT',
        'ALTER TABLE research_inquiries ADD COLUMN drive_folder_url TEXT',
        'ALTER TABLE settings ADD COLUMN googleDriveResearchFolderId TEXT',
        'ALTER TABLE settings ADD COLUMN googleDriveEventsFolderId TEXT',
        'ALTER TABLE meetings ADD COLUMN drive_folder_id TEXT',
        'ALTER TABLE meetings ADD COLUMN drive_folder_url TEXT',
        'ALTER TABLE lectures ADD COLUMN drive_folder_id TEXT',
        'ALTER TABLE lectures ADD COLUMN drive_folder_url TEXT',
        'ALTER TABLE lectures ADD COLUMN date_tbd INTEGER DEFAULT 0',
        'ALTER TABLE lectures ADD COLUMN planned_month TEXT',
        'ALTER TABLE settings ADD COLUMN adminName TEXT',
        'ALTER TABLE settings ADD COLUMN adminPassword TEXT',
        'ALTER TABLE settings ADD COLUMN adminPersonalNotes TEXT DEFAULT ""',
        'ALTER TABLE settings ADD COLUMN adminPersonalTodos TEXT DEFAULT "[]"',
        'ALTER TABLE settings ADD COLUMN boardNotice TEXT DEFAULT ""',
        'ALTER TABLE settings ADD COLUMN boardNoticeAuthor TEXT DEFAULT ""',
        'ALTER TABLE settings ADD COLUMN boardNoticeDate TEXT DEFAULT ""',
        'ALTER TABLE settings ADD COLUMN invitationEmailSubject TEXT',
        'ALTER TABLE settings ADD COLUMN invitationEmailBody TEXT',
        'ALTER TABLE settings ADD COLUMN pollEmailSubject TEXT',
        'ALTER TABLE settings ADD COLUMN pollEmailBody TEXT',
        'ALTER TABLE settings ADD COLUMN meetingNotificationSubject TEXT',
        'ALTER TABLE settings ADD COLUMN meetingNotificationBody TEXT',
        'ALTER TABLE settings ADD COLUMN meetingSummarySubject TEXT',
        'ALTER TABLE settings ADD COLUMN meetingSummaryBody TEXT',
        'ALTER TABLE settings ADD COLUMN lectureNotificationSubject TEXT',
        'ALTER TABLE settings ADD COLUMN lectureNotificationBody TEXT',
        'ALTER TABLE settings ADD COLUMN lectureSummarySubject TEXT',
        'ALTER TABLE settings ADD COLUMN lectureSummaryBody TEXT',
        'ALTER TABLE settings ADD COLUMN paymentEmailSubject TEXT DEFAULT "Obavijest o članarini"',
        'ALTER TABLE settings ADD COLUMN paymentEmailBody TEXT',
        'ALTER TABLE settings ADD COLUMN secondPaymentEmailSubject TEXT',
        'ALTER TABLE settings ADD COLUMN secondPaymentEmailBody TEXT',
        'ALTER TABLE settings ADD COLUMN paymentReminderCooldownDays INTEGER DEFAULT 21',
        'ALTER TABLE settings ADD COLUMN paymentSlipUrl TEXT',
        'ALTER TABLE settings ADD COLUMN paymentQrUrl TEXT',
        'ALTER TABLE settings ADD COLUMN paymentEmailSignature TEXT',
        'ALTER TABLE settings ADD COLUMN projectContributorTemplates TEXT',
        'ALTER TABLE settings ADD COLUMN requirePaymentToBeActive INTEGER DEFAULT 0',
        'ALTER TABLE settings ADD COLUMN maintenanceMode INTEGER DEFAULT 0',
        'ALTER TABLE settings ADD COLUMN adminInactivityEnabled INTEGER DEFAULT 0',
        'ALTER TABLE settings ADD COLUMN adminInactivityDays INTEGER DEFAULT 30',
        'ALTER TABLE settings ADD COLUMN lastAdminLoginAt TEXT',
        'ALTER TABLE settings ADD COLUMN adminInactivityAlertSentAt TEXT',
        'ALTER TABLE settings ADD COLUMN birthdayEmailSubject TEXT',
        'ALTER TABLE settings ADD COLUMN birthdayEmailBody TEXT',
        'ALTER TABLE settings ADD COLUMN missingDataEmailSubject TEXT',
        'ALTER TABLE settings ADD COLUMN missingDataEmailBody TEXT',
        "ALTER TABLE board_announcements ADD COLUMN attachments TEXT NOT NULL DEFAULT '[]'",
        'ALTER TABLE inquiry_feedback ADD COLUMN payment_info_sent_at TEXT',
        'ALTER TABLE inquiry_feedback ADD COLUMN payment_info_sent_to TEXT',
        'ALTER TABLE settings ADD COLUMN digital_library_stats TEXT',
      ]
      for (const sql of postRestoreCols) {
        try { db.exec(sql) } catch {}
      }
      try {
        db.exec(`
          UPDATE members
          SET data_form_token = NULL,
              data_form_session_nonce = NULL,
              data_form_single_use = 0
          WHERE data_form_submitted_at IS NOT NULL
            AND TRIM(data_form_submitted_at) != ''
            AND (data_form_token IS NOT NULL OR data_form_session_nonce IS NOT NULL OR COALESCE(data_form_single_use, 0) != 0)
        `)
      } catch {}
      try {
        db.exec(`
          CREATE TABLE IF NOT EXISTS trash_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entity_type TEXT NOT NULL,
            entity_table TEXT NOT NULL,
            original_id TEXT NOT NULL,
            parent_id TEXT,
            title TEXT NOT NULL,
            subtitle TEXT,
            data_json TEXT NOT NULL,
            related_json TEXT,
            deleted_by_id TEXT,
            deleted_by_name TEXT NOT NULL,
            deleted_by_role TEXT,
            deleted_by_email TEXT,
            deleted_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            status TEXT DEFAULT 'trashed',
            restored_at DATETIME,
            restored_by_id TEXT,
            restored_by_name TEXT
          );
          CREATE INDEX IF NOT EXISTS idx_trash_items_status ON trash_items(status);
          CREATE INDEX IF NOT EXISTS idx_trash_items_entity_type ON trash_items(entity_type);
          CREATE INDEX IF NOT EXISTS idx_trash_items_deleted_at ON trash_items(deleted_at);

          CREATE TABLE IF NOT EXISTS user_login_tracking (
            user_id TEXT PRIMARY KEY,
            current_login_at TEXT,
            previous_login_at TEXT,
            last_acknowledged_at TEXT,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );

          CREATE TABLE IF NOT EXISTS mail_senders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            message_id TEXT UNIQUE NOT NULL,
            sender_id TEXT,
            sender_name TEXT NOT NULL,
            sender_email TEXT,
            sender_role TEXT,
            action_type TEXT,
            recipient TEXT,
            subject TEXT,
            sent_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS idx_mail_senders_msg ON mail_senders(message_id);

          CREATE TABLE IF NOT EXISTS mail_reads (
            message_id TEXT PRIMARY KEY,
            read_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            user_id TEXT,
            user_name TEXT,
            user_email TEXT,
            reply_dismissed INTEGER DEFAULT 0
          );

          CREATE TABLE IF NOT EXISTS board_announcements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            subject TEXT NOT NULL,
            message TEXT NOT NULL,
            sender_id TEXT,
            sender_name TEXT NOT NULL,
            sender_role TEXT,
            sender_email TEXT,
            recipients_json TEXT NOT NULL DEFAULT '[]',
            attachments TEXT NOT NULL DEFAULT '[]',
            sent_count INTEGER NOT NULL DEFAULT 0,
            failed_count INTEGER NOT NULL DEFAULT 0,
            total_recipients INTEGER NOT NULL DEFAULT 0,
            synced_board_notice INTEGER NOT NULL DEFAULT 0,
            sent_at TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS idx_board_announcements_sent_at ON board_announcements(sent_at DESC);

          CREATE TABLE IF NOT EXISTS archive_member_contacts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            member_id INTEGER UNIQUE NOT NULL,
            contacted INTEGER NOT NULL DEFAULT 0,
            contacted_at TEXT DEFAULT '',
            contact_result TEXT DEFAULT '',
            note TEXT DEFAULT '',
            updated_by_id TEXT DEFAULT '',
            updated_by_name TEXT DEFAULT '',
            updated_at TEXT DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS idx_archive_member_contacts_member_id ON archive_member_contacts(member_id);
          CREATE INDEX IF NOT EXISTS idx_archive_member_contacts_contacted ON archive_member_contacts(contacted);

          CREATE TABLE IF NOT EXISTS inquiry_feedback (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            inquiry_id INTEGER NOT NULL UNIQUE,
            token TEXT,
            sent_at TEXT,
            sent_by_id TEXT,
            sent_by_name TEXT,
            recipient_name TEXT,
            recipient_email TEXT,
            opened_at TEXT,
            submitted_at TEXT,
            rating_overall INTEGER,
            rating_clarity INTEGER,
            rating_communication INTEGER,
            rating_timeliness INTEGER,
            rating_recommendation INTEGER,
            average_rating REAL,
            financial_support TEXT,
            comment TEXT,
            payment_info_sent_at TEXT,
            payment_info_sent_to TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (inquiry_id) REFERENCES research_inquiries (id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS idx_inquiry_feedback_inquiry_id ON inquiry_feedback(inquiry_id);
          CREATE INDEX IF NOT EXISTS idx_inquiry_feedback_token ON inquiry_feedback(token);
          CREATE INDEX IF NOT EXISTS idx_inquiry_feedback_submitted_at ON inquiry_feedback(submitted_at DESC);

          CREATE TABLE IF NOT EXISTS external_users (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            phone TEXT DEFAULT '',
            organization TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            password TEXT NOT NULL,
            is_temp_password INTEGER DEFAULT 1,
            is_active INTEGER DEFAULT 1,
            access_rights TEXT DEFAULT '{}',
            invitation_sent INTEGER DEFAULT 0,
            invitation_sent_at TEXT,
            invitation_token TEXT,
            invitation_token_expires_at TEXT,
            last_login_at TEXT,
            created_by TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS idx_external_users_email ON external_users(email);
          CREATE INDEX IF NOT EXISTS idx_external_users_invitation_token ON external_users(invitation_token);
          CREATE TABLE IF NOT EXISTS ai_cache (
            cache_key TEXT PRIMARY KEY,
            namespace TEXT NOT NULL,
            payload_json TEXT NOT NULL,
            model TEXT DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS idx_ai_cache_namespace ON ai_cache(namespace);
          CREATE TABLE IF NOT EXISTS book_index_settings (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            enabled INTEGER NOT NULL DEFAULT 1,
            api_url TEXT NOT NULL DEFAULT '',
            service_token TEXT NOT NULL DEFAULT '',
            admin_token TEXT NOT NULL DEFAULT '',
            default_mode TEXT NOT NULL DEFAULT 'auto',
            default_min_similarity INTEGER NOT NULL DEFAULT 60,
            daily_user_query_limit INTEGER NOT NULL DEFAULT 0,
            daily_token_warning_threshold INTEGER NOT NULL DEFAULT 0,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS book_index_search_usage (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT DEFAULT '',
            user_ref TEXT DEFAULT '',
            query_text TEXT NOT NULL DEFAULT '',
            search_mode TEXT NOT NULL DEFAULT 'auto',
            min_similarity INTEGER NOT NULL DEFAULT 60,
            results_count INTEGER NOT NULL DEFAULT 0,
            filtered_out_count INTEGER NOT NULL DEFAULT 0,
            model_used TEXT DEFAULT '',
            took_ms INTEGER NOT NULL DEFAULT 0,
            input_tokens INTEGER NOT NULL DEFAULT 0,
            output_tokens INTEGER NOT NULL DEFAULT 0,
            total_tokens INTEGER NOT NULL DEFAULT 0,
            is_estimated INTEGER NOT NULL DEFAULT 1,
            estimated_cost_usd REAL DEFAULT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE INDEX IF NOT EXISTS idx_book_index_usage_created_at ON book_index_search_usage(created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_book_index_usage_user_ref ON book_index_search_usage(user_ref);
          CREATE TABLE IF NOT EXISTS digital_library_search_history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id TEXT NOT NULL,
            user_name TEXT NOT NULL,
            user_email TEXT,
            user_role TEXT DEFAULT 'member',
            query TEXT NOT NULL,
            google_doc_name TEXT,
            filtered_book_title TEXT,
            sources_count INTEGER DEFAULT 0,
            took_ms INTEGER DEFAULT 0,
            model_used TEXT,
            answer_preview TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
          );
          CREATE TABLE IF NOT EXISTS digital_library_presence (
            session_key TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            user_name TEXT NOT NULL,
            user_email TEXT,
            user_role TEXT DEFAULT 'member',
            status TEXT DEFAULT 'browsing',
            current_query TEXT,
            last_query TEXT,
            connected_at TEXT NOT NULL,
            last_seen_at TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS digital_book_pages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            book_id INTEGER NOT NULL,
            pdf_page INTEGER NOT NULL,
            printed_page_label TEXT DEFAULT '',
            content TEXT NOT NULL DEFAULT '',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (book_id) REFERENCES library_books(id) ON DELETE CASCADE,
            UNIQUE(book_id, pdf_page)
          );
          CREATE VIRTUAL TABLE IF NOT EXISTS digital_book_pages_fts USING fts5(
            content,
            printed_page_label,
            content='digital_book_pages',
            content_rowid='id',
            tokenize='unicode61 remove_diacritics 2'
          );
          CREATE TRIGGER IF NOT EXISTS digital_book_pages_ai AFTER INSERT ON digital_book_pages BEGIN
            INSERT INTO digital_book_pages_fts(rowid, content, printed_page_label)
            VALUES (new.id, new.content, new.printed_page_label);
          END;
          CREATE TRIGGER IF NOT EXISTS digital_book_pages_ad AFTER DELETE ON digital_book_pages BEGIN
            INSERT INTO digital_book_pages_fts(digital_book_pages_fts, rowid, content, printed_page_label)
            VALUES ('delete', old.id, old.content, old.printed_page_label);
          END;
          CREATE TRIGGER IF NOT EXISTS digital_book_pages_au AFTER UPDATE ON digital_book_pages BEGIN
            INSERT INTO digital_book_pages_fts(digital_book_pages_fts, rowid, content, printed_page_label)
            VALUES ('delete', old.id, old.content, old.printed_page_label);
            INSERT INTO digital_book_pages_fts(rowid, content, printed_page_label)
            VALUES (new.id, new.content, new.printed_page_label);
          END;
        `)
      } catch {}
      try {
        db.exec(`
          DELETE FROM members
          WHERE LOWER(TRIM(COALESCE(role, ''))) = 'admin'
             OR LOWER(TRIM(COALESCE(email, ''))) = 'admin'
             OR LOWER(TRIM(COALESCE(name, ''))) IN ('administrator', 'rezervni administrator')
        `)
      } catch {}
      ensurePerformanceIndexes(db)
      try { db.pragma(`user_version = ${DB_SCHEMA_VERSION}`) } catch {}
      console.log('[DB] Ponovno otvaranje baze i sinkronizacija polja nakon restora: uspješno.')
    }
  }

  static recordUserLogin(userId: string | number): void {
    try {
      const uid = String(userId);
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);

      // Check existing tracking
      const existing = db.prepare('SELECT user_id, current_login_at, previous_login_at, last_acknowledged_at FROM user_login_tracking WHERE user_id = ?').get(uid) as any;
      if (existing) {
        const prev = existing.current_login_at || now;
        db.prepare(`
          UPDATE user_login_tracking
          SET previous_login_at = ?, current_login_at = ?, updated_at = ?
          WHERE user_id = ?
        `).run(prev, now, now, uid);
      } else {
        // First login tracked - check activity logs for any earlier logins
        const logs = db.prepare(`SELECT timestamp FROM activity_logs WHERE userId = ? AND action = 'Prijava u sustav' ORDER BY timestamp DESC LIMIT 2`).all(uid) as any[];
        let prevTime = now;
        if (logs.length >= 2) {
          prevTime = logs[1].timestamp.replace('T', ' ').replace('Z', '').substring(0, 19);
        } else if (logs.length === 1) {
          prevTime = logs[0].timestamp.replace('T', ' ').replace('Z', '').substring(0, 19);
        }
        db.prepare(`
          INSERT INTO user_login_tracking (user_id, current_login_at, previous_login_at, last_acknowledged_at, updated_at)
          VALUES (?, ?, ?, ?, ?)
        `).run(uid, now, prevTime, prevTime, now);
      }

      // Also update members table if member exists
      try {
        const member = db.prepare('SELECT id, last_login_at FROM members WHERE id = ?').get(userId) as any;
        if (member) {
          db.prepare(`
            UPDATE members 
            SET previous_login_at = COALESCE(last_login_at, ?), last_login_at = ?
            WHERE id = ?
          `).run(now, now, userId);
        }
      } catch {}
    } catch (e) {
      console.error('Error recording user login in DatabaseService:', e);
    }
  }

  static acknowledgeDashboardSummary(userId: string | number): void {
    try {
      const uid = String(userId);
      const now = new Date().toISOString().replace('T', ' ').substring(0, 19);
      
      db.prepare(`
        INSERT INTO user_login_tracking (user_id, current_login_at, previous_login_at, last_acknowledged_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET 
          last_acknowledged_at = excluded.last_acknowledged_at,
          updated_at = excluded.updated_at
      `).run(uid, now, now, now, now);

      try {
        db.prepare('UPDATE members SET last_summary_acknowledged_at = ? WHERE id = ?').run(now, userId);
      } catch {}
    } catch (e) {
      console.error('Error acknowledging dashboard summary:', e);
    }
  }

  static getUserSummaryTimestamp(userId: string | number): { timestamp: string; hasPreviousLogin: boolean } {
    try {
      const formatTs = (raw: string) => raw.replace('T', ' ').replace('Z', '').substring(0, 19);
      const uid = String(userId);

      const tracking = db.prepare(`
        SELECT user_id, current_login_at, previous_login_at, last_acknowledged_at 
        FROM user_login_tracking 
        WHERE user_id = ?
      `).get(uid) as any;

      if (tracking) {
        // If user acknowledged after previous login, use acknowledged timestamp
        if (tracking.last_acknowledged_at && tracking.previous_login_at) {
          const ackTs = formatTs(tracking.last_acknowledged_at);
          const prevTs = formatTs(tracking.previous_login_at);
          const chosen = ackTs > prevTs ? ackTs : prevTs;
          return {
            timestamp: chosen,
            hasPreviousLogin: true
          };
        }
        if (tracking.last_acknowledged_at) {
          return {
            timestamp: formatTs(tracking.last_acknowledged_at),
            hasPreviousLogin: true
          };
        }
        if (tracking.previous_login_at) {
          return {
            timestamp: formatTs(tracking.previous_login_at),
            hasPreviousLogin: true
          };
        }
      }

      // Check member table as fallback
      const member = db.prepare(`
        SELECT last_login_at, previous_login_at, last_summary_acknowledged_at 
        FROM members 
        WHERE id = ?
      `).get(userId) as any;

      if (member) {
        if (member.last_summary_acknowledged_at) {
          return {
            timestamp: formatTs(member.last_summary_acknowledged_at),
            hasPreviousLogin: true
          };
        }
        if (member.previous_login_at && member.previous_login_at !== member.last_login_at) {
          return {
            timestamp: formatTs(member.previous_login_at),
            hasPreviousLogin: true
          };
        }
      }

      // Fallback: check activity_logs
      const rows = db.prepare(`
        SELECT timestamp 
        FROM activity_logs 
        WHERE userId = ? AND action = 'Prijava u sustav' 
        ORDER BY timestamp DESC 
        LIMIT 2
      `).all(uid) as any[];

      if (rows.length >= 2) {
        return {
          timestamp: formatTs(rows[1].timestamp),
          hasPreviousLogin: true
        };
      } else if (rows.length === 1) {
        return {
          timestamp: formatTs(rows[0].timestamp),
          hasPreviousLogin: true
        };
      }

      const fallback = new Date();
      fallback.setDate(fallback.getDate() - 1);
      return {
        timestamp: fallback.toISOString().replace('T', ' ').substring(0, 19),
        hasPreviousLogin: false
      };
    } catch (e) {
      console.error('Error getting user summary timestamp:', e);
      const fallback = new Date();
      fallback.setDate(fallback.getDate() - 1);
      return {
        timestamp: fallback.toISOString().replace('T', ' ').substring(0, 19),
        hasPreviousLogin: false
      };
    }
  }

  static getPreviousLoginTimestamp(userId: string): string | null {
    return this.getUserSummaryTimestamp(userId).timestamp;
  }

  static getDashboardSummarySince(timestamp: string): any {
    try {
      const cleanTs = timestamp.replace('T', ' ').replace('Z', '').substring(0, 19);

      const newMembers = db.prepare(`SELECT COUNT(*) as count FROM members WHERE created_at > ? AND role != 'admin'`).get(cleanTs) as any;
      const newMemberRows = db.prepare(`SELECT name FROM members WHERE created_at > ? AND role != 'admin' LIMIT 5`).all(cleanTs) as any[];
      const newMemberNames = newMemberRows.map(r => r.name);

      const newMeetings = db.prepare(`SELECT COUNT(*) as count FROM meetings WHERE created_at > ?`).get(cleanTs) as any;
      const newMeetingRows = db.prepare(`SELECT title, date FROM meetings WHERE created_at > ? LIMIT 5`).all(cleanTs) as any[];
      const newMeetingTitles = newMeetingRows.map(r => r.title);

      const newLectures = db.prepare(`SELECT COUNT(*) as count FROM lectures WHERE created_at > ?`).get(cleanTs) as any;
      const newLectureRows = db.prepare(`SELECT title, type, date FROM lectures WHERE created_at > ? LIMIT 5`).all(cleanTs) as any[];
      const newLectureTitles = newLectureRows.map(r => r.title);

      const newPayments = db.prepare(`SELECT COUNT(*) as count, COALESCE(SUM(amount), 0) as total FROM payments WHERE created_at > ?`).get(cleanTs) as any;

      const newVotes = db.prepare(`SELECT COUNT(*) as count FROM votes WHERE created_at > ?`).get(cleanTs) as any;
      const newVoteRows = db.prepare(`SELECT title FROM votes WHERE created_at > ? LIMIT 5`).all(cleanTs) as any[];
      const newVoteTitles = newVoteRows.map(r => r.title);

      let newInquiriesCount = 0;
      try {
        const inqRes = db.prepare(`SELECT COUNT(*) as count FROM research_inquiries WHERE created_at > ?`).get(cleanTs) as any;
        newInquiriesCount = inqRes?.count || 0;
      } catch (e) {}

      // Sent emails from activity logs
      let sentEmailsLogsCount = 0;
      try {
        const sentLogs = db.prepare(`
          SELECT COUNT(*) as count 
          FROM activity_logs 
          WHERE (action LIKE '%slanje%' OR action LIKE '%mail%' OR action LIKE '%obavijest%') 
            AND timestamp > ?
        `).get(cleanTs) as any;
        sentEmailsLogsCount = sentLogs?.count || 0;
      } catch (e) {}

      // Pending / unanswered inquiries
      let pendingInquiriesCount = 0;
      try {
        const pInq = db.prepare(`
          SELECT COUNT(*) as count 
          FROM research_inquiries 
          WHERE status IN ('unassigned', 'pending')
        `).get() as any;
        pendingInquiriesCount = pInq?.count || 0;
      } catch (e) {}

      const newMeetingVideos = db.prepare(`SELECT COUNT(*) as count FROM meetings WHERE youtube_url IS NOT NULL AND youtube_url != '' AND created_at > ?`).get(cleanTs) as any;
      const newLectureVideos = db.prepare(`SELECT COUNT(*) as count FROM lectures WHERE youtube_url IS NOT NULL AND youtube_url != '' AND created_at > ?`).get(cleanTs) as any;
      const newVideos = (newMeetingVideos?.count || 0) + (newLectureVideos?.count || 0);

      const newBooks = db.prepare(`SELECT COUNT(*) as count FROM library_books WHERE created_at > ?`).get(cleanTs) as any;
      const updatedBooks = db.prepare(`SELECT COUNT(*) as count FROM library_books WHERE updated_at > ? AND updated_at != created_at`).get(cleanTs) as any;

      const newProjects = db.prepare(`SELECT COUNT(*) as count FROM projects WHERE created_at > ?`).get(cleanTs) as any;
      const newContacts = db.prepare(`SELECT COUNT(*) as count FROM contacts WHERE created_at > ?`).get(cleanTs) as any;
      const newLinks = db.prepare(`SELECT COUNT(*) as count FROM useful_links WHERE created_at > ?`).get(cleanTs) as any;

      // Dopune podataka članova putem personalizirane online forme
      const sinceIso = timestamp.includes('T') ? timestamp : timestamp.replace(' ', 'T') + 'Z';
      const sinceMs = isNaN(new Date(sinceIso).getTime()) ? 0 : new Date(sinceIso).getTime();
      const submittedDataForms: Array<{ id: number; name: string; submittedAt: string; updatedFields: string[] }> = [];
      const viewedDataForms: Array<{ id: number; name: string; viewedAt: string }> = [];
      try {
        const formRows = db.prepare(`
          SELECT id, name, data_form_viewed_at, data_form_submitted_at, data_form_updated_fields
          FROM members
          WHERE role != 'admin' AND (data_form_viewed_at IS NOT NULL OR data_form_submitted_at IS NOT NULL)
        `).all() as any[];

        for (const r of formRows) {
          const subTs = r.data_form_submitted_at ? new Date(r.data_form_submitted_at).getTime() : 0;
          const viewTs = r.data_form_viewed_at ? new Date(r.data_form_viewed_at).getTime() : 0;
          if (subTs && subTs > sinceMs) {
            let fields: string[] = [];
            try {
              fields = r.data_form_updated_fields ? JSON.parse(r.data_form_updated_fields) : [];
            } catch {}
            submittedDataForms.push({
              id: r.id,
              name: r.name,
              submittedAt: r.data_form_submitted_at,
              updatedFields: Array.isArray(fields) ? fields : [],
            });
          } else if (viewTs && viewTs > sinceMs) {
            viewedDataForms.push({
              id: r.id,
              name: r.name,
              viewedAt: r.data_form_viewed_at,
            });
          }
        }
      } catch (e) {}

      const pendingApplications: Array<{
        id: number
        name: string
        email: string
        registryNumber: string
        createdAt: string | null
        paymentsCount: number
      }> = [];
      try {
        const pendingRows = db
          .prepare(
            `SELECT id, name, email, registryNumber, membershipNumber, payments, created_at
             FROM members
             WHERE membership_application_status = 'pending_payment' AND role != 'admin'
             ORDER BY datetime(created_at) DESC, id DESC`
          )
          .all() as any[];

        for (const r of pendingRows) {
          let paymentsList: any[] = [];
          try {
            paymentsList = r.payments ? JSON.parse(r.payments) : [];
          } catch {}
          const paidTableRow = db
            .prepare('SELECT COUNT(*) AS c FROM payments WHERE memberId = ?')
            .get(Number(r.id)) as any;
          const paymentsCount = Math.max(
            Array.isArray(paymentsList) ? paymentsList.length : 0,
            Number(paidTableRow?.c || 0)
          );
          pendingApplications.push({
            id: Number(r.id),
            name: String(r.name || ''),
            email: String(r.email || ''),
            registryNumber: String(r.registryNumber || r.membershipNumber || ''),
            createdAt: r.created_at || null,
            paymentsCount,
          });
        }
      } catch (e) {}

      const totalNew = (newMembers?.count || 0) + 
                       (newMeetings?.count || 0) + 
                       (newLectures?.count || 0) + 
                       (newPayments?.count || 0) + 
                       (newVotes?.count || 0) + 
                       newInquiriesCount + 
                       sentEmailsLogsCount +
                       newVideos + 
                       (newBooks?.count || 0) + 
                       (newProjects?.count || 0) +
                       submittedDataForms.length +
                       viewedDataForms.length;

      return {
        totalNew,
        pendingApplicationsCount: pendingApplications.length,
        pendingApplications,
        newMembers: newMembers?.count || 0,
        newMemberNames,
        newMeetings: newMeetings?.count || 0,
        newMeetingTitles,
        newLectures: newLectures?.count || 0,
        newLectureTitles,
        newPaymentsCount: newPayments?.count || 0,
        newPaymentsTotal: Math.round((newPayments?.total || 0) * 100) / 100,
        newVotesCount: newVotes?.count || 0,
        newVoteTitles,
        newInquiriesCount,
        sentEmailsLogsCount,
        pendingInquiriesCount,
        newVideos,
        newBooks: newBooks?.count || 0,
        updatedBooks: updatedBooks?.count || 0,
        newProjects: newProjects?.count || 0,
        newContacts: newContacts?.count || 0,
        newLinks: newLinks?.count || 0,
        submittedDataForms,
        viewedDataForms,
      };
    } catch (error) {
      console.error('Error in getDashboardSummarySince:', error);
      return {
        totalNew: 0,
        pendingApplicationsCount: 0,
        pendingApplications: [],
        newMembers: 0,
        newMemberNames: [],
        newMeetings: 0,
        newMeetingTitles: [],
        newLectures: 0,
        newLectureTitles: [],
        newPaymentsCount: 0,
        newPaymentsTotal: 0,
        newVotesCount: 0,
        newVoteTitles: [],
        newInquiriesCount: 0,
        sentEmailsLogsCount: 0,
        pendingInquiriesCount: 0,
        newVideos: 0,
        newBooks: 0,
        updatedBooks: 0,
        newProjects: 0,
        newContacts: 0,
        newLinks: 0,
      };
    }
  }
}

export function serializeActivityLog(l: any): any { return { ...l, details: typeof l.details === 'object' ? JSON.stringify(l.details) : l.details } }
export function deserializeActivityLog(l: any): any {
  if (!l) return l
  let details = l.details
  if (details && (details.startsWith('{') || details.startsWith('['))) { try { details = JSON.parse(details) } catch (e) {} }
  return { ...l, details }
}

function parseLib(it: any) {
  if (!it) return it
  let aiFields: string[] = []
  if (Array.isArray(it.ai_enriched_fields)) {
    aiFields = it.ai_enriched_fields
  } else if (typeof it.ai_enriched_fields === 'string' && it.ai_enriched_fields.trim()) {
    try {
      const parsed = JSON.parse(it.ai_enriched_fields)
      if (Array.isArray(parsed)) aiFields = parsed.map(String)
    } catch {}
  }
  let digitalMetadata: Record<string, any> | null = null
  if (it.digital_metadata && typeof it.digital_metadata === 'object') {
    digitalMetadata = it.digital_metadata
  } else if (typeof it.digital_metadata === 'string' && it.digital_metadata.trim()) {
    try {
      const parsedMeta = JSON.parse(it.digital_metadata)
      if (parsedMeta && typeof parsedMeta === 'object' && !Array.isArray(parsedMeta)) {
        digitalMetadata = parsedMeta
      }
    } catch {}
  }
  return {
    ...it,
    attachments: it.attachments ? JSON.parse(it.attachments) : [],
    ai_enriched_fields: aiFields,
    digital_metadata: digitalMetadata,
  }
}

export const LibraryDB = {
  getJournal(id: number): any { return parseLib(db.prepare('SELECT * FROM library_journals WHERE id = ?').get(id)) },
  getAllJournals(s?: string): any[] { const q = s ? db.prepare('SELECT * FROM library_journals WHERE naslov LIKE :s OR napomena LIKE :s ORDER BY id DESC').all({ s: `%${s}%` }) : db.prepare('SELECT * FROM library_journals ORDER BY id DESC').all(); return q.map(parseLib) },
  insertJournal(d: any): number { const data = { ...d, attachments: JSON.stringify(d.attachments || []) }; const cols = Object.keys(data); const vals = cols.map(c => `:${c}`); return db.prepare(`INSERT INTO library_journals (${cols.join(',')}) VALUES (${vals.join(',')})`).run(data).lastInsertRowid as number },
  updateJournal(id: number, d: any): void { const data = { ...d, attachments: JSON.stringify(d.attachments || []) }; const cols = Object.keys(data); const sets = cols.map(c => `${c}=:${c}`); db.prepare(`UPDATE library_journals SET ${sets.join(',')} WHERE id=:id`).run({ ...data, id }) },
  deleteJournal(id: number): void { db.prepare('DELETE FROM library_journals WHERE id = ?').run(id) },
  getBook(id: number): any { return parseLib(db.prepare('SELECT * FROM library_books WHERE id = ?').get(id)) },
  getAllBooks(s?: string, l?: boolean): any[] { let sql = 'SELECT * FROM library_books'; const w: string[] = []; const p: any = {}; if (s) { w.push('(naslov LIKE :s OR autor LIKE :s OR napomena LIKE :s)'); p.s = `%${s}%` }; if (l) { w.push('loan_member_name IS NOT NULL AND loan_member_name != ""') }; if (w.length) sql += ' WHERE ' + w.join(' AND '); return db.prepare(sql + ' ORDER BY naslov ASC').all(p).map(parseLib) },
  insertBook(d: any): number {
    const clean: any = {}
    for (const [k, v] of Object.entries(d || {})) {
      if (v !== undefined) clean[k] = v
    }
    clean.attachments = JSON.stringify(clean.attachments || [])
    if (Array.isArray(clean.ai_enriched_fields)) {
      clean.ai_enriched_fields = JSON.stringify(clean.ai_enriched_fields)
    }
    if (clean.digital_metadata && typeof clean.digital_metadata === 'object') {
      clean.digital_metadata = JSON.stringify(clean.digital_metadata)
    }
    const cols = Object.keys(clean); const vals = cols.map(c => `:${c}`); return db.prepare(`INSERT INTO library_books (${cols.join(',')}) VALUES (${vals.join(',')})`).run(clean).lastInsertRowid as number
  },
  updateBook(id: number, d: any): void {
    const clean: any = {}
    for (const [k, v] of Object.entries(d || {})) {
      if (k !== 'id' && v !== undefined) clean[k] = v
    }
    if (clean.attachments !== undefined) {
      clean.attachments = Array.isArray(clean.attachments) ? JSON.stringify(clean.attachments) : clean.attachments
    }
    if (Array.isArray(clean.ai_enriched_fields)) {
      clean.ai_enriched_fields = JSON.stringify(clean.ai_enriched_fields)
    }
    if (clean.digital_metadata !== undefined && clean.digital_metadata !== null && typeof clean.digital_metadata === 'object') {
      clean.digital_metadata = JSON.stringify(clean.digital_metadata)
    }
    const cols = Object.keys(clean); if (cols.length === 0) return; const sets = cols.map(c => `${c}=:${c}`); db.prepare(`UPDATE library_books SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=:id`).run({ ...clean, id })
  },
  deleteBook(id: number): void {
    try { db.prepare('DELETE FROM digital_book_pages WHERE book_id = ?').run(id) } catch {}
    db.prepare('DELETE FROM library_books WHERE id = ?').run(id)
  }
}

export const ContactsDB = { getAll(): any[] { return db.prepare('SELECT * FROM contacts ORDER BY name ASC').all() }, insert(c: any): number { const cols = Object.keys(c); const vals = cols.map(v => `:${v}`); return db.prepare(`INSERT INTO contacts (${cols.join(',')}) VALUES (${vals.join(',')})`).run(c).lastInsertRowid as number }, update(id: number, c: any): void { const cols = Object.keys(c); const sets = cols.map(v => `${v}=:${v}`); db.prepare(`UPDATE contacts SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=:id`).run({ ...c, id }) }, delete(id: number): void { db.prepare('DELETE FROM contacts WHERE id = ?').run(id) } }
export const LinksDB = { getAll(): any[] { return db.prepare('SELECT * FROM useful_links ORDER BY title ASC').all() }, insert(l: any): number { const cols = Object.keys(l); const vals = cols.map(v => `:${v}`); return db.prepare(`INSERT INTO useful_links (${cols.join(',')}) VALUES (${vals.join(',')})`).run(l).lastInsertRowid as number }, update(id: number, l: any): void { const cols = Object.keys(l); const sets = cols.map(v => `${v}=:${v}`); db.prepare(`UPDATE useful_links SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=:id`).run({ ...l, id }) }, delete(id: number): void { db.prepare('DELETE FROM useful_links WHERE id = ?').run(id) } }
export const ActivityLogDB = { getAll(): any[] { return db.prepare('SELECT * FROM activity_logs ORDER BY timestamp DESC LIMIT 1000').all() }, insert(log: any): number { const { id, ...dataToInsert } = log; const cols = Object.keys(dataToInsert); const vals = cols.map(v => `:${v}`); return db.prepare(`INSERT INTO activity_logs (${cols.join(',')}) VALUES (${vals.join(',')})`).run(dataToInsert).lastInsertRowid as number } }
export const MeetingsDB = {
  getAll(): any[] { return db.prepare('SELECT * FROM meetings ORDER BY date DESC').all() },
  getById(id: number): any { return db.prepare('SELECT * FROM meetings WHERE id = ?').get(id) },
  insert(m: any): number { const cols = Object.keys(m); const vals = cols.map(v => `:${v}`); return db.prepare(`INSERT INTO meetings (${cols.join(',')}) VALUES (${vals.join(',')})`).run(m).lastInsertRowid as number },
  update(id: number, m: any): void { const cols = Object.keys(m); const sets = cols.map(v => `${v}=:${v}`); db.prepare(`UPDATE meetings SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=:id`).run({ ...m, id }) },
  delete(id: number): void { db.prepare('DELETE FROM meetings WHERE id = ?').run(id) }
}
export const AttendanceDB = { getForMeeting(mId: number): any[] { return db.prepare('SELECT * FROM attendance WHERE meeting_id = ?').all(mId) }, set(mId: number, mbId: number, s: string): void { db.prepare('INSERT INTO attendance (meeting_id, member_id, status) VALUES (?,?,?) ON CONFLICT(meeting_id, member_id) DO UPDATE SET status=excluded.status').run(mId, mbId, s) } }
export const VaultDB = { getAll(): any[] { return db.prepare('SELECT * FROM vault ORDER BY title ASC').all() }, insert(a: any): number { const cols = Object.keys(a); const vals = cols.map(v => `:${v}`); return db.prepare(`INSERT INTO vault (${cols.join(',')}) VALUES (${vals.join(',')})`).run(a).lastInsertRowid as number }, update(id: number, a: any): void { const { id: _ignored, ...cleanData } = a; const cols = Object.keys(cleanData); const sets = cols.map(v => `${v}=:${v}`); db.prepare(`UPDATE vault SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=:id`).run({ ...cleanData, id }) }, delete(id: number): void { db.prepare('DELETE FROM vault WHERE id = ?').run(id) } }
export const VotesDB = { 
  getForMeeting(mId: number): any[] { return db.prepare('SELECT * FROM votes WHERE meeting_id = ? ORDER BY created_at DESC').all(mId) }, 
  insert(v: any): number { 
    const data = { 
      ...v, 
      options: typeof v.options !== 'string' ? JSON.stringify(v.options) : v.options,
      target_member_ids: JSON.stringify(v.target_member_ids)
    };
    const cols = Object.keys(data); 
    const vals = cols.map(v => `:${v}`); 
    return db.prepare(`INSERT INTO votes (${cols.join(',')}) VALUES (${vals.join(',')})`).run(data).lastInsertRowid as number 
  }, 
  close(id: number): void { db.prepare("UPDATE votes SET status = 'archived' WHERE id = ?").run(id) }, 
  delete(id: number): void { 
    console.log(`[DB] Deleting vote_results for vote_id: ${id}`)
    db.prepare('DELETE FROM vote_results WHERE vote_id = ?').run(id)
    console.log(`[DB] Deleting vote with id: ${id}`)
    db.prepare('DELETE FROM votes WHERE id = ?').run(id) 
  } 
}
export const VoteResultsDB = { 
  getForVote(vId: number): any[] { 
    return db.prepare(`
      SELECT vr.*, m.name as member_name 
      FROM vote_results vr 
      JOIN members m ON vr.member_id = m.id 
      WHERE vr.vote_id = ?
    `).all(vId) 
  }, 
  vote(vId: number, mbId: number, oIdx: number): void { 
    db.prepare('INSERT INTO vote_results (vote_id, member_id, option_index) VALUES (?,?,?) ON CONFLICT(vote_id, member_id) DO UPDATE SET option_index=excluded.option_index').run(vId, mbId, oIdx) 
  } 
}

export const ExternalLibrariesDB = {
  getAll(): any[] { 
    return db.prepare(`
      SELECT el.*, 
             MAX(lcl.contact_date) as last_contact_date, 
             COUNT(lcl.id) as contact_count 
      FROM external_libraries el 
      LEFT JOIN library_contact_logs lcl ON el.id = lcl.library_id 
      GROUP BY el.id 
      ORDER BY el.naziv ASC
    `).all() 
  },
  getById(id: number): any { return db.prepare('SELECT * FROM external_libraries WHERE id = ?').get(id) },
  insert(l: any): number {
    const cols = Object.keys(l);
    const vals = cols.map(v => `:${v}`);
    return db.prepare(`INSERT INTO external_libraries (${cols.join(',')}) VALUES (${vals.join(',')})`).run(l).lastInsertRowid as number
  },
  update(id: number, l: any): void {
    const cols = Object.keys(l);
    const sets = cols.map(v => `${v}=:${v}`);
    db.prepare(`UPDATE external_libraries SET ${sets.join(',')}, updated_at=CURRENT_TIMESTAMP WHERE id=:id`).run({ ...l, id })
  },
  delete(id: number): void { db.prepare('DELETE FROM external_libraries WHERE id = ?').run(id) },
  
  getContactLogs(libraryId: number): any[] {
    return db.prepare('SELECT * FROM library_contact_logs WHERE library_id = ? ORDER BY contact_date DESC').all(libraryId)
  },
  insertContactLog(log: any): number {
    const cols = Object.keys(log);
    const vals = cols.map(v => `:${v}`);
    return db.prepare(`INSERT INTO library_contact_logs (${cols.join(',')}) VALUES (${vals.join(',')})`).run(log).lastInsertRowid as number
  },
  deleteContactLog(id: number): void {
    db.prepare('DELETE FROM library_contact_logs WHERE id = ?').run(id)
  }
}

import { startBackupScheduler } from './backup-scheduler';
startBackupScheduler();

export const MailSendersDB = {
  recordSender(data: {
    messageId: string
    threadId?: string
    userId?: string
    userName: string
    userRole?: string
    userColor?: string
    actionType?: string
    recipient?: string
    subject?: string
  }) {
    try {
      db.prepare(
        'INSERT INTO mail_senders (message_id, thread_id, user_id, user_name, user_role, user_color, action_type, recipient, subject) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(
        data.messageId,
        data.threadId || null,
        data.userId || null,
        data.userName,
        data.userRole || null,
        data.userColor || null,
        data.actionType || 'send',
        data.recipient || null,
        data.subject || null
      )
    } catch (e) {
      console.error('[MailSendersDB] Error recording mail sender:', e)
    }
  },

  getByMessageIds(ids: string[]): Record<string, { userName: string; userRole?: string; userColor?: string; actionType?: string; sentAt: string }> {
    if (!ids || ids.length === 0) return {}
    try {
      const placeholders = ids.map(() => '?').join(',')
      const rows = db.prepare('SELECT * FROM mail_senders WHERE message_id IN (' + placeholders + ')').all(...ids) as any[]
      const result: Record<string, any> = {}
      for (const r of rows) {
        result[r.message_id] = {
          userName: r.user_name,
          userRole: r.user_role,
          userColor: r.user_color,
          actionType: r.action_type,
          sentAt: r.created_at,
        }
      }
      return result
    } catch (e) {
      console.error('[MailSendersDB] Error fetching senders by msg IDs:', e)
      return {}
    }
  },

  getByThreadIds(ids: string[]): Record<string, Array<{ userName: string; userRole?: string; userColor?: string; actionType?: string; sentAt: string; messageId: string }>> {
    if (!ids || ids.length === 0) return {}
    try {
      const placeholders = ids.map(() => '?').join(',')
      const rows = db.prepare('SELECT * FROM mail_senders WHERE thread_id IN (' + placeholders + ') ORDER BY id ASC').all(...ids) as any[]
      const result: Record<string, any[]> = {}
      for (const r of rows) {
        if (!result[r.thread_id]) result[r.thread_id] = []
        result[r.thread_id].push({
          messageId: r.message_id,
          userName: r.user_name,
          userRole: r.user_role,
          userColor: r.user_color,
          actionType: r.action_type,
          sentAt: r.created_at,
        })
      }
      return result
    } catch (e) {
      console.error('[MailSendersDB] Error fetching senders by thread IDs:', e)
      return {}
    }
  },
}


export const MailReadsDB = {
  recordRead(data: {
    messageId: string
    threadId?: string
    userId?: string
    userName: string
    userRole?: string
  }) {
    try {
      db.prepare(
        'INSERT OR IGNORE INTO mail_reads (message_id, thread_id, user_id, user_name, user_role) VALUES (?, ?, ?, ?, ?)'
      ).run(
        data.messageId,
        data.threadId || null,
        data.userId || null,
        data.userName,
        data.userRole || null
      )
    } catch (e) {
      console.error('[MailReadsDB] Error recording mail read:', e)
    }
  },

  getByMessageIds(ids: string[]): Record<string, Array<{ userName: string; userRole?: string; readAt: string }>> {
    if (!ids || ids.length === 0) return {}
    try {
      const placeholders = ids.map(() => '?').join(',')
      const rows = db.prepare('SELECT * FROM mail_reads WHERE message_id IN (' + placeholders + ') ORDER BY id ASC').all(...ids) as any[]
      const result: Record<string, any[]> = {}
      for (const r of rows) {
        if (!result[r.message_id]) result[r.message_id] = []
        result[r.message_id].push({
          userName: r.user_name,
          userRole: r.user_role,
          readAt: r.read_at,
        })
      }
      return result
    } catch (e) {
      console.error('[MailReadsDB] Error fetching reads by msg IDs:', e)
      return {}
    }
  },

  getByThreadIds(ids: string[]): Record<string, Array<{ userName: string; userRole?: string; readAt: string; messageId: string }>> {
    if (!ids || ids.length === 0) return {}
    try {
      const placeholders = ids.map(() => '?').join(',')
      const rows = db.prepare('SELECT * FROM mail_reads WHERE thread_id IN (' + placeholders + ') ORDER BY id ASC').all(...ids) as any[]
      const result: Record<string, any[]> = {}
      for (const r of rows) {
        if (!result[r.thread_id]) result[r.thread_id] = []
        result[r.thread_id].push({
          messageId: r.message_id,
          userName: r.user_name,
          userRole: r.user_role,
          readAt: r.read_at,
        })
      }
      return result
    } catch (e) {
      console.error('[MailReadsDB] Error fetching reads by thread IDs:', e)
      return {}
    }
  },
}

function parsePositivePageNumber(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0
  if (typeof val === 'number') {
    return Number.isFinite(val) && val > 0 ? Math.trunc(val) : 0
  }
  const str = String(val).trim()
  if (!str) return 0
  const normalizedThousands = str.replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2')
  if (/^\d+$/.test(normalizedThousands)) {
    const n = Number.parseInt(normalizedThousands, 10)
    return Number.isFinite(n) && n > 0 ? n : 0
  }
  const matches = normalizedThousands.match(/\d+/g)
  if (!matches) return 0
  let maxVal = 0
  for (const m of matches) {
    const n = Number.parseInt(m, 10)
    if (Number.isFinite(n) && n > maxVal && n < 100000) {
      maxVal = n
    }
  }
  return maxVal
}

function parseBookDigitalMetadata(row: any): Record<string, any> | null {
  if (row?.digital_metadata && typeof row.digital_metadata === 'object') {
    return row.digital_metadata
  }
  if (typeof row?.digital_metadata === 'string' && row.digital_metadata.trim()) {
    try {
      const parsed = JSON.parse(row.digital_metadata)
      if (parsed && typeof parsed === 'object') return parsed
    } catch {}
  }
  return null
}

function resolveBookScannedPageCount(row: any): number {
  const candidates: number[] = []
  candidates.push(parsePositivePageNumber(row?.digital_page_count))
  candidates.push(parsePositivePageNumber(row?.stranice))

  const meta = parseBookDigitalMetadata(row)
  if (meta) {
    const sources: Array<Record<string, any>> = [meta]
    if (meta.google_custom_metadata && typeof meta.google_custom_metadata === 'object') {
      sources.push(meta.google_custom_metadata)
    }
    const keys = [
      'source_pages',
      'sourcePages',
      'izvorne_stranice',
      'original_pages',
      'originalPages',
      'pdf_page_count',
      'pdfPageCount',
      'pdf_pages',
      'pdfPages',
      'scanned_pages',
      'scannedPages',
      'total_pages',
      'totalPages',
      'page_count',
      'pageCount',
      'pages_count',
      'pagesCount',
      'pages',
      'num_pages',
      'numPages',
      'broj_stranica',
      'stranice',
    ]
    for (const src of sources) {
      for (const k of keys) {
        candidates.push(parsePositivePageNumber(src[k]))
      }
      for (const [k, v] of Object.entries(src)) {
        if (/(page|stran)/i.test(k) && !/ocr/i.test(k)) {
          candidates.push(parsePositivePageNumber(v))
        }
      }
    }
  }

  return candidates.reduce((max, cur) => (cur > max ? cur : max), 0)
}

function resolveBookOcrPageCount(row: any): number {
  const meta = parseBookDigitalMetadata(row)
  if (!meta) return 0
  const candidates: number[] = []
  const sources: Array<Record<string, any>> = [meta]
  if (meta.google_custom_metadata && typeof meta.google_custom_metadata === 'object') {
    sources.push(meta.google_custom_metadata)
  }
  const keys = [
    'ocr_pages',
    'ocrPages',
    'ocr_page_count',
    'ocrPageCount',
    'ocr_stranice',
    'indexed_pages',
    'processed_pages',
  ]
  for (const src of sources) {
    for (const k of keys) {
      candidates.push(parsePositivePageNumber(src[k]))
    }
  }
  return candidates.reduce((max, cur) => (cur > max ? cur : max), 0)
}

export interface ScannerLibraryStatsOverride {
  totalSourcePages: number
  totalOcrPages: number
  totalBooks?: number | null
  source?: string | null
  updatedAt?: string | null
}

export const DigitalLibraryTelemetryDB = {
  getScannerStatsOverride(): ScannerLibraryStatsOverride | null {
    try {
      const row = db
        .prepare('SELECT digital_library_stats FROM settings WHERE id = 1 LIMIT 1')
        .get() as { digital_library_stats?: string | null } | undefined
      const raw = row?.digital_library_stats
      if (!raw || !String(raw).trim()) {
        return {
          totalSourcePages: 29910,
          totalOcrPages: 29304,
          source: 'scanner_baseline',
          updatedAt: null,
        }
      }
      const parsed = JSON.parse(String(raw))
      const totalSourcePages = parsePositivePageNumber(parsed?.totalSourcePages)
      const totalOcrPages = parsePositivePageNumber(parsed?.totalOcrPages)
      return {
        totalSourcePages,
        totalOcrPages,
        totalBooks:
          parsed?.totalBooks !== undefined && parsed?.totalBooks !== null
            ? Number(parsed.totalBooks)
            : null,
        source: parsed?.source ? String(parsed.source) : null,
        updatedAt: parsed?.updatedAt ? String(parsed.updatedAt) : null,
      }
    } catch {
      return {
        totalSourcePages: 29910,
        totalOcrPages: 29304,
        source: 'scanner_baseline',
        updatedAt: null,
      }
    }
  },

  setScannerStatsOverride(patch: {
    totalSourcePages?: number | null
    totalOcrPages?: number | null
    totalBooks?: number | null
    source?: string | null
  }): ScannerLibraryStatsOverride {
    const prev = this.getScannerStatsOverride() || {
      totalSourcePages: 29910,
      totalOcrPages: 29304,
    }
    const next: ScannerLibraryStatsOverride = {
      totalSourcePages:
        patch.totalSourcePages !== undefined && patch.totalSourcePages !== null
          ? Math.max(0, Math.trunc(Number(patch.totalSourcePages) || 0))
          : prev.totalSourcePages,
      totalOcrPages:
        patch.totalOcrPages !== undefined && patch.totalOcrPages !== null
          ? Math.max(0, Math.trunc(Number(patch.totalOcrPages) || 0))
          : prev.totalOcrPages,
      totalBooks:
        patch.totalBooks !== undefined ? patch.totalBooks : (prev.totalBooks ?? null),
      source: patch.source || 'manual_or_sync',
      updatedAt: new Date().toISOString(),
    }
    const serialized = JSON.stringify(next)
    const info = db
      .prepare('UPDATE settings SET digital_library_stats = ? WHERE id = 1')
      .run(serialized)
    if (info.changes === 0) {
      db.prepare('INSERT OR IGNORE INTO settings (id, digital_library_stats) VALUES (1, ?)').run(
        serialized
      )
    }
    return next
  },

  getPublicLibraryStats(): {
    totalBooks: number
    totalScannedPages: number
    totalSourcePages: number
    totalOcrPages: number
    catalogScannedPages: number
    booksWithPageCount: number
    booksMissingPageCount: number
  } {
    try {
      const rows = db
        .prepare(
          `SELECT
             id, is_digital, is_digitized, is_scanned,
             stranice, digital_page_count, google_file_search_doc_name, digital_metadata
           FROM library_books
           WHERE COALESCE(is_digital, 0) = 1
              OR TRIM(COALESCE(google_file_search_doc_name, '')) != ''
              OR COALESCE(is_digitized, 0) = 1
              OR COALESCE(is_scanned, 0) = 1`
        )
        .all() as any[]

      const strictDigitalRows = rows.filter(
        (r) =>
          Number(r.is_digital || 0) === 1 ||
          String(r.google_file_search_doc_name || '').trim() !== ''
      )
      const activeSet = strictDigitalRows.length > 0 ? strictDigitalRows : rows

      let catalogScannedPages = 0
      let catalogOcrPages = 0
      let booksWithPageCount = 0
      let booksMissingPageCount = 0

      for (const row of rows) {
        const pages = resolveBookScannedPageCount(row)
        const ocr = resolveBookOcrPageCount(row)
        if (pages > 0) {
          catalogScannedPages += pages
          booksWithPageCount += 1
        } else {
          booksMissingPageCount += 1
        }
        if (ocr > 0) {
          catalogOcrPages += ocr
        }
      }

      const scannerOverride = this.getScannerStatsOverride()
      const totalSourcePages = Math.max(
        catalogScannedPages,
        scannerOverride?.totalSourcePages || 0
      )
      const totalOcrPages = Math.max(
        catalogOcrPages,
        scannerOverride?.totalOcrPages || 0
      )
      const totalScannedPages = Math.max(totalSourcePages, totalOcrPages)

      return {
        totalBooks: activeSet.length,
        totalScannedPages,
        totalSourcePages,
        totalOcrPages,
        catalogScannedPages,
        booksWithPageCount,
        booksMissingPageCount,
      }
    } catch {
      return {
        totalBooks: 0,
        totalScannedPages: 29910,
        totalSourcePages: 29910,
        totalOcrPages: 29304,
        catalogScannedPages: 0,
        booksWithPageCount: 0,
        booksMissingPageCount: 0,
      }
    }
  },

  insertSearchHistory(entry: {
    userId: string
    userName: string
    userEmail?: string | null
    userRole?: string
    query: string
    googleDocName?: string | null
    filteredBookTitle?: string | null
    sourcesCount?: number
    tookMs?: number
    modelUsed?: string | null
    answerPreview?: string | null
  }) {
    try {
      const res = db
        .prepare(
          `INSERT INTO digital_library_search_history (
             user_id, user_name, user_email, user_role, query,
             google_doc_name, filtered_book_title, sources_count, took_ms, model_used, answer_preview, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          String(entry.userId || 'unknown'),
          String(entry.userName || 'Korisnik'),
          entry.userEmail ? String(entry.userEmail) : null,
          String(entry.userRole || 'member'),
          String(entry.query || '').trim(),
          entry.googleDocName || null,
          entry.filteredBookTitle || null,
          Number(entry.sourcesCount || 0),
          Number(entry.tookMs || 0),
          entry.modelUsed || null,
          entry.answerPreview ? String(entry.answerPreview).slice(0, 600) : null,
          new Date().toISOString()
        )
      return Number(res.lastInsertRowid || 0)
    } catch (e) {
      console.error('[DigitalLibraryTelemetryDB] insertSearchHistory error:', e)
      return 0
    }
  },

  listSearchHistory(options?: { limit?: number; search?: string }) {
    try {
      const limit = Math.min(Math.max(Number(options?.limit || 100), 1), 500)
      const q = (options?.search || '').trim()
      if (q) {
        const pattern = `%${q}%`
        return db
          .prepare(
            `SELECT * FROM digital_library_search_history
             WHERE query LIKE ? OR user_name LIKE ? OR user_email LIKE ? OR COALESCE(filtered_book_title, '') LIKE ?
             ORDER BY datetime(created_at) DESC, id DESC
             LIMIT ?`
          )
          .all(pattern, pattern, pattern, pattern, limit) as any[]
      }
      return db
        .prepare(
          `SELECT * FROM digital_library_search_history
           ORDER BY datetime(created_at) DESC, id DESC
           LIMIT ?`
        )
        .all(limit) as any[]
    } catch (e) {
      console.error('[DigitalLibraryTelemetryDB] listSearchHistory error:', e)
      return []
    }
  },

  getSearchStats() {
    try {
      const todayPrefix = new Date().toISOString().slice(0, 10)
      const totals = db
        .prepare(
          `SELECT
             COUNT(*) AS totalSearches,
             COUNT(DISTINCT COALESCE(NULLIF(TRIM(user_email), ''), user_id)) AS uniqueSearchers
           FROM digital_library_search_history`
        )
        .get() as any
      const todayRow = db
        .prepare(
          `SELECT COUNT(*) AS searchesToday
           FROM digital_library_search_history
           WHERE created_at LIKE ?`
        )
        .get(`${todayPrefix}%`) as any
      return {
        totalSearches: Number(totals?.totalSearches || 0),
        uniqueSearchers: Number(totals?.uniqueSearchers || 0),
        searchesToday: Number(todayRow?.searchesToday || 0),
      }
    } catch {
      return { totalSearches: 0, uniqueSearchers: 0, searchesToday: 0 }
    }
  },

  upsertPresence(data: {
    sessionKey: string
    userId: string
    userName: string
    userEmail?: string | null
    userRole?: string
    status?: 'browsing' | 'searching'
    currentQuery?: string | null
    lastQuery?: string | null
  }) {
    const key = String(data.sessionKey || '').trim().slice(0, 120)
    if (!key) return
    const now = new Date().toISOString()
    try {
      const existing = db
        .prepare('SELECT session_key, connected_at, last_query FROM digital_library_presence WHERE session_key = ?')
        .get(key) as any
      const status = data.status === 'searching' ? 'searching' : 'browsing'
      const currentQuery =
        data.currentQuery !== undefined ? data.currentQuery : status === 'browsing' ? null : null
      const lastQuery =
        data.lastQuery !== undefined && data.lastQuery !== null
          ? data.lastQuery
          : existing?.last_query || null

      if (existing) {
        db.prepare(
          `UPDATE digital_library_presence
           SET user_id = ?, user_name = ?, user_email = ?, user_role = ?,
               status = ?, current_query = ?, last_query = ?, last_seen_at = ?
           WHERE session_key = ?`
        ).run(
          String(data.userId || 'unknown'),
          String(data.userName || 'Korisnik'),
          data.userEmail ? String(data.userEmail) : null,
          String(data.userRole || 'member'),
          status,
          currentQuery,
          lastQuery,
          now,
          key
        )
      } else {
        db.prepare(
          `INSERT INTO digital_library_presence (
             session_key, user_id, user_name, user_email, user_role,
             status, current_query, last_query, connected_at, last_seen_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          key,
          String(data.userId || 'unknown'),
          String(data.userName || 'Korisnik'),
          data.userEmail ? String(data.userEmail) : null,
          String(data.userRole || 'member'),
          status,
          currentQuery,
          lastQuery,
          now,
          now
        )
      }

      // Očisti vrlo stare neaktivne zapise (> 24 sata)
      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
      db.prepare('DELETE FROM digital_library_presence WHERE last_seen_at < ?').run(dayAgo)
    } catch (e) {
      console.error('[DigitalLibraryTelemetryDB] upsertPresence error:', e)
    }
  },

  removePresence(sessionKey: string) {
    const key = String(sessionKey || '').trim()
    if (!key) return
    try {
      db.prepare('DELETE FROM digital_library_presence WHERE session_key = ?').run(key)
    } catch {}
  },

  listActivePresence(withinSeconds = 75) {
    try {
      const cutoff = new Date(Date.now() - withinSeconds * 1000).toISOString()
      return db
        .prepare(
          `SELECT * FROM digital_library_presence
           WHERE last_seen_at >= ?
           ORDER BY CASE WHEN status = 'searching' THEN 0 ELSE 1 END, last_seen_at DESC`
        )
        .all(cutoff) as any[]
    } catch (e) {
      console.error('[DigitalLibraryTelemetryDB] listActivePresence error:', e)
      return []
    }
  },
}

const FTS_CROATIAN_STOP_WORDS = new Set([
  'gdje', 'se', 'spominje', 'spominju', 'prezime', 'prezimena', 'ime', 'imena',
  'u', 'o', 'za', 'je', 'su', 'koje', 'koji', 'koja', 'knjige', 'knjiga', 'knjizi',
  'ima', 'li', 'tko', 'sto', 'šta', 'sta', 'na', 'iz', 'od', 'do', 'po', 'sa', 's',
  'ili', 'da', 'ne', 'te', 'kao', 'sve', 'mi', 'recite', 'pronadi', 'pronađi',
  'trazi', 'traži', 'podatak', 'podatke', 'mjesto', 'mjestu',
])

function buildFtsTokenExpr(rawToken: string): string | null {
  const clean = rawToken.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase()
  if (clean.length < 2) return null

  const variants = new Set<string>([clean])
  if (clean.includes('đ')) {
    variants.add(clean.replace(/đ/g, 'd'))
    variants.add(clean.replace(/đ/g, 'dj'))
  }
  if (clean.includes('dj')) {
    variants.add(clean.replace(/dj/g, 'đ'))
  }

  const terms = Array.from(variants).map((v) => `"${v}"*`)
  return terms.length > 1 ? `(${terms.join(' OR ')})` : terms[0]
}

function extractFtsTerms(rawQuery: string): string[] {
  const matches = String(rawQuery || '').match(/[\p{L}\p{N}]+/gu) || []
  const lowered = matches.map((t) => t.toLowerCase()).filter((t) => t.length >= 2)
  const filtered = lowered.filter((t) => !FTS_CROATIAN_STOP_WORDS.has(t))
  const chosen = filtered.length > 0 ? filtered : lowered
  const unique = Array.from(new Set(chosen)).slice(0, 8)
  return unique
    .map((t) => buildFtsTokenExpr(t))
    .filter((expr): expr is string => Boolean(expr))
}

export interface DigitalBookPageInput {
  pdf_page: number
  printed_page_label: string
  content: string
}

export interface DigitalBookPageHit {
  pageId: number
  bookId: number
  pdfPage: number
  printedPageLabel: string
  snippet: string
  rank: number
}

export const DigitalBookPagesDB = {
  replaceBookPages(
    bookId: number,
    pages: DigitalBookPageInput[]
  ): { savedPages: number; nonEmptyPages: number } {
    const deduped = new Map<number, DigitalBookPageInput>()
    for (const p of pages) {
      const pdfPage = Math.trunc(Number(p.pdf_page))
      if (!Number.isFinite(pdfPage) || pdfPage < 1) continue
      deduped.set(pdfPage, {
        pdf_page: pdfPage,
        printed_page_label: String(p.printed_page_label ?? '').trim(),
        content: String(p.content ?? '').trim(),
      })
    }

    const sorted = Array.from(deduped.values()).sort((a, b) => a.pdf_page - b.pdf_page)
    let nonEmptyPages = 0

    const tx = db.transaction((targetBookId: number, rows: DigitalBookPageInput[]) => {
      db.prepare('DELETE FROM digital_book_pages WHERE book_id = ?').run(targetBookId)
      const insertStmt = db.prepare(`
        INSERT INTO digital_book_pages (book_id, pdf_page, printed_page_label, content, updated_at)
        VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
      `)
      for (const row of rows) {
        if (row.content.length > 0) nonEmptyPages += 1
        insertStmt.run(targetBookId, row.pdf_page, row.printed_page_label, row.content)
      }
    })

    tx(bookId, sorted)
    return { savedPages: sorted.length, nonEmptyPages }
  },

  countPagesForBook(bookId: number): number {
    try {
      const row = db
        .prepare('SELECT COUNT(*) AS c FROM digital_book_pages WHERE book_id = ?')
        .get(bookId) as { c?: number } | undefined
      return Number(row?.c || 0)
    } catch {
      return 0
    }
  },

  getTotalIndexedPages(): number {
    try {
      const row = db
        .prepare('SELECT COUNT(*) AS c FROM digital_book_pages')
        .get() as { c?: number } | undefined
      return Number(row?.c || 0)
    } catch {
      return 0
    }
  },

  searchPages(
    rawQuery: string,
    options?: { limit?: number; bookId?: number }
  ): { hits: DigitalBookPageHit[]; totalMatches: number } {
    const terms = extractFtsTerms(rawQuery)
    if (terms.length === 0) {
      return { hits: [], totalMatches: 0 }
    }

    const limit = Math.min(Math.max(Math.trunc(options?.limit ?? 120), 1), 300)
    const bookId =
      typeof options?.bookId === 'number' && Number.isFinite(options.bookId) && options.bookId > 0
        ? Math.trunc(options.bookId)
        : null

    const runFts = (matchExpr: string): { hits: DigitalBookPageHit[]; totalMatches: number } => {
      const whereBook = bookId !== null ? 'AND p.book_id = ?' : ''
      const paramsList: any[] = bookId !== null ? [matchExpr, bookId, limit] : [matchExpr, limit]
      const countParams: any[] = bookId !== null ? [matchExpr, bookId] : [matchExpr]

      const rows = db
        .prepare(
          `SELECT
             p.id AS pageId,
             p.book_id AS bookId,
             p.pdf_page AS pdfPage,
             p.printed_page_label AS printedPageLabel,
             snippet(digital_book_pages_fts, 0, '«', '»', '…', 20) AS snippet,
             bm25(digital_book_pages_fts) AS rank
           FROM digital_book_pages_fts
           JOIN digital_book_pages p ON p.id = digital_book_pages_fts.rowid
           WHERE digital_book_pages_fts MATCH ?
             ${whereBook}
           ORDER BY bm25(digital_book_pages_fts) ASC, p.pdf_page ASC
           LIMIT ?`
        )
        .all(...paramsList) as any[]

      const countRow = db
        .prepare(
          `SELECT COUNT(*) AS c
           FROM digital_book_pages_fts
           JOIN digital_book_pages p ON p.id = digital_book_pages_fts.rowid
           WHERE digital_book_pages_fts MATCH ?
             ${whereBook}`
        )
        .get(...countParams) as { c?: number } | undefined

      return {
        hits: rows.map((r) => ({
          pageId: Number(r.pageId),
          bookId: Number(r.bookId),
          pdfPage: Number(r.pdfPage),
          printedPageLabel: String(r.printedPageLabel || '').trim(),
          snippet: String(r.snippet || '').trim(),
          rank: Number(r.rank || 0),
        })),
        totalMatches: Number(countRow?.c || rows.length),
      }
    }

    try {
      const andExpr = terms.join(' AND ')
      const primary = runFts(andExpr)
      if (primary.hits.length > 0 || terms.length < 2) {
        return primary
      }
      const orExpr = terms.join(' OR ')
      return runFts(orExpr)
    } catch (e) {
      console.error('[DigitalBookPagesDB] searchPages error:', e)
      return { hits: [], totalMatches: 0 }
    }
  },
}
