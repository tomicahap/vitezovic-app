import 'server-only'
import { sendEmail, resolveDefaultSenderEmail } from '@/lib/mail'
import {
  buildHrdMasterEmail,
  escapeHtml,
  formatHrdEmailDate,
} from '@/lib/hrd-email-system'
import { DatabaseService } from '@/lib/database'

function getSettings(): any {
  try {
    return DatabaseService.getSettings() || {}
  } catch {
    return {}
  }
}

export function resolveKartaAdminEmail(): string {
  const envEmail = process.env.KARTA_ADMIN_EMAIL?.trim()
  if (envEmail && envEmail.includes('@')) return envEmail
  return resolveDefaultSenderEmail(getSettings())
}

function safeLogEmail(action: string, details: string) {
  try {
    DatabaseService.insertLog({
      action,
      user: 'Sustav (Karta)',
      role: 'system',
      details,
      category: 'email',
      timestamp: new Date().toISOString(),
    })
  } catch {}
}

function renderEmail(params: {
  title: string
  greeting: string
  bodyHtml: string
  infoBoxTitle?: string
  infoBoxRows?: Array<{ label: string; value: string }>
  ctaLabel?: string
  ctaUrl?: string
  closingText?: string
}) {
  const settings = getSettings()
  const infoBoxHtml = params.infoBoxRows && params.infoBoxRows.length > 0
    ? `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">` +
      params.infoBoxRows
        .map(
          (r) =>
            `<tr>` +
            `<td style="padding:4px 8px 4px 0;font-size:13px;color:#475569;font-weight:700;vertical-align:top;white-space:nowrap;">${escapeHtml(r.label)}:</td>` +
            `<td style="padding:4px 0;font-size:13px;color:#1F2937;vertical-align:top;">${escapeHtml(r.value)}</td>` +
            `</tr>`
        )
        .join('') +
      `</table>`
    : undefined

  const built = buildHrdMasterEmail({
    templateType: 'sluzbena_obavijest',
    title: params.title,
    greeting: params.greeting,
    bodyTextOrHtml: params.bodyHtml,
    isBodyHtml: true,
    infoBoxTitle: params.infoBoxTitle,
    infoBoxHtml,
    ctaText: params.ctaLabel,
    ctaUrl: params.ctaUrl,
    closingText: params.closingText || 'S poštovanjem,',
    settings,
    forBrowserPreview: false,
  })
  return {
    html: built.html,
    attachments: built.inlineAttachments || [],
  }
}

// 1. Potvrda tražitelju da je zahtjev za kontakt zaprimljen
export async function sendContactRequestRequesterConfirmation(params: {
  requesterEmail: string
  requesterName: string
  irCode: string
  placeName: string
}) {
  const subject = `Potvrda zahtjeva za kontakt (${params.irCode} — ${params.placeName})`
  const body =
    `Poštovani/a ${params.requesterName},\n\n` +
    `zaprimili smo Vaš zahtjev za povezivanje s istraživačem ${params.irCode} (${params.placeName}).\n` +
    `Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” proslijedilo je Vaš upit istraživaču. ` +
    `Čim istraživač odobri dijeljenje svojih kontakt podataka, poslat ćemo Vam ih putem službene e-pošte.\n\n` +
    `S poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`

  const { html, attachments } = renderEmail({
    title: 'Zaprimljen zahtjev za kontakt',
    greeting: `Poštovani/a ${escapeHtml(params.requesterName)},`,
    bodyHtml: `<p>Zaprimili smo Vaš zahtjev za povezivanje s istraživačem iz Karte rodoslovnih istraživanja. Naše društvo kontaktiralo je istraživača te ćemo Vam odobrene kontakt podatke poslati čim dobijemo njegovu potvrdu.</p>`,
    infoBoxTitle: 'Sažetak zahtjeva',
    infoBoxRows: [
      { label: 'Oznaka istraživača', value: params.irCode },
      { label: 'Mjesto', value: params.placeName },
      { label: 'Datum zaprimanja', value: formatHrdEmailDate(new Date()) },
    ],
  })

  const res = await sendEmail({
    to: params.requesterEmail,
    subject,
    body,
    html,
    attachments,
  })
  safeLogEmail('Karta: Potvrda tražitelju', `Poslano na ${params.requesterEmail} (${params.irCode})`)
  return res
}

// 2. Upit istraživaču za odobrenje kontakta (BEZ otkrivanja e-maila/telefona tražitelja!)
export async function sendContactRequestResearcherApproval(params: {
  researcherEmail: string
  researcherName: string
  irCode: string
  placeName: string
  requesterName: string
  message: string
  approvalUrl: string
  expiresAtIso: string
}) {
  const expDmy = formatHrdEmailDate(params.expiresAtIso)
  const subject = `Upit za kontakt preko Karte istraživanja (${params.irCode} — ${params.placeName})`
  const body =
    `Poštovani/a ${params.researcherName},\n\n` +
    `posjetitelj Karte rodoslovnih istraživanja poslao je zahtjev za kontakt vezano uz Vaše istraživanje:\n` +
    `- Oznaka: ${params.irCode}\n` +
    `- Mjesto: ${params.placeName}\n` +
    `- Ime tražitelja: ${params.requesterName}\n` +
    `- Poruka: ${params.message || '(bez poruke)'}\n\n` +
    `Radi zaštite privatnosti, Vaši kontakt podaci i kontakt podaci tražitelja nisu javno prikazani.\n` +
    `Na sljedećoj poveznici možete odobriti dijeljenje kontakta (samo e-mail ili e-mail i telefon) ili odbiti zahtjev:\n` +
    `${params.approvalUrl}\n\n` +
    `Poveznica vrijedi do ${expDmy}.\n\n` +
    `S poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`

  const { html, attachments } = renderEmail({
    title: 'Novi zahtjev za kontakt putem Karte',
    greeting: `Poštovani/a ${escapeHtml(params.researcherName)},`,
    bodyHtml:
      `<p>Posjetitelj <strong>Karte rodoslovnih istraživanja</strong> želi stupiti u kontakt s Vama vezano uz Vaš upis. ` +
      `Radi zaštite Vaše privatnosti, e-mail adresa i telefon tražitelja bit će razmijenjeni <strong>tek nakon Vašeg odobrenja</strong>.</p>` +
      `<p><strong>Poruka tražitelja:</strong><br/>${escapeHtml(params.message || '(bez dodatne poruke)').replace(/\n/g, '<br/>')}</p>`,
    infoBoxTitle: 'Podaci o upitu',
    infoBoxRows: [
      { label: 'Oznaka istraživača', value: params.irCode },
      { label: 'Mjesto istraživanja', value: params.placeName },
      { label: 'Ime tražitelja', value: params.requesterName },
      { label: 'Rok za odluku', value: expDmy },
    ],
    ctaLabel: 'Odgovori na zahtjev (Odobri / Odbij)',
    ctaUrl: params.approvalUrl,
  })

  const res = await sendEmail({
    to: params.researcherEmail,
    subject,
    body,
    html,
    attachments,
  })
  safeLogEmail('Karta: Upit istraživaču za odobrenje', `Poslano na ${params.researcherEmail} (${params.irCode})`)
  return res
}

// 3. Podsjetnik istraživaču 7. dan
export async function sendContactRequestReminderDay7(params: {
  researcherEmail: string
  researcherName: string
  irCode: string
  placeName: string
  requesterName: string
  approvalUrl: string
  expiresAtIso: string
}) {
  const expDmy = formatHrdEmailDate(params.expiresAtIso)
  const subject = `Podsjetnik: zahtjev za kontakt na čekanju (${params.irCode} — ${params.placeName})`
  const body =
    `Poštovani/a ${params.researcherName},\n\n` +
    `podsjećamo Vas da još niste odgovorili na zahtjev za kontakt koji je poslao/la ${params.requesterName} ` +
    `vezano uz Vaše istraživanje ${params.irCode} (${params.placeName}).\n\n` +
    `Svoju odluku možete zabilježiti na poveznici:\n${params.approvalUrl}\n\n` +
    `Ako ne odgovorite do ${expDmy}, zahtjev će automatski isteći.\n\n` +
    `S poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`

  const { html, attachments } = renderEmail({
    title: 'Podsjetnik na zahtjev za kontakt',
    greeting: `Poštovani/a ${escapeHtml(params.researcherName)},`,
    bodyHtml: `<p>Podsjećamo Vas da imate otvoreni zahtjev za kontakt preko Karte rodoslovnih istraživanja. Poveznica za odluku vrijedi do <strong>${escapeHtml(expDmy)}</strong>.</p>`,
    infoBoxTitle: 'Zahtjev na čekanju',
    infoBoxRows: [
      { label: 'Oznaka istraživača', value: params.irCode },
      { label: 'Mjesto', value: params.placeName },
      { label: 'Tražitelj', value: params.requesterName },
      { label: 'Rok za odluku', value: expDmy },
    ],
    ctaLabel: 'Otvori i odgovori na zahtjev',
    ctaUrl: params.approvalUrl,
  })

  const res = await sendEmail({
    to: params.researcherEmail,
    subject,
    body,
    html,
    attachments,
  })
  safeLogEmail('Karta: Podsjetnik 7. dan', `Poslano na ${params.researcherEmail} (${params.irCode})`)
  return res
}

// 4. Službeni mail s odobrenim kontakt podacima tražitelju
export async function sendContactApprovedToRequester(params: {
  requesterEmail: string
  requesterName: string
  irCode: string
  placeName: string
  researcherEmail: string
  researcherPhone: string | null
  sharedMode: 'EMAIL_ONLY' | 'EMAIL_AND_PHONE'
  researcherNote?: string | null
}) {
  const showPhone = params.sharedMode === 'EMAIL_AND_PHONE' && Boolean(params.researcherPhone)
  const subject = `Odobren kontakt s istraživačem (${params.irCode} — ${params.placeName})`
  const body =
    `Poštovani/a ${params.requesterName},\n\n` +
    `istraživač ${params.irCode} (${params.placeName}) odobrio je dijeljenje svojih kontakt podataka s Vama:\n` +
    `- E-mail: ${params.researcherEmail}\n` +
    (showPhone ? `- Telefon: ${params.researcherPhone}\n` : '') +
    (params.researcherNote ? `\nNapomena istraživača: ${params.researcherNote}\n` : '') +
    `\nSada možete izravno nastaviti komunikaciju.\n\n` +
    `S poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`

  const rows: Array<{ label: string; value: string }> = [
    { label: 'Oznaka istraživača', value: params.irCode },
    { label: 'Mjesto', value: params.placeName },
    { label: 'E-mail istraživača', value: params.researcherEmail },
  ]
  if (showPhone && params.researcherPhone) {
    rows.push({ label: 'Telefon istraživača', value: params.researcherPhone })
  }

  const noteHtml = params.researcherNote
    ? `<p><strong>Napomena istraživača:</strong><br/>${escapeHtml(params.researcherNote).replace(/\n/g, '<br/>')}</p>`
    : ''

  const { html, attachments } = renderEmail({
    title: 'Kontakt podaci istraživača',
    greeting: `Poštovani/a ${escapeHtml(params.requesterName)},`,
    bodyHtml: `<p>Istraživač <strong>${escapeHtml(params.irCode)}</strong> odobrio je prosljeđivanje svojih kontakt podataka. U nastavku možete izravno nastaviti komunikaciju.</p>${noteHtml}`,
    infoBoxTitle: 'Odobreni kontakt podaci',
    infoBoxRows: rows,
  })

  const res = await sendEmail({
    to: params.requesterEmail,
    subject,
    body,
    html,
    attachments,
  })
  safeLogEmail('Karta: Odobren kontakt poslan tražitelju', `Poslano na ${params.requesterEmail} za ${params.irCode} (${params.sharedMode})`)
  return res
}

// 5. Potvrda istraživaču nakon odobrenja (s kontaktom tražitelja radi lakšeg nastavka)
export async function sendContactApprovedConfirmationToResearcher(params: {
  researcherEmail: string
  researcherName: string
  irCode: string
  placeName: string
  requesterName: string
  requesterEmail: string
  requesterPhone?: string | null
  sharedMode: 'EMAIL_ONLY' | 'EMAIL_AND_PHONE'
}) {
  const subject = `Potvrda: Vaš kontakt je proslijeđen (${params.irCode})`
  const body =
    `Poštovani/a ${params.researcherName},\n\n` +
    `potvrđujemo da smo na temelju Vašeg odobrenja (${params.sharedMode === 'EMAIL_AND_PHONE' ? 'e-mail i telefon' : 'samo e-mail'}) ` +
    `proslijedili kontakt podatke tražitelju za upis ${params.irCode} (${params.placeName}).\n\n` +
    `Kontakt podaci tražitelja:\n` +
    `- Ime: ${params.requesterName}\n` +
    `- E-mail: ${params.requesterEmail}\n` +
    (params.requesterPhone ? `- Telefon: ${params.requesterPhone}\n` : '') +
    `\nS poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`

  const rows: Array<{ label: string; value: string }> = [
    { label: 'Oznaka', value: params.irCode },
    { label: 'Tražitelj', value: params.requesterName },
    { label: 'E-mail tražitelja', value: params.requesterEmail },
  ]
  if (params.requesterPhone) rows.push({ label: 'Telefon tražitelja', value: params.requesterPhone })

  const { html, attachments } = renderEmail({
    title: 'Potvrda prosljeđivanja kontakta',
    greeting: `Poštovani/a ${escapeHtml(params.researcherName)},`,
    bodyHtml: `<p>Vaši odobreni kontakt podaci (${params.sharedMode === 'EMAIL_AND_PHONE' ? '<strong>e-mail i telefon</strong>' : '<strong>samo e-mail</strong>'}) proslijeđeni su tražitelju. U nastavku su i podaci tražitelja radi lakšeg nastavka komunikacije.</p>`,
    infoBoxTitle: 'Podaci tražitelja',
    infoBoxRows: rows,
  })

  const res = await sendEmail({
    to: params.researcherEmail,
    subject,
    body,
    html,
    attachments,
  })
  safeLogEmail('Karta: Potvrda prosljeđivanja istraživaču', `Poslano na ${params.researcherEmail} (${params.irCode})`)
  return res
}

// 6. Neutralna obavijest tražitelju o odbijanju ili isteku zahtjeva (bez osobnih podataka!)
export async function sendContactDeclinedOrExpiredToRequester(params: {
  requesterEmail: string
  requesterName: string
  irCode: string
  placeName: string
  reason: 'REJECTED' | 'EXPIRED'
}) {
  const isExpired = params.reason === 'EXPIRED'
  const subject = isExpired
    ? `Istekao zahtjev za kontakt (${params.irCode} — ${params.placeName})`
    : `Obavijest o zahtjevu za kontakt (${params.irCode} — ${params.placeName})`
  const body = isExpired
    ? `Poštovani/a ${params.requesterName},\n\n` +
      `obavještavamo Vas da je rok za odgovor na Vaš zahtjev za kontakt (${params.irCode} — ${params.placeName}) istekao te osobni podaci istraživača nisu podijeljeni.\n\n` +
      `S poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`
    : `Poštovani/a ${params.requesterName},\n\n` +
      `obavještavamo Vas da istraživač (${params.irCode} — ${params.placeName}) u ovom trenutku nije odobrio dijeljenje svojih kontakt podataka.\n` +
      `Zahvaljujemo na razumijevanju.\n\n` +
      `S poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`

  const { html, attachments } = renderEmail({
    title: isExpired ? 'Zahtjev za kontakt je istekao' : 'Obavijest o zahtjevu za kontakt',
    greeting: `Poštovani/a ${escapeHtml(params.requesterName)},`,
    bodyHtml: isExpired
      ? `<p>Rok za odgovor na Vaš zahtjev za kontakt za upis <strong>${escapeHtml(params.irCode)}</strong> (${escapeHtml(params.placeName)}) je istekao. Kontakt podaci istraživača nisu podijeljeni.</p>`
      : `<p>Obavještavamo Vas da istraživač za upis <strong>${escapeHtml(params.irCode)}</strong> (${escapeHtml(params.placeName)}) u ovom trenutku nije odobrio dijeljenje svojih kontakt podataka. Zahvaljujemo na razumijevanju.</p>`,
  })

  const res = await sendEmail({
    to: params.requesterEmail,
    subject,
    body,
    html,
    attachments,
  })
  safeLogEmail('Karta: Neutralna obavijest tražitelju', `${params.reason} -> ${params.requesterEmail} (${params.irCode})`)
  return res
}

// 7. Obavijest adminu o novoj prijavi ili zahtjevu za izmjenu
export async function sendAdminNewSubmissionNotification(params: {
  submissionId: number
  type: 'NEW_RESEARCHER' | 'EDIT_EXISTING'
  researcherName: string
  researcherEmail: string
  irCode?: string | null
  placesCount: number
  adminUrl: string
}) {
  const adminEmail = resolveKartaAdminEmail()
  const isNew = params.type === 'NEW_RESEARCHER'
  const subject = isNew
    ? `[Karta] Nova prijava istraživača (#${params.submissionId})`
    : `[Karta] Zahtjev za izmjenu podataka ${params.irCode || ''} (#${params.submissionId})`

  const body =
    `Stigla je nova ${isNew ? 'prijava istraživača' : 'izmjena podataka postojećeg istraživača'} na Karti rodoslovnih istraživanja:\n` +
    `- Istraživač: ${params.researcherName}\n` +
    `- E-mail: ${params.researcherEmail}\n` +
    (params.irCode ? `- Oznaka: ${params.irCode}\n` : '') +
    `- Broj mjesta: ${params.placesCount}\n\n` +
    `Pregled i odobrenje: ${params.adminUrl}\n`

  const rows: Array<{ label: string; value: string }> = [
    { label: 'Tip zahtjeva', value: isNew ? 'Nova prijava istraživača' : 'Izmjena postojećeg zapisa' },
    { label: 'Istraživač', value: params.researcherName },
    { label: 'E-mail', value: params.researcherEmail },
    { label: 'Broj mjesta', value: String(params.placesCount) },
  ]
  if (params.irCode) rows.unshift({ label: 'Oznaka', value: params.irCode })

  const { html, attachments } = renderEmail({
    title: isNew ? 'Nova prijava na Karti istraživanja' : 'Novi zahtjev za izmjenu na Karti',
    greeting: 'Poštovani administratore,',
    bodyHtml: `<p>Zaprimljen je novi unos koji čeka pregled i odobrenje u administraciji Karte rodoslovnih istraživanja.</p>`,
    infoBoxTitle: `Sažetak (#${params.submissionId})`,
    infoBoxRows: rows,
    ctaLabel: 'Otvori administraciju Karte',
    ctaUrl: params.adminUrl,
  })

  const res = await sendEmail({
    to: adminEmail,
    subject,
    body,
    html,
    attachments,
  })
  safeLogEmail('Karta: Obavijest adminu', `Submission #${params.submissionId} (${params.type}) -> ${adminEmail}`)
  return res
}

// 8. Potvrda primitka prijave istraživaču
export async function sendResearcherSubmissionReceived(params: {
  email: string
  name: string
  placesCount: number
}) {
  const subject = 'Zaprimljena prijava za Kartu rodoslovnih istraživanja'
  const body =
    `Poštovani/a ${params.name},\n\n` +
    `zaprimili smo Vašu prijavu za Kartu rodoslovnih istraživanja (${params.placesCount} ${params.placesCount === 1 ? 'mjesto' : 'mjesta'}).\n` +
    `Vašu prijavu pregledat će administrator Društva. Nakon odobrenja dobit ćete svoju jedinstvenu oznaku istraživača (IR-).\n\n` +
    `S poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`

  const { html, attachments } = renderEmail({
    title: 'Zaprimili smo Vašu prijavu',
    greeting: `Poštovani/a ${escapeHtml(params.name)},`,
    bodyHtml: `<p>Hvala Vam na sudjelovanju! Vaša prijava za <strong>Kartu rodoslovnih istraživanja</strong> je zaprimljena i čeka provjeru administratora. Osobni podaci (ime, prezime, e-mail i telefon) nikad se ne prikazuju javno na karti.</p>`,
    infoBoxTitle: 'Podaci o prijavi',
    infoBoxRows: [
      { label: 'Broj unesenih mjesta', value: String(params.placesCount) },
      { label: 'Datum zaprimanja', value: formatHrdEmailDate(new Date()) },
    ],
  })

  const res = await sendEmail({
    to: params.email,
    subject,
    body,
    html,
    attachments,
  })
  safeLogEmail('Karta: Potvrda primitka prijave', `Poslano na ${params.email}`)
  return res
}

// 9. Odobrenje prijave (s dodijeljenom IR- oznakom)
export async function sendResearcherSubmissionApproved(params: {
  email: string
  name: string
  irCode: string
  mapUrl: string
}) {
  const subject = `Odobrena prijava — Vaša oznaka je ${params.irCode}`
  const body =
    `Poštovani/a ${params.name},\n\n` +
    `Vaša prijava za Kartu rodoslovnih istraživanja je odobrena!\n` +
    `Dodijeljena Vam je oznaka istraživača: ${params.irCode}\n\n` +
    `Vaša istraživanja možete pogledati na karti:\n${params.mapUrl}\n\n` +
    `S poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`

  const { html, attachments } = renderEmail({
    title: 'Vaša prijava je odobrena',
    greeting: `Poštovani/a ${escapeHtml(params.name)},`,
    bodyHtml: `<p>Sa zadovoljstvom Vas obavještavamo da je Vaš upis objavljen na <strong>Karti rodoslovnih istraživanja</strong>. Javno je prikazana isključivo Vaša oznaka istraživača i podaci o istraživanjima.</p>`,
    infoBoxTitle: 'Vaši podaci na karti',
    infoBoxRows: [
      { label: 'Oznaka istraživača', value: params.irCode },
      { label: 'Datum objave', value: formatHrdEmailDate(new Date()) },
    ],
    ctaLabel: 'Prikaži moja istraživanja na karti',
    ctaUrl: params.mapUrl,
  })

  const res = await sendEmail({
    to: params.email,
    subject,
    body,
    html,
    attachments,
  })
  safeLogEmail('Karta: Odobrena prijava', `Poslano na ${params.email} (${params.irCode})`)
  return res
}

// 10. Odbijanje prijave (s razlogom)
export async function sendResearcherSubmissionRejected(params: {
  email: string
  name: string
  reason: string
}) {
  const subject = 'Obavijest o prijavi za Kartu rodoslovnih istraživanja'
  const body =
    `Poštovani/a ${params.name},\n\n` +
    `nakon pregleda, Vaša prijava za Kartu rodoslovnih istraživanja trenutno nije mogla biti odobrena.\n` +
    (params.reason ? `Razlog: ${params.reason}\n\n` : '\n') +
    `Za dodatne informacije možete odgovoriti na ovu poruku.\n\n` +
    `S poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`

  const { html, attachments } = renderEmail({
    title: 'Obavijest o prijavi za Kartu',
    greeting: `Poštovani/a ${escapeHtml(params.name)},`,
    bodyHtml:
      `<p>Nakon pregleda, Vaša prijava za Kartu rodoslovnih istraživanja trenutno nije odobrena.</p>` +
      (params.reason ? `<p><strong>Razlog:</strong> ${escapeHtml(params.reason)}</p>` : ''),
  })

  const res = await sendEmail({
    to: params.email,
    subject,
    body,
    html,
    attachments,
  })
  safeLogEmail('Karta: Odbijena prijava', `Poslano na ${params.email}`)
  return res
}

// 11. Link za samoposlužnu izmjenu podataka (podržava više IR- oznaka na istom e-mailu)
export async function sendSelfEditTokenEmail(params: {
  email: string
  links: Array<{ irCode: string; name: string; editUrl: string; expiresAtIso: string }>
}) {
  const primary = params.links[0]
  const expDmy = formatHrdEmailDate(primary.expiresAtIso)
  const subject =
    params.links.length === 1
      ? `Poveznica za izmjenu podataka (${primary.irCode})`
      : 'Poveznice za izmjenu podataka na Karti istraživanja'

  const textLinks = params.links
    .map((l) => `- ${l.irCode} (${l.name}): ${l.editUrl}`)
    .join('\n')

  const body =
    `Poštovani/a,\n\n` +
    `zaprimili smo zahtjev za samoposlužnu izmjenu podataka na Karti rodoslovnih istraživanja.\n` +
    `Koristite jednokratnu poveznicu u nastavku (vrijedi 24 sata, do ${expDmy}):\n\n` +
    `${textLinks}\n\n` +
    `Ako niste zatražili ovu izmjenu, slobodno zanemarite ovu poruku.\n\n` +
    `S poštovanjem,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`

  const listHtml = params.links
    .map(
      (l) =>
        `<div style="margin:10px 0;padding:12px;border:1px solid #E2E8F0;border-radius:8px;background:#F8FAFC;">` +
        `<strong>${escapeHtml(l.irCode)}</strong> — ${escapeHtml(l.name)}<br/>` +
        `<a href="${escapeHtml(l.editUrl)}" style="color:#1F77C5;word-break:break-all;">Otvori obrazac za izmjenu (${escapeHtml(l.irCode)})</a>` +
        `</div>`
    )
    .join('')

  const { html, attachments } = renderEmail({
    title: 'Izmjena podataka na Karti istraživanja',
    greeting: 'Poštovani/a,',
    bodyHtml:
      `<p>Zaprimili smo zahtjev za ažuriranje Vaših podataka na <strong>Karti rodoslovnih istraživanja</strong>. Jednokratne poveznice vrijede 24 sata (do ${escapeHtml(expDmy)}).</p>` +
      listHtml +
      `<p style="font-size:13px;color:#475569;">Ako niste zatražili ovu izmjenu, slobodno zanemarite ovu poruku — Vaši podaci ostaju nepromijenjeni.</p>`,
    ctaLabel: params.links.length === 1 ? `Uredi podatke (${primary.irCode})` : undefined,
    ctaUrl: params.links.length === 1 ? primary.editUrl : undefined,
  })

  const res = await sendEmail({
    to: params.email,
    subject,
    body,
    html,
    attachments,
  })
  safeLogEmail(
    'Karta: Poslan link za samoposlužnu izmjenu',
    `Poslano na ${params.email} (${params.links.map((l) => l.irCode).join(', ')})`
  )
  return res
}
