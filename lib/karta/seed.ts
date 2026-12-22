import 'server-only'
import fs from 'fs'
import path from 'path'
import { getKartaIconsDir, getKartaLayersDir } from '@/lib/db-path'
import { getKartaDb } from './db'

function findPaketDir(): string | null {
  const candidates = [
    path.join(process.cwd(), '_karta_paket'),
    '/var/data/prv_data/_karta_paket',
    path.join('/app', '_karta_paket'),
  ]
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'data', 'layers', 'layers_manifest.json'))) {
      return c
    }
  }
  return null
}

/**
 * Sigurno provjerava postoje li datoteke slojeva i ikona u trajnom KARTA_DATA_DIR.
 * Ako nedostaju, a lokalno postoji _karta_paket, kopira ih (idempotentno).
 */
export function ensureKartaAssetsPresent(): void {
  const layersDir = getKartaLayersDir()
  const iconsDir = getKartaIconsDir()
  const paketDir = findPaketDir()
  if (!paketDir) return

  const srcLayers = path.join(paketDir, 'data', 'layers')
  if (fs.existsSync(srcLayers)) {
    for (const file of fs.readdirSync(srcLayers)) {
      if (!file.endsWith('.geojson') && file !== 'layers_manifest.json') continue
      const dest = path.join(layersDir, file)
      if (!fs.existsSync(dest)) {
        try {
          fs.copyFileSync(path.join(srcLayers, file), dest)
        } catch {}
      }
    }
  }

  const srcIcons = path.join(paketDir, 'data', 'icons')
  if (fs.existsSync(srcIcons)) {
    for (const file of fs.readdirSync(srcIcons)) {
      if (!file.endsWith('.png')) continue
      const dest = path.join(iconsDir, file)
      if (!fs.existsSync(dest)) {
        try {
          fs.copyFileSync(path.join(srcIcons, file), dest)
        } catch {}
      }
    }
  }
}

export function getKartaLayerManifestFallback(): any | null {
  const inData = path.join(getKartaLayersDir(), 'layers_manifest.json')
  if (fs.existsSync(inData)) {
    try {
      return JSON.parse(fs.readFileSync(inData, 'utf8'))
    } catch {}
  }
  const paketDir = findPaketDir()
  if (paketDir) {
    try {
      return JSON.parse(
        fs.readFileSync(path.join(paketDir, 'data', 'layers', 'layers_manifest.json'), 'utf8')
      )
    } catch {}
  }
  return null
}

export function getKartaStatsOverview(): {
  researchers: number
  entries: number
  withCoords: number
  needsReviewEntries: number
  needsReviewResearchers: number
  layers: number
  irSequence: number
} {
  const db = getKartaDb()
  const r = db.prepare('SELECT COUNT(*) as c FROM map_researchers').get() as { c: number }
  const e = db.prepare('SELECT COUNT(*) as c FROM map_research_entries').get() as { c: number }
  const wc = db
    .prepare('SELECT COUNT(*) as c FROM map_research_entries WHERE latitude IS NOT NULL AND longitude IS NOT NULL')
    .get() as { c: number }
  const nre = db
    .prepare("SELECT COUNT(*) as c FROM map_research_entries WHERE status = 'NEEDS_REVIEW'")
    .get() as { c: number }
  const nrr = db
    .prepare("SELECT COUNT(*) as c FROM map_researchers WHERE status = 'NEEDS_REVIEW'")
    .get() as { c: number }
  const l = db.prepare('SELECT COUNT(*) as c FROM map_layers').get() as { c: number }
  const seq = db.prepare("SELECT last_value FROM map_counters WHERE key = 'ir_sequence'").get() as
    | { last_value: number }
    | undefined
  return {
    researchers: r.c,
    entries: e.c,
    withCoords: wc.c,
    needsReviewEntries: nre.c,
    needsReviewResearchers: nrr.c,
    layers: l.c,
    irSequence: seq?.last_value ?? 141,
  }
}
