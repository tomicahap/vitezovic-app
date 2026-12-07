import 'server-only'
import { formatDateDMY } from '@/lib/utils'
import type { CampaignSettings, Lead, SentRegistryItem } from './types'
import { recordApiUsage } from './usage'
import {
  enqueueGeminiRequest,
  getGeminiRateLimiter,
  type GeminiQueueStatusEvent,
} from './gemini-rate-limiter'
import {
  capitalizeRespectfulPronouns,
  normalizeOrganizationName,
  buildGreeting,
  stripDuplicateGreetingAndSignoff,
} from './text-helpers'
import {
  buildGroundedLeadFacts,
  validateAiDraft,
} from './ai-guardrails'

export interface GeminiCallOptions {
  signal?: AbortSignal
  onRateLimitStatus?: (event: GeminiQueueStatusEvent) => void
}

export { capitalizeRespectfulPronouns, normalizeOrganizationName, buildGreeting } from './text-helpers'

function extractJsonObjectFromText(raw: string): any | null {
  const cleaned = String(raw || '')
    .replace(/```json|```/gi, '')
    .trim()
  if (!cleaned) return null
  try {
    return JSON.parse(cleaned)
  } catch {
    const firstBrace = cleaned.indexOf('{')
    const lastBrace = cleaned.lastIndexOf('}')
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

function resolveCampaignGoalParagraph(settings?: Partial<CampaignSettings>): string {
  const goal = String(settings?.campaign_goal || '').trim()
  const baseGoal =
    goal ||
    'Prikupljamo sredstva za nabavu profesionalnih skenera i računala kako bismo digitalizirali istražena rodoslovlja, stare matične knjige i obiteljsku baštinu te ih trajno sačuvali od zaborava za buduće generacije.'

  const impact = String(settings?.campaign_unit_impact || '').trim()
  const targetRaw = parseFloat(String(settings?.campaign_target_eur || '5000').replace(',', '.'))
  const targetStr = Number.isFinite(targetRaw) && targetRaw > 0 ? `${Math.round(targetRaw).toLocaleString('hr-HR')} EUR` : ''

  const parts = [`**Svrha donatorske akcije:**\n${baseGoal}`]
  if (impact) {
    parts.push(impact)
  } else if (targetStr) {
    parts.push(`Ukupni cilj ove akcije je prikupiti ${targetStr} za trajno očuvanje hrvatske pisane baštine.`)
  }
  return parts.join(' ')
}

export function buildClosingDonationSection(settings?: Partial<CampaignSettings>): string {
  const paragraphs: string[] = []

  paragraphs.push(resolveCampaignGoalParagraph(settings))

  const includeTaxNote = String(settings?.include_tax_deduction_note ?? 'true') !== 'false'
  const includeAckOffer = String(settings?.include_public_ack_offer ?? 'true') !== 'false'

  const supportLines: string[] = [
    'Svaka Vaša podrška, neovisno o iznosu, izravno pomaže spašavanju ove vrijedne građe.',
  ]

  if (includeTaxNote) {
    supportLines.push(
      'Napominjemo da su donacije neprofitnim udrugama u kulturne svrhe prema Zakonu o porezu na dobit porezno priznati rashod (do 2% godišnjeg prihoda), a za potrebe Vašeg knjigovodstva na zahtjev odmah izdajemo službenu potvrdu o donaciji.'
    )
  }

  if (includeAckOffer) {
    supportLines.push(
      'Uz Vašu suglasnost, rado ćemo istaknuti naziv Vaše organizacije na popisu podupiratelja na stranicama Društva.'
    )
  }

  supportLines.push(
    'Ako prepoznajete važnost ovog cilja, srdačno Vas molimo da nas podržite uplatom prema podacima u nastavku ili skeniranjem 2D barkoda na dnu poruke.'
  )

  paragraphs.push(supportLines.join(' '))
  return paragraphs.join('\n\n')
}

export function buildSmartFallbackEmail(lead: Partial<Lead>, settings?: CampaignSettings): {
  subject: string
  body: string
  personalization_note: string
} {
  const greeting = buildGreeting(lead)
  const facts = buildGroundedLeadFacts(lead)
  const cleanName = facts.cleanName
  const activityText = facts.hasVerifiedActivity ? facts.verifiedActivity.toLowerCase() : ''
  const hasRealName = cleanName && cleanName !== 'Vaša organizacija'

  let personalBridge = ''
  let note = ''

  if (facts.hasVerifiedActivity && /it|softver|programir|računal|web|digital|tehnolog|aplikacij/.test(activityText)) {
    personalBridge = `U području digitalnih rješenja i tehnologije kojom se bavi ${cleanName} dobro je poznato koliko je važno trajno zaštititi podatke od gubitka. Upravo je suvremena digitalizacija alat kojim danas možemo spasiti najvrjednije iz hrvatske pisane baštine od propadanja.`
    note = 'Povezano s provjerenom IT/digitalnom djelatnošću — bez navođenja lokacije.'
  } else if (facts.hasVerifiedActivity && /stolar|drvo|namještaj|gradnj|građevin|arhitekt|projektir|instalacij|metal|proizvodnj|inženjer/.test(activityText)) {
    personalBridge = `Svaki ozbiljan rad usmjeren na stvaranje trajnih vrijednosti, kakav njeguje ${cleanName}, počiva na čvrstim temeljima i odgovornosti prema onome što ostavljamo iza nas. Na isti način u Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović” brinemo o temeljima našeg identiteta — starim matičnim knjigama i obiteljskim zapisima.`
    note = 'Povezano s provjerenom proizvodnom/graditeljskom djelatnošću — bez navođenja lokacije.'
  } else if (facts.hasVerifiedActivity && /vino|vinarij|opg|poljoprivred|hrana|ugostitelj|restoran|hotel|turiz/.test(activityText)) {
    personalBridge = `U djelatnostima koje njeguju domaću kvalitetu i gostoljubivost, poput ${cleanName}, posebno se cijene obiteljske vrijednosti i zavičajna tradicija. Upravo je očuvanje obiteljskih priča i povijesnih korijena središnja zadaća našeg Društva.`
    note = 'Povezano s provjerenom djelatnošću u području hrane, ugostiteljstva ili turizma — bez navođenja lokacije.'
  } else if (facts.hasVerifiedActivity && /odvjetni|knjigovod|računovod|savjetovanj|financij|nekretnin|revizij/.test(activityText)) {
    personalBridge = `Poslovanje ${hasRealName ? `društva ${cleanName}` : 'Vašeg ureda'} oslanja se na pouzdanost, urednost dokumentacije i povjerenje ljudi. S jednakom pažnjom i odgovornošću u Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović” čuvamo i obrađujemo dokumente koji svjedoče o stoljećima života hrvatskih obitelji.`
    note = 'Povezano s provjerenom savjetodavnom/financijskom djelatnošću — bez navođenja lokacije.'
  } else if (lead.entity_type === 'udruga' || (facts.hasVerifiedActivity && /udruga|kultur|umjetn|baštin|obrazov|sport|društvo/.test(activityText))) {
    personalBridge = `Kao organizacija koja kroz ${cleanName} doprinosi svojoj zajednici, zasigurno prepoznajete koliko je važno čuvati društvene i kulturne vrijednosti za buduće naraštaje. Dijelimo istu brigu za javno dobro — sačuvati pouzdan trag o tome tko smo i odakle dolazimo.`
    note = 'Povezano s društvenim i kulturnim djelovanjem — bez navođenja lokacije.'
  } else if (lead.entity_type === 'obrt') {
    personalBridge = `Svaki obrt poput Vašeg (${cleanName}) nosi osobni trud, odgovornost i posvećenost kvalitetnom radu. U Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović” vjerujemo da jednaku pažnju zaslužuje i očuvanje obiteljske povijesti te truda prošlih naraštaja.`
    note = 'Prilagođeno za obrt na temelju naziva — bez navođenja lokacije.'
  } else {
    personalBridge = hasRealName
      ? `Obraćamo Vam se u ime Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović” s iskrenim poštovanjem prema radu ${cleanName}. Vjerujemo da odgovorni poduzetnici prepoznaju vrijednost očuvanja pisane baštine i obiteljske povijesti za buduće generacije.`
      : `Obraćamo Vam se u ime Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović” s iskrenim poštovanjem prema Vašem radu i doprinosu zajednici. Vjerujemo da odgovorni poduzetnici prepoznaju vrijednost očuvanja pisane baštine i obiteljske povijesti za buduće generacije.`
    note = `Opći provjereni predložak${hasRealName ? ` za ${cleanName}` : ''} — bez navođenja lokacije.`
  }

  const shortName = hasRealName && cleanName.length <= 36 ? cleanName : ''
  const subject = shortName
    ? `Podrška digitalizaciji rodoslovlja (${shortName})`
    : 'Podrška očuvanju hrvatskih rodoslovlja i matičnih knjiga'

  const closingSection = buildClosingDonationSection(settings)

  const body = `${greeting}

${personalBridge}

Naše društvo sustavno istražuje i obrađuje hrvatska rodoslovlja, stare matične knjige i obiteljske arhive kako bi ostali sačuvani za buduće istraživače i građane. Zbog starosti i osjetljivosti izvornika, postojeća oprema više ne može pratiti opseg građe koju je potrebno hitno digitalizirati.

${closingSection}`

  return {
    subject: capitalizeRespectfulPronouns(normalizeOrganizationName(subject)),
    body: capitalizeRespectfulPronouns(normalizeOrganizationName(body)),
    personalization_note: `${note} (Predložak bez AI poziva)`
  }
}

function formatFollowUpDateDMY(item: Partial<SentRegistryItem>): string {
  const raw = item.last_sent_at_iso || item.sent_at_iso || item.sent_at || ''
  if (!raw) return ''
  const d = formatDateDMY(raw)
  return d && d !== '—' ? d : ''
}

function resolveFollowUpProgressSentence(
  settings: Partial<CampaignSettings>,
  stats?: { totalDonatedEur?: number; targetEur?: number }
): { sentence: string; groundingNumbers: string } {
  const donated = Number(stats?.totalDonatedEur || 0)
  const target = Number(
    stats?.targetEur ||
      parseFloat(String(settings.campaign_target_eur || '5000').replace(',', '.')) ||
      5000
  )
  const groundingParts: string[] = []
  if (donated > 0) groundingParts.push(`${donated.toFixed(0)}`)
  if (target > 0) groundingParts.push(`${target.toFixed(0)}`)
  if (donated > 0 && target > 0) {
    const pct = Math.min(100, Math.round((donated / target) * 100))
    groundingParts.push(`${pct}`)
    return {
      sentence: ` U dosadašnjoj akciji prikupili smo ${donated.toFixed(0)} EUR od potrebnih ${target.toFixed(0)} EUR (${pct}% cilja).`,
      groundingNumbers: groundingParts.join(' '),
    }
  }
  return { sentence: '', groundingNumbers: groundingParts.join(' ') }
}

function stripCompanyFromFollowUpSubject(rawSubject: string, rawCompany: string, cleanCompany: string): string {
  let s = (rawSubject || '')
    .replace(/^(\[Podsjetnik\]|Kratki podsjetnik:|Posljednje kratko javljanje[^:—]*[:—])\s*/gi, '')
    .trim()
  if (!s) return 'Podrška očuvanju hrvatskih matičnih knjiga'
  const variants = [rawCompany, cleanCompany]
    .map((v) => String(v || '').trim())
    .filter((v) => v.length >= 3)
  const lowerS = s.toLowerCase()
  for (const v of variants) {
    if (lowerS.includes(v.toLowerCase())) {
      return 'Podrška očuvanju hrvatskih matičnih knjiga'
    }
  }
  return s
}

function containsCompanyReference(subject: string, body: string, rawCompany: string, cleanCompany: string): boolean {
  const combined = `${subject}\n${body}`.toLowerCase()
  const candidates = [rawCompany, cleanCompany]
    .map((v) => String(v || '').trim())
    .filter((v) => v.length >= 4 && v.toLowerCase() !== 'vaša organizacija')
  for (const c of candidates) {
    if (combined.includes(c.toLowerCase())) return true
  }
  return false
}

export function buildSmartFollowUpEmail(
  item: Partial<SentRegistryItem>,
  settings: CampaignSettings,
  stats?: { totalDonatedEur?: number; targetEur?: number },
  lead?: Partial<Lead> | null,
  stageOverride?: number
): {
  subject: string
  body: string
  personalization_note: string
} {
  const greeting = buildGreeting({ contact_person: item.contact_person || lead?.contact_person })
  const rawCompany = (item.company_name || lead?.name || '').trim()
  const facts = buildGroundedLeadFacts({
    name: rawCompany,
    entity_type: lead?.entity_type,
    activity_category: lead?.activity_category,
    activity_summary: lead?.activity_summary,
    raw_scraped_text: lead?.raw_scraped_text,
  })
  const cleanCompany = facts.cleanName && facts.cleanName !== 'Vaša organizacija' ? facts.cleanName : ''

  const maxResends = Math.max(1, parseInt(String(settings.resend_max_count || '2'), 10) || 2)
  const sendCount = Math.max(1, Number(item.send_count || 1))
  const stage = stageOverride || Math.min(maxResends, sendCount)
  const isFinalStage = stage >= maxResends && maxResends >= 2

  const sentDateDMY = formatFollowUpDateDMY(item)
  const datePhrase = sentDateDMY ? ` od ${sentDateDMY}` : ''

  const safeBaseSubject = stripCompanyFromFollowUpSubject(item.subject || '', rawCompany, cleanCompany)

  const goalText =
    String(settings.campaign_goal || '').trim() ||
    'nabavu profesionalnog knjižnog skenera i opreme za digitalizaciju starih matičnih knjiga i hrvatskih rodoslovlja'

  const { sentence: progressSentence } = resolveFollowUpProgressSentence(settings, stats)
  const includeTax = String(settings.include_tax_deduction_note ?? 'true') !== 'false'
  const taxNote = includeTax
    ? 'Podsjećamo da je donacija porezno priznati rashod (do 2% prihoda) te na zahtjev izdajemo službenu potvrdu za knjigovodstvo. '
    : ''

  let subject: string
  let body: string
  let note: string

  if (isFinalStage) {
    subject = 'Posljednje kratko javljanje — HRD „Pavao Ritter Vitezović”'

    body = `${greeting}

javljamo Vam se još jednom, ujedno i posljednji put, vezano uz našu akciju za ${goalText.replace(/\.$/, '')}, jer ne želimo dodatno opterećivati Vaš sandučić.${progressSentence}

Ako trenutno nije prilika za ovakvu podršku, potpuno razumijemo — više Vam nećemo slati podsjetnike. ${taxNote}Ukoliko pak poželite podržati očuvanje hrvatskih matičnih knjiga, podaci za uplatu i 2D barkod nalaze se u nastavku.

Od srca Vam zahvaljujemo na vremenu i srdačno Vas pozdravljamo.`
    note = `Završni ljudski podsjetnik (${stage}/${maxResends}) upućen osobi (bez spominjanja tvrtke) — predložak bez AI poziva.`
  } else {
    subject =
      safeBaseSubject.length <= 48
        ? `Kratko javljanje: ${safeBaseSubject}`
        : 'Kratko javljanje — podrška očuvanju matičnih knjiga'

    body = `${greeting}

kratko i ljubazno provjeravamo je li naša prethodna zamolba${datePhrase} stigla do Vas u moru svakodnevne pošte.

Naša akcija za ${goalText.replace(/\.$/, '')} je u tijeku.${progressSentence} ${taxNote}Ako ste u mogućnosti podržati očuvanje ove građe bilo kojim iznosom, podaci za uplatu i 2D barkod nalaze se u nastavku.

Unaprijed Vam zahvaljujemo na pažnji i vremenu.`
    note = `Prvi osobni podsjetnik (${stage}/${maxResends})${sentDateDMY ? ` uz datum ${sentDateDMY}` : ''} (bez spominjanja tvrtke) — predložak bez AI poziva.`
  }

  return {
    subject: capitalizeRespectfulPronouns(normalizeOrganizationName(subject)),
    body: capitalizeRespectfulPronouns(normalizeOrganizationName(body)),
    personalization_note: note,
  }
}

export async function listAvailableGeminiModels(
  apiKey: string,
  options?: GeminiCallOptions
): Promise<{ id: string; displayName: string; description?: string }[]> {
  const cleanKey = (apiKey || process.env.GEMINI_API_KEY || '').trim()
  if (!cleanKey) {
    throw new Error('Unesite Gemini API ključ kako biste dohvatili aktivne modele.')
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`
  const res = await enqueueGeminiRequest(
    () => fetch(url, { signal: AbortSignal.timeout(10000) }),
    {
      label: 'list_models',
      signal: options?.signal,
      onStatus: options?.onRateLimitStatus,
    }
  )
  if (!res.ok) {
    const txt = await res.text()
    throw new Error(`Greška pri dohvatu modela (${res.status}): ${txt.slice(0, 180)}`)
  }
  const data = await res.json()
  const models = (data.models || [])
    .filter((m: any) => {
      const methods = m.supportedGenerationMethods || []
      const id = (m.name || '').replace(/^models\//, '')
      return methods.includes('generateContent') && id.startsWith('gemini-') && !/tts|image|embedding|vision|audio|veo|learnlm/i.test(id)
    })
    .map((m: any) => ({
      id: m.name.replace(/^models\//, ''),
      displayName: m.displayName || m.name.replace(/^models\//, ''),
      description: m.description || ''
    }))

  models.sort((a: any, b: any) => {
    const score = (id: string) => {
      let s = 0
      if (id.includes('3.8')) s += 50
      else if (id.includes('3.7')) s += 45
      else if (id.includes('3.5')) s += 40
      else if (id.includes('3.1')) s += 35
      else if (id.includes('3.0') || id.includes('gemini-3')) s += 30
      else if (id.includes('2.5')) s += 20
      if (id.includes('flash') && !id.includes('lite')) s += 5
      if (id.endsWith('-latest')) s -= 2
      return s
    }
    return score(b.id) - score(a.id)
  })

  return models
}

async function callGeminiGenerate(
  apiKey: string,
  modelId: string,
  prompt: string,
  options?: GeminiCallOptions,
  temperature: number = 0.35,
  operation: string = 'generate_email'
): Promise<Response> {
  const cleanModel = modelId.replace(/^models\//, '').trim()
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent?key=${encodeURIComponent(apiKey)}`
  const makeRequest = (withZeroThinking: boolean) => {
    const generationConfig: Record<string, any> = {
      temperature,
      responseMimeType: 'application/json',
    }
    if (withZeroThinking && /(?:2\.5|3\.|gemini-3|flash)/i.test(cleanModel)) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 }
    }
    return enqueueGeminiRequest(
      () =>
        fetch(url, {
          method: 'POST',
          signal: AbortSignal.timeout(35000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig,
          }),
        }),
      {
        label: `${operation}:${cleanModel}`,
        signal: options?.signal,
        onStatus: options?.onRateLimitStatus,
      }
    )
  }

  let res = await makeRequest(true)
  if (res.status === 400) {
    res = await makeRequest(false)
  }
  if (res.ok) {
    const cloned = await res.clone().json().catch(() => null)
    recordApiUsage({
      provider: 'gemini',
      operation,
      model: cleanModel,
      credits: 1,
      inputTokens: Number(cloned?.usageMetadata?.promptTokenCount || 0),
      outputTokens: Number(cloned?.usageMetadata?.candidatesTokenCount || 0),
      statusCode: res.status,
      success: true,
    })
  } else {
    const errTxt = await res.clone().text().catch(() => '')
    recordApiUsage({
      provider: 'gemini',
      operation,
      model: cleanModel,
      credits: 0,
      statusCode: res.status,
      success: false,
      errorMessage: errTxt.slice(0, 180),
    })
  }
  return res
}

export async function testGeminiApiKey(
  apiKey: string,
  modelId?: string,
  options?: GeminiCallOptions
): Promise<{ ok: boolean; used_model: string; message: string }> {
  const cleanKey = apiKey.trim()
  if (!cleanKey) {
    throw new Error('Unesite Gemini API ključ.')
  }
  const cleanModel = (modelId || 'gemini-flash-latest').replace(/^models\//, '').trim()
  const candidateModels = [cleanModel, 'gemini-flash-latest', 'gemini-2.5-flash', 'gemini-1.5-flash', 'gemini-flash-lite-latest'].filter((m, i, arr) => arr.indexOf(m) === i)

  let lastError = ''
  for (const m of candidateModels) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(cleanKey)}`
      const res = await enqueueGeminiRequest(
        () =>
          fetch(url, {
            method: 'POST',
            signal: AbortSignal.timeout(20000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ parts: [{ text: 'Odgovori s jednom riječju: OK' }] }]
            })
          }),
        {
          label: `test_gemini:${m}`,
          signal: options?.signal,
          onStatus: options?.onRateLimitStatus,
        }
      )
      if (res.ok) {
        const cloned = await res.clone().json().catch(() => null)
        recordApiUsage({
          provider: 'gemini',
          operation: 'test',
          model: m,
          credits: 1,
          inputTokens: Number(cloned?.usageMetadata?.promptTokenCount || 0),
          outputTokens: Number(cloned?.usageMetadata?.candidatesTokenCount || 0),
          statusCode: res.status,
          success: true,
        })
        return { ok: true, used_model: m, message: `Gemini test uspješan! Korišten model: ${m}` }
      } else {
        const errText = await res.text()
        recordApiUsage({
          provider: 'gemini',
          operation: 'test',
          model: m,
          credits: 0,
          statusCode: res.status,
          success: false,
          errorMessage: errText.slice(0, 180),
        })
        lastError = `(${res.status}) ${errText.slice(0, 160)}`
        if (res.status === 429) {
          break
        }
      }
    } catch (e: any) {
      if (e?.name === 'AbortError' || options?.signal?.aborted) throw e
      lastError = e.message || 'Timeout / Greška veze'
    }
  }

  throw new Error(`Gemini test nije uspio: ${lastError}`)
}

function assembleFinalEmailBody(lead: Partial<Lead>, introText: string, settings: CampaignSettings): string {
  const greeting = buildGreeting(lead)
  const cleanIntro = stripDuplicateGreetingAndSignoff(introText)
  const introMentionsVitezovic = /Pavao\s+Ritter\s+Vitezovi[ćc]/i.test(cleanIntro)
  const missionParagraph = introMentionsVitezovic
    ? 'Sustavno istražujemo i obrađujemo hrvatska rodoslovlja, stare matične knjige i obiteljske arhive kako bi ostali sačuvani za buduće istraživače.'
    : 'Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” sustavno istražuje i obrađuje hrvatska rodoslovlja, stare matične knjige i obiteljske arhive kako bi ostali sačuvani za buduće istraživače.'

  const closingSection = buildClosingDonationSection(settings)

  return `${greeting}

${cleanIntro}

${missionParagraph}

${closingSection}`
}

export async function generatePersonalizedEmail(
  lead: Partial<Lead>,
  settings: CampaignSettings,
  customInstruction: string = '',
  options?: GeminiCallOptions
): Promise<{
  subject: string
  body: string
  personalization_note: string
  used_model?: string
  concise_activity?: string
}> {
  const apiKey = (settings.gemini_api_key || process.env.GEMINI_API_KEY || '').trim()
  let model = (settings.gemini_model || 'gemini-flash-latest').trim()
  getGeminiRateLimiter().configureFromRpm(Number(settings.quota_gemini_rpm_limit || 10))

  if (!apiKey) {
    return buildSmartFallbackEmail(lead, settings)
  }

  const facts = buildGroundedLeadFacts(lead)
  const cleanCustom = String(customInstruction || '').trim()
  const goalContext = String(settings.campaign_goal || '').trim()

  const buildPrompt = (correctionIssues?: string[]) => `Uloga: Predstavnik neprofitne kulturne udruge Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”.
Zadatak: Napiši kratak, ljudski, dostojanstven i činjenično utemeljen uvodni odlomak e-maila (točno 3 rečenice) kojim primatelju predstavljamo prirodnu poveznicu između njihovog rada i misije očuvanja hrvatske pisane baštine i obiteljske povijesti.
${goalContext ? `\nKontekst trenutne akcije Društva: ${goalContext}\n` : ''}
STROGA PRAVILA PROTIV HALUCINACIJA (OBAVEZNO POŠTOVATI):
1. ZABRANA LOKACIJA: NIKADA ne spominji grad, mjesto, općinu, županiju, regiju niti adresu (npr. ne piši „u Zagrebu”, „iz Splita”, „vašeg grada”, „dalmatinskog kraja” i sl.), OSIM ako to izričito nije zatraženo u polju „Posebna uputa administratora” ili ako je ime mjesta dio službenog naziva tvrtke/obrta.
2. ZABRANA IZMIŠLJANJA ČINJENICA: Koristi ISKLJUČIVO podatke navedene ispod. Zabranjeno je izmišljati godine osnutka, broj godina poslovanja („već 20 godina”), „dugogodišnju/višedesetljetnu tradiciju”, nagrade, certifikate, projekte ili proizvode kojih nema u ulaznim podacima.
3. BEZ LAŽNE FAMILIJARNOSTI I BIROKRATSKOG JEZIKA: Zabranjene su fraze „Prateći Vaš rad…”, „Već dugo pratimo…”, kao i suhoparne riječi poput „subjekt”, „pravni subjekt” ili „poslovni subjekt”. Piši toplo, prirodno i s poštovanjem.
4. AKO DJELATNOST NIJE NAVEDENA: Ako u polju „Provjereni podaci o djelatnosti” stoji da djelatnost nije detaljno potvrđena, NE nagađaj čime se bave — osloni se isključivo na naziv i vrstu organizacije (npr. ako obrt/tvrtka nosi obiteljsko prezime, istakni vrijednost obiteljskog naslijeđa i imena).
5. BEZ POZDRAVA I POTPISA: Ne počinji s „Poštovani” i ne završavaj s „Srdačan pozdrav” — oni se dodaju automatski.

Struktura odlomka (točno 3 rečenice, 40–75 riječi):
1. Iskreno poštovanje prema njihovom radu ili obiteljskom imenu (isključivo na temelju potvrđenih podataka ispod).
2. Prirodna poveznica između njihove predanosti i misije digitalizacije starih matičnih knjiga i obiteljske povijesti.
3. Kratka poanta o trajnoj vrijednosti koju ostavljamo budućim naraštajima.

Obavezna stilska pravila:
- Jezik: isključivo hrvatski jezik (č, ć, ž, š, đ), bez emojija.
- Predmet e-maila (subject): kratak, ljudski i jasan (4–7 riječi, maksimalno 55 znakova), bez riječi „subjekt”, bez gradova i bez vikanja velikim slovima.
- Puni naziv društva (kada se spominje): Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”.
- Sve zamjenice iz poštovanja (Vi, Vas, Vam, Vama, Vaš, Vaša, Vaše, Vašeg, Vašem, Vašu, Vašim, Vaših) OBAVEZNO pisati velikim početnim slovom!

Provjereni ulazni podaci:
- Naziv: ${facts.cleanName}
- Vrsta: ${facts.entityLabel}
${lead.contact_person ? `- Odgovorna osoba: ${lead.contact_person}${lead.contact_role ? ` (${lead.contact_role})` : ''}` : '- Odgovorna osoba: nije navedena'}
- Provjereni podaci o djelatnosti: ${facts.hasVerifiedActivity ? facts.verifiedActivity : 'Detaljan opis djelatnosti nije naveden — ne nagađaj čime se bave.'}
${cleanCustom ? `- Posebna uputa administratora: ${cleanCustom}` : ''}
${correctionIssues && correctionIssues.length > 0 ? `\nKRITIČNA ISPRAVKA PRETHODNOG NACRTA — ukloni sve sljedeće pogreške:\n- ${correctionIssues.join('\n- ')}\n` : ''}
Vrati isključivo valjani JSON objekt:
{
  "subject": "Kratak naslov do 55 znakova (bez mjesta/grada)",
  "personalized_intro": "Točno 3 rečenice (40–75 riječi), bez pozdrava, bez potpisa i bez spominjanja mjesta",
  "personalization_note": "Kratka bilješka administratoru što je korišteno iz provjerenih podataka"
}`

  const executePrompt = async (promptText: string, temp: number) => {
    let response = await callGeminiGenerate(apiKey, model, promptText, options, temp, 'generate_email')
    if ([503, 404].includes(response.status)) {
      const fallbackList = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-1.5-flash']
      for (const fbModel of fallbackList) {
        if (fbModel === model) continue
        try {
          const fbRes = await callGeminiGenerate(apiKey, fbModel, promptText, options, temp, 'generate_email')
          if (fbRes.ok) {
            model = fbModel
            response = fbRes
            break
          }
          if (fbRes.status === 429) {
            response = fbRes
            break
          }
        } catch (err: any) {
          if (err?.name === 'AbortError' || options?.signal?.aborted) throw err
        }
      }
    }
    if (!response.ok) {
      const errText = await response.text()
      throw new Error(`Gemini API greška (${response.status} na modelu ${model}): ${errText.slice(0, 200)}`)
    }
    const data = await response.json()
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || ''
    if (!rawText) {
      throw new Error('Gemini API nije vratio sadržaj.')
    }

    const parsed = extractJsonObjectFromText(rawText)
    if (!parsed) {
      throw new Error('Gemini API nije vratio valjani JSON odgovor.')
    }

    const intro = stripDuplicateGreetingAndSignoff(String(parsed.personalized_intro || parsed.body || '').trim())
    const subj = String(parsed.subject || '').trim() || `Podrška digitalizaciji rodoslovlja (${facts.cleanName.slice(0, 32)})`
    const note = String(parsed.personalization_note || '').trim() || 'Generirano iz provjerenih podataka.'
    return { intro, subj, note }
  }

  let draft: { intro: string; subj: string; note: string }
  try {
    draft = await executePrompt(buildPrompt(), 0.35)
  } catch (parseErr: any) {
    if (parseErr?.name === 'AbortError' || options?.signal?.aborted) throw parseErr
    const safeFallback = buildSmartFallbackEmail(lead, settings)
    return {
      ...safeFallback,
      personalization_note: `${safeFallback.personalization_note} [Fallback zbog greške parsiranja: ${parseErr.message}]`,
      used_model: model,
    }
  }

  let validation = validateAiDraft({
    subject: draft.subj,
    text: draft.intro,
    leadName: facts.cleanName,
    customInstruction: cleanCustom,
    groundingCorpus: facts.groundingCorpus,
    minWords: 25,
    maxWords: 120,
  })

  // Ako prva generacija sadrži halucinirano mjesto, izmišljenu godinu ili frazu — automatski ponovi jednom sa strogom uputom
  if (!validation.valid) {
    try {
      const corrected = await executePrompt(buildPrompt(validation.issues), 0.2)
      const recheck = validateAiDraft({
        subject: corrected.subj,
        text: corrected.intro,
        leadName: facts.cleanName,
        customInstruction: cleanCustom,
        groundingCorpus: facts.groundingCorpus,
        minWords: 25,
        maxWords: 120,
      })
      draft = corrected
      validation = recheck
    } catch (retryErr: any) {
      if (retryErr?.name === 'AbortError' || options?.signal?.aborted) throw retryErr
    }
  }

  // Ako ni nakon korektivnog pokušaja nacrt ne prolazi kontrolu halucinacija, prebaci se na provjereni predložak
  if (!validation.valid) {
    const safeFallback = buildSmartFallbackEmail(lead, settings)
    return {
      ...safeFallback,
      personalization_note: `${safeFallback.personalization_note} [Zaštita od halucinacija aktivirana: ${validation.issues.join('; ')}]`,
      used_model: model,
    }
  }

  const fullBody = assembleFinalEmailBody(lead, draft.intro, settings)

  return {
    subject: capitalizeRespectfulPronouns(normalizeOrganizationName(draft.subj)),
    body: capitalizeRespectfulPronouns(normalizeOrganizationName(fullBody)),
    personalization_note: `${draft.note} [Provjereno · Model: ${model}]`,
    used_model: model
  }
}

/**
 * Batch generiranje personaliziranih AI nacrta za više kandidata u jednom Gemini pozivu (5-6 odjednom)
 * uz pojedinačnu validaciju i fallback za svaki zapis.
 */
export async function generatePersonalizedEmailsBatch(
  leads: Lead[],
  settings: CampaignSettings,
  options?: GeminiCallOptions
): Promise<
  Array<{
    leadId: number
    subject: string
    body: string
    personalization_note: string
    used_model?: string
    fromFallback?: boolean
  }>
> {
  if (!leads || leads.length === 0) return []
  const apiKey = (settings.gemini_api_key || process.env.GEMINI_API_KEY || '').trim()
  let model = (settings.gemini_model || 'gemini-flash-latest').trim()
  getGeminiRateLimiter().configureFromRpm(Number(settings.quota_gemini_rpm_limit || 10))

  if (!apiKey) {
    return leads.map((lead) => ({
      leadId: Number(lead.id),
      ...buildSmartFallbackEmail(lead, settings),
      fromFallback: true,
    }))
  }

  const goalContext = String(settings.campaign_goal || '').trim()
  const itemsPayload = leads.map((lead) => {
    const facts = buildGroundedLeadFacts(lead)
    return {
      id: Number(lead.id),
      facts,
      lead,
      descriptor: {
        id: Number(lead.id),
        name: facts.cleanName,
        entity_type: facts.entityLabel,
        contact_person: lead.contact_person || '',
        activity: facts.hasVerifiedActivity
          ? facts.verifiedActivity
          : 'Detaljan opis nije naveden — osloni se samo na naziv i vrstu.',
      },
    }
  })

  const prompt = `Uloga: Predstavnik neprofitne kulturne udruge Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”.
Zadatak: Za SVAKI od sljedećih ${itemsPayload.length} kontakata napiši poseban, kratak i ljudski uvodni odlomak (točno 3 rečenice, 40–70 riječi) i kratak predmet (4–7 riječi, do 55 znakova).
${goalContext ? `Kontekst aktivne kampanje: ${goalContext}\n` : ''}
STROGA PRAVILA ZA SVAKI ZAPIS:
1. ZABRANA LOKACIJA: Nikada ne spominji gradove, mjesta niti regije (osim ako je grad dio samog naziva tvrtke).
2. ZABRANA IZMIŠLJANJA: Koristi isključivo navedene podatke (bez izmišljenih godina, jubileja, nagrada).
3. BEZ RIJEČI „subjekt”, BEZ „Prateći Vaš rad…”, BEZ pozdrava („Poštovani”) i BEZ potpisa („Srdačan pozdrav”).
4. Jezik: hrvatski (č, ć, ž, š, đ), zamjenice iz poštovanja (Vi, Vas, Vam, Vaš…) velikim slovom, bez emojija.

Ulazni kontakti (JSON):
${JSON.stringify(itemsPayload.map((x) => x.descriptor), null, 2)}

Vrati ISKLJUČIVO valjani JSON objekt oblika:
{
  "items": [
    {
      "id": 123,
      "subject": "Kratak naslov do 55 znakova",
      "personalized_intro": "Točno 3 rečenice (40–70 riječi)",
      "personalization_note": "Kratka bilješka što je korišteno"
    }
  ]
}`

  let parsedMap = new Map<number, any>()
  try {
    let response = await callGeminiGenerate(apiKey, model, prompt, options, 0.35, 'generate_email_batch')
    if ([503, 404].includes(response.status)) {
      const fallbackList = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-1.5-flash']
      for (const fbModel of fallbackList) {
        if (fbModel === model) continue
        try {
          const fbRes = await callGeminiGenerate(apiKey, fbModel, prompt, options, 0.35, 'generate_email_batch')
          if (fbRes.ok) {
            model = fbModel
            response = fbRes
            break
          }
          if (fbRes.status === 429) {
            response = fbRes
            break
          }
        } catch (err: any) {
          if (err?.name === 'AbortError' || options?.signal?.aborted) throw err
        }
      }
    }

    if (response.ok) {
      const data = await response.json()
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || ''
      const parsed = extractJsonObjectFromText(rawText)
      const list = Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed) ? parsed : []
      for (const item of list) {
        if (item && item.id !== undefined) {
          parsedMap.set(Number(item.id), item)
        }
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError' || options?.signal?.aborted) throw err
  }

  return itemsPayload.map(({ id, facts, lead }) => {
    const rawItem = parsedMap.get(id)
    if (!rawItem) {
      const fb = buildSmartFallbackEmail(lead, settings)
      return {
        leadId: id,
        ...fb,
        used_model: model,
        fromFallback: true,
      }
    }

    const intro = stripDuplicateGreetingAndSignoff(String(rawItem.personalized_intro || rawItem.body || '').trim())
    const subj = String(rawItem.subject || '').trim() || `Podrška digitalizaciji rodoslovlja (${facts.cleanName.slice(0, 32)})`
    const note = String(rawItem.personalization_note || '').trim() || 'Batch AI personalizacija'

    const validation = validateAiDraft({
      subject: subj,
      text: intro,
      leadName: facts.cleanName,
      groundingCorpus: facts.groundingCorpus,
      minWords: 20,
      maxWords: 120,
    })

    if (!validation.valid) {
      const fb = buildSmartFallbackEmail(lead, settings)
      return {
        leadId: id,
        ...fb,
        personalization_note: `${fb.personalization_note} [Zaštita od halucinacija: ${validation.issues.join('; ')}]`,
        used_model: model,
        fromFallback: true,
      }
    }

    const fullBody = assembleFinalEmailBody(lead, intro, settings)
    return {
      leadId: id,
      subject: capitalizeRespectfulPronouns(normalizeOrganizationName(subj)),
      body: capitalizeRespectfulPronouns(normalizeOrganizationName(fullBody)),
      personalization_note: `${note} [Batch AI · Model: ${model}]`,
      used_model: model,
      fromFallback: false,
    }
  })
}

function assembleFinalFollowUpBody(
  contactPerson: string | undefined,
  aiBodyText: string
): string {
  const greeting = buildGreeting({ contact_person: contactPerson })
  const cleaned = stripDuplicateGreetingAndSignoff(aiBodyText)
  if (!cleaned) return greeting
  const startsLower = /^[a-zčćžšđ]/i.test(cleaned)
  const firstWord = cleaned.split(/\s+/)[0] || ''
  const isProperWord = /^(?:Vi|Vas|Vam|Vaš|Vaša|Vaše|U|Naša|Hrvatsko|Društvo|Ako|Ovo)/i.test(firstWord)
  const normalizedBody =
    startsLower && !isProperWord
      ? cleaned.charAt(0).toLowerCase() + cleaned.slice(1)
      : cleaned
  return `${greeting}\n\n${normalizedBody}`
}

/**
 * Generira pojedinačni osobni ljudski podsjetnik putem Gemini AI-ja
 * za primatelje iz sent_registry koji još nisu upisani kao donatori.
 */
export async function generatePersonalizedFollowUpEmail(
  item: SentRegistryItem,
  lead: Partial<Lead> | null,
  settings: CampaignSettings,
  customInstruction: string = '',
  options?: GeminiCallOptions & {
    stage?: number
    stats?: { totalDonatedEur?: number; targetEur?: number }
  }
): Promise<{
  subject: string
  body: string
  personalization_note: string
  used_model: string
  fromFallback?: boolean
}> {
  const apiKey = (settings.gemini_api_key || process.env.GEMINI_API_KEY || '').trim()
  let model = (settings.gemini_model || 'gemini-flash-latest').trim()
  getGeminiRateLimiter().configureFromRpm(Number(settings.quota_gemini_rpm_limit || 10))

  const maxResends = Math.max(1, parseInt(String(settings.resend_max_count || '2'), 10) || 2)
  const stage = options?.stage || Math.min(maxResends, Math.max(1, Number(item.send_count || 1)))
  const isFinalStage = stage >= maxResends && maxResends >= 2

  if (!apiKey) {
    const fb = buildSmartFollowUpEmail(item, settings, options?.stats, lead, stage)
    return {
      ...fb,
      used_model: 'smart-followup-template',
      fromFallback: true,
    }
  }

  const groundedLead: Partial<Lead> = {
    name: item.company_name || lead?.name || '',
    entity_type: lead?.entity_type,
    contact_person: item.contact_person || lead?.contact_person || '',
    activity_category: lead?.activity_category,
    activity_summary: lead?.activity_summary,
    raw_scraped_text: lead?.raw_scraped_text,
  }
  const facts = buildGroundedLeadFacts(groundedLead)
  const sentDateDMY = formatFollowUpDateDMY(item)
  const { sentence: progressSentence, groundingNumbers } = resolveFollowUpProgressSentence(
    settings,
    options?.stats
  )
  const goalContext =
    String(settings.campaign_goal || '').trim() ||
    'nabava profesionalnog knjižnog skenera i opreme za digitalizaciju starih matičnih knjiga i hrvatskih rodoslovlja'
  const senderPerson = String(settings.sender_person_name || settings.sender_name || '').trim()
  const includeTax = String(settings.include_tax_deduction_note ?? 'true') !== 'false'
  const origSubject = stripCompanyFromFollowUpSubject(
    String(item.subject || '').trim(),
    item.company_name || lead?.name || '',
    facts.cleanName
  )

  const groundingCorpus = [
    facts.groundingCorpus,
    sentDateDMY,
    groundingNumbers,
    goalContext,
    origSubject,
    customInstruction,
    '2%',
  ]
    .filter(Boolean)
    .join(' ')

  const buildPrompt = (correctionHint?: string) => `Pišeš KRATAK, TOPAO, OSOBAN LJUDSKI PODSJETNIK (follow-up) u ime neprofitne kulturne udruge Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”${senderPerson ? ` (pošiljatelj: ${senderPerson})` : ''}.

PODACI O PRIMATELJU (koristi ISKLJUČIVO ove provjerene činjenice):
- Kontakt osoba: ${item.contact_person || lead?.contact_person || 'nije navedeno (obraćaš se pristojno s Vi)'}
- Predmet prvog pisma: ${origSubject || 'Poziv za podršku digitalizaciji matičnih knjiga'}
- Datum zadnjeg slanja: ${sentDateDMY || 'nedavno'}
- Faza podsjetnika: ${stage} od ${maxResends}${isFinalStage ? ' (ZAVRŠNI — POSLJEDNJE JAVLJANJE)' : ' (prvi ljubazni podsjetnik)'}

KONTEKST KAMPANJE:
- Cilj akcije: ${goalContext}${progressSentence ? `\n- Napredak:${progressSentence}` : ''}${includeTax ? '\n- Porezna pogodnost: donacija je porezno priznati rashod (do 2% prihoda) uz mogućnost službene potvrde za knjigovodstvo.' : ''}
- Važno: podaci za uplatu, HUB-3A 2D barkod, SEPA QR kod i potpis već se automatski dodaju ispod tvog teksta!

${customInstruction ? `POSEBNA UPUTA ADMINISTRATORA (prioritet): ${customInstruction}\n` : ''}${correctionHint ? `ISPRAVAK PRETHODNOG POKUŠAJA: ${correctionHint}\n` : ''}
STROGA PRAVILA KVALITETE I ZABRANE:
1. Zvuči kao stvarna osoba koja se kratko, srdačno i pristojno javlja — NIKAKO kao automatska poruka ni kopija prvog dugačkog pisma.
2. ZABRANA SPOMINJANJA TVRTKE/ORGANIZACIJE: NIKADA ne spominji naziv tvrtke, obrta, udruge ni bilo koje organizacije primatelja niti u predmetu niti u tekstu poruke! Obraćaj se izravno osobi (pozdrav s imenom osobe automatski se dodaje na početak) toplo i osobno u 2. licu množine (Vi/Vas/Vam/Vaš).
3. ${isFinalStage
    ? 'OBAVEZNO za završni podsjetnik: mirno i s puno poštovanja naglasi da je ovo naš POSLJEDNJI podsjetnik i da Vam više nećemo puniti sandučić ako trenutno nije prilika.'
    : 'Ljubazno i kratko provjeri je li naša prethodna zamolba promaknula u svakodnevnoj pošti, prirodno podsjeti na konkretan cilj i da se podaci za uplatu nalaze odmah u nastavku.'}
4. Duljina: STROGO 45 do 95 riječi (3 kratka odlomka, lako čitljivo u 15 sekundi).
5. ZABRANA LOKACIJA: Nikada ne spominji gradove, mjesta niti regije.
6. ZABRANA IZMIŠLJANJA: Ne izmišljaj godine, statistike ni nagrade izvan gore navedenih podataka.
7. BEZ pozdrava na početku („Poštovani...”) i BEZ potpisa na kraju („Srdačan pozdrav...”) — oni se dodaju automatski.
8. BEZ riječi „subjekt”, BEZ fraze „Prateći rad...”, BEZ fraze „Nadam se da ste dobro”, BEZ emojija i BEZ uskličnika pretjerivanja.
9. Hrvatski jezik (č, ć, ž, š, đ), zamjenice iz poštovanja (Vi, Vas, Vam, Vaš…) uvijek velikim početnim slovom.

Vrati ISKLJUČIVO valjani JSON:
{
  "subject": "Kratak, topao, ljudski naslov (4-8 riječi, bez [Podsjetnik] oznake)",
  "body": "Tekst osobnog podsjetnika u 3 kratka odlomka (45-95 riječi, bez pozdrava i bez potpisa)",
  "personalization_note": "1 kratka rečenica što je istaknuto u podsjetniku"
}`

  const runOnce = async (promptText: string) => {
    let response = await callGeminiGenerate(apiKey, model, promptText, options, 0.38, 'generate_followup')
    if ([503, 404].includes(response.status)) {
      const fallbackList = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-1.5-flash']
      for (const fbModel of fallbackList) {
        if (fbModel === model) continue
        try {
          const fbRes = await callGeminiGenerate(apiKey, fbModel, promptText, options, 0.38, 'generate_followup')
          if (fbRes.ok) {
            model = fbModel
            response = fbRes
            break
          }
          if (fbRes.status === 429) {
            response = fbRes
            break
          }
        } catch (err: any) {
          if (err?.name === 'AbortError' || options?.signal?.aborted) throw err
        }
      }
    }
    if (!response.ok) return null
    const data = await response.json().catch(() => null)
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || ''
    return extractJsonObjectFromText(rawText)
  }

  let parsed = await runOnce(buildPrompt())
  let subj = String(parsed?.subject || '').trim()
  let rawBody = stripDuplicateGreetingAndSignoff(String(parsed?.body || '').trim())
  let note = String(parsed?.personalization_note || '').trim() || `Osobni AI podsjetnik (${stage}/${maxResends})`

  let validation = validateAiDraft({
    subject: subj,
    text: rawBody,
    leadName: facts.cleanName,
    customInstruction,
    groundingCorpus,
    minWords: 20,
    maxWords: 135,
  })
  if (containsCompanyReference(subj, rawBody, item.company_name || lead?.name || '', facts.cleanName)) {
    validation = { valid: false, issues: [...validation.issues, 'Podsjetnik ne smije spominjati naziv tvrtke/organizacije'] }
  }

  if (!parsed || !rawBody || !validation.valid) {
    const hint = validation.issues.length > 0 ? validation.issues.join('; ') : 'Tekst mora biti 45-95 riječi, bez spominjanja naziva tvrtke.'
    const retryParsed = await runOnce(buildPrompt(hint))
    if (retryParsed) {
      const retrySubj = String(retryParsed.subject || '').trim() || subj
      const retryBody = stripDuplicateGreetingAndSignoff(String(retryParsed.body || '').trim())
      let retryVal = validateAiDraft({
        subject: retrySubj,
        text: retryBody,
        leadName: facts.cleanName,
        customInstruction,
        groundingCorpus,
        minWords: 20,
        maxWords: 135,
      })
      if (containsCompanyReference(retrySubj, retryBody, item.company_name || lead?.name || '', facts.cleanName)) {
        retryVal = { valid: false, issues: [...retryVal.issues, 'Podsjetnik ne smije spominjati naziv tvrtke/organizacije'] }
      }
      if (retryBody && retryVal.valid) {
        subj = retrySubj
        rawBody = retryBody
        note = String(retryParsed.personalization_note || '').trim() || note
        validation = retryVal
      }
    }
  }

  if (!rawBody || !validation.valid) {
    const fb = buildSmartFollowUpEmail(item, settings, options?.stats, lead, stage)
    return {
      ...fb,
      personalization_note: `${fb.personalization_note}${validation.issues.length > 0 ? ` [Zaštita: ${validation.issues.join('; ')}]` : ''}`,
      used_model: model,
      fromFallback: true,
    }
  }

  const finalSubj = subj || (isFinalStage ? 'Posljednje kratko javljanje — HRD Vitezović' : 'Kratko javljanje — podrška očuvanju matičnih knjiga')
  const fullBody = assembleFinalFollowUpBody(item.contact_person || lead?.contact_person, rawBody)

  return {
    subject: capitalizeRespectfulPronouns(normalizeOrganizationName(finalSubj)),
    body: capitalizeRespectfulPronouns(normalizeOrganizationName(fullBody)),
    personalization_note: `${note} [Model: ${model}]`,
    used_model: model,
    fromFallback: false,
  }
}

/**
 * Batch AI generiranje osobnih ljudskih podsjetnika (do 6 u jednom Gemini pozivu)
 * uz strogu faznu prilagodbu, anti-halucinacijsku zaštitu i automatski predložak-fallback.
 */
export async function generatePersonalizedFollowUpsBatch(
  entries: Array<{ item: SentRegistryItem; lead: Partial<Lead> | null; stage: number }>,
  settings: CampaignSettings,
  options?: GeminiCallOptions & {
    customInstruction?: string
    stats?: { totalDonatedEur?: number; targetEur?: number }
  }
): Promise<
  Array<{
    sentId: number
    subject: string
    body: string
    personalization_note: string
    used_model: string
    fromFallback?: boolean
  }>
> {
  if (!entries || entries.length === 0) return []
  const apiKey = (settings.gemini_api_key || process.env.GEMINI_API_KEY || '').trim()
  let model = (settings.gemini_model || 'gemini-flash-latest').trim()
  getGeminiRateLimiter().configureFromRpm(Number(settings.quota_gemini_rpm_limit || 10))

  const maxResends = Math.max(1, parseInt(String(settings.resend_max_count || '2'), 10) || 2)

  if (!apiKey) {
    return entries.map(({ item, lead, stage }) => {
      const fb = buildSmartFollowUpEmail(item, settings, options?.stats, lead, stage)
      return {
        sentId: Number(item.id),
        ...fb,
        used_model: 'smart-followup-template',
        fromFallback: true,
      }
    })
  }

  const goalContext =
    String(settings.campaign_goal || '').trim() ||
    'nabava profesionalnog knjižnog skenera i opreme za digitalizaciju starih matičnih knjiga'
  const { sentence: progressSentence, groundingNumbers } = resolveFollowUpProgressSentence(
    settings,
    options?.stats
  )
  const includeTax = String(settings.include_tax_deduction_note ?? 'true') !== 'false'
  const senderPerson = String(settings.sender_person_name || settings.sender_name || '').trim()

  const payloadItems = entries.map(({ item, lead, stage }) => {
    const facts = buildGroundedLeadFacts({
      name: item.company_name || lead?.name || '',
      entity_type: lead?.entity_type,
      contact_person: item.contact_person || lead?.contact_person || '',
      activity_category: lead?.activity_category,
      activity_summary: lead?.activity_summary,
      raw_scraped_text: lead?.raw_scraped_text,
    })
    const sentDateDMY = formatFollowUpDateDMY(item)
    const isFinalStage = stage >= maxResends && maxResends >= 2
    return {
      sentId: Number(item.id),
      item,
      lead,
      stage,
      isFinalStage,
      sentDateDMY,
      facts,
      descriptor: {
        id: Number(item.id),
        contact_person: item.contact_person || lead?.contact_person || '',
        first_subject: stripCompanyFromFollowUpSubject(
          String(item.subject || '').trim(),
          item.company_name || lead?.name || '',
          facts.cleanName
        ),
        last_sent_date: sentDateDMY || 'nedavno',
        stage: `${stage}/${maxResends}${isFinalStage ? ' (ZAVRŠNI PODSJETNIK — posljednje javljanje)' : ''}`,
      },
    }
  })

  const prompt = `Uloga: Predstavnik udruge Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”${senderPerson ? ` (${senderPerson})` : ''}.
Zadatak: Za SVAKI od sljedećih ${payloadItems.length} primatelja (koji još nisu donirali) napiši KRATAK, TOPAO, OSOBAN LJUDSKI PODSJETNIK (3 kratka odlomka, 45–95 riječi) i kratak ljudski predmet (bez oznake [Podsjetnik]).
Kontekst kampanje: ${goalContext}.${progressSentence}${includeTax ? ' Donacije su porezno priznati rashod (do 2% prihoda) uz potvrdu za knjigovodstvo.' : ''}
Napomena: pozdrav s imenom osobe na početku te podaci za uplatu, HUB-3A 2D barkod i potpis na kraju dodaju se automatski.
${options?.customInstruction ? `Dodatna uputa administratora: ${options.customInstruction}\n` : ''}
STROGA PRAVILA ZA SVAKI ZAPIS:
1. Zvuči kao stvarna osoba koja prijateljski i nenametljivo provjerava je li prethodna poruka stigla; nemoj ponavljati cijelo prvo pismo.
2. ZABRANA SPOMINJANJA TVRTKE/ORGANIZACIJE: NIKADA ne spominji naziv tvrtke, obrta, udruge ni bilo koje organizacije primatelja niti u predmetu niti u tekstu poruke! Obraćaj se izravno osobi u 2. licu množine (Vi/Vas/Vam/Vaš).
3. Za zapise s oznakom „ZAVRŠNI PODSJETNIK”, obavezno mirno naglasi da je ovo zadnje javljanje i da primatelja više nećemo uznemiravati.
4. ZABRANA LOKACIJA: Nikada ne spominji gradove/mjesta/regije.
5. ZABRANA IZMIŠLJANJA: Koristi isključivo navedene podatke i datume.
6. BEZ pozdrava na početku („Poštovani”) i BEZ potpisa na kraju („Srdačan pozdrav”).
7. BEZ riječi „subjekt”, BEZ „Prateći rad…”, BEZ emojija, veliko početno slovo za Vi/Vas/Vam/Vaš.

Ulazni primatelji (JSON):
${JSON.stringify(payloadItems.map((x) => x.descriptor), null, 2)}

Vrati ISKLJUČIVO valjani JSON objekt:
{
  "items": [
    {
      "id": 123,
      "subject": "Kratak ljudski naslov",
      "body": "Tekst podsjetnika (45–95 riječi, bez pozdrava i potpisa)",
      "personalization_note": "Kratka bilješka o fokusu podsjetnika"
    }
  ]
}`

  const parsedMap = new Map<number, any>()
  try {
    let response = await callGeminiGenerate(apiKey, model, prompt, options, 0.38, 'generate_followup_batch')
    if ([503, 404].includes(response.status)) {
      const fallbackList = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-1.5-flash']
      for (const fbModel of fallbackList) {
        if (fbModel === model) continue
        try {
          const fbRes = await callGeminiGenerate(apiKey, fbModel, prompt, options, 0.38, 'generate_followup_batch')
          if (fbRes.ok) {
            model = fbModel
            response = fbRes
            break
          }
          if (fbRes.status === 429) {
            response = fbRes
            break
          }
        } catch (err: any) {
          if (err?.name === 'AbortError' || options?.signal?.aborted) throw err
        }
      }
    }
    if (response.ok) {
      const data = await response.json().catch(() => null)
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || ''
      const parsed = extractJsonObjectFromText(rawText)
      const list = Array.isArray(parsed?.items) ? parsed.items : Array.isArray(parsed) ? parsed : []
      for (const entry of list) {
        if (entry && entry.id !== undefined) {
          parsedMap.set(Number(entry.id), entry)
        }
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError' || options?.signal?.aborted) throw err
  }

  return payloadItems.map(({ sentId, item, lead, stage, isFinalStage, sentDateDMY, facts }) => {
    const rawItem = parsedMap.get(sentId)
    if (!rawItem) {
      const fb = buildSmartFollowUpEmail(item, settings, options?.stats, lead, stage)
      return {
        sentId,
        ...fb,
        used_model: model,
        fromFallback: true,
      }
    }

    const rawBody = stripDuplicateGreetingAndSignoff(String(rawItem.body || rawItem.personalized_intro || '').trim())
    const subj =
      String(rawItem.subject || '').trim() ||
      (isFinalStage ? 'Posljednje kratko javljanje — HRD Vitezović' : 'Kratko javljanje — podrška očuvanju matičnih knjiga')
    const note = String(rawItem.personalization_note || '').trim() || `Osobni AI podsjetnik (${stage}/${maxResends})`

    const groundingCorpus = [
      facts.groundingCorpus,
      sentDateDMY,
      groundingNumbers,
      goalContext,
      item.subject || '',
      options?.customInstruction || '',
      '2%',
    ]
      .filter(Boolean)
      .join(' ')

    let validation = validateAiDraft({
      subject: subj,
      text: rawBody,
      leadName: facts.cleanName,
      customInstruction: options?.customInstruction,
      groundingCorpus,
      minWords: 20,
      maxWords: 135,
    })
    if (containsCompanyReference(subj, rawBody, item.company_name || lead?.name || '', facts.cleanName)) {
      validation = { valid: false, issues: [...validation.issues, 'Podsjetnik ne smije spominjati naziv tvrtke'] }
    }

    if (!rawBody || !validation.valid) {
      const fb = buildSmartFollowUpEmail(item, settings, options?.stats, lead, stage)
      return {
        sentId,
        ...fb,
        personalization_note: `${fb.personalization_note} [Zaštita: ${validation.issues.join('; ')}]`,
        used_model: model,
        fromFallback: true,
      }
    }

    const fullBody = assembleFinalFollowUpBody(item.contact_person || lead?.contact_person, rawBody)
    return {
      sentId,
      subject: capitalizeRespectfulPronouns(normalizeOrganizationName(subj)),
      body: capitalizeRespectfulPronouns(normalizeOrganizationName(fullBody)),
      personalization_note: `${note} [Batch AI · Model: ${model}]`,
      used_model: model,
      fromFallback: false,
    }
  })
}
