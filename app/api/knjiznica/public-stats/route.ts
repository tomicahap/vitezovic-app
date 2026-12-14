import { NextResponse } from 'next/server'
import { DatabaseService, DigitalLibraryTelemetryDB } from '@/lib/database'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const stats = DigitalLibraryTelemetryDB.getPublicLibraryStats()
    const settings = DatabaseService.getSettings()
    const hasLogo = Boolean(settings?.logoUrl && String(settings.logoUrl).trim())
    const logoVersion = hasLogo
      ? encodeURIComponent(String(settings?.updated_at || settings?.logoUrl?.length || '1'))
      : ''

    return NextResponse.json(
      {
        totalBooks: stats.totalBooks,
        totalScannedPages: stats.totalScannedPages,
        totalSourcePages: stats.totalSourcePages,
        totalOcrPages: stats.totalOcrPages,
        societyName: 'Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”',
        logoUrl: hasLogo ? `/api/settings/asset?type=logo&v=${logoVersion}` : null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch (error: any) {
    console.error('[Public Library Stats GET Error]:', error)
    return NextResponse.json(
      {
        totalBooks: 0,
        totalScannedPages: 0,
        totalSourcePages: 0,
        totalOcrPages: 0,
        societyName: 'Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”',
        logoUrl: null,
      },
      { status: 500 }
    )
  }
}
