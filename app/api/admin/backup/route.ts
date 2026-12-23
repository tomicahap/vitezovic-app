import { NextRequest, NextResponse } from 'next/server'
import { DatabaseService } from '@/lib/database'
import {
  getMailcrawlDbPath,
  getCompanyScraperDbPath,
  getPhysicalLibraryDbPath,
  getDigitalLibraryDbPath,
  getKartaDbPath,
  getAnalyticsDbPath,
} from '@/lib/db-path'
import { CHANGELOG_DATA } from '@/lib/changelog-data'
import { extractActor } from '@/lib/trash'
import Database from 'better-sqlite3'
import fs from 'fs'

export async function GET(request: NextRequest) {
  const actor = extractActor(request)
  if ((actor.role || '').trim().toLowerCase() !== 'admin') {
    return NextResponse.json(
      { error: 'Pristup odbijen. Izvoz sigurnosne kopije dopušten je isključivo administratoru.' },
      { status: 403 }
    )
  }
  try {
    const dbPath = DatabaseService.getDatabasePath()
    const rawDb = new Database(dbPath, { readonly: true })

    const safeAll = (table: string, dbInstance = rawDb) => {
      try {
        return dbInstance.prepare(`SELECT * FROM ${table}`).all()
      } catch {
        return []
      }
    }

    // Podaci iz sporednih baza ako postoje
    let donationsData: any = {}
    const mcPath = process.env.MAILCRAWL_DATABASE_PATH || getMailcrawlDbPath()
    if (fs.existsSync(mcPath)) {
      try {
        const mcDb = new Database(mcPath, { readonly: true })
        donationsData = {
          leads: safeAll('leads', mcDb),
          sent_registry: safeAll('sent_registry', mcDb),
          search_query_history: safeAll('search_query_history', mcDb),
          opt_out_registry: safeAll('opt_out_registry', mcDb),
          api_usage_logs: safeAll('api_usage_logs', mcDb),
          settings: safeAll('settings', mcDb)
        }
        mcDb.close()
      } catch (e) {
        console.warn('Mailcrawl export warning:', e)
      }
    }

    let scraperData: any = {}
    const csPath = getCompanyScraperDbPath()
    if (fs.existsSync(csPath)) {
      try {
        const csDb = new Database(csPath, { readonly: true })
        scraperData = {
          raw: safeAll('company_scraper_raw', csDb),
          enriched: safeAll('company_scraper_enriched', csDb),
          checkpoints: safeAll('company_scraper_checkpoints', csDb)
        }
        csDb.close()
      } catch (e) {
        console.warn('Company scraper export warning:', e)
      }
    }

    let physicalLibraryData: any = {}
    const physPath = getPhysicalLibraryDbPath()
    if (fs.existsSync(physPath)) {
      try {
        const physDb = new Database(physPath, { readonly: true })
        physicalLibraryData = {
          physical_books: safeAll('physical_books', physDb),
          physical_journals: safeAll('physical_journals', physDb),
          external_libraries: safeAll('external_libraries', physDb),
          library_contact_logs: safeAll('library_contact_logs', physDb),
        }
        physDb.close()
      } catch (e) {
        console.warn('Physical library export warning:', e)
      }
    }

    let digitalLibraryData: any = {}
    const digPath = getDigitalLibraryDbPath()
    if (fs.existsSync(digPath)) {
      try {
        const digDb = new Database(digPath, { readonly: true })
        digitalLibraryData = {
          digital_books: safeAll('digital_books', digDb),
          digital_book_pages: safeAll('digital_book_pages', digDb),
          digital_library_search_history: safeAll('digital_library_search_history', digDb),
          digital_library_presence: safeAll('digital_library_presence', digDb),
          digital_library_settings: safeAll('digital_library_settings', digDb),
        }
        digDb.close()
      } catch (e) {
        console.warn('Digital library export warning:', e)
      }
    }

    let kartaData: any = {}
    const kPath = getKartaDbPath()
    if (fs.existsSync(kPath)) {
      try {
        const kDb = new Database(kPath, { readonly: true })
        kartaData = {
          map_counters: safeAll('map_counters', kDb),
          map_researchers: safeAll('map_researchers', kDb),
          map_research_entries: safeAll('map_research_entries', kDb),
          map_entry_surnames: safeAll('map_entry_surnames', kDb),
          map_submissions: safeAll('map_submissions', kDb),
          map_contact_requests: safeAll('map_contact_requests', kDb),
          map_action_tokens: safeAll('map_action_tokens', kDb),
          map_layers: safeAll('map_layers', kDb),
          map_import_batches: safeAll('map_import_batches', kDb),
          map_import_errors: safeAll('map_import_errors', kDb),
          map_geocode_cache: safeAll('map_geocode_cache', kDb),
        }
        kDb.close()
      } catch (e) {
        console.warn('Karta export warning:', e)
      }
    }

    let analyticsData: any = {}
    const aPath = getAnalyticsDbPath()
    if (fs.existsSync(aPath)) {
      try {
        const aDb = new Database(aPath, { readonly: true })
        analyticsData = {
          analytics_visits: safeAll('analytics_visits', aDb),
          analytics_events: safeAll('analytics_events', aDb),
        }
        aDb.close()
      } catch (e) {
        console.warn('Analytics export warning:', e)
      }
    }

    const data = {
      exportedAt: new Date().toISOString(),
      appVersion: CHANGELOG_DATA[0]?.version || "v23.12.2026",
      appName: "Rodoslovac",
      members: safeAll('members'),
      payments: safeAll('payments'),
      meetings: safeAll('meetings'),
      meeting_participants: safeAll('meeting_participants'),
      attendance: safeAll('attendance'),
      lectures: safeAll('lectures'),
      votes: safeAll('votes'),
      vote_results: safeAll('vote_results'),
      polls: safeAll('polls'),
      poll_votes: safeAll('poll_votes'),
      projects: safeAll('projects'),
      research_inquiries: safeAll('research_inquiries'),
      inquiry_feedback: safeAll('inquiry_feedback'),
      contacts: safeAll('contacts'),
      useful_links: safeAll('useful_links'),
      vault: safeAll('vault'),
      google_drive_assets: safeAll('google_drive_assets'),
      mail_senders: safeAll('mail_senders'),
      mail_reads: safeAll('mail_reads'),
      user_login_tracking: safeAll('user_login_tracking'),
      trash_items: safeAll('trash_items'),
      board_announcements: safeAll('board_announcements'),
      archive_member_contacts: safeAll('archive_member_contacts'),
      external_users: safeAll('external_users'),
      ai_cache: safeAll('ai_cache'),
      book_index_settings: safeAll('book_index_settings'),
      book_index_search_usage: safeAll('book_index_search_usage'),
      indeks_submissions: safeAll('indeks_submissions'),
      settings: DatabaseService.getSettings(),
      activity_logs: DatabaseService.getLogs(10000),
      physicalLibrary: physicalLibraryData,
      digitalLibrary: digitalLibraryData,
      karta: kartaData,
      analytics: analyticsData,
      donations: donationsData,
      companyScraper: scraperData,
    }

    rawDb.close()

    const json = JSON.stringify(data, null, 2)
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
    
    return new Response(json, {
      headers: {
        'Content-Type': 'application/json',
        'Content-Disposition': `attachment; filename="vitezovic-backup-${timestamp}.json"`,
      },
    })
  } catch (error: any) {
    console.error('Backup error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
