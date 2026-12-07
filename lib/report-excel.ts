import * as XLSX from 'xlsx'
import { formatDateDMY, formatDateTimeDMY } from './utils'
import {
  DEFAULT_REPORT_SECTIONS,
  isSectionEnabled,
  resolveTemplateLabel,
  type ReportSectionKey,
  type ReportTemplateId,
} from './report-config'

export interface ExportReportExcelOptions {
  reportData: any
  startDate: string
  endDate: string
  reportType: 'summary' | 'detailed'
  selectedSections?: ReportSectionKey[]
  narrativeText?: string
  templateId?: ReportTemplateId
  templateLabel?: string
}

function appendSheet(
  wb: XLSX.WorkBook,
  name: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
  colWidths?: number[]
) {
  const safeName = name.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'List'
  const aoa = [headers, ...rows]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  if (colWidths && colWidths.length > 0) {
    ws['!cols'] = colWidths.map((wch) => ({ wch }))
  } else {
    ws['!cols'] = headers.map((h) => ({ wch: Math.max(14, Math.min(44, h.length + 6)) }))
  }
  XLSX.utils.book_append_sheet(wb, ws, safeName)
}

export function exportReportToExcel({
  reportData,
  startDate,
  endDate,
  reportType,
  selectedSections = DEFAULT_REPORT_SECTIONS,
  narrativeText,
  templateId,
  templateLabel,
}: ExportReportExcelOptions): string {
  const wb = XLSX.utils.book_new()
  const s = reportData?.summary || {}
  const d = reportData?.details || {}
  const effTemplateLabel = templateLabel || resolveTemplateLabel(templateId)

  // 1. LIST: SAŽETAK
  const summaryRows: Array<Array<string | number>> = [
    ['Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”', 'Službeni izvoz izvješća o radu'],
    ['Razdoblje', `${formatDateDMY(startDate)} – ${formatDateDMY(endDate)}`],
    ['Vrsta izvješća', reportType === 'summary' ? 'Sumarno izvješće' : 'Detaljno izvješće'],
    ['Predložak', effTemplateLabel],
    ['Generirano', formatDateTimeDMY(new Date())],
  ]

  if (isSectionEnabled(selectedSections, 'narrative') && narrativeText?.trim()) {
    summaryRows.push(['', ''])
    summaryRows.push(['UVODNI SAŽETAK ZA ZAPISNIK', narrativeText.trim()])
  }

  if (isSectionEnabled(selectedSections, 'membership')) {
    summaryRows.push(['', ''])
    summaryRows.push(['ČLANSTVO I MATICA', ''])
    summaryRows.push(['Ukupno članova u evidenciji (živi + preminuli)', s.totalMembers || 0])
    summaryRows.push(['Aktivnih članova', s.activeMembers || 0])
    summaryRows.push(['Članova s dugom članarine (DUG)', s.overdueMembers || 0])
    summaryRows.push(['Neaktivnih / ispisanih članova', s.inactiveExpelledMembers || 0])
    summaryRows.push(['Počasnih članova', s.honoraryMembers || 0])
    summaryRows.push(['Preminulih članova', s.deceasedMembers || 0])
    summaryRows.push(['Novoupisanih članova u razdoblju', s.newMembersCount || 0])
    summaryRows.push(['Ponovno aktiviranih članova u razdoblju', s.reactivatedMembersCount || 0])
    summaryRows.push(['Poslanih zahtjeva za dopunu podataka', s.dataRequestsSentCount || 0])
    summaryRows.push(['Predanih obrazaca dopune podataka', s.submittedMemberFormsCount || 0])
    summaryRows.push(['Poslanih rođendanskih čestitki', s.birthdayEmailsSentCount || 0])
    summaryRows.push(['Poslanih pozivnica za pristup sustavu', s.invitationsSentCount || 0])
  }

  if (isSectionEnabled(selectedSections, 'finances')) {
    const pr = d.paymentReminders || {}
    const cs = d.collectionStats || {}
    summaryRows.push(['', ''])
    summaryRows.push(['ČLANARINE, NAPLATIVOST I PODSJETNICI', ''])
    summaryRows.push(['Broj uplata članarina u razdoblju', s.paymentsCount || 0])
    summaryRows.push(['Jedinstvenih članova koji su uplatili', s.uniquePayingMembersCount || 0])
    summaryRows.push(['Ukupan iznos članarina (EUR)', Number(s.paymentsTotalAmount || 0)])
    summaryRows.push(['Stopa naplativosti članarina (%)', Number(cs.collectionRatePct ?? s.collectionRatePct ?? 0)])
    summaryRows.push(['Prosječna uplata članarine (EUR)', Number(cs.averagePaymentEur || 0)])
    summaryRows.push(['1. podsjetnik za članarinu (broj poslanih)', pr.firstRemindersInPeriod ?? s.firstPaymentRemindersSent ?? 0])
    summaryRows.push(['2. ljudski podsjetnik za članarinu (broj poslanih)', pr.secondRemindersInPeriod ?? s.secondPaymentRemindersSent ?? 0])
    summaryRows.push(['Uplatilo nakon podsjetnika (konverzija)', `${pr.convertedAfterReminderCount || 0} (${pr.conversionRatePct || 0}%)`])
  }

  if (isSectionEnabled(selectedSections, 'donations')) {
    const dc = d.donationsCampaign || {}
    summaryRows.push(['', ''])
    summaryRows.push(['DONACIJE I KAMPANJA', ''])
    summaryRows.push(['Broj donacija u razdoblju', s.donationsCount || 0])
    summaryRows.push(['Ukupan iznos donacija (EUR)', Number(s.donationsTotalAmount || 0)])
    summaryRows.push(['Donacije članova (broj / EUR)', `${s.memberDonationsCount || 0} / ${Number(s.memberDonationsTotalAmount || 0).toFixed(2)}`])
    summaryRows.push(['Donacije vanjskih donatora (broj / EUR)', `${s.externalDonationsCount || 0} / ${Number(s.externalDonationsTotalAmount || 0).toFixed(2)}`])
    summaryRows.push(['Ukupni prihodi razdoblja (Članarine + Donacije EUR)', Number(s.totalRevenue || 0)])
    summaryRows.push(['Poslanih početnih poziva na donaciju', dc.initialEmailsSentInPeriod || 0])
    summaryRows.push(['Poslanih AI follow-up podsjetnika', dc.followUpEmailsSentInPeriod || 0])
    summaryRows.push(['Neisporučenih adresa (Bounce)', dc.bouncedInPeriod || 0])
    summaryRows.push(['Odjava od kampanje (Opt-out)', dc.optOutsInPeriod || 0])
    summaryRows.push(['Izdane potvrde / Na čekanju', `${dc.receiptsIssuedCount || 0} / ${dc.receiptsPendingCount || 0}`])
    summaryRows.push(['Poslanih zahvala u razdoblju', dc.thankYouSentInPeriod || 0])
    summaryRows.push(['Ostvarenje ukupnog cilja kampanje', `${Number(dc.totalCollectedAllTimeEur || 0).toFixed(2)} / ${Number(dc.campaignTargetEur || 0).toFixed(2)} EUR (${dc.targetProgressPct || 0}%)`])
  }

  if (isSectionEnabled(selectedSections, 'trends') && d.comparison?.metrics) {
    const m = d.comparison.metrics
    summaryRows.push(['', ''])
    summaryRows.push([
      `USPOREDBA RAZDOBLJA (${formatDateDMY(d.comparison.prevStartDate)} – ${formatDateDMY(d.comparison.prevEndDate)})`,
      'Trenutno / Prethodno / Razlika',
    ])
    const addComp = (label: string, item: any, unit = '') => {
      if (!item) return
      const sign = item.delta > 0 ? '+' : ''
      summaryRows.push([
        label,
        `${item.current}${unit} (prije: ${item.previous}${unit}, promjena: ${sign}${item.delta}${unit} / ${sign}${item.deltaPct}%)`,
      ])
    }
    addComp('Članarine (EUR)', m.paymentsTotalAmount, ' EUR')
    addComp('Donacije (EUR)', m.donationsTotalAmount, ' EUR')
    addComp('Novi članovi', m.newMembersCount)
    addComp('Sjednice', m.meetingsCount)
    addComp('Predavanja', m.lecturesCount)
    addComp('Zaprimljeni upiti', m.inquiriesReceivedCount)
    addComp('Zatvoreni upiti', m.inquiriesClosedCount)
  }

  appendSheet(wb, 'Sažetak', ['Pokazatelj / Sekcija', 'Vrijednost'], summaryRows, [48, 56])

  // 2. UPLATE ČLANARINA
  if (isSectionEnabled(selectedSections, 'finances')) {
    const payRows = (d.payments || []).map((p: any, idx: number) => [
      idx + 1,
      formatDateDMY(p.date),
      p.memberName || '',
      p.registryNumber || '',
      Number(p.amount || 0),
      p.forYear || '',
      p.note || 'Godišnja članarina',
    ])
    appendSheet(
      wb,
      'Uplate članarina',
      ['#', 'Datum uplate', 'Član', 'Matični broj', 'Iznos (EUR)', 'Za godinu', 'Napomena'],
      payRows,
      [6, 14, 28, 14, 14, 12, 34]
    )
  }

  // 3. DONACIJE I KAMPANJA
  if (isSectionEnabled(selectedSections, 'donations')) {
    const donRows = (d.donations || []).map((don: any, idx: number) => [
      idx + 1,
      formatDateDMY(don.donated_at),
      don.name || 'Donator',
      don.isMemberDonor ? 'Član društva' : 'Vanjski donator',
      don.email || '',
      Number(don.donated_amount || 0),
      don.payment_method || '',
      don.receipt_issued ? 'Da' : 'Ne',
      don.public_ack_consent ? 'Da' : 'Ne',
      don.thank_you_sent_at ? formatDateDMY(don.thank_you_sent_at) : 'Nije poslana',
      don.donation_note || '',
    ])
    appendSheet(
      wb,
      'Donacije',
      [
        '#',
        'Datum',
        'Donator',
        'Kategorija',
        'E-mail',
        'Iznos (EUR)',
        'Način uplate',
        'Potvrda izdana',
        'Suglasnost objave',
        'Zahvala poslana',
        'Napomena',
      ],
      donRows,
      [6, 13, 28, 16, 26, 13, 15, 14, 16, 15, 30]
    )
  }

  // 4. NOVI I REAKTIVIRANI ČLANOVI
  if (isSectionEnabled(selectedSections, 'membership')) {
    const memRows: Array<Array<string | number>> = []
    for (const m of d.newMembers || []) {
      memRows.push([
        'Novoupisani',
        m.name || '',
        m.registryNumber || m.membershipNumber || '',
        m.email || '',
        formatDateDMY(m.joinDate || m.created_at),
        m.status_clana || 'AKTIVAN',
        'Novi upis u maticu',
      ])
    }
    for (const r of d.reactivatedMembers || []) {
      memRows.push([
        'Reaktivirani',
        r.name || '',
        r.registryNumber || r.membershipNumber || '',
        r.email || '',
        formatDateDMY(r.reactivatedAt),
        r.currentStatus || 'AKTIVAN',
        r.reason || '',
      ])
    }
    appendSheet(
      wb,
      'Novi i reaktivirani',
      ['Vrsta', 'Ime i prezime', 'Matični / čl. broj', 'E-mail', 'Datum', 'Trenutni status', 'Napomena / razlog'],
      memRows,
      [14, 28, 18, 26, 14, 16, 42]
    )
  }

  // 5. SJEDNICE I PREDAVANJA
  if (isSectionEnabled(selectedSections, 'events')) {
    const evRows: Array<Array<string | number>> = []
    for (const m of d.meetings || []) {
      evRows.push([
        'Sjednica',
        formatDateDMY(m.date),
        m.start_time || '',
        m.title || '',
        m.type || '',
        m.location || '',
        Number(m.memberAttendeesCount || 0),
        Number(m.externalAttendeesCount || 0),
        Number(m.totalAttendeesCount || 0),
        m.status || '',
      ])
    }
    for (const l of d.lectures || []) {
      evRows.push([
        'Predavanje / događaj',
        formatDateDMY(l.date),
        l.start_time || '',
        l.title || '',
        l.type || '',
        l.location || l.host || '',
        Number(l.memberAttendeesCount || 0),
        Number(l.externalAttendeesCount || 0),
        Number(l.totalAttendeesCount || 0),
        l.status || '',
      ])
    }
    appendSheet(
      wb,
      'Sjednice i predavanja',
      [
        'Vrsta',
        'Datum',
        'Vrijeme',
        'Naziv',
        'Tip',
        'Lokacija / Predavač',
        'Prisutni članovi',
        'Vanjski gosti',
        'Ukupno prisutnih',
        'Status',
      ],
      evRows,
      [18, 13, 10, 32, 16, 26, 15, 14, 16, 14]
    )
  }

  // 6. ISTRAŽIVANJA I ANKETE
  if (isSectionEnabled(selectedSections, 'research')) {
    const inqRows: Array<Array<string | number>> = []
    for (const inq of d.inquiries || []) {
      inqRows.push([
        'Zaprimljeno u razdoblju',
        inq.id,
        formatDateDMY(inq.inquiry_date || inq.created_at),
        inq.subject || '',
        inq.requester_name || '',
        inq.assigned_to_name || 'Neraspoređeno',
        inq.statusLabel || inq.status || '',
        '',
      ])
    }
    for (const ci of d.closedInquiries || []) {
      inqRows.push([
        ci.receivedBeforePeriod ? 'Zatvoreno (zaprimljeno ranije)' : 'Zatvoreno u razdoblju',
        ci.id,
        `${formatDateDMY(ci.receivedDate)} -> ${formatDateDMY(ci.closedDate)}`,
        ci.subject || '',
        ci.requester_name || '',
        ci.assigned_to_name || 'Neraspoređeno',
        'Završeno',
        `${ci.resolutionDays} dana`,
      ])
    }
    appendSheet(
      wb,
      'Istraživački upiti',
      ['Evidencija', 'ID', 'Datum', 'Predmet', 'Podnositelj', 'Istraživač', 'Status', 'Trajanje'],
      inqRows,
      [26, 8, 22, 34, 24, 24, 22, 14]
    )

    const fbItems = d.inquiryFeedback?.items || []
    const fbRows = fbItems.map((f: any) => [
      f.inquiry_id,
      f.subject || '',
      f.requester_name || '',
      f.researcher_name || '',
      f.sent_at ? formatDateDMY(f.sent_at) : '',
      f.submitted_at ? formatDateDMY(f.submitted_at) : 'Nije ispunjeno',
      f.average_rating ?? '',
      f.financial_support || '',
      f.comment || '',
    ])
    appendSheet(
      wb,
      'Ankete zadovoljstva',
      ['Upit ID', 'Predmet', 'Podnositelj', 'Istraživač', 'Poslano', 'Ispunjeno', 'Ocjena', 'Podrška HRD', 'Komentar'],
      fbRows,
      [10, 30, 22, 22, 13, 14, 10, 14, 42]
    )
  }

  // 7. PROJEKTI, KNJIŽNICA I GLASOVANJA
  if (isSectionEnabled(selectedSections, 'projects_library_polls')) {
    const pkpRows: Array<Array<string | number>> = []
    for (const p of d.projects || []) {
      pkpRows.push([
        'Projekt',
        p.title || '',
        p.lead_member_name || '',
        p.status || '',
        `${p.progress || 0}%`,
        p.start_date ? formatDateDMY(p.start_date) : formatDateDMY(p.created_at),
      ])
    }
    for (const b of d.books || []) {
      pkpRows.push([
        'Knjiga (nova)',
        b.title || '',
        b.author || '',
        `${b.is_scanned ? 'Skenirano' : 'Neskenirano'} / ${b.is_digitized ? 'Digitalizirano' : 'Nedigitalizirano'}`,
        b.year || '',
        formatDateDMY(b.created_at),
      ])
    }
    for (const j of d.journals || []) {
      pkpRows.push([
        'Časopis (novi)',
        j.title || '',
        j.publisher || '',
        j.category || '',
        j.issue || '',
        formatDateDMY(j.created_at),
      ])
    }
    for (const v of d.votes || []) {
      pkpRows.push([
        'Glasovanje / anketa',
        v.title || '',
        v.winningOption ? `Vodeći izbor: ${v.winningOption}` : '',
        v.status || '',
        `${v.totalCast || 0} glasova`,
        formatDateDMY(v.created_at),
      ])
    }
    appendSheet(
      wb,
      'Projekti, knjižnica, glasanja',
      ['Kategorija', 'Naziv / naslov', 'Nositelj / autor', 'Status / detalj', 'Vrijednost / napredak', 'Datum'],
      pkpRows,
      [20, 34, 26, 28, 22, 14]
    )
  }

  // 8. ARHIV, TIJELA I UPRAVLJANJE
  if (
    isSectionEnabled(selectedSections, 'archive_board') ||
    isSectionEnabled(selectedSections, 'governance_hygiene')
  ) {
    const govRows: Array<Array<string | number>> = []
    for (const ac of d.archiveContacts || []) {
      govRows.push([
        'Arhiv kontakt',
        ac.memberName || '',
        ac.contactResult || '',
        ac.updatedByName || '',
        formatDateDMY(ac.contactedAt),
        ac.note || '',
      ])
    }
    for (const ba of d.boardAnnouncements || []) {
      govRows.push([
        'Obavijest tijelima',
        ba.subject || '',
        `Poslano ${ba.sentCount}/${ba.totalRecipients}`,
        ba.senderName || '',
        formatDateTimeDMY(ba.sentAt),
        ba.attachmentsCount ? `${ba.attachmentsCount} privitaka` : '',
      ])
    }
    for (const bm of d.governance?.activeBoardMembers || []) {
      govRows.push([
        'Aktivni član tijela',
        bm.name || '',
        (bm.functions || []).join(', '),
        bm.email || '',
        '',
        '',
      ])
    }
    for (const em of d.governance?.expiringMandates || []) {
      govRows.push([
        em.isExpiredRecently ? 'Mandat istekao' : 'Mandat istječe uskoro',
        em.memberName || '',
        em.functionName || '',
        `${em.daysRemaining} dana`,
        formatDateDMY(em.endDate),
        '',
      ])
    }
    appendSheet(
      wb,
      'Arhiv, tijela i mandati',
      ['Tip zapisa', 'Naziv / osoba', 'Ishod / funkcija', 'Dodatno', 'Datum', 'Bilješka'],
      govRows,
      [22, 28, 32, 24, 18, 34]
    )
  }

  // 9. DNEVNIK RADA I NADOGRADNJE
  if (isSectionEnabled(selectedSections, 'communication_logs')) {
    const logRows: Array<Array<string | number>> = []
    for (const u of d.logsSummaryByUser || []) {
      const top = (u.topActions || [])
        .slice(0, 4)
        .map((a: any) => `${a.action} (${a.count})`)
        .join('; ')
      logRows.push(['Aktivnost korisnika', u.userName || '', u.userRole || '', u.totalCount || 0, top])
    }
    for (const ch of d.appChangesInPeriod || []) {
      logRows.push([
        `Nadogradnja ${ch.version}`,
        ch.title || '',
        ch.dateLabel || '',
        (ch.changes || []).length,
        (ch.changes || []).map((c: any) => c.text).join(' | '),
      ])
    }
    appendSheet(
      wb,
      'Dnevnik i nadogradnje',
      ['Vrsta', 'Korisnik / verzija', 'Uloga / datum', 'Broj', 'Opis'],
      logRows,
      [22, 28, 16, 10, 56]
    )
  }

  const fileName = `Izvjesce_HRD_${reportType === 'summary' ? 'Sumarno' : 'Detaljno'}_${startDate}_do_${endDate}.xlsx`
  XLSX.writeFile(wb, fileName)
  return fileName
}
