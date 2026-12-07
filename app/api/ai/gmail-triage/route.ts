import { NextRequest, NextResponse } from 'next/server'
import fs from 'fs'
import DatabaseConstructor from 'better-sqlite3'
import { requireModuleAccess } from '@/lib/module-auth-server'
import { getAppDb } from '@/lib/database'
import { getMailcrawlDbPath } from '@/lib/db-path'
import { getAiCache, setAiCache, callGeminiJson } from '@/lib/ai-assistant-server'
import { getGeminiQuotaGuard } from '@/lib/mailcrawl/usage'

const Database = (DatabaseConstructor as any).default || DatabaseConstructor

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export type GmailTriageCategory =
  | 'new_research_inquiry'
  | 'existing_inquiry'
  | 'membership_payment'
  | 'donation_reply'
  | 'general_correspondence'
  | 'system_newsletter'

export interface GmailTriageResult {
  messageId: string
  category: GmailTriageCategory
  categoryLabel: string
  confidence: number
  requesterName: string
  requesterEmail: string
  surnames: string[]
  places: string[]
  timePeriod: string
  suggestedSubject: string
  shortSummary: string
  suggestedResearchers: Array<{ id: number; name: string; matchedKeywords: string[] }>
  existingInquiryId?: number | null
  fromCache?: boolean
  deterministic?: boolean
}

const CATEGORY_LABELS: Record<GmailTriageCategory, string> = {
  new_research_inquiry: 'Novi rodoslovni upit',
  existing_inquiry: 'Postojeći predmet',
  membership_payment: 'Članarina / uplata',
  donation_reply: 'Kampanja donacija',
  general_correspondence: 'Opća pošta',
  system_newsletter: 'Sustav / newsletter',
}

function extractEmailAndName(fromRaw: string): { name: string; email: string } {
  const raw = String(fromRaw || '').trim()
  const match = raw.match(/^(.*?)\s*<([^<>@\s]+@[^<>@\s]+)>$/)
  if (match) {
    return {
      name: match[1].replace(/^["']|["']$/g, '').trim() || match[2].trim(),
      email: match[2].trim().toLowerCase(),
    }
  }
  const emailOnly = raw.match(/([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/)
  return {
    name: raw.replace(/<[^>]+>/g, '').trim() || (emailOnly ? emailOnly[1] : 'Nepoznat pošiljatelj'),
    email: emailOnly ? emailOnly[1].toLowerCase() : '',
  }
}

function normalizeText(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim()
}

function matchResearchers(
  keywords: string[],
  researchers: Array<{ id: number; name: string; areasNorm: string; areasRaw: string }>
): Array<{ id: number; name: string; matchedKeywords: string[] }> {
  const cleanKw = keywords
    .map((k) => String(k || '').trim())
    .filter((k) => k.length >= 3)
  if (cleanKw.length === 0) return []

  const scored: Array<{ id: number; name: string; matchedKeywords: string[]; score: number }> = []
  for (const r of researchers) {
    if (!r.areasNorm) continue
    const matched: string[] = []
    for (const kw of cleanKw) {
      const kwNorm = normalizeText(kw)
      if (kwNorm.length >= 3 && r.areasNorm.includes(kwNorm)) {
        matched.push(kw)
      }
    }
    if (matched.length > 0) {
      scored.push({
        id: r.id,
        name: r.name,
        matchedKeywords: Array.from(new Set(matched)),
        score: matched.length,
      })
    }
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)
    .map(({ id, name, matchedKeywords }) => ({ id, name, matchedKeywords }))
}

function deterministicFallbackClassify(msg: any): {
  category: GmailTriageCategory
  surnames: string[]
  places: string[]
  timePeriod: string
  suggestedSubject: string
  shortSummary: string
  confidence: number
} {
  const text = `${msg.subject || ''} ${msg.snippet || ''} ${msg.bodyText || ''}`.toLowerCase()
  const { email } = extractEmailAndName(msg.from)

  if (
    email.includes('mailer-daemon') ||
    email.includes('postmaster') ||
    email.includes('noreply') ||
    email.includes('no-reply') ||
    /delivery status notification|undelivered|newsletter|unsubscribe|odjava s liste/i.test(text)
  ) {
    return {
      category: 'system_newsletter',
      surnames: [],
      places: [],
      timePeriod: '',
      suggestedSubject: String(msg.subject || 'Sistemska obavijest'),
      shortSummary: 'Automatska sistemska poruka ili obavijest.',
      confidence: 0.9,
    }
  }

  if (
    /članarin|clanarin|uplatnic|uplat|račun|racun|potvrda o plać|potvrda o plac|iban|članstv|clanstv/.test(
      text
    ) &&
    !/rodoslov|predak|predci|župa|matic|obiteljsko stablo/.test(text)
  ) {
    return {
      category: 'membership_payment',
      surnames: [],
      places: [],
      timePeriod: '',
      suggestedSubject: String(msg.subject || 'Upit oko članarine / uplate'),
      shortSummary: 'Poruka se odnosi na članarinu, uplatu ili članski status.',
      confidence: 0.72,
    }
  }

  if (/donacij|sponzor|podršk|podrsk|skener|digitalizacij|porezn/.test(text)) {
    return {
      category: 'donation_reply',
      surnames: [],
      places: [],
      timePeriod: '',
      suggestedSubject: String(msg.subject || 'Odgovor u vezi donacije'),
      shortSummary: 'Poruka spominje donaciju ili suradnju na kampanji.',
      confidence: 0.7,
    }
  }

  if (
    /rodoslov|stablo|predak|predci|porijekl|podrijetl|prezime|matičn|maticn|žup|zup|kršten|krsten|vjenčan|vjencan|umrl|istraž|istraz|genealog|ancestor|family tree/.test(
      text
    )
  ) {
    return {
      category: 'new_research_inquiry',
      surnames: [],
      places: [],
      timePeriod: '',
      suggestedSubject: String(msg.subject || 'Rodoslovni upit'),
      shortSummary: String(msg.snippet || '').slice(0, 180) || 'Rodoslovni upit pošiljatelja.',
      confidence: 0.76,
    }
  }

  return {
    category: 'general_correspondence',
    surnames: [],
    places: [],
    timePeriod: '',
    suggestedSubject: String(msg.subject || 'Opća korespondencija'),
    shortSummary: String(msg.snippet || '').slice(0, 160),
    confidence: 0.6,
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = requireModuleAccess(request, 'gmail')
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status })
    }

    const body = await request.json().catch(() => ({}))
    const messages = Array.isArray(body?.messages) ? body.messages.slice(0, 25) : []
    const forceRefresh = Boolean(body?.forceRefresh)

    if (messages.length === 0) {
      return NextResponse.json({
        results: {},
        usedAiCalls: 0,
        cachedCount: 0,
        deterministicCount: 0,
        quota: getGeminiQuotaGuard('operational'),
      })
    }

    const db = getAppDb()

    // Učitaj aktivne istraživače s područjima istraživanja za automatsko preporučivanje
    const memberRows = db
      .prepare(
        `SELECT id, name, researchAreas, deceased, expelled
         FROM members
         WHERE COALESCE(deceased, 0) = 0 AND COALESCE(expelled, 0) = 0`
      )
      .all() as any[]
    const researchers = memberRows
      .filter((m) => {
        const raw = String(m.researchAreas || '').trim()
        return raw && raw !== '[]' && raw !== '""'
      })
      .map((m) => ({
        id: Number(m.id),
        name: String(m.name || ''),
        areasRaw: String(m.researchAreas || ''),
        areasNorm: normalizeText(String(m.researchAreas || '')),
      }))

    // Učitaj postojeće upite po gmail_message_id / gmail_thread_id (0 kredita)
    const inqRows = db
      .prepare('SELECT id, gmail_message_id, gmail_thread_id, subject FROM research_inquiries')
      .all() as Array<{ id: number; gmail_message_id?: string; gmail_thread_id?: string; subject?: string }>
    const inqByMsgId = new Map<string, number>()
    const inqByThreadId = new Map<string, number>()
    for (const r of inqRows) {
      if (r.gmail_message_id) inqByMsgId.set(String(r.gmail_message_id).trim(), Number(r.id))
      if (r.gmail_thread_id) inqByThreadId.set(String(r.gmail_thread_id).trim(), Number(r.id))
    }

    // Učitaj poznate kontakte iz sent_registry donacija (0 kredita)
    const sentDonationEmails = new Set<string>()
    const mcPath = getMailcrawlDbPath()
    if (fs.existsSync(mcPath)) {
      let mcDb: any = null
      try {
        mcDb = new Database(mcPath, { readonly: true })
        const srRows = mcDb
          .prepare('SELECT email_norm, recipient_email FROM sent_registry')
          .all() as Array<{ email_norm?: string; recipient_email?: string }>
        for (const sr of srRows) {
          if (sr.email_norm) sentDonationEmails.add(String(sr.email_norm).trim().toLowerCase())
          if (sr.recipient_email) sentDonationEmails.add(String(sr.recipient_email).trim().toLowerCase())
        }
      } catch {}
      finally {
        try { mcDb?.close() } catch {}
      }
    }

    const results: Record<string, GmailTriageResult> = {}
    const unknownBatch: any[] = []
    let cachedCount = 0
    let deterministicCount = 0
    let usedAiCalls = 0

    for (const msg of messages) {
      const msgId = String(msg?.id || '').trim()
      if (!msgId) continue

      const threadId = String(msg?.threadId || '').trim()
      const { name: senderName, email: senderEmail } = extractEmailAndName(msg?.from)

      // 1. Provjera postojećeg istraživačkog predmeta (0 kredita)
      const existingInqId = inqByMsgId.get(msgId) || (threadId ? inqByThreadId.get(threadId) : undefined)
      if (existingInqId) {
        results[msgId] = {
          messageId: msgId,
          category: 'existing_inquiry',
          categoryLabel: CATEGORY_LABELS.existing_inquiry,
          confidence: 1,
          requesterName: senderName,
          requesterEmail: senderEmail,
          surnames: [],
          places: [],
          timePeriod: '',
          suggestedSubject: String(msg?.subject || ''),
          shortSummary: `Poruka je već povezana s predmetom #${existingInqId}.`,
          suggestedResearchers: [],
          existingInquiryId: existingInqId,
          deterministic: true,
        }
        deterministicCount++
        continue
      }

      // 2. Provjera AI cachea (0 kredita)
      const cacheKey = `gmail_triage:${msgId}`
      if (!forceRefresh) {
        const cached = getAiCache<GmailTriageResult>(cacheKey)
        if (cached?.payload) {
          results[msgId] = {
            ...cached.payload,
            fromCache: true,
          }
          cachedCount++
          continue
        }
      }

      // 3. Poznati primatelj iz kampanje donacija ili očiti bounce/noreply (0 kredita)
      if (senderEmail && sentDonationEmails.has(senderEmail)) {
        const item: GmailTriageResult = {
          messageId: msgId,
          category: 'donation_reply',
          categoryLabel: CATEGORY_LABELS.donation_reply,
          confidence: 0.96,
          requesterName: senderName,
          requesterEmail: senderEmail,
          surnames: [],
          places: [],
          timePeriod: '',
          suggestedSubject: String(msg?.subject || ''),
          shortSummary: 'Odgovor adrese kontaktirane u kampanji donacija.',
          suggestedResearchers: [],
          deterministic: true,
        }
        results[msgId] = item
        setAiCache(cacheKey, 'gmail_triage', item, 'deterministic')
        deterministicCount++
        continue
      }

      if (
        senderEmail.includes('mailer-daemon') ||
        senderEmail.includes('postmaster') ||
        /delivery status notification|undelivered mail/i.test(`${msg?.subject || ''} ${msg?.snippet || ''}`)
      ) {
        const item: GmailTriageResult = {
          messageId: msgId,
          category: 'system_newsletter',
          categoryLabel: CATEGORY_LABELS.system_newsletter,
          confidence: 0.98,
          requesterName: senderName,
          requesterEmail: senderEmail,
          surnames: [],
          places: [],
          timePeriod: '',
          suggestedSubject: String(msg?.subject || ''),
          shortSummary: 'Sistemska ili bounce obavijest poslužitelja.',
          suggestedResearchers: [],
          deterministic: true,
        }
        results[msgId] = item
        setAiCache(cacheKey, 'gmail_triage', item, 'deterministic')
        deterministicCount++
        continue
      }

      unknownBatch.push({
        id: msgId,
        from: String(msg?.from || ''),
        senderName,
        senderEmail,
        subject: String(msg?.subject || '').slice(0, 180),
        snippet: String(msg?.snippet || '').slice(0, 420),
        bodyPreview: String(msg?.bodyText || '').slice(0, 600),
      })
    }

    // 4. Skupna AI klasifikacija po max 10 nepoznatih poruka u 1 Gemini pozivu
    const CHUNK_SIZE = 10
    for (let i = 0; i < unknownBatch.length; i += CHUNK_SIZE) {
      const chunk = unknownBatch.slice(i, i + CHUNK_SIZE)
      const prompt = `Ti si tajnički pomoćnik Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”.
Klasificiraj svaku pristiglu e-mail poruku u točno jednu kategoriju i za rodoslovne upite izvuci prezimena i mjesta isključivo iz teksta poruke (bez nagađanja).

DOPUŠTENE KATEGORIJE:
- "new_research_inquiry": građanin ili član traži istraživanje podrijetla, obiteljskog stabla, predaka, matičnih knjiga ili župa
- "membership_payment": pitanja oko učlanjenja, plaćanja članarine, uplatnice, računa ili statusa člana
- "donation_reply": odgovor ili upit o donaciji, sponzorstvu, potvrdi donacije
- "general_correspondence": opći dogovori, predavanja, pozivi, suradnja s ustanovama
- "system_newsletter": automatske obavijesti, potvrde servisa, newsletteri

Vrati JSON objekt oblika:
{
  "items": [
    {
      "id": "string",
      "category": "new_research_inquiry | membership_payment | donation_reply | general_correspondence | system_newsletter",
      "confidence": 0.9,
      "surnames": ["Prezime"],
      "places": ["Mjesto"],
      "timePeriod": "npr. 19. stoljeće ili prazno",
      "suggestedSubject": "Kratki naslov predmeta na hrvatskom",
      "shortSummary": "1 kratka rečenica što pošiljatelj traži"
    }
  ]
}

PORUKE:
${JSON.stringify(
  chunk.map((c) => ({
    id: c.id,
    from: c.from,
    subject: c.subject,
    text: c.bodyPreview || c.snippet,
  })),
  null,
  2
)}`

      const aiRes = await callGeminiJson<{ items?: any[] }>({
        operation: 'gmail_triage_batch',
        prompt,
        priority: 'operational',
        temperature: 0.15,
      })

      const aiItemsMap = new Map<string, any>()
      if (aiRes.ok && Array.isArray(aiRes.data?.items)) {
        usedAiCalls++
        for (const item of aiRes.data.items) {
          if (item?.id) aiItemsMap.set(String(item.id), item)
        }
      }

      for (const c of chunk) {
        const aiItem = aiItemsMap.get(c.id)
        const fb = aiItem ? null : deterministicFallbackClassify(c)
        const rawCat = String(aiItem?.category || fb?.category || 'general_correspondence')
        const category: GmailTriageCategory =
          rawCat in CATEGORY_LABELS
            ? (rawCat as GmailTriageCategory)
            : 'general_correspondence'

        const surnames = Array.isArray(aiItem?.surnames)
          ? aiItem.surnames.map((x: any) => String(x).trim()).filter(Boolean).slice(0, 6)
          : fb?.surnames || []
        const places = Array.isArray(aiItem?.places)
          ? aiItem.places.map((x: any) => String(x).trim()).filter(Boolean).slice(0, 6)
          : fb?.places || []

        const suggestedResearchers =
          category === 'new_research_inquiry'
            ? matchResearchers([...surnames, ...places], researchers)
            : []

        const resultItem: GmailTriageResult = {
          messageId: c.id,
          category,
          categoryLabel: CATEGORY_LABELS[category],
          confidence: Number(aiItem?.confidence ?? fb?.confidence ?? 0.7),
          requesterName: c.senderName,
          requesterEmail: c.senderEmail,
          surnames,
          places,
          timePeriod: String(aiItem?.timePeriod || fb?.timePeriod || ''),
          suggestedSubject: String(aiItem?.suggestedSubject || fb?.suggestedSubject || c.subject || 'Rodoslovni upit'),
          shortSummary: String(aiItem?.shortSummary || fb?.shortSummary || c.snippet || ''),
          suggestedResearchers,
          fromCache: false,
          deterministic: !aiItem,
        }
        results[c.id] = resultItem
        setAiCache(
          `gmail_triage:${c.id}`,
          'gmail_triage',
          resultItem,
          aiItem && aiRes.ok ? aiRes.model : 'fallback'
        )
      }
    }

    return NextResponse.json({
      results,
      usedAiCalls,
      cachedCount,
      deterministicCount,
      quota: getGeminiQuotaGuard('operational'),
    })
  } catch (err: any) {
    console.error('[Gmail AI Triage API] Error:', err)
    return NextResponse.json(
      { error: err?.message || 'Greška pri AI trijaži Gmail sandučića.' },
      { status: 500 }
    )
  }
}
