import 'server-only'
import nodemailer from 'nodemailer'
import { generateHub3BarcodeBuffer, generateSepaQrBuffer } from './hub3'
import { getSocietyLogoFromSettings } from '@/lib/mime-builder'
import { assertEmailsAllowedToContact } from '@/lib/do-not-contact'
import {
  getGoogleWorkspaceEmailStatus,
  sendViaGoogleWorkspaceApi,
  verifyGoogleWorkspaceMailConnection,
} from '@/lib/mail'
import { getDonationPublicStats, isOptedOut } from './db'
import { resolvePublicUnsubscribeUrl } from './unsubscribe'
import type { CampaignSettings, Lead } from './types'

function escapeHtml(str: string | undefined): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function linkifySignature(rawText: string | undefined): string {
  const escaped = escapeHtml(rawText || '')
  // 1. Linkify full URLs (https:// or http://)
  let withLinks = escaped.replace(
    /(https?:\/\/[^\s<]+)/gi,
    '<a href="$1" target="_blank" rel="noopener noreferrer" style="color: #1F77C5; text-decoration: underline;">$1</a>'
  )
  // 2. Linkify www. URLs without protocol
  withLinks = withLinks.replace(
    /(^|[\s>(])(www\.[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\/[^\s<]*)?)/g,
    '$1<a href="https://$2" target="_blank" rel="noopener noreferrer" style="color: #1F77C5; text-decoration: underline;">$2</a>'
  )
  // 3. Linkify email addresses
  withLinks = withLinks.replace(
    /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/gi,
    '<a href="mailto:$1" style="color: #1F77C5; text-decoration: underline;">$1</a>'
  )
  return withLinks.replace(/\n/g, '<br>')
}

function resolveReference(settings: CampaignSettings, lead?: Partial<Lead>): string {
  let ref = (settings.payment_reference || '2026-DONACIJA').trim()
  if (lead && lead.oib && ref.includes('{OIB}')) {
    ref = ref.replace('{OIB}', lead.oib)
  } else if (ref.includes('{OIB}')) {
    ref = ref.replace('{OIB}', new Date().getFullYear().toString())
  }
  return ref
}

export function getCampaignLogo(settings: CampaignSettings): { dataUrl: string; buffer: Buffer; mime: string } | null {
  try {
    const raw = (settings.custom_logo || '').trim()
    if (raw && raw.startsWith('data:image/')) {
      const parts = raw.split(',')
      const mimeMatch = parts[0].match(/:(.*?);/)
      const mime = mimeMatch ? mimeMatch[1] : 'image/png'
      const buffer = Buffer.from(parts[1], 'base64')
      return { dataUrl: raw, buffer, mime }
    }
    const societyLogo = getSocietyLogoFromSettings()
    if (societyLogo && societyLogo.dataUrl) {
      return {
        dataUrl: societyLogo.dataUrl,
        buffer: Buffer.from(societyLogo.base64, 'base64'),
        mime: societyLogo.mimeType || 'image/png',
      }
    }
  } catch (e: any) {
    console.error('Greška pri obradi logotipa kampanje:', e.message)
  }
  return null
}

function extractPreheader(bodyText: string): string {
  const lines = String(bodyText || '')
    .split(/\n+/)
    .map((l) => l.replace(/\*\*/g, '').trim())
    .filter(Boolean)
  const contentLines = lines.filter((l, idx) => !(idx === 0 && /^poštovan/i.test(l)))
  const raw = (contentLines.join(' ') || lines.join(' ')).replace(/\s+/g, ' ').trim()
  return raw.slice(0, 130)
}

export async function buildUnifiedPaymentAndSignatureHtml(
  settings: CampaignSettings,
  lead: Partial<Lead> = {},
  useCidForBarcode: boolean = false
): Promise<{
  paymentBoxHtml: string
  signatureBlockHtml: string
  barcodeBuffer: Buffer | null
  barcodeDataUrl: string
  sepaQrBuffer: Buffer | null
  sepaQrDataUrl: string
  logoAttachment: { filename: string; content: Buffer; cid: string; contentType: string } | null
  amountDisplay: string
  ref: string
  cleanPlainTextSignature: string
}> {
  const signatureText = (settings.email_signature || `Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”
(LOGO)
OIB: 17328479414
IBAN: HR6523600001102892498

Trg Marka Marulića 21, 10000 Zagreb
E-pošta: rodoslovlje@rodoslovlje.hr
Web: www.rodoslovlje.hr
https://www.facebook.com/groups/rodoslovlje`)
    .replace(/[\u{1F4CD}\u{1F4E7}\u{1F310}\u{1F517}\u{1F4CC}]/gu, '')
    .trim()

  const ref = resolveReference(settings, lead)
  const isOpenAmount = String(settings.hub3_open_amount ?? 'true') !== 'false'
  let rawAmount = parseFloat(String(settings.suggested_amount_eur || '50').replace(',', '.'))
  if (isNaN(rawAmount) || rawAmount <= 0) {
    rawAmount = 50
  }
  const amountDisplay = isOpenAmount
    ? 'Proizvoljan iznos prema Vašim mogućnostima (npr. 50 EUR · 150 EUR · 500 EUR)'
    : `${rawAmount.toFixed(2).replace('.', ',')} EUR (ili proizvoljni iznos prema Vašim mogućnostima)`

  let barcodeBuffer: Buffer | null = null
  let barcodeDataUrl = ''
  const includeBarcode = String(settings.include_hub3_barcode ?? 'true') !== 'false'

  if (includeBarcode) {
    try {
      const res = await generateHub3BarcodeBuffer(settings, lead)
      barcodeBuffer = res.pngBuffer
      barcodeDataUrl = `data:image/png;base64,${res.pngBuffer.toString('base64')}`
    } catch (err: any) {
      console.error('Greška pri generiranju HUB3 barkoda:', err.message)
    }
  }

  let sepaQrBuffer: Buffer | null = null
  let sepaQrDataUrl = ''
  const includeSepaQr = String(settings.include_sepa_qr ?? 'true') !== 'false'
  if (includeSepaQr) {
    try {
      const qr = await generateSepaQrBuffer(settings)
      sepaQrBuffer = qr.pngBuffer
      sepaQrDataUrl = `data:image/png;base64,${qr.pngBuffer.toString('base64')}`
    } catch (err: any) {
      console.error('Greška pri generiranju SEPA QR koda:', err.message)
    }
  }

  const logoInfo = getCampaignLogo(settings)
  let logoImgHtml = ''
  let logoAttachment: { filename: string; content: Buffer; cid: string; contentType: string } | null = null

  if (logoInfo) {
    if (useCidForBarcode) {
      logoImgHtml = `<img src="cid:campaignlogo@rodoslovlje.hr" alt="Logotip Hrvatskog rodoslovnog društva" style="max-width: 140px; max-height: 70px; object-fit: contain; display: block; border: 0;" />`
      logoAttachment = {
        filename: 'campaign-logo.png',
        content: logoInfo.buffer,
        cid: 'campaignlogo@rodoslovlje.hr',
        contentType: logoInfo.mime
      }
    } else {
      logoImgHtml = `<img src="${logoInfo.dataUrl}" data-filename="logo_drustva.png" alt="Logotip Hrvatskog rodoslovnog društva" style="max-width: 140px; max-height: 70px; object-fit: contain; display: block; border: 0;" />`
    }
  }

  const signatureHtml = linkifySignature(signatureText)

  let signatureWithLogoHtml = signatureHtml
  let logoPlacedInSignature = false

  if (/\(LOGO\)/i.test(signatureWithLogoHtml)) {
    if (logoImgHtml) {
      signatureWithLogoHtml = signatureWithLogoHtml.replace(
        /\(LOGO\)/gi,
        `<div style="margin: 12px 0 14px 0;">${logoImgHtml}</div>`
      )
      logoPlacedInSignature = true
    } else {
      signatureWithLogoHtml = signatureWithLogoHtml.replace(/\(LOGO\)(?:<br\s*\/?>)?/gi, '')
    }
  } else if (logoImgHtml) {
    if (/Pavao Ritter Vitezovi[ćc]/i.test(signatureWithLogoHtml) && /OIB:/i.test(signatureWithLogoHtml)) {
      signatureWithLogoHtml = signatureWithLogoHtml.replace(
        /(Pavao Ritter Vitezovi[ćc][”"]?)(?:<br\s*\/?>)+/i,
        `$1<br><div style="margin: 12px 0 14px 0;">${logoImgHtml}</div>`
      )
      logoPlacedInSignature = true
    }
  }

  const personalSenderName = String(settings.sender_person_name || '').trim()
  const personalSenderRole = String(settings.sender_person_role || '').trim()
  const personalSignoffHtml = personalSenderName
    ? `<div style="margin-bottom: 12px; font-size: 14px; color: #1F2937; line-height: 1.5;">
         Srdačan pozdrav,<br/>
         <strong style="color: #1E3A5F;">${escapeHtml(personalSenderName)}</strong>${
           personalSenderRole ? `<br/><span style="font-size: 12.5px; color: #475569;">${escapeHtml(personalSenderRole)}</span>` : ''
         }
       </div>`
    : `<div style="margin-bottom: 10px; font-size: 14px; color: #1F2937;">Srdačan pozdrav,</div>`

  const cleanPlainTextSignature = [
    personalSenderName ? `Srdačan pozdrav,\n${personalSenderName}${personalSenderRole ? `\n${personalSenderRole}` : ''}` : 'Srdačan pozdrav,',
    signatureText.replace(/\(LOGO\)\r?\n?/gi, '').trim(),
  ]
    .filter(Boolean)
    .join('\n\n')

  const signatureBlockHtml = `
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top: 22px; border-top: 1px solid #E2E8F0;">
    <tr>
      <td style="padding-top: 18px; font-family: Arial, Helvetica, sans-serif;">
        ${personalSignoffHtml}
        <div style="font-size: 13px; line-height: 1.6; color: #334155;">
          ${signatureWithLogoHtml}
        </div>
        ${logoImgHtml && !logoPlacedInSignature ? `<div style="margin-top: 12px;">${logoImgHtml}</div>` : ''}
      </td>
    </tr>
  </table>`

  const barcodeImgSrc = useCidForBarcode ? 'cid:hub3barcode@rodoslovlje.hr' : barcodeDataUrl
  const sepaImgSrc = useCidForBarcode ? 'cid:sepaqr@rodoslovlje.hr' : sepaQrDataUrl

  const codesRowHtml =
    (includeBarcode && barcodeBuffer) || (includeSepaQr && sepaQrBuffer)
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top: 16px; border-top: 1px dashed #CBD5E1;">
          <tr>
            <td style="padding-top: 14px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  ${
                    includeBarcode && barcodeBuffer
                      ? `<td align="center" valign="top" style="padding: 6px;">
                          <div style="font-size: 11.5px; color: #475569; margin-bottom: 8px; font-weight: bold;">
                            HUB-3A 2D barkod (hrvatsko m-bankarstvo)
                          </div>
                          <img src="${barcodeImgSrc}" alt="HUB-3A 2D barkod za donaciju" data-filename="uplatnica-hub3-barkod.png" style="max-width: 280px; width: 100%; height: auto; border: 1px solid #E2E8F0; padding: 6px; background: #FFFFFF; display: inline-block;" />
                        </td>`
                      : ''
                  }
                  ${
                    includeSepaQr && sepaQrBuffer
                      ? `<td align="center" valign="top" style="padding: 6px;">
                          <div style="font-size: 11.5px; color: #475569; margin-bottom: 8px; font-weight: bold;">
                            SEPA QR kod (EU / Revolut aplikacije)
                          </div>
                          <img src="${sepaImgSrc}" alt="SEPA QR kod za donaciju" data-filename="sepa-qr-donacija.png" style="max-width: 145px; width: 100%; height: auto; border: 1px solid #E2E8F0; padding: 6px; background: #FFFFFF; display: inline-block;" />
                        </td>`
                      : ''
                  }
                </tr>
              </table>
              <div style="font-size: 11px; color: #64748B; text-align: center; margin-top: 6px;">
                ${isOpenAmount ? 'Skenirajte kod u svojoj bankovnoj aplikaciji i upišite željeni iznos donacije.' : 'Skenirajte kod u aplikaciji Vaše banke (iznos možete prilagoditi prije potvrde).'}
              </div>
            </td>
          </tr>
        </table>`
      : ''

  const paymentBoxHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 20px 0; background-color: #F8FAFC; border: 1px solid #E2E8F0; border-left: 4px solid #7C2D12;">
      <tr>
        <td style="padding: 18px 20px; font-family: Arial, Helvetica, sans-serif;">
          <div style="font-size: 13px; font-weight: bold; color: #7C2D12; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 10px;">
            Podaci za uplatu donacije
          </div>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size: 13.5px; color: #1F2937;">
            <tr>
              <td style="padding: 4px 0; color: #64748B; width: 155px;" valign="top">Primatelj:</td>
              <td style="padding: 4px 0; font-weight: bold;">${escapeHtml(settings.org_name)}, ${escapeHtml(settings.org_street)}, ${escapeHtml(settings.org_city)}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #64748B;" valign="top">IBAN račun:</td>
              <td style="padding: 4px 0; font-weight: bold; color: #1E3A5F; font-family: monospace; font-size: 14.5px;">${escapeHtml(settings.org_iban)}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #64748B;" valign="top">Model i poziv na br.:</td>
              <td style="padding: 4px 0; font-family: monospace;">${escapeHtml(settings.payment_model)} ${escapeHtml(ref)}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #64748B;" valign="top">Šifra namjene:</td>
              <td style="padding: 4px 0; font-family: monospace;">${escapeHtml(settings.payment_purpose || 'CHAR')} (dobrotvorna svrha)</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #64748B;" valign="top">Opis plaćanja:</td>
              <td style="padding: 4px 0;">${escapeHtml(settings.payment_description)}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #64748B;" valign="top">Iznos donacije:</td>
              <td style="padding: 4px 0; font-weight: bold; color: #15803D;">${escapeHtml(amountDisplay)}</td>
            </tr>
          </table>
          ${codesRowHtml}
        </td>
      </tr>
    </table>`

  return {
    paymentBoxHtml,
    signatureBlockHtml,
    barcodeBuffer,
    barcodeDataUrl,
    sepaQrBuffer,
    sepaQrDataUrl,
    logoAttachment,
    amountDisplay,
    ref,
    cleanPlainTextSignature,
  }
}

export async function composeEmailContent(
  lead: Partial<Lead>,
  settings: CampaignSettings,
  useCidForBarcode: boolean = false
): Promise<{
  html: string
  plainText: string
  barcodeBuffer: Buffer | null
  barcodeDataUrl: string
  sepaQrBuffer: Buffer | null
  sepaQrDataUrl: string
  logoAttachment: { filename: string; content: Buffer; cid: string; contentType: string } | null
  unsubscribeUrl: string | null
}> {
  const bodyText = (lead.email_body || '').replace(/📌\s*/g, '').trim()
  const preheader = extractPreheader(bodyText)

  let progressSummaryHtml = ''
  try {
    const pubStats = getDonationPublicStats()
    if (pubStats.totalDonatedEur > 0 && pubStats.targetEur > 0) {
      const pct = Math.min(100, Math.round((pubStats.totalDonatedEur / pubStats.targetEur) * 100))
      progressSummaryHtml = `<div style="margin-top: 8px; padding-top: 8px; border-top: 1px solid #FDE68A; font-size: 12.5px; color: #7C2D12;">
        Trenutni napredak akcije: <strong>${pubStats.totalDonatedEur.toFixed(0)} EUR</strong> prikupljeno od ciljanih <strong>${pubStats.targetEur.toFixed(0)} EUR</strong> (${pct}%).
      </div>`
    }
  } catch {}

  const campaignUrl = String(settings.campaign_url || 'https://www.rodoslovlje.hr').trim()
  const campaignLinkHtml = campaignUrl
    ? `<div style="margin-top: 8px; font-size: 12.5px;"><a href="${escapeHtml(campaignUrl.startsWith('http') ? campaignUrl : `https://${campaignUrl}`)}" target="_blank" rel="noopener noreferrer" style="color: #1F77C5; text-decoration: underline;">Više o radu Društva i projektima digitalizacije</a></div>`
    : ''

  const paragraphsHtml = bodyText
    .split(/\n\s*\n/)
    .map((p) => {
      const trimmed = p.trim()
      if (!trimmed) return ''
      const escaped = escapeHtml(trimmed)
      const withBold = escaped.replace(/\*\*(.*?)\*\*/g, '<strong style="color: #1E3A5F; font-weight: bold;">$1</strong>')
      const formatted = withBold.replace(/\n/g, '<br>')

      const isCallout =
        /^\*\*?svrha\s+donatorske\s+akcije/i.test(trimmed) ||
        (/skener/i.test(trimmed) && /digitalizacij/i.test(trimmed) && /prikupljamo/i.test(trimmed))

      if (isCallout) {
        const cleanContent = formatted.replace(/^<strong[^>]*>Svrha[^<]*<\/strong>(?:\s*<br>)?/i, '').trim()
        return `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 18px 0; background-color: #FEFCE8; border: 1px solid #FDE68A; border-left: 4px solid #D97706;">
      <tr>
        <td style="padding: 16px 18px; font-family: Arial, Helvetica, sans-serif;">
          <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 13px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.04em; color: #7C2D12; margin-bottom: 6px;">
            Svrha prikupljanja donacija
          </div>
          <div style="font-size: 14.5px; line-height: 1.6; color: #1F2937;">
            ${cleanContent}
          </div>
          ${progressSummaryHtml}
          ${campaignLinkHtml}
        </td>
      </tr>
    </table>`
      }

      return `<p style="margin: 0 0 14px 0; line-height: 1.65; color: #1F2937; font-size: 15px;">${formatted}</p>`
    })
    .filter(Boolean)
    .join('')

  const {
    paymentBoxHtml,
    signatureBlockHtml,
    barcodeBuffer,
    barcodeDataUrl,
    sepaQrBuffer,
    sepaQrDataUrl,
    logoAttachment,
    amountDisplay,
    ref,
    cleanPlainTextSignature,
  } = await buildUnifiedPaymentAndSignatureHtml(settings, lead, useCidForBarcode)

  const unsubscribeUrl = lead.email
    ? resolvePublicUnsubscribeUrl(settings.public_base_url, {
        e: lead.email,
        d: lead.domain_norm || lead.website,
        o: lead.oib,
        n: lead.name,
      })
    : null

  const senderEmail = (settings.sender_email || 'rodoslovlje@rodoslovlje.hr').trim()
  const unsubscribeHtml = unsubscribeUrl
    ? `Ako ubuduće ne želite primati obavijesti o donacijskim akcijama Društva, možete se odjaviti <a href="${escapeHtml(unsubscribeUrl)}" target="_blank" rel="noopener noreferrer" style="color: #1F77C5; text-decoration: underline;">ovdje jednim klikom</a>.`
    : `Ako ubuduće ne želite primati obavijesti o donacijskim akcijama Društva, dovoljno je odgovoriti na ovu poruku s naznakom „Odjava” na ${escapeHtml(senderEmail)}.`

  const html = `<!DOCTYPE html>
<html lang="hr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
</head>
<body style="margin: 0; padding: 24px 10px; background-color: #F8FAFC; color: #1F2937; font-family: Arial, Helvetica, sans-serif;">
  <div style="display: none; max-height: 0; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px; color: #F8FAFC; opacity: 0;">
    ${escapeHtml(preheader)}
  </div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #F8FAFC; width: 100%;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width: 100%; max-width: 600px; background-color: #FFFFFF; border: 1px solid #E2E8F0; border-collapse: collapse;">
          <tr>
            <td bgcolor="#1E3A5F" style="background-color: #1E3A5F; padding: 22px 32px; text-align: left;">
              <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 18px; font-weight: bold; color: #FFFFFF; letter-spacing: 0.04em; line-height: 1.3; margin: 0; text-transform: uppercase;">
                HRVATSKO RODOSLOVNO DRUŠTVO
              </div>
              <div style="font-family: Arial, Helvetica, sans-serif; font-size: 13px; color: #F8FAFC; font-weight: normal; letter-spacing: 0.02em; margin-top: 4px;">
                Pavao Ritter Vitezović
              </div>
            </td>
          </tr>
          <tr>
            <td height="4" bgcolor="#D97706" style="background-color: #D97706; height: 4px; font-size: 1px; line-height: 4px;">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding: 28px 32px; background-color: #FFFFFF;">
              ${paragraphsHtml}
              ${paymentBoxHtml}
              ${signatureBlockHtml}
              <div style="margin-top: 20px; padding-top: 12px; border-top: 1px solid #E2E8F0; font-size: 11px; line-height: 1.5; color: #64748B;">
                ${unsubscribeHtml}
              </div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`

  const plainText = `${bodyText}

--------------------------------------------------
PODACI ZA UPLATU DONACIJE:
Primatelj: ${settings.org_name}, ${settings.org_street}, ${settings.org_city}
IBAN: ${settings.org_iban}
Model i poziv na broj: ${settings.payment_model} ${ref}
Šifra namjene: ${settings.payment_purpose || 'CHAR'}
Opis plaćanja: ${settings.payment_description}
Iznos: ${amountDisplay}
--------------------------------------------------

${cleanPlainTextSignature}

---
${unsubscribeUrl ? `Odjava s budućih obavijesti: ${unsubscribeUrl}` : `Za odjavu s budućih obavijesti odgovorite s "Odjava" na ${senderEmail}.`}`

  return {
    html,
    plainText,
    barcodeBuffer,
    barcodeDataUrl,
    sepaQrBuffer,
    sepaQrDataUrl,
    logoAttachment,
    unsubscribeUrl,
  }
}

export function createSmtpTransporter(settings: CampaignSettings) {
  const host = (settings.smtp_host || '').trim()
  const port = parseInt(String(settings.smtp_port || '465'), 10)
  const isExplicitSecure = String(settings.smtp_secure) === 'true'
  const secure = port === 465 ? true : (port === 587 || port === 25 ? false : isExplicitSecure)
  const user = (settings.smtp_user || '').trim()
  let pass = settings.smtp_pass || ''
  if (host.includes('gmail') && pass.includes(' ')) {
    pass = pass.replace(/\s+/g, '')
  }

  if (!host || !user || !pass) {
    throw new Error('SMTP postavke nisu potpune. Unesite SMTP poslužitelj, korisničko ime i lozinku u Postavkama.')
  }

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 20000,
    greetingTimeout: 20000,
    socketTimeout: 20000,
    tls: {
      rejectUnauthorized: false
    }
  })
}

export function createPooledSmtpTransporter(settings: CampaignSettings) {
  const host = (settings.smtp_host || '').trim()
  const port = parseInt(String(settings.smtp_port || '465'), 10)
  const isExplicitSecure = String(settings.smtp_secure) === 'true'
  const secure = port === 465 ? true : (port === 587 || port === 25 ? false : isExplicitSecure)
  const user = (settings.smtp_user || '').trim()
  let pass = settings.smtp_pass || ''
  if (host.includes('gmail') && pass.includes(' ')) {
    pass = pass.replace(/\s+/g, '')
  }

  if (!host || !user || !pass) {
    throw new Error('SMTP postavke nisu potpune. Unesite SMTP poslužitelj, korisničko ime i lozinku u Postavkama.')
  }

  return nodemailer.createTransport({
    pool: true,
    maxConnections: 1,
    maxMessages: 100,
    host,
    port,
    secure,
    auth: { user, pass },
    connectionTimeout: 20000,
    greetingTimeout: 20000,
    socketTimeout: 20000,
    tls: {
      rejectUnauthorized: false
    }
  })
}

export async function verifySmtpConnection(settings: CampaignSettings): Promise<boolean> {
  const transporter = createSmtpTransporter(settings)
  await transporter.verify()
  return true
}

export async function verifyDonationMailConnection(
  settings: CampaignSettings,
  forceSmtp: boolean = false
): Promise<{ ok: true; channel: 'google_workspace_api' | 'smtp'; emailAddress?: string }> {
  const wsStatus = getGoogleWorkspaceEmailStatus()
  if (!forceSmtp && wsStatus.configured) {
    const res = await verifyGoogleWorkspaceMailConnection()
    return {
      ok: true,
      channel: 'google_workspace_api',
      emailAddress: res.emailAddress,
    }
  }
  await verifySmtpConnection(settings)
  return { ok: true, channel: 'smtp' }
}

export async function sendDonationEmail(
  lead: Partial<Lead>,
  settings: CampaignSettings,
  customRecipient: string | null = null,
  externalTransporter?: nodemailer.Transporter
): Promise<any> {
  const wsStatus = getGoogleWorkspaceEmailStatus()
  const recipient = (customRecipient || lead.email || '').trim()
  if (!recipient) {
    throw new Error('Primatelj nema unesenu e-mail adresu.')
  }
  assertEmailsAllowedToContact(recipient)
  if (!customRecipient) {
    const optCheck = isOptedOut({ email: recipient, website: lead.website, oib: lead.oib })
    if (optCheck.optedOut) {
      throw new Error(optCheck.reason || `Primatelj (${recipient}) je na listi odjava (Ne kontaktirati).`)
    }
  }

  const senderEmail = (
    (wsStatus.configured ? wsStatus.mailbox : '') ||
    settings.sender_email ||
    'rodoslovlje@rodoslovlje.hr'
  ).trim()
  const personalName = String(settings.sender_person_name || '').trim()
  const baseSenderName = (settings.sender_name || settings.org_name || 'Hrvatsko rodoslovno društvo').trim()
  const senderName = personalName ? `${personalName} — ${baseSenderName}` : baseSenderName

  const {
    html,
    plainText,
    barcodeBuffer,
    sepaQrBuffer,
    logoAttachment,
    unsubscribeUrl,
  } = await composeEmailContent(lead, settings, true)

  const attachments: any[] = []
  if (barcodeBuffer && String(settings.include_hub3_barcode ?? 'true') !== 'false') {
    attachments.push({
      filename: 'donacija-2d-barkod.png',
      content: barcodeBuffer,
      cid: 'hub3barcode@rodoslovlje.hr'
    })
  }

  if (sepaQrBuffer && String(settings.include_sepa_qr ?? 'true') !== 'false') {
    attachments.push({
      filename: 'donacija-sepa-qr.png',
      content: sepaQrBuffer,
      cid: 'sepaqr@rodoslovlje.hr'
    })
  }

  if (logoAttachment) {
    attachments.push(logoAttachment)
  }

  const contact = (lead.contact_person || '').trim().replace(/"/g, '')
  const company = (lead.name || '').trim().replace(/"/g, '')
  let formattedTo = recipient
  if (customRecipient) {
    formattedTo = recipient
  } else if (contact && company) {
    formattedTo = `"${contact} (${company})" <${recipient}>`
  } else if (contact) {
    formattedTo = `"${contact}" <${recipient}>`
  } else if (company) {
    formattedTo = `"${company}" <${recipient}>`
  }

  const listUnsubParts = [`<mailto:${senderEmail}?subject=Odjava%20s%20donacijske%20liste>`]
  const mailHeaders: Record<string, string> = {}
  if (unsubscribeUrl) {
    listUnsubParts.unshift(`<${unsubscribeUrl}>`)
    mailHeaders['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click'
  }
  mailHeaders['List-Unsubscribe'] = listUnsubParts.join(', ')

  const cleanSubject = (lead.email_subject || 'Podrška očuvanju hrvatske rodoslovne baštine').trim()

  // 1. Primarni kanal: Google Workspace Gmail API (DKIM potpis domene rodoslovlje.hr)
  if (wsStatus.configured && !externalTransporter) {
    return await sendViaGoogleWorkspaceApi(
      {
        from: `"${senderName.replace(/"/g, '')}" <${wsStatus.mailbox}>`,
        replyTo: senderEmail || wsStatus.mailbox,
        to: formattedTo,
        subject: cleanSubject,
        text: plainText,
        html,
        attachments,
        headers: mailHeaders,
      },
      {
        targetEmailOverride: wsStatus.mailbox,
        defaultDisplayName: senderName,
      }
    )
  }

  // 2. Rezervni kanal: SMTP poslužitelj kampanje
  const transporter = externalTransporter || createSmtpTransporter(settings)
  const info = await transporter.sendMail({
    from: `"${senderName.replace(/"/g, '')}" <${senderEmail}>`,
    replyTo: senderEmail,
    to: formattedTo,
    subject: cleanSubject,
    text: plainText,
    html,
    attachments,
    headers: mailHeaders,
  })

  return info
}
