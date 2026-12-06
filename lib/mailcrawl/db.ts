import 'server-only'
import Database from 'better-sqlite3'
import path from 'path'
import fs from 'fs'
import type { Lead, SentRegistryItem, CampaignSettings, OptOutItem } from './types'
import { getMailcrawlDbPath as resolveCentralMailcrawlDbPath } from '@/lib/db-path'
import { getDoNotContactEmailSet, getActiveMemberEmailSet } from '@/lib/do-not-contact'
import { computeLeadQuality } from './scoring'

export function getMailcrawlDbPath(): string {
  if (process.env.MAILCRAWL_DATABASE_PATH) {
    return process.env.MAILCRAWL_DATABASE_PATH
  }
  return resolveCentralMailcrawlDbPath()
}

const dbPath = getMailcrawlDbPath()
const dbDir = path.dirname(dbPath)
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true })
}

// Automatically migrate from legacy path if exists
const legacyPath = path.join(process.cwd(), 'data', 'mailcrawl.db')
if (dbPath !== legacyPath && fs.existsSync(legacyPath) && !fs.existsSync(dbPath)) {
  try {
    fs.copyFileSync(legacyPath, dbPath)
    console.log(`[Mailcrawl DB] Uspješno migrirana baza donacija u persistentni direktorij: ${dbPath}`)
  } catch (e: any) {
    console.warn(`[Mailcrawl DB] Upozorenje pri migraciji legacy baze:`, e.message)
  }
}

const globalForMailcrawlDb = globalThis as unknown as {
  __mailcrawlDb?: Database.Database
  __mailcrawlDbInitialized?: boolean
}

function getMailcrawlDatabase(): Database.Database {
  if (globalForMailcrawlDb.__mailcrawlDb) {
    return globalForMailcrawlDb.__mailcrawlDb
  }
  const instance = new Database(dbPath)
  try { instance.pragma('busy_timeout = 8000') } catch {}
  try { instance.pragma('journal_mode = WAL') } catch {}
  try { instance.pragma('synchronous = NORMAL') } catch {}
  try { instance.pragma('temp_store = MEMORY') } catch {}
  try { instance.pragma('cache_size = -16000') } catch {}
  globalForMailcrawlDb.__mailcrawlDb = instance
  return instance
}

export const db = getMailcrawlDatabase()

// Initialize schema (guarded against parallel Next.js build worker contention on Windows)
if (!globalForMailcrawlDb.__mailcrawlDbInitialized) {
  try {
    db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER DEFAULT NULL,
      name TEXT NOT NULL,
      name_norm TEXT DEFAULT '',
      entity_type TEXT DEFAULT 'tvrtka',
      oib TEXT DEFAULT '',
      city TEXT DEFAULT '',
      address TEXT DEFAULT '',
      website TEXT DEFAULT '',
      domain_norm TEXT DEFAULT '',
      email TEXT DEFAULT '',
      email_norm TEXT DEFAULT '',
      all_emails TEXT DEFAULT '[]',
      phone TEXT DEFAULT '',
      contact_person TEXT DEFAULT '',
      contact_role TEXT DEFAULT '',
      activity_category TEXT DEFAULT '',
      activity_summary TEXT DEFAULT '',
      raw_scraped_text TEXT DEFAULT '',
      source TEXT DEFAULT '',
      source_url TEXT DEFAULT '',
      email_subject TEXT DEFAULT '',
      email_body TEXT DEFAULT '',
      ai_personalization_note TEXT DEFAULT '',
      status TEXT DEFAULT 'new',
      sent_at TEXT DEFAULT '',
      donated_at TEXT DEFAULT '',
      donated_amount TEXT DEFAULT '',
      donation_note TEXT DEFAULT '',
      thank_you_sent_at TEXT DEFAULT '',
      thank_you_sent_to TEXT DEFAULT '',
      thank_you_count INTEGER DEFAULT 0,
      thank_you_subject TEXT DEFAULT '',
      thank_you_body TEXT DEFAULT '',
      error_message TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_leads_email_norm ON leads(email_norm);
    CREATE INDEX IF NOT EXISTS idx_leads_domain_norm ON leads(domain_norm);
    CREATE INDEX IF NOT EXISTS idx_leads_oib ON leads(oib);
    CREATE INDEX IF NOT EXISTS idx_leads_status ON leads(status);

    CREATE TABLE IF NOT EXISTS search_query_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      query TEXT NOT NULL,
      query_norm TEXT NOT NULL,
      city TEXT DEFAULT '',
      entity_type TEXT DEFAULT 'all',
      source TEXT DEFAULT 'registar',
      found_count INTEGER DEFAULT 0,
      inserted_count INTEGER DEFAULT 0,
      searched_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_search_query_norm ON search_query_history(query_norm);

    CREATE TABLE IF NOT EXISTS sent_registry (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email_norm TEXT UNIQUE,
      member_id INTEGER DEFAULT NULL,
      domain_norm TEXT DEFAULT '',
      oib TEXT DEFAULT '',
      company_name TEXT DEFAULT '',
      subject TEXT DEFAULT '',
      body TEXT DEFAULT '',
      sent_at TEXT DEFAULT (datetime('now', 'localtime')),
      sent_at_iso TEXT DEFAULT '',
      thank_you_sent_at TEXT DEFAULT '',
      thank_you_sent_to TEXT DEFAULT '',
      thank_you_count INTEGER DEFAULT 0,
      thank_you_subject TEXT DEFAULT '',
      thank_you_body TEXT DEFAULT ''
    );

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

    CREATE TABLE IF NOT EXISTS api_usage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      operation TEXT DEFAULT '',
      model TEXT DEFAULT '',
      credits REAL DEFAULT 1,
      input_tokens INTEGER DEFAULT 0,
      output_tokens INTEGER DEFAULT 0,
      status_code INTEGER DEFAULT 200,
      success INTEGER DEFAULT 1,
      error_message TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      created_at_iso TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_api_usage_provider_iso ON api_usage_logs(provider, created_at_iso);
  `)
    globalForMailcrawlDb.__mailcrawlDbInitialized = true
  } catch (initErr: any) {
    console.warn('[Mailcrawl DB] Upozorenje pri inicijalizaciji sheme:', initErr?.message || initErr)
  }
}

// Safe column migrations for existing databases
try {
  const cols = db.pragma('table_info(leads)') as any[]
  if (Array.isArray(cols)) {
    const colNames = cols.map((c: any) => c.name)
    if (!colNames.includes('donated_at')) {
      db.prepare('ALTER TABLE leads ADD COLUMN donated_at TEXT DEFAULT ""').run()
    }
    if (!colNames.includes('donated_amount')) {
      db.prepare('ALTER TABLE leads ADD COLUMN donated_amount TEXT DEFAULT ""').run()
    }
    if (!colNames.includes('donation_note')) {
      db.prepare('ALTER TABLE leads ADD COLUMN donation_note TEXT DEFAULT ""').run()
    }
    if (!colNames.includes('send_count')) {
      db.prepare('ALTER TABLE leads ADD COLUMN send_count INTEGER DEFAULT 0').run()
    }
    if (!colNames.includes('sent_history')) {
      db.prepare('ALTER TABLE leads ADD COLUMN sent_history TEXT DEFAULT "[]"').run()
    }
    if (!colNames.includes('is_invalid_email')) {
      db.prepare('ALTER TABLE leads ADD COLUMN is_invalid_email INTEGER DEFAULT 0').run()
    }
    if (!colNames.includes('invalid_reason')) {
      db.prepare('ALTER TABLE leads ADD COLUMN invalid_reason TEXT DEFAULT ""').run()
    }
    if (!colNames.includes('name_norm')) {
      db.prepare('ALTER TABLE leads ADD COLUMN name_norm TEXT DEFAULT ""').run()
    }
    if (!colNames.includes('thank_you_sent_at')) {
      db.prepare('ALTER TABLE leads ADD COLUMN thank_you_sent_at TEXT DEFAULT ""').run()
    }
    if (!colNames.includes('thank_you_sent_to')) {
      db.prepare('ALTER TABLE leads ADD COLUMN thank_you_sent_to TEXT DEFAULT ""').run()
    }
    if (!colNames.includes('thank_you_count')) {
      db.prepare('ALTER TABLE leads ADD COLUMN thank_you_count INTEGER DEFAULT 0').run()
    }
    if (!colNames.includes('thank_you_subject')) {
      db.prepare('ALTER TABLE leads ADD COLUMN thank_you_subject TEXT DEFAULT ""').run()
    }
    if (!colNames.includes('thank_you_body')) {
      db.prepare('ALTER TABLE leads ADD COLUMN thank_you_body TEXT DEFAULT ""').run()
    }
    if (!colNames.includes('member_id')) {
      db.prepare('ALTER TABLE leads ADD COLUMN member_id INTEGER DEFAULT NULL').run()
    }
    if (!colNames.includes('quality_score')) {
      db.prepare('ALTER TABLE leads ADD COLUMN quality_score INTEGER DEFAULT 0').run()
    }
    if (!colNames.includes('quality_tier')) {
      db.prepare("ALTER TABLE leads ADD COLUMN quality_tier TEXT DEFAULT 'B'").run()
    }
    if (!colNames.includes('is_hrd_member')) {
      db.prepare('ALTER TABLE leads ADD COLUMN is_hrd_member INTEGER DEFAULT 0').run()
    }
    if (!colNames.includes('campaign_tag')) {
      db.prepare("ALTER TABLE leads ADD COLUMN campaign_tag TEXT DEFAULT ''").run()
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_leads_name_norm ON leads(name_norm)')
  db.exec('CREATE INDEX IF NOT EXISTS idx_leads_member_id ON leads(member_id)')
  db.exec('CREATE INDEX IF NOT EXISTS idx_leads_quality_tier ON leads(quality_tier)')

  const sentCols = db.pragma('table_info(sent_registry)') as any[]
  if (Array.isArray(sentCols)) {
    const sentColNames = sentCols.map((c: any) => c.name)
    if (!sentColNames.includes('sent_at_iso')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN sent_at_iso TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('lead_id')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN lead_id INTEGER DEFAULT 0').run()
    }
    if (!sentColNames.includes('recipient_email')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN recipient_email TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('contact_person')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN contact_person TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('send_count')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN send_count INTEGER DEFAULT 1').run()
    }
    if (!sentColNames.includes('sent_history')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN sent_history TEXT DEFAULT "[]"').run()
    }
    if (!sentColNames.includes('donated_at')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN donated_at TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('donated_amount')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN donated_amount TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('donor_name')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN donor_name TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('donation_note')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN donation_note TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('status')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN status TEXT DEFAULT "sent"').run()
    }
    if (!sentColNames.includes('is_invalid_email')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN is_invalid_email INTEGER DEFAULT 0').run()
    }
    if (!sentColNames.includes('invalid_reason')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN invalid_reason TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('thank_you_sent_at')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN thank_you_sent_at TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('thank_you_sent_to')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN thank_you_sent_to TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('thank_you_count')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN thank_you_count INTEGER DEFAULT 0').run()
    }
    if (!sentColNames.includes('thank_you_subject')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN thank_you_subject TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('thank_you_body')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN thank_you_body TEXT DEFAULT ""').run()
    }
    if (!sentColNames.includes('member_id')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN member_id INTEGER DEFAULT NULL').run()
    }
    if (!sentColNames.includes('followup_stage')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN followup_stage INTEGER DEFAULT 0').run()
    }
    if (!sentColNames.includes('last_sent_at_iso')) {
      db.prepare("ALTER TABLE sent_registry ADD COLUMN last_sent_at_iso TEXT DEFAULT ''").run()
    }
    if (!sentColNames.includes('delivery_status')) {
      db.prepare("ALTER TABLE sent_registry ADD COLUMN delivery_status TEXT DEFAULT 'sent'").run()
    }
    if (!sentColNames.includes('payment_method')) {
      db.prepare("ALTER TABLE sent_registry ADD COLUMN payment_method TEXT DEFAULT ''").run()
    }
    if (!sentColNames.includes('receipt_issued')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN receipt_issued INTEGER DEFAULT 0').run()
    }
    if (!sentColNames.includes('public_ack_consent')) {
      db.prepare('ALTER TABLE sent_registry ADD COLUMN public_ack_consent INTEGER DEFAULT 0').run()
    }
    if (!sentColNames.includes('campaign_tag')) {
      db.prepare("ALTER TABLE sent_registry ADD COLUMN campaign_tag TEXT DEFAULT ''").run()
    }
    if (!sentColNames.includes('followup_subject')) {
      db.prepare("ALTER TABLE sent_registry ADD COLUMN followup_subject TEXT DEFAULT ''").run()
    }
    if (!sentColNames.includes('followup_body')) {
      db.prepare("ALTER TABLE sent_registry ADD COLUMN followup_body TEXT DEFAULT ''").run()
    }
    if (!sentColNames.includes('followup_ai_note')) {
      db.prepare("ALTER TABLE sent_registry ADD COLUMN followup_ai_note TEXT DEFAULT ''").run()
    }
    if (!sentColNames.includes('followup_status')) {
      db.prepare("ALTER TABLE sent_registry ADD COLUMN followup_status TEXT DEFAULT ''").run()
    }
  }

  // Populate recipient_email in sent_registry if empty
  db.prepare("UPDATE sent_registry SET recipient_email = email_norm WHERE recipient_email = '' OR recipient_email IS NULL").run()
  // Ensure send_count is at least 1
  db.prepare("UPDATE sent_registry SET send_count = 1 WHERE send_count = 0 OR send_count IS NULL").run()
  // Backfill last_sent_at_iso & delivery_status
  db.prepare("UPDATE sent_registry SET last_sent_at_iso = sent_at_iso WHERE (last_sent_at_iso = '' OR last_sent_at_iso IS NULL) AND sent_at_iso != ''").run()
  db.prepare("UPDATE sent_registry SET delivery_status = 'donated' WHERE status = 'donor' AND (delivery_status = '' OR delivery_status = 'sent' OR delivery_status IS NULL)").run()
  db.prepare("UPDATE sent_registry SET delivery_status = 'bounced' WHERE is_invalid_email = 1 AND (delivery_status = '' OR delivery_status = 'sent' OR delivery_status IS NULL)").run()
  db.exec('CREATE INDEX IF NOT EXISTS idx_sent_registry_sent_at_iso ON sent_registry(sent_at_iso)')
  db.exec('CREATE INDEX IF NOT EXISTS idx_sent_registry_delivery_status ON sent_registry(delivery_status)')

  // Backfill name_norm for existing leads
  const missingNameNorm = db.prepare("SELECT id, name FROM leads WHERE name_norm = '' OR name_norm IS NULL").all() as Array<{ id: number; name: string }>
  if (missingNameNorm.length > 0) {
    const updStmt = db.prepare('UPDATE leads SET name_norm = ? WHERE id = ?')
    const tx = db.transaction((rows: Array<{ id: number; name: string }>) => {
      for (const r of rows) {
        const nn = String(r.name || '')
          .toLowerCase()
          .replace(/\b(d\.o\.o\.|j\.d\.o\.o\.|d\.d\.|obrt|vl\.|udruga|društvo)\b/gi, '')
          .replace(/[^a-z0-9čćžšđ]/gi, '')
          .trim()
        updStmt.run(nn, r.id)
      }
    })
    tx(missingNameNorm)
  }

  // Backfill quality_score, quality_tier and is_hrd_member for existing leads where quality_score is 0
  try {
    const unscored = db.prepare('SELECT * FROM leads WHERE quality_score = 0 OR quality_score IS NULL').all() as Lead[]
    if (unscored.length > 0) {
      const memberEmails = getActiveMemberEmailSet()
      const updQuality = db.prepare('UPDATE leads SET quality_score = ?, quality_tier = ?, is_hrd_member = ? WHERE id = ?')
      const txQ = db.transaction((rows: Lead[]) => {
        for (const r of rows) {
          const emailN = String(r.email_norm || r.email || '').trim().toLowerCase()
          const isMember = emailN && memberEmails.has(emailN) ? 1 : 0
          const q = computeLeadQuality({ ...r, is_hrd_member: isMember })
          updQuality.run(q.score, q.tier, isMember, r.id)
        }
      })
      txQ(unscored)
    }
  } catch {}

  db.exec(`
    CREATE TABLE IF NOT EXISTS api_usage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      operation TEXT DEFAULT '',
      model TEXT DEFAULT '',
      credits REAL DEFAULT 1,
      input_tokens INTEGER DEFAULT 0,
      output_tokens INTEGER DEFAULT 0,
      status_code INTEGER DEFAULT 200,
      success INTEGER DEFAULT 1,
      error_message TEXT DEFAULT '',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      created_at_iso TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_api_usage_provider_iso ON api_usage_logs(provider, created_at_iso);
  `)
} catch (e) {}

export const defaultCampaignSettings: CampaignSettings = {
  org_name: 'Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”',
  org_street: 'Trg Marka Marulića 21',
  org_city: '10000 Zagreb',
  org_oib: '17328479414',
  org_iban: 'HR6523600001102892498',
  payment_model: 'HR00',
  payment_reference: '2026-DONACIJA',
  payment_purpose: 'CHAR',
  payment_description: 'Donacija za opremu i digitalizaciju rodoslovlja',
  suggested_amount_eur: '50.00',
  include_hub3_barcode: 'true',
  campaign_goal: 'Prikupljamo sredstva za nabavu profesionalnih skenera i računala kako bismo digitalizirali istražena rodoslovlja, stare matične knjige i obiteljsku baštinu te ih trajno sačuvali od zaborava za buduće generacije.',
  sender_name: 'Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”',
  sender_email: 'rodoslovlje@rodoslovlje.hr',
  email_signature: `Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”
(LOGO)
OIB: 17328479414
IBAN: HR6523600001102892498

Trg Marka Marulića 21, 10000 Zagreb
E-pošta: rodoslovlje@rodoslovlje.hr
Web: www.rodoslovlje.hr
https://www.facebook.com/groups/rodoslovlje`,
  gemini_api_key: '',
  gemini_model: 'gemini-flash-latest',
  serper_api_key: '',
  tavily_api_key: '',
  firecrawl_api_key: '',
  bulk_send_delay_sec: '3.5',
  bulk_send_daily_limit: '150',
  smtp_host: 'mail.rodoslovlje.hr',
  smtp_port: '465',
  smtp_secure: 'true',
  smtp_user: 'rodoslovlje@rodoslovlje.hr',
  smtp_pass: '',
  custom_logo: '',
  quota_gemini_daily_limit: '250',
  quota_gemini_rpm_limit: '10',
  quota_serper_total_limit: '2500',
  quota_serper_offset: '0',
  quota_tavily_monthly_limit: '1000',
  quota_tavily_offset: '0',
  quota_tavily_offset_month: '',
  quota_firecrawl_total_limit: '500',
  quota_firecrawl_offset: '0',
  quota_firecrawl_live_cache: '',
  campaign_target_eur: '5000',
  campaign_unit_impact: 'Već donacija od 50 EUR omogućuje trajnu digitalizaciju oko 200 stranica starih matičnih knjiga.',
  campaign_url: 'https://www.rodoslovlje.hr',
  hub3_open_amount: 'true',
  include_sepa_qr: 'true',
  include_tax_deduction_note: 'true',
  include_public_ack_offer: 'true',
  sender_person_name: '',
  sender_person_role: '',
  resend_cooldown_days: '10',
  resend_max_count: '2',
  enforce_daily_limit: 'true',
  public_base_url: '',
}

const insertSettingStmt = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)')
for (const [k, v] of Object.entries(defaultCampaignSettings)) {
  insertSettingStmt.run(k, v)
}

// Ensure existing databases are updated with official organization details if they still held old placeholders
try {
  const currentIban = db.prepare("SELECT value FROM settings WHERE key = 'org_iban'").get() as any
  if (!currentIban || !currentIban.value || currentIban.value === 'HR1223600001101234567') {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('org_iban', 'HR6523600001102892498')").run()
  }
  const currentOib = db.prepare("SELECT value FROM settings WHERE key = 'org_oib'").get() as any
  if (!currentOib || !currentOib.value) {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('org_oib', '17328479414')").run()
  }
  const currentStreet = db.prepare("SELECT value FROM settings WHERE key = 'org_street'").get() as any
  if (!currentStreet || !currentStreet.value || currentStreet.value === 'Trg Republike Hrvatske 14') {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('org_street', 'Trg Marka Marulića 21')").run()
  }
  const currentOrg = db.prepare("SELECT value FROM settings WHERE key = 'org_name'").get() as any
  if (!currentOrg || !currentOrg.value || !currentOrg.value.includes('Pavao Ritter Vitezović')) {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('org_name', ?)").run(defaultCampaignSettings.org_name)
  }
  const currentSender = db.prepare("SELECT value FROM settings WHERE key = 'sender_name'").get() as any
  if (!currentSender || !currentSender.value || !currentSender.value.includes('Pavao Ritter Vitezović')) {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('sender_name', ?)").run(defaultCampaignSettings.sender_name)
  }
  const currentSig = db.prepare("SELECT value FROM settings WHERE key = 'email_signature'").get() as any
  if (!currentSig || !currentSig.value || !currentSig.value.includes('Pavao Ritter Vitezović') || currentSig.value.includes('Srdačan pozdrav')) {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('email_signature', ?)").run(defaultCampaignSettings.email_signature)
  }
  const currentAmount = db.prepare("SELECT value FROM settings WHERE key = 'suggested_amount_eur'").get() as any
  if (!currentAmount || !currentAmount.value || parseFloat(String(currentAmount.value).replace(',', '.')) <= 0) {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('suggested_amount_eur', '50.00')").run()
  }
} catch (e: any) {
  console.warn('[Mailcrawl DB] Upozorenje pri ažuriranju zadanih postavki:', e.message)
}

export function getCampaignSettings(): CampaignSettings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  const result: any = { ...defaultCampaignSettings }
  for (const r of rows) {
    result[r.key] = r.value
  }
  return result as CampaignSettings
}

export function updateCampaignSettings(newSettings: Partial<CampaignSettings>): CampaignSettings {
  const upsert = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  for (const [k, v] of Object.entries(newSettings)) {
    if (v !== undefined && v !== null) {
      upsert.run(k, String(v))
    }
  }
  return getCampaignSettings()
}

export function normalizeEmail(email?: string): string {
  if (!email) return ''
  return String(email).trim().toLowerCase()
}

export function normalizeDomain(urlOrDomain?: string): string {
  if (!urlOrDomain) return ''
  try {
    let input = String(urlOrDomain).trim().toLowerCase()
    if (!input.startsWith('http://') && !input.startsWith('https://')) {
      input = 'https://' + input
    }
    const u = new URL(input)
    return u.hostname.replace(/^www\./, '')
  } catch {
    return String(urlOrDomain).trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0]
  }
}

export function normalizeName(name?: string): string {
  if (!name) return ''
  return String(name)
    .toLowerCase()
    .replace(/\b(d\.o\.o\.|j\.d\.o\.o\.|d\.d\.|obrt|vl\.|udruga|društvo)\b/gi, '')
    .replace(/[^a-z0-9čćžšđ]/gi, '')
    .trim()
}

const SOCIAL_DIRECTORY_DOMAINS = [
  'facebook.com', 'instagram.com', 'linkedin.com', 'fininfo.hr', 'companywall.hr',
  'zutestranice.hr', 'mojkvart.hr', 'tvrtke.hr', 'emajstor.hr', 'croatia.biz',
  'poslovna.hr', 'mojadjelatnost.hr', 'njuskalo.hr', 'poslovni.hr',
  'wixsite.com', 'wordpress.com', 'blogspot.com', 'webnode.hr', 'webnode.page',
  'sites.google.com', 'linktr.ee', 'webflow.io', 'google.com',
  'gmail.com', 'yahoo.com', 'outlook.com', 'hotmail.com', 'icloud.com',
  't-com.hr', 'net.hr', 'iskon.hr', 'vip.hr', 'optinet.hr', 'a1.hr', 'ht.hr',
]

export function getActiveHrdMemberEmailSet(): Set<string> {
  return getActiveMemberEmailSet()
}

export function listOptOuts(): OptOutItem[] {
  try {
    return db.prepare('SELECT * FROM opt_out_registry ORDER BY id DESC').all() as OptOutItem[]
  } catch {
    return []
  }
}

export function isOptedOut({ email, website, oib }: { email?: string; website?: string; oib?: string }): {
  optedOut: boolean
  reason?: string
  item?: OptOutItem
} {
  const emailNorm = normalizeEmail(email)
  const domainNorm = normalizeDomain(website)
  const cleanOib = (oib || '').trim()

  if (emailNorm) {
    const byEmail = db.prepare("SELECT * FROM opt_out_registry WHERE email_norm = ? AND email_norm != ''").get(emailNorm) as OptOutItem | undefined
    if (byEmail) {
      return { optedOut: true, reason: `Subjekt (${emailNorm}) je na listi odjava (Ne kontaktirati).`, item: byEmail }
    }
    const memberDnc = getDoNotContactEmailSet()
    if (memberDnc.has(emailNorm)) {
      return { optedOut: true, reason: `Adresa ${emailNorm} pripada članu društva s oznakom "Ne kontaktirati".` }
    }
  }

  if (domainNorm && !SOCIAL_DIRECTORY_DOMAINS.some((d) => domainNorm.includes(d))) {
    const byDomain = db.prepare("SELECT * FROM opt_out_registry WHERE domain_norm = ? AND domain_norm != ''").get(domainNorm) as OptOutItem | undefined
    if (byDomain) {
      return { optedOut: true, reason: `Domena ${domainNorm} je na listi odjava (Ne kontaktirati).`, item: byDomain }
    }
  }

  if (cleanOib && cleanOib.length === 11) {
    const byOib = db.prepare("SELECT * FROM opt_out_registry WHERE oib = ? AND oib != ''").get(cleanOib) as OptOutItem | undefined
    if (byOib) {
      return { optedOut: true, reason: `OIB ${cleanOib} je na listi odjava (Ne kontaktirati).`, item: byOib }
    }
  }

  return { optedOut: false }
}

export function addOptOut({
  email,
  website,
  oib,
  companyName,
  reason,
}: {
  email?: string
  website?: string
  oib?: string
  companyName?: string
  reason?: string
}): OptOutItem {
  const emailNorm = normalizeEmail(email)
  const domainNorm = normalizeDomain(website)
  const cleanOib = (oib || '').trim()
  const cleanName = (companyName || '').trim()
  const cleanReason = (reason || 'Zahtjev subjekta da ga se više ne kontaktira').trim()

  if (!emailNorm && !domainNorm && !cleanOib) {
    throw new Error('Unesite barem e-mail adresu, domenu ili OIB za dodavanje na listu odjava.')
  }

  let existing: OptOutItem | null = null
  if (emailNorm) {
    existing = db.prepare("SELECT * FROM opt_out_registry WHERE email_norm = ? AND email_norm != ''").get(emailNorm) as OptOutItem | null
  }
  if (!existing && domainNorm && !SOCIAL_DIRECTORY_DOMAINS.some((d) => domainNorm.includes(d))) {
    existing = db.prepare("SELECT * FROM opt_out_registry WHERE domain_norm = ? AND domain_norm != ''").get(domainNorm) as OptOutItem | null
  }
  if (!existing && cleanOib && cleanOib.length === 11) {
    existing = db.prepare("SELECT * FROM opt_out_registry WHERE oib = ? AND oib != ''").get(cleanOib) as OptOutItem | null
  }

  const markAffectedAsOptedOut = () => {
    if (emailNorm) {
      db.prepare("UPDATE leads SET status = 'rejected', error_message = ? WHERE email_norm = ? AND status NOT IN ('donor')").run(
        `Ne kontaktirati: ${cleanReason}`,
        emailNorm
      )
      db.prepare("UPDATE sent_registry SET delivery_status = 'opted_out' WHERE email_norm = ? AND status != 'donor'").run(emailNorm)
    }
    if (domainNorm && !SOCIAL_DIRECTORY_DOMAINS.some((d) => domainNorm.includes(d))) {
      db.prepare("UPDATE leads SET status = 'rejected', error_message = ? WHERE domain_norm = ? AND status NOT IN ('donor')").run(
        `Ne kontaktirati (domena): ${cleanReason}`,
        domainNorm
      )
      db.prepare("UPDATE sent_registry SET delivery_status = 'opted_out' WHERE domain_norm = ? AND status != 'donor'").run(domainNorm)
    }
    if (cleanOib && cleanOib.length === 11) {
      db.prepare("UPDATE leads SET status = 'rejected', error_message = ? WHERE oib = ? AND status NOT IN ('donor')").run(
        `Ne kontaktirati: ${cleanReason}`,
        cleanOib
      )
      db.prepare("UPDATE sent_registry SET delivery_status = 'opted_out' WHERE oib = ? AND status != 'donor'").run(cleanOib)
    }
  }

  if (existing) {
    db.prepare(
      `UPDATE opt_out_registry SET
        email_norm = COALESCE(NULLIF(?, ''), email_norm),
        domain_norm = COALESCE(NULLIF(?, ''), domain_norm),
        oib = COALESCE(NULLIF(?, ''), oib),
        company_name = COALESCE(NULLIF(?, ''), company_name),
        reason = ?
       WHERE id = ?`
    ).run(emailNorm, domainNorm, cleanOib, cleanName, cleanReason, existing.id)
    markAffectedAsOptedOut()
    return db.prepare('SELECT * FROM opt_out_registry WHERE id = ?').get(existing.id) as OptOutItem
  }

  const info = db
    .prepare(
      'INSERT INTO opt_out_registry (email_norm, domain_norm, oib, company_name, reason) VALUES (?, ?, ?, ?, ?)'
    )
    .run(emailNorm, domainNorm, cleanOib, cleanName, cleanReason)

  markAffectedAsOptedOut()

  return db.prepare('SELECT * FROM opt_out_registry WHERE id = ?').get(info.lastInsertRowid) as OptOutItem
}

export function removeOptOut(id: number | string): boolean {
  const res = db.prepare('DELETE FROM opt_out_registry WHERE id = ?').run(id)
  return res.changes > 0
}

export function checkDuplicate({
  email,
  website,
  oib,
  name,
  excludeLeadId,
}: {
  email?: string
  website?: string
  oib?: string
  name?: string
  excludeLeadId?: number | string
}): {
  isDuplicate: boolean
  reason?: string
  existing?: any
  alreadySent?: boolean
  optedOut?: boolean
} {
  const optCheck = isOptedOut({ email, website, oib })
  if (optCheck.optedOut) {
    return { isDuplicate: true, optedOut: true, reason: optCheck.reason, existing: optCheck.item }
  }

  const emailNorm = normalizeEmail(email)
  const domainNorm = normalizeDomain(website)
  const cleanOib = (oib || '').trim()
  const excludeIdNum = excludeLeadId ? Number(excludeLeadId) : 0

  // 1. Check permanent sent_registry first (by email, OIB, domain, and company name)
  if (emailNorm) {
    const sentByEmail = db.prepare('SELECT * FROM sent_registry WHERE email_norm = ?').get(emailNorm)
    if (sentByEmail) {
      return { isDuplicate: true, reason: `Već poslan mail na ${emailNorm} (${(sentByEmail as any).sent_at})`, existing: sentByEmail, alreadySent: true }
    }
  }
  if (cleanOib && cleanOib.length === 11) {
    const sentByOib = db.prepare("SELECT * FROM sent_registry WHERE oib = ? AND oib != ''").get(cleanOib)
    if (sentByOib) {
      return { isDuplicate: true, reason: `Već poslan mail subjektu s OIB-om ${cleanOib}`, existing: sentByOib, alreadySent: true }
    }
  }
  if (domainNorm && !SOCIAL_DIRECTORY_DOMAINS.some((d) => domainNorm.includes(d))) {
    const sentByDomain = db.prepare("SELECT * FROM sent_registry WHERE domain_norm = ? AND domain_norm != ''").get(domainNorm)
    if (sentByDomain) {
      return {
        isDuplicate: true,
        reason: `Već poslan mail na domenu ${domainNorm} (${(sentByDomain as any).company_name || (sentByDomain as any).email_norm})`,
        existing: sentByDomain,
        alreadySent: true,
      }
    }
  }
  if (name) {
    const normTarget = normalizeName(name)
    if (normTarget.length >= 5) {
      const sentAll = db.prepare("SELECT id, company_name, email_norm, sent_at FROM sent_registry WHERE company_name != ''").all() as any[]
      const sentMatch = sentAll.find((row) => normalizeName(row.company_name) === normTarget)
      if (sentMatch) {
        return {
          isDuplicate: true,
          reason: `Već poslan mail subjektu "${sentMatch.company_name}" (${sentMatch.sent_at || ''})`,
          existing: sentMatch,
          alreadySent: true,
        }
      }
    }
  }

  // 2. Check leads table
  if (emailNorm) {
    const leadByEmail = db
      .prepare("SELECT * FROM leads WHERE email_norm = ? AND email_norm != '' AND id != ?")
      .get(emailNorm, excludeIdNum)
    if (leadByEmail) {
      return { isDuplicate: true, reason: `E-mail ${emailNorm} već postoji u bazi (${(leadByEmail as any).name})`, existing: leadByEmail }
    }
    const leadByAltEmail = db
      .prepare("SELECT * FROM leads WHERE all_emails LIKE ? AND id != ? LIMIT 1")
      .get(`%"${emailNorm}"%`, excludeIdNum)
    if (leadByAltEmail) {
      return { isDuplicate: true, reason: `E-mail ${emailNorm} već postoji među adresama subjekta (${(leadByAltEmail as any).name})`, existing: leadByAltEmail }
    }
  }
  if (cleanOib && cleanOib.length === 11) {
    const leadByOib = db
      .prepare("SELECT * FROM leads WHERE oib = ? AND oib != '' AND id != ?")
      .get(cleanOib, excludeIdNum)
    if (leadByOib) {
      return { isDuplicate: true, reason: `Subjekt s OIB-om ${cleanOib} već postoji u bazi (${(leadByOib as any).name})`, existing: leadByOib }
    }
  }
  if (domainNorm && !SOCIAL_DIRECTORY_DOMAINS.some(d => domainNorm.includes(d))) {
    const leadByDomain = db
      .prepare("SELECT * FROM leads WHERE domain_norm = ? AND domain_norm != '' AND id != ?")
      .get(domainNorm, excludeIdNum)
    if (leadByDomain) {
      return { isDuplicate: true, reason: `Domena ${domainNorm} već postoji u bazi (${(leadByDomain as any).name})`, existing: leadByDomain }
    }
  }

  if (name) {
    const normTarget = normalizeName(name)
    if (normTarget.length >= 4) {
      const leadByName = db
        .prepare("SELECT id, name, city, status, email FROM leads WHERE name_norm = ? AND id != ? LIMIT 1")
        .get(normTarget, excludeIdNum) as any
      if (leadByName) {
        return { isDuplicate: true, reason: `Subjekt sličnog naziva "${leadByName.name}" već postoji u bazi`, existing: leadByName }
      }
    }
  }

  return { isDuplicate: false }
}

export function insertLead(data: Partial<Lead>): {
  inserted: boolean
  duplicate?: boolean
  reason?: string
  existing?: any
  lead?: Lead
} {
  const emailNorm = normalizeEmail(data.email)
  const domainNorm = normalizeDomain(data.website)
  const nameClean = data.name || 'Nepoznati subjekt'
  const nameNorm = normalizeName(nameClean)
  const dup = checkDuplicate({
    email: data.email,
    website: data.website,
    oib: data.oib,
    name: nameClean
  })

  if (dup.isDuplicate) {
    return { inserted: false, duplicate: true, reason: dup.reason, existing: dup.existing }
  }

  const memberEmails = getActiveMemberEmailSet()
  const isHrdMember = emailNorm && memberEmails.has(emailNorm) ? 1 : 0
  const quality = computeLeadQuality({
    ...data,
    name: nameClean,
    domain_norm: domainNorm,
    email: data.email,
    is_hrd_member: isHrdMember,
  })

  const stmt = db.prepare(`
    INSERT INTO leads (
      name, name_norm, entity_type, oib, city, address, website, domain_norm,
      email, email_norm, all_emails, phone, contact_person, contact_role,
      activity_category, activity_summary, raw_scraped_text, source, source_url,
      email_subject, email_body, ai_personalization_note, status,
      quality_score, quality_tier, is_hrd_member, campaign_tag
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const info = stmt.run(
    nameClean,
    nameNorm,
    data.entity_type || 'tvrtka',
    (data.oib || '').trim(),
    (data.city || '').trim(),
    (data.address || '').trim(),
    (data.website || '').trim(),
    domainNorm,
    (data.email || '').trim(),
    emailNorm,
    typeof data.all_emails === 'string' ? data.all_emails : JSON.stringify(data.all_emails || (data.email ? [data.email] : [])),
    (data.phone || '').trim(),
    (data.contact_person || '').trim(),
    (data.contact_role || '').trim(),
    (data.activity_category || '').trim(),
    (data.activity_summary || '').trim(),
    (data.raw_scraped_text || '').slice(0, 6000),
    (data.source || 'Registar / Web').trim(),
    (data.source_url || '').trim(),
    data.email_subject || '',
    data.email_body || '',
    data.ai_personalization_note || '',
    data.status || 'new',
    quality.score,
    quality.tier,
    isHrdMember,
    (data.campaign_tag || '').trim()
  )

  const created = db.prepare('SELECT * FROM leads WHERE id = ?').get(info.lastInsertRowid) as Lead
  return { inserted: true, lead: created }
}

export function updateLead(id: number | string, fields: Partial<Lead>): Lead | null {
  const existing = db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as Lead | undefined
  if (!existing) return null

  const updated: any = { ...existing, ...fields }
  if (fields.name !== undefined || !updated.name_norm) {
    updated.name_norm = normalizeName(updated.name)
  }
  if (fields.email !== undefined) {
    updated.email_norm = normalizeEmail(fields.email)
  }
  if (fields.website !== undefined) {
    updated.domain_norm = normalizeDomain(fields.website)
  }

  const memberEmails = getActiveMemberEmailSet()
  const emailN = String(updated.email_norm || '').trim().toLowerCase()
  updated.is_hrd_member = emailN && memberEmails.has(emailN) ? 1 : 0
  const quality = computeLeadQuality(updated)
  updated.quality_score = quality.score
  updated.quality_tier = quality.tier

  db.prepare(`
    UPDATE leads SET
      member_id = ?,
      name = ?,
      name_norm = ?,
      entity_type = ?,
      oib = ?,
      city = ?,
      address = ?,
      website = ?,
      domain_norm = ?,
      email = ?,
      email_norm = ?,
      all_emails = ?,
      phone = ?,
      contact_person = ?,
      contact_role = ?,
      activity_category = ?,
      activity_summary = ?,
      raw_scraped_text = ?,
      email_subject = ?,
      email_body = ?,
      ai_personalization_note = ?,
      status = ?,
      sent_at = ?,
      donated_at = ?,
      donated_amount = ?,
      donation_note = ?,
      thank_you_sent_at = ?,
      thank_you_sent_to = ?,
      thank_you_count = ?,
      thank_you_subject = ?,
      thank_you_body = ?,
      send_count = ?,
      sent_history = ?,
      quality_score = ?,
      quality_tier = ?,
      is_hrd_member = ?,
      campaign_tag = ?,
      error_message = ?,
      updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `).run(
    updated.member_id !== undefined ? updated.member_id : null,
    updated.name,
    updated.name_norm || '',
    updated.entity_type,
    updated.oib,
    updated.city,
    updated.address,
    updated.website,
    updated.domain_norm,
    updated.email,
    updated.email_norm,
    typeof updated.all_emails === 'string' ? updated.all_emails : JSON.stringify(updated.all_emails || []),
    updated.phone,
    updated.contact_person,
    updated.contact_role,
    updated.activity_category,
    updated.activity_summary,
    updated.raw_scraped_text,
    updated.email_subject,
    updated.email_body,
    updated.ai_personalization_note,
    updated.status,
    updated.sent_at,
    updated.donated_at || '',
    updated.donated_amount || '',
    updated.donation_note || '',
    updated.thank_you_sent_at || '',
    updated.thank_you_sent_to || '',
    Number(updated.thank_you_count) || 0,
    updated.thank_you_subject || '',
    updated.thank_you_body || '',
    Number(updated.send_count) || 0,
    typeof updated.sent_history === 'string' ? updated.sent_history : JSON.stringify(updated.sent_history || []),
    Number(updated.quality_score) || 0,
    updated.quality_tier || 'B',
    Number(updated.is_hrd_member) || 0,
    updated.campaign_tag || '',
    updated.error_message,
    id
  )

  return db.prepare('SELECT * FROM leads WHERE id = ?').get(id) as Lead
}

export type KnownCandidate = { name?: string; domain?: string; oib?: string; url?: string; email?: string }

export function createKnownEntitiesTracker(): {
  isKnown: (candidate: KnownCandidate) => boolean
  markKnown: (candidate: KnownCandidate) => void
} {
  const knownDomains = new Set<string>()
  const knownEmails = new Set<string>()
  const knownOibs = new Set<string>()
  const knownNames = new Set<string>()

  try {
    const leadRows = db.prepare('SELECT name, name_norm, domain_norm, email_norm, oib FROM leads').all() as any[]
    for (const r of leadRows) {
      if (r.domain_norm) knownDomains.add(r.domain_norm)
      if (r.email_norm) knownEmails.add(r.email_norm)
      if (r.oib && r.oib.length === 11) knownOibs.add(r.oib)
      const normN = r.name_norm || normalizeName(r.name)
      if (normN.length >= 3) knownNames.add(normN)
    }

    const sentRows = db.prepare('SELECT company_name, domain_norm, email_norm, oib FROM sent_registry').all() as any[]
    for (const r of sentRows) {
      if (r.domain_norm) knownDomains.add(r.domain_norm)
      if (r.email_norm) knownEmails.add(r.email_norm)
      if (r.oib && r.oib.length === 11) knownOibs.add(r.oib)
      const normN = normalizeName(r.company_name)
      if (normN.length >= 3) knownNames.add(normN)
    }

    const optRows = db.prepare('SELECT email_norm, domain_norm, oib FROM opt_out_registry').all() as any[]
    for (const r of optRows) {
      if (r.domain_norm) knownDomains.add(r.domain_norm)
      if (r.email_norm) knownEmails.add(r.email_norm)
      if (r.oib && r.oib.length === 11) knownOibs.add(r.oib)
    }

    const dncEmails = getDoNotContactEmailSet()
    for (const e of dncEmails) {
      knownEmails.add(e)
    }
  } catch (err: any) {
    console.warn('[Mailcrawl DB] Greška pri dohvatu poznatih subjekata:', err.message)
  }

  const isKnown = (c: KnownCandidate) => {
    if (c.email) {
      const en = normalizeEmail(c.email)
      if (en && knownEmails.has(en)) return true
    }
    if (c.domain) {
      const dn = normalizeDomain(c.domain)
      if (dn && !SOCIAL_DIRECTORY_DOMAINS.some(s => dn.includes(s)) && knownDomains.has(dn)) return true
    }
    if (c.url) {
      const dn = normalizeDomain(c.url)
      if (dn && !SOCIAL_DIRECTORY_DOMAINS.some(s => dn.includes(s)) && knownDomains.has(dn)) return true
    }
    if (c.oib && c.oib.trim().length === 11) {
      if (knownOibs.has(c.oib.trim())) return true
    }
    if (c.name) {
      const nn = normalizeName(c.name)
      if (nn.length >= 4 && knownNames.has(nn)) return true
    }
    return false
  }

  const markKnown = (c: KnownCandidate) => {
    if (c.email) {
      const en = normalizeEmail(c.email)
      if (en) knownEmails.add(en)
    }
    if (c.domain) {
      const dn = normalizeDomain(c.domain)
      if (dn && !SOCIAL_DIRECTORY_DOMAINS.some(s => dn.includes(s))) knownDomains.add(dn)
    }
    if (c.url) {
      const dn = normalizeDomain(c.url)
      if (dn && !SOCIAL_DIRECTORY_DOMAINS.some(s => dn.includes(s))) knownDomains.add(dn)
    }
    if (c.oib && c.oib.trim().length === 11) {
      knownOibs.add(c.oib.trim())
    }
    if (c.name) {
      const nn = normalizeName(c.name)
      if (nn.length >= 4) knownNames.add(nn)
    }
  }

  return { isKnown, markKnown }
}

/**
 * Returns a fast in-memory matcher checking whether an entity (domain, email, OIB, or normalized name)
 * already exists anywhere in the database (leads, sent_registry, opt_out_registry) so search can skip it with 0 network requests.
 */
export function getKnownEntitiesChecker(): (candidate: KnownCandidate) => boolean {
  return createKnownEntitiesTracker().isKnown
}

/**
 * Records or updates a sent email in sent_registry and links it with the corresponding lead.
 * Maintains send_count and append-only sent_history log.
 */
export function recordSentMail({
  leadId,
  recipientEmail,
  companyName,
  oib,
  website,
  contactPerson,
  contactRole,
  subject,
  body,
  timestamp
}: {
  leadId?: number
  recipientEmail: string
  companyName: string
  oib?: string
  website?: string
  contactPerson?: string
  contactRole?: string
  subject: string
  body: string
  timestamp?: string
}) {
  const emailNorm = normalizeEmail(recipientEmail)
  const domainNorm = normalizeDomain(website)
  const nowStr = timestamp || new Date().toLocaleString('hr-HR')
  const nowIso = new Date().toISOString()

  const existingSent = db.prepare('SELECT * FROM sent_registry WHERE email_norm = ?').get(emailNorm) as any

  let history: Array<{ sent_at: string; sent_at_iso?: string; recipient: string; subject: string }> = []
  if (existingSent && existingSent.sent_history) {
    try {
      history = JSON.parse(existingSent.sent_history)
    } catch {}
  }
  history.push({
    sent_at: nowStr,
    sent_at_iso: nowIso,
    recipient: recipientEmail,
    subject: subject || 'Poziv za donaciju'
  })

  const newCount = (existingSent ? (Number(existingSent.send_count) || 1) + 1 : 1)
  const followupStage = existingSent ? Math.max(1, Number(existingSent.send_count) || 1) : 0
  const deliveryStatus = existingSent?.status === 'donor' ? 'donated' : 'sent'

  if (existingSent) {
    db.prepare(`
      UPDATE sent_registry SET
        lead_id = COALESCE(NULLIF(?, 0), lead_id),
        company_name = ?,
        recipient_email = ?,
        domain_norm = ?,
        oib = COALESCE(NULLIF(?, ''), oib),
        contact_person = COALESCE(NULLIF(?, ''), contact_person),
        subject = ?,
        body = ?,
        sent_at = ?,
        sent_at_iso = ?,
        last_sent_at_iso = ?,
        followup_stage = ?,
        delivery_status = ?,
        send_count = ?,
        sent_history = ?,
        followup_subject = '',
        followup_body = '',
        followup_ai_note = '',
        followup_status = ''
      WHERE id = ?
    `).run(
      leadId || 0,
      companyName || existingSent.company_name,
      recipientEmail,
      domainNorm || existingSent.domain_norm,
      oib || '',
      contactPerson || '',
      subject,
      body,
      nowStr,
      nowIso,
      nowIso,
      followupStage,
      deliveryStatus,
      newCount,
      JSON.stringify(history),
      existingSent.id
    )
  } else {
    db.prepare(`
      INSERT INTO sent_registry (
        lead_id, email_norm, recipient_email, domain_norm, oib, company_name,
        contact_person, subject, body, sent_at, sent_at_iso, last_sent_at_iso,
        followup_stage, delivery_status, send_count, sent_history, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent')
    `).run(
      leadId || 0,
      emailNorm,
      recipientEmail,
      domainNorm,
      oib || '',
      companyName,
      contactPerson || '',
      subject,
      body,
      nowStr,
      nowIso,
      nowIso,
      0,
      'sent',
      1,
      JSON.stringify(history)
    )
  }

  // Also update lead record if leadId is provided or found by email
  let targetLeadId = leadId
  if (!targetLeadId) {
    const l = db.prepare('SELECT id FROM leads WHERE email_norm = ?').get(emailNorm) as any
    if (l) targetLeadId = l.id
  }

  if (targetLeadId) {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(targetLeadId) as any
    if (lead) {
      let leadHistory: any[] = []
      try { leadHistory = JSON.parse(lead.sent_history || '[]') } catch {}
      leadHistory.push({ sent_at: nowStr, recipient: recipientEmail, subject })

      updateLead(targetLeadId, {
        status: lead.status === 'donor' ? 'donor' : 'sent',
        sent_at: nowStr,
        send_count: (Number(lead.send_count) || 0) + 1,
        sent_history: JSON.stringify(leadHistory),
        error_message: ''
      })
    }
  }
}

/**
 * Records donation details for a recipient across both sent_registry and leads tables.
 */
export function recordDonation({
  sentId,
  leadId,
  donorName,
  donatedAmount,
  donatedAt,
  donationNote,
  paymentMethod,
  receiptIssued,
  publicAckConsent,
}: {
  sentId?: number
  leadId?: number
  donorName: string
  donatedAmount: string
  donatedAt: string
  donationNote?: string
  paymentMethod?: string
  receiptIssued?: boolean | number
  publicAckConsent?: boolean | number
}) {
  const cleanAmount = String(donatedAmount || '0').replace(',', '.').trim()
  const cleanDate = donatedAt || new Date().toISOString().split('T')[0]
  const cleanNote = donationNote || 'Uplaćeno prema pozivu za donaciju'
  const cleanMethod = String(paymentMethod || '').trim() || 'Transakcijski račun / Virman'
  const receiptVal = receiptIssued ? 1 : 0
  const ackVal = publicAckConsent ? 1 : 0

  let targetLeadId = leadId
  let targetSentId = sentId

  // Find linked lead if only sentId provided
  if (!targetLeadId && targetSentId) {
    const sent = db.prepare('SELECT lead_id, email_norm FROM sent_registry WHERE id = ?').get(targetSentId) as any
    if (sent) {
      if (sent.lead_id) targetLeadId = sent.lead_id
      else {
        const l = db.prepare('SELECT id FROM leads WHERE email_norm = ?').get(sent.email_norm) as any
        if (l) targetLeadId = l.id
      }
    }
  }

  // Find linked sent if only leadId provided
  if (!targetSentId && targetLeadId) {
    const l = db.prepare('SELECT email_norm FROM leads WHERE id = ?').get(targetLeadId) as any
    if (l) {
      const sent = db.prepare('SELECT id FROM sent_registry WHERE email_norm = ?').get(l.email_norm) as any
      if (sent) targetSentId = sent.id
    }
  }

  if (targetSentId) {
    db.prepare(`
      UPDATE sent_registry SET
        status = 'donor',
        delivery_status = 'donated',
        donor_name = ?,
        donated_amount = ?,
        donated_at = ?,
        donation_note = ?,
        payment_method = COALESCE(NULLIF(?, ''), payment_method),
        receipt_issued = CASE WHEN ? = 1 THEN 1 ELSE receipt_issued END,
        public_ack_consent = CASE WHEN ? = 1 THEN 1 ELSE public_ack_consent END
      WHERE id = ?
    `).run(donorName, cleanAmount, cleanDate, cleanNote, cleanMethod, receiptVal, ackVal, targetSentId)
  }

  if (targetLeadId) {
    updateLead(targetLeadId, {
      status: 'donor',
      donated_amount: cleanAmount,
      donated_at: cleanDate,
      donation_note: cleanNote
    })
  }

  return { ok: true, sentId: targetSentId, leadId: targetLeadId }
}

export function updateDonationLedgerFields(
  sentId: number,
  fields: {
    donor_name?: string
    donated_amount?: string
    donated_at?: string
    donation_note?: string
    payment_method?: string
    receipt_issued?: boolean | number
    public_ack_consent?: boolean | number
  }
) {
  const existing = db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(sentId) as SentRegistryItem | undefined
  if (!existing) return null

  const donorName = fields.donor_name !== undefined ? String(fields.donor_name).trim() : (existing.donor_name || existing.company_name || '')
  const donatedAmount =
    fields.donated_amount !== undefined
      ? String(fields.donated_amount).replace(',', '.').trim()
      : (existing.donated_amount || '')
  const donatedAt = fields.donated_at !== undefined ? String(fields.donated_at).trim() : (existing.donated_at || '')
  const donationNote = fields.donation_note !== undefined ? String(fields.donation_note).trim() : (existing.donation_note || '')
  const paymentMethod = fields.payment_method !== undefined ? String(fields.payment_method).trim() : (existing.payment_method || '')
  const receiptIssued = fields.receipt_issued !== undefined ? (fields.receipt_issued ? 1 : 0) : Number(existing.receipt_issued || 0)
  const publicAckConsent =
    fields.public_ack_consent !== undefined ? (fields.public_ack_consent ? 1 : 0) : Number(existing.public_ack_consent || 0)

  db.prepare(`
    UPDATE sent_registry SET
      donor_name = ?,
      donated_amount = ?,
      donated_at = ?,
      donation_note = ?,
      payment_method = ?,
      receipt_issued = ?,
      public_ack_consent = ?
    WHERE id = ?
  `).run(donorName, donatedAmount, donatedAt, donationNote, paymentMethod, receiptIssued, publicAckConsent, sentId)

  if (existing.lead_id) {
    try {
      updateLead(existing.lead_id, {
        donated_amount: donatedAmount,
        donated_at: donatedAt,
        donation_note: donationNote,
      })
    } catch {}
  }

  return db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(sentId) as SentRegistryItem
}

/**
 * Pronalazi povezane zapise donatora iz tablica leads i sent_registry prema leadId ili sentId.
 */
export function resolveLinkedDonorRecords({
  leadId,
  sentId,
}: {
  leadId?: number
  sentId?: number
}): { lead: Lead | null; sent: SentRegistryItem | null } {
  let lead: Lead | null = null
  let sent: SentRegistryItem | null = null

  if (sentId && Number.isFinite(Number(sentId)) && Number(sentId) > 0) {
    sent = (db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(Number(sentId)) as SentRegistryItem) || null
  }
  if (leadId && Number.isFinite(Number(leadId)) && Number(leadId) > 0) {
    lead = (db.prepare('SELECT * FROM leads WHERE id = ?').get(Number(leadId)) as Lead) || null
  }

  if (!lead && sent) {
    if (sent.lead_id) {
      lead = (db.prepare('SELECT * FROM leads WHERE id = ?').get(sent.lead_id) as Lead) || null
    }
    if (!lead && sent.email_norm) {
      lead = (db.prepare('SELECT * FROM leads WHERE email_norm = ?').get(sent.email_norm) as Lead) || null
    }
  }

  if (!sent && lead) {
    sent =
      (db.prepare('SELECT * FROM sent_registry WHERE lead_id = ?').get(lead.id) as SentRegistryItem) ||
      null
    if (!sent && lead.email_norm) {
      sent =
        (db.prepare('SELECT * FROM sent_registry WHERE email_norm = ?').get(lead.email_norm) as SentRegistryItem) ||
        null
    }
  }

  return { lead, sent }
}

/**
 * Evidentira poslanu personaliziranu zahvalu za donaciju u obje povezane tablice (sent_registry i leads).
 */
export function recordThankYouSent({
  leadId,
  sentId,
  recipientEmail,
  contactPerson,
  subject,
  body,
  sentAtIso,
}: {
  leadId?: number
  sentId?: number
  recipientEmail: string
  contactPerson?: string
  subject: string
  body: string
  sentAtIso?: string
}) {
  const cleanRecipient = String(recipientEmail || '').trim()
  const emailNorm = normalizeEmail(cleanRecipient)
  const nowIso = sentAtIso || new Date().toISOString()
  const d = new Date(nowIso)
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const yyyy = d.getFullYear()
  const hh = String(d.getHours()).padStart(2, '0')
  const min = String(d.getMinutes()).padStart(2, '0')
  const formattedNow = `${dd}/${mm}/${yyyy} ${hh}:${min}`

  const { lead, sent } = resolveLinkedDonorRecords({ leadId, sentId })

  if (sent?.id) {
    let history: any[] = []
    if (sent.sent_history) {
      try {
        const parsed = JSON.parse(sent.sent_history)
        if (Array.isArray(parsed)) history = parsed
      } catch {}
    }
    history.push({
      sent_at: formattedNow,
      sent_at_iso: nowIso,
      recipient: cleanRecipient,
      subject: `Zahvala za donaciju: ${subject}`,
    })

    const isPlaceholderSent =
      !sent.recipient_email ||
      sent.recipient_email === 'Izravna uplata (bez e-maila)' ||
      String(sent.email_norm || '').endsWith('@manual.local')

    let nextEmailNorm = sent.email_norm
    if (isPlaceholderSent && emailNorm) {
      const collision = db
        .prepare('SELECT id FROM sent_registry WHERE email_norm = ? AND id != ?')
        .get(emailNorm, sent.id) as any
      if (!collision) nextEmailNorm = emailNorm
    }

    db.prepare(`
      UPDATE sent_registry SET
        recipient_email = ?,
        email_norm = ?,
        contact_person = CASE WHEN COALESCE(?, '') != '' THEN ? ELSE contact_person END,
        thank_you_sent_at = ?,
        thank_you_sent_to = ?,
        thank_you_count = COALESCE(thank_you_count, 0) + 1,
        thank_you_subject = ?,
        thank_you_body = ?,
        sent_history = ?
      WHERE id = ?
    `).run(
      isPlaceholderSent ? cleanRecipient : (sent.recipient_email || cleanRecipient),
      nextEmailNorm,
      contactPerson || '',
      contactPerson || '',
      nowIso,
      cleanRecipient,
      subject,
      body,
      JSON.stringify(history),
      sent.id
    )
  }

  if (lead?.id) {
    const isPlaceholderLead =
      !lead.email ||
      !String(lead.email).includes('@') ||
      String(lead.email_norm || '').endsWith('@manual.local')

    const updates: Partial<Lead> = {
      thank_you_sent_at: nowIso,
      thank_you_sent_to: cleanRecipient,
      thank_you_count: (Number(lead.thank_you_count) || 0) + 1,
      thank_you_subject: subject,
      thank_you_body: body,
    }
    if (contactPerson && !lead.contact_person) {
      updates.contact_person = contactPerson
    }
    if (isPlaceholderLead && cleanRecipient) {
      updates.email = cleanRecipient
      updates.email_norm = emailNorm
    }
    updateLead(lead.id, updates)
  }

  const updated = resolveLinkedDonorRecords({
    leadId: lead?.id || leadId,
    sentId: sent?.id || sentId,
  })
  return { ok: true, lead: updated.lead, sentItem: updated.sent, sentAt: nowIso }
}

/**
 * Mark an email address in sent_registry as invalid/bounced
 */
export function markSentItemInvalidEmail(id: number, reason?: string) {
  const item = db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(id) as any
  if (!item) return null

  const now = new Date().toISOString().replace('T', ' ').substring(0, 19)
  let history: string[] = []
  try {
    if (item.sent_history) history = JSON.parse(item.sent_history)
  } catch {}
  history.push(`${now} - Označena neispravna e-mail adresa (${item.recipient_email || item.email_norm})${reason ? ': ' + reason : ''}`)

  db.prepare(`
    UPDATE sent_registry 
    SET is_invalid_email = 1, invalid_reason = ?, delivery_status = 'bounced', sent_history = ? 
    WHERE id = ?
  `).run(reason || 'Neispravna / nepostojeća adresa', JSON.stringify(history), id)

  if (item.lead_id) {
    db.prepare('UPDATE leads SET is_invalid_email = 1, invalid_reason = ? WHERE id = ?').run(
      reason || 'Neispravna / nepostojeća adresa',
      item.lead_id
    )
  }

  return db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(id)
}

/**
 * Update invalid email address to a newly verified email and reactivate the item
 */
function cleanEmail(email: string): string {
  if (!email) return ''
  return email.trim().toLowerCase()
}

export function updateSentItemEmail(id: number, newEmail: string) {
  const item = db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(id) as any
  if (!item) return null

  const clean = cleanEmail(newEmail)
  if (!clean || !clean.includes('@') || !clean.includes('.')) {
    throw new Error('Unesena adresa nije valjana e-mail adresa.')
  }

  const collision = db
    .prepare('SELECT id, company_name FROM sent_registry WHERE email_norm = ? AND id != ?')
    .get(clean, id) as { id: number; company_name?: string } | undefined
  if (collision) {
    throw new Error(
      `E-mail adresa ${clean} već je evidentirana u registru poslanih (${collision.company_name || `#${collision.id}`}).`
    )
  }

  const newDomain = clean.includes('@') ? clean.split('@')[1] : item.domain_norm
  const nextDeliveryStatus = item.status === 'donor' ? 'donated' : 'sent'
  const now = new Date().toISOString().replace('T', ' ').substring(0, 19)
  let history: string[] = []
  try {
    if (item.sent_history) history = JSON.parse(item.sent_history)
  } catch {}
  history.push(`${now} - Ažurirana ispravna e-mail adresa: ${clean}`)

  db.prepare(`
    UPDATE sent_registry
    SET email_norm = ?,
        recipient_email = ?,
        domain_norm = COALESCE(NULLIF(?, ''), domain_norm),
        is_invalid_email = 0,
        invalid_reason = '',
        delivery_status = ?,
        sent_history = ?
    WHERE id = ?
  `).run(clean, clean, newDomain, nextDeliveryStatus, JSON.stringify(history), id)

  if (item.lead_id) {
    db.prepare('UPDATE leads SET email = ?, email_norm = ?, is_invalid_email = 0, invalid_reason = "" WHERE id = ?').run(
      clean,
      clean,
      item.lead_id
    )
  }

  return db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(id)
}

/**
 * Unmark invalid email if marked by accident
 */
export function unmarkSentItemInvalidEmail(id: number) {
  const item = db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(id) as any
  if (!item) return null

  const nextDeliveryStatus = item.status === 'donor' ? 'donated' : 'sent'
  db.prepare('UPDATE sent_registry SET is_invalid_email = 0, invalid_reason = "", delivery_status = ? WHERE id = ?').run(
    nextDeliveryStatus,
    id
  )
  if (item.lead_id) {
    db.prepare('UPDATE leads SET is_invalid_email = 0, invalid_reason = "" WHERE id = ?').run(item.lead_id)
  }
  return db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(id)
}

export function getSentById(id: number | string): SentRegistryItem | null {
  const row = db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(id) as SentRegistryItem | undefined
  return row || null
}

export function getLinkedLeadForSentItem(item: Partial<SentRegistryItem> | null | undefined): Lead | null {
  if (!item) return null
  if (item.lead_id && Number(item.lead_id) > 0) {
    const byId = db.prepare('SELECT * FROM leads WHERE id = ?').get(item.lead_id) as Lead | undefined
    if (byId) return byId
  }
  const emailN = normalizeEmail(item.recipient_email || item.email_norm)
  if (emailN && emailN.includes('@')) {
    const byEmail = db.prepare('SELECT * FROM leads WHERE email_norm = ? LIMIT 1').get(emailN) as Lead | undefined
    if (byEmail) return byEmail
  }
  const cleanOib = String(item.oib || '').trim()
  if (cleanOib.length === 11) {
    const byOib = db.prepare('SELECT * FROM leads WHERE oib = ? LIMIT 1').get(cleanOib) as Lead | undefined
    if (byOib) return byOib
  }
  return null
}

export function updateSentFollowUpDraft(
  sentId: number | string,
  fields: {
    followup_subject?: string
    followup_body?: string
    followup_ai_note?: string
    followup_status?: string
    contact_person?: string
    recipient_email?: string
  }
): SentRegistryItem | null {
  const existing = db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(sentId) as SentRegistryItem | undefined
  if (!existing) return null

  let nextEmailNorm = existing.email_norm
  let nextRecipient = existing.recipient_email || existing.email_norm
  let nextDomainNorm = existing.domain_norm || ''

  if (fields.recipient_email !== undefined) {
    const trimmed = String(fields.recipient_email || '').trim()
    const clean = trimmed.toLowerCase()
    if (!clean || !clean.includes('@') || !clean.includes('.')) {
      throw new Error('Unesena adresa nije valjana e-mail adresa.')
    }
    if (clean !== normalizeEmail(existing.email_norm)) {
      const collision = db
        .prepare('SELECT id, company_name FROM sent_registry WHERE email_norm = ? AND id != ?')
        .get(clean, existing.id) as { id: number; company_name?: string } | undefined
      if (collision) {
        throw new Error(
          `E-mail adresa ${clean} već postoji u registru poslanih (${collision.company_name || `#${collision.id}`}).`
        )
      }
      nextEmailNorm = clean
      nextDomainNorm = clean.includes('@') ? clean.split('@')[1] : nextDomainNorm
    }
    nextRecipient = trimmed
  }

  const nextContact =
    fields.contact_person !== undefined
      ? String(fields.contact_person || '').trim()
      : existing.contact_person || ''
  const nextSubject =
    fields.followup_subject !== undefined
      ? String(fields.followup_subject || '').trim()
      : existing.followup_subject || ''
  const nextBody =
    fields.followup_body !== undefined
      ? String(fields.followup_body || '').trim()
      : existing.followup_body || ''
  const nextNote =
    fields.followup_ai_note !== undefined
      ? String(fields.followup_ai_note || '').trim()
      : existing.followup_ai_note || ''
  const nextStatus =
    fields.followup_status !== undefined
      ? String(fields.followup_status || '').trim()
      : nextSubject && nextBody
      ? 'draft_ready'
      : ''

  db.prepare(`
    UPDATE sent_registry SET
      email_norm = ?,
      recipient_email = ?,
      domain_norm = COALESCE(NULLIF(?, ''), domain_norm),
      contact_person = ?,
      followup_subject = ?,
      followup_body = ?,
      followup_ai_note = ?,
      followup_status = ?
    WHERE id = ?
  `).run(
    nextEmailNorm,
    nextRecipient,
    nextDomainNorm,
    nextContact,
    nextSubject,
    nextBody,
    nextNote,
    nextStatus,
    existing.id
  )

  return (db.prepare('SELECT * FROM sent_registry WHERE id = ?').get(existing.id) as SentRegistryItem) || null
}

/**
 * Get public donation statistics (safe for dashboard and all authenticated members)
 */
export function getDonationPublicStats() {
  try {
    const settings = getCampaignSettings()
    const parsedTarget = parseFloat(String(settings.campaign_target_eur || '5000').replace(',', '.'))
    const targetEur = Number.isFinite(parsedTarget) && parsedTarget > 0 ? parsedTarget : 5000
    const targetPurpose =
      (settings.campaign_goal || '').trim() ||
      'Specijalizirani knjižni skener i oprema za digitalizaciju arhivske građe'

    const totalLeads = (db.prepare('SELECT COUNT(*) as c FROM leads').get() as any)?.c || 0
    const sentCount = (db.prepare("SELECT COUNT(*) as c FROM leads WHERE status = 'sent'").get() as any)?.c || 0
    const donorCount = (db.prepare("SELECT COUNT(*) as c FROM leads WHERE status = 'donor'").get() as any)?.c || 0
    const registrySentTotal = (db.prepare('SELECT COUNT(*) as c FROM sent_registry').get() as any)?.c || 0

    const donorRows = db.prepare("SELECT donated_amount FROM leads WHERE status = 'donor' AND donated_amount != ''").all() as any[]
    let totalDonatedEur = 0
    for (const r of donorRows) {
      const num = parseFloat(String(r.donated_amount).replace(',', '.'))
      if (!isNaN(num)) totalDonatedEur += num
    }

    return {
      totalLeads,
      sentCount: Math.max(sentCount, registrySentTotal),
      donorCount,
      totalDonatedEur: Math.round(totalDonatedEur * 100) / 100,
      registrySentTotal,
      targetEur,
      targetPurpose,
    }
  } catch (e) {
    return {
      totalLeads: 0,
      sentCount: 0,
      donorCount: 0,
      totalDonatedEur: 0,
      registrySentTotal: 0,
      targetEur: 5000,
      targetPurpose: 'Specijalizirani knjižni skener i oprema za digitalizaciju arhivske građe'
    }
  }
}


/**
 * Evidencija pretraživanih pojmova kako se ne bi pretraživalo duplo
 */
export function findPreviousSearch(query: string, city: string = '') {
  const qNorm = String(query || '').trim().toLowerCase()
  const cNorm = String(city || '').trim().toLowerCase()
  if (!qNorm) return null
  try {
    return db.prepare(
      'SELECT * FROM search_query_history WHERE query_norm = ? AND lower(city) = ? ORDER BY id DESC LIMIT 1'
    ).get(qNorm, cNorm) as any
  } catch {
    return null
  }
}

export function recordSearchHistory(data: {
  query: string
  city?: string
  entity_type?: string
  source?: string
  found_count: number
  inserted_count: number
}) {
  const cleanQuery = String(data.query || '').trim()
  if (!cleanQuery) return null
  const qNorm = cleanQuery.toLowerCase()
  try {
    const res = db.prepare(`
      INSERT INTO search_query_history (query, query_norm, city, entity_type, source, found_count, inserted_count, searched_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', 'localtime'))
    `).run(
      cleanQuery,
      qNorm,
      (data.city || '').trim(),
      data.entity_type || 'all',
      data.source || 'registar',
      data.found_count || 0,
      data.inserted_count || 0
    )
    return res.lastInsertRowid
  } catch (e) {
    console.warn('[Mailcrawl DB] Error recording search history:', e)
    return null
  }
}

export function listSearchHistory(limit = 50) {
  try {
    return db.prepare('SELECT * FROM search_query_history ORDER BY id DESC LIMIT ?').all(limit) as any[]
  } catch {
    return []
  }
}

export function getAllUsedSearchTerms(): Array<{ query: string; query_norm: string; city: string }> {
  try {
    return db
      .prepare('SELECT query, query_norm, city FROM search_query_history GROUP BY query_norm, lower(city) ORDER BY MAX(id) DESC')
      .all() as any[]
  } catch {
    return []
  }
}

export function getDailySentCount(): number {
  try {
    const now = new Date()
    const todayLocal = now.toLocaleDateString('sv-SE')
    const yesterday = new Date(now.getTime() - 36 * 60 * 60 * 1000).toISOString()
    const rows = db
      .prepare("SELECT sent_at_iso, sent_history FROM sent_registry WHERE sent_at_iso >= ? AND send_count > 0")
      .all(yesterday) as Array<{ sent_at_iso?: string; sent_history?: string }>

    let count = 0
    for (const r of rows) {
      let countedFromHistory = 0
      if (r.sent_history) {
        try {
          const hist = JSON.parse(r.sent_history)
          if (Array.isArray(hist)) {
            for (const entry of hist) {
              if (entry && typeof entry === 'object' && entry.sent_at_iso) {
                const d = new Date(entry.sent_at_iso)
                if (!isNaN(d.getTime()) && d.toLocaleDateString('sv-SE') === todayLocal) {
                  countedFromHistory++
                }
              }
            }
          }
        } catch {}
      }
      if (countedFromHistory > 0) {
        count += countedFromHistory
      } else if (r.sent_at_iso) {
        const d = new Date(r.sent_at_iso)
        if (!isNaN(d.getTime()) && d.toLocaleDateString('sv-SE') === todayLocal) {
          count += 1
        }
      }
    }
    return count
  } catch {
    return 0
  }
}

/**
 * Ručni unos direktne donacije / donatora (člana Društva ili vanjske osobe/tvrtke)
 */
export function insertManualDonation(data: {
  member_id?: number | null
  name: string
  oib?: string
  email?: string
  phone?: string
  city?: string
  address?: string
  website?: string
  entity_type?: string
  donated_amount: string
  donated_at: string
  payment_method?: string
  donation_note?: string
}) {
  const memberId =
    data.member_id !== undefined && data.member_id !== null && Number.isFinite(Number(data.member_id)) && Number(data.member_id) > 0
      ? Number(data.member_id)
      : null
  const cleanName = (data.name || '').trim()
  const cleanAmount = String(data.donated_amount || '0').replace(',', '.').trim()
  const cleanDate = data.donated_at || new Date().toISOString().slice(0, 10)
  const cleanEmail = (data.email || '').trim().toLowerCase()
  const uniqueSuffix = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
  const emailNorm = cleanEmail || `direct-donor-${uniqueSuffix}@manual.local`
  const fullNote = [
    data.payment_method ? `Način uplate: ${data.payment_method}` : '',
    data.donation_note ? data.donation_note.trim() : ''
  ].filter(Boolean).join(' | ')
  const entityType = memberId ? 'clan' : (data.entity_type || 'fizicka_osoba')
  const sourceLabel = memberId ? 'member_direct' : 'manual_direct'
  const cleanMethod = String(data.payment_method || '').trim() || 'Žiro račun / Transakcijski račun'

  const stmtLead = db.prepare(`
    INSERT INTO leads (
      member_id, name, oib, entity_type, email, email_norm, phone, website, address, city,
      source, status, donated_at, donated_amount, donation_note, quality_score, quality_tier, is_hrd_member, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'donor', ?, ?, ?, 100, 'A', ?, datetime('now', 'localtime'), datetime('now', 'localtime'))
  `)
  const resLead = stmtLead.run(
    memberId,
    cleanName,
    data.oib || '',
    entityType,
    cleanEmail,
    emailNorm,
    data.phone || '',
    data.website || '',
    data.address || '',
    data.city || '',
    sourceLabel,
    cleanDate,
    cleanAmount,
    fullNote,
    memberId ? 1 : 0
  )
  const leadId = Number(resLead.lastInsertRowid)

  try {
    let sentRegistryEmailKey = emailNorm
    const existingSent = db
      .prepare('SELECT id FROM sent_registry WHERE email_norm = ? LIMIT 1')
      .get(sentRegistryEmailKey) as any
    if (existingSent) {
      sentRegistryEmailKey = cleanEmail
        ? `${cleanEmail}#don-${uniqueSuffix}`
        : `direct-donor-${uniqueSuffix}@manual.local`
    }

    db.prepare(`
      INSERT INTO sent_registry (
        lead_id, member_id, email_norm, recipient_email, oib, company_name, donor_name,
        subject, body, sent_at, status, delivery_status, donated_at, donated_amount, donation_note, payment_method, send_count, sent_history
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'donor', 'donated', ?, ?, ?, ?, 0, ?)
    `).run(
      leadId,
      memberId,
      sentRegistryEmailKey,
      cleanEmail || 'Izravna uplata (bez e-maila)',
      data.oib || '',
      cleanName,
      cleanName,
      memberId ? 'Izravna donacija člana Društva' : 'Izravna donacija (ručni unos)',
      fullNote || 'Donacija upisana ručno bez prethodne e-mail kampanje.',
      cleanDate,
      cleanDate,
      cleanAmount,
      fullNote,
      cleanMethod,
      JSON.stringify([
        `${cleanDate} - ${memberId ? 'Donacija člana Društva' : 'Ručno evidentirana direktna donacija'} (${cleanAmount} EUR)`,
      ])
    )
  } catch (e) {
    console.warn('[Mailcrawl DB] Warning inserting manual donation into sent_registry:', e)
  }

  return db.prepare('SELECT * FROM leads WHERE id = ?').get(leadId)
}
