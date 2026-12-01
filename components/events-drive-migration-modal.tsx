"use client"

import React, { useEffect, useRef, useState } from "react"
import { toast } from "sonner"
import {
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  FolderSync,
  HardDrive,
  Loader2,
  PauseCircle,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  CloseActionButton,
  ModalActionFooter,
  SaveActionButton,
} from "@/components/ui/action-bar"
import { formatBytesCompact } from "@/lib/inquiry-grouping"
import { formatDateDMY } from "@/lib/utils"

interface EventMigrationItem {
  entityType: "meeting" | "lecture"
  entityId: number
  title: string
  date: string
  typeLabel: string
  hasDriveFolder: boolean
  driveFolderUrl: string | null
  localFilesCount: number
  existingLocalFilesCount: number
  missingLocalFilesCount: number
  localBytes: number
  needsMigration: boolean
}

interface EventMigrationAnalysis {
  driveConfigured: boolean
  eventsRootFolderId: string | null
  summary: {
    totalEvents: number
    totalMeetings: number
    totalLectures: number
    pendingMigrationCount: number
    withoutDriveFolder: number
    withLocalFiles: number
    totalLocalAttachments: number
    existingLocalFiles: number
    missingLocalFiles: number
    totalLocalBytes: number
    totalLocalMB: number
  }
  items: EventMigrationItem[]
}

export function EventsDriveMigrationModal({
  open,
  defaultScope = "all",
  user,
  onClose,
  onCompleted,
}: {
  open: boolean
  defaultScope?: "all" | "meeting" | "lecture"
  user: any
  onClose: () => void
  onCompleted: () => void
}) {
  const [scope, setScope] = useState<"all" | "meeting" | "lecture">(defaultScope)
  const [loadingAnalysis, setLoadingAnalysis] = useState(false)
  const [analysis, setAnalysis] = useState<EventMigrationAnalysis | null>(null)
  const [analysisError, setAnalysisError] = useState("")
  const [deleteLocalAfterVerify, setDeleteLocalAfterVerify] = useState(true)

  const [isMigrating, setIsMigrating] = useState(false)
  const stopRequestedRef = useRef(false)
  const [progress, setProgress] = useState<{
    current: number
    total: number
    currentTitle: string
  } | null>(null)
  const [runStats, setRunStats] = useState<{
    processed: number
    foldersCreated: number
    filesMigrated: number
    filesSkipped: number
    deletedLocalFiles: number
    freedBytes: number
    missingFiles: string[]
    errors: string[]
    finished: boolean
    stoppedEarly: boolean
  } | null>(null)

  const getAuthHeaders = (): Record<string, string> => {
    if (!user) return {}
    return {
      "x-user-id": String(user.id ?? ""),
      "x-user-role": String(user.role ?? ""),
      "x-user-email": String(user.email ?? ""),
    }
  }

  const fetchAnalysis = async (targetScope = scope) => {
    setLoadingAnalysis(true)
    setAnalysisError("")
    try {
      const res = await fetch(`/api/events/drive/migrate?scope=${targetScope}`, {
        cache: "no-store",
        headers: getAuthHeaders(),
      })
      const data = await res.json()
      if (!res.ok) {
        throw new Error(data.error || "Greška pri analizi sjednica i predavanja.")
      }
      setAnalysis(data)
    } catch (e: any) {
      setAnalysisError(e?.message || "Nije moguće učitati analizu događaja.")
    } finally {
      setLoadingAnalysis(false)
    }
  }

  useEffect(() => {
    if (open) {
      setScope(defaultScope)
      setRunStats(null)
      setProgress(null)
      stopRequestedRef.current = false
      fetchAnalysis(defaultScope)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  if (!open) return null

  const handleScopeChange = (nextScope: "all" | "meeting" | "lecture") => {
    if (isMigrating) return
    setScope(nextScope)
    fetchAnalysis(nextScope)
  }

  const handleStartMigration = async () => {
    if (!analysis || !analysis.driveConfigured || analysis.items.length === 0 || isMigrating) return

    setIsMigrating(true)
    stopRequestedRef.current = false
    const total = analysis.items.length
    const stats = {
      processed: 0,
      foldersCreated: 0,
      filesMigrated: 0,
      filesSkipped: 0,
      deletedLocalFiles: 0,
      freedBytes: 0,
      missingFiles: [] as string[],
      errors: [] as string[],
      finished: false,
      stoppedEarly: false,
    }
    setRunStats({ ...stats })

    for (let i = 0; i < analysis.items.length; i++) {
      if (stopRequestedRef.current) {
        stats.stoppedEarly = true
        break
      }

      const item = analysis.items[i]
      setProgress({
        current: i + 1,
        total,
        currentTitle: `${item.typeLabel}: ${item.title} (#${item.entityId})`,
      })

      try {
        const res = await fetch("/api/events/drive/migrate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...getAuthHeaders(),
          },
          body: JSON.stringify({
            entityType: item.entityType,
            entityId: item.entityId,
            deleteLocalAfterVerify,
            actor: user ? { id: user.id, name: user.name, role: user.role, email: user.email } : undefined,
          }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || data.error) {
          stats.errors.push(`${item.typeLabel} #${item.entityId}: ${data.error || "nepoznata greška"}`)
        } else {
          stats.processed++
          if (data.folderCreated) stats.foldersCreated++
          stats.filesMigrated += Number(data.filesMigrated || 0)
          stats.filesSkipped += Number(data.filesSkipped || 0)
          stats.deletedLocalFiles += Array.isArray(data.deletedLocalFiles)
            ? data.deletedLocalFiles.length
            : 0
          stats.freedBytes += Number(data.freedBytes || 0)
          if (Array.isArray(data.missingFiles) && data.missingFiles.length > 0) {
            for (const mf of data.missingFiles) {
              stats.missingFiles.push(`${item.typeLabel} #${item.entityId}: ${mf}`)
            }
          }
        }
      } catch (err: any) {
        stats.errors.push(`${item.typeLabel} #${item.entityId}: ${err?.message || "mrežna pogreška"}`)
      }

      setRunStats({ ...stats })
    }

    stats.finished = true
    setRunStats({ ...stats })
    setIsMigrating(false)
    setProgress(null)

    await fetchAnalysis(scope)
    onCompleted()

    if (stats.errors.length === 0 && !stats.stoppedEarly) {
      toast.success(
        `Migracija dovršena: kreirano ${stats.foldersCreated} mapa, preneseno ${stats.filesMigrated} slika i priloga u „SJEDNICE I PREDAVANJA”.`
      )
    } else if (stats.stoppedEarly) {
      toast.info("Migracija je pauzirana nakon trenutnog događaja.")
    } else {
      toast.warning(`Migracija završena uz ${stats.errors.length} upozorenja.`)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
      <div className="bg-background border border-border rounded-3xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="p-5 sm:p-6 border-b border-border flex items-start justify-between gap-4 bg-card">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#1E3A5F] bg-[#FEFCE8] border border-[#CEA369] px-2.5 py-0.5 rounded-full mb-1.5">
              <CloudUpload className="h-3.5 w-3.5 text-[#D97706]" />
              Google Drive — SJEDNICE I PREDAVANJA
            </div>
            <h3 className="font-serif text-xl sm:text-2xl font-bold text-primary">
              Prebacivanje priloga i slika na Google Drive
            </h3>
            <p className="text-xs text-muted-foreground mt-1">
              Kreira podmapu za svaku sjednicu, skupštinu, sastanak, predavanje i gostovanje unutar mape „SJEDNICE I PREDAVANJA” te sigurno seli sve slike i dokumente sa servera na Drive.
            </p>
          </div>
          <button
            type="button"
            disabled={isMigrating}
            onClick={onClose}
            aria-label="Zatvori prozor"
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-50 shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {/* Scope filter */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "all" as const, label: "Sve (Sjednice + Predavanja/Gostovanja)" },
              { id: "meeting" as const, label: "Samo sjednice i skupštine" },
              { id: "lecture" as const, label: "Samo predavanja i gostovanja" },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={isMigrating}
                onClick={() => handleScopeChange(opt.id)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                  scope === opt.id
                    ? "bg-[#1E3A5F] text-white border-[#CEA369]"
                    : "bg-card text-muted-foreground border-border hover:bg-muted/50"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {loadingAnalysis && !analysis ? (
            <div className="py-12 flex flex-col items-center justify-center text-muted-foreground gap-2">
              <Loader2 className="h-7 w-7 animate-spin text-primary" />
              <p className="text-xs font-medium">Analiziram sjednice, predavanja i datoteke na serveru…</p>
            </div>
          ) : analysisError ? (
            <div className="rounded-2xl border border-red-300 bg-red-50 p-4 text-xs text-red-900 flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-2">
                <p className="font-semibold">{analysisError}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => fetchAnalysis(scope)} className="h-8 rounded-full">
                  <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Pokušaj ponovno
                </Button>
              </div>
            </div>
          ) : analysis ? (
            <>
              {!analysis.driveConfigured && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950 flex items-start gap-2.5">
                  <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Google Drive nije konfiguriran u Postavkama</p>
                    <p className="mt-0.5">
                      Najprije u Postavkama → Integracije unesite Service Account JSON ključ i ID glavne Google Drive mape Društva.
                    </p>
                  </div>
                </div>
              )}

              {/* Summary Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="rounded-2xl border border-border bg-card p-3">
                  <p className="text-[11px] font-bold uppercase text-muted-foreground">Ukupno događaja</p>
                  <p className="font-serif text-2xl font-bold text-primary mt-0.5">
                    {analysis.summary.totalEvents}
                  </p>
                  <p className="text-[10px] text-muted-foreground">
                    {analysis.summary.totalMeetings} sjed. • {analysis.summary.totalLectures} pred./gost.
                  </p>
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-3">
                  <p className="text-[11px] font-bold uppercase text-amber-900">Bez Drive mape</p>
                  <p className="font-serif text-2xl font-bold text-amber-800 mt-0.5">
                    {analysis.summary.withoutDriveFolder}
                  </p>
                </div>
                <div className="rounded-2xl border border-blue-200 bg-blue-50/40 p-3">
                  <p className="text-[11px] font-bold uppercase text-blue-900">Priloga na serveru</p>
                  <p className="font-serif text-2xl font-bold text-blue-900 mt-0.5">
                    {analysis.summary.existingLocalFiles}
                  </p>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3">
                  <p className="text-[11px] font-bold uppercase text-emerald-900">Za osloboditi</p>
                  <p className="font-serif text-xl font-bold text-emerald-800 mt-1">
                    {formatBytesCompact(analysis.summary.totalLocalBytes)}
                  </p>
                </div>
              </div>

              {analysis.summary.missingLocalFiles > 0 && (
                <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex items-start gap-2">
                  <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                  <span>
                    Uočeno je <strong>{analysis.summary.missingLocalFiles}</strong> referenciranih lokalnih datoteka kojih fizički nema u mapi{" "}
                    <code>uploads/</code> — one će ostati netaknute u evidenciji.
                  </span>
                </div>
              )}

              {analysis.summary.pendingMigrationCount === 0 ? (
                <div className="rounded-2xl border border-emerald-300 bg-emerald-50/70 p-5 text-center space-y-1.5">
                  <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
                  <p className="font-bold text-sm text-emerald-950">
                    Svi događaji u odabranom opsegu već su na Google Driveu!
                  </p>
                  <p className="text-xs text-emerald-900/80">
                    Nema sjednica ni predavanja bez mape u „SJEDNICE I PREDAVANJA” niti lokalnih slika/dokumenata za prijenos.
                  </p>
                </div>
              ) : (
                <>
                  <label className="flex items-start gap-2.5 rounded-2xl border border-border bg-muted/20 p-3.5 cursor-pointer text-xs">
                    <input
                      type="checkbox"
                      checked={deleteLocalAfterVerify}
                      disabled={isMigrating}
                      onChange={(e) => setDeleteLocalAfterVerify(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-300"
                    />
                    <span>
                      <strong className="text-foreground flex items-center gap-1.5">
                        <Trash2 className="h-3.5 w-3.5 text-primary" />
                        Obriši izvorne lokalne slike i datoteke sa servera nakon potvrđenog prijenosa
                      </strong>
                      <span className="text-muted-foreground block mt-0.5">
                        Datoteka se briše s diska hostinga tek nakon potvrde Drive API-ja, ažuriranja SQLite baze i provjere da je nijedan drugi zapis u sustavu ne koristi.
                      </span>
                    </span>
                  </label>

                  <div className="rounded-2xl border border-border bg-card overflow-hidden">
                    <div className="px-4 py-2.5 bg-muted/40 border-b border-border flex items-center justify-between text-xs font-bold text-primary">
                      <span className="flex items-center gap-1.5">
                        <FolderSync className="h-3.5 w-3.5 text-[#CEA369]" />
                        Događaji za obradu ({analysis.items.length})
                      </span>
                      <span className="text-[11px] font-normal text-muted-foreground">
                        Idempotentno — sigurno za ponavljanje
                      </span>
                    </div>
                    <div className="max-h-52 overflow-y-auto divide-y divide-border/60">
                      {analysis.items.map((item) => (
                        <div
                          key={`${item.entityType}-${item.entityId}`}
                          className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="font-semibold text-foreground truncate">
                              {item.title}
                            </p>
                            <p className="text-[11px] text-muted-foreground truncate">
                              {item.typeLabel} • {formatDateDMY(item.date)} • #{item.entityId}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {!item.hasDriveFolder && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[10px] font-semibold">
                                Nova mapa
                              </span>
                            )}
                            {item.localFilesCount > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-900 text-[10px] font-semibold inline-flex items-center gap-1">
                                <HardDrive className="h-2.5 w-2.5" />
                                {item.existingLocalFilesCount}/{item.localFilesCount} ({formatBytesCompact(item.localBytes)})
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {progress && (
                <div className="rounded-2xl border border-[#CEA369] bg-[#FEFCE8] p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[#1E3A5F]">
                    <span className="flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-[#D97706]" />
                      Migracija u tijeku: {progress.current} / {progress.total}
                    </span>
                    <span>{Math.round((progress.current / progress.total) * 100)}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-amber-200/70 overflow-hidden">
                    <div
                      className="h-full bg-[#1E3A5F] transition-all duration-300"
                      style={{ width: `${Math.round((progress.current / progress.total) * 100)}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-amber-950 truncate">{progress.currentTitle}</p>
                </div>
              )}

              {runStats && (
                <div className="rounded-2xl border border-border bg-muted/25 p-4 space-y-2 text-xs">
                  <p className="font-bold text-primary">
                    {runStats.finished
                      ? runStats.stoppedEarly
                        ? "Migracija pauzirana (možete je nastaviti kasnije)"
                        : "Rezultat migracije"
                      : "Dosadašnji napredak"}
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div>Obrađeno događaja: <strong>{runStats.processed}</strong></div>
                    <div>Kreirano mapa: <strong>{runStats.foldersCreated}</strong></div>
                    <div>Preneseno na Drive: <strong>{runStats.filesMigrated}</strong></div>
                    <div>Oslobođeno na serveru: <strong>{formatBytesCompact(runStats.freedBytes)}</strong></div>
                  </div>
                  {runStats.errors.length > 0 && (
                    <div className="rounded-xl border border-red-200 bg-red-50 p-2.5 text-[11px] text-red-900 space-y-1 max-h-28 overflow-y-auto">
                      {runStats.errors.map((err, i) => (
                        <div key={i}>• {err}</div>
                      ))}
                    </div>
                  )}
                  {runStats.missingFiles.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-900 space-y-1 max-h-24 overflow-y-auto">
                      <p className="font-semibold">Nedostajuće lokalne datoteke:</p>
                      {runStats.missingFiles.map((mf, i) => (
                        <div key={i}>• {mf}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          ) : null}
        </div>

        {/* Footer */}
        <ModalActionFooter
          left={
            isMigrating ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  stopRequestedRef.current = true
                }}
                className="rounded-full h-10 px-4 gap-1.5 border-2 border-amber-400 bg-amber-50 text-amber-950 hover:bg-amber-100 font-bold"
              >
                <PauseCircle className="h-4 w-4" /> Zaustavi nakon trenutnog
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={() => fetchAnalysis(scope)}
                disabled={loadingAnalysis}
                className="rounded-full h-10 px-4 gap-1.5 border-2 border-slate-300 bg-white text-slate-800 hover:bg-slate-100 font-semibold"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingAnalysis ? "animate-spin" : ""}`} />
                Osvježi analizu
              </Button>
            )
          }
          right={
            <>
              <CloseActionButton
                label="Zatvori prozor"
                disabled={isMigrating}
                onClick={onClose}
              />
              {analysis && analysis.driveConfigured && analysis.summary.pendingMigrationCount > 0 && (
                <SaveActionButton
                  label={isMigrating ? "Migracija u tijeku…" : "Pokreni migraciju na Google Drive"}
                  loading={isMigrating}
                  disabled={isMigrating || loadingAnalysis}
                  onClick={handleStartMigration}
                />
              )}
            </>
          }
        />
      </div>
    </div>
  )
}
