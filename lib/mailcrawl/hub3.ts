import bwipjs from 'bwip-js'
import type { CampaignSettings, Lead } from './types'

/**
 * Generates the official Croatian HUB-3A payload string (HRVHUB30 specification).
 * When settings.hub3_open_amount !== 'false', leaves amount open (000000000000000) so the donor chooses any amount.
 */
export function buildHub3Payload(settings: CampaignSettings, lead: Partial<Lead> = {}): string {
  const isOpenAmount = String(settings.hub3_open_amount ?? 'true') !== 'false'
  let amountFormatted = '000000000000000'
  if (!isOpenAmount) {
    let rawAmount = parseFloat(String(settings.suggested_amount_eur || '50').replace(',', '.'))
    if (isNaN(rawAmount) || rawAmount <= 0) {
      rawAmount = 50
    }
    const amountCents = Math.round(rawAmount * 100)
    amountFormatted = String(amountCents).padStart(15, '0')
  }

  // Payer info (optional in HUB3A, populated from lead if available, truncated to spec max lengths)
  const payerName = (lead.name || '').trim().slice(0, 30)
  const payerAddress = (lead.address || '').trim().slice(0, 27)
  const payerCity = (lead.city || '').trim().slice(0, 27)

  // Recipient info (Rodoslovno društvo)
  const recipientName = (settings.org_name || 'Hrvatsko rodoslovno društvo').trim().slice(0, 25)
  const recipientStreet = (settings.org_street || '').trim().slice(0, 25)
  const recipientCity = (settings.org_city || '10000 Zagreb').trim().slice(0, 27)

  const iban = (settings.org_iban || 'HR0000000000000000000').replace(/\s+/g, '').toUpperCase().slice(0, 21)
  const model = (settings.payment_model || 'HR00').replace(/\s+/g, '').toUpperCase().slice(0, 4)

  let ref = (settings.payment_reference || '').trim()
  if (lead.oib && ref.includes('{OIB}')) {
    ref = ref.replace('{OIB}', lead.oib)
  } else if (ref.includes('{OIB}')) {
    ref = ref.replace('{OIB}', new Date().getFullYear().toString())
  }
  ref = ref.slice(0, 22)

  const purpose = (settings.payment_purpose || 'CHAR').trim().toUpperCase().slice(0, 4)
  const description = (settings.payment_description || 'Donacija za digitalizaciju rodoslovlja').trim().slice(0, 35)

  const lines = [
    'HRVHUB30',
    'EUR',
    amountFormatted,
    payerName,
    payerAddress,
    payerCity,
    recipientName,
    recipientStreet,
    recipientCity,
    iban,
    model,
    ref,
    purpose,
    description
  ]

  return lines.join('\n')
}

/**
 * Generates a PDF417 2D barcode PNG Buffer according to HUB-3A standard.
 */
export async function generateHub3BarcodeBuffer(settings: CampaignSettings, lead: Partial<Lead> = {}): Promise<{ pngBuffer: Buffer; payload: string }> {
  const payload = buildHub3Payload(settings, lead)
  const pngBuffer = await (bwipjs.toBuffer({
    bcid: 'pdf417',
    text: payload,
    scale: 2,
    rowmult: 4,
    height: 18,
    columns: 9,
    paddingwidth: 6,
    paddingheight: 6,
    backgroundcolor: 'FFFFFF'
  } as any) as unknown as Promise<Buffer>)

  return { pngBuffer, payload }
}

/**
 * Generates a standard EPC069-12 v002 SEPA QR code PNG Buffer for European / Revolut / diaspora mobile banking apps.
 */
export async function generateSepaQrBuffer(settings: CampaignSettings): Promise<{ pngBuffer: Buffer; payload: string }> {
  const iban = (settings.org_iban || 'HR6523600001102892498').replace(/\s+/g, '').toUpperCase().slice(0, 21)
  const recipient = 'Hrvatsko rodoslovno drustvo Pavao Ritter Vitezovic'.slice(0, 70)
  const purpose = (settings.payment_purpose || 'CHAR').trim().toUpperCase().slice(0, 4)
  const description = (settings.payment_description || 'Donacija za digitalizaciju rodoslovlja').trim().slice(0, 140)
  const isOpenAmount = String(settings.hub3_open_amount ?? 'true') !== 'false'

  let amountField = ''
  if (!isOpenAmount) {
    const rawAmount = parseFloat(String(settings.suggested_amount_eur || '50').replace(',', '.'))
    if (Number.isFinite(rawAmount) && rawAmount > 0) {
      amountField = `EUR${rawAmount.toFixed(2)}`
    }
  }

  const payload = [
    'BCD',
    '002',
    '1',
    'SCT',
    '',
    recipient,
    iban,
    amountField,
    purpose,
    '',
    description,
  ].join('\n')

  const pngBuffer = await (bwipjs.toBuffer({
    bcid: 'qrcode',
    text: payload,
    eclevel: 'M',
    scale: 4,
    paddingwidth: 4,
    paddingheight: 4,
    backgroundcolor: 'FFFFFF',
  } as any) as unknown as Promise<Buffer>)

  return { pngBuffer, payload }
}
