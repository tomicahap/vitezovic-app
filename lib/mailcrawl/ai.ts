import 'server-only'
import type { CampaignSettings, Lead } from './types'
import { recordApiUsage } from './usage'
import {
  enqueueGeminiRequest,
  type GeminiQueueStatusEvent,
} from './gemini-rate-limiter'
import {
  capitalizeRespectfulPronouns,
  normalizeOrganizationName,
  buildGreeting,
} from './text-helpers'
import {
  buildGroundedLeadFacts,
  sanitizeLeadNameForEmail,
  validateAiDraft,
} from './ai-guardrails'

export interface GeminiCallOptions {
  signal?: AbortSignal
  onRateLimitStatus?: (event: GeminiQueueStatusEvent) => void
}

export { capitalizeRespectfulPronouns, normalizeOrganizationName, buildGreeting } from './text-helpers'

export function buildSmartFallbackEmail(lead: Partial<Lead>, _settings?: CampaignSettings): {
  subject: string
  body: string
  personalization_note: string
} {
  const greeting = buildGreeting(lead)
  const facts = buildGroundedLeadFacts(lead)
  const cleanName = facts.cleanName
  const activityText = facts.hasVerifiedActivity ? facts.verifiedActivity.toLowerCase() : ''

  let personalBridge = ''
  let note = ''

  if (facts.hasVerifiedActivity && /it|softver|programir|računal|web|digital|tehnolog|aplikacij/.test(activityText)) {
    personalBridge = `U suvremenom poslovanju, osobito u području digitalnih rješenja i tehnologije kojom se bavi ${cleanName}, dobro je poznato koliko je važno sačuvati podatke od gubitka. Upravo je suvremena digitalizacija alat kojim danas možemo trajno zaštititi ono najvrjednije iz hrvatske pisane baštine od propadanja.`
    note = 'Povezano s provjerenom IT/digitalnom djelatnošću subjekta — bez navođenja lokacije.'
  } else if (facts.hasVerifiedActivity && /stolar|drvo|namještaj|gradnj|građevin|arhitekt|projektir|instalacij|metal|proizvodnj|inženjer/.test(activityText)) {
    personalBridge = `Svaki ozbiljan rad usmjeren na stvaranje trajnih i pouzdanih vrijednosti, kakav njeguje ${cleanName}, počiva na čvrstim temeljima i odgovornosti prema onome što ostaje iza nas. Na isti način u Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović” brinemo o temeljima našeg identiteta – starim matičnim knjigama i obiteljskim zapisima.`
    note = 'Povezano s provjerenom proizvodnom/graditeljskom djelatnošću — bez navođenja lokacije.'
  } else if (facts.hasVerifiedActivity && /vino|vinarij|opg|poljoprivred|hrana|ugostitelj|restoran|hotel|turiz/.test(activityText)) {
    personalBridge = `U djelatnostima poput Vaše u okviru subjekta ${cleanName} posebno se osjeća poštovanje prema domaćem radu, gostoljubivosti i vrijednostima koje se prenose kroz naraštaje. Upravo je očuvanje obiteljskih priča i zavičajne memorije središnja zadaća našeg društva.`
    note = 'Povezano s provjerenom djelatnošću u području hrane, ugostiteljstva ili turizma — bez navođenja lokacije.'
  } else if (facts.hasVerifiedActivity && /odvjetni|knjigovod|računovod|savjetovanj|financij|nekretnin|revizij/.test(activityText)) {
    personalBridge = `Poslovanje subjekta ${cleanName} oslanja se na pouzdanost, urednost dokumentacije i povjerenje klijenata. S jednakom pažnjom i odgovornošću mi u Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović” čuvamo i obrađujemo dokumente koji svjedoče o stoljećima života hrvatskih obitelji.`
    note = 'Povezano s provjerenom savjetodavnom/financijskom djelatnošću — bez navođenja lokacije.'
  } else if (lead.entity_type === 'udruga' || (facts.hasVerifiedActivity && /udruga|kultur|umjetn|baštin|obrazov|sport|društvo/.test(activityText))) {
    personalBridge = `Kao organizacija koja kroz ${cleanName} doprinosi svojoj zajednici, zasigurno prepoznajete koliko je važno čuvati društvene i kulturne vrijednosti za buduće naraštaje. Dijelimo istu brigu za javno dobro — sačuvati pouzdan trag o tome tko smo i odakle dolazimo.`
    note = 'Povezano s društvenim i kulturnim djelovanjem — bez navođenja lokacije.'
  } else if (lead.entity_type === 'obrt') {
    personalBridge = `Svaki obrt poput Vašeg (${cleanName}) nosi osobni trud, odgovornost i posvećenost kvalitetnom radu. U Hrvatskom rodoslovnom društvu „Pavao Ritter Vitezović” vjerujemo da jednaku pažnju zaslužuje i očuvanje obiteljske povijesti te truda prošlih naraštaja.`
    note = 'Prilagođeno za obrt na temelju naziva subjekta — bez navođenja lokacije.'
  } else {
    personalBridge = `Obraćamo Vam se u ime Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović” s iskrenim poštovanjem prema radu i doprinosu subjekta ${cleanName}. Vjerujemo da odgovorni poslovni subjekti prepoznaju vrijednost očuvanja pisane baštine i obiteljske povijesti za buduće generacije.`
    note = `Opći provjereni predložak za ${cleanName} — bez navođenja lokacije.`
  }

  const subject =
    cleanName && cleanName !== 'Vaša organizacija'
      ? `${cleanName} — zamolba za podršku očuvanju hrvatske pisane baštine`
      : 'Zamolba za podršku očuvanju hrvatskih rodoslovlja i pisane baštine'

  const body = `${greeting}

${personalBridge}

Naše društvo sustavno istražuje i obrađuje hrvatska rodoslovlja, stare matične knjige i obiteljske arhive kako bi ostali sačuvani za buduće istraživače i građane. Zbog starosti i osjetljivosti izvornika, postojeća oprema više ne može pratiti opseg građe koju je potrebno digitalizirati.

📌 **Svrha donatorske akcije:**
Prikupljamo namjenska sredstva za **nabavu profesionalnih arhivskih skenera i računala za digitalizaciju** starih matičnih knjiga i rodoslovne građe, kako bismo ih trajno zaštitili od propadanja i učinili dostupnima budućim naraštajima.

Svaka Vaša podrška, neovisno o iznosu, izravno pomaže spašavanju ove vrijedne građe. Ako prepoznajete važnost našeg rada, srdačno Vas molimo da nas podržite uplatom prema podacima u nastavku (ili skeniranjem 2D barkoda za mobilno bankarstvo na dnu poruke).`

  return {
    subject: capitalizeRespectfulPronouns(normalizeOrganizationName(subject)),
    body: capitalizeRespectfulPronouns(normalizeOrganizationName(body)),
    personalization_note: `${note} (Predložak bez AI poziva)`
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
  temperature: number = 0.35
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
          signal: AbortSignal.timeout(30000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig,
          }),
        }),
      {
        label: `generate_email:${cleanModel}`,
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
      operation: 'generate_email',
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
      operation: 'generate_email',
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

  if (!apiKey) {
    return buildSmartFallbackEmail(lead, settings)
  }

  const facts = buildGroundedLeadFacts(lead)
  const cleanCustom = String(customInstruction || '').trim()

  const buildPrompt = (correctionIssues?: string[]) => `Uloga: Predstavnik neprofitne kulturne udruge Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”.
Zadatak: Napiši kratak, dostojanstven i činjenično utemeljen uvodni odlomak e-maila (točno 3 rečenice) kojim subjektu predstavljamo poveznicu između njihove djelatnosti i misije očuvanja hrvatske pisane baštine i rodoslovlja.

STROGA PRAVILA PROTIV HALUCINACIJA (OBAVEZNO POŠTOVATI):
1. ZABRANA LOKACIJA: NIKADA ne spominji grad, mjesto, općinu, županiju, regiju niti adresu subjekta (npr. ne piši „u Zagrebu”, „iz Splita”, „vašeg grada”, „dalmatinskog kraja” i sl.), OSIM ako to izričito nije zatraženo u polju „Posebna uputa administratora” ili ako je ime mjesta dio samog službenog naziva subjekta.
2. ZABRANA IZMIŠLJANJA ČINJENICA: Koristi ISKLJUČIVO podatke navedene ispod. Zabranjeno je izmišljati godine osnutka, broj godina poslovanja („već 20 godina”), „dugogodišnju/višedesetljetnu tradiciju”, nagrade, certifikate, projekte, klijente ili proizvode kojih nema u ulaznim podacima.
3. BEZ LAŽNE FAMILIJARNOSTI: Zabranjene su fraze poput „Prateći Vaš rad...”, „Već dugo pratimo...”, „Dobro znamo koliko...”. Obraćaj se pristojno, s uvažavanjem i realno.
4. AKO DJELATNOST NIJE NAVEDENA: Ako u polju „Provjereni podaci o djelatnosti” stoji da djelatnost nije detaljno potvrđena, NE nagađaj čime se subjekt bavi — osloni se isključivo na naziv i vrstu subjekta te zajedničku društvenu vrijednost očuvanja baštine.

Struktura odlomka (točno 3 rečenice, 45–75 riječi):
1. Poštovanje prema radu/djelatnosti subjekta (isključivo na temelju potvrđenih podataka ispod).
2. Prirodna poveznica između njihove odgovornosti/posvećenosti i misije digitalizacije starih matičnih knjiga i obiteljske povijesti.
3. Kratka poanta o trajnoj vrijednosti koju ostavljamo budućim naraštajima.

Obavezna stilska pravila:
- Jezik: isključivo hrvatski jezik (č, ć, ž, š, đ).
- Ton: kulturan, odmjeren, profesionalan, bez patetike i pretjerivanja.
- Puni naziv društva (kada se spominje): Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”.
- Sve zamjenice iz poštovanja (Vi, Vas, Vam, Vama, Vaš, Vaša, Vaše, Vašeg, Vašem, Vašu, Vašim, Vaših) OBAVEZNO pisati velikim početnim slovom!

Primjer dobrog tona (bez mjesta i bez izmišljenih tvrdnji):
"U poslovnom svijetu koji se oslanja na pouzdanost, preciznost i odgovornost prema ljudima, rad subjekta poput Vašeg predstavlja važan doprinos zajednici. Dok Vi svakodnevno gradite povjerenje u svom području rada, Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” posvećeno je očuvanju starih matičnih knjiga i obiteljskih zapisa od propadanja. Zajedničkim djelovanjem osiguravamo da pisana baština i povijesni identitet ostanu dostupni budućim naraštajima."

Provjereni ulazni podaci:
- Naziv subjekta: ${facts.cleanName}
- Vrsta subjekta: ${facts.entityLabel}
${lead.contact_person ? `- Odgovorna osoba: ${lead.contact_person}${lead.contact_role ? ` (${lead.contact_role})` : ''}` : '- Odgovorna osoba: nije navedena'}
- Provjereni podaci o djelatnosti: ${facts.hasVerifiedActivity ? facts.verifiedActivity : 'Detaljan opis djelatnosti nije naveden — ne nagađaj čime se subjekt bavi.'}
${cleanCustom ? `- Posebna uputa administratora: ${cleanCustom}` : ''}
${correctionIssues && correctionIssues.length > 0 ? `\nKRITIČNA ISPRAVKA PRETHODNOG NACRTA — ukloni sve sljedeće pogreške:\n- ${correctionIssues.join('\n- ')}\n` : ''}
Vrati isključivo valjani JSON objekt:
{
  "subject": "Kratak, pristojan naslov maila s nazivom ${facts.cleanName} (bez navođenja mjesta/grada)",
  "personalized_intro": "Točno 3 rečenice (45–75 riječi), bez navodnika i bez spominjanja mjesta/gradova",
  "personalization_note": "Kratka bilješka administratoru što je korišteno iz provjerenih podataka"
}`

  const executePrompt = async (promptText: string, temp: number) => {
    let response = await callGeminiGenerate(apiKey, model, promptText, options, temp)
    if ([503, 404].includes(response.status)) {
      const fallbackList = ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-2.5-flash', 'gemini-1.5-flash']
      for (const fbModel of fallbackList) {
        if (fbModel === model) continue
        try {
          const fbRes = await callGeminiGenerate(apiKey, fbModel, promptText, options, temp)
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

    let intro = ''
    let subj = `${facts.cleanName} — zamolba za podršku očuvanju hrvatske pisane baštine`
    let note = 'Generirano iz provjerenih podataka subjekta.'

    try {
      const parsed = JSON.parse(rawText)
      intro = (parsed.personalized_intro || parsed.body || '').trim()
      if (parsed.subject) subj = String(parsed.subject).trim()
      if (parsed.personalization_note) note = String(parsed.personalization_note).trim()
    } catch {
      intro = rawText.replace(/```json|```/g, '').trim()
    }
    return { intro, subj, note }
  }

  let draft = await executePrompt(buildPrompt(), 0.35)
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
      if (recheck.valid) {
        draft = corrected
        validation = recheck
      } else {
        draft = corrected
        validation = recheck
      }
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

  const introText = draft.intro
  const subjectText = draft.subj
  const noteText = draft.note

  const greeting = buildGreeting(lead)
  const introMentionsVitezovic = /Pavao\s+Ritter\s+Vitezovi[ćc]/i.test(introText)
  const missionParagraph = introMentionsVitezovic
    ? 'Sustavno istražujemo i obrađujemo hrvatska rodoslovlja, stare matične knjige i obiteljske arhive kako bi ostali sačuvani za buduće istraživače.'
    : 'Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” sustavno istražuje i obrađuje hrvatska rodoslovlja, stare matične knjige i obiteljske arhive kako bi ostali sačuvani za buduće istraživače.'

  const fullBody = `${greeting}

${introText}

${missionParagraph}

📌 **Svrha donatorske akcije:**
Prikupljamo namjenska sredstva za **nabavu profesionalnih arhivskih skenera i računala za digitalizaciju** starih matičnih knjiga i rodoslovne građe, kako bismo ih trajno zaštitili od propadanja i omogućili budućim naraštajima jednostavno pronalaženje svojih korijena.

Svaka Vaša podrška, neovisno o iznosu, izravno pomaže spašavanju ove vrijedne građe. Ako prepoznajete vrijednost ovog cilja, od srca Vas molimo da nas podržite uplatom prema podacima u nastavku (ili jednostavnim skeniranjem 2D barkoda za mobilno bankarstvo).`

  return {
    subject: capitalizeRespectfulPronouns(normalizeOrganizationName(subjectText)),
    body: capitalizeRespectfulPronouns(normalizeOrganizationName(fullBody)),
    personalization_note: `${noteText} [Provjereno · Model: ${model}]`,
    used_model: model
  }
}
