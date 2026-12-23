import { NextRequest, NextResponse } from 'next/server'
import * as XLSX from 'xlsx'
import { requireKartaAdminAccess } from '@/lib/module-auth-server'
import { getKartaDb } from '@/lib/karta/db'
import { formatIsoDateToDMY } from '@/lib/karta/normalize'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  const auth = requireKartaAdminAccess(request)
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const type = request.nextUrl.searchParams.get('type') || 'researchers_entries'
  const format = request.nextUrl.searchParams.get('format') === 'csv' ? 'csv' : 'xlsx'
  const db = getKartaDb()

  const wb = XLSX.utils.book_new()
  let fileBase = 'karta_izvoz'

  if (type === 'contact_requests') {
    fileBase = 'karta_zahtjevi_za_kontakt'
    const rows = (
      db
        .prepare(
          `SELECT cr.id, cr.created_at, r.ir_code, e.place_name, cr.requester_name, cr.requester_email,
                  cr.requester_phone, cr.source, cr.status, cr.shared_contact_mode,
                  cr.consent_sent_at, cr.responded_at, cr.contact_sent_at, cr.processed_by, cr.admin_note
           FROM map_contact_requests cr
           INNER JOIN map_researchers r ON r.id = cr.researcher_id
           LEFT JOIN map_research_entries e ON e.id = cr.entry_id
           ORDER BY cr.created_at DESC`
        )
        .all() as any[]
    ).map((r) => ({
      ID: r.id,
      Datum: r.created_at,
      Oznaka: r.ir_code,
      Mjesto: r.place_name || '',
      Tražitelj: r.requester_name,
      'E-mail tražitelja': r.requester_email,
      'Telefon tražitelja': r.requester_phone || '',
      Izvor: r.source,
      Status: r.status,
      'Podijeljeni kontakt': r.shared_contact_mode || '',
      'Poslan upit': r.consent_sent_at || '',
      Odgovoreno: r.responded_at || '',
      'Kontakt poslan': r.contact_sent_at || '',
      Obradio: r.processed_by || '',
      Napomena: r.admin_note || '',
    }))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Zahtjevi_Kontakt')
  } else {
    fileBase = type === 'full_backup' ? 'karta_kompletni_backup' : 'karta_istrazivaci_upisi'
    const entries = (
      db
        .prepare(
          `SELECT r.ir_code, e.entry_date, r.first_name, r.last_name, r.email, r.phone,
                  r.start_year, r.is_deceased, e.country, e.place_name, e.geocode_query, e.parish,
                  e.religions_json, e.surnames_raw, e.sources_json,
                  e.latitude, e.longitude, e.coord_source, e.geocode_precision,
                  e.status, e.review_note
           FROM map_research_entries e
           INNER JOIN map_researchers r ON r.id = e.researcher_id
           ORDER BY r.ir_code ASC, e.place_name ASC`
        )
        .all() as any[]
    ).map((e) => ({
      'Oznaka istraživača': e.ir_code,
      'Datum upisa': formatIsoDateToDMY(e.entry_date),
      Ime: e.first_name,
      Prezime: e.last_name,
      'e-mail': e.email,
      'Broj telefona': e.phone || '',
      'Od kada se bavite rodoslovljem?': e.start_year,
      Preminuo: e.is_deceased ? 'DA' : 'NE',
      Država: e.country,
      Mjesto: e.place_name,
      'Geocode upit': e.geocode_query || '',
      Župa: e.parish || '',
      Vjera: (JSON.parse(e.religions_json || '[]') as string[]).join(', '),
      Prezimena: e.surnames_raw || '',
      'Izvori podataka': (JSON.parse(e.sources_json || '[]') as string[]).join('; '),
      Latitude: e.latitude ?? '',
      Longitude: e.longitude ?? '',
      'Izvor koordinata': e.coord_source,
      Preciznost: e.geocode_precision,
      Status: e.status,
      'Napomena za provjeru': e.review_note || '',
    }))
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(entries), 'Istrazivaci_Upisi')

    if (type === 'full_backup' && format === 'xlsx') {
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(db.prepare('SELECT * FROM map_researchers ORDER BY ir_code').all()),
        'Istrazivaci'
      )
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(db.prepare('SELECT * FROM map_submissions ORDER BY id DESC').all()),
        'Prijave'
      )
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(db.prepare('SELECT * FROM map_contact_requests ORDER BY id DESC').all()),
        'Zahtjevi_Kontakt'
      )
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(db.prepare('SELECT * FROM map_import_batches ORDER BY id DESC').all()),
        'Povijest_Uvoza'
      )
      XLSX.utils.book_append_sheet(
        wb,
        XLSX.utils.json_to_sheet(db.prepare('SELECT * FROM map_layers ORDER BY sort_order').all()),
        'Slojevi'
      )
    }
  }

  const stamp = new Date().toISOString().slice(0, 10)
  if (format === 'csv') {
    const firstSheet = wb.Sheets[wb.SheetNames[0]]
    const csv = '\uFEFF' + XLSX.utils.sheet_to_csv(firstSheet, { FS: ';' })
    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileBase}_${stamp}.csv"`,
      },
    })
  }

  const buf = Buffer.from(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }))
  return new NextResponse(buf, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${fileBase}_${stamp}.xlsx"`,
    },
  })
}
