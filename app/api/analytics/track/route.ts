import { NextRequest, NextResponse } from 'next/server'
import { getVerifiedSession } from '@/lib/session-auth'
import { checkRateLimit, getClientIp } from '@/lib/karta/security'
import { getAnalyticsProject } from '@/lib/analytics/registry'
import {
  computeVisitorHash,
  parseUserAgentMeta,
  recordAnalyticsEvent,
  recordAnalyticsVisit,
} from '@/lib/analytics/db'

export const dynamic = 'force-dynamic'

function extractReferrerHost(rawRef: string | undefined, requestHost: string | null): string | null {
  if (!rawRef || typeof rawRef !== 'string') return null
  try {
    const u = new URL(rawRef)
    const host = u.hostname.toLowerCase()
    if (!host) return null
    if (requestHost && requestHost.toLowerCase().split(':')[0] === host) return null
    return host.replace(/^www\./, '')
  } catch {
    return null
  }
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request)
    const rl = checkRateLimit(`analytics:${ip}`, 120, 60 * 1000)
    if (!rl.allowed) {
      return NextResponse.json({ ok: false, skipped: 'rate_limit' }, { status: 429 })
    }

    const ua = request.headers.get('user-agent') || ''
    const uaMeta = parseUserAgentMeta(ua)
    if (uaMeta.isBot) {
      return NextResponse.json({ ok: true, skipped: 'bot' })
    }

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Neispravan zahtjev.' }, { status: 400 })
    }

    const slug = String(body.project_slug || '').trim()
    const project = getAnalyticsProject(slug)
    if (!project) {
      return NextResponse.json({ error: 'Nepoznat projekt u registru analitike.' }, { status: 400 })
    }

    const visitorHash = computeVisitorHash(ip, ua)
    const sessionId = String(body.session_id || visitorHash).slice(0, 80)
    const session = getVerifiedSession(request)
    const kind = body.kind === 'event' ? 'event' : 'visit'

    if (kind === 'event') {
      recordAnalyticsEvent({
        projectSlug: project.slug,
        eventType: String(body.event_type || 'action'),
        eventLabel: body.event_label ? String(body.event_label) : null,
        visitorHash,
        sessionId,
        userId: session ? String(session.id) : null,
        meta: body.meta && typeof body.meta === 'object' ? body.meta : null,
      })
      return NextResponse.json({ ok: true, kind: 'event' })
    }

    const requestHost = request.headers.get('x-forwarded-host') || request.headers.get('host')
    const referrerHost = extractReferrerHost(body.referrer, requestHost)
    const res = recordAnalyticsVisit({
      projectSlug: project.slug,
      path: String(body.path || project.publicUrl),
      querySummary: body.query_summary ? String(body.query_summary) : null,
      visitorHash,
      sessionId,
      isAuthenticated: Boolean(session),
      userId: session ? String(session.id) : null,
      userName: session?.name || null,
      userRole: session?.role || null,
      deviceType: uaMeta.deviceType,
      browser: uaMeta.browser,
      os: uaMeta.os,
      referrerHost,
    })

    return NextResponse.json({ ok: true, kind: 'visit', ...res })
  } catch (err) {
    console.warn('[POST /api/analytics/track] Upozorenje:', err)
    return NextResponse.json({ ok: true, skipped: 'error' })
  }
}
