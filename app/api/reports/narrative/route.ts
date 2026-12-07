import { NextRequest, NextResponse } from 'next/server'
import { requireReportsAccess } from '@/lib/report-auth-server'
import { getCampaignSettings } from '@/lib/mailcrawl/db'
import { enqueueGeminiRequest, getGeminiRateLimiter } from '@/lib/mailcrawl/gemini-rate-limiter'
import { recordApiUsage } from '@/lib/mailcrawl/usage'
import { formatDateDMY } from '@/lib/utils'

export const dynamic = 'force-dynamic'

function buildDeterministicNarrative(
  startDate: string,
  endDate: string,
  reportData: any,
  templateLabel: string
): string {
  const s = reportData?.summary || {}
  const dmyStart = formatDateDMY(startDate)
  const dmyEnd = formatDateDMY(endDate)

  const newMem = Number(s.newMembersCount || 0)
  const reactMem = Number(s.reactivatedMembersCount || 0)
  const activeMem = Number(s.activeMembers || 0)
  const payCount = Number(s.paymentsCount || 0)
  const payTotal = Number(s.paymentsTotalAmount || 0).toFixed(2)
  const collRate = Number(s.collectionRatePct || 0)
  const donCount = Number(s.donationsCount || 0)
  const donTotal = Number(s.donationsTotalAmount || 0).toFixed(2)
  const totalRev = Number(s.totalRevenue || 0).toFixed(2)
  const meetingsCount = Number(s.meetingsCount || 0)
  const lecturesCount = Number(s.lecturesCount || 0)
  const attendeesTotal = Number(s.eventsTotalAttendees || 0)
  const inqRecv = Number(s.inquiriesCount || 0)
  const inqClosed = Number(s.inquiriesClosedInPeriodCount || 0)
  const fbAvg = Number(s.feedbackOverallAverage || 0)
  const newBooks = Number(s.newBooksCount || 0)
  const newJournals = Number(s.newJournalsCount || 0)
  const activeProj = Number(s.activeProjectsCount || 0)
  const archCount = Number(s.archiveContactedInPeriodCount || 0)

  const p1 = `U izvještajnom razdoblju od ${dmyStart} do ${dmyEnd} (${templateLabel || 'Opće izvješće o radu'}) Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” nastavilo je s redovitim programskim, istraživačkim i organizacijskim aktivnostima. Na kraju razdoblja u matici je evidentirano ${activeMem} aktivnih članova, a u promatranom razdoblju upisano je ${newMem} novih te ponovno aktivirano ${reactMem} članova.`

  const p2 = `Na financijskom planu zaprimljeno je ${payCount} uplata članarina u ukupnom iznosu od ${payTotal} EUR (naplativost ${collRate}%), dok je kroz ${donCount} evidentiranih donacija prikupljeno ${donTotal} EUR, čime ukupni ostvareni prihodi razdoblja iznose ${totalRev} EUR. U programskom dijelu održano je ${meetingsCount} sjednica i ${lecturesCount} predavanja s ukupno ${attendeesTotal} zabilježenih sudionika, uz aktivan rad na ${activeProj} projekata.`

  const p3Parts: string[] = [
    `Na području rodoslovnih istraživanja zaprimljeno je ${inqRecv} novih upita te završeno ${inqClosed} predmeta`,
  ]
  if (fbAvg > 0) {
    p3Parts.push(`uz prosječnu ocjenu zadovoljstva korisnika od ${fbAvg}/5`)
  }
  if (newBooks > 0 || newJournals > 0) {
    p3Parts.push(`fond knjižnice obogaćen je s ${newBooks} knjiga i ${newJournals} časopisa`)
  }
  if (archCount > 0) {
    p3Parts.push(`a u modulu Arhiv kontaktirano je ${archCount} članova radi prikupljanja građe`)
  }
  const p3 = `${p3Parts.join(', ')}. Sva tijela i evidencije Društva nastavila su uredno ispunjavati statutarne zadaće.`

  return `${p1}\n\n${p2}\n\n${p3}`
}

export async function POST(request: NextRequest) {
  try {
    const auth = requireReportsAccess(request)
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status })
    }

    const body = await request.json()
    const {
      startDate,
      endDate,
      reportData,
      templateLabel = 'Opće izvješće o radu',
    } = body || {}

    if (!startDate || !endDate || !reportData) {
      return NextResponse.json(
        { error: 'Nedostaju podaci izvješća ili raspon datuma.' },
        { status: 400 }
      )
    }

    const fallbackText = buildDeterministicNarrative(startDate, endDate, reportData, templateLabel)

    let campaignSettings: any = {}
    try {
      campaignSettings = getCampaignSettings()
    } catch {}

    const apiKey = String(
      campaignSettings?.gemini_api_key || process.env.GEMINI_API_KEY || ''
    ).trim()
    const model = String(campaignSettings?.gemini_model || 'gemini-flash-latest')
      .replace(/^models\//, '')
      .trim()

    if (!apiKey) {
      return NextResponse.json({
        narrative: fallbackText,
        fromFallback: true,
        usedModel: 'deterministic-summary',
      })
    }

    getGeminiRateLimiter().configureFromRpm(
      Number(campaignSettings?.quota_gemini_rpm_limit || 10)
    )

    const s = reportData.summary || {}
    const d = reportData.details || {}
    const facts = {
      razdoblje: `${formatDateDMY(startDate)} – ${formatDateDMY(endDate)}`,
      predlozak: templateLabel,
      clanstvo: {
        ukupno: s.totalMembers || 0,
        aktivni: s.activeMembers || 0,
        duznici: s.overdueMembers || 0,
        neaktivni: s.inactiveExpelledMembers || 0,
        noviURazdoblju: s.newMembersCount || 0,
        reaktiviraniURazdoblju: s.reactivatedMembersCount || 0,
      },
      financije: {
        brojUplataClanarina: s.paymentsCount || 0,
        iznosClanarinaEur: s.paymentsTotalAmount || 0,
        naplativostPosto: s.collectionRatePct || 0,
        podsjetnici1Faza: s.firstPaymentRemindersSent || 0,
        podsjetnici2Faza: s.secondPaymentRemindersSent || 0,
        konverzijaNakonPodsjetnikaPosto: d?.paymentReminders?.conversionRatePct || 0,
        brojDonacija: s.donationsCount || 0,
        iznosDonacijaEur: s.donationsTotalAmount || 0,
        ukupniPrihodEur: s.totalRevenue || 0,
        ciljKampanjeEur: d?.donationsCampaign?.campaignTargetEur || 0,
        ostvarenjeCiljaPosto: d?.donationsCampaign?.targetProgressPct || 0,
      },
      program: {
        sjednice: s.meetingsCount || 0,
        prisutniNaSjednicama: s.meetingsTotalAttendees || 0,
        predavanja: s.lecturesCount || 0,
        prisutniNaPredavanjima: s.lecturesTotalAttendees || 0,
        aktivniProjekti: s.activeProjectsCount || 0,
        glasovanja: s.votesCount || 0,
      },
      istrazivanjaIKnjiznica: {
        zaprimljeniUpiti: s.inquiriesCount || 0,
        zatvoreniUpitiURazdoblju: s.inquiriesClosedInPeriodCount || 0,
        prosjecnoDanaRjesavanja: s.avgResolutionDays ?? null,
        ocjenaZadovoljstva: s.feedbackOverallAverage || 0,
        noveKnjige: s.newBooksCount || 0,
        noviCasopisi: s.newJournalsCount || 0,
        digitaliziranoKnjigaUkupno: d?.libraryStats?.digitizedBooksCount || 0,
      },
      arhivIUpravljanje: {
        kontaktiranoUArhivu: s.archiveContactedInPeriodCount || 0,
        obavijestiTijelima: s.boardAnnouncementsCount || 0,
        mandatiPredIstekom: s.expiringMandatesCount || 0,
      },
    }

    const prompt = `Ti si tajnik Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”.
Na temelju ISKLJUČIVO sljedećih provjerenih brojki iz sustava napiši formalan, sažet, jasan i dostojanstven uvodni narativni sažetak za zapisnik Skupštine / Upravnog odbora (točno 3 odlomka na hrvatskom književnom jeziku).

STROGA PRAVILA:
- Koristi isključivo činjenice i brojke iz dostavljenog JSON-a; NE izmišljaj ništa.
- Sve datume piši u formatu DD/MM/YYYY.
- Bez naslova, bez nabrajanja s točkama, bez emojija i bez Markdown oznaka (** ili #).
- Vrati JSON objekt oblika {"narrative": "..."}.

PODACI IZVJEŠĆA:
${JSON.stringify(facts, null, 2)}`

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`

      const payload: Record<string, any> = {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.3,
          responseMimeType: 'application/json',
        },
      }
      if (/(?:2\.5|3\.|gemini-3|flash)/i.test(model)) {
        payload.generationConfig.thinkingConfig = { thinkingBudget: 0 }
      }

      const res = await enqueueGeminiRequest(
        () =>
          fetch(url, {
            method: 'POST',
            signal: AbortSignal.timeout(25000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          }),
        { label: 'report_narrative' }
      )

      if (!res.ok) {
        recordApiUsage({
          provider: 'gemini',
          operation: 'report_narrative',
          model,
          statusCode: res.status,
          success: false,
          errorMessage: `HTTP ${res.status}`,
        })
        return NextResponse.json({
          narrative: fallbackText,
          fromFallback: true,
          usedModel: 'deterministic-summary',
        })
      }

      const json = await res.json()
      const usageMeta = json?.usageMetadata || {}
      recordApiUsage({
        provider: 'gemini',
        operation: 'report_narrative',
        model,
        inputTokens: Number(usageMeta.promptTokenCount || 0),
        outputTokens: Number(usageMeta.candidatesTokenCount || 0),
        statusCode: 200,
        success: true,
      })

      const rawText = String(json?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim()
      const cleaned = rawText.replace(/```json|```/gi, '').trim()
      let parsedNarrative = ''
      try {
        const parsed = JSON.parse(cleaned)
        parsedNarrative = String(parsed?.narrative || '').trim()
      } catch {
        parsedNarrative = cleaned
      }

      if (!parsedNarrative || parsedNarrative.length < 40) {
        return NextResponse.json({
          narrative: fallbackText,
          fromFallback: true,
          usedModel: 'deterministic-summary',
        })
      }

      return NextResponse.json({
        narrative: parsedNarrative,
        fromFallback: false,
        usedModel: model,
      })
    } catch {
      return NextResponse.json({
        narrative: fallbackText,
        fromFallback: true,
        usedModel: 'deterministic-summary',
      })
    }
  } catch (err: any) {
    console.error('[Report Narrative API] Error:', err)
    return NextResponse.json(
      { error: err?.message || 'Greška pri generiranju sažetka izvješća.' },
      { status: 500 }
    )
  }
}
