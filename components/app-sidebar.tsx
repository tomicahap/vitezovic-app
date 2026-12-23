"use client"

import React from "react"
import { cn } from "@/lib/utils"
import { 
  LayoutDashboard, 
  Users, 
  Contact,
  Calendar, 
  FolderKanban,
  FileSearch,
  Archive, 
  Cloud,
  LogOut,
  Settings,
  Activity,
  FileBarChart,
  BookOpen,
  Mic,
  Library,
  Mail,
  Link as LinkIcon,
  StickyNote,
  HelpCircle,
  Menu,
  ZoomIn,
  ZoomOut,
  Sparkles,
  History,
  Info,
  Trash2,
  PanelLeftClose,
  PanelLeftOpen,
  Euro,
  Map as MapIcon,
  BarChart3,
  GitFork,
  GitBranch
} from "lucide-react"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import { GlobalQuickSearch } from "@/components/global-quick-search"
import { BirthdayIndicatorButton } from "@/components/birthday-indicator-button"
import { PendingMembersIndicator } from "@/components/pending-members-indicator"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useAuth } from "@/contexts/auth-context"
import { useSettings } from "@/contexts/settings-context"
import { useMembers } from "@/contexts/members-context"
import {
  getInquiryPermissions,
  getFunctionsPermissions,
  canAccessFinancesModule,
  getUserAccessRights,
  getPhysicalLibraryPermissions,
  getDigitalLibraryPermissions,
  canManageKarta,
} from "@/lib/inquiry-permissions"
import { useGmailUnreadCount } from "@/lib/gmail-unread-client"

interface SidebarProps {
  activeItem?: string
}

interface NavItemEntry {
  id: string
  label: string
  icon: React.ComponentType<{ className?: string }>
  href: string
  group: "pocetak" | "clanstvo" | "financije" | "strucni_rad" | "komunikacija" | "sustav"
}

const SIDEBAR_GROUPS: Array<{ id: NavItemEntry["group"]; label: string }> = [
  { id: "pocetak", label: "Početak" },
  { id: "clanstvo", label: "Članstvo i tijela" },
  { id: "financije", label: "Financije i donacije" },
  { id: "strucni_rad", label: "Stručni rad i baština" },
  { id: "komunikacija", label: "Komunikacija i dokumenti" },
  { id: "sustav", label: "Izvještaji i sustav" },
]

const ALL_SIDEBAR_ITEMS: NavItemEntry[] = [
  { id: "dashboard", label: "NADZORNA PLOČA", icon: LayoutDashboard, href: "/", group: "pocetak" },
  { id: "personal", label: "MOJ KUTAK", icon: StickyNote, href: "/personal", group: "pocetak" },

  { id: "members", label: "ČLANOVI I TIJELA", icon: Users, href: "/members", group: "clanstvo" },
  { id: "meetings", label: "SJEDNICE I GLASOVANJE", icon: Calendar, href: "/meetings", group: "clanstvo" },
  { id: "lectures", label: "PREDAVANJA / DRUŽENJA", icon: Mic, href: "/lectures", group: "clanstvo" },

  { id: "finances", label: "FINANCIJE I ČLANARINE", icon: Euro, href: "/finances", group: "financije" },
  { id: "donations", label: "DONACIJE & KAMPANJE", icon: Sparkles, href: "/admin/donations", group: "financije" },

  { id: "research", label: "ISTRAŽIVANJA", icon: FileSearch, href: "/research", group: "strucni_rad" },
  { id: "karta", label: "KARTA ISTRAŽIVANJA", icon: MapIcon, href: "/admin/karta", group: "strucni_rad" },
  { id: "indeks", label: "RODOSLOVNI INDEKS", icon: GitFork, href: "/admin/indeks", group: "strucni_rad" },
  { id: "treelab", label: "TREELAB (GEDCOM)", icon: GitBranch, href: "/treelab", group: "strucni_rad" },
  { id: "projects", label: "PROJEKTI", icon: FolderKanban, href: "/projects", group: "strucni_rad" },
  { id: "library", label: "FIZIČKA KNJIŽNICA", icon: Library, href: "/library", group: "strucni_rad" },
  { id: "digital_library", label: "DIGITALNA KNJIŽNICA", icon: Sparkles, href: "/digital-library", group: "strucni_rad" },
  { id: "archive", label: "ARHIV GRAĐE", icon: Archive, href: "/archive", group: "strucni_rad" },
  { id: "links", label: "LINKOVI", icon: LinkIcon, href: "/links", group: "strucni_rad" },

  { id: "gmail", label: "E-POŠTA (INBOX)", icon: Mail, href: "/gmail", group: "komunikacija" },
  { id: "contacts", label: "ADRESAR", icon: Contact, href: "/contacts", group: "komunikacija" },
  { id: "drive", label: "GOOGLE DRIVE", icon: Cloud, href: "/drive", group: "komunikacija" },

  { id: "reports", label: "IZVJEŠĆA", icon: FileBarChart, href: "/reports", group: "sustav" },
  { id: "metrics", label: "METRIKA I STATISTIKA", icon: BarChart3, href: "/metrics", group: "sustav" },
  { id: "chronicle", label: "LJETOPIS DRUŠTVA", icon: BookOpen, href: "/chronicle", group: "sustav" },
  { id: "logs", label: "DNEVNIK RADA", icon: Activity, href: "/logs", group: "sustav" },
  { id: "trash", label: "SMEĆE", icon: Trash2, href: "/trash", group: "sustav" },
  { id: "settings", label: "POSTAVKE", icon: Settings, href: "/settings", group: "sustav" },
]

// Kratki nazivi za donju mobilnu traku
const bottomTabLabels: Record<string, string> = {
  dashboard: "Početna",
  members: "Članovi",
  meetings: "Sjednice",
  personal: "Moj kutak",
}

const ZOOM_KEY = "zoom-a11y"

/** Stanje povećanog prikaza – sinkronizirano s <html> klasom i localStorageom. */
function useA11yZoom() {
  const [zoomed, setZoomed] = React.useState(false)

  React.useEffect(() => {
    setZoomed(document.documentElement.classList.contains(ZOOM_KEY))
  }, [])

  const toggle = React.useCallback(() => {
    const next = !document.documentElement.classList.contains(ZOOM_KEY)
    document.documentElement.classList.toggle(ZOOM_KEY, next)
    try { localStorage.setItem(ZOOM_KEY, next ? "1" : "0") } catch {}
    setZoomed(next)
  }, [])

  return { zoomed, toggle }
}

export function AppFooter() {
  const pathname = usePathname()

  return (
    <footer className="print:hidden hidden md:block fixed bottom-0 left-0 right-0 md:left-[var(--sidebar-width,220px)] z-30 border-t border-border bg-sidebar/95 backdrop-blur-md text-sidebar-foreground px-4 md:px-8 py-2 md:py-2.5 text-xs shadow-md transition-[left] duration-200">
      <div className="flex flex-col md:flex-row items-center justify-between gap-3 w-full">
        {/* Informative Footer Links */}
        <div className="flex flex-wrap items-center justify-center md:justify-start gap-x-5 gap-y-1.5 text-[11px]">
          <Link
            href="/manual"
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2 py-1 transition-colors",
              pathname === "/manual"
                ? "bg-blue-500/15 text-blue-600 font-semibold"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
            )}
          >
            <HelpCircle className="h-3.5 w-3.5 shrink-0 text-blue-500" />
            <span>Korisnički priručnik</span>
          </Link>

          <Link
            href="/changelog"
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2 py-1 transition-colors",
              pathname === "/changelog"
                ? "bg-amber-500/15 text-amber-700 font-semibold"
                : "text-muted-foreground hover:text-foreground hover:bg-secondary/40"
            )}
          >
            <History className="h-3.5 w-3.5 shrink-0 text-[#CEA369]" />
            <span>Popis promjena (Changelog)</span>
          </Link>

          <div
            className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-[11px] text-muted-foreground/80 select-none"
            title="Sve SQLite baze sustava pohranjuju se u /var/data/prv_data/db/"
          >
            <Info className="h-3.5 w-3.5 shrink-0 text-muted-foreground/60" />
            <span>Pohrana: /var/data/prv_data/db/</span>
          </div>
        </div>

        {/* Version Badge & Copyright */}
        <div className="flex flex-wrap items-center justify-center md:justify-end gap-3 select-none">
          <div className="inline-flex items-center gap-2">
            <span className="text-[10px] text-muted-foreground/80 font-mono font-bold tracking-wider">RODOSLOVAC</span>
            <Link
              href="/changelog"
              title="Kliknite za pregled svih promjena u verzijama (Changelog)"
              className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-xs font-mono font-bold text-[#b58442] dark:text-[#CEA369] hover:bg-amber-500/20 hover:underline transition-colors"
            >
              v23.12.2026
            </Link>
          </div>
          <span className="hidden sm:inline text-border">•</span>
          <span className="text-[11px] text-muted-foreground/70">
            © {new Date().getFullYear()} HRD Pavao Ritter Vitezović
          </span>
        </div>
      </div>
    </footer>
  )
}

export function AppSidebar({ activeItem = "dashboard" }: SidebarProps) {
  const { user, logout } = useAuth()
  const { settings } = useSettings()
  const { members } = useMembers()
  const { zoomed, toggle: toggleZoom } = useA11yZoom()
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false)
  const [collapsed, setCollapsed] = React.useState(false)

  const pendingApplicationsCount = React.useMemo(() => {
    if (user?.role !== "admin") return 0
    return members.filter((m) => m.membershipApplicationStatus === "pending_payment").length
  }, [user?.role, members])

  const canAccessGmail = React.useMemo(() => {
    if (!user) return false
    if (user.role === 'admin' || user.role === 'moderator') return true
    const ar = getUserAccessRights(user)
    return Boolean(ar.gmail?.view || ar.gmail?.edit)
  }, [user])
  const gmailUnreadCount = useGmailUnreadCount(canAccessGmail)
  const unreadLabel = gmailUnreadCount > 99 ? "99+" : String(gmailUnreadCount)

  React.useEffect(() => {
    try {
      const saved = localStorage.getItem("hrd-sidebar-collapsed") === "1"
      setCollapsed(saved)
      document.documentElement.style.setProperty("--sidebar-width", saved ? "68px" : "220px")
    } catch {}
  }, [])

  const toggleCollapsed = React.useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem("hrd-sidebar-collapsed", next ? "1" : "0")
        document.documentElement.style.setProperty("--sidebar-width", next ? "68px" : "220px")
      } catch {}
      return next
    })
  }, [])

  const navItems = React.useMemo(() => {
    if (user?.role === 'external') {
      return ALL_SIDEBAR_ITEMS.filter(item => item.id === 'research')
    }
    const inqPerms = getInquiryPermissions(user)
    const ar = getUserAccessRights(user)
    const canFinances = canAccessFinancesModule(user)
    const isAdmin = user?.role === 'admin'
    const isMod = user?.role === 'moderator'
    const canViewFunctionsExplicit = Boolean(ar.functions?.view === true || ar.functions?.edit === true)

    return ALL_SIDEBAR_ITEMS.filter(item => {
      if (isAdmin) return true
      if (item.id === 'donations' || item.id === 'trash' || item.id === 'settings') return false
      if (item.id === 'dashboard' || item.id === 'personal') return true
      if (item.id === 'meetings') {
        return Boolean(isMod || ar.meetings?.view === true || ar.meetings?.edit === true || ar.polls?.view === true || ar.polls?.edit === true)
      }
      if (item.id === 'finances') return canFinances
      if (item.id === 'projects') {
        const rights = ar.projects
        return Boolean(isMod || rights?.view === true || rights?.edit === true)
      }
      if (item.id === 'research') {
        return Boolean(inqPerms.canViewAny)
      }
      if (item.id === 'library') {
        return getPhysicalLibraryPermissions(user).view
      }
      if (item.id === 'digital_library') {
        return getDigitalLibraryPermissions(user).view
      }
      if (item.id === 'karta') {
        return canManageKarta(user)
      }
      if (item.id === 'treelab') {
        return true
      }
      if (item.id === 'members') {
        const rights = ar.members
        return Boolean(isMod || rights?.view === true || rights?.edit === true || canViewFunctionsExplicit)
      }
      if (item.id === 'reports' || item.id === 'metrics' || item.id === 'logs' || item.id === 'chronicle') {
        if (!user) return false
        const rights = ar[item.id]
        return Boolean(rights?.view === true || rights?.edit === true)
      }
      if (isMod) return true
      const rights = ar[item.id]
      return rights?.view === true || rights?.edit === true
    }).map(item => {
      if (!isAdmin && !isMod && item.id === 'members') {
        const rights = ar.members
        if (rights?.view !== true && rights?.edit !== true && canViewFunctionsExplicit) {
          return { ...item, label: "FUNKCIJE U DRUŠTVU", href: "/members?tab=organization" }
        }
      }
      return item
    })
  }, [user])

  const groupedNav = React.useMemo(() => {
    return SIDEBAR_GROUPS.map((grp) => ({
      ...grp,
      items: navItems.filter((item) => item.group === grp.id),
    })).filter((grp) => grp.items.length > 0)
  }, [navItems])

  // Donja traka: do 4 najvažnija odjeljka kojima korisnik ima pristup + "Više"
  const bottomTabs = React.useMemo(
    () => ["dashboard", "members", "meetings", "personal"]
      .map(id => navItems.find(i => i.id === id))
      .filter(Boolean)
      .slice(0, 4) as typeof navItems,
    [navItems]
  )
  const activeInBottomTabs = bottomTabs.some(t => t.id === activeItem)

  const zoomLabel = zoomed ? "SMANJI PRIKAZ" : "POVEĆAJ PRIKAZ"
  const ZoomIcon = zoomed ? ZoomOut : ZoomIn

  const roleLabel =
    user?.role === 'admin'
      ? 'Administrator'
      : user?.role === 'moderator'
      ? 'Moderator'
      : user?.role === 'external'
      ? 'Vanjski suradnik'
      : 'Član'

  const pathname = usePathname()

  const renderSidebarContent = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      {/* Logo */}
      <div className={cn("transition-all", isCollapsed ? "p-2.5 pb-2" : "p-5 pb-3")}>
        <div className="flex flex-col items-center text-center gap-2">
          {!isCollapsed && (
            <div className="inline-flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-amber-500 via-amber-600 to-amber-700 px-3.5 py-1 text-xs font-black uppercase tracking-[0.22em] text-white shadow-sm ring-2 ring-amber-400/40 select-none">
              <Sparkles className="h-3 w-3 text-amber-200" />
              <span>RODOSLOVAC</span>
            </div>
          )}

          {settings.logoUrl ? (
            <img
              src={settings.logoUrl}
              alt="Logo društva"
              className={cn(
                "rounded-full object-cover border-2 border-amber-500/40 shadow-md transition-all",
                isCollapsed ? "h-10 w-10" : "h-[64px] w-[64px]"
              )}
            />
          ) : (
            <div
              className={cn(
                "flex items-center justify-center rounded-full border-2 border-amber-500/40 bg-background font-bold shadow-md transition-all",
                isCollapsed ? "h-10 w-10 text-base" : "h-[64px] w-[64px] text-2xl"
              )}
            >
              A
            </div>
          )}
          {!isCollapsed && (
            <div>
              <h1 className="font-serif text-[14px] font-bold leading-tight uppercase tracking-tight">Administracija društva</h1>
              <p className="text-[11px] text-muted-foreground leading-tight mt-0.5 font-medium">HRD Pavao Ritter Vitezović</p>
            </div>
          )}
        </div>
      </div>

      {/* Navigation */}
      <nav className={cn("flex-1 py-1 flex flex-col overflow-y-auto space-y-3", isCollapsed ? "px-1.5" : "px-3")}>
        {groupedNav.map((group, groupIdx) => (
          <div key={group.id} className={cn(isCollapsed && groupIdx > 0 && "pt-2 border-t border-border/60")}>
            {!isCollapsed && (
              <p className="px-3 pb-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground/75 select-none">
                {group.label}
              </p>
            )}
            <ul className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon
                const isActive = activeItem === item.id
                const showUnreadBadge = item.id === "gmail" && gmailUnreadCount > 0
                const showPendingMembersBadge = item.id === "members" && pendingApplicationsCount > 0
                return (
                  <li key={item.id}>
                    <Link
                      href={item.href}
                      title={
                        showUnreadBadge
                          ? `E-pošta (${gmailUnreadCount} nepročitanih)`
                          : showPendingMembersBadge
                          ? `Članovi (${pendingApplicationsCount} novih prijava na čekanju)`
                          : isCollapsed
                          ? item.label
                          : undefined
                      }
                      onClick={() => setMobileMenuOpen(false)}
                      className={cn(
                        "flex items-center rounded-lg py-2 md:py-1.5 text-sm md:text-xs font-medium transition-colors",
                        isCollapsed ? "justify-center px-2" : "gap-2.5 px-3",
                        isActive
                          ? "bg-secondary text-foreground font-semibold"
                          : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
                      )}
                    >
                      <span className="relative inline-flex shrink-0">
                        <Icon
                          className={cn(
                            "h-5 w-5 md:h-4 md:w-4 shrink-0",
                            showUnreadBadge && "text-red-600",
                            showPendingMembersBadge && "text-amber-600"
                          )}
                        />
                        {showUnreadBadge && isCollapsed && (
                          <span className="absolute -top-1.5 -right-2 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white text-[9px] font-bold font-mono leading-none flex items-center justify-center ring-2 ring-sidebar shadow-xs">
                            {unreadLabel}
                          </span>
                        )}
                        {showPendingMembersBadge && isCollapsed && (
                          <span className="absolute -top-1.5 -right-2 min-w-[17px] h-[17px] px-1 rounded-full bg-amber-600 text-white text-[9px] font-bold font-mono leading-none flex items-center justify-center ring-2 ring-sidebar shadow-xs">
                            {pendingApplicationsCount}
                          </span>
                        )}
                      </span>
                      {!isCollapsed && <span className="truncate flex-1">{item.label}</span>}
                      {!isCollapsed && showUnreadBadge && (
                        <span
                          className="ml-auto inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full bg-red-600 text-white text-[11px] font-bold font-mono leading-none shadow-xs ring-2 ring-red-500/20 shrink-0"
                          title={`${gmailUnreadCount} nepročitanih e-mailova`}
                        >
                          {unreadLabel}
                        </span>
                      )}
                      {!isCollapsed && showPendingMembersBadge && (
                        <span
                          className="ml-auto inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full bg-amber-600 text-white text-[11px] font-bold font-mono leading-none shadow-xs ring-2 ring-amber-500/25 shrink-0"
                          title={`${pendingApplicationsCount} novih prijava za članstvo čeka odobrenje`}
                        >
                          {pendingApplicationsCount}
                        </span>
                      )}
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>

      {/* Poveznice priručnika i popisa promjena (uvijek dostupne na mobitelu u izborniku "Više", i u bočnoj traci) */}
      <div className={cn("border-t border-border py-2 space-y-1", isCollapsed ? "px-1.5" : "px-3")}>
        <Link
          href="/manual"
          title={isCollapsed ? "Korisnički priručnik" : undefined}
          onClick={() => setMobileMenuOpen(false)}
          className={cn(
            "flex items-center rounded-lg py-1.5 text-xs transition-colors",
            isCollapsed ? "justify-center px-2" : "gap-2.5 px-2.5",
            pathname === "/manual"
              ? "bg-blue-500/15 text-blue-600 font-semibold"
              : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
          )}
        >
          <HelpCircle className="h-4 w-4 shrink-0 text-blue-500" />
          {!isCollapsed && <span>Korisnički priručnik</span>}
        </Link>

        <Link
          href="/changelog"
          title={isCollapsed ? "Popis promjena (v14.12.2026)" : undefined}
          onClick={() => setMobileMenuOpen(false)}
          className={cn(
            "flex items-center justify-between rounded-lg py-1.5 text-xs transition-colors",
            isCollapsed ? "justify-center px-2" : "gap-2 px-2.5",
            pathname === "/changelog"
              ? "bg-amber-500/15 text-amber-700 font-semibold"
              : "text-muted-foreground hover:bg-secondary/50 hover:text-foreground"
          )}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <History className="h-4 w-4 shrink-0 text-[#CEA369]" />
            {!isCollapsed && <span className="truncate">Popis promjena</span>}
          </span>
          {!isCollapsed && (
            <span className="rounded bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-mono font-bold text-[#b58442] shrink-0">
              v14.12.2026
            </span>
          )}
        </Link>
      </div>

      <div className={cn("border-t border-border space-y-2", isCollapsed ? "p-2" : "p-3")}>
        <button
          type="button"
          onClick={toggleZoom}
          aria-pressed={zoomed}
          className={cn(
            "flex w-full items-center justify-center gap-2 rounded-lg py-2.5 md:py-2 text-sm md:text-xs font-bold text-white shadow-sm transition-colors",
            isCollapsed ? "px-2" : "px-3",
            zoomed ? "bg-blue-800 hover:bg-blue-900" : "bg-blue-600 hover:bg-blue-700"
          )}
          title="Povećaj ili smanji prikaz (za slabovidne)"
        >
          <ZoomIcon className="h-5 w-5 md:h-4 md:w-4 shrink-0" />
          {!isCollapsed && zoomLabel}
        </button>

        {/* Gumb za skupljanje/širenje lijeve trake na računalu */}
        <button
          type="button"
          onClick={toggleCollapsed}
          className={cn(
            "hidden md:flex w-full items-center justify-center gap-2 rounded-lg border border-border bg-background/70 hover:bg-secondary py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors",
            isCollapsed ? "px-2" : "px-3"
          )}
          title={isCollapsed ? "Proširi lijevi izbornik" : "Skupi lijevi izbornik za više prostora"}
        >
          {isCollapsed ? (
            <PanelLeftOpen className="h-4 w-4 shrink-0" />
          ) : (
            <>
              <PanelLeftClose className="h-4 w-4 shrink-0" />
              <span>Skupi izbornik</span>
            </>
          )}
        </button>
      </div>
    </div>
  )

  return (
    <>
      {/* ── Mobilna gornja traka ── */}
      <header
        className="print:hidden md:hidden sticky top-0 z-40 flex w-full shrink-0 items-center justify-between gap-2 border-b border-border bg-background/95 px-3 py-2 backdrop-blur supports-[backdrop-filter]:bg-background/80"
        style={{ paddingTop: "max(0.5rem, env(safe-area-inset-top))" }}
      >
        <Link href={user?.role === "external" ? "/research" : "/"} className="flex min-w-0 items-center gap-2">
          {settings.logoUrl ? (
            <img src={settings.logoUrl} alt="Logo" className="h-8 w-8 shrink-0 rounded-full object-cover border border-border" />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-background text-xs font-bold">
              A
            </div>
          )}
          <span className="truncate font-serif text-sm font-black tracking-wider uppercase text-amber-700 dark:text-amber-400">Rodoslovac</span>
        </Link>

        <div className="flex items-center gap-1.5 shrink-0">
          <PendingMembersIndicator compact />
          <BirthdayIndicatorButton compact />
          <GlobalQuickSearch variant="icon" />
          {user && (
            <div className="flex items-center gap-1.5 pr-0.5">
              <div className="text-right leading-tight max-w-[96px]">
                <p className="text-[11px] font-bold truncate">{user.name}</p>
                <p className="text-[9px] uppercase tracking-wider text-muted-foreground truncate">{roleLabel}</p>
              </div>
              <button
                type="button"
                onClick={logout}
                title="Odjava iz sustava"
                aria-label="Odjava iz sustava"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-red-200 bg-red-50/80 text-red-600 hover:bg-red-600 hover:text-white transition-colors shrink-0"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={toggleZoom}
            aria-pressed={zoomed}
            className={cn(
              "flex h-8 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-bold text-white shadow-sm transition-colors",
              zoomed ? "bg-blue-800" : "bg-blue-600"
            )}
            title="Povećaj ili smanji prikaz (za slabovidne)"
          >
            <ZoomIcon className="h-4 w-4" />
            <span>{zoomed ? "A−" : "A+"}</span>
            <span className="sr-only">{zoomLabel}</span>
          </button>
        </div>
      </header>

      {/* ── Mobilna donja navigacija (kao u nativnim aplikacijama) ── */}
      <nav
        className="print:hidden md:hidden fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/85"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        aria-label="Glavna navigacija"
      >
        <ul className="flex h-16 items-stretch">
          {bottomTabs.map(item => {
            const Icon = item.icon
            const isActive = activeItem === item.id
            return (
              <li key={item.id} className="flex-1">
                <Link
                  href={item.href}
                  className={cn(
                    "flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                    isActive ? "text-foreground" : "text-muted-foreground"
                  )}
                >
                  <span className={cn("flex h-7 w-12 items-center justify-center rounded-full transition-colors", isActive && "bg-accent/30")}>
                    <Icon className="h-5 w-5" />
                  </span>
                  {bottomTabLabels[item.id] ?? item.label}
                </Link>
              </li>
            )
          })}
          <li className="flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className={cn(
                "flex h-full w-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors",
                !activeInBottomTabs ? "text-foreground" : "text-muted-foreground"
              )}
            >
              <span className={cn("relative flex h-7 w-12 items-center justify-center rounded-full transition-colors", !activeInBottomTabs && "bg-accent/30")}>
                <Menu className="h-5 w-5" />
                {gmailUnreadCount > 0 && (
                  <span className="absolute -top-0.5 right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-red-600 text-white text-[9px] font-bold font-mono leading-none flex items-center justify-center ring-2 ring-background shadow-xs">
                    {unreadLabel}
                  </span>
                )}
              </span>
              Više
            </button>
          </li>
        </ul>
      </nav>

      {/* Mobilni izbornik "Više" */}
      <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
        <SheetContent side="left" className="p-0 w-[85vw] max-w-[320px] border-r-0">
          <SheetTitle className="sr-only">Izbornik</SheetTitle>
          {renderSidebarContent(false)}
        </SheetContent>
      </Sheet>

      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "print:hidden hidden md:flex h-screen shrink-0 flex-col border-r border-sidebar-border bg-sidebar sticky top-0 transition-[width] duration-200",
          collapsed ? "w-[68px]" : "w-[220px]"
        )}
      >
        {renderSidebarContent(collapsed)}
      </aside>
    </>
  )
}
