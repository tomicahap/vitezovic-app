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

interface MatchCriterion {
  field: string;
  label: string;
  catalogValue: string;
  onlineValue: string;
  matchType: "exact" | "partial" | "source_url";
}

interface MatchDiscrepancy {
  field: string;
  label: string;
  catalogValue: string;
  onlineValue: string;
  note?: string;
}

function normalizeCompareText(val: string): string {
  return String(val || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeIsbnCompare(val: string): string {
  return String(val || "")
    .replace(/[^0-9Xx]/g, "")
    .toUpperCase();
}

function isPartialTextMatch(aNorm: string, bNorm: string): boolean {
  if (!aNorm || !bNorm) return false;
  if (aNorm.includes(bNorm) || bNorm.includes(aNorm)) return true;
  const wordsA = aNorm.split(" ").filter((w) => w.length > 2);
  const wordsB = new Set(bNorm.split(" ").filter((w) => w.length > 2));
  if (wordsA.length === 0 || wordsB.size === 0) return false;
  let shared = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) shared++;
  }
  const minLen = Math.min(wordsA.length, wordsB.size);
  return shared > 0 && shared / minLen >= 0.5;
}

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

function isPrivateOrLocalHostname(hostname: string): boolean {
  const h = hostname.trim().replace(/^\[|\]$/g, "").toLowerCase();
  if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  const ipType = net.isIP(h);
  if (ipType === 4) {
    const parts = h.split(".").map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
  } else if (ipType === 6) {
    if (
      h === "::" ||
      h === "::1" ||
      h.startsWith("fc") ||
      h.startsWith("fd") ||
      h.startsWith("fe80") ||
      h.startsWith("::ffff:127.") ||
      h.startsWith("::ffff:10.") ||
      h.startsWith("::ffff:192.168.") ||
      h.startsWith("::ffff:169.254.")
    ) {
      return true;
    }
  }
  return false;
}

function parseSafeExternalUrl(rawUrl?: string | null): URL | null {
  if (!rawUrl) return null;
  try {
    const u = new URL(String(rawUrl).trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (isPrivateOrLocalHostname(u.hostname)) return null;
    return u;
  } catch {
    return null;
  }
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

function decodeHtmlUrlEntities(url: string): string {
  return url
    .replace(/&amp;/gi, "&")
    .replace(/&#x26;/gi, "&")
    .replace(/&#38;/gi, "&")
    .trim();
}

function normalizeBookCoverUrl(url?: string | null): string {
  if (!url) return "";
  let clean = decodeHtmlUrlEntities(String(url));
  if (!clean) return "";
  if (clean.startsWith("//")) {
    clean = "https:" + clean;
  } else if (clean.startsWith("http://") && (clean.includes("books.google.com") || clean.includes("openlibrary.org"))) {
    clean = "https://" + clean.slice("http://".length);
  }
  if (clean.includes("books.google.com")) {
    clean = clean.replace(/&edge=curl/gi, "");
    clean = clean.replace(/([?&]zoom=)5\b/i, "$11");
  }
  return clean;
}

function isLikelyBadCoverUrl(url: string): boolean {
  const lower = url.toLowerCase();
  if (!/^https?:\/\//i.test(lower)) return true;
  if (/\.svg(\?|$)/i.test(lower)) return true;
  if (/(favicon|sprite|spacer|1x1|pixel|no[-_]?cover|no[-_]?image|placeholder|default[-_.]|blank\.(jpg|png|gif)|avatar|social[-_]?share|facebook[-_]?icon|twitter[-_]?icon)/i.test(lower)) {
    return true;
  }
  if (/(^|[\/_-])(logo|icon|banner)([\/_.-]|$)/i.test(lower) && !/(book|knjig|cover|koric|naslov)/i.test(lower)) {
    return true;
  }
  return false;
}

function detectImageMimeFromBytes(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return "image/gif";
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

function resolveMimeTypeAndExt(headerContentType: string, buf: Buffer): { mime: string; ext: string } | null {
  const ct = headerContentType.split(";")[0].trim().toLowerCase();
  if (ct === "image/svg+xml") return null;

  const detectedMime = detectImageMimeFromBytes(buf);
  let mime = "";
  if (ct.startsWith("image/") && ct !== "image/svg+xml") {
    mime = detectedMime || ct;
  } else if ((!ct || ct === "application/octet-stream" || ct === "binary/octet-stream") && detectedMime) {
    mime = detectedMime;
  } else if (detectedMime && !ct.includes("html") && !ct.includes("json") && !ct.includes("xml") && !ct.includes("text/")) {
    mime = detectedMime;
  }

  if (!mime) return null;
  let ext = ".jpg";
  if (mime.includes("png")) ext = ".png";
  else if (mime.includes("webp")) ext = ".webp";
  else if (mime.includes("gif")) ext = ".gif";
  return { mime, ext };
}

function parseHtmlAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(tag)) !== null) {
    attrs[match[1].toLowerCase()] = decodeHtmlUrlEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

function extractImageStringsFromJsonLd(node: any, out: string[]) {
  if (!node) return;
  if (typeof node === "string") {
    out.push(node);
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) extractImageStringsFromJsonLd(item, out);
    return;
  }
  if (typeof node === "object") {
    if (typeof node.url === "string") out.push(node.url);
    if (typeof node.contentUrl === "string") out.push(node.contentUrl);
    if (node.image) extractImageStringsFromJsonLd(node.image, out);
    if (Array.isArray(node["@graph"])) extractImageStringsFromJsonLd(node["@graph"], out);
  }
}

interface ExtractedPageData {
  finalUrl: string;
  pageTitle: string;
  metaDescription: string;
  jsonLdBlocks: string[];
  textSnippet: string;
  coverUrls: string[];
}

function htmlToReadableText(html: string, maxLen = 6000): string {
  const withoutBlocks = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, " ")
    .replace(/<nav\b[^>]*>[\s\S]*?<\/nav>/gi, " ")
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, " ");
  const withBreaks = withoutBlocks.replace(/<\/(p|div|li|tr|h1|h2|h3|h4|td|th|dd|dt|br)>/gi, "\n");
  const stripped = withBreaks
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
  return stripped.slice(0, maxLen);
}

async function fetchAndExtractPageData(
  pageUrl: string,
  opts?: { includeText?: boolean }
): Promise<ExtractedPageData | null> {
  const safeStart = parseSafeExternalUrl(pageUrl);
  if (!safeStart) return null;

  const includeText = Boolean(opts?.includeText);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), includeText ? 10000 : 6000);
  try {
    const res = await fetch(safeStart.toString(), {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "hr-HR,hr;q=0.9,en-US;q=0.8,en;q=0.7",
      },
    });
    if (!res.ok) return null;
    const safeFinal = parseSafeExternalUrl(res.url || safeStart.toString());
    if (!safeFinal) return null;

    const ct = String(res.headers.get("content-type") || "").toLowerCase();
    if (ct && !ct.includes("html") && !ct.includes("xhtml") && !ct.includes("text/plain")) return null;

    const reader = res.body?.getReader();
    let html = "";
    const maxBytes = includeText ? 360 * 1024 : 260 * 1024;
    if (reader) {
      const decoder = new TextDecoder("utf-8", { fatal: false });
      let bytesRead = 0;
      while (bytesRead < maxBytes) {
        const { value, done } = await reader.read();
        if (done || !value) break;
        bytesRead += value.byteLength;
        html += decoder.decode(value, { stream: true });
      }
      try {
        await reader.cancel();
      } catch {}
    } else {
      html = (await res.text()).slice(0, maxBytes);
    }

    if (!html) return null;

    const rawFound: string[] = [];
    let metaDescription = "";
    const metaTags = html.match(/<meta\b[^>]*>/gi) || [];
    for (const tag of metaTags) {
      const attrs = parseHtmlAttributes(tag);
      const key = (attrs.property || attrs.name || attrs.itemprop || "").toLowerCase();
      if (
        (key === "og:image" ||
          key === "og:image:secure_url" ||
          key === "og:image:url" ||
          key === "twitter:image" ||
          key === "twitter:image:src" ||
          key === "image") &&
        attrs.content
      ) {
        rawFound.push(attrs.content);
      } else if ((key === "description" || key === "og:description") && attrs.content && !metaDescription) {
        metaDescription = attrs.content.slice(0, 800);
      }
    }

    const linkTags = html.match(/<link\b[^>]*>/gi) || [];
    for (const tag of linkTags) {
      const attrs = parseHtmlAttributes(tag);
      if ((attrs.rel || "").toLowerCase() === "image_src" && attrs.href) {
        rawFound.push(attrs.href);
      }
    }

    const jsonLdBlocks: string[] = [];
    const jsonLdRe = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let jsonMatch: RegExpExecArray | null;
    while ((jsonMatch = jsonLdRe.exec(html)) !== null) {
      const rawJson = jsonMatch[1].trim();
      if (includeText && rawJson && jsonLdBlocks.length < 3) {
        jsonLdBlocks.push(rawJson.slice(0, 2500));
      }
      try {
        const parsed = JSON.parse(rawJson);
        extractImageStringsFromJsonLd(parsed, rawFound);
      } catch {}
    }

    if (rawFound.length === 0 || includeText) {
      const imgTags = html.match(/<img\b[^>]*>/gi) || [];
      for (const tag of imgTags.slice(0, 80)) {
        const attrs = parseHtmlAttributes(tag);
        const src = attrs.src || attrs["data-src"] || attrs["data-lazy-src"] || "";
        if (!src) continue;
        const hint = `${src} ${attrs.alt || ""} ${attrs.class || ""} ${attrs.id || ""}`.toLowerCase();
        if (/(book|knjig|cover|koric|naslov|product|media|upload)/i.test(hint)) {
          rawFound.push(src);
        }
      }
    }

    const resolved: string[] = [];
    const seen = new Set<string>();
    for (const raw of rawFound) {
      try {
        const abs = normalizeBookCoverUrl(new URL(raw, safeFinal.toString()).toString());
        if (!abs || isLikelyBadCoverUrl(abs) || !parseSafeExternalUrl(abs) || seen.has(abs)) continue;
        seen.add(abs);
        resolved.push(abs);
      } catch {}
    }

    const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch ? decodeHtmlUrlEntities(titleMatch[1].replace(/\s+/g, " ")) : "";

    return {
      finalUrl: safeFinal.toString(),
      pageTitle: pageTitle.slice(0, 300),
      metaDescription,
      jsonLdBlocks,
      textSnippet: includeText ? htmlToReadableText(html, 6000) : "",
      coverUrls: resolved.slice(0, includeText ? 6 : 4),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function extractCoverUrlsFromPage(pageUrl: string): Promise<string[]> {
  const data = await fetchAndExtractPageData(pageUrl, { includeText: false });
  return data ? data.coverUrls : [];
}

interface VerifiedCoverCandidate {
  url: string;
  source: string;
  title?: string;
  previewDataUrl?: string;
}

async function verifyCoverCandidate(
  rawUrl: string,
  source: string,
  title?: string
): Promise<VerifiedCoverCandidate | null> {
  const normalized = normalizeBookCoverUrl(rawUrl);
  const safeUrl = parseSafeExternalUrl(normalized);
  if (!safeUrl || isLikelyBadCoverUrl(normalized)) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(safeUrl.toString(), {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": BROWSER_USER_AGENT,
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        Referer: `${safeUrl.origin}/`,
      },
    });
    if (!res.ok) return null;

    const finalUrl = res.url || safeUrl.toString();
    if (!parseSafeExternalUrl(finalUrl) || isLikelyBadCoverUrl(finalUrl)) return null;

    const arrBuf = await res.arrayBuffer();
    if (arrBuf.byteLength < 1500 || arrBuf.byteLength > 5 * 1024 * 1024) return null;

    const buf = Buffer.from(arrBuf);
    const resolvedType = resolveMimeTypeAndExt(String(res.headers.get("content-type") || ""), buf);
    if (!resolvedType) return null;

    const previewDataUrl =
      buf.byteLength <= 450 * 1024 ? `data:${resolvedType.mime};base64,${buf.toString("base64")}` : undefined;

    return {
      url: normalized,
      source,
      ...(title ? { title } : {}),
      ...(previewDataUrl ? { previewDataUrl } : {}),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(request: NextRequest) {
  try {
    const libAuth = requireModuleAccess(request, "library", { requireEdit: true });
    const auth = libAuth.ok
      ? libAuth
      : libAuth.status === 401
        ? libAuth
        : requireModuleAccess(request, "digital_library", { requireEdit: true });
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
      const explicitSourceProvided = body?.sourceUrl !== undefined && String(body.sourceUrl || "").trim().length > 0;
      const customSourceUrl = String(body?.sourceUrl ?? b?.source_url ?? "").trim();
      const parsedCustomSource = customSourceUrl ? parseSafeExternalUrl(customSourceUrl) : null;

      if (explicitSourceProvided && !parsedCustomSource) {
        return NextResponse.json(
          { error: "Unesena web adresa nije valjana (mora započinjati s http:// ili https://)." },
          { status: 400 }
        );
      }

      if (!naslov && !cleanIsbn && !parsedCustomSource) {
        return NextResponse.json(
          { error: "Potrebno je upisati barem naslov, ISBN ili web stranicu izvora." },
          { status: 400 }
        );
      }

      const rawCoverQueue: Array<{ url: string; source: string; title?: string }> = [];
      const addRawCover = (url: string | undefined | null, source: string, title?: string) => {
        const clean = normalizeBookCoverUrl(url);
        if (!clean || isLikelyBadCoverUrl(clean) || !parseSafeExternalUrl(clean)) return;
        rawCoverQueue.push({ url: clean, source, ...(title ? { title } : {}) });
      };

      // 0. Ako je korisnik zadao web stranicu izvora, izvuci podatke i naslovnicu izravno s nje
      let customPageData: ExtractedPageData | null = null;
      let customPageFetchFailed = false;
      if (parsedCustomSource) {
        customPageData = await fetchAndExtractPageData(parsedCustomSource.toString(), { includeText: true });
        if (customPageData && customPageData.coverUrls.length > 0) {
          for (const cu of customPageData.coverUrls) {
            addRawCover(cu, "Zadana web stranica", customPageData.pageTitle || naslov);
          }
        }
        if (!customPageData || (!customPageData.textSnippet && customPageData.jsonLdBlocks.length === 0)) {
          customPageFetchFailed = true;
          if (!naslov && !cleanIsbn) {
            return NextResponse.json(
              { error: "Zadana web stranica se nije mogla učitati ili ne sadrži čitljive podatke, a naslov i ISBN nisu upisani." },
              { status: 502 }
            );
          }
        }
      }
      const hasCustomPageContent = Boolean(
        customPageData && (customPageData.textSnippet || customPageData.jsonLdBlocks.length > 0 || customPageData.metaDescription)
      );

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
          const docIsbn = Array.isArray(doc.isbn) ? String(doc.isbn[0] || "").replace(/[^0-9Xx]/g, "") : "";
          const coverUrl = doc?.cover_i
            ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg`
            : docIsbn.length >= 10
            ? `https://covers.openlibrary.org/b/isbn/${docIsbn}-L.jpg?default=false`
            : "";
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

      // 3. Opcionalna web i slikovna pretraga (preskače se ako imamo uspješno učitanu zadanu web stranicu)
      const webSnippets: Array<{ title: string; snippet: string; link: string }> = [];

      if (cleanIsbn.length >= 10) {
        addRawCover(`https://covers.openlibrary.org/b/isbn/${cleanIsbn}-L.jpg?default=false`, "Open Library (ISBN)", naslov);
      }

      if (!hasCustomPageContent) {
        try {
          const mcSettings = getCampaignSettings();
          const searchStr = `${naslov} ${autor} ${cleanIsbn} knjiga`.trim();
          const imgSearchStr = `${naslov ? `"${naslov}"` : ""} ${autor} ${cleanIsbn} knjiga naslovnica`.trim();
          if (mcSettings?.serper_api_key) {
            const [serper, serperImages] = await Promise.all([
              fetchJsonWithTimeout(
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
              ),
              fetchJsonWithTimeout(
                "https://google.serper.dev/images",
                {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "X-API-KEY": mcSettings.serper_api_key,
                  },
                  body: JSON.stringify({ q: imgSearchStr, gl: "hr", hl: "hr", num: 6 }),
                },
                7000
              ),
            ]);
            if (Array.isArray(serper?.organic)) {
              for (const r of serper.organic.slice(0, 5)) {
                webSnippets.push({
                  title: String(r.title || ""),
                  snippet: String(r.snippet || ""),
                  link: String(r.link || ""),
                });
              }
            }
            if (Array.isArray(serperImages?.images)) {
              for (const img of serperImages.images.slice(0, 6)) {
                addRawCover(
                  img?.imageUrl,
                  `Google Slike (${String(img?.source || "web").slice(0, 40)})`,
                  String(img?.title || "")
                );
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
                  include_images: true,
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
            if (Array.isArray(tavily?.images)) {
              for (const imgItem of tavily.images.slice(0, 6)) {
                const imgUrl = typeof imgItem === "string" ? imgItem : imgItem?.url;
                addRawCover(imgUrl, "Tavily Slike");
              }
            }
          }
        } catch {}
      }

      const customSourcePromptBlock = hasCustomPageContent && customPageData
        ? `\nPRIMARNI ZADANI WEB IZVOR (URL koji je odabrao korisnik: ${customPageData.finalUrl}):
Naslov stranice: ${customPageData.pageTitle}
Meta opis: ${customPageData.metaDescription}
JSON-LD podaci: ${customPageData.jsonLdBlocks.join("\n").slice(0, 3000)}
Tekst stranice:
${customPageData.textSnippet}
NAPUTAK ZA ZADANI IZVOR: Podatke primarno izvuci s ove stranice. U "sourceUrl" obavezno stavi "${customPageData.finalUrl}".\n`
        : customPageFetchFailed && parsedCustomSource
        ? `\nNAPOMENA: Korisnikova zadana stranica (${parsedCustomSource.toString()}) nije bila izravno dostupna (zaštita poslužitelja ili istek vremena), pa koristi ostale izvore.\n`
        : "";

      const prompt = `Ti si knjižničar Hrvatskog rodoslovnog društva "Pavao Ritter Vitezović".
Provjeri pronađene internetske izvore (i po potrebi Google pretragu) te predloži samo PROVJERENE bibliografske podatke koji nedostaju ili ispravljaju očite tipfelere za knjigu u našem katalogu.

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
  source_url: customSourceUrl || b?.source_url || "",
})}
${customSourcePromptBlock}
KANDIDATI IZ BIBLIOGRAFSKIH BAZA (Google Books / Open Library):
${JSON.stringify(candidates.slice(0, 8), null, 2)}

DODATNI WEB REZULTATI:
${JSON.stringify(webSnippets.slice(0, 5), null, 2)}

PRAVILA:
1. Odaberi samo kandidata ili sadržaj zadane web stranice koji se stvarno odnosi na traženu knjigu (ako nijedan izvor ne potvrđuje ovu knjigu, postavi matchConfidence: "none" i ostavi polja prazna).
2. Ne izmišljaj podatke! Ako neki podatak nije pouzdano potvrđen, ostavi prazan string "".
3. Za jezik koristi puni naziv na hrvatskom (npr. "Hrvatski", "Engleski", "Njemački", "Latinski") umjesto koda "hr"/"en".
4. Za "napomena" napiši kratak objektivan opis sadržaja (1-3 rečenice na hrvatskom) samo ako postoji u opisu ili je jasno vidljiv iz bibliografskog zapisa; ako knjiga već ima dobru napomenu ili nema podataka, ostavi "".
5. Za "sourceUrl" navedi URL web stranice knjige (prednost ima zadani web izvor korisnika ako je uspješno učitan, inače knjižara, nakladnik, katalog NSK/KGZ ili Google Books).
6. Za "cover_url" predloži najbolju pronađenu URL adresu slike korica (https://...) ako postoji.
7. OBAVEZNO u "matchReasoning" jasno na hrvatskom napiši po kojim konkretnim podacima si zaključio da je to ista knjiga (ili zašto podudaranje nije pouzdano), u "matchedCriteria" navedi sva polja koja se podudaraju (katalog vs. online izvor), a u "discrepancies" navedi eventualne razlike (npr. druga godina izdanja, drugi izdavač ili razlika u naslovu/autoru).

Vrati ISKLJUČIVO valjani JSON:
{
  "found": true | false,
  "matchConfidence": "high" | "medium" | "low" | "none",
  "sourceSummary": "Kratko objašnjenje izvora (npr. Zadana web stranica / Google Books / Web katalog — podudaranje po naslovu i autoru)",
  "sourceUrl": "URL izvora ili prazan string",
  "matchReasoning": "Jasno objašnjenje na hrvatskom po kojim podacima je zaključeno da je riječ o ovoj knjizi",
  "matchedCriteria": [
    {
      "field": "naslov | autor | isbn | izdavac | godina | mjesto | stranice | source_url",
      "label": "Hrvatski naziv polja (npr. Naslov, Autor(i), Godina)",
      "catalogValue": "Vrijednost u našem katalogu",
      "onlineValue": "Vrijednost pronađena online",
      "matchType": "exact" | "partial" | "source_url"
    }
  ],
  "discrepancies": [
    {
      "field": "naziv_polja",
      "label": "Hrvatski naziv polja",
      "catalogValue": "Vrijednost u našem katalogu",
      "onlineValue": "Vrijednost pronađena online",
      "note": "Kratko objašnjenje razlike (npr. novije izdanje ili drukčiji zapis)"
    }
  ],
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
        matchReasoning?: string;
        matchedCriteria?: Array<Partial<MatchCriterion>>;
        discrepancies?: Array<Partial<MatchDiscrepancy>>;
        suggested?: Record<string, any>;
      }>({
        operation: "library_enrich_online",
        prompt,
        temperature: 0.1,
        priority: "operational",
        timeoutMs: 30000,
        useGoogleSearch: !hasCustomPageContent && webSnippets.length === 0,
      });

      if (!gemini.ok) {
        return NextResponse.json(
          { error: gemini.reason || "AI analiza online rezultata trenutno nije dostupna.", quota: gemini.quota },
          { status: gemini.quotaExhausted ? 429 : 502 }
        );
      }

      const found = Boolean(gemini.data?.found && gemini.data?.matchConfidence !== "none");
      const suggested = gemini.data?.suggested || {};

      // Deterministička i AI provjera podudaranja te razlika (uvijek vidljivo korisniku)
      const matchedCriteria: MatchCriterion[] = [];
      const discrepancies: MatchDiscrepancy[] = [];
      const seenMatchedFields = new Set<string>();
      const seenDiscrepancyFields = new Set<string>();

      const pushCriterion = (item: MatchCriterion) => {
        if (!item.catalogValue || !item.onlineValue) return;
        const key = item.field.toLowerCase();
        if (seenMatchedFields.has(key)) return;
        seenMatchedFields.add(key);
        matchedCriteria.push(item);
      };

      const pushDiscrepancy = (item: MatchDiscrepancy) => {
        if (!item.catalogValue || !item.onlineValue) return;
        const key = item.field.toLowerCase();
        if (seenDiscrepancyFields.has(key)) return;
        seenDiscrepancyFields.add(key);
        discrepancies.push(item);
      };

      if (hasCustomPageContent && customPageData) {
        pushCriterion({
          field: "source_url",
          label: "Zadana web stranica",
          catalogValue: customSourceUrl,
          onlineValue: customPageData.pageTitle || customPageData.finalUrl,
          matchType: "source_url",
        });
      }

      if (Array.isArray(gemini.data?.matchedCriteria)) {
        for (const mc of gemini.data.matchedCriteria) {
          const field = String(mc?.field || "").trim() || "info";
          const label = String(mc?.label || BOOK_FIELD_LABELS[field] || field).trim();
          const catalogValue = String(mc?.catalogValue || "").trim();
          const onlineValue = String(mc?.onlineValue || "").trim();
          const matchType =
            mc?.matchType === "exact" || mc?.matchType === "partial" || mc?.matchType === "source_url"
              ? mc.matchType
              : "partial";
          pushCriterion({ field, label, catalogValue, onlineValue, matchType });
        }
      }

      if (Array.isArray(gemini.data?.discrepancies)) {
        for (const disc of gemini.data.discrepancies) {
          const field = String(disc?.field || "").trim() || "info";
          const label = String(disc?.label || BOOK_FIELD_LABELS[field] || field).trim();
          const catalogValue = String(disc?.catalogValue || "").trim();
          const onlineValue = String(disc?.onlineValue || "").trim();
          const note = disc?.note ? String(disc.note).trim() : undefined;
          pushDiscrepancy({ field, label, catalogValue, onlineValue, ...(note ? { note } : {}) });
        }
      }

      // Poslužiteljska provjera postojećih polja u katalogu naspram predloženih/pronađenih vrijednosti
      const fallbackOnlineMap: Record<string, string> = {};
      if (candidates.length > 0) {
        const primaryCand = candidates[0];
        if (primaryCand.title) fallbackOnlineMap.naslov = primaryCand.title;
        if (primaryCand.subtitle) fallbackOnlineMap.podnaslov = primaryCand.subtitle;
        if (primaryCand.authors) fallbackOnlineMap.autor = primaryCand.authors;
        if (primaryCand.publisher) fallbackOnlineMap.izdavac = primaryCand.publisher;
        if (primaryCand.place) fallbackOnlineMap.mjesto = primaryCand.place;
        if (primaryCand.year) fallbackOnlineMap.godina = primaryCand.year;
        if (primaryCand.isbn) fallbackOnlineMap.isbn = primaryCand.isbn;
        if (primaryCand.pages) fallbackOnlineMap.stranice = primaryCand.pages;
      }

      for (const [field, label] of Object.entries(BOOK_FIELD_LABELS)) {
        if (field === "napomena") continue;
        const curVal = b?.[field] !== undefined && b?.[field] !== null ? String(b[field]).trim() : "";
        if (!curVal) continue;

        const suggestedVal = String(suggested[field] ?? "").trim();
        const onlineVal = suggestedVal || (found ? String(fallbackOnlineMap[field] || "").trim() : "");
        if (!onlineVal) continue;

        if (field === "isbn") {
          const aIsbn = normalizeIsbnCompare(curVal);
          const bIsbn = normalizeIsbnCompare(onlineVal);
          if (aIsbn && bIsbn && aIsbn === bIsbn) {
            pushCriterion({ field, label, catalogValue: curVal, onlineValue: onlineVal, matchType: "exact" });
          } else if (aIsbn && bIsbn && aIsbn !== bIsbn) {
            pushDiscrepancy({
              field,
              label,
              catalogValue: curVal,
              onlineValue: onlineVal,
              note: "ISBN brojevi se razlikuju (moguće drugo izdanje).",
            });
          }
          continue;
        }

        const aNorm = normalizeCompareText(curVal);
        const bNorm = normalizeCompareText(onlineVal);
        if (!aNorm || !bNorm) continue;

        if (aNorm === bNorm) {
          pushCriterion({ field, label, catalogValue: curVal, onlineValue: onlineVal, matchType: "exact" });
        } else if (isPartialTextMatch(aNorm, bNorm)) {
          pushCriterion({ field, label, catalogValue: curVal, onlineValue: onlineVal, matchType: "partial" });
        } else if (suggestedVal) {
          pushDiscrepancy({
            field,
            label,
            catalogValue: curVal,
            onlineValue: onlineVal,
            note: "Online izvor navodi drukčiji podatak nego u našem katalogu.",
          });
        }
      }

      let matchReasoning = String(gemini.data?.matchReasoning || "").trim();
      if (!matchReasoning) {
        if (found && matchedCriteria.length > 0) {
          const labels = matchedCriteria.map((m) => m.label).join(", ");
          matchReasoning = `AI je zaključio da se radi o istoj knjizi na temelju podudaranja u sljedećim podacima: ${labels}.`;
        } else if (found) {
          matchReasoning = "AI je pronašao podudaranje u pretraženim online izvorima.";
        } else {
          matchReasoning =
            "Pronađeni izvori ne sadrže dovoljno podudarajućih podataka s knjigom u katalogu da bi se moglo pouzdano potvrditi da se radi o istom izdanju.";
        }
      }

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

      let verifiedCovers: VerifiedCoverCandidate[] = [];
      if (found) {
        // Prikupi naslovnice iz bibliografskih kandidata, novootkrivenog ISBN-a i pronađenih web stranica
        addRawCover(suggested.cover_url, "AI prijedlog");
        for (const cand of candidates) {
          if (cand.coverUrl) addRawCover(cand.coverUrl, cand.source, cand.title);
        }

        const suggestedIsbnClean = String(suggested.isbn || "").replace(/[^0-9Xx]/g, "");
        if (suggestedIsbnClean.length >= 10 && suggestedIsbnClean !== cleanIsbn) {
          addRawCover(
            `https://covers.openlibrary.org/b/isbn/${suggestedIsbnClean}-L.jpg?default=false`,
            "Open Library (pronađeni ISBN)",
            naslov
          );
          const gbByFoundIsbn = await fetchJsonWithTimeout(
            `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(`isbn:${suggestedIsbnClean}`)}&maxResults=2`,
            undefined,
            5000
          );
          for (const item of Array.isArray(gbByFoundIsbn?.items) ? gbByFoundIsbn.items.slice(0, 2) : []) {
            const imgLinks = item?.volumeInfo?.imageLinks;
            addRawCover(
              imgLinks?.large || imgLinks?.medium || imgLinks?.thumbnail || imgLinks?.smallThumbnail,
              "Google Books (ISBN)",
              String(item?.volumeInfo?.title || naslov)
            );
          }
        }

        const pagesToInspect: Array<{ url: string; label: string }> = [];
        const addPage = (url: string | undefined | null, label: string) => {
          const safe = parseSafeExternalUrl(url);
          if (!safe) return;
          const clean = safe.toString();
          if (pagesToInspect.some((p) => p.url === clean)) return;
          pagesToInspect.push({ url: clean, label });
        };

        addPage(gemini.data?.sourceUrl, "Glavni izvor");
        for (const ws of webSnippets.slice(0, 3)) {
          addPage(ws.link, ws.title || "Web stranica");
        }
        for (const gUrl of (gemini.groundingUrls || []).slice(0, 3)) {
          addPage(gUrl.url, gUrl.title || "Google rezultat");
        }
        for (const cand of candidates.slice(0, 2)) {
          addPage(cand.infoLink, cand.source);
        }

        if (pagesToInspect.length > 0) {
          const scrapedPages = await Promise.allSettled(
            pagesToInspect.slice(0, 5).map(async (p) => ({
              label: p.label,
              urls: await extractCoverUrlsFromPage(p.url),
            }))
          );
          for (const res of scrapedPages) {
            if (res.status !== "fulfilled") continue;
            for (const u of res.value.urls) {
              addRawCover(u, `Web stranica (${res.value.label.slice(0, 36)})`);
            }
          }
        }

        // Wikimedia / hr.wikipedia fallback samo ako dotad nema kandidata za naslovnicu
        if (rawCoverQueue.length === 0 && naslov) {
          const wikiQuery = encodeURIComponent(`${naslov} ${autor}`.trim());
          const wikiData = await fetchJsonWithTimeout(
            `https://hr.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${wikiQuery}&gsrlimit=2&prop=pageimages&piprop=original|thumbnail&pithumbsize=600&format=json`,
            undefined,
            5000
          );
          const pages = wikiData?.query?.pages ? Object.values(wikiData.query.pages) : [];
          for (const wp of pages as any[]) {
            addRawCover(wp?.original?.source || wp?.thumbnail?.source, "Wikipedia", String(wp?.title || ""));
          }
        }

        // Dedupliciraj i verificiraj do 6 najboljih kandidata paralelno
        const dedupedQueue: Array<{ url: string; source: string; title?: string }> = [];
        const seenCoverUrls = new Set<string>();
        for (const item of rawCoverQueue) {
          if (seenCoverUrls.has(item.url)) continue;
          seenCoverUrls.add(item.url);
          dedupedQueue.push(item);
        }

        if (dedupedQueue.length > 0) {
          const verifiedResults = await Promise.allSettled(
            dedupedQueue.slice(0, 6).map((c) => verifyCoverCandidate(c.url, c.source, c.title))
          );
          const seenVerified = new Set<string>();
          for (const vr of verifiedResults) {
            if (vr.status === "fulfilled" && vr.value && !seenVerified.has(vr.value.url)) {
              seenVerified.add(vr.value.url);
              verifiedCovers.push(vr.value);
              if (verifiedCovers.length >= 3) break;
            }
          }
        }
      }

      const bestCover = verifiedCovers[0] || null;
      const currentCover = String(b?.cover_url || "").trim();
      const coverProposal =
        bestCover && bestCover.url !== currentCover
          ? {
              proposedUrl: bestCover.url,
              previewDataUrl: bestCover.previewDataUrl,
              source: bestCover.source,
              currentUrl: currentCover,
              isMissing: !currentCover,
            }
          : null;

      const rawSummary =
        String(gemini.data?.sourceSummary || "").trim() ||
        (found ? "Podaci pronađeni putem internetskih bibliografskih baza" : "Nije pronađeno pouzdano podudaranje.");
      const finalSummary =
        customPageFetchFailed && parsedCustomSource
          ? `${rawSummary} (Napomena: zadana stranica ${parsedCustomSource.hostname} nije bila izravno dostupna, pa su pretraženi drugi izvori.)`
          : rawSummary;

      return NextResponse.json({
        success: true,
        bookId,
        found,
        matchConfidence: gemini.data?.matchConfidence || (found ? "medium" : "none"),
        sourceSummary: finalSummary,
        matchReasoning,
        matchedCriteria,
        discrepancies,
        sourceUrl: String(
          (hasCustomPageContent && customPageData?.finalUrl) ||
            gemini.data?.sourceUrl ||
            customSourceUrl ||
            gemini.groundingUrls?.[0]?.url ||
            candidates[0]?.infoLink ||
            ""
        ).trim(),
        proposals,
        coverProposal,
        coverCandidates: verifiedCovers,
        usedModel: gemini.model || null,
        quota: gemini.quota,
      });
    }

    if (action === "download_cover") {
      const bookId = body?.bookId ? Number(body.bookId) : 0;
      const rawImageUrl = normalizeBookCoverUrl(body?.imageUrl);
      const parsedUrl = parseSafeExternalUrl(rawImageUrl);
      if (!parsedUrl) {
        return NextResponse.json(
          { error: "Neispravan ili nedopušten URL slike naslovnice." },
          { status: 400 }
        );
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      try {
        const imgRes = await fetch(parsedUrl.toString(), {
          signal: controller.signal,
          redirect: "follow",
          headers: {
            "User-Agent": BROWSER_USER_AGENT,
            Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
            Referer: `${parsedUrl.origin}/`,
          },
        });
        if (!imgRes.ok) {
          return NextResponse.json({ error: `Nije moguće preuzeti sliku naslovnice (${imgRes.status}).` }, { status: 502 });
        }

        const safeFinal = parseSafeExternalUrl(imgRes.url || parsedUrl.toString());
        if (!safeFinal) {
          return NextResponse.json({ error: "Preusmjeravanje na nedopuštenu adresu nije dozvoljeno." }, { status: 403 });
        }

        const arrBuf = await imgRes.arrayBuffer();
        if (arrBuf.byteLength < 1024 || arrBuf.byteLength > 5 * 1024 * 1024) {
          return NextResponse.json({ error: "Veličina slike mora biti između 1 KB i 5 MB." }, { status: 400 });
        }

        const buf = Buffer.from(arrBuf);
        const contentType = String(imgRes.headers.get("content-type") || "").toLowerCase();
        const resolved = resolveMimeTypeAndExt(contentType, buf);
        if (!resolved) {
          return NextResponse.json({ error: "Preuzeti sadržaj nije valjana slika naslovnice." }, { status: 400 });
        }

        const uploadDir = process.env.UPLOAD_FOLDER || path.join(process.cwd(), "data", "uploads");
        if (!existsSync(uploadDir)) {
          await mkdir(uploadDir, { recursive: true });
        }
        const filename = `book_cover_${bookId || "new"}_${Date.now()}${resolved.ext}`;
        await writeFile(path.join(uploadDir, filename), buf);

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
