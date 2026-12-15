import 'server-only'
import * as XLSX from 'xlsx'
import { DatabaseService, LibraryDB, DigitalLibraryDB, getAppDb } from './database'
import { computeMemberStates } from './member-status'
import { buildLibraryBooksExportRows } from './library-export'
import { formatDateDMY, formatDateTimeDMY } from './utils'

function safeJsonParse<T>(raw: any, fallback: T): T {
  if (!raw) return fallback
  if (typeof raw !== 'string') return raw as T
  try {
    const parsed = JSON.parse(raw)
    if (typeof parsed === 'string') {
      return safeJsonParse<T>(parsed, fallback)
    }
    return (parsed ?? fallback) as T
  } catch {
    return fallback
  }
}

function isAdminRow(row: any): boolean {
  if (!row) return false
  const role = String(row.role || '').trim().toLowerCase()
  const email = String(row.email || '').trim().toLowerCase()
  const name = String(row.name || '').trim().toLowerCase()
  return (
    role === 'admin' ||
    email === 'admin' ||
    name === 'administrator' ||
    name === 'rezervni administrator'
  )
}

function compareMembersForBackup(a: any, b: any): number {
  const aCode = String(a.registryNumber || a.membershipNumber || '').trim()
  const bCode = String(b.registryNumber || b.membershipNumber || '').trim()
  const aNum = /^\d+$/.test(aCode) ? parseInt(aCode, 10) : Number.MAX_SAFE_INTEGER
  const bNum = /^\d+$/.test(bCode) ? parseInt(bCode, 10) : Number.MAX_SAFE_INTEGER
  if (aNum !== bNum) return aNum - bNum
  if (aCode !== bCode) return aCode.localeCompare(bCode, 'hr')
  return String(a.name || '').localeCompare(String(b.name || ''), 'hr')
}

export function generateMembersBackupExcel(): {
  buffer: Buffer
  memberCount: number
  paymentsCount: number
  functionsCount: number
} {
  const db = getAppDb()
  const settings = DatabaseService.getSettings()
  const statusSettings = {
    overdueAfterDays: Number(settings?.overdueAfterDays ?? 365),
    expiredAfterDays: Number(settings?.inactiveAfterDays ?? 730),
    requirePaymentToBeActive:
      settings?.requirePaymentToBeActive === 1 || settings?.requirePaymentToBeActive === true,
  }

  const rawRows = db
    .prepare(
      `SELECT * FROM members
       WHERE LOWER(TRIM(COALESCE(role, ''))) != 'admin'
         AND LOWER(TRIM(COALESCE(email, ''))) != 'admin'
         AND LOWER(TRIM(COALESCE(name, ''))) NOT IN ('administrator', 'rezervni administrator')`
    )
    .all() as any[]

  const tablePaymentsByMember = new Map<number, any[]>()
  try {
    const allPaymentsRows = db
      .prepare('SELECT id, memberId, date, amount, note FROM payments ORDER BY date DESC')
      .all() as any[]
    for (const p of allPaymentsRows) {
      const mId = Number(p.memberId)
      if (!tablePaymentsByMember.has(mId)) tablePaymentsByMember.set(mId, [])
      tablePaymentsByMember.get(mId)!.push({
        id: String(p.id),
        date: p.date || '',
        amount: Number(p.amount || 0),
        note: p.note || '',
      })
    }
  } catch {}

  const hydrated = rawRows
    .filter((r) => !isAdminRow(r))
    .map((r) => {
      const jsonPayments = safeJsonParse<any[]>(r.payments, [])
      const payments =
        Array.isArray(jsonPayments) && jsonPayments.length > 0
          ? jsonPayments
          : tablePaymentsByMember.get(Number(r.id)) || []
      const functions = safeJsonParse<any[]>(r.functions, [])
      const researchAreas = safeJsonParse<string[]>(r.research_areas ?? r.researchAreas, [])
      const honorary = r.honorary === 1 || r.honorary === true
      const exemptFromPayment = r.exemptFromPayment === 1 || r.exemptFromPayment === true
      const expelled = r.expelled === 1 || r.expelled === true
      const deceased = r.deceased === 1 || r.deceased === true
      const doNotContact = r.do_not_contact === 1 || r.do_not_contact === true
      const invitationSent = r.invitationSent === 1 || r.invitationSent === true

      const computed = computeMemberStates(
        {
          id: Number(r.id),
          name: r.name,
          joinDate: r.joinDate,
          payments,
          honorary,
          exemptFromPayment,
          expelled,
          deceased,
          datum_zadnje_uplate: r.datum_zadnje_uplate || r.datumZadnjeUplate || null,
        },
        statusSettings
      )

      return {
        ...r,
        payments,
        functions: Array.isArray(functions) ? functions : [],
        researchAreas: Array.isArray(researchAreas) ? researchAreas : [],
        honorary,
        exemptFromPayment,
        expelled,
        deceased,
        doNotContact,
        invitationSent,
        computed,
      }
    })
    .sort(compareMembersForBackup)

  const memberSheetRows: Record<string, string | number>[] = []
  const paymentSheetRows: Record<string, string | number>[] = []
  const functionSheetRows: Record<string, string | number>[] = []

  for (const m of hydrated) {
    const fullName = String(m.name || '').trim()
    const nameParts = fullName.split(/\s+/)
    const firstName = nameParts[0] || ''
    const lastName = nameParts.slice(1).join(' ') || ''

    const functionsStr = m.functions
      .map((f: any) => {
        const fnName = f?.functionName || f?.name || ''
        if (!fnName) return ''
        const from = f?.startDate ? formatDateDMY(f.startDate, f.startDate) : ''
        const to = f?.endDate ? formatDateDMY(f.endDate, f.endDate) : ''
        return from || to ? `${fnName} (${from || '—'} – ${to || 'aktivno'})` : fnName
      })
      .filter(Boolean)
      .join('; ')

    const sortedPayments = [...m.payments].sort((a, b) =>
      String(b?.date || '').localeCompare(String(a?.date || ''))
    )
    const allPaymentsStr = sortedPayments
      .map((p: any) => {
        const d = formatDateDMY(p?.date, p?.date || '')
        const yr = p?.forYear ? ` (za ${p.forYear}.)` : ''
        const amt = p?.amount !== undefined && p?.amount !== null && p?.amount !== '' ? ` — ${p.amount} €` : ''
        return `${d}${yr}${amt}`
      })
      .join('; ')

    const lastPaymentDate = sortedPayments.length > 0
      ? formatDateDMY(sortedPayments[0]?.date, sortedPayments[0]?.date || '')
      : m.lastPayment
      ? formatDateDMY(m.lastPayment, m.lastPayment)
      : m.computed.datum_zadnje_uplate
      ? formatDateDMY(m.computed.datum_zadnje_uplate, m.computed.datum_zadnje_uplate)
      : ''

    const statusLabel =
      m.computed.status === 'active'
        ? 'Aktivan'
        : m.computed.status === 'expired'
        ? 'Neaktivan'
        : 'Na čekanju'

    const paymentStatusLabel =
      m.computed.paymentStatus === 'paid'
        ? 'Plaćeno'
        : m.computed.paymentStatus === 'overdue'
        ? 'Dugovanje'
        : 'Oslobođen / Nije primjenjivo'

    memberSheetRows.push({
      'ID': Number(m.id),
      'Br. Prijave': m.membershipNumber || '',
      'Br. Matice': m.registryNumber || '',
      'Ime': firstName,
      'Prezime': lastName,
      'Puno ime': fullName,
      'Djevojačko prezime': m.maiden_name ?? m.maidenName ?? '',
      'OIB': m.oib || '',
      'Datum rođenja': m.birthDate ? formatDateDMY(m.birthDate, m.birthDate) : '',
      'Mjesto rođenja': m.birth_place ?? m.birthPlace ?? '',
      'Zemlja rođenja': m.birth_country ?? m.birthCountry ?? '',
      'Email': m.email || '',
      'Mobitel': m.phone || '',
      'Telefon': m.landline_phone ?? m.landlinePhone ?? '',
      'Adresa': m.address || '',
      'Zvanje i zanimanje': m.occupation || '',
      'Radno iskustvo': m.work_experience ?? m.workExperience ?? '',
      'Hobi/vještine i znanja': m.hobbies_skills ?? m.hobbiesSkills ?? '',
      'Strani jezici': m.foreign_languages ?? m.foreignLanguages ?? '',
      'Lokacije i prezimena koja istražuje': m.researchAreas.join('; '),
      'Datum upisa': m.joinDate ? formatDateDMY(m.joinDate, m.joinDate) : '',
      'Status': statusLabel,
      'Status članarine': paymentStatusLabel,
      'Počasni': m.honorary ? 'Da' : 'Ne',
      'Oslobođen plaćanja': m.exemptFromPayment ? 'Da' : 'Ne',
      'Ispisan/a': m.expelled ? 'Da' : 'Ne',
      'Datum ispisa': m.expulsionDate ? formatDateDMY(m.expulsionDate, m.expulsionDate) : '',
      'Razlog ispisa': m.expulsionReason || '',
      'Preminuo/la': m.deceased ? 'Da' : 'Ne',
      'Datum smrti': m.deathDate ? formatDateDMY(m.deathDate, m.deathDate) : '',
      'Ne kontaktirati': m.doNotContact ? 'Da' : 'Ne',
      'Datum zabrane kontakta': (m.do_not_contact_date || m.doNotContactDate)
        ? formatDateDMY(m.do_not_contact_date || m.doNotContactDate, '')
        : '',
      'Napomena zabrane kontakta': m.do_not_contact_note ?? m.doNotContactNote ?? '',
      'Zadnja uplata': lastPaymentDate,
      'Istek': m.expiry ? formatDateDMY(m.expiry, m.expiry) : '',
      'Funkcije': functionsStr,
      'Sve uplate': allPaymentsStr,
      'Pozivnica poslana': m.invitationSent ? 'Da' : 'Ne',
      'Datum pozivnice': m.invitation_sent_at ? formatDateTimeDMY(m.invitation_sent_at, '') : '',
      'Zadnja prijava': m.last_login_at ? formatDateTimeDMY(m.last_login_at, '') : '',
      'Uloga': m.role || 'member',
      'Bilješke': m.notes || m.note || '',
    })

    for (const p of sortedPayments) {
      paymentSheetRows.push({
        'ID člana': Number(m.id),
        'Br. Matice': m.registryNumber || m.membershipNumber || '',
        'Ime i prezime': fullName,
        'Datum uplate': p?.date ? formatDateDMY(p.date, p.date) : '',
        'Za godinu': p?.forYear ?? '',
        'Iznos (€)': p?.amount ?? '',
        'Napomena': p?.note || '',
      })
    }

    for (const fn of m.functions) {
      functionSheetRows.push({
        'ID člana': Number(m.id),
        'Ime i prezime': fullName,
        'Naziv funkcije': fn?.functionName || fn?.name || '',
        'Mandat od': fn?.startDate ? formatDateDMY(fn.startDate, fn.startDate) : '',
        'Mandat do': fn?.endDate ? formatDateDMY(fn.endDate, fn.endDate) : '',
      })
    }
  }

  const workbook = XLSX.utils.book_new()

  const membersSheet =
    memberSheetRows.length > 0
      ? XLSX.utils.json_to_sheet(memberSheetRows)
      : XLSX.utils.aoa_to_sheet([['ID', 'Puno ime', 'Email', 'Status']])
  XLSX.utils.book_append_sheet(workbook, membersSheet, 'Članovi')

  const paymentsSheet =
    paymentSheetRows.length > 0
      ? XLSX.utils.json_to_sheet(paymentSheetRows)
      : XLSX.utils.aoa_to_sheet([['ID člana', 'Br. Matice', 'Ime i prezime', 'Datum uplate', 'Za godinu', 'Iznos (€)', 'Napomena']])
  XLSX.utils.book_append_sheet(workbook, paymentsSheet, 'Uplate članova')

  const functionsSheet =
    functionSheetRows.length > 0
      ? XLSX.utils.json_to_sheet(functionSheetRows)
      : XLSX.utils.aoa_to_sheet([['ID člana', 'Ime i prezime', 'Naziv funkcije', 'Mandat od', 'Mandat do']])
  XLSX.utils.book_append_sheet(workbook, functionsSheet, 'Funkcije u tijelima')

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer

  return {
    buffer,
    memberCount: memberSheetRows.length,
    paymentsCount: paymentSheetRows.length,
    functionsCount: functionSheetRows.length,
  }
}

export function generateLibraryBackupExcel(): {
  buffer: Buffer
  booksCount: number
  journalsCount: number
  digitalBooksCount: number
} {
  const books = LibraryDB.getAllBooks()
  const journals = LibraryDB.getAllJournals()
  const digitalBooks = DigitalLibraryDB.getAllBooks()

  const baseBookRows = buildLibraryBooksExportRows(books)
  const bookByKey = new Map<string, any>()
  for (const b of books) {
    bookByKey.set(`${b.broj ?? ''}|${b.naslov || ''}|${b.isbn || ''}`, b)
  }

  const bookRows = baseBookRows.map((row) => {
    const key = `${row['Br.'] ?? ''}|${row['Naslov'] || ''}|${row['ISBN'] || ''}`
    const rawBook = bookByKey.get(key)
    const atts = Array.isArray(rawBook?.attachments) ? rawBook.attachments : []
    const attNames = atts.map((a: any) => a?.name || a?.url || '').filter(Boolean).join('; ')
    let rightsAttName = ''
    if (rawBook?.rights_attachment) {
      if (typeof rawBook.rights_attachment === 'string' && rawBook.rights_attachment.startsWith('{')) {
        const parsed = safeJsonParse<any>(rawBook.rights_attachment, null)
        rightsAttName = parsed?.name || parsed?.url || ''
      } else {
        rightsAttName = String(rawBook.rights_attachment)
      }
    }
    return {
      'ID': rawBook?.id ?? '',
      ...row,
      'Prilozi (nazivi)': attNames,
      'Privitak dozvole': rightsAttName,
    }
  })

  const journalRows = journals
    .sort((a, b) => {
      const nA = typeof a.broj === 'number' ? a.broj : Number.MAX_SAFE_INTEGER
      const nB = typeof b.broj === 'number' ? b.broj : Number.MAX_SAFE_INTEGER
      if (nA !== nB) return nA - nB
      return Number(a.id || 0) - Number(b.id || 0)
    })
    .map((j) => {
      const atts = Array.isArray(j.attachments) ? j.attachments : []
      return {
        'ID': Number(j.id),
        'Br.': j.broj ?? '',
        'Naslov': j.naslov || '',
        'Svesci': j.svesci || '',
        'Područje': j.podrucje || '',
        'Izdavač': j.izdavac || '',
        'ISSN': j.issn || '',
        'Broj priloga': atts.length,
        'Prilozi (nazivi)': atts.map((a: any) => a?.name || a?.url || '').filter(Boolean).join('; '),
        'Napomena': j.napomena || '',
      }
    })

  const digitalRows = digitalBooks.map((dbk: any) => {
    const atts = Array.isArray(dbk.attachments) ? dbk.attachments : []
    return {
      'ID': Number(dbk.id),
      'ID fizičke knjige': dbk.physical_book_id ?? '',
      'Br.': dbk.broj ?? '',
      'Naslov': dbk.naslov || '',
      'Podnaslov': dbk.podnaslov || '',
      'Autor(i)': dbk.autor || '',
      'Izdavač': dbk.izdavac || '',
      'Mjesto': dbk.mjesto || '',
      'Godina': dbk.godina || '',
      'ISBN': dbk.isbn || '',
      'UDK': dbk.udk || '',
      'Jezik': dbk.jezik || '',
      'Stranice': dbk.stranice ?? '',
      'Indeksiranih stranica (OCR)': dbk.indexed_pages_count ?? dbk.digital_page_count ?? 0,
      'Local Book ID': dbk.local_book_id || '',
      'Google File Search Doc': dbk.google_file_search_doc_name || '',
      'U AI indeksu': dbk.in_ai_index === 1 ? 'Da' : 'Ne',
      'Web izvor (URL)': dbk.source_url || '',
      'Prilozi (nazivi)': atts.map((a: any) => a?.name || a?.url || '').filter(Boolean).join('; '),
      'Napomena': dbk.napomena || '',
    }
  })

  const workbook = XLSX.utils.book_new()

  const booksSheet =
    bookRows.length > 0
      ? XLSX.utils.json_to_sheet(bookRows)
      : XLSX.utils.aoa_to_sheet([['ID', 'Br.', 'Naslov', 'Autor(i)', 'Izdavač', 'Godina', 'ISBN', 'Signatura']])
  XLSX.utils.book_append_sheet(workbook, booksSheet, 'Knjige')

  const journalsSheet =
    journalRows.length > 0
      ? XLSX.utils.json_to_sheet(journalRows)
      : XLSX.utils.aoa_to_sheet([['ID', 'Br.', 'Naslov', 'Svesci', 'Područje', 'Izdavač', 'ISSN']])
  XLSX.utils.book_append_sheet(workbook, journalsSheet, 'Časopisi')

  const digitalSheet =
    digitalRows.length > 0
      ? XLSX.utils.json_to_sheet(digitalRows)
      : XLSX.utils.aoa_to_sheet([['ID', 'ID fizičke knjige', 'Naslov', 'Autor(i)', 'Godina', 'Indeksiranih stranica (OCR)']])
  XLSX.utils.book_append_sheet(workbook, digitalSheet, 'Digitalna knjižnica')

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer

  return {
    buffer,
    booksCount: bookRows.length,
    journalsCount: journalRows.length,
    digitalBooksCount: digitalRows.length,
  }
}
