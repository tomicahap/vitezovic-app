"use client";

import React, { useMemo, useRef, useState } from "react";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  ModalActionFooter,
  CloseActionButton,
  SaveActionButton,
} from "@/components/ui/action-bar";
import { formatDateDMY } from "@/lib/utils";
import {
  Upload,
  FileSpreadsheet,
  Sparkles,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Landmark,
  Search,
} from "lucide-react";

export interface StatementTransactionRow {
  tempId: string;
  date: string;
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
  selected: boolean;
}

interface BankStatementImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  members: Array<{ id: number; name: string; registryNumber?: string; membershipNumber?: string; oib?: string }>;
  onImported?: () => Promise<void> | void;
}

export function BankStatementImportDialog({
  open,
  onOpenChange,
  members,
  onImported,
}: BankStatementImportDialogProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState("");
  const [parsing, setParsing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [usedAi, setUsedAi] = useState(false);
  const [rows, setRows] = useState<StatementTransactionRow[]>([]);
  const [searchFilter, setSearchFilter] = useState("");

  function normalizeXlsxRows(rawObjects: Record<string, any>[]) {
    return rawObjects.map((obj) => {
      const entries = Object.entries(obj);
      const findVal = (patterns: string[]) => {
        for (const [k, v] of entries) {
          const kl = k.toLowerCase();
          if (patterns.some((p) => kl.includes(p)) && v !== undefined && v !== null && String(v).trim() !== "") {
            return String(v).trim();
          }
        }
        return "";
      };
      return {
        date: findVal(["datum", "date", "valut", "knji"]),
        amount: findVal(["iznos", "amount", "potraž", "potraz", "uplat", "priljev", "credit"]),
        payerName: findVal(["platitelj", "uplatitelj", "naziv", "ime", "partner", "payer"]),
        description: findVal(["opis", "svrha", "napomena", "description"]),
        reference: findVal(["poziv", "referenc", "reference"]),
        oib: findVal(["oib"]),
      };
    });
  }

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setParsing(true);
    setUsedAi(false);

    try {
      const lower = file.name.toLowerCase();
      let payload: any = { fileName: file.name };

      if (lower.endsWith(".xlsx") || lower.endsWith(".xls")) {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: "array", raw: false });
        const firstSheet = wb.SheetNames[0];
        if (!firstSheet) {
          toast.error("Excel datoteka ne sadrži niti jedan radni list.");
          setParsing(false);
          return;
        }
        const json = XLSX.utils.sheet_to_json<Record<string, any>>(wb.Sheets[firstSheet], { defval: "" });
        payload.fileType = "rows";
        payload.rows = normalizeXlsxRows(json);
      } else if (lower.endsWith(".xml")) {
        payload.fileType = "xml";
        payload.content = await file.text();
      } else {
        payload.fileType = "csv";
        payload.content = await file.text();
      }

      const res = await fetch("/api/ai/bank-statement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "parse_and_match", ...payload }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Neuspješno čitanje bankovnog izvoda.");
        setParsing(false);
        return;
      }

      const txs: StatementTransactionRow[] = (data.transactions || []).map((t: any) => ({
        ...t,
        selected: !t.isDuplicate && ((t.category === "membership" && Boolean(t.matchedMemberId)) || t.category === "donation"),
      }));

      setRows(txs);
      setUsedAi(Boolean(data.usedAi));
      toast.success(`Učitano ${txs.length} priljeva za pregled i potvrdu.`);
    } catch (err) {
      console.error(err);
      toast.error("Greška pri učitavanju datoteke bankovnog izvoda.");
    } finally {
      setParsing(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function updateRow(tempId: string, patch: Partial<StatementTransactionRow>) {
    setRows((prev) => prev.map((r) => (r.tempId === tempId ? { ...r, ...patch } : r)));
  }

  const visibleRows = useMemo(() => {
    const q = searchFilter.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.payerName.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.matchedMemberName.toLowerCase().includes(q) ||
        r.oib.includes(q)
    );
  }, [rows, searchFilter]);

  const confirmedRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.selected &&
          r.category !== "skip" &&
          (r.category === "donation" || (r.category === "membership" && Boolean(r.matchedMemberId)))
      ),
    [rows]
  );

  async function handleConfirmApply() {
    if (confirmedRows.length === 0) {
      toast.warning("Označite barem jednu valjanu uplatu (članarinu s odabranim članom ili donaciju).");
      return;
    }

    setApplying(true);
    try {
      const res = await fetch("/api/ai/bank-statement", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply_confirmed",
          items: confirmedRows.map((r) => ({
            category: r.category,
            memberId: r.matchedMemberId,
            payerName: r.payerName,
            oib: r.oib,
            amount: r.amount,
            date: r.date,
            note: r.note,
            reference: r.reference,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || "Greška pri knjiženju uplata.");
        setApplying(false);
        return;
      }

      toast.success(
        `Knjiženo ${data.bookedMembers || 0} članarina i ${data.bookedDonations || 0} donacija${
          data.skippedDuplicates ? ` (preskočeno ${data.skippedDuplicates} duplikata)` : ""
        }.`
      );
      await onImported?.();
      setRows([]);
      setFileName("");
      onOpenChange(false);
    } catch {
      toast.error("Mrežna greška pri spremanju potvrđenih uplata.");
    } finally {
      setApplying(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[96vw] max-w-5xl max-h-[90vh] flex flex-col p-0 overflow-hidden bg-background">
        <DialogHeader className="px-6 py-4 border-b border-border bg-card shrink-0">
          <DialogTitle className="font-serif text-xl flex items-center gap-2 text-[#1B2B36]">
            <Landmark className="h-5 w-5 text-[#CEA369]" />
            Uvoz bankovnog izvoda (CSV / CAMT.053 XML / Excel)
          </DialogTitle>
          <DialogDescription className="text-xs">
            Automatsko prepoznavanje članarina po OIB-u, matičnom broju i imenu uz obaveznu ljudsku potvrdu prije knjiženja.
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          <div className="rounded-xl border border-[#CEA369]/60 bg-[#FBF9F6] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#1B2B36] flex items-center gap-2">
                <FileSpreadsheet className="h-4 w-4 text-[#CEA369]" />
                {fileName ? `Datoteka: ${fileName}` : "Odaberite izvod žiro računa (.csv, .xml, .xlsx)"}
              </p>
              <p className="text-xs text-muted-foreground">
                Duplikati (isti datum i iznos) automatski su odznačeni. Ništa se ne knjiži dok ne kliknete „Potvrdi i proknjiži”.
              </p>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".csv,.xml,.xlsx,.xls"
              className="hidden"
              onChange={handleFileSelect}
            />
            <Button
              type="button"
              variant="outline"
              disabled={parsing}
              onClick={() => fileRef.current?.click()}
              className="shrink-0 gap-2 rounded-full border-[#CEA369] bg-white text-[#1B2B36]"
            >
              {parsing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4 text-[#D97706]" />}
              {parsing ? "Obrada izvoda..." : rows.length > 0 ? "Učitaj drugi izvod" : "Učitaj izvod"}
            </Button>
          </div>

          {rows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline" className="bg-white">Ukupno priljeva: {rows.length}</Badge>
                  <Badge className="bg-emerald-100 text-emerald-800 border-emerald-300">
                    Odabrano za knjiženje: {confirmedRows.length}
                  </Badge>
                  <Badge className="bg-amber-100 text-amber-800 border-amber-300">
                    Duplikati: {rows.filter((r) => r.isDuplicate).length}
                  </Badge>
                  {usedAi && (
                    <Badge className="bg-purple-100 text-purple-800 border-purple-300 gap-1">
                      <Sparkles className="h-3 w-3" /> AI dopunsko uparivanje aktivno
                    </Badge>
                  )}
                </div>
                <div className="relative w-full sm:w-64">
                  <Search className="h-3.5 w-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
                  <Input
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    placeholder="Filtriraj platitelja ili opis..."
                    className="pl-8 h-8 text-xs bg-white"
                  />
                </div>
              </div>

              <div className="space-y-2.5">
                {visibleRows.map((row) => (
                  <div
                    key={row.tempId}
                    className={`rounded-xl border p-3.5 transition-colors ${
                      row.isDuplicate
                        ? "border-amber-300 bg-amber-50/40"
                        : row.selected
                        ? "border-emerald-300 bg-emerald-50/30"
                        : "border-border bg-white"
                    }`}
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center gap-3 justify-between">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <Checkbox
                          checked={row.selected}
                          onCheckedChange={(val) => updateRow(row.tempId, { selected: Boolean(val) })}
                          className="mt-1"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-[#1B2B36]">
                              {formatDateDMY(row.date)}
                            </span>
                            <span className="font-mono text-sm font-bold text-emerald-700">
                              +{row.amount.toFixed(2)} €
                            </span>
                            <span className="text-sm font-semibold text-foreground truncate">
                              {row.payerName}
                            </span>
                            {row.oib && (
                              <Badge variant="outline" className="text-[10px] font-mono">
                                OIB: {row.oib}
                              </Badge>
                            )}
                            {row.confidence === "high" && !row.isDuplicate && (
                              <Badge className="bg-emerald-100 text-emerald-800 text-[10px] gap-1">
                                <CheckCircle2 className="h-3 w-3" /> Pouzdano
                              </Badge>
                            )}
                            {row.aiSuggested && (
                              <Badge className="bg-purple-100 text-purple-800 text-[10px] gap-1">
                                <Sparkles className="h-3 w-3" /> AI prijedlog
                              </Badge>
                            )}
                            {row.isDuplicate && (
                              <Badge className="bg-amber-100 text-amber-900 border-amber-300 text-[10px] gap-1">
                                <AlertTriangle className="h-3 w-3" /> Duplikat u bazi
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground break-words">
                            {row.description || "Bez opisa"} {row.reference ? ` • Poziv: ${row.reference}` : ""}
                          </p>
                          <p className="text-[11px] text-slate-600">
                            {row.isDuplicate ? row.duplicateReason : row.matchReason}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
                        <select
                          value={row.category}
                          onChange={(e) => {
                            const cat = e.target.value as "membership" | "donation" | "skip";
                            updateRow(row.tempId, {
                              category: cat,
                              selected: cat !== "skip" && !row.isDuplicate && (cat === "donation" || Boolean(row.matchedMemberId)),
                            });
                          }}
                          className="h-8 rounded-lg border border-border bg-white px-2.5 text-xs font-medium"
                        >
                          <option value="membership">Članarina</option>
                          <option value="donation">Donacija</option>
                          <option value="skip">Preskoči</option>
                        </select>

                        {row.category === "membership" && (
                          <select
                            value={row.matchedMemberId || ""}
                            onChange={(e) => {
                              const id = e.target.value ? Number(e.target.value) : null;
                              const m = members.find((mem) => mem.id === id);
                              updateRow(row.tempId, {
                                matchedMemberId: id,
                                matchedMemberName: m?.name || "",
                                selected: Boolean(id) && !row.isDuplicate,
                              });
                            }}
                            className="h-8 max-w-[220px] rounded-lg border border-border bg-white px-2.5 text-xs"
                          >
                            <option value="">-- Odaberi člana --</option>
                            {members
                              .slice()
                              .sort((a, b) => a.name.localeCompare(b.name, "hr"))
                              .map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.name} {m.registryNumber ? `(#${m.registryNumber})` : ""}
                                </option>
                              ))}
                          </select>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <ModalActionFooter
          className="shrink-0"
          right={
            <>
              <CloseActionButton label="Zatvori prozor" onClick={() => onOpenChange(false)} />
              <SaveActionButton
                label={`Potvrdi i proknjiži (${confirmedRows.length})`}
                loading={applying}
                disabled={applying || confirmedRows.length === 0}
                onClick={handleConfirmApply}
              />
            </>
          }
        />
      </DialogContent>
    </Dialog>
  );
}
