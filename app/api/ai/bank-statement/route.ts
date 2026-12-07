import { NextRequest, NextResponse } from "next/server";
import { requireModuleAccess } from "@/lib/module-auth-server";
import { callGeminiJson } from "@/lib/ai-assistant-server";
import { DatabaseService, getAppDb } from "@/lib/database";
import { MemberService, isAdminRecord } from "@/src/services/member-service";
import { computeMemberStates, StatusSettings } from "@/lib/member-status";
import { generateId, formatDateDMY } from "@/lib/utils";
import { db as mailcrawlDb, insertManualDonation, normalizeName } from "@/lib/mailcrawl/db";

export const dynamic = "force-dynamic";

const memberService = new MemberService();

export interface ParsedStatementTx {
  tempId: string;
  date: string; // YYYY-MM-DD
  amount: number;
  payerName: string;
  oib: string;
  description: string;
  reference: string;
  category: "membership" | "donation" | "skip";
  matchedMemberId: number | null;
  matchedMemberName: string;
  confidence: "high" | "medium" | "low";
  matchReason: string;
  isDuplicate: boolean;
  duplicateReason: string;
  note: string;
  aiSuggested?: boolean;
}

function normalizeCro(val: string | undefined | null): string {
  return String(val || "")
    .toLowerCase()
    .replace(/č/g, "c")
    .replace(/ć/g, "c")
    .replace(/đ/g, "d")
    .replace(/š/g, "s")
    .replace(/ž/g, "z")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseIsoDate(raw: string | undefined | null): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }
  const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  const d = new Date(s);
  if (!isNaN(d.getTime())) {
    return d.toISOString().slice(0, 10);
  }
  return "";
}

function parseAmount(raw: unknown): number {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  let s = String(raw || "").trim();
  if (!s) return 0;
  s = s.replace(/\s+/g, "").replace(/EUR|HRK|€/gi, "");
  // Format 1.234,56 -> 1234.56
  if (s.includes(",") && s.includes(".")) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  }
  const num = Number(s);
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : 0;
}

function extractOib(text: string): string {
  const matches = text.match(/\b\d{11}\b/g);
  return matches && matches.length > 0 ? matches[0] : "";
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseCsvStatement(content: string) {
  const lines = content
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const first = lines[0];
  const semiCount = (first.match(/;/g) || []).length;
  const commaCount = (first.match(/,/g) || []).length;
  const tabCount = (first.match(/\t/g) || []).length;
  const delimiter = tabCount > semiCount && tabCount > commaCount ? "\t" : semiCount >= commaCount ? ";" : ",";

  const headers = splitCsvLine(first, delimiter).map((h) => normalizeCro(h));
  const findIdx = (patterns: string[]) =>
    headers.findIndex((h) => patterns.some((p) => h.includes(p)));

  const dateIdx = findIdx(["datum", "date", "valut", "knjiz"]);
  const amountIdx = findIdx(["iznos", "amount", "potraz", "uplat", "priljev", "credit"]);
  const debitIdx = findIdx(["duguj", "isplat", "debit"]);
  const payerIdx = findIdx(["platitelj", "uplatitelj", "naziv", "ime", "partner", "payer", "debtor"]);
  const descIdx = findIdx(["opis", "svrha", "napomena", "detail", "description", "remittance"]);
  const refIdx = findIdx(["poziv", "referenc", "model", "reference"]);
  const oibIdx = findIdx(["oib", "mb"]);

  const parsedRows: Array<{
    date: string;
    amount: number;
    payerName: string;
    description: string;
    reference: string;
    oib: string;
  }> = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    if (cols.length < 2) continue;

    let amount = amountIdx >= 0 ? parseAmount(cols[amountIdx]) : 0;
    if (amount === 0 && debitIdx >= 0) {
      // Ako je stupac duguje popunjen a potražuje 0, to je odljev pa preskačemo
      continue;
    }
    if (amount <= 0) continue;

    // Provjeri eksplicitni D/C indikator ako postoji stupac
    const rowNorm = cols.map((c) => normalizeCro(c));
    if (rowNorm.some((c) => c === "dbit" || c === "d")) {
      // Samo ako nema zasebnog stupca potražuje
      if (amountIdx < 0) continue;
    }

    const date = parseIsoDate(dateIdx >= 0 ? cols[dateIdx] : cols[0]);
    if (!date) continue;

    const payerName = payerIdx >= 0 ? cols[payerIdx] || "" : "";
    const description = descIdx >= 0 ? cols[descIdx] || "" : "";
    const reference = refIdx >= 0 ? cols[refIdx] || "" : "";
    const explicitOib = oibIdx >= 0 ? extractOib(cols[oibIdx] || "") : "";
    const oib = explicitOib || extractOib(`${payerName} ${description} ${reference}`);

    parsedRows.push({ date, amount, payerName, description, reference, oib });
  }

  return parsedRows;
}

function getTagText(xml: string, tagName: string): string {
  const re = new RegExp(`<(?:[a-zA-Z0-9_-]+:)?${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[a-zA-Z0-9_-]+:)?${tagName}>`, "i");
  const m = xml.match(re);
  return m ? m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "";
}

function parseCamt053Xml(content: string) {
  const entries = content.match(/<(?:[a-zA-Z0-9_-]+:)?Ntry\b[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?Ntry>/gi) || [];
  const parsedRows: Array<{
    date: string;
    amount: number;
    payerName: string;
    description: string;
    reference: string;
    oib: string;
  }> = [];

  for (const ntry of entries) {
    const cdtDbt = getTagText(ntry, "CdtDbtInd").toUpperCase();
    if (cdtDbt && cdtDbt !== "CRDT") continue;

    const amt = parseAmount(getTagText(ntry, "Amt"));
    if (amt <= 0) continue;

    const bookDt = getTagText(getTagText(ntry, "BookgDt") || ntry, "Dt") || getTagText(getTagText(ntry, "ValDt") || ntry, "Dt");
    const date = parseIsoDate(bookDt) || new Date().toISOString().slice(0, 10);

    const dbtrBlock = getTagText(ntry, "Dbtr");
    const payerName = getTagText(ntry, "Dbtr") ? (ntry.match(/<(?:[a-zA-Z0-9_-]+:)?Dbtr\b[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?Dbtr>/i)?.[0] ? getTagText(ntry.match(/<(?:[a-zA-Z0-9_-]+:)?Dbtr\b[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?Dbtr>/i)![0], "Nm") : dbtrBlock) : "";
    const ustrd = getTagText(ntry, "Ustrd") || getTagText(ntry, "AddtlNtryInf");
    const ref = getTagText(ntry, "Ref") || getTagText(ntry, "EndToEndId");
    const oib = extractOib(`${payerName} ${ustrd} ${ref}`);

    parsedRows.push({
      date,
      amount: amt,
      payerName: payerName || "Nepoznati uplatitelj",
      description: ustrd,
      reference: ref === "NOTPROVIDED" ? "" : ref,
      oib,
    });
  }

  return parsedRows;
}

export async function POST(request: NextRequest) {
  try {
    const auth = requireModuleAccess(request, "finances", {
      requireEdit: true,
      allowMemberAction: "uvoz_bankovnog_izvoda",
    });
    if (!auth.ok) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }

    const body = await request.json();
    const action = String(body?.action || "");

    if (action === "parse_and_match") {
      const fileType = String(body?.fileType || "csv");
      const content = String(body?.content || "");
      let rawRows: Array<{
        date: string;
        amount: number;
        payerName: string;
        description: string;
        reference: string;
        oib?: string;
      }> = [];

      if (fileType === "xml") {
        rawRows = parseCamt053Xml(content);
      } else if (fileType === "rows" && Array.isArray(body?.rows)) {
        rawRows = body.rows
          .map((r: any) => {
            const amount = parseAmount(r.amount);
            const date = parseIsoDate(r.date);
            const payerName = String(r.payerName || "").trim();
            const description = String(r.description || "").trim();
            const reference = String(r.reference || "").trim();
            const oib = String(r.oib || "").trim() || extractOib(`${payerName} ${description} ${reference}`);
            return { date, amount, payerName, description, reference, oib };
          })
          .filter((r: any) => r.amount > 0 && Boolean(r.date));
      } else {
        rawRows = parseCsvStatement(content);
      }

      if (rawRows.length === 0) {
        return NextResponse.json(
          { error: "U učitanom izvodu nisu pronađene pozitivne (priljevne) uplate ili format stupaca nije prepoznat." },
          { status: 400 }
        );
      }

      const allMembers = (await memberService.getAllMembers()).filter((m: any) => !isAdminRecord(m));
      const appDb = getAppDb();
      const existingPaymentsRows = appDb
        .prepare("SELECT memberId, date, amount FROM payments")
        .all() as Array<{ memberId: number; date: string; amount: number }>;

      let existingDonations: Array<{ name_norm: string; oib: string; donated_at: string; donated_amount: string }> = [];
      try {
        existingDonations = mailcrawlDb
          .prepare("SELECT name, oib, donated_at, donated_amount FROM leads WHERE status = 'donor' OR COALESCE(donated_at, '') != ''")
          .all()
          .map((r: any) => ({
            name_norm: normalizeName(r.name || ""),
            oib: String(r.oib || "").trim(),
            donated_at: String(r.donated_at || "").slice(0, 10),
            donated_amount: String(r.donated_amount || "0"),
          }));
      } catch {}

      const memberIndex = allMembers.map((m: any) => ({
        id: Number(m.id),
        name: String(m.name || "").trim(),
        nameNorm: normalizeCro(m.name),
        maidenNorm: normalizeCro(m.maidenName || m.maiden_name),
        oib: String(m.oib || "").trim(),
        regNum: String(m.registryNumber || m.membershipNumber || "").trim(),
        payments: Array.isArray(m.payments) ? m.payments : [],
      }));

      const transactions: ParsedStatementTx[] = rawRows.map((row, idx) => {
        const combinedNorm = normalizeCro(`${row.payerName} ${row.description} ${row.reference}`);
        const payerNorm = normalizeCro(row.payerName);
        const oib = String(row.oib || "").trim();

        let matched: (typeof memberIndex)[number] | null = null;
        let confidence: "high" | "medium" | "low" = "low";
        let matchReason = "Nema automatskog poklapanja";
        let category: "membership" | "donation" | "skip" = "membership";

        const isDonationKeyword = /\b(donacij|darovan|potpor|prilog|sponzor)\b/.test(combinedNorm);

        // 1. OIB match
        if (oib) {
          const byOib = memberIndex.find((m) => m.oib && m.oib === oib);
          if (byOib) {
            matched = byOib;
            confidence = "high";
            matchReason = `Točan OIB člana (${oib})`;
          }
        }

        // 2. Točno podudaranje imena i prezimena
        if (!matched && payerNorm.length >= 4) {
          const exactNameMatches = memberIndex.filter(
            (m) => m.nameNorm === payerNorm || (m.maidenNorm && m.maidenNorm === payerNorm)
          );
          if (exactNameMatches.length === 1) {
            matched = exactNameMatches[0];
            confidence = "high";
            matchReason = "Točno podudaranje imena uplatitelja";
          } else {
            // Token match: ime + prezime u obrnutom redoslijedu ili unutar opisa
            const payerTokens = payerNorm.split(" ").filter((t) => t.length >= 2);
            const reverseHits = memberIndex.filter((m) => {
              const mTokens = m.nameNorm.split(" ").filter((t) => t.length >= 2);
              if (mTokens.length < 2) return false;
              const allInPayer = mTokens.every((t) => payerTokens.includes(t) || combinedNorm.includes(t));
              return allInPayer;
            });
            if (reverseHits.length === 1) {
              matched = reverseHits[0];
              confidence = "medium";
              matchReason = "Podudaranje imena i prezimena iz opisa/platitelja";
            }
          }
        }

        // 3. Matični broj u pozivu na broj (npr. HR00 123 ili samo 123 uz prezime u opisu)
        if (!matched && row.reference) {
          const refDigits = row.reference.replace(/\D+/g, "");
          if (refDigits.length >= 1 && refDigits.length <= 5) {
            const padded = refDigits.padStart(3, "0");
            const byNum = memberIndex.filter(
              (m) => m.regNum === refDigits || m.regNum === padded || String(m.id) === refDigits
            );
            if (byNum.length === 1) {
              matched = byNum[0];
              confidence = "medium";
              matchReason = `Matični broj #${byNum[0].regNum || byNum[0].id} u pozivu na broj`;
            }
          }
        }

        if (isDonationKeyword) {
          category = "donation";
          if (!matched) {
            confidence = "medium";
            matchReason = "Prepoznata ključna riječ za donaciju u opisu uplate";
          } else {
            matchReason += " + oznaka donacije";
          }
        } else if (!matched) {
          // Ako nije ni član ni donacija, defaultno postavi skip s niskom pouzdanošću
          category = row.amount >= 50 ? "donation" : "skip";
          confidence = "low";
        }

        // Provjera duplikata
        let isDuplicate = false;
        let duplicateReason = "";

        if (matched && category === "membership") {
          const dupInMember = matched.payments.some((p: any) => {
            const pDate = parseIsoDate(p?.date);
            return pDate === row.date && Math.abs(Number(p?.amount || 0) - row.amount) < 0.02;
          });
          const dupInTable = existingPaymentsRows.some(
            (p) => Number(p.memberId) === matched!.id && String(p.date || "").slice(0, 10) === row.date && Math.abs(Number(p.amount) - row.amount) < 0.02
          );
          if (dupInMember || dupInTable) {
            isDuplicate = true;
            duplicateReason = `Uplata člana (${row.amount.toFixed(2)} € na dan ${formatDateDMY(row.date)}) već postoji u evidenciji.`;
          }
        } else if (category === "donation") {
          const pNorm = normalizeName(row.payerName || "");
          const dupDonation = existingDonations.some(
            (d) =>
              d.donated_at === row.date &&
              Math.abs(parseAmount(d.donated_amount) - row.amount) < 0.02 &&
              ((oib && d.oib === oib) || (pNorm && d.name_norm === pNorm))
          );
          if (dupDonation) {
            isDuplicate = true;
            duplicateReason = `Donacija za ${row.payerName} (${row.amount.toFixed(2)} € na dan ${formatDateDMY(row.date)}) već je evidentirana.`;
          }
        }

        return {
          tempId: `tx-${idx + 1}`,
          date: row.date,
          amount: row.amount,
          payerName: row.payerName || "Nepoznati uplatitelj",
          oib,
          description: row.description,
          reference: row.reference,
          category,
          matchedMemberId: matched ? matched.id : null,
          matchedMemberName: matched ? matched.name : "",
          confidence,
          matchReason,
          isDuplicate,
          duplicateReason,
          note: row.description || (category === "donation" ? "Donacija s bankovnog izvoda" : "Članarina s bankovnog izvoda"),
        };
      });

      // 4. Opcionalni 1-poziv Gemini batch za najviše 20 nejasnih (low confidence) transakcija
      let usedAi = false;
      let quotaInfo: any = null;
      const ambiguous = transactions.filter((t) => t.confidence === "low" && !t.isDuplicate).slice(0, 20);
      if (ambiguous.length > 0 && memberIndex.length > 0) {
        const prompt = `Ti si financijski tajnik Hrvatskog rodoslovnog društva "Pavao Ritter Vitezović".
Pokušaj upariti sljedeće nejasne bankovne uplate (priljeve) s popisom članova Društva ili procijeni radi li se o donaciji ili ostaloj uplati (skip).
Budi konzervativan: predloži memberId SAMO ako se ime/prezime u opisu ili uplatitelju zaista podudara s članom (moguća su obrnuta imena, nadimci, djeca koja plaćaju za roditelja istog prezimena ili tipfeleri).

POPIS ČLANOVA (id|ime|broj):
${memberIndex.map((m) => `${m.id}|${m.name}|${m.regNum}`).join("\n")}

NEJASNE TRANSAKCIJE:
${JSON.stringify(
  ambiguous.map((a) => ({
    tempId: a.tempId,
    date: a.date,
    amount: a.amount,
    payerName: a.payerName,
    description: a.description,
    reference: a.reference,
  }))
)}

Vrati ISKLJUČIVO valjani JSON:
{
  "suggestions": [
    {
      "tempId": "tx-1",
      "category": "membership" | "donation" | "skip",
      "memberId": number | null,
      "reason": "Kratko obrazloženje na hrvatskom jeziku"
    }
  ]
}`;

        const gemini = await callGeminiJson<{
          suggestions?: Array<{ tempId: string; category?: "membership" | "donation" | "skip"; memberId?: number | null; reason?: string }>;
        }>({
          operation: "bank_statement_match",
          prompt,
          temperature: 0.1,
          priority: "operational",
        });

        quotaInfo = gemini.quota;
        if (gemini.ok && Array.isArray(gemini.data?.suggestions)) {
          usedAi = true;
          const byId = new Map(memberIndex.map((m) => [m.id, m]));
          for (const s of gemini.data.suggestions) {
            const target = transactions.find((t) => t.tempId === s.tempId);
            if (!target) continue;
            const suggestedMember = s.memberId ? byId.get(Number(s.memberId)) : undefined;
            if (suggestedMember) {
              target.matchedMemberId = suggestedMember.id;
              target.matchedMemberName = suggestedMember.name;
              target.category = s.category === "donation" ? "donation" : "membership";
              target.confidence = "medium";
              target.matchReason = `AI prijedlog: ${s.reason || "moguće poklapanje po imenu/opisu"}`;
              target.aiSuggested = true;
              // Ponovno provjeri duplikat za novopronađenog člana
              const dup = suggestedMember.payments.some((p: any) => {
                const pDate = parseIsoDate(p?.date);
                return pDate === target.date && Math.abs(Number(p?.amount || 0) - target.amount) < 0.02;
              });
              if (dup) {
                target.isDuplicate = true;
                target.duplicateReason = `Uplata člana (${target.amount.toFixed(2)} € na dan ${formatDateDMY(target.date)}) već postoji.`;
              }
            } else if (s.category === "donation" || s.category === "skip") {
              target.category = s.category;
              target.matchReason = `AI prijedlog: ${s.reason || (s.category === "donation" ? "vjerojatna donacija" : "ostala uplata")}`;
              target.aiSuggested = true;
            }
          }
        }
      }

      return NextResponse.json({
        success: true,
        usedAi,
        quota: quotaInfo,
        transactions,
        summary: {
          total: transactions.length,
          matchedMembers: transactions.filter((t) => t.category === "membership" && t.matchedMemberId).length,
          donations: transactions.filter((t) => t.category === "donation").length,
          duplicates: transactions.filter((t) => t.isDuplicate).length,
          unmatched: transactions.filter((t) => t.category === "skip" || (t.category === "membership" && !t.matchedMemberId)).length,
        },
      });
    }

    if (action === "apply_confirmed") {
      const items = Array.isArray(body?.items) ? body.items : [];
      if (items.length === 0) {
        return NextResponse.json({ error: "Nije odabrana niti jedna transakcija za knjiženje." }, { status: 400 });
      }

      const rawSettings = DatabaseService.getSettings() || {};
      const statusSettings: StatusSettings = {
        overdueAfterDays: Number(rawSettings.overdueAfterDays || 365),
        expiredAfterDays: Number(rawSettings.expiredAfterDays || 730),
        requirePaymentToBeActive: Boolean(rawSettings.requirePaymentToBeActive),
      };

      let bookedMembers = 0;
      let bookedDonations = 0;
      let skippedDuplicates = 0;

      for (const item of items) {
        const category = String(item?.category || "");
        const amount = parseAmount(item?.amount);
        const date = parseIsoDate(item?.date);
        const payerName = String(item?.payerName || "Nepoznati uplatitelj").trim();
        const oib = String(item?.oib || "").trim();
        const note = String(item?.note || "").trim();

        if (!date || amount <= 0) continue;

        if (category === "membership") {
          const memberId = Number(item?.memberId || 0);
          if (!memberId) continue;

          const member = await memberService.getMember(memberId);
          if (!member || isAdminRecord(member)) continue;

          const existingPayments = Array.isArray(member.payments) ? [...member.payments] : [];
          const isDup = existingPayments.some(
            (p: any) => parseIsoDate(p?.date) === date && Math.abs(Number(p?.amount || 0) - amount) < 0.02
          );
          if (isDup) {
            skippedDuplicates++;
            continue;
          }

          const paymentNote = note || "Uvoz bankovnog izvoda";
          const newPayment = {
            id: generateId(),
            date,
            amount,
            note: paymentNote,
            forYear: Number(date.slice(0, 4)),
          };
          const updatedPayments = [...existingPayments, newPayment];
          const computed = computeMemberStates({ ...member, payments: updatedPayments }, statusSettings);

          await memberService.updateMember(member.id, {
            payments: updatedPayments,
            status: computed.status,
            paymentStatus: computed.paymentStatus,
            status_clana: computed.status_clana,
            datum_zadnje_uplate: computed.datum_zadnje_uplate,
          });
          DatabaseService.addPayment(member.id, {
            date,
            amount,
            note: paymentNote,
          });
          bookedMembers++;
        } else if (category === "donation") {
          const pNorm = normalizeName(payerName);
          const existingDonors = mailcrawlDb
            .prepare("SELECT name, oib, donated_at, donated_amount FROM leads WHERE donated_at = ?")
            .all(date) as Array<any>;
          const isDup = existingDonors.some(
            (d) =>
              Math.abs(parseAmount(d.donated_amount) - amount) < 0.02 &&
              ((oib && String(d.oib || "").trim() === oib) || (pNorm && normalizeName(d.name || "") === pNorm))
          );
          if (isDup) {
            skippedDuplicates++;
            continue;
          }

          insertManualDonation({
            member_id: item?.memberId ? Number(item.memberId) : null,
            name: payerName,
            oib,
            donated_amount: amount.toFixed(2),
            donated_at: date,
            payment_method: "Žiro račun / Bankovni izvod",
            donation_note: note || "Uvoz bankovnog izvoda",
          });
          bookedDonations++;
        }
      }

      DatabaseService.insertLog({
        userId: auth.actor.id,
        userName: auth.actor.name,
        userRole: auth.actor.role,
        action: "Uvoz bankovnog izvoda",
        details: `Korisnik ${auth.actor.name} je potvrdio knjiženje bankovnog izvoda: ${bookedMembers} članarina, ${bookedDonations} donacija${skippedDuplicates > 0 ? ` (preskočeno ${skippedDuplicates} duplikata)` : ""}.`,
        timestamp: new Date().toISOString(),
      });

      return NextResponse.json({
        success: true,
        bookedMembers,
        bookedDonations,
        skippedDuplicates,
      });
    }

    return NextResponse.json({ error: "Nepoznata akcija za bankovni izvod." }, { status: 400 });
  } catch (error: any) {
    console.error("[Bank Statement Import] Greška:", error);
    return NextResponse.json(
      { error: error?.message || "Greška pri obradi bankovnog izvoda." },
      { status: 500 }
    );
  }
}
