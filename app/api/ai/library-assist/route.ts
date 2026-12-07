import { NextRequest, NextResponse } from "next/server";
import { requireModuleAccess } from "@/lib/module-auth-server";
import { callGeminiJson, getAiCache, setAiCache } from "@/lib/ai-assistant-server";
import { getCampaignSettings } from "@/lib/mailcrawl/db";
import { formatDateDMY } from "@/lib/utils";
import crypto from "crypto";
import path from "path";
import { existsSync } from "fs";
import { mkdir, writeFile } from "fs/promises";
import net from "net";

export const dynamic = "force-dynamic";

const BOOK_FIELD_LABELS: Record<string, string> = {
  naslov: "Naslov",
  podnaslov: "Podnaslov",
  autor: "Autor(i)",
  izdavac: "Izdavač",
  mjesto: "Mjesto izdanja",
  godina: "Godina",
  isbn: "ISBN",
  uvez: "Uvez",
  stranice: "Broj stranica",
  jezik: "Jezik",
  napomena: "Napomena / Sažetak",
};

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  const ipType = net.isIP(h);
  if (ipType === 4) {
    const parts = h.split(".").map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  } else if (ipType === 6) {
    if (h === "::1" || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("fe80")) return true;
  }
  return false;
}

async function fetchJsonWithTimeout(url: string, init: RequestInit | undefined, timeoutMs = 8000): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeBookCoverUrl(url?: string | null): string {
  if (!url) return "";
  let clean = String(url).trim();
  if (!clean) return "";
  if (clean.startsWith("http://")) {
    clean = "https://" + clean.slice("http://".length);
  }
  if (clean.includes("books.google.com")) {
    clean = clean.replace(/&edge=curl/gi, "");
  }
  return clean;
}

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

    if (action === "enrich_online") {
      const bookId = body?.bookId ? Number(body.bookId) : undefined;
      const b = body?.book || {};
      const naslov = String(b?.naslov || "").trim();
      const autor = String(b?.autor || "").trim();
      const isbnRaw = String(b?.isbn || "").trim();
      const cleanIsbn = isbnRaw.replace(/[^0-9Xx]/g, "");

      if (!naslov && !cleanIsbn) {
        return NextResponse.json(
          { error: "Potrebno je upisati barem naslov ili ISBN za internetsku provjeru knjige." },
          { status: 400 }
        );
      }

      const candidates: Array<{
        source: string;
        title: string;
        subtitle?: string;
        authors?: string;
        publisher?: string;
        place?: string;
        year?: string;
        isbn?: string;
        pages?: string;
        language?: string;
        description?: string;
        coverUrl?: string;
        infoLink?: string;
      }> = [];

      const queries: string[] = [];
      if (cleanIsbn.length >= 10) queries.push(`isbn:${cleanIsbn}`);
      const titleAuthorQuery = [naslov, autor].filter(Boolean).join(" ").trim();
      if (titleAuthorQuery) queries.push(titleAuthorQuery);

      // 1. Google Books API
      for (const q of queries.slice(0, 2)) {
        const gbUrl = `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=5`;
        const gbData = await fetchJsonWithTimeout(gbUrl, undefined, 8000);
        if (Array.isArray(gbData?.items)) {
          for (const item of gbData.items.slice(0, 4)) {
            const v = item?.volumeInfo || {};
            const ids = Array.isArray(v.industryIdentifiers) ? v.industryIdentifiers : [];
            const isbn13 = ids.find((x: any) => x?.type === "ISBN_13")?.identifier;
            const isbn10 = ids.find((x: any) => x?.type === "ISBN_10")?.identifier;
            const cover = normalizeBookCoverUrl(
              v.imageLinks?.large ||
                v.imageLinks?.medium ||
                v.imageLinks?.thumbnail ||
                v.imageLinks?.smallThumbnail
            );
            candidates.push({
              source: "Google Books",
              title: String(v.title || "").trim(),
              subtitle: String(v.subtitle || "").trim(),
              authors: Array.isArray(v.authors) ? v.authors.join(", ") : "",
              publisher: String(v.publisher || "").trim(),
              year: String(v.publishedDate || "").slice(0, 4).replace(/[^0-9]/g, ""),
              isbn: isbn13 || isbn10 || "",
              pages: v.pageCount ? String(v.pageCount) : "",
              language: String(v.language || "").trim(),
              description: String(v.description || "").slice(0, 500).trim(),
              coverUrl: cover,
              infoLink: String(v.infoLink || v.canonicalVolumeLink || "").trim(),
            });
          }
        }
      }

      // 2. Open Library API
      const olQuery = cleanIsbn.length >= 10 ? `isbn=${encodeURIComponent(cleanIsbn)}` : `q=${encodeURIComponent(titleAuthorQuery)}`;
      const olData = await fetchJsonWithTimeout(`https://openlibrary.org/search.json?${olQuery}&limit=5`, undefined, 8000);
      if (Array.isArray(olData?.docs)) {
        for (const doc of olData.docs.slice(0, 4)) {
          const coverUrl = doc?.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : "";
          candidates.push({
            source: "Open Library",
            title: String(doc.title || "").trim(),
            subtitle: String(doc.subtitle || "").trim(),
            authors: Array.isArray(doc.author_name) ? doc.author_name.join(", ") : "",
            publisher: Array.isArray(doc.publisher) ? String(doc.publisher[0] || "") : "",
            place: Array.isArray(doc.publish_place) ? String(doc.publish_place[0] || "") : "",
            year: doc.first_publish_year ? String(doc.first_publish_year) : "",
            isbn: Array.isArray(doc.isbn) ? String(doc.isbn[0] || "") : "",
            pages: doc.number_of_pages_median ? String(doc.number_of_pages_median) : "",
            language: Array.isArray(doc.language) ? String(doc.language[0] || "") : "",
            coverUrl,
            infoLink: doc.key ? `https://openlibrary.org${doc.key}` : "",
          });
        }
      }

      // 3. Opcionalna web pretraga (Serper / Tavily ako su konfigurirani za domaće hrvatske naslove)
      const webSnippets: Array<{ title: string; snippet: string; link: string }> = [];
      try {
        const mcSettings = getCampaignSettings();
        const searchStr = `${naslov} ${autor} ${cleanIsbn} knjiga`.trim();
        if (mcSettings?.serper_api_key) {
          const serper = await fetchJsonWithTimeout(
            "https://google.serper.dev/search",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "X-API-KEY": mcSettings.serper_api_key,
              },
              body: JSON.stringify({ q: searchStr, gl: "hr", hl: "hr", num: 5 }),
            },
            7000
          );
          if (Array.isArray(serper?.organic)) {
            for (const r of serper.organic.slice(0, 5)) {
              webSnippets.push({
                title: String(r.title || ""),
                snippet: String(r.snippet || ""),
                link: String(r.link || ""),
              });
            }
          }
        } else if (mcSettings?.tavily_api_key) {
          const tavily = await fetchJsonWithTimeout(
            "https://api.tavily.com/search",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                api_key: mcSettings.tavily_api_key,
                query: searchStr,
                max_results: 5,
              }),
            },
            7000
          );
          if (Array.isArray(tavily?.results)) {
            for (const r of tavily.results.slice(0, 5)) {
              webSnippets.push({
                title: String(r.title || ""),
                snippet: String(r.content || "").slice(0, 400),
                link: String(r.url || ""),
              });
            }
          }
        }
      } catch {}

      if (candidates.length === 0 && webSnippets.length === 0) {
        return NextResponse.json({
          success: true,
          found: false,
          matchConfidence: "none",
          sourceSummary: "Na internetu (Google Books / Open Library) nije pronađen podudarajući zapis za ovu knjigu.",
          sourceUrl: "",
          proposals: [],
          coverProposal: null,
        });
      }

      const prompt = `Ti si knjižničar Hrvatskog rodoslovnog društva "Pavao Ritter Vitezović".
Provjeri pronađene internetske izvore i predloži samo PROVJERENE bibliografske podatke koji nedostaju ili ispravljaju očite tipfelere za knjigu u našem katalogu.

TRENUTNI ZAPIS U KATALOGU:
${JSON.stringify({
  naslov: b?.naslov || "",
  podnaslov: b?.podnaslov || "",
  autor: b?.autor || "",
  izdavac: b?.izdavac || "",
  mjesto: b?.mjesto || "",
  godina: b?.godina || "",
  isbn: b?.isbn || "",
  uvez: b?.uvez || "",
  stranice: b?.stranice ?? "",
  jezik: b?.jezik || "",
  napomena: b?.napomena || "",
  cover_url: b?.cover_url || "",
})}

KANDIDATI IZ BIBLIOGRAFSKIH BAZA (Google Books / Open Library):
${JSON.stringify(candidates.slice(0, 8), null, 2)}

DODATNI WEB REZULTATI:
${JSON.stringify(webSnippets.slice(0, 5), null, 2)}

PRAVILA:
1. Odaberi samo kandidata koji se stvarno odnosi na traženu knjigu (ako nijedan kandidat nije ista knjiga, postavi matchConfidence: "none" i ostavi polja prazna).
2. Ne izmišljaj podatke kojih nema u rezultatima! Ako neki podatak nije pouzdano potvrđen u rezultatima, ostavi prazan string "".
3. Za jezik koristi puni naziv na hrvatskom (npr. "Hrvatski", "Engleski", "Njemački", "Latinski") umjesto koda "hr"/"en".
4. Za "napomena" napiši kratak objektivan opis sadržaja (1-3 rečenice na hrvatskom) samo ako postoji u opisu ili je jasno vidljiv iz bibliografskog zapisa; ako knjiga već ima dobru napomenu ili nema podataka, ostavi "".
5. Za "cover_url" predloži najbolju pronađenu URL adresu slike korica (https://...), ako postoji među kandidatima.

Vrati ISKLJUČIVO valjani JSON:
{
  "found": true | false,
  "matchConfidence": "high" | "medium" | "low" | "none",
  "sourceSummary": "Kratko objašnjenje izvora (npr. Google Books / Open Library — podudaranje po ISBN-u/naslovu)",
  "sourceUrl": "URL izvora ili prazan string",
  "suggested": {
    "naslov": "",
    "podnaslov": "",
    "autor": "",
    "izdavac": "",
    "mjesto": "",
    "godina": "",
    "isbn": "",
    "uvez": "",
    "stranice": "",
    "jezik": "",
    "napomena": "",
    "cover_url": ""
  }
}`;

      const gemini = await callGeminiJson<{
        found?: boolean;
        matchConfidence?: "high" | "medium" | "low" | "none";
        sourceSummary?: string;
        sourceUrl?: string;
        suggested?: Record<string, any>;
      }>({
        operation: "library_enrich_online",
        prompt,
        temperature: 0.1,
        priority: "operational",
        timeoutMs: 25000,
      });

      if (!gemini.ok) {
        return NextResponse.json(
          { error: gemini.reason || "AI analiza online rezultata trenutno nije dostupna.", quota: gemini.quota },
          { status: gemini.quotaExhausted ? 429 : 502 }
        );
      }

      const found = Boolean(gemini.data?.found && gemini.data?.matchConfidence !== "none");
      const suggested = gemini.data?.suggested || {};

      const proposals: Array<{
        field: string;
        label: string;
        currentValue: string;
        proposedValue: string;
        isMissing: boolean;
      }> = [];

      if (found) {
        for (const [field, label] of Object.entries(BOOK_FIELD_LABELS)) {
          let rawVal = String(suggested[field] ?? "").trim();
          if (!rawVal) continue;
          if (field === "stranice") {
            const digits = rawVal.replace(/\D+/g, "");
            if (!digits) continue;
            rawVal = digits;
          }
          const curVal = b?.[field] !== undefined && b?.[field] !== null ? String(b[field]).trim() : "";
          if (curVal.toLowerCase() === rawVal.toLowerCase()) continue;
          proposals.push({
            field,
            label,
            currentValue: curVal,
            proposedValue: rawVal,
            isMissing: curVal.length === 0,
          });
        }
      }

      const coverCandidateUrl = found
        ? normalizeBookCoverUrl(suggested.cover_url || candidates.find((c) => c.coverUrl)?.coverUrl)
        : "";
      const currentCover = String(b?.cover_url || "").trim();
      const coverProposal =
        coverCandidateUrl && coverCandidateUrl !== currentCover
          ? {
              proposedUrl: coverCandidateUrl,
              currentUrl: currentCover,
              isMissing: !currentCover,
            }
          : null;

      return NextResponse.json({
        success: true,
        bookId,
        found,
        matchConfidence: gemini.data?.matchConfidence || (found ? "medium" : "none"),
        sourceSummary:
          String(gemini.data?.sourceSummary || "").trim() ||
          (found ? "Podaci pronađeni putem internetskih bibliografskih baza" : "Nije pronađeno pouzdano podudaranje."),
        sourceUrl: String(gemini.data?.sourceUrl || candidates[0]?.infoLink || "").trim(),
        proposals,
        coverProposal,
        quota: gemini.quota,
      });
    }

    if (action === "download_cover") {
      const bookId = body?.bookId ? Number(body.bookId) : 0;
      const rawImageUrl = normalizeBookCoverUrl(body?.imageUrl);
      if (!rawImageUrl || !/^https?:\/\//i.test(rawImageUrl)) {
        return NextResponse.json({ error: "Neispravan URL slike naslovnice." }, { status: 400 });
      }

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawImageUrl);
      } catch {
        return NextResponse.json({ error: "Neispravan format URL-a slike." }, { status: 400 });
      }
      if (isPrivateOrLocalHostname(parsedUrl.hostname)) {
        return NextResponse.json({ error: "Preuzimanje s lokalnih adresa nije dopušteno." }, { status: 403 });
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const imgRes = await fetch(parsedUrl.toString(), { signal: controller.signal });
        if (!imgRes.ok) {
          return NextResponse.json({ error: `Nije moguće preuzeti sliku naslovnice (${imgRes.status}).` }, { status: 502 });
        }
        const contentType = String(imgRes.headers.get("content-type") || "").toLowerCase();
        if (!contentType.startsWith("image/")) {
          return NextResponse.json({ error: "Preuzeti sadržaj nije valjana slika." }, { status: 400 });
        }

        const arrBuf = await imgRes.arrayBuffer();
        if (arrBuf.byteLength === 0 || arrBuf.byteLength > 5 * 1024 * 1024) {
          return NextResponse.json({ error: "Veličina slike mora biti između 1 B i 5 MB." }, { status: 400 });
        }

        let ext = ".jpg";
        if (contentType.includes("png")) ext = ".png";
        else if (contentType.includes("webp")) ext = ".webp";
        else if (contentType.includes("gif")) ext = ".gif";

        const uploadDir = process.env.UPLOAD_FOLDER || path.join(process.cwd(), "data", "uploads");
        if (!existsSync(uploadDir)) {
          await mkdir(uploadDir, { recursive: true });
        }
        const filename = `book_cover_${bookId || "new"}_${Date.now()}${ext}`;
        await writeFile(path.join(uploadDir, filename), Buffer.from(arrBuf));

        return NextResponse.json({
          success: true,
          url: `/api/uploads/${filename}`,
        });
      } finally {
        clearTimeout(timer);
      }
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
