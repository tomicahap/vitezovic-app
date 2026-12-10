"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { BookOpen, CheckCircle2, Loader2, RefreshCw, Save, Wifi } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"
import { useAuth } from "@/contexts/auth-context"
import { formatDateTimeDMY } from "@/lib/utils"

interface MaskedSettings {
  enabled: boolean
  apiUrl: string
  serviceTokenConfigured: boolean
  serviceTokenMasked: string | null
  adminTokenConfigured: boolean
  adminTokenMasked: string | null
  defaultMode: "auto" | "exact" | "descriptive"
  defaultMinSimilarity: number
  dailyUserQueryLimit?: number
  dailyTokenWarningThreshold?: number
  source: string
}

interface SearchLogEntry {
  id: string
  query_text: string
  search_mode: string
  min_similarity: number
  results_count: number
  filtered_out_count: number
  model_used: string | null
  took_ms: number
  caller_user_ref: string | null
  created_at: string | null
}

export function BookIndexSettingsCard() {
  const { user } = useAuth()
  const isAdmin = user?.role === "admin"

  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [enabled, setEnabled] = useState(true)
  const [apiUrl, setApiUrl] = useState("")
  const [serviceToken, setServiceToken] = useState("")
  const [adminToken, setAdminToken] = useState("")
  const [defaultMode, setDefaultMode] = useState<"auto" | "exact" | "descriptive">("auto")
  const [defaultMinSimilarity, setDefaultMinSimilarity] = useState(60)
  const [dailyUserQueryLimit, setDailyUserQueryLimit] = useState(0)
  const [dailyTokenWarningThreshold, setDailyTokenWarningThreshold] = useState(0)
  const [maskedInfo, setMaskedInfo] = useState<MaskedSettings | null>(null)
  const [statusInfo, setStatusInfo] = useState<{
    online: boolean
    totalBooks: number
    totalPages: number
  } | null>(null)
  const [logs, setLogs] = useState<SearchLogEntry[]>([])
  const [searchesToday, setSearchesToday] = useState(0)
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null)

  const authHeaders = useCallback((): Record<string, string> => {
    if (!user) return {}
    return {
      "x-user-id": String(user.id ?? ""),
      "x-user-role": String(user.role ?? ""),
      "x-user-email": String(user.email ?? ""),
    }
  }, [user])

  const loadData = useCallback(async () => {
    if (!isAdmin) return
    setLoading(true)
    try {
      const res = await fetch("/api/admin/book-index/settings", {
        cache: "no-store",
        headers: authHeaders(),
      })
      if (!res.ok) return
      const data = await res.json()
      const s = data?.settings as MaskedSettings | undefined
      if (s) {
        setMaskedInfo(s)
        setEnabled(Boolean(s.enabled))
        setApiUrl(s.apiUrl || "")
        setDefaultMode(s.defaultMode || "auto")
        setDefaultMinSimilarity(Number(s.defaultMinSimilarity || 60))
        setDailyUserQueryLimit(Number(s.dailyUserQueryLimit || 0))
        setDailyTokenWarningThreshold(Number(s.dailyTokenWarningThreshold || 0))
      }
      if (data?.status) setStatusInfo(data.status)
      if (data?.searchLogs) {
        setSearchesToday(Number(data.searchLogs.total_searches_today ?? 0))
        setLogs(data.searchLogs.logs || [])
      }
    } finally {
      setLoading(false)
    }
  }, [isAdmin, authHeaders])

  useEffect(() => {
    loadData()
  }, [loadData])

  if (!isAdmin) return null

  async function handleSave() {
    setSaving(true)
    setFeedback(null)
    try {
      const res = await fetch("/api/admin/book-index/settings", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({
          enabled,
          apiUrl: apiUrl.trim(),
          serviceToken: serviceToken.trim() || undefined,
          adminToken: adminToken.trim() || undefined,
          defaultMode,
          defaultMinSimilarity,
          dailyUserQueryLimit,
          dailyTokenWarningThreshold,
        }),
      })
      const json = await res.json()
      if (!res.ok) {
        setFeedback({ ok: false, text: json?.error || "Spremanje nije uspjelo." })
      } else {
        setServiceToken("")
        setAdminToken("")
        setFeedback({ ok: true, text: "Postavke Book Index servisa su spremljene." })
        await loadData()
      }
    } catch {
      setFeedback({ ok: false, text: "Mrežna greška pri spremanju postavki." })
    } finally {
      setSaving(false)
    }
  }

  async function handleTest() {
    setTesting(true)
    setFeedback(null)
    try {
      const res = await fetch("/api/admin/book-index/test", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...authHeaders(),
        },
        body: JSON.stringify({
          apiUrl: apiUrl.trim() || undefined,
          serviceToken: serviceToken.trim() || undefined,
        }),
      })
      const json = await res.json()
      setFeedback({ ok: Boolean(json?.ok), text: json?.message || "Test završen." })
      if (json?.ok) {
        await loadData()
      }
    } catch {
      setFeedback({ ok: false, text: "Greška prilikom testiranja veze." })
    } finally {
      setTesting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <CardTitle className="flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-accent" />
              AI Knjižnica — Pretraga sadržaja knjiga (Book Index RAG)
            </CardTitle>
            <CardDescription>
              Spojite Rodoslovac s pozadinskim AI indeksom knjiga na serveru. Obrada PDF-ova radi se lokalno, a u modulu „AI Knjižnica” dostupna je čista tražilica i evidencija tokena.
            </CardDescription>
          </div>
          {statusInfo?.online && (
            <Badge className="bg-emerald-50 text-emerald-700 border border-emerald-200 gap-1.5 self-start">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Online ({statusInfo.totalBooks} knjiga • {statusInfo.totalPages} str.)
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        <div className="flex items-center justify-between rounded-xl border border-border bg-muted/30 px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Omogući modul AI Knjižnica</p>
            <p className="text-xs text-muted-foreground">
              Omogućuje pretragu sadržaja indeksiranih knjiga svim članovima s pravom pristupa modulu „AI Knjižnica”.
            </p>
          </div>
          <Switch checked={enabled} onCheckedChange={setEnabled} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2 space-y-1.5">
            <Label htmlFor="bookIndexUrl">URL pozadinskog servisa (`BOOK_INDEX_API_URL`)</Label>
            <Input
              id="bookIndexUrl"
              type="url"
              placeholder="http://host.docker.internal:8010 ili http://127.0.0.1:8010"
              value={apiUrl}
              onChange={(e) => setApiUrl(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bookIndexServiceToken">
              Service Token (`X-Service-Token`)
              {maskedInfo?.serviceTokenConfigured && (
                <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                  ({maskedInfo.serviceTokenMasked})
                </span>
              )}
            </Label>
            <Input
              id="bookIndexServiceToken"
              type="password"
              placeholder="ostavite prazno za zadržavanje postojećeg"
              value={serviceToken}
              onChange={(e) => setServiceToken(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bookIndexAdminToken">
              Admin Token (`X-Admin-Token`, za evidenciju)
              {maskedInfo?.adminTokenConfigured && (
                <span className="ml-2 font-mono text-[11px] text-muted-foreground">
                  ({maskedInfo.adminTokenMasked})
                </span>
              )}
            </Label>
            <Input
              id="bookIndexAdminToken"
              type="password"
              placeholder="ostavite prazno za zadržavanje postojećeg"
              value={adminToken}
              onChange={(e) => setAdminToken(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bookIndexDefaultMode">Zadani način pretrage</Label>
            <select
              id="bookIndexDefaultMode"
              value={defaultMode}
              onChange={(e) => setDefaultMode(e.target.value as any)}
              className="w-full h-10 rounded-md border border-input bg-background px-3 text-sm"
            >
              <option value="auto">Automatski (Hibridno)</option>
              <option value="exact">Točan podatak</option>
              <option value="descriptive">Opisno</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bookIndexDefaultSim">Zadani minimalni postotak sličnosti (%)</Label>
            <Input
              id="bookIndexDefaultSim"
              type="number"
              min={35}
              max={95}
              step={5}
              value={defaultMinSimilarity}
              onChange={(e) => setDefaultMinSimilarity(Number(e.target.value))}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bookIndexDailyUserLimit">Dnevni limit upita po članu (0 = neograničeno)</Label>
            <Input
              id="bookIndexDailyUserLimit"
              type="number"
              min={0}
              max={10000}
              value={dailyUserQueryLimit}
              onChange={(e) => setDailyUserQueryLimit(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="bookIndexTokenWarn">Prag upozorenja dnevnih tokena (0 = isključeno)</Label>
            <Input
              id="bookIndexTokenWarn"
              type="number"
              min={0}
              step={1000}
              value={dailyTokenWarningThreshold}
              onChange={(e) => setDailyTokenWarningThreshold(Math.max(0, Number(e.target.value) || 0))}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button type="button" onClick={handleSave} disabled={saving} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            Spremi postavke
          </Button>
          <Button type="button" variant="outline" onClick={handleTest} disabled={testing} className="gap-2">
            {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wifi className="h-4 w-4" />}
            Testiraj vezu
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={loadData} disabled={loading} className="gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Osvježi
          </Button>
          <Link href="/ai-library" className="ml-auto text-xs font-semibold text-accent hover:underline">
            Otvori AI Knjižnicu →
          </Link>
        </div>

        {feedback && (
          <div
            className={`rounded-lg border px-3.5 py-2.5 text-xs sm:text-sm ${
              feedback.ok
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="pt-4 border-t border-border space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">Evidencija nedavnih pretraga</p>
            <span className="text-xs text-muted-foreground">Danas upita: {searchesToday}</span>
          </div>
          {logs.length === 0 ? (
            <p className="text-xs text-muted-foreground italic">
              Nema zabilježenih pretraga (ili pozadinski servis još nije spojen).
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left text-xs">
                <thead className="bg-muted/50 text-muted-foreground uppercase">
                  <tr>
                    <th className="px-3 py-2">Vrijeme</th>
                    <th className="px-3 py-2">Korisnik</th>
                    <th className="px-3 py-2">Upit</th>
                    <th className="px-3 py-2">Mod / Prag</th>
                    <th className="px-3 py-2 text-right">Rezultati</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {logs.slice(0, 12).map((row) => (
                    <tr key={row.id}>
                      <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">
                        {row.created_at ? formatDateTimeDMY(row.created_at) : "—"}
                      </td>
                      <td className="px-3 py-2">{row.caller_user_ref || "—"}</td>
                      <td className="px-3 py-2 font-medium max-w-[260px] truncate">{row.query_text}</td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {row.search_mode} (≥{row.min_similarity}%)
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {row.results_count} ({row.took_ms} ms)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
