import 'server-only';
import DatabaseConstructor from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import os from 'os';
// @ts-ignore
import AdmZip from 'adm-zip';
import { DatabaseService } from './database';
import {
  getMailcrawlDbPath,
  getCompanyScraperDbPath,
  getPhysicalLibraryDbPath,
  getDigitalLibraryDbPath,
  getKartaDbPath,
  getKartaDataDir,
  getAnalyticsDbPath,
} from './db-path';
import { getPhysicalLibraryDb } from './physical-library-db';
import { getDigitalLibraryDb } from './digital-library-db';
import { getKartaDb, KARTA_CRITICAL_TABLES } from './karta/db';
import { getAnalyticsDb, ANALYTICS_CRITICAL_TABLES } from './analytics/db';
import { CHANGELOG_DATA } from './changelog-data';
import { generateLibraryBackupExcel, generateMembersBackupExcel } from './backup-exports';

// Safety check for ESM/Next.js environment
const Database = (DatabaseConstructor as any).default || DatabaseConstructor;

export async function createBackupZip(): Promise<string> {
  const dbPath = DatabaseService.getDatabasePath();
  const dbDir = path.dirname(dbPath);

  // 1. Run WAL checkpoint to make sure all data is flushed from WAL to db file
  try {
    const sqlite = new Database(dbPath);
    sqlite.pragma('wal_checkpoint(TRUNCATE)');
    sqlite.close();
    console.log('[Backup] WAL checkpoint completed successfully.');
  } catch (e) {
    console.error('[Backup] Error running WAL checkpoint:', e);
  }

  // 2. Initialize ZIP
  const zip = new AdmZip();

  // Check and flush mailcrawl.db WAL if it exists
  const mailcrawlDbPath = process.env.MAILCRAWL_DATABASE_PATH || getMailcrawlDbPath();
  if (fs.existsSync(mailcrawlDbPath)) {
    try {
      const mcSqlite = new Database(mailcrawlDbPath);
      mcSqlite.pragma('wal_checkpoint(TRUNCATE)');
      mcSqlite.close();
      console.log('[Backup] Mailcrawl WAL checkpoint completed successfully.');
    } catch (e) {
      console.error('[Backup] Error running WAL checkpoint on mailcrawl.db:', e);
    }
  }

  // Check and flush company_scraper.db WAL if it exists
  const companyScraperDbPath = getCompanyScraperDbPath();
  if (fs.existsSync(companyScraperDbPath)) {
    try {
      const csSqlite = new Database(companyScraperDbPath);
      csSqlite.pragma('wal_checkpoint(TRUNCATE)');
      csSqlite.close();
      console.log('[Backup] Company scraper WAL checkpoint completed successfully.');
    } catch (e) {
      console.error('[Backup] Error running WAL checkpoint on company_scraper.db:', e);
    }
  }

  // Ensure separated library DBs are initialized & migrated, then run WAL checkpoint
  try { getPhysicalLibraryDb(); } catch {}
  try { getDigitalLibraryDb(); } catch {}

  const physicalLibraryDbPath = getPhysicalLibraryDbPath();
  if (fs.existsSync(physicalLibraryDbPath)) {
    try {
      const plSqlite = new Database(physicalLibraryDbPath);
      plSqlite.pragma('wal_checkpoint(TRUNCATE)');
      plSqlite.close();
      console.log('[Backup] Physical Library WAL checkpoint completed successfully.');
    } catch (e) {
      console.error('[Backup] Error running WAL checkpoint on physical_library.db:', e);
    }
  }

  const digitalLibraryDbPath = getDigitalLibraryDbPath();
  if (fs.existsSync(digitalLibraryDbPath)) {
    try {
      const dlSqlite = new Database(digitalLibraryDbPath);
      dlSqlite.pragma('wal_checkpoint(TRUNCATE)');
      dlSqlite.close();
      console.log('[Backup] Digital Library WAL checkpoint completed successfully.');
    } catch (e) {
      console.error('[Backup] Error running WAL checkpoint on digital_library.db:', e);
    }
  }

  // Ensure Karta DB is initialized & WAL flushed
  try { getKartaDb(); } catch {}
  const kartaDbPath = getKartaDbPath();
  if (fs.existsSync(kartaDbPath)) {
    try {
      const kSqlite = new Database(kartaDbPath);
      kSqlite.pragma('wal_checkpoint(TRUNCATE)');
      kSqlite.close();
      console.log('[Backup] Karta WAL checkpoint completed successfully.');
    } catch (e) {
      console.error('[Backup] Error running WAL checkpoint on karta.db:', e);
    }
  }

  // Ensure Analytics DB is initialized & WAL flushed
  try { getAnalyticsDb(); } catch {}
  const analyticsDbPath = getAnalyticsDbPath();
  if (fs.existsSync(analyticsDbPath)) {
    try {
      const aSqlite = new Database(analyticsDbPath);
      aSqlite.pragma('wal_checkpoint(TRUNCATE)');
      aSqlite.close();
      console.log('[Backup] Analytics WAL checkpoint completed successfully.');
    } catch (e) {
      console.error('[Backup] Error running WAL checkpoint on analytics.db:', e);
    }
  }

  // 3. Generate full Members & Library Excel exports for embedding inside ZIP
  let membersExport: { buffer: Buffer; memberCount: number; paymentsCount: number; functionsCount: number } | null = null;
  let libraryExport: { buffer: Buffer; booksCount: number; journalsCount: number; digitalBooksCount?: number } | null = null;
  try {
    membersExport = generateMembersBackupExcel();
    libraryExport = generateLibraryBackupExcel();
  } catch (expErr) {
    console.error('[Backup] Warning generating Excel exports for ZIP:', expErr);
  }

  // 4. Create manifest.json
  const hasPhysicalLibrary = fs.existsSync(physicalLibraryDbPath);
  const hasDigitalLibrary = fs.existsSync(digitalLibraryDbPath);
  const hasKarta = fs.existsSync(kartaDbPath);
  const hasAnalytics = fs.existsSync(analyticsDbPath);
  const hasMailcrawl = fs.existsSync(mailcrawlDbPath);
  const hasCompanyScraper = fs.existsSync(companyScraperDbPath);
  const manifest = {
    version: "1.7",
    appVersion: CHANGELOG_DATA[0]?.version || "v23.12.2026",
    timestamp: new Date().toISOString(),
    database: "database/app.db",
    physicalLibraryDatabase: hasPhysicalLibrary ? "database/physical_library.db" : undefined,
    digitalLibraryDatabase: hasDigitalLibrary ? "database/digital_library.db" : undefined,
    kartaDatabase: hasKarta ? "database/karta.db" : undefined,
    analyticsDatabase: hasAnalytics ? "database/analytics.db" : undefined,
    mailcrawlDatabase: hasMailcrawl ? "database/mailcrawl.db" : undefined,
    companyScraperDatabase: hasCompanyScraper ? "database/company_scraper.db" : undefined,
    separatedDatabases: {
      app: "database/app.db",
      physicalLibrary: hasPhysicalLibrary ? "database/physical_library.db" : null,
      digitalLibrary: hasDigitalLibrary ? "database/digital_library.db" : null,
      karta: hasKarta ? "database/karta.db" : null,
      analytics: hasAnalytics ? "database/analytics.db" : null,
      mailcrawl: hasMailcrawl ? "database/mailcrawl.db" : null,
      companyScraper: hasCompanyScraper ? "database/company_scraper.db" : null,
    },
    uploads: "uploads/",
    exports: {
      members: membersExport ? "exports/clanovi_export.xlsx" : null,
      library: libraryExport ? "exports/knjiznica_export.xlsx" : null,
      membersCount: membersExport?.memberCount ?? 0,
      booksCount: libraryExport?.booksCount ?? 0,
      journalsCount: libraryExport?.journalsCount ?? 0,
      digitalBooksCount: libraryExport?.digitalBooksCount ?? 0,
    }
  };
  zip.addFile("manifest.json", Buffer.from(JSON.stringify(manifest, null, 2), "utf8"));

  if (membersExport) {
    zip.addFile("exports/clanovi_export.xlsx", membersExport.buffer);
  }
  if (libraryExport) {
    zip.addFile("exports/knjiznica_export.xlsx", libraryExport.buffer);
  }

  // 4. Add database file into 'database' directory
  if (fs.existsSync(dbPath)) {
    const dbContent = fs.readFileSync(dbPath);
    zip.addFile("database/app.db", dbContent);
  } else {
    throw new Error('Database file does not exist at ' + dbPath);
  }

  // 4a-phys & 4a-dig. Add separated physical & digital library database files if present
  if (fs.existsSync(physicalLibraryDbPath)) {
    zip.addFile("database/physical_library.db", fs.readFileSync(physicalLibraryDbPath));
  }
  if (fs.existsSync(digitalLibraryDbPath)) {
    zip.addFile("database/digital_library.db", fs.readFileSync(digitalLibraryDbPath));
  }
  if (fs.existsSync(kartaDbPath)) {
    zip.addFile("database/karta.db", fs.readFileSync(kartaDbPath));
  }
  if (fs.existsSync(analyticsDbPath)) {
    zip.addFile("database/analytics.db", fs.readFileSync(analyticsDbPath));
  }
  const kartaDataDir = getKartaDataDir();
  const kartaLayersDir = path.join(kartaDataDir, 'layers');
  if (fs.existsSync(kartaLayersDir) && fs.readdirSync(kartaLayersDir).length > 0) {
    zip.addLocalFolder(kartaLayersDir, 'karta_assets/layers');
  }
  const kartaIconsDir = path.join(kartaDataDir, 'icons');
  if (fs.existsSync(kartaIconsDir) && fs.readdirSync(kartaIconsDir).length > 0) {
    zip.addLocalFolder(kartaIconsDir, 'karta_assets/icons');
  }

  // 4b. Add mailcrawl database file if present
  if (fs.existsSync(mailcrawlDbPath)) {
    const mcContent = fs.readFileSync(mailcrawlDbPath);
    zip.addFile("database/mailcrawl.db", mcContent);
  }

  // 4c. Add company_scraper database file if present
  if (fs.existsSync(companyScraperDbPath)) {
    const csContent = fs.readFileSync(companyScraperDbPath);
    zip.addFile("database/company_scraper.db", csContent);
  }

  // 5. Add uploads folder into 'uploads' directory
  const uploadsPath = process.env.UPLOAD_FOLDER || path.join(process.cwd(), 'data', 'uploads');
  if (fs.existsSync(uploadsPath)) {
    const files = fs.readdirSync(uploadsPath);
    if (files.length > 0) {
      zip.addLocalFolder(uploadsPath, 'uploads');
    } else {
      console.log('[Backup] Uploads folder is empty.');
    }
  } else {
    console.log('[Backup] Uploads folder does not exist at ' + uploadsPath);
  }

  // 6. Write to a temporary file inside data folder
  const tempZipPath = path.join(dbDir, `backup_temp_${Date.now()}.zip`);
  zip.writeZip(tempZipPath);
  return tempZipPath;
}

export function cleanCredential(val: string | null | undefined): string {
  if (!val) return '';
  
  // 1. Remove non-printable and control characters (like \r, \n, \t, etc.), and zero-width spaces
  let str = val.replace(/[\u0000-\u001F\u007F-\u009F\u200B\u200C\u200D\uFEFF]/g, '');
  
  // 2. Trim whitespace
  str = str.trim();
  
  // 3. Strip surrounding double or single quotes if present
  while (str.length >= 2 && (
    (str.startsWith('"') && str.endsWith('"')) || 
    (str.startsWith("'") && str.endsWith("'"))
  )) {
    str = str.slice(1, -1).trim();
  }
  
  return str;
}

export async function getDropboxAccessToken(appKey: string, appSecret: string, refreshToken: string): Promise<string> {
  const tokenUrl = 'https://api.dropboxapi.com/oauth2/token';
  
  const cleanAppKey = cleanCredential(appKey);
  const cleanAppSecret = cleanCredential(appSecret);
  const cleanRefreshToken = cleanCredential(refreshToken);

  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: cleanRefreshToken,
      client_id: cleanAppKey,
      client_secret: cleanAppSecret,
    }).toString(),
  });

  if (!response.ok) {
    const errText = await response.text();
    console.error(`[Dropbox Auth] Refresh failed. Refresh token length: ${cleanRefreshToken.length}. Start: ${cleanRefreshToken.substring(0, 10)}... End: ...${cleanRefreshToken.substring(Math.max(0, cleanRefreshToken.length - 10))}`);
    throw new Error(`Failed to refresh Dropbox token: ${response.statusText} (${errText})`);
  }

  const data = (await response.json()) as any;
  if (!data.access_token) {
    throw new Error('No access token returned from Dropbox OAuth');
  }

  return data.access_token;
}

export async function uploadBufferToDropboxWithToken(
  fileContent: Buffer,
  fileName: string,
  accessToken: string,
  folderPath: string
): Promise<string> {
  const cleanFolder = folderPath.startsWith('/') ? folderPath : `/${folderPath}`;
  const cleanFolderNoTrailing = cleanFolder.endsWith('/') && cleanFolder.length > 1 ? cleanFolder.slice(0, -1) : cleanFolder;
  const dropboxDestPath = cleanFolderNoTrailing === '/' ? `/${fileName}` : `${cleanFolderNoTrailing}/${fileName}`;

  const uploadUrl = 'https://content.dropboxapi.com/2/files/upload';
  const apiArgs = {
    path: dropboxDestPath,
    mode: 'add',
    autorename: true,
    mute: false,
    strict_conflict: false,
  };

  const response = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Dropbox-API-Arg': JSON.stringify(apiArgs),
      'Content-Type': 'application/octet-stream',
    },
    body: fileContent as any,
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Dropbox upload failed: ${response.statusText} (${errText})`);
  }

  const resData = (await response.json()) as any;
  return resData.path_display || dropboxDestPath;
}

export async function uploadToDropbox(
  filePath: string,
  fileName: string,
  appKey: string,
  appSecret: string,
  refreshToken: string,
  folderPath: string
): Promise<string> {
  const accessToken = await getDropboxAccessToken(appKey, appSecret, refreshToken);
  const fileContent = fs.readFileSync(filePath);
  return uploadBufferToDropboxWithToken(fileContent, fileName, accessToken, folderPath);
}

export async function runBackup(): Promise<{ success: boolean; message: string }> {
  const settings = DatabaseService.getSettings();
  if (!settings) {
    return { success: false, message: 'Nije moguće dohvatiti postavke baze podataka.' };
  }

  const { dropboxAppKey, dropboxAppSecret, dropboxRefreshToken, dropboxFolderPath } = settings;
  if (!dropboxAppKey || !dropboxAppSecret || !dropboxRefreshToken) {
    return { success: false, message: 'Dropbox integracija nije u potpunosti konfigurirana.' };
  }

  const folder = dropboxFolderPath || '/backups';
  let tempZipPath = '';

  try {
    console.log('[Backup] Starting backup process...');
    tempZipPath = await createBackupZip();
    console.log('[Backup] Temporary ZIP created at:', tempZipPath);

    const membersExport = generateMembersBackupExcel();
    const libraryExport = generateLibraryBackupExcel();

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `backup_${timestamp}.zip`;
    const membersFileName = `clanovi_export_${timestamp}.xlsx`;
    const libraryFileName = `knjiznica_export_${timestamp}.xlsx`;

    console.log('[Backup] Uploading ZIP + Members Excel + Library Excel to Dropbox...');
    const accessToken = await getDropboxAccessToken(dropboxAppKey, dropboxAppSecret, dropboxRefreshToken);
    const zipContent = fs.readFileSync(tempZipPath);

    const destPath = await uploadBufferToDropboxWithToken(zipContent, fileName, accessToken, folder);
    const membersDestPath = await uploadBufferToDropboxWithToken(
      membersExport.buffer,
      membersFileName,
      accessToken,
      folder
    );
    const libraryDestPath = await uploadBufferToDropboxWithToken(
      libraryExport.buffer,
      libraryFileName,
      accessToken,
      folder
    );
    console.log('[Backup] Uploaded successfully:', destPath, membersDestPath, libraryDestPath);

    // Update status in DB
    const lastBackupTime = new Date().toISOString();
    const summaryText = `Success: ${destPath} + ${membersDestPath} (${membersExport.memberCount} članova) + ${libraryDestPath} (${libraryExport.booksCount} knjiga, ${libraryExport.journalsCount} časopisa)`;
    DatabaseService.updateSettings({
      lastBackupTimestamp: lastBackupTime,
      lastBackupStatus: summaryText
    });

    try {
      DatabaseService.insertLog({
        userId: 'system',
        userName: 'Sustav (Backup)',
        userRole: 'admin',
        action: 'Automatski/Dropbox backup završen',
        details: `Spremljeni ZIP (${destPath}), izvoz članova (${membersDestPath}: ${membersExport.memberCount} članova) i izvoz knjižnice (${libraryDestPath}: ${libraryExport.booksCount} knjiga, ${libraryExport.journalsCount} časopisa).`,
        timestamp: lastBackupTime,
      });
    } catch {}

    return {
      success: true,
      message: `Backup uspješno spremljen na Dropbox: ${destPath}, ${membersDestPath}, ${libraryDestPath}`,
    };
  } catch (error: any) {
    console.error('[Backup] Backup failed:', error);
    
    DatabaseService.updateSettings({
      lastBackupStatus: `Error: ${error.message}`
    });

    return { success: false, message: `Greška: ${error.message}` };
  } finally {
    if (tempZipPath && fs.existsSync(tempZipPath)) {
      try {
        fs.unlinkSync(tempZipPath);
        console.log('[Backup] Temporary file cleaned up.');
      } catch (err) {
        console.error('[Backup] Failed to delete temp zip:', err);
      }
    }
  }
}

export async function runPreRestoreBackup(): Promise<{ success: boolean; message: string }> {
  const settings = DatabaseService.getSettings();
  if (!settings) {
    return { success: false, message: 'Nije moguće dohvatiti postavke baze podataka.' };
  }

  const { dropboxAppKey, dropboxAppSecret, dropboxRefreshToken, dropboxFolderPath } = settings;
  if (!dropboxAppKey || !dropboxAppSecret || !dropboxRefreshToken) {
    return { success: false, message: 'Dropbox integracija nije u potpunosti konfigurirana. Preskačem automatski pre-restore backup.' };
  }

  const folder = dropboxFolderPath || '/backups';
  let tempZipPath = '';

  try {
    console.log('[Backup] Starting pre-restore backup process...');
    tempZipPath = await createBackupZip();
    
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `backup_PRE_RESTORE_${timestamp}.zip`;

    console.log('[Backup] Uploading pre-restore backup to Dropbox...');
    const destPath = await uploadToDropbox(
      tempZipPath,
      fileName,
      dropboxAppKey,
      dropboxAppSecret,
      dropboxRefreshToken,
      folder
    );
    console.log('[Backup] Pre-restore backup uploaded successfully to:', destPath);
    return { success: true, message: `Pre-restore backup uspješno spremljen na Dropbox: ${destPath}` };
  } catch (error: any) {
    console.error('[Backup] Pre-restore backup failed:', error);
    return { success: false, message: `Greška pri pre-restore backupu: ${error.message}` };
  } finally {
    if (tempZipPath && fs.existsSync(tempZipPath)) {
      try { fs.unlinkSync(tempZipPath); } catch (err) { console.error(err); }
    }
  }
}

export interface BackupSimulationReport {
  success: boolean
  isReadyForRestore: boolean
  source: string
  integrityCheck: string
  foreignKeyErrors: number
  manifest?: any
  tablesFound: string[]
  missingTables: string[]
  missingColumns?: string[]
  databases?: {
    app: { present: boolean; integrity: string; tableCount: number; separatedOk: boolean }
    physicalLibrary: { present: boolean; integrity: string; tableCount: number; separatedOk: boolean }
    digitalLibrary: { present: boolean; integrity: string; tableCount: number; separatedOk: boolean }
    karta?: { present: boolean; integrity: string; tableCount: number; separatedOk: boolean }
    analytics?: { present: boolean; integrity: string; tableCount: number; separatedOk: boolean }
    mailcrawl: { present: boolean; integrity: string; tableCount: number; separatedOk: boolean }
    companyScraper: { present: boolean; integrity: string; tableCount: number; separatedOk: boolean }
  }
  audit: Record<string, { backupCount: number; liveCount: number; diff: number; label: string }>
  uploads: {
    totalFiles: number
    totalSizeMB: number
    missingReferencedFiles: string[]
  }
  exports?: {
    membersExcelPresent: boolean
    libraryExcelPresent: boolean
  }
  warnings: string[]
  testedAt: string
}

export async function simulateBackupRestore(
  providedBuffer?: Buffer | null,
  fileName: string = "automatic_system_backup.zip"
): Promise<BackupSimulationReport> {
  const simId = `sim_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`
  const simDir = path.join(os.tmpdir(), simId)
  fs.mkdirSync(simDir, { recursive: true })

  let tempCreatedZip: string | null = null

  try {
    let zipBuffer: Buffer

    if (providedBuffer && providedBuffer.length > 0) {
      zipBuffer = providedBuffer
    } else {
      // Generate a fresh backup zip to test the exact automated backup pipeline
      tempCreatedZip = await createBackupZip()
      zipBuffer = fs.readFileSync(tempCreatedZip)
    }

    const isDirectSqlite = zipBuffer.slice(0, 15).toString("utf8") === "SQLite format 3"
    let zipEntries: any[] = []
    let dbBuffer: Buffer | null = null
    let manifestData: any = null

    if (isDirectSqlite) {
      dbBuffer = zipBuffer
    } else {
      const zip = new AdmZip(zipBuffer)
      zipEntries = zip.getEntries()

      const manifestEntry = zipEntries.find((e: any) => e.entryName === "manifest.json")
      if (manifestEntry) {
        try {
          manifestData = JSON.parse(manifestEntry.getData().toString("utf8"))
          if (manifestData.database) {
            const dbEntry = zipEntries.find((e: any) => e.entryName === manifestData.database)
            if (dbEntry) {
              dbBuffer = dbEntry.getData()
            }
          }
        } catch (e) {
          console.warn("[Simulate Backup] Manifest parsing failed:", e)
        }
      }

      if (!dbBuffer) {
        // Fallback: look for any .db file
        const dbEntry = zipEntries.find(
          (e: any) =>
            e.entryName === "database/app.db" ||
            e.entryName === "db" ||
            (e.entryName.endsWith(".db") &&
              !e.entryName.includes("mailcrawl") &&
              !e.entryName.includes("company_scraper"))
        )
        if (dbEntry) {
          dbBuffer = dbEntry.getData()
        }
      }
    }

    if (!dbBuffer) {
      throw new Error("Datoteka baze podataka (app.db) nije pronađena unutar ZIP arhive.")
    }

    // Extract database to isolated simulation folder
    const simDbPath = path.join(simDir, "sim_test.db")
    fs.writeFileSync(simDbPath, dbBuffer)

    // Open isolated test database in read-only mode
    const testDb = new Database(simDbPath, { readonly: true })

    const warnings: string[] = []

    // 1. Run PRAGMA integrity_check
    const integrityRows = testDb.pragma("integrity_check") as any[]
    const integrityCheck = integrityRows?.[0]?.integrity_check || "unknown"

    // 2. Run PRAGMA foreign_key_check
    const fkRows = testDb.pragma("foreign_key_check") as any[]
    const foreignKeyErrors = Array.isArray(fkRows) ? fkRows.length : 0

    // 3. Schema audit (all modules: members, meetings, lectures, library, projects, polls, vault, etc.)
    const expectedTables = [
      { name: "members", label: "Članovi društva" },
      { name: "payments", label: "Uplate članarina" },
      { name: "meetings", label: "Sjednice i dnevni red" },
      { name: "meeting_participants", label: "Sudionici sjednica" },
      { name: "lectures", label: "Predavanja i druženja" },
      { name: "votes", label: "Odluke i glasovanja" },
      { name: "vote_results", label: "Evidencija glasačkih listića" },
      { name: "polls", label: "Ankete članstva" },
      { name: "poll_votes", label: "Odgovori na ankete" },
      { name: "projects", label: "Projekti društva" },
      { name: "research_inquiries", label: "Upiti i istraživanja" },
      { name: "inquiry_feedback", label: "Ocjene zadovoljstva istraživanja" },
      { name: "contacts", label: "Adresar i kontakti" },
      { name: "useful_links", label: "Korisni linkovi" },
      { name: "activity_logs", label: "Dnevnik aktivnosti (Logovi)" },
      { name: "attendance", label: "Prisutnost na sjednicama" },
      { name: "vault", label: "Trezor (Sigurni zapisi)" },
      { name: "google_drive_assets", label: "Google Drive datoteke" },
      { name: "mail_senders", label: "Evidencija pošiljatelja e-mailova" },
      { name: "mail_reads", label: "Evidencija pročitanih mailova (bez odgovora)" },
      { name: "user_login_tracking", label: "Evidencija prijava i potvrda novosti" },
      { name: "trash_items", label: "Smeće (obrisane stavke)" },
      { name: "board_announcements", label: "Poslane obavijesti tijelima društva" },
      { name: "archive_member_contacts", label: "Arhiv (Evidencija kontaktiranja članova)" },
      { name: "external_users", label: "Vanjski suradnici (nisu članovi)" },
      { name: "ai_cache", label: "AI predmemorija (trijaža i sažeci)" },
      { name: "book_index_settings", label: "Postavke AI Knjižnice (Book Index)" },
      { name: "book_index_search_usage", label: "Evidencija pretraga i tokena AI Knjižnice" },
      { name: "indeks_submissions", label: "Rodoslovni indeks (GEDCOM prijave)" },
      { name: "settings", label: "Postavke sustava (uklj. Ime Administratora)" }
    ]

    const allTablesInTest = (testDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]).map(
      (r) => r.name
    )

    const tablesFound: string[] = []
    const missingTables: string[] = []

    for (const t of expectedTables) {
      if (allTablesInTest.includes(t.name)) {
        tablesFound.push(t.name)
      } else {
        missingTables.push(t.name)
      }
    }

    // 4. Counts in backup vs live database
    const liveDbPath = DatabaseService.getDatabasePath()
    let liveDb: any = null
    try {
      liveDb = new Database(liveDbPath, { readonly: true })
    } catch (e) {
      console.warn("[Simulate Backup] Could not open live db in readonly mode:", e)
    }

    const audit: Record<string, { backupCount: number; liveCount: number; diff: number; label: string }> = {}

    for (const t of expectedTables) {
      if (!tablesFound.includes(t.name)) continue

      let bCount = 0
      let lCount = 0

      try {
        const bRes = testDb.prepare(`SELECT COUNT(*) as c FROM ${t.name}`).get() as any
        bCount = bRes?.c || 0
      } catch (e) {}

      if (liveDb) {
        try {
          const lRes = liveDb.prepare(`SELECT COUNT(*) as c FROM ${t.name}`).get() as any
          lCount = lRes?.c || 0
        } catch (e) {}
      }

      audit[t.name] = {
        backupCount: bCount,
        liveCount: lCount,
        diff: bCount - lCount,
        label: t.label
      }
    }

    if (liveDb) {
      try { liveDb.close() } catch (e) {}
    }

    // 4a-bis. Provjera odvojenosti glavne baze (app.db) i kritičnih stupaca sheme
    const forbiddenInApp = [
      "library_books",
      "library_journals",
      "physical_books",
      "physical_journals",
      "external_libraries",
      "library_contact_logs",
      "digital_books",
      "digital_book_pages",
      "digital_book_pages_fts",
      "digital_library_search_history",
      "digital_library_presence",
      "digital_library_settings",
      "leads",
      "sent_registry",
      "search_query_history",
      "opt_out_registry",
      "api_usage_logs",
      "company_scraper_raw",
      "company_scraper_enriched",
      "company_scraper_checkpoints",
      "map_researchers",
      "map_research_entries",
      "map_submissions",
      "map_contact_requests",
      "analytics_visits",
      "analytics_events",
    ]
    const mixedInApp = forbiddenInApp.filter((t) => allTablesInTest.includes(t))
    const appSeparatedOk = mixedInApp.length === 0
    if (!appSeparatedOk) {
      warnings.push(
        `Narušena odvojenost baza: glavna baza (app.db) sadrži tablice drugih modula (${mixedInApp.join(", ")}).`
      )
    }

    const criticalColumnsSpec: Record<string, string[]> = {
      members: [
        "access_rights",
        "status_clana",
        "datum_zadnje_uplate",
        "last_payment_reminder_at",
        "payment_reminder_count",
        "payment_reminder_history",
        "last_missing_data_email_at",
        "data_form_token",
        "data_form_single_use",
        "data_form_session_nonce",
        "invitation_token",
        "invitation_token_expires_at",
        "do_not_contact",
        "do_not_contact_date",
        "do_not_contact_note",
        "statute_accepted",
        "statute_accepted_at",
        "membership_application_status",
        "membership_approved_at",
        "membership_approved_by",
      ],
      research_inquiries: [
        "requester_email",
        "email_logs",
        "source_messages",
        "gmail_message_id",
        "gmail_thread_id",
        "project_id",
        "drive_folder_id",
        "drive_folder_url",
      ],
      inquiry_feedback: [
        "inquiry_id",
        "sent_at",
        "submitted_at",
        "average_rating",
        "financial_support",
        "payment_info_sent_at",
        "payment_info_sent_to",
      ],
      settings: [
        "adminName",
        "boardNotice",
        "boardNoticeAuthor",
        "boardNoticeDate",
        "missingDataEmailSubject",
        "birthdayEmailSubject",
        "googleDriveResearchFolderId",
        "googleDriveEventsFolderId",
        "digital_library_stats",
      ],
      trash_items: ["entity_type", "data_json", "deleted_by_name", "status"],
      board_announcements: ["subject", "message", "sender_name", "recipients_json", "attachments", "sent_at"],
      archive_member_contacts: ["member_id", "contacted", "contacted_at", "contact_result", "note"],
      external_users: ["name", "email", "is_active", "access_rights", "invitation_token"],
      projects: ["contributors", "contributor_template_id"],
      meetings: ["attendee_ids", "external_attendees", "drive_folder_id", "drive_folder_url"],
      lectures: ["attendee_ids", "external_attendees", "drive_folder_id", "drive_folder_url", "date_tbd", "planned_month"],
      book_index_settings: [
        "enabled",
        "api_url",
        "default_mode",
        "default_min_similarity",
        "daily_user_query_limit",
        "daily_token_warning_threshold",
      ],
      indeks_submissions: [
        "first_name",
        "last_name",
        "email",
        "stored_filename",
        "file_url",
        "status",
        "mail_sent",
        "created_at",
      ],
    }
    const missingColumns: string[] = []
    for (const [tbl, cols] of Object.entries(criticalColumnsSpec)) {
      if (!allTablesInTest.includes(tbl)) continue
      try {
        const tblCols = (testDb.pragma(`table_info(${tbl})`) as any[]).map((c: any) => c.name)
        for (const col of cols) {
          if (!tblCols.includes(col)) {
            missingColumns.push(`${tbl}.${col}`)
          }
        }
      } catch {}
    }
    if (missingColumns.length > 0) {
      warnings.push(
        `U testiranom backupu nedostaju noviji stupci sheme (${missingColumns.join(", ")}). Bit će automatski dopunjeni prilikom povrata.`
      )
    }

    // 4b. Audit Mailcrawl database (Donations & Campaigns module)
    const mcEntry = zipEntries.find((e: any) => e.entryName === "database/mailcrawl.db" || e.entryName === "mailcrawl.db");
    let mcIntegrityCheck = "not_present";
    let mcTableCount = 0;
    let mcSeparatedOk = true;
    if (mcEntry) {
      try {
        const simMcDbPath = path.join(simDir, "sim_mailcrawl.db");
        fs.writeFileSync(simMcDbPath, mcEntry.getData());
        const testMcDb = new Database(simMcDbPath, { readonly: true });
        const mcIntegrityRows = testMcDb.pragma("integrity_check") as any[];
        mcIntegrityCheck = mcIntegrityRows?.[0]?.integrity_check || "unknown";

        const mcExpectedTables = [
          { name: "leads", label: "Donacije (Kandidati, nacrti i ručni donatori)" },
          { name: "sent_registry", label: "Donacije (Registar poslanih i uplate)" },
          { name: "search_query_history", label: "Donacije (Povijest pretraživanih pojmova)" },
          { name: "opt_out_registry", label: "Donacije (Lista odjava / Ne kontaktirati)" },
          { name: "api_usage_logs", label: "Donacije (Potrošnja API kvota)" },
          { name: "settings", label: "Donacije (Postavke kampanje)" }
        ];

        const allMcTablesInTest = (testMcDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]).map(
          (r: any) => r.name
        );
        mcTableCount = allMcTablesInTest.length;

        const forbiddenInMc = ["members", "payments", "meetings", "company_scraper_raw", "company_scraper_enriched"];
        const mixedInMc = forbiddenInMc.filter((t) => allMcTablesInTest.includes(t));
        if (mixedInMc.length > 0) {
          mcSeparatedOk = false;
          warnings.push(
            `Narušena odvojenost baza: baza donacija (mailcrawl.db) sadrži tuđe tablice (${mixedInMc.join(", ")}).`
          );
        }

        const liveMcDbPath = process.env.MAILCRAWL_DATABASE_PATH || getMailcrawlDbPath();
        let liveMcDb: any = null;
        if (fs.existsSync(liveMcDbPath)) {
          try {
            liveMcDb = new Database(liveMcDbPath, { readonly: true });
          } catch (e) {
            console.warn("[Simulate Backup] Could not open live mailcrawl db in readonly mode:", e);
          }
        }

        for (const t of mcExpectedTables) {
          if (allMcTablesInTest.includes(t.name)) {
            tablesFound.push(`donations_${t.name}`);
          } else {
            missingTables.push(`donations_${t.name}`);
            continue;
          }

          let bCount = 0;
          let lCount = 0;

          try {
            const bRes = testMcDb.prepare(`SELECT COUNT(*) as c FROM ${t.name}`).get() as any;
            bCount = bRes?.c || 0;
          } catch (e) {}

          if (liveMcDb) {
            try {
              const lRes = liveMcDb.prepare(`SELECT COUNT(*) as c FROM ${t.name}`).get() as any;
              lCount = lRes?.c || 0;
            } catch (e) {}
          }

          audit[`donations_${t.name}`] = {
            backupCount: bCount,
            liveCount: lCount,
            diff: bCount - lCount,
            label: t.label
          };
        }

        if (liveMcDb) {
          try { liveMcDb.close(); } catch (e) {}
        }

        // Provjera ključnih novih stupaca u mailcrawl.db (stariji backupovi automatski ih dobivaju pri povratu)
        const mcColumnChecks = [
          { table: "leads", column: "quality_score" },
          { table: "leads", column: "quality_tier" },
          { table: "leads", column: "is_hrd_member" },
          { table: "sent_registry", column: "delivery_status" },
          { table: "sent_registry", column: "receipt_issued" },
          { table: "sent_registry", column: "public_ack_consent" },
          { table: "sent_registry", column: "followup_subject" },
          { table: "sent_registry", column: "followup_body" },
          { table: "sent_registry", column: "followup_status" },
        ];
        for (const chk of mcColumnChecks) {
          if (allMcTablesInTest.includes(chk.table)) {
            const cols = (testMcDb.pragma(`table_info(${chk.table})`) as any[]).map((c: any) => c.name);
            if (!cols.includes(chk.column)) {
              warnings.push(
                `Stariji format baze donacija (${chk.table}.${chk.column} nedostaje) — pri povratu će biti automatski nadograđen.`
              );
            }
          }
        }

        testMcDb.close();

        if (mcIntegrityCheck !== "ok") {
          warnings.push(`Integritet baze donacija (mailcrawl.db): ${mcIntegrityCheck}`);
        }
      } catch (mcErr: any) {
        mcIntegrityCheck = "failed";
        console.error("[Simulate Backup] Greška pri provjeri baze donacija:", mcErr);
        warnings.push(`Provjera baze donacija: ${mcErr.message}`);
      }
    }

    // 4c. Audit Company Scraper database (company_scraper.db)
    const csEntry = zipEntries.find((e: any) => e.entryName === "database/company_scraper.db" || e.entryName === "company_scraper.db");
    let csIntegrityCheck = "not_present";
    let csTableCount = 0;
    let csSeparatedOk = true;
    if (csEntry) {
      try {
        const simCsDbPath = path.join(simDir, "sim_company_scraper.db");
        fs.writeFileSync(simCsDbPath, csEntry.getData());
        const testCsDb = new Database(simCsDbPath, { readonly: true });
        const csIntegrityRows = testCsDb.pragma("integrity_check") as any[];
        csIntegrityCheck = csIntegrityRows?.[0]?.integrity_check || "unknown";

        const csExpectedTables = [
          { name: "company_scraper_raw", label: "Scraper tvrtki (Sirovi registar)" },
          { name: "company_scraper_enriched", label: "Scraper tvrtki (Obogaćeni web kontakti)" },
          { name: "company_scraper_checkpoints", label: "Scraper tvrtki (Kontrolne točke / Resume)" }
        ];

        const allCsTables = (testCsDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]).map(
          (r: any) => r.name
        );
        csTableCount = allCsTables.length;

        const forbiddenInCs = ["members", "payments", "leads", "sent_registry", "opt_out_registry"];
        const mixedInCs = forbiddenInCs.filter((t) => allCsTables.includes(t));
        if (mixedInCs.length > 0) {
          csSeparatedOk = false;
          warnings.push(
            `Narušena odvojenost baza: baza tvrtki (company_scraper.db) sadrži tuđe tablice (${mixedInCs.join(", ")}).`
          );
        }

        const liveCsDbPath = getCompanyScraperDbPath();
        let liveCsDb: any = null;
        if (fs.existsSync(liveCsDbPath)) {
          try {
            liveCsDb = new Database(liveCsDbPath, { readonly: true });
          } catch {}
        }

        for (const t of csExpectedTables) {
          if (allCsTables.includes(t.name)) {
            tablesFound.push(`scraper_${t.name}`);
            let bCount = 0;
            let lCount = 0;
            try {
              bCount = (testCsDb.prepare(`SELECT COUNT(*) as c FROM ${t.name}`).get() as any)?.c || 0;
            } catch {}
            if (liveCsDb) {
              try {
                lCount = (liveCsDb.prepare(`SELECT COUNT(*) as c FROM ${t.name}`).get() as any)?.c || 0;
              } catch {}
            }
            audit[`scraper_${t.name}`] = {
              backupCount: bCount,
              liveCount: lCount,
              diff: bCount - lCount,
              label: t.label
            };
          } else {
            missingTables.push(`scraper_${t.name}`);
          }
        }

        if (liveCsDb) {
          try { liveCsDb.close(); } catch {}
        }
        testCsDb.close();

        if (csIntegrityCheck !== "ok") {
          warnings.push(`Integritet baze tvrtki (company_scraper.db): ${csIntegrityCheck}`);
        }
      } catch (csErr: any) {
        csIntegrityCheck = "failed";
        warnings.push(`Provjera baze tvrtki: ${csErr.message}`);
      }
    }

    // 5. Uploads & Excel exports audit
    const uploadEntries = zipEntries.filter((e: any) => !e.isDirectory && e.entryName.startsWith("uploads/"))
    const membersExportEntry = zipEntries.find((e: any) => !e.isDirectory && e.entryName === "exports/clanovi_export.xlsx")
    const libraryExportEntry = zipEntries.find((e: any) => !e.isDirectory && e.entryName === "exports/knjiznica_export.xlsx")
    const membersExcelPresent = Boolean(membersExportEntry && (membersExportEntry.header?.size || 0) > 0)
    const libraryExcelPresent = Boolean(libraryExportEntry && (libraryExportEntry.header?.size || 0) > 0)
    if (manifestData && Number(manifestData.version) >= 1.4) {
      if (!membersExcelPresent) {
        warnings.push("U backup ZIP-u nedostaje Excel izvoz članova (exports/clanovi_export.xlsx).")
      }
      if (!libraryExcelPresent) {
        warnings.push("U backup ZIP-u nedostaje Excel izvoz knjižnice (exports/knjiznica_export.xlsx).")
      }
    }
    const totalFiles = uploadEntries.length
    const totalBytes = uploadEntries.reduce((acc: number, cur: any) => acc + (cur.header?.size || 0), 0)
    const totalSizeMB = Math.round((totalBytes / (1024 * 1024)) * 100) / 100

    // Missing referenced files check
    const missingReferencedFiles: string[] = []
    const zipFileNames = new Set(uploadEntries.map((e: any) => path.basename(e.entryName)))

    const checkAttachmentRaw = (raw: any) => {
      if (!raw) return
      let atts: any[] = []
      if (typeof raw === 'string' && (raw.startsWith('[') || raw.startsWith('{'))) {
        const parsed = JSON.parse(raw)
        atts = Array.isArray(parsed) ? parsed : [parsed]
      } else if (typeof raw === 'string') {
        atts = [{ url: raw }]
      }
      for (const a of atts) {
        const url = typeof a === 'string' ? a : (a?.url || a?.path || '')
        if (url && url.startsWith('/api/uploads/')) {
          const fname = url.replace('/api/uploads/', '')
          if (!zipFileNames.has(fname) && !missingReferencedFiles.includes(fname)) {
            missingReferencedFiles.push(fname)
          }
        }
      }
    }

    // Check attachments in all modules on app.db (meetings, lectures, projects, research_inquiries, board_announcements)
    const tablesWithAttachments = ['meetings', 'lectures', 'projects', 'research_inquiries', 'board_announcements']
    for (const tbl of tablesWithAttachments) {
      if (!tablesFound.includes(tbl)) continue
      try {
        const rows = testDb.prepare(`SELECT attachments FROM ${tbl} WHERE attachments IS NOT NULL`).all() as any[]
        for (const r of rows) {
          try {
            checkAttachmentRaw(r.attachments)
          } catch (e) {}
        }
      } catch (e) {}
    }
    if (tablesFound.includes('indeks_submissions')) {
      try {
        const rows = testDb.prepare("SELECT file_url FROM indeks_submissions WHERE file_url IS NOT NULL AND file_url != ''").all() as any[]
        for (const r of rows) {
          try {
            checkAttachmentRaw(r.file_url)
          } catch {}
        }
      } catch {}
    }

    testDb.close()

    // 4d. Audit Physical Library database (physical_library.db)
    const physEntry = zipEntries.find(
      (e: any) => e.entryName === "database/physical_library.db" || e.entryName === "physical_library.db"
    )
    let physIntegrityCheck = "not_present"
    let physTableCount = 0
    let physSeparatedOk = true
    if (physEntry) {
      try {
        const simPhysDbPath = path.join(simDir, "sim_physical_library.db")
        fs.writeFileSync(simPhysDbPath, physEntry.getData())
        const testPhysDb = new Database(simPhysDbPath, { readonly: true })
        const physIntegrityRows = testPhysDb.pragma("integrity_check") as any[]
        physIntegrityCheck = physIntegrityRows?.[0]?.integrity_check || "unknown"

        const physExpectedTables = [
          { name: "physical_books", label: "Fizička knjižnica (Knjige)" },
          { name: "physical_journals", label: "Fizička knjižnica (Časopisi)" },
          { name: "external_libraries", label: "Fizička knjižnica (Vanjske knjižnice i ustanove)" },
          { name: "library_contact_logs", label: "Fizička knjižnica (Dnevnik kontakata)" },
        ]
        const allPhysTables = (testPhysDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]).map(
          (r: any) => r.name
        )
        physTableCount = allPhysTables.length

        const forbiddenInPhys = ["members", "payments", "digital_books", "digital_book_pages", "leads", "company_scraper_raw"]
        const mixedInPhys = forbiddenInPhys.filter((t) => allPhysTables.includes(t))
        if (mixedInPhys.length > 0) {
          physSeparatedOk = false
          warnings.push(
            `Narušena odvojenost baza: baza Fizičke knjižnice (physical_library.db) sadrži tuđe tablice (${mixedInPhys.join(", ")}).`
          )
        }

        const livePhysDbPath = getPhysicalLibraryDbPath()
        let livePhysDb: any = null
        if (fs.existsSync(livePhysDbPath)) {
          try { livePhysDb = new Database(livePhysDbPath, { readonly: true }) } catch {}
        }

        for (const t of physExpectedTables) {
          if (allPhysTables.includes(t.name)) {
            tablesFound.push(`phys_${t.name}`)
            let bCount = 0
            let lCount = 0
            try { bCount = (testPhysDb.prepare(`SELECT COUNT(*) as c FROM ${t.name}`).get() as any)?.c || 0 } catch {}
            if (livePhysDb) {
              try { lCount = (livePhysDb.prepare(`SELECT COUNT(*) as c FROM ${t.name}`).get() as any)?.c || 0 } catch {}
            }
            audit[`phys_${t.name}`] = {
              backupCount: bCount,
              liveCount: lCount,
              diff: bCount - lCount,
              label: t.label,
            }
          } else {
            missingTables.push(`phys_${t.name}`)
          }
        }

        // Critical columns & upload refs in physical_library.db
        try {
          const physBookCols = (testPhysDb.pragma("table_info(physical_books)") as any[]).map((c: any) => c.name)
          for (const col of ["naslov", "in_digital_library", "digital_book_id", "rights_attachment", "cover_url", "attachments"]) {
            if (allPhysTables.includes("physical_books") && !physBookCols.includes(col)) {
              missingColumns.push(`physical_books.${col}`)
            }
          }
          if (allPhysTables.includes("physical_books")) {
            const pRows = testPhysDb
              .prepare("SELECT attachments, rights_attachment, cover_url FROM physical_books WHERE attachments IS NOT NULL OR rights_attachment IS NOT NULL OR cover_url IS NOT NULL")
              .all() as any[]
            for (const r of pRows) {
              try {
                if (r.attachments) checkAttachmentRaw(r.attachments)
                if (r.rights_attachment) checkAttachmentRaw(r.rights_attachment)
                if (r.cover_url) checkAttachmentRaw(r.cover_url)
              } catch {}
            }
          }
          if (allPhysTables.includes("physical_journals")) {
            const jRows = testPhysDb
              .prepare("SELECT attachments, cover_url FROM physical_journals WHERE attachments IS NOT NULL OR cover_url IS NOT NULL")
              .all() as any[]
            for (const r of jRows) {
              try {
                if (r.attachments) checkAttachmentRaw(r.attachments)
                if (r.cover_url) checkAttachmentRaw(r.cover_url)
              } catch {}
            }
          }
        } catch {}

        if (livePhysDb) {
          try { livePhysDb.close() } catch {}
        }
        testPhysDb.close()

        if (physIntegrityCheck !== "ok") {
          warnings.push(`Integritet baze Fizičke knjižnice (physical_library.db): ${physIntegrityCheck}`)
        }
      } catch (physErr: any) {
        physIntegrityCheck = "failed"
        warnings.push(`Provjera baze Fizičke knjižnice: ${physErr.message}`)
      }
    }

    // 4e. Audit Digital Library database (digital_library.db)
    const digEntry = zipEntries.find(
      (e: any) => e.entryName === "database/digital_library.db" || e.entryName === "digital_library.db"
    )
    let digIntegrityCheck = "not_present"
    let digTableCount = 0
    let digSeparatedOk = true
    if (digEntry) {
      try {
        const simDigDbPath = path.join(simDir, "sim_digital_library.db")
        fs.writeFileSync(simDigDbPath, digEntry.getData())
        const testDigDb = new Database(simDigDbPath, { readonly: true })
        const digIntegrityRows = testDigDb.pragma("integrity_check") as any[]
        digIntegrityCheck = digIntegrityRows?.[0]?.integrity_check || "unknown"

        const digExpectedTables = [
          { name: "digital_books", label: "Digitalna knjižnica (Knjige)" },
          { name: "digital_book_pages", label: "Digitalna knjižnica (OCR stranice)" },
          { name: "digital_book_pages_fts", label: "Digitalna knjižnica (FTS5 indeks)" },
          { name: "digital_library_search_history", label: "Digitalna knjižnica (Povijest pretraga)" },
          { name: "digital_library_presence", label: "Digitalna knjižnica (Aktivne sesije)" },
          { name: "digital_library_settings", label: "Digitalna knjižnica (Postavke/Statistika)" },
        ]
        const allDigTables = (testDigDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]).map(
          (r: any) => r.name
        )
        digTableCount = allDigTables.length

        const forbiddenInDig = ["members", "payments", "physical_books", "physical_journals", "leads", "company_scraper_raw"]
        const mixedInDig = forbiddenInDig.filter((t) => allDigTables.includes(t))
        if (mixedInDig.length > 0) {
          digSeparatedOk = false
          warnings.push(
            `Narušena odvojenost baza: baza Digitalne knjižnice (digital_library.db) sadrži tuđe tablice (${mixedInDig.join(", ")}).`
          )
        }

        const liveDigDbPath = getDigitalLibraryDbPath()
        let liveDigDb: any = null
        if (fs.existsSync(liveDigDbPath)) {
          try { liveDigDb = new Database(liveDigDbPath, { readonly: true }) } catch {}
        }

        for (const t of digExpectedTables) {
          if (allDigTables.includes(t.name)) {
            tablesFound.push(`dig_${t.name}`)
            let bCount = 0
            let lCount = 0
            try { bCount = (testDigDb.prepare(`SELECT COUNT(*) as c FROM ${t.name}`).get() as any)?.c || 0 } catch {}
            if (liveDigDb) {
              try { lCount = (liveDigDb.prepare(`SELECT COUNT(*) as c FROM ${t.name}`).get() as any)?.c || 0 } catch {}
            }
            audit[`dig_${t.name}`] = {
              backupCount: bCount,
              liveCount: lCount,
              diff: bCount - lCount,
              label: t.label,
            }
          } else {
            missingTables.push(`dig_${t.name}`)
          }
        }

        // Critical columns & upload refs in digital_library.db
        try {
          const digBookCols = (testDigDb.pragma("table_info(digital_books)") as any[]).map((c: any) => c.name)
          for (const col of ["naslov", "physical_book_id", "local_book_id", "google_file_search_doc_name", "digital_metadata", "cover_url", "attachments"]) {
            if (allDigTables.includes("digital_books") && !digBookCols.includes(col)) {
              missingColumns.push(`digital_books.${col}`)
            }
          }
          if (allDigTables.includes("digital_books")) {
            const dRows = testDigDb
              .prepare("SELECT attachments, cover_url FROM digital_books WHERE attachments IS NOT NULL OR cover_url IS NOT NULL")
              .all() as any[]
            for (const r of dRows) {
              try {
                if (r.attachments) checkAttachmentRaw(r.attachments)
                if (r.cover_url) checkAttachmentRaw(r.cover_url)
              } catch {}
            }
          }
        } catch {}

        if (liveDigDb) {
          try { liveDigDb.close() } catch {}
        }
        testDigDb.close()

        if (digIntegrityCheck !== "ok") {
          warnings.push(`Integritet baze Digitalne knjižnice (digital_library.db): ${digIntegrityCheck}`)
        }
      } catch (digErr: any) {
        digIntegrityCheck = "failed"
        warnings.push(`Provjera baze Digitalne knjižnice: ${digErr.message}`)
      }
    }

    // 4f. Audit Karta database (karta.db)
    const kartaEntry = zipEntries.find(
      (e: any) => e.entryName === "database/karta.db" || e.entryName === "karta.db"
    )
    let kartaIntegrityCheck = "not_present"
    let kartaTableCount = 0
    let kartaSeparatedOk = true
    if (kartaEntry) {
      try {
        const simKartaDbPath = path.join(simDir, "sim_karta.db")
        fs.writeFileSync(simKartaDbPath, kartaEntry.getData())
        const testKartaDb = new Database(simKartaDbPath, { readonly: true })
        const kIntegrityRows = testKartaDb.pragma("integrity_check") as any[]
        kartaIntegrityCheck = kIntegrityRows?.[0]?.integrity_check || "unknown"
        const allKartaTables = (testKartaDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]).map(
          (r: any) => r.name
        )
        kartaTableCount = allKartaTables.length
        const forbiddenInKarta = ["members", "payments", "physical_books", "digital_books", "leads", "company_scraper_raw"]
        const mixedInKarta = forbiddenInKarta.filter((t) => allKartaTables.includes(t))
        if (mixedInKarta.length > 0) {
          kartaSeparatedOk = false
          warnings.push(`Narušena odvojenost baza: karta.db sadrži tuđe tablice (${mixedInKarta.join(", ")}).`)
        }
        const liveKartaPath = getKartaDbPath()
        let liveKartaDb: any = null
        if (fs.existsSync(liveKartaPath)) {
          try { liveKartaDb = new Database(liveKartaPath, { readonly: true }) } catch {}
        }
        for (const tName of KARTA_CRITICAL_TABLES) {
          if (allKartaTables.includes(tName)) {
            tablesFound.push(`karta_${tName}`)
            let bCount = 0
            let lCount = 0
            try { bCount = (testKartaDb.prepare(`SELECT COUNT(*) as c FROM ${tName}`).get() as any)?.c || 0 } catch {}
            if (liveKartaDb) {
              try { lCount = (liveKartaDb.prepare(`SELECT COUNT(*) as c FROM ${tName}`).get() as any)?.c || 0 } catch {}
            }
            audit[`karta_${tName}`] = {
              backupCount: bCount,
              liveCount: lCount,
              diff: bCount - lCount,
              label: `Karta (${tName})`,
            }
          } else {
            missingTables.push(`karta_${tName}`)
          }
        }
        if (liveKartaDb) try { liveKartaDb.close() } catch {}
        testKartaDb.close()
        if (kartaIntegrityCheck !== "ok") {
          warnings.push(`Integritet baze Karte (karta.db): ${kartaIntegrityCheck}`)
        }
      } catch (kErr: any) {
        kartaIntegrityCheck = "failed"
        warnings.push(`Provjera baze Karte: ${kErr.message}`)
      }
    }

    // 4g. Audit Analytics database (analytics.db)
    const analyticsEntry = zipEntries.find(
      (e: any) => e.entryName === "database/analytics.db" || e.entryName === "analytics.db"
    )
    let analyticsIntegrityCheck = "not_present"
    let analyticsTableCount = 0
    let analyticsSeparatedOk = true
    if (analyticsEntry) {
      try {
        const simAnalyticsDbPath = path.join(simDir, "sim_analytics.db")
        fs.writeFileSync(simAnalyticsDbPath, analyticsEntry.getData())
        const testAnalyticsDb = new Database(simAnalyticsDbPath, { readonly: true })
        const aIntegrityRows = testAnalyticsDb.pragma("integrity_check") as any[]
        analyticsIntegrityCheck = aIntegrityRows?.[0]?.integrity_check || "unknown"
        const allAnalyticsTables = (testAnalyticsDb.prepare("SELECT name FROM sqlite_master WHERE type='table'").all() as any[]).map(
          (r: any) => r.name
        )
        analyticsTableCount = allAnalyticsTables.length
        const forbiddenInAnalytics = ["members", "payments", "physical_books", "digital_books", "map_researchers", "leads", "company_scraper_raw"]
        const mixedInAnalytics = forbiddenInAnalytics.filter((t) => allAnalyticsTables.includes(t))
        if (mixedInAnalytics.length > 0) {
          analyticsSeparatedOk = false
          warnings.push(`Narušena odvojenost baza: analytics.db sadrži tuđe tablice (${mixedInAnalytics.join(", ")}).`)
        }
        const liveAnalyticsPath = getAnalyticsDbPath()
        let liveAnalyticsDb: any = null
        if (fs.existsSync(liveAnalyticsPath)) {
          try { liveAnalyticsDb = new Database(liveAnalyticsPath, { readonly: true }) } catch {}
        }
        for (const tName of ANALYTICS_CRITICAL_TABLES) {
          if (allAnalyticsTables.includes(tName)) {
            tablesFound.push(`analytics_${tName}`)
            let bCount = 0
            let lCount = 0
            try { bCount = (testAnalyticsDb.prepare(`SELECT COUNT(*) as c FROM ${tName}`).get() as any)?.c || 0 } catch {}
            if (liveAnalyticsDb) {
              try { lCount = (liveAnalyticsDb.prepare(`SELECT COUNT(*) as c FROM ${tName}`).get() as any)?.c || 0 } catch {}
            }
            audit[`analytics_${tName}`] = {
              backupCount: bCount,
              liveCount: lCount,
              diff: bCount - lCount,
              label: `Metrika (${tName})`,
            }
          } else {
            missingTables.push(`analytics_${tName}`)
          }
        }
        if (liveAnalyticsDb) try { liveAnalyticsDb.close() } catch {}
        testAnalyticsDb.close()
        if (analyticsIntegrityCheck !== "ok") {
          warnings.push(`Integritet baze metrike (analytics.db): ${analyticsIntegrityCheck}`)
        }
      } catch (aErr: any) {
        analyticsIntegrityCheck = "failed"
        warnings.push(`Provjera baze metrike: ${aErr.message}`)
      }
    }

    if (foreignKeyErrors > 0) {
      warnings.push(`Pronađeno ${foreignKeyErrors} narušavanja vanjskih ključeva u bazi.`)
    }
    if (missingTables.length > 0) {
      warnings.push(`U backupu nedostaju tablice: ${missingTables.join(", ")}`)
    }
    if (missingReferencedFiles.length > 0) {
      warnings.push(`${missingReferencedFiles.length} privitaka iz modula aplikacije nije pronađeno u mapi uploads/.`)
    }

    const isReadyForRestore =
      integrityCheck === "ok" &&
      (physIntegrityCheck === "ok" || physIntegrityCheck === "not_present") &&
      (digIntegrityCheck === "ok" || digIntegrityCheck === "not_present") &&
      (kartaIntegrityCheck === "ok" || kartaIntegrityCheck === "not_present") &&
      (analyticsIntegrityCheck === "ok" || analyticsIntegrityCheck === "not_present") &&
      (mcIntegrityCheck === "ok" || mcIntegrityCheck === "not_present") &&
      (csIntegrityCheck === "ok" || csIntegrityCheck === "not_present") &&
      missingTables.length === 0 &&
      appSeparatedOk &&
      physSeparatedOk &&
      digSeparatedOk &&
      kartaSeparatedOk &&
      analyticsSeparatedOk &&
      mcSeparatedOk &&
      csSeparatedOk

    return {
      success: true,
      isReadyForRestore,
      source: providedBuffer ? fileName : "Zadnje automatsko generiranje sustava",
      integrityCheck,
      foreignKeyErrors,
      manifest: manifestData,
      tablesFound,
      missingTables,
      missingColumns,
      databases: {
        app: {
          present: true,
          integrity: integrityCheck,
          tableCount: allTablesInTest.length,
          separatedOk: appSeparatedOk,
        },
        physicalLibrary: {
          present: Boolean(physEntry),
          integrity: physIntegrityCheck,
          tableCount: physTableCount,
          separatedOk: physSeparatedOk,
        },
        digitalLibrary: {
          present: Boolean(digEntry),
          integrity: digIntegrityCheck,
          tableCount: digTableCount,
          separatedOk: digSeparatedOk,
        },
        karta: {
          present: Boolean(kartaEntry),
          integrity: kartaIntegrityCheck,
          tableCount: kartaTableCount,
          separatedOk: kartaSeparatedOk,
        },
        analytics: {
          present: Boolean(analyticsEntry),
          integrity: analyticsIntegrityCheck,
          tableCount: analyticsTableCount,
          separatedOk: analyticsSeparatedOk,
        },
        mailcrawl: {
          present: Boolean(mcEntry),
          integrity: mcIntegrityCheck,
          tableCount: mcTableCount,
          separatedOk: mcSeparatedOk,
        },
        companyScraper: {
          present: Boolean(csEntry),
          integrity: csIntegrityCheck,
          tableCount: csTableCount,
          separatedOk: csSeparatedOk,
        },
      },
      audit,
      uploads: {
        totalFiles,
        totalSizeMB,
        missingReferencedFiles
      },
      exports: {
        membersExcelPresent,
        libraryExcelPresent,
      },
      warnings,
      testedAt: new Date().toISOString()
    }
  } catch (error: any) {
    console.error("[Simulate Backup Error]:", error)
    return {
      success: false,
      isReadyForRestore: false,
      source: fileName,
      integrityCheck: "failed",
      foreignKeyErrors: 0,
      tablesFound: [],
      missingTables: [],
      missingColumns: [],
      audit: {},
      uploads: {
        totalFiles: 0,
        totalSizeMB: 0,
        missingReferencedFiles: []
      },
      warnings: [error.message || "Nepoznata greška pri provjeri."],
      testedAt: new Date().toISOString()
    }
  } finally {
    // Clean up simulation directory
    if (fs.existsSync(simDir)) {
      try {
        fs.rmSync(simDir, { recursive: true, force: true })
      } catch (err) {
        console.error("[Simulate Backup] Failed to remove simDir:", err)
      }
    }
    if (tempCreatedZip && fs.existsSync(tempCreatedZip)) {
      try {
        fs.unlinkSync(tempCreatedZip)
      } catch (err) {}
    }
  }
}

