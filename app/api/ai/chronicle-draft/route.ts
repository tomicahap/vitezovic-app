import { NextRequest, NextResponse } from "next/server";
import { requireModuleAccess } from "@/lib/module-auth-server";
import { callGeminiJson, getAiCache, setAiCache } from "@/lib/ai-assistant-server";
import crypto from "crypto";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const auth = requireModuleAccess(request, "chronicle");
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await request.json();
    const periodLabel = String(body?.periodLabel || "Odabrano razdoblje").trim();
    const summaryText = String(body?.summaryText || "").trim();
    const tone = body?.tone === "newsletter" ? "newsletter" : "formal";
    const forceRefresh = Boolean(body?.forceRefresh);

    if (!summaryText) {
      return NextResponse.json({ error: "Nedostaje sadržaj Ljetopisa za sažimanje." }, { status: 400 });
    }

    const snippet = summaryText.slice(0, 12000);
    const hash = crypto
      .createHash("sha1")
      .update(`${periodLabel}|${tone}|${snippet.length}|${snippet.slice(0, 2000)}`)
      .digest("hex")
      .slice(0, 14);
    const cacheKey = `chronicle_draft:${hash}`;

    if (!forceRefresh) {
      const cached = getAiCache<{
        title: string;
        intro: string;
        sections: Array<{ heading: string; body: string }>;
        closing: string;
      }>(cacheKey);
      if (cached?.payload?.intro) {
        return NextResponse.json({
          success: true,
          cached: true,
          usedFallback: false,
          model: cached.model,
          draft: cached.payload,
        });
      }
    }

    const fallbackDraft = {
      title: `Kronika rada Hrvatskog rodoslovnog društva „Pavao Ritter Vitezović” (${periodLabel})`,
      intro: `U razdoblju ${periodLabel} Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” nastavilo je sustavni rad na očuvanju rodoslovne baštine, povezivanju članova, istraživanju arhivske građe i javnoj promociji rodoslovlja.`,
      sections: [
        {
          heading: "Sažetak zabilježenih aktivnosti",
          body: summaryText
            .split(/\r?\n/)
            .filter((l) => l.trim().length > 0)
            .slice(0, 18)
            .join("\n"),
        },
      ],
      closing:
        "Ostvareni rezultati u promatranom razdoblju čine čvrst temelj za daljnji razvoj projekata, digitalizaciju knjižnične građe i podršku istraživačima u Hrvatskoj i iseljeništvu.",
    };

    const styleInstruction =
      tone === "newsletter"
        ? "topao, čitak i pregledan stil prikladan za godišnji bilten ili objavu na mrežnim stranicama Društva"
        : "svečan, argumentiran, arhivsko-kroničarski stil prikladan za godišnji Ljetopis i skupštinu Društva";

    const prompt = `Ti si kroničar i urednik izdanja Hrvatskog rodoslovnog društva "Pavao Ritter Vitezović".
Na temelju sirovog kronološkog ispisa iz baze Društva za razdoblje "${periodLabel}", napiši uređenu, povezanu narativnu cjelinu (tekst za Ljetopis) na hrvatskom jeziku.
Koristi ${styleInstruction}.

PRAVILA:
1. Oslanjaj se ISKLJUČIVO na činjenice, brojke, datume i imena prisutna u ulaznom tekstu — nemoj izmišljati događaje niti brojke.
2. Grupiraj povezane događaje u smislene tematske odlomke (upravljanje i sjednice, predavanja i stručni rad, projekti i istraživanja, članstvo i baština).
3. Piši tečnim hrvatskim standardnim jezikom.

ULAZNI PODACI LJETOPISA:
${snippet}

Vrati ISKLJUČIVO valjani JSON:
{
  "title": "Naslov teksta Ljetopisa",
  "intro": "Uvodni odlomak (2-4 rečenice)",
  "sections": [
    { "heading": "Podnaslov tematske cjeline", "body": "Povezani tekst odlomka" }
  ],
  "closing": "Zaključni osvrt"
}`;

    const gemini = await callGeminiJson<{
      title?: string;
      intro?: string;
      sections?: Array<{ heading?: string; body?: string }>;
      closing?: string;
    }>({
      operation: "chronicle_narrative_draft",
      prompt,
      temperature: 0.35,
      priority: "operational",
    });

    if (gemini.ok && gemini.data?.intro) {
      const draft = {
        title: String(gemini.data.title || fallbackDraft.title).trim(),
        intro: String(gemini.data.intro || "").trim(),
        sections: Array.isArray(gemini.data.sections)
          ? gemini.data.sections
              .map((s) => ({
                heading: String(s?.heading || "").trim(),
                body: String(s?.body || "").trim(),
              }))
              .filter((s) => s.heading || s.body)
          : fallbackDraft.sections,
        closing: String(gemini.data.closing || fallbackDraft.closing).trim(),
      };
      setAiCache(cacheKey, "chronicle_draft", draft, gemini.model);
      return NextResponse.json({
        success: true,
        cached: false,
        usedFallback: false,
        model: gemini.model,
        quota: gemini.quota,
        draft,
      });
    }

    return NextResponse.json({
      success: true,
      cached: false,
      usedFallback: true,
      fallbackReason: gemini.ok ? undefined : gemini.reason,
      quota: gemini.quota,
      draft: fallbackDraft,
    });
  } catch (error: any) {
    console.error("[AI Chronicle Draft] Greška:", error);
    return NextResponse.json(
      { error: error?.message || "Greška pri pripremi narativa za Ljetopis." },
      { status: 500 }
    );
  }
}
