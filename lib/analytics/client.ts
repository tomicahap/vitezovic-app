"use client"

const SESSION_KEY = 'hrd_analytics_sid'

export function getOrCreateAnalyticsSessionId(): string {
  if (typeof window === 'undefined') return 'ssr'
  try {
    let sid = sessionStorage.getItem(SESSION_KEY)
    if (!sid || sid.length < 8) {
      sid =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
      sessionStorage.setItem(SESSION_KEY, sid)
    }
    return sid
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  }
}

function sendTrackPayload(payload: Record<string, any>) {
  if (typeof window === 'undefined') return
  try {
    const body = JSON.stringify(payload)
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' })
      if (navigator.sendBeacon('/api/analytics/track', blob)) return
    }
    fetch('/api/analytics/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {})
  } catch {}
}

export function trackAnalyticsVisit(projectSlug: string, path: string, querySummary?: string | null) {
  sendTrackPayload({
    kind: 'visit',
    project_slug: projectSlug,
    path,
    query_summary: querySummary || null,
    session_id: getOrCreateAnalyticsSessionId(),
    referrer: typeof document !== 'undefined' ? document.referrer || '' : '',
  })
}

export function trackAnalyticsEvent(
  projectSlug: string,
  eventType: string,
  eventLabel?: string | null,
  meta?: Record<string, any>
) {
  sendTrackPayload({
    kind: 'event',
    project_slug: projectSlug,
    event_type: eventType,
    event_label: eventLabel || null,
    meta: meta || null,
    session_id: getOrCreateAnalyticsSessionId(),
  })
}
