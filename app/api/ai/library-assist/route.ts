import { NextRequest, NextResponse } from "next/server";
import { requireModuleAccess } from "@/lib/module-auth-server";
import { callGeminiJson, getAiCache, setAiCache } from "@/lib/ai-assistant-server";
import { formatDateDMY } from "@/lib/utils";
import crypto from "crypto";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const auth = requireModuleAccess(request, "library", { requireEdit: true });
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await request.json();
    const action = String(body?.action || "");

    if (action === "catalog_image") {
      const imageBase64Raw = String(body?.imageBase64 || "").trim();
      const mimeTypeInput = String(body?.mimeType || "image/jpeg").trim();

      if (!imageBase64Raw) {
        return NextResponse.json(
          { error: "Nedostaje fotografija korica ili impresuma knjige." },
          { status: 400 }
        );
      }

      // Podrži data URL ili čisti base64
      let mimeType = mimeTypeInput;
      let cleanBase64 = imageBase64Raw;
      const dataUrlMatch = imageBase64Raw.match(/^data:([^;]+);base64,(.+)$/);
      if (dataUrlMatch) {
        mimeType = dataUrlMatch[1];
        cleanBase64 = dataUrlMatch[2];
      }

      if (cleanBase64.length > 8_000_000) {
        return NextResponse.json(
          { error: "Fotografija je prevelika (maksimalno ~6 MB)." },
          { status: 400 }
        );
      }

      const imgHash = crypto.createHash("sha1").update(cleanBase64.slice(0, 4096) + cleanBase64.length).digest("hex");
      const cacheKey = `library_vision:${imgHash}`;
      const cached = getAiCache<any>(cacheKey);
      if (cached) {
        return NextResponse.json({
          success: true,
          cached: true,
          model: cached.model,
          metadata: cached.payload,
        });
      }

      const prompt = `Ti si knjižničar i katalogizator Hrvatskog rodoslovnog društva "Pavao Ritter Vitezović".
Analiziraj priloženu fotografiju naslovnice, hrpta ili impresuma knjige/publikacije te izvuci bibliografske podatke na hrvatskom jeziku.
Ako neki podatak nije vidljiv na slici, ostavi prazan string "" (ne izmišljaj podatke).

Vrati ISKLJUČIVO valjani JSON objekt sljedeće strukture:
{
  "naslov": "Glavni naslov publikacije",
  "podnaslov": "Podnaslov ako postoji, inače prazan string",
  "autor": "Ime i prezime autora ili urednika (ako ima više, odvoji zarezom)",
  "izdavac": "Naziv nakladnika / izdavača",
  "mjesto": "Mjesto izdanja (npr. Zagreb)",
  "godina": "Godina izdanja (samo broj npr. 2018 ili prazan string)",
  "isbn": "ISBN ili ISSN ako je vidljiv",
  "stranice": "Broj stranica ako je vidljiv (npr. 240)",
  "jezik": "Jezik publikacije (npr. Hrvatski)",
  "napomena": "Kratka opaska o temi ili rodoslovnom/povijesnom značaju ako se može iščitati s korica"
}`;

      const gemini = await callGeminiJson<{
        naslov?: string;
        podnaslov?: string;
        autor?: string;
        izdavac?: string;
        mjesto?: string;
        godina?: string;
        isbn?: string;
        stranice?: string;
        jezik?: string;
        napomena?: string;
      }>({
        operation: "library_catalog_image",
        prompt,
        inlineImageBase64: cleanBase64,
        inlineImageMimeType: mimeType,
        temperature: 0.1,
        priority: "operational",
        timeoutMs: 30000,
      });

      if (!gemini.ok) {
        return NextResponse.json(
          {
            error: gemini.reason || "AI prepoznavanje slike trenutno nije dostupno.",
            quota: gemini.quota,
          },
          { status: gemini.quotaExhausted ? 429 : 502 }
        );
      }

      const normalized = {
        naslov: String(gemini.data?.naslov || "").trim(),
        podnaslov: String(gemini.data?.podnaslov || "").trim(),
        autor: String(gemini.data?.autor || "").trim(),
        izdavac: String(gemini.data?.izdavac || "").trim(),
        mjesto: String(gemini.data?.mjesto || "").trim(),
        godina: String(gemini.data?.godina || "").trim(),
        isbn: String(gemini.data?.isbn || "").trim(),
        stranice: String(gemini.data?.stranice || "").trim(),
        jezik: String(gemini.data?.jezik || "").trim(),
        napomena: String(gemini.data?.napomena || "").trim(),
      };

      setAiCache(cacheKey, "library_vision", normalized, gemini.model);

      return NextResponse.json({
        success: true,
        cached: false,
        model: gemini.model,
        quota: gemini.quota,
        metadata: normalized,
      });
    }

    if (action === "copyright_letter") {
      const bookId = String(body?.bookId || "").trim();
      const naslov = String(body?.title || body?.naslov || "").trim();
      const autor = String(body?.author || body?.autor || "").trim();
      const izdavac = String(body?.publisher || body?.izdavac || "").trim();
      const godina = String(body?.year || body?.godina || "").trim();
      const isbn = String(body?.isbn || "").trim();
      const holderName = String(body?.holderName || izdavac || autor || "Nositelj prava").trim();
      const purpose = String(body?.purpose || "nekomercijalna digitalizacija i čuvanje u knjižnici Društva").trim();
      const forceRefresh = Boolean(body?.forceRefresh);

      if (!naslov) {
        return NextResponse.json({ error: "Nedostaje naslov publikacije za sastavljanje dopisa." }, { status: 400 });
      }

      const hash = crypto
        .createHash("sha1")
        .update(`${bookId}|${naslov}|${autor}|${izdavac}|${godina}|${holderName}|${purpose}`)
        .digest("hex")
        .slice(0, 12);
      const cacheKey = `library_copyright:${bookId || "new"}:${hash}`;

      if (!forceRefresh) {
        const cached = getAiCache<{ subject: string; body: string }>(cacheKey);
        if (cached) {
          return NextResponse.json({
            success: true,
            cached: true,
            model: cached.model,
            draft: cached.payload,
          });
        }
      }

      const todayStr = formatDateDMY(new Date());
      const fallbackDraft = {
        subject: `Zamolba za suglasnost za digitalizaciju i pohranu publikacije "${naslov}"`,
        body: `Poštovani/a ${holderName},

obraća Vam se Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović” (HRD) povodom publikacije:
- Naslov: ${naslov}${autor ? `\n- Autor / Urednik: ${autor}` : ""}${izdavac ? `\n- Izdavač: ${izdavac}` : ""}${godina ? `\n- Godina izdanja: ${godina}` : ""}${isbn ? `\n- ISBN/ISSN: ${isbn}` : ""}

Kao neprofitna kulturna i znanstvena udruga posvećena očuvanju hrvatske rodoslovne i zavičajne baštine, želimo ovu publikaciju evidentirati i sačuvati u našoj knjižnici (${purpose}), isključivo u nekomercijalne istraživačke i edukativne svrhe te uz puno navođenje autora i nositelja autorskih prava.

Ljubazno Vas molimo za pisanu ili e-mail suglasnost za pohranu i interni pristup navedenom djelu za članove i istraživače Društva, odnosno obavijest o eventualnim posebnim uvjetima korištenja.

Unaprijed zahvaljujemo na razumijevanju i podršci očuvanju pisane baštine.

S poštovanjem,
Hrvatsko rodoslovno društvo „Pavao Ritter Vitezović”
Zagreb, ${todayStr}`,
      };

      const prompt = `Ti si tajnik i knjižničar Hrvatskog rodoslovnog društva "Pavao Ritter Vitezović".
Sastavi pristojan, služben, topao i pravno jasan dopis (e-mail/pismo) na hrvatskom jeziku kojim Društvo traži nekomercijalnu suglasnost za digitalizaciju i pohranu u knjižnici Društva.

Podaci o djelu i primatelju:
- Primatelj (nositelj prava / autor / nakladnik): ${holderName}
- Naslov: ${naslov}
- Autor: ${autor || "nije naveden"}
- Izdavač: ${izdavac || "nije naveden"}
- Godina izdanja: ${godina || "nije navedena"}
- ISBN/ISSN: ${isbn || "nije naveden"}
- Svrha: ${purpose}
- Datum: ${todayStr}

Naglasi:
1. Nekomercijalni, istraživački i baštinski karakter Društva.
2. Obvezu punog navođenja izvora, autora i nakladnika.
3. Molbu za pisanu potvrdu ili e-mail suglasnost.

Vrati ISKLJUČIVO valjani JSON:
{
  "subject": "Predmet poruke (bez prefiksa Subject:)",
  "body": "Cjelovit tekst dopisa s pozdravom i potpisom Društva"
}`;

      const gemini = await callGeminiJson<{ subject?: string; body?: string }>({
        operation: "library_copyright_letter",
        prompt,
        temperature: 0.35,
        priority: "operational",
      });

      if (gemini.ok && gemini.data?.body) {
        const draft = {
          subject: String(gemini.data.subject || fallbackDraft.subject).trim(),
          body: String(gemini.data.body).trim(),
        };
        setAiCache(cacheKey, "library_copyright", draft, gemini.model);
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
    }

    return NextResponse.json({ error: "Nepoznata AI akcija za knjižnicu." }, { status: 400 });
  } catch (error: any) {
    console.error("[AI Library Assist] Greška:", error);
    return NextResponse.json(
      { error: error?.message || "Greška pri obradi AI zahtjeva u knjižnici." },
      { status: 500 }
    );
  }
}
