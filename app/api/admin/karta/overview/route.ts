import { NextRequest, NextResponse } from 'next/server'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaDb, getKartaNextIrPreview } from '@/lib/karta/db'
import { getGeocodeJobStatus } from '@/lib/karta/geocode-job'
import { getPublicLayers } from '@/lib/karta/public-dto'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const db = getKartaDb()
  const c = (sql: string) => (db.prepare(sql).get() as { c: number })?.c ?? 0

  return NextResponse.json({
    researchers: c('SELECT COUNT(*) as c FROM map_researchers'),
    entries: c('SELECT COUNT(*) as c FROM map_research_entries'),
    withCoords: c('SELECT COUNT(*) as c FROM map_research_entries WHERE latitude IS NOT NULL AND longitude IS NOT NULL'),
    missingCoords: c('SELECT COUNT(*) as c FROM map_research_entries WHERE latitude IS NULL OR longitude IS NULL'),
    needsReviewEntries: c("SELECT COUNT(*) as c FROM map_research_entries WHERE status = 'NEEDS_REVIEW'"),
    needsReviewResearchers: c("SELECT COUNT(*) as c FROM map_researchers WHERE status = 'NEEDS_REVIEW'"),
    pendingNewSubmissions: c("SELECT COUNT(*) as c FROM map_submissions WHERE submission_type = 'NEW_RESEARCHER' AND status = 'PENDING'"),
    pendingEditSubmissions: c("SELECT COUNT(*) as c FROM map_submissions WHERE submission_type = 'EDIT_EXISTING' AND status = 'PENDING'"),
    awaitingContactRequests: c("SELECT COUNT(*) as c FROM map_contact_requests WHERE status IN ('AWAITING_RESEARCHER','AWAITING_ADMIN')"),
    nextIrCode: getKartaNextIrPreview(),
    layers: getPublicLayers(),
    geocodeJob: getGeocodeJobStatus(),
    actor: { name: auth.actor.name, role: auth.actor.role },
  })
}
