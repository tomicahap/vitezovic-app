import { NextRequest, NextResponse } from 'next/server'
import { addOptOut } from '@/lib/mailcrawl/db'
import { verifyUnsubscribeToken } from '@/lib/mailcrawl/unsubscribe'
import { DatabaseService } from '@/lib/database'

function escapeHtml(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function renderHtmlPage(title: string, message: string, detail: string, ok: boolean): string {
  return `<!DOCTYPE html>
<html lang="hr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)} — HRD „Pavao Ritter Vitezović”</title>
</head>
<body style="margin:0;padding:32px 16px;background-color:#F2EFE9;color:#1B2B36;font-family:Arial,Helvetica,sans-serif;">
  <div style="max-width:560px;margin:40px auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;box-shadow:0 8px 24px rgba(27,43,54,0.08);">
    <div style="background:#1E3A5F;padding:22px 28px;border-bottom:4px solid #D97706;">
      <div style="font-family:Georgia,'Times New Roman',serif;font-size:16px;font-weight:bold;color:#FFFFFF;letter-spacing:0.04em;text-transform:uppercase;">
        HRVATSKO RODOSLOVNO DRUŠTVO
      </div>
      <div style="font-size:12px;color:#F8FAFC;margin-top:4px;">Pavao Ritter Vitezović</div>
    </div>
    <div style="padding:28px;">
      <h1 style="font-family:Georgia,'Times New Roman',serif;font-size:20px;margin:0 0 12px 0;color:${ok ? '#1E3A5F' : '#991B1B'};">
        ${escapeHtml(title)}
      </h1>
      <p style="font-size:15px;line-height:1.6;margin:0 0 12px 0;color:#1F2937;">
        ${escapeHtml(message)}
      </p>
      ${detail ? `<p style="font-size:13px;line-height:1.5;margin:0;color:#6B7280;">${escapeHtml(detail)}</p>` : ''}
      <div style="margin-top:24px;padding-top:16px;border-top:1px solid #E2E8F0;font-size:12px;color:#6B7280;">
        Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” · Trg Marka Marulića 21, 10000 Zagreb · rodoslovlje@rodoslovlje.hr
      </div>
    </div>
  </div>
</body>
</html>`
}

function processToken(token: string) {
  const payload = verifyUnsubscribeToken(token)
  if (!payload) return null
  const item = addOptOut({
    email: payload.e,
    website: payload.d,
    oib: payload.o,
    companyName: payload.n,
    reason: 'Odjava jednim klikom putem poveznice u e-mailu',
  })
  try {
    DatabaseService.insertLog({
      userId: 'public_unsubscribe',
      userName: payload.n || payload.e,
      userRole: 'public',
      action: 'Automatska odjava s liste donacija',
      details: `Primatelj ${payload.e}${payload.n ? ` (${payload.n})` : ''} odjavio se putem 1-klik poveznice u e-mailu.`,
      timestamp: new Date().toISOString(),
    })
  } catch {}
  return { payload, item }
}

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') || ''
  const result = processToken(token)
  if (!result) {
    return new NextResponse(
      renderHtmlPage(
        'Nevažeća poveznica za odjavu',
        'Poveznica za odjavu nije valjana ili je nepotpuna.',
        'Ako više ne želite primati obavijesti Društva, molimo odgovorite na primljenu poruku ili nam pišite na rodoslovlje@rodoslovlje.hr.',
        false
      ),
      { status: 400, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    )
  }

  return new NextResponse(
    renderHtmlPage(
      'Odjava je uspješno evidentirana',
      `Adresa ${result.payload.e} trajno je uklonjena s popisa za buduće donacijske kampanje Društva.`,
      'Ispričavamo se na eventualnoj smetnji i zahvaljujemo na razumijevanju.',
      true
    ),
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  )
}

export async function POST(req: NextRequest) {
  const token = req.nextUrl.searchParams.get('token') || ''
  const result = processToken(token)
  if (!result) {
    return NextResponse.json({ ok: false, error: 'Nevažeći token za odjavu.' }, { status: 400 })
  }
  return NextResponse.json({ ok: true, email: result.payload.e })
}
