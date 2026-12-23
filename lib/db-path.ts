import 'server-only'
import path from 'path'
import fs from 'fs'

export const PRODUCTION_DB_DIR = '/var/data/prv_data/db'

let resolvedDbDir: string | null = null

/**
 * Vraća primarni direktorij za sve SQLite baze podataka sustava.
 * Prioritet:
 * 1. Varijabla okruženja DB_DIR (ako je postavljena)
 * 2. Direktorij iz varijable DATABASE_PATH (ako je postavljena)
 * 3. Na Linux/produkcijskom sustavu: /var/data/prv_data/db/
 *    (uz automatsku migraciju postojećih baza iz ./data ako je nova mapa prazna)
 * 4. Na Windows lokalnom razvoju: ako postoji lokalni ./data/app.db ili nije moguće pisati u /var, koristi ./data
 */
export function getDatabaseDir(): string {
  if (resolvedDbDir) return resolvedDbDir

  if (process.env.DB_DIR) {
    resolvedDbDir = process.env.DB_DIR
    ensureDirExists(resolvedDbDir)
    return resolvedDbDir
  }

  if (process.env.DATABASE_PATH) {
    resolvedDbDir = path.dirname(process.env.DATABASE_PATH)
    ensureDirExists(resolvedDbDir)
    return resolvedDbDir
  }

  const localDataDir = path.join(process.cwd(), 'data')

  // Na Windows razvojnom okruženju, ako već postoji lokalna baza u ./data, zadrži lokalnu putanju
  // osim ako /var/data/prv_data/db već postoji
  if (process.platform === 'win32') {
    if (fs.existsSync(PRODUCTION_DB_DIR)) {
      resolvedDbDir = PRODUCTION_DB_DIR
      return resolvedDbDir
    }
    ensureDirExists(localDataDir)
    resolvedDbDir = localDataDir
    return resolvedDbDir
  }

  // Na Linux / Docker produkciji primarna lokacija je /var/data/prv_data/db
  try {
    ensureDirExists(PRODUCTION_DB_DIR)
    // Provjera možemo li pisati u direktorij
    const testFile = path.join(PRODUCTION_DB_DIR, '.write_test')
    fs.writeFileSync(testFile, 'ok')
    fs.unlinkSync(testFile)

    // Automatska migracija: ako u /var/data/prv_data/db još nema baza, a postoje u ./data, prekopiraj ih
    migrateExistingDatabasesIfNeeded(localDataDir, PRODUCTION_DB_DIR)

    resolvedDbDir = PRODUCTION_DB_DIR
    return resolvedDbDir
  } catch (err) {
    console.warn(`[DB-Path] Nije moguće koristiti ${PRODUCTION_DB_DIR}, koristim fallback ${localDataDir}:`, err)
    ensureDirExists(localDataDir)
    resolvedDbDir = localDataDir
    return resolvedDbDir
  }
}

function ensureDirExists(dirPath: string) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true })
  }
}

function migrateExistingDatabasesIfNeeded(sourceDir: string, targetDir: string) {
  if (!fs.existsSync(sourceDir) || sourceDir === targetDir) return

  const dbFiles = ['app.db', 'mailcrawl.db', 'company_scraper.db', 'physical_library.db', 'digital_library.db', 'karta.db', 'analytics.db']
  for (const file of dbFiles) {
    const srcFile = path.join(sourceDir, file)
    const destFile = path.join(targetDir, file)
    if (fs.existsSync(srcFile) && !fs.existsSync(destFile)) {
      try {
        fs.copyFileSync(srcFile, destFile)
        // Kopiraj i WAL/SHM ako postoje
        for (const ext of ['-wal', '-shm']) {
          if (fs.existsSync(srcFile + ext) && !fs.existsSync(destFile + ext)) {
            fs.copyFileSync(srcFile + ext, destFile + ext)
          }
        }
        console.log(`[DB-Path] Migrirana baza ${file} u ${targetDir}`)
      } catch (e) {
        console.warn(`[DB-Path] Greška pri migraciji ${file}:`, e)
      }
    }
  }
}

export function getAppDbPath(): string {
  if (process.env.DATABASE_PATH) {
    ensureDirExists(path.dirname(process.env.DATABASE_PATH))
    return process.env.DATABASE_PATH
  }
  return path.join(getDatabaseDir(), 'app.db')
}

export function getMailcrawlDbPath(): string {
  return path.join(getDatabaseDir(), 'mailcrawl.db')
}

export function getCompanyScraperDbPath(): string {
  return path.join(getDatabaseDir(), 'company_scraper.db')
}

export function getPhysicalLibraryDbPath(): string {
  if (process.env.PHYSICAL_LIBRARY_DATABASE_PATH) {
    ensureDirExists(path.dirname(process.env.PHYSICAL_LIBRARY_DATABASE_PATH))
    return process.env.PHYSICAL_LIBRARY_DATABASE_PATH
  }
  return path.join(getDatabaseDir(), 'physical_library.db')
}

export function getDigitalLibraryDbPath(): string {
  if (process.env.DIGITAL_LIBRARY_DATABASE_PATH) {
    ensureDirExists(path.dirname(process.env.DIGITAL_LIBRARY_DATABASE_PATH))
    return process.env.DIGITAL_LIBRARY_DATABASE_PATH
  }
  return path.join(getDatabaseDir(), 'digital_library.db')
}

export const PRODUCTION_KARTA_DATA_DIR = '/var/data/prv_data/karta'

export function getKartaDbPath(): string {
  if (process.env.KARTA_DATABASE_PATH) {
    ensureDirExists(path.dirname(process.env.KARTA_DATABASE_PATH))
    return process.env.KARTA_DATABASE_PATH
  }
  return path.join(getDatabaseDir(), 'karta.db')
}

let resolvedKartaDataDir: string | null = null

export function getKartaDataDir(): string {
  if (resolvedKartaDataDir) return resolvedKartaDataDir

  if (process.env.KARTA_DATA_DIR) {
    resolvedKartaDataDir = process.env.KARTA_DATA_DIR
    ensureDirExists(resolvedKartaDataDir)
    return resolvedKartaDataDir
  }

  const localKartaDir = path.join(process.cwd(), 'data', 'karta')

  if (process.platform === 'win32') {
    if (fs.existsSync(PRODUCTION_KARTA_DATA_DIR)) {
      resolvedKartaDataDir = PRODUCTION_KARTA_DATA_DIR
      return resolvedKartaDataDir
    }
    ensureDirExists(localKartaDir)
    resolvedKartaDataDir = localKartaDir
    return resolvedKartaDataDir
  }

  try {
    ensureDirExists(PRODUCTION_KARTA_DATA_DIR)
    const testFile = path.join(PRODUCTION_KARTA_DATA_DIR, '.write_test')
    fs.writeFileSync(testFile, 'ok')
    fs.unlinkSync(testFile)
    resolvedKartaDataDir = PRODUCTION_KARTA_DATA_DIR
    return resolvedKartaDataDir
  } catch {
    ensureDirExists(localKartaDir)
    resolvedKartaDataDir = localKartaDir
    return resolvedKartaDataDir
  }
}

export function getKartaLayersDir(): string {
  const dir = path.join(getKartaDataDir(), 'layers')
  ensureDirExists(dir)
  return dir
}

export function getKartaIconsDir(): string {
  const dir = path.join(getKartaDataDir(), 'icons')
  ensureDirExists(dir)
  return dir
}

export function getKartaImportsDir(): string {
  const dir = path.join(getKartaDataDir(), 'imports')
  ensureDirExists(dir)
  return dir
}

export function getAnalyticsDbPath(): string {
  if (process.env.ANALYTICS_DATABASE_PATH) {
    ensureDirExists(path.dirname(process.env.ANALYTICS_DATABASE_PATH))
    return process.env.ANALYTICS_DATABASE_PATH
  }
  return path.join(getDatabaseDir(), 'analytics.db')
}
