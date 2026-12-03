"use client"

import { useState } from "react"
import { toast } from "sonner"
import { X, Calendar, CalendarClock, Clock, MapPin, ChevronDown, User } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useLectures } from "@/contexts/lectures-context"
import { useAuth } from "@/contexts/auth-context"
import { useSettings } from "@/contexts/settings-context"
import { TimeInput24h } from "@/components/ui/time-input-24h"
import { useMembers } from "@/contexts/members-context"
import { Badge } from "@/components/ui/badge"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Search } from "lucide-react"
import { CROATIA_CITY_NAMES, inferCityFromLocationOrTitle } from "@/lib/croatia-cities"
import {
  CROATIAN_MONTHS,
  formatPlannedMonthLabel,
  getDefaultAnnouncementMonth,
} from "@/lib/lecture-schedule"
import { CloseActionButton, ModalActionFooter, SaveActionButton } from "@/components/ui/action-bar"

const LECTURE_TYPES = [
  { value: "lecture",   label: "Predavanje" },
  { value: "gathering", label: "Rodoslovno druženje" },
  { value: "visit",     label: "Gostovanje" },
  { value: "guest",     label: "Gost predavač" },
  { value: "workshop",  label: "Radionica" },
  { value: "excursion", label: "Izlet / ekskurzija" },
]

export function AddLectureDialog({ onClose }: { onClose: () => void }) {
  const { addLecture } = useLectures()
  const { user } = useAuth()
  const { settings } = useSettings()
  const { members } = useMembers()

  const defaultAnnouncement = getDefaultAnnouncementMonth()
  const currentYear = new Date().getFullYear()
  const yearOptions = Array.from({ length: 6 }, (_, i) => String(currentYear - 1 + i))

  const [scheduleMode, setScheduleMode] = useState<"exact" | "month_only">("exact")
  const [plannedMonth, setPlannedMonth] = useState(defaultAnnouncement.month)
  const [plannedYear, setPlannedYear] = useState(defaultAnnouncement.year)

  const [form, setForm] = useState<{
    title: string
    type: string
    date: string
    start_time: string
    end_time: string
    city: string
    location: string
    host: string
    hosts: { name: string; memberId?: number }[]
    status: "announced" | "scheduled" | "completed" | "cancelled"
    youtube_url: string
  }>({
    title: "", type: "lecture", date: new Date().toISOString().split("T")[0],
    start_time: "", end_time: "", city: "", location: "", host: "", hosts: [], status: "scheduled",
    youtube_url: "",
  })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState("")
  const [showLocDrop, setShowLocDrop] = useState(false)
  const [showCityDrop, setShowCityDrop] = useState(false)
  const [hostSearch, setHostSearch] = useState("")
  const [showHostDrop, setShowHostDrop] = useState(false)

  function patch(u: Partial<typeof form>) {
    setForm(prev => {
      const next = { ...prev, ...u }
      // Ako korisnik mijenja lokaciju ili naslov, a grad još nije ručno upisan, automatski predloži grad
      if ((u.location !== undefined || u.title !== undefined) && !prev.city.trim()) {
        const inferred = inferCityFromLocationOrTitle(next.location, next.title)
        if (inferred) next.city = inferred
      }
      return next
    })
  }

  function handleScheduleModeChange(mode: "exact" | "month_only") {
    setScheduleMode(mode)
    if (mode === "month_only") {
      patch({ status: "announced" })
    } else if (form.status === "announced") {
      patch({ status: "scheduled" })
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.title.trim()) { setError("Naslov je obavezan."); return }

    const isMonthOnly = scheduleMode === "month_only"
    const plannedYm = `${plannedYear}-${plannedMonth}`

    if (isMonthOnly) {
      if (!/^\d{4}-\d{2}$/.test(plannedYm)) {
        setError("Odaberite mjesec i godinu za najavu.")
        return
      }
    } else if (!form.date) {
      setError("Datum je obavezan.")
      return
    }

    setError("")
    setSubmitting(true)
    const finalCity = form.city.trim() || inferCityFromLocationOrTitle(form.location, form.title) || undefined
    const createdId = await addLecture({
      title: form.title.trim(),
      type: form.type,
      date: isMonthOnly ? plannedYm : form.date,
      date_tbd: isMonthOnly,
      planned_month: isMonthOnly ? plannedYm : null,
      start_time: form.start_time || undefined,
      end_time: form.end_time || undefined,
      city: finalCity,
      location: form.location || undefined,
      host: form.type === 'gathering' ? undefined : (form.host || undefined),
      hosts: form.type === 'gathering' ? [] : form.hosts,
      status: isMonthOnly ? "announced" : form.status,
      youtube_url: form.youtube_url || undefined,
      description: "",
      attendee_ids: [],
      external_attendees: [],
      attachments: [],
      created_by: user?.name ?? "Nepoznat",
    })
    setSubmitting(false)
    if (createdId) {
      toast.success(
        isMonthOnly
          ? `Najava predavanja spremljena kao podsjetnik za ${formatPlannedMonthLabel(plannedYm)}.`
          : "Predavanje / događaj je uspješno spremljen."
      )
      onClose()
    } else {
      setError("Spremanje predavanja nije uspjelo. Pokušajte ponovo.")
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-50 flex max-h-[90vh] w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-2xl">
        <div className="flex shrink-0 items-center justify-between border-b border-border px-6 py-4">
          <div>
            <h2 className="font-serif text-xl font-bold">Novo predavanje / druženje</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Dodaj događaj s točnim datumom ili kao mjesečnu najavu</p>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-secondary"><X className="h-4 w-4" /></button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {error && <div className="rounded-lg bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</div>}

          <div>
            <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Naslov *</label>
            <input autoFocus value={form.title} onChange={e => patch({ title: e.target.value })}
              placeholder={form.type === 'gathering' ? "npr. Rodoslovno druženje..." : "npr. Predavanje o genealogiji Dalmacije..."}
              className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2">
              <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                {form.type === 'gathering' ? 'YouTube link snimke' : 'YouTube link predavanja'}
              </label>
              <input value={form.youtube_url} onChange={e => patch({ youtube_url: e.target.value })}
                placeholder="https://www.youtube.com/watch?v=..."
                className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
            </div>

            <div>
              <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Vrsta</label>
              <select value={form.type} onChange={e => patch({ type: e.target.value })}
                className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent">
                {LECTURE_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Status</label>
              <select
                value={scheduleMode === "month_only" ? "announced" : form.status}
                onChange={e => {
                  const val = e.target.value as typeof form.status
                  if (val === "announced") {
                    setScheduleMode("month_only")
                    patch({ status: "announced" })
                  } else {
                    if (scheduleMode === "month_only") setScheduleMode("exact")
                    patch({ status: val })
                  }
                }}
                className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
              >
                <option value="announced">U najavi (čeka se datum)</option>
                <option value="scheduled">Zakazano</option>
                <option value="completed">Završeno</option>
                <option value="cancelled">Otkazano</option>
              </select>
            </div>
          </div>

          {form.type !== 'gathering' && (
            <div>
              <label className="mb-1.5 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                <User className="h-3 w-3" /> Predavači / gosti predavači
              </label>
              
              <div className="flex flex-wrap gap-2 mb-2">
                {form.hosts.map((h, i) => (
                  <Badge key={i} variant="secondary" className="gap-1 py-1 px-2">
                    {h.name}
                    <button type="button" onClick={() => patch({ hosts: form.hosts.filter((_, idx) => idx !== i) })} className="hover:text-red-500">
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                ))}
                {form.hosts.length === 0 && (
                  <span className="text-[10px] text-muted-foreground italic">Dodajte barem jednog predavača.</span>
                )}
              </div>

              <div className="relative">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input 
                      value={hostSearch} 
                      onChange={e => { setHostSearch(e.target.value); setShowHostDrop(true) }}
                      onFocus={() => setShowHostDrop(true)}
                      placeholder="Pretraži članove ili upiši ime..."
                      className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-1 focus:ring-accent"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && hostSearch.trim()) {
                          e.preventDefault();
                          patch({ hosts: [...form.hosts, { name: hostSearch.trim() }] });
                          setHostSearch("");
                          setShowHostDrop(false);
                        }
                      }}
                    />
                  </div>
                  <Button 
                    type="button" 
                    variant="secondary" 
                    size="sm"
                    disabled={!hostSearch.trim()}
                    onClick={() => {
                      patch({ hosts: [...form.hosts, { name: hostSearch.trim() }] });
                      setHostSearch("");
                      setShowHostDrop(false);
                    }}
                  >
                    Dodaj
                  </Button>
                </div>
                
                {showHostDrop && hostSearch.trim() && (
                  <div className="absolute z-[60] mt-1 w-full max-h-40 overflow-y-auto rounded-lg border border-border bg-background shadow-xl">
                    {members
                      .filter(m => m.name.toLowerCase().includes(hostSearch.toLowerCase()))
                      .slice(0, 5)
                      .map(m => (
                        <button
                          key={m.id}
                          type="button"
                          className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-secondary"
                          onClick={() => {
                            patch({ hosts: [...form.hosts, { name: m.name, memberId: m.id }] });
                            setHostSearch("");
                            setShowHostDrop(false);
                          }}
                        >
                          <Avatar className="h-6 w-6">
                            <AvatarFallback className="text-[8px]">{m.initials}</AvatarFallback>
                          </Avatar>
                          <span>{m.name}</span>
                        </button>
                      ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Odabir termina: točan datum ili u najavi za mjesec */}
          <div className="space-y-3 rounded-xl border border-border bg-card/70 p-3.5">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleScheduleModeChange("exact")}
                className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                  scheduleMode === "exact"
                    ? "border-[#1B2B36] bg-[#1B2B36] text-[#F2EFE9] shadow-xs"
                    : "border-border bg-background text-muted-foreground hover:bg-secondary/60"
                }`}
              >
                <Calendar className="h-3.5 w-3.5" />
                Točan datum
              </button>
              <button
                type="button"
                onClick={() => handleScheduleModeChange("month_only")}
                className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-all ${
                  scheduleMode === "month_only"
                    ? "border-amber-500 bg-amber-100 text-amber-950 shadow-xs ring-1 ring-amber-400/50"
                    : "border-border bg-background text-muted-foreground hover:bg-amber-50/70"
                }`}
              >
                <CalendarClock className="h-3.5 w-3.5" />
                U najavi (samo mjesec)
              </button>
            </div>

            {scheduleMode === "month_only" ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1.5 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      <CalendarClock className="h-3 w-3 text-amber-600" /> Planirani mjesec *
                    </label>
                    <select
                      value={plannedMonth}
                      onChange={e => setPlannedMonth(e.target.value)}
                      className="w-full rounded-lg border border-amber-300 bg-background px-3 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-amber-400"
                    >
                      {CROATIAN_MONTHS.map(m => (
                        <option key={m.value} value={m.value}>{m.label}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      Godina *
                    </label>
                    <select
                      value={plannedYear}
                      onChange={e => setPlannedYear(e.target.value)}
                      className="w-full rounded-lg border border-amber-300 bg-background px-3 py-2.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-amber-400"
                    >
                      {yearOptions.map(y => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
                  Predavanje će stajati kao podsjetnik za <strong>{formatPlannedMonthLabel(`${plannedYear}-${plannedMonth}`)}</strong> sve dok ne postavite točan datum. Nakon potvrde datuma podliježe svim redovnim pravilima.
                </div>
              </div>
            ) : (
              <div>
                <label className="mb-1.5 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  <Calendar className="h-3 w-3" /> Datum *
                </label>
                <Input type="date" value={form.date} onChange={e => patch({ date: e.target.value })}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
              </div>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="mb-1.5 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  <Clock className="h-3 w-3" /> Početak (neobavezno)
                </label>
                <TimeInput24h
                  value={form.start_time}
                  onChange={v => patch({ start_time: v })}
                />
              </div>
              <div>
                <label className="mb-1.5 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                  <Clock className="h-3 w-3" /> Završetak (neobavezno)
                </label>
                <TimeInput24h
                  value={form.end_time}
                  onChange={v => patch({ end_time: v })}
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="mb-1.5 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                <MapPin className="h-3 w-3 text-accent" /> Grad / Mjesto (za kartu)
              </label>
              <div className="relative">
                <input
                  value={form.city}
                  onChange={e => { patch({ city: e.target.value }); setShowCityDrop(true) }}
                  onFocus={() => setShowCityDrop(true)}
                  onBlur={() => setTimeout(() => setShowCityDrop(false), 150)}
                  placeholder="npr. Zagreb, Pakrac, Varaždin..."
                  className="w-full rounded-lg border border-border bg-background px-3 py-2.5 pr-8 text-sm focus:outline-none focus:ring-2 focus:ring-accent"
                />
                <button
                  type="button"
                  onClick={() => setShowCityDrop(v => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2"
                >
                  <ChevronDown className="h-4 w-4 text-muted-foreground" />
                </button>
                {showCityDrop && (
                  <div className="absolute z-50 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-border bg-background shadow-lg">
                    {CROATIA_CITY_NAMES.filter(c =>
                      !form.city.trim() || c.toLowerCase().includes(form.city.trim().toLowerCase())
                    ).map(c => (
                      <button
                        key={c}
                        type="button"
                        onMouseDown={() => { patch({ city: c }); setShowCityDrop(false) }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-secondary"
                      >
                        <MapPin className="h-3.5 w-3.5 text-accent" />
                        <span>{c}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1.5 flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                <MapPin className="h-3 w-3" /> Lokacija / Dvorana / Adresa
              </label>
              <div className="relative">
                <input value={form.location} onChange={e => patch({ location: e.target.value })}
                  onFocus={() => settings.meetingLocations.length > 0 && setShowLocDrop(true)}
                  onBlur={() => setTimeout(() => setShowLocDrop(false), 150)}
                  placeholder="Upišite dvoranu, ustanovu ili adresu..."
                  className="w-full rounded-lg border border-border bg-background px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-accent" />
                {settings.meetingLocations.length > 0 && (
                  <button type="button" onClick={() => setShowLocDrop(v => !v)} className="absolute right-2.5 top-1/2 -translate-y-1/2">
                    <ChevronDown className="h-4 w-4 text-muted-foreground" />
                  </button>
                )}
                {showLocDrop && settings.meetingLocations.length > 0 && (
                  <div className="absolute z-50 mt-1 w-full rounded-lg border border-border bg-background shadow-lg">
                    {settings.meetingLocations.map(loc => (
                      <button key={loc} type="button" onMouseDown={() => { patch({ location: loc }); setShowLocDrop(false) }}
                        className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-secondary">
                        <MapPin className="h-3.5 w-3.5 text-muted-foreground" />{loc}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

          </div>

          <ModalActionFooter
            className="shrink-0 rounded-b-2xl"
            right={
              <>
                <CloseActionButton label="Odustani" onClick={onClose} />
                <SaveActionButton
                  type="submit"
                  label={scheduleMode === "month_only" ? "Spremi najavu" : "Spremi događaj"}
                  loading={submitting}
                />
              </>
            }
          />
        </form>
      </div>
    </>
  )
}
