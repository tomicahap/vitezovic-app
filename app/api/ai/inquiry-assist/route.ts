import { NextRequest, NextResponse } from 'next/server'
import { ResearchInquiriesDB, getAppDb } from '@/lib/database'
import { getVerifiedSession } from '@/lib/session-auth'
import {
  getInquiryPermissions,
  getInquiryStatusCategory,
  isInquiryAssignedToUser,
} from '@/lib/inquiry-permissions'
import { getInquiryWaitingDays } from '@/lib/inquiry-grouping'
import { getAiCache, setAiCache, callGeminiJson } from '@/lib/ai-assistant-server'
import { getGeminiQuotaGuard } from '@/lib/mailcrawl/usage'
import { formatDateDMY } from '@/lib/utils'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function buildFallbackSummary(inq: any) {
  const txt = String(inq.inquiry_text || '').trim()
  const firstLines = txt
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(' ')
    .slice(0, 260)

  const findings =
    [inq.researcher_response, inq.actions_taken, inq.research_result]
      .map((v) => String(v || '').trim())
      .filter(Boolean)
      .join(' | ') || 'Još nema upisanih istraživačkih nalaza u kartonu predmeta.'

  const stage = getInquiryStatusCategory(inq.status)
  const nextStep =
    stage === 'zaprimljeno'
      ? 'Dodijeliti predmet odgovarajućem istraživaču ili zatražiti pojašnjenje od podnositelja.'
      : stage === 'uradu'
      ? inq.research_result
        ? 'Provjeriti završni nalaz s podnositeljem i po potvrdi zatvoriti predmet.'
        : 'Nastaviti arhivsku/matičnu provjeru i evidentirati poduzete radnje u karton.'
      : 'Predmet je zatvoren.'

  return {
    whatIsRequested: `${inq.subject || 'Rodoslovni upit'} — ${firstLines || 'bez dodatnog opisa'}.`,
    findingsSoFar: findings.slice(0, 350),
    nextRecommendedStep: nextStep,
  }
}

function buildFallbackDraft(inq: any, draftType: string) {
  const name = String(inq.requester_name || 'Poštovani/a').trim()
  const subjectBase = String(inq.subject || `Predmet #${inq.id}`).trim()

  if (draftType === 'status_check') {
    return {
      subject: `Provjera statusa istraživačkog upita #${inq.id}: ${subjectBase}`,
      body: `Poštovani/a ${name},\n\njavljamo Vam se u vezi Vašeg rodoslovnog upita zaprimljenog ${formatDateDMY(
        inq.inquiry_date
      )} na temu „${subjectBase}”.\n\nMolimo Vas da nam kratko potvrdite je li Vam ovaj upit i dalje aktualan te jeste li u međuvremenu prikupili kakve dodatne podatke o precima koji bi nam pomogli u daljnjoj obradi.\n\nSrdačan pozdrav,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`,
    }
  }

  if (draftType === 'request_more_info') {
    return {
      subject: `Dopuna podataka za upit #${inq.id}: ${subjectBase}`,
      body: `Poštovani/a ${name},\n\nhvala Vam na upitu „${subjectBase}”. Kako bismo mogli nastaviti točno pretraživanje matičnih knjiga i arhivske građe, molimo Vas da nam dostavite dodatne podatke ako ih posjedujete (točnije godine ili desetljeća rođenja/vjenčanja, naziv župe ili mjesta podrijetla te imena roditelja tražene osobe).\n\nSrdačan pozdrav,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`,
    }
  }

  const findings =
    String(inq.research_result || inq.researcher_response || inq.actions_taken || '').trim() ||
    '[Upišite sažetak dosadašnjih nalaza]'

  return {
    subject: `Izvješće o istraživanju #${inq.id}: ${subjectBase}`,
    body: `Poštovani/a ${name},\n\ndostavljamo Vam dosadašnji pregled rezultata u vezi Vašeg upita „${subjectBase}”:\n\n${findings}\n\nAko imate dodatnih pitanja ili napomena, slobodno odgovorite na ovu poruku.\n\nSrdačan pozdrav,\nHrvatsko rodoslovno društvo „Pavao Ritter Vitezović”`,
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = getVerifiedSession(request)
    if (!session) {
      return NextResponse.json({ error: 'Niste prijavljeni.' }, { status: 401 })
    }

    const body = await request.json().catch(() => ({}))
    const inquiryId = Number(body?.inquiryId)
    const action = String(body?.action || 'summarize').trim()
    const draftType = String(body?.draftType || 'research_update').trim()
    const forceRefresh = Boolean(body?.forceRefresh)

    if (!Number.isFinite(inquiryId) || inquiryId <= 0) {
      return NextResponse.json({ error: 'Neispravan ID predmeta.' }, { status: 400 })
    }

    const raw = ResearchInquiriesDB.get(inquiryId)
    if (!raw) {
      return NextResponse.json({ error: 'Predmet nije pronađen.' }, { status: 404 })
    }

    const roleLower = String(session.role || '').trim().toLowerCase()
    if (roleLower !== 'admin' && roleLower !== 'moderator') {
      const db = getAppDb()
      let member: any = null
      if (roleLower === 'external') {
        member = db
          .prepare('SELECT id, name, email FROM external_users WHERE id = ? LIMIT 1')
          .get(Number(session.id))
      } else {
        member = db
          .prepare('SELECT * FROM members WHERE id = ? LIMIT 1')
          .get(Number(session.id))
      }
      if (!member) {
        return NextResponse.json({ error: 'Pristup odbijen.' }, { status: 403 })
      }
      const userObj = { ...member, role: roleLower }
      const perms = getInquiryPermissions(userObj)
      const isMine = isInquiryAssignedToUser(raw, userObj)
      if (!perms.canViewAny && !isMine) {
        return NextResponse.json(
          { error: 'Nemate ovlast pristupa ovom predmetu.' },
          { status: 403 }
        )
      }
    }

    const stalledDays = getInquiryWaitingDays(raw.updated_at || raw.inquiry_date || raw.created_at)

    if (action === 'summarize') {
      const versionStamp = String(raw.updated_at || raw.inquiry_date || '0')
      const cacheKey = `inquiry_summary:${inquiryId}:${versionStamp}`
      if (!forceRefresh) {
        const cached = getAiCache<any>(cacheKey)
        if (cached?.payload) {
          return NextResponse.json({
            ...cached.payload,
            stalledDays,
            fromCache: true,
            quota: getGeminiQuotaGuard('operational'),
          })
        }
      }

      const fallback = buildFallbackSummary(raw)
      const prompt = `Ti si iskusni rodoslovni istraživač Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”.
Na temelju ISKLJUČIVO dostavljenih podataka o istraživačkom predmetu napravi kratak, pregledan i činjeničan sažetak na hrvatskom jeziku. NE izmišljaj datume, župe ni nalaze kojih nema u tekstu.

Vrati JSON objekt oblika:
{
  "whatIsRequested": "2-3 rečenice što stranka traži (imena, prezimena, mjesta, godine iz upita)",
  "findingsSoFar": "1-3 rečenice što je dosad napravljeno/pronađeno ili jasno da još nema nalaza",
  "nextRecommendedStep": "1 konkretan sljedeći korak za istraživača ili tajništvo"
}

PREDMET #${inquiryId}:
- Podnositelj: ${raw.requester_name}
- Datum zaprimanja: ${formatDateDMY(raw.inquiry_date)}
- Status: ${raw.status}
- Istraživač: ${raw.assigned_to_name || 'Nije dodijeljen'}
- Tema: ${raw.subject}
- Tekst upita i dopuna: ${String(raw.inquiry_text || '').slice(0, 3500)}
- Odgovor/bilješke istraživača: ${String(raw.researcher_response || '').slice(0, 1200)}
- Poduzete radnje: ${String(raw.actions_taken || '').slice(0, 1200)}
- Prikupljeni dokumenti: ${String(raw.collected_documents || '').slice(0, 800)}
- Rezultat istraživanja: ${String(raw.research_result || '').slice(0, 1200)}
- Interne napomene: ${String(raw.notes || '').slice(0, 800)}`

      const aiRes = await callGeminiJson<any>({
        operation: 'inquiry_summary',
        prompt,
        priority: 'operational',
        temperature: 0.2,
      })

      const resultPayload = aiRes.ok
        ? {
            whatIsRequested: String(aiRes.data?.whatIsRequested || fallback.whatIsRequested),
            findingsSoFar: String(aiRes.data?.findingsSoFar || fallback.findingsSoFar),
            nextRecommendedStep: String(
              aiRes.data?.nextRecommendedStep || fallback.nextRecommendedStep
            ),
            fromFallback: false,
            model: aiRes.model,
          }
        : {
            ...fallback,
            fromFallback: true,
            model: 'deterministic',
          }

      setAiCache(cacheKey, 'inquiry_summary', resultPayload, resultPayload.model)

      return NextResponse.json({
        ...resultPayload,
        stalledDays,
        fromCache: false,
        quota: aiRes.quota,
      })
    }

    if (action === 'draft_reply') {
      const fb = buildFallbackDraft(raw, draftType)
      const draftInstruction =
        draftType === 'status_check'
          ? 'Napiši kratku, pristojnu poruku za provjeru statusa (je li upit i dalje aktualan i ima li novih podataka).'
          : draftType === 'request_more_info'
          ? 'Napiši ljubaznu molbu podnositelju za dopunu podataka potrebnih za pretragu (mjesto/župa, okvirne godine, roditelji).'
          : 'Napiši jasan i dostojanstven nacrt odgovora s pregledom dosadašnjih nalaza isključivo iz upisanih bilješki i rezultata.'

      const prompt = `Ti si istraživač Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović”.
${draftInstruction}

STROGA PRAVILA:
- Koristi isključivo činjenice iz podataka predmeta; ako neki nalaz ne postoji, NE izmišljaj ga.
- Datume piši u formatu DD/MM/YYYY.
- Bez emojija i Markdown oznaka.
- Vrati JSON objekt oblika {"subject": "...", "body": "..."}.

PODACI PREDMETA #${inquiryId}:
- Podnositelj: ${raw.requester_name}
- Tema: ${raw.subject}
- Datum zaprimanja: ${formatDateDMY(raw.inquiry_date)}
- Tekst upita: ${String(raw.inquiry_text || '').slice(0, 2200)}
- Nalazi / bilješke: ${String(raw.research_result || raw.researcher_response || raw.actions_taken || '').slice(0, 1800)}`

      const aiRes = await callGeminiJson<{ subject?: string; body?: string }>({
        operation: `inquiry_draft_${draftType}`,
        prompt,
        priority: 'operational',
        temperature: 0.3,
      })

      return NextResponse.json({
        subject: aiRes.ok && aiRes.data?.subject ? String(aiRes.data.subject) : fb.subject,
        body: aiRes.ok && aiRes.data?.body ? String(aiRes.data.body) : fb.body,
        fromFallback: !aiRes.ok,
        model: aiRes.ok ? aiRes.model : 'deterministic',
        quota: aiRes.quota,
      })
    }

    return NextResponse.json({ error: 'Nepoznata akcija AI pomoćnika.' }, { status: 400 })
  } catch (err: any) {
    console.error('[Inquiry AI Assist API] Error:', err)
    return NextResponse.json(
      { error: err?.message || 'Greška pri radu AI pomoćnika za istraživanja.' },
      { status: 500 }
    )
  }
}
