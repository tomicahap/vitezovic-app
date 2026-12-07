import { NextRequest, NextResponse } from "next/server";
import { requireModuleAccess } from "@/lib/module-auth-server";
import { callGeminiJson, getAiCache, setAiCache } from "@/lib/ai-assistant-server";
import { formatDateDMY } from "@/lib/utils";
import crypto from "crypto";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const auth = requireModuleAccess(request, "meetings", { requireEdit: true });
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await request.json();
    const meetingId = Number(body?.meetingId || 0);
    const title = String(body?.title || "Sjednica Društva").trim();
    const date = String(body?.date || "").trim();
    const location = String(body?.location || "").trim();
    const agenda = Array.isArray(body?.agenda) ? body.agenda : [];
    const attendees = Array.isArray(body?.attendees) ? body.attendees : [];
    const polls = Array.isArray(body?.polls) ? body.polls : [];
    const roughNotes = String(body?.roughNotes || "").trim();
    const forceRefresh = Boolean(body?.forceRefresh);

    const dateFormatted = formatDateDMY(date, date || formatDateDMY(new Date()));

    const agendaLines = agenda.map((a: any, i: number) => {
      const text = typeof a === "string" ? a : String(a?.text || a?.title || "").trim();
      const done = Boolean(a?.completed);
      return `${i + 1}. ${text}${done ? " [usvojeno/obrađeno]" : ""}`;
    });

    const attendeeNames = attendees.map((a: any) => String(a || "").trim()).filter(Boolean);
    const pollLines = polls.map((p: any) => String(p?.question || p?.title || "").trim()).filter(Boolean);

    const payloadSig = JSON.stringify({
      title,
      dateFormatted,
      location,
      agendaLines,
      attendeeNames,
      pollLines,
      roughNotes: roughNotes.slice(0, 1200),
    });
    const hash = crypto.createHash("sha1").update(payloadSig).digest("hex").slice(0, 14);
    const cacheKey = `meeting_minutes:${meetingId || "draft"}:${hash}`;

    if (!forceRefresh) {
      const cached = getAiCache<{ minutes: string }>(cacheKey);
      if (cached?.payload?.minutes) {
        return NextResponse.json({
          success: true,
          cached: true,
          usedFallback: false,
          model: cached.model,
          minutes: cached.payload.minutes,
        });
      }
    }

    const fallbackMinutes = `ZAPISNIK
sa sjednice: ${title}
Datum održavanja: ${dateFormatted}${location ? `\nMjesto održavanja: ${location}` : ""}

PRISUTNI:
${attendeeNames.length > 0 ? attendeeNames.map((n: string) => `- ${n}`).join("\n") : "- Prema priloženoj evidenciji prisutnosti"}

DNEVNI RED I TIJEK SJEDNICE:
${agendaLines.length > 0 ? agendaLines.map((line: string) => `${line}\n   Zaključak: [Dopuniti raspravu i usvojeni zaključak]`).join("\n\n") : "1. Otvaranje sjednice i pregled tekućih aktivnosti Društva\n2. Zaključci i zaduženja"}
${pollLines.length > 0 ? `\nPROVEDENA GLASOVANJA:\n${pollLines.map((q: string) => `- ${q}`).join("\n")}\n` : ""}${roughNotes ? `\nRADNE BILJEŠKE S RASPRAVE:\n${roughNotes}\n` : ""}
ZAVRŠETAK SJEDNICE:
Sjednica je zaključena po iscrpljenju dnevnog reda.

Zapisničar: ______________________
Predsjednik/Voditelj sjednice: ______________________`;

    const prompt = `Ti si tajnik i zapisničar Hrvatskog rodoslovnog društva "Pavao Ritter Vitezović".
Na temelju podataka sa sjednice i eventualnih grubih bilješki sastavi formalan, pregledan i uredan nacrt Zapisnika na hrvatskom jeziku.

PODACI O SJEDNICI:
- Naziv sjednice: ${title}
- Datum: ${dateFormatted}
- Mjesto: ${location || "Nije navedeno"}
- Prisutni (${attendeeNames.length}): ${attendeeNames.join(", ") || "Nisu pojedinačno upisani"}
- Točke dnevnog reda:
${agendaLines.join("\n") || "Nema unesenih točaka"}
- Povezana glasovanja/ankete:
${pollLines.join("\n") || "Nema"}
- Postojeće bilješke / grubi tekst:
${roughNotes || "Nema dodatnih bilješki"}

PRAVILA:
1. Ne izmišljaj glasove, odluke ni ljude koji nisu navedeni — gdje nedostaje ishod rasprave, stavi jasnu oznaku [Dopuniti zaključak].
2. Formatiraj zapisnik s jasnim odjeljcima: Zaglavlje, Prisutni, Dnevni red, Rasprava i zaključci po točkama, Završetak i mjesta za potpis.
3. Piši čistim tekstom (bez Markdown zvjezdica ** i #), prikladnim za polje Zapisnik i PDF izvoz.

Vrati ISKLJUČIVO valjani JSON objekt:
{
  "minutes": "Cjelovit tekst zapisnika"
}`;

    const gemini = await callGeminiJson<{ minutes?: string }>({
      operation: "meeting_minutes_draft",
      prompt,
      temperature: 0.25,
      priority: "operational",
    });

    if (gemini.ok && gemini.data?.minutes) {
      const minutes = String(gemini.data.minutes).trim();
      setAiCache(cacheKey, "meeting_minutes", { minutes }, gemini.model);
      return NextResponse.json({
        success: true,
        cached: false,
        usedFallback: false,
        model: gemini.model,
        quota: gemini.quota,
        minutes,
      });
    }

    return NextResponse.json({
      success: true,
      cached: false,
      usedFallback: true,
      fallbackReason: gemini.ok ? undefined : gemini.reason,
      quota: gemini.quota,
      minutes: fallbackMinutes,
    });
  } catch (error: any) {
    console.error("[AI Meeting Minutes] Greška:", error);
    return NextResponse.json(
      { error: error?.message || "Greška pri izradi nacrta zapisnika." },
      { status: 500 }
    );
  }
}
