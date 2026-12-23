"use client"

import React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useAuth } from "@/contexts/auth-context"
import {
  getInquiryPermissions,
  getFunctionsPermissions,
  canAccessFinancesModule,
  getUserAccessRights,
  getPhysicalLibraryPermissions,
  getDigitalLibraryPermissions,
  canManageKarta,
} from "@/lib/inquiry-permissions"
import { GlobalQuickSearch } from "@/components/global-quick-search"
import { BirthdayIndicatorButton } from "@/components/birthday-indicator-button"
import { PendingMembersIndicator } from "@/components/pending-members-indicator"
import { useMembers } from "@/contexts/members-context"
import { useGmailUnreadCount } from "@/lib/gmail-unread-client"
import { cn } from "@/lib/utils"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  LayoutDashboard,
  Users,
  Contact,
  Calendar,
  FolderKanban,
  FileSearch,
  Archive,
  Cloud,
  Settings,
  Activity,
  FileBarChart,
  BookOpen,
  Mic,
  Library,
  Mail,
  Link as LinkIcon,
  StickyNote,
  Sparkles,
  LogOut,
  Trash2,
  ChevronDown,
  LayoutGrid,
  HelpCircle,
  History,
  Euro,
  Map as MapIcon,
  BarChart3,
  GitFork,
  GitBranch,
} from "lucide-react"

interface DesktopHeaderNavProps {
  activeItem?: string
  className?: string
  showBar?: boolean
}

interface NavItemConfig {
  id: string
  label: string
  shortLabel: string
  icon: React.ComponentType<{ className?: string }>
  href: string
  group: "pocetak" | "clanstvo" | "financije" | "strucni_rad" | "komunikacija" | "sustav"
  adminOnly?: boolean
  modOrAdmin?: boolean
}

const DESKTOP_GROUPS: Array<{ id: NavItemConfig["group"]; label: string }> = [
  { id: "pocetak", label: "Početak" },
  { id: "clanstvo", label: "Članstvo i tijela" },
  { id: "financije", label: "Financije i donacije" },
  { id: "strucni_rad", label: "Stručni rad i baština" },
  { id: "komunikacija", label: "Komunikacija i dokumenti" },
  { id: "sustav", label: "Izvještaji i sustav" },
]

const ALL_DESKTOP_ITEMS: NavItemConfig[] = [
  { id: "dashboard", label: "Nadzorna ploča", shortLabel: "Početna", icon: LayoutDashboard, href: "/", group: "pocetak" },
  { id: "personal", label: "Moj kutak", shortLabel: "Moj kutak", icon: StickyNote, href: "/personal", group: "pocetak" },

  { id: "members", label: "Članovi i tijela", shortLabel: "Članovi", icon: Users, href: "/members", group: "clanstvo" },
  { id: "meetings", label: "Sjednice i glasovanje", shortLabel: "Sjednice", icon: Calendar, href: "/meetings", group: "clanstvo" },
  { id: "lectures", label: "Predavanja / druženja", shortLabel: "Predavanja", icon: Mic, href: "/lectures", group: "clanstvo" },

  { id: "finances", label: "Financije i članarine", shortLabel: "Financije", icon: Euro, href: "/finances", group: "financije" },
  { id: "donations", label: "Donacije & Kampanje", shortLabel: "Donacije", icon: Sparkles, href: "/admin/donations", group: "financije", adminOnly: true },

  { id: "research", label: "Istraživanja", shortLabel: "Istraživanja", icon: FileSearch, href: "/research", group: "strucni_rad" },
  { id: "karta", label: "Karta istraživanja", shortLabel: "Karta", icon: MapIcon, href: "/admin/karta", group: "strucni_rad" },
  { id: "indeks", label: "Rodoslovni indeks", shortLabel: "Indeks", icon: GitFork, href: "/admin/indeks", group: "strucni_rad" },
  { id: "treelab", label: "TreeLab (GEDCOM)", shortLabel: "TreeLab", icon: GitBranch, href: "/treelab", group: "strucni_rad" },
  { id: "projects", label: "Projekti", shortLabel: "Projekti", icon: FolderKanban, href: "/projects", group: "strucni_rad" },
  { id: "library", label: "Fizička knjižnica", shortLabel: "Fizička knj.", icon: Library, href: "/library", group: "strucni_rad" },
  { id: "digital_library", label: "Digitalna knjižnica", shortLabel: "Digitalna knj.", icon: Sparkles, href: "/digital-library", group: "strucni_rad" },
  { id: "archive", label: "Arhiv građe", shortLabel: "Arhiv građe", icon: Archive, href: "/archive", group: "strucni_rad" },
  { id: "links", label: "Linkovi", shortLabel: "Linkovi", icon: LinkIcon, href: "/links", group: "strucni_rad" },

  { id: "gmail", label: "E-pošta (Inbox)", shortLabel: "E-pošta", icon: Mail, href: "/gmail", group: "komunikacija" },
  { id: "contacts", label: "Adresar", shortLabel: "Adresar", icon: Contact, href: "/contacts", group: "komunikacija" },
  { id: "drive", label: "Google Drive", shortLabel: "Drive", icon: Cloud, href: "/drive", group: "komunikacija" },

  { id: "reports", label: "Izvješća", shortLabel: "Izvješća", icon: FileBarChart, href: "/reports", group: "sustav" },
  { id: "metrics", label: "Metrika i statistika", shortLabel: "Metrika", icon: BarChart3, href: "/metrics", group: "sustav" },
  { id: "chronicle", label: "Ljetopis društva", shortLabel: "Ljetopis", icon: BookOpen, href: "/chronicle", group: "sustav" },
  { id: "logs", label: "Dnevnik rada", shortLabel: "Dnevnik", icon: Activity, href: "/logs", group: "sustav" },
  { id: "trash", label: "Smeće", shortLabel: "Smeće", icon: Trash2, href: "/trash", group: "sustav", adminOnly: true },
  { id: "settings", label: "Postavke", shortLabel: "Postavke", icon: Settings, href: "/settings", group: "sustav", adminOnly: true },
]

export function HeaderUserLogout({ className }: { className?: string }) {
  const { user, logout } = useAuth()
  if (!user) return null

  const roleLabel =
    user.role === "admin"
      ? "Administrator"
      : user.role === "moderator"
      ? "Moderator"
      : user.role === "external"
      ? "Vanjski suradnik"
      : "Član"

  return (
    <div className={cn("flex items-center gap-2.5 pl-3 border-l border-border shrink-0", className)}>
      <div className="text-right leading-tight">
        <p className="text-xs font-bold text-foreground truncate max-w-[160px]">{user.name}</p>
        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          {roleLabel}
        </p>
      </div>
      <button
        type="button"
        onClick={logout}
        title="Odjava iz sustava"
        aria-label="Odjava iz sustava"
        className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-red-200 bg-red-50/80 text-red-600 hover:bg-red-600 hover:text-white hover:border-red-600 transition-all shadow-2xs shrink-0"
      >
        <LogOut className="h-4 w-4" />
      </button>
    </div>
  )
}

export function DesktopHeaderNav({ activeItem, className, showBar = false }: DesktopHeaderNavProps) {
  const { user } = useAuth()
  const { members } = useMembers()
  const pathname = usePathname()

  const pendingApplicationsCount = React.useMemo(() => {
    if (user?.role !== "admin") return 0
    return members.filter((m) => m.membershipApplicationStatus === "pending_payment").length
  }, [user?.role, members])

  const canAccessGmail = React.useMemo(() => {
    if (!user) return false
    if (user.role === "admin" || user.role === "moderator") return true
    const ar = getUserAccessRights(user)
    return Boolean(ar.gmail?.view || ar.gmail?.edit)
  }, [user])
  const gmailUnreadCount = useGmailUnreadCount(canAccessGmail)
  const unreadLabel = gmailUnreadCount > 99 ? "99+" : String(gmailUnreadCount)

  const visibleItems = React.useMemo(() => {
    if (user?.role === "external") {
      return ALL_DESKTOP_ITEMS.filter((item) => item.id === "research")
    }
    const inqPerms = getInquiryPermissions(user)
    const ar = getUserAccessRights(user)
    const canFinances = canAccessFinancesModule(user)
    const isAdmin = user?.role === "admin"
    const isMod = user?.role === "moderator"
    const canViewFunctionsExplicit = Boolean(ar.functions?.view === true || ar.functions?.edit === true)

    return ALL_DESKTOP_ITEMS.filter((item) => {
      if (isAdmin) return true
      if (item.adminOnly) return false
      if (item.modOrAdmin && !isMod) return false

      if (item.id === "dashboard" || item.id === "personal") return true
      if (item.id === "meetings") {
        return Boolean(isMod || ar.meetings?.view === true || ar.meetings?.edit === true || ar.polls?.view === true || ar.polls?.edit === true)
      }
      if (item.id === "finances") return canFinances

      if (item.id === "projects") {
        const rights = ar.projects
        return Boolean(isMod || rights?.view === true || rights?.edit === true)
      }

      if (item.id === "research") {
        return Boolean(inqPerms.canViewAny)
      }

      if (item.id === "library") {
        return getPhysicalLibraryPermissions(user).view
      }

      if (item.id === "digital_library") {
        return getDigitalLibraryPermissions(user).view
      }

      if (item.id === "karta") {
        return canManageKarta(user)
      }

      if (item.id === "treelab") {
        return true
      }

      if (item.id === "members") {
        const rights = ar.members
        return Boolean(isMod || rights?.view === true || rights?.edit === true || canViewFunctionsExplicit)
      }

      if (item.id === "reports" || item.id === "metrics" || item.id === "logs" || item.id === "chronicle") {
        const rights = ar[item.id]
        return Boolean(rights?.view === true || rights?.edit === true)
      }

      if (isMod) return true
      const rights = ar[item.id]
      return rights?.view === true || rights?.edit === true
    }).map((item) => {
      if (!isAdmin && !isMod && item.id === "members") {
        const rights = ar.members
        if (rights?.view !== true && rights?.edit !== true && canViewFunctionsExplicit) {
          return { ...item, label: "Funkcije u društvu", shortLabel: "Funkcije", href: "/members?tab=organization" }
        }
      }
      return item
    })
  }, [user])

  const isCurrentActive = (item: NavItemConfig) => {
    if (activeItem) return activeItem === item.id
    if (item.href === "/" && pathname === "/") return true
    if (item.href !== "/" && pathname?.startsWith(item.href)) return true
    return false
  }

  const currentModule = React.useMemo(() => {
    const matched = visibleItems.find(isCurrentActive)
    if (matched) return matched
    if (pathname?.startsWith("/manual")) {
      return { id: "manual", label: "Korisnički priručnik", shortLabel: "Priručnik", icon: HelpCircle, href: "/manual" }
    }
    if (pathname?.startsWith("/changelog")) {
      return { id: "changelog", label: "Popis promjena (Changelog)", shortLabel: "Promjene", icon: History, href: "/changelog" }
    }
    return { id: "dashboard", label: "Rodoslovac", shortLabel: "Rodoslovac", icon: Sparkles, href: "/" }
  }, [visibleItems, activeItem, pathname])

  const groupedDesktopItems = React.useMemo(() => {
    return DESKTOP_GROUPS.map((grp) => ({
      ...grp,
      items: visibleItems.filter((item) => item.group === grp.id),
    })).filter((grp) => grp.items.length > 0)
  }, [visibleItems])

  const CurrentIcon = currentModule.icon

  const navContent = (
    <div className={cn("hidden md:flex items-center gap-3 min-w-0 flex-1", className)}>
      <div className="flex items-center gap-2 shrink-0">
        <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary/10 text-primary">
          <CurrentIcon className="h-4 w-4" />
        </span>
        <span className="text-sm font-bold text-foreground truncate max-w-[220px]">
          {currentModule.label}
        </span>
      </div>

      <div className="flex-1 flex items-center justify-center min-w-0 max-w-[420px]">
        <GlobalQuickSearch variant="bar" />
      </div>

      <nav aria-label="Brzi skok na modul" className="hidden lg:flex items-center gap-1 ml-auto shrink-0">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background/80 px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-secondary transition-colors"
              title="Brzi prijelaz na sve dostupne module (grupirano)"
            >
              <LayoutGrid className="h-3.5 w-3.5 text-primary" />
              <span>Moduli</span>
              <ChevronDown className="h-3 w-3 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-64 max-h-[75vh] overflow-y-auto">
            {groupedDesktopItems.map((group, idx) => (
              <React.Fragment key={group.id}>
                {idx > 0 && <DropdownMenuSeparator />}
                <DropdownMenuLabel className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  {group.label}
                </DropdownMenuLabel>
                {group.items.map((item) => {
                  const Icon = item.icon
                  const active = isCurrentActive(item)
                  const showUnreadBadge = item.id === "gmail" && gmailUnreadCount > 0
                  const showPendingMembersBadge = item.id === "members" && pendingApplicationsCount > 0
                  return (
                    <DropdownMenuItem key={item.id} asChild>
                      <Link
                        href={item.href}
                        className={cn(
                          "flex items-center gap-2.5 cursor-pointer",
                          active && "bg-primary/10 font-semibold text-primary"
                        )}
                      >
                        <Icon
                          className={cn(
                            "h-4 w-4 shrink-0",
                            showUnreadBadge && "text-red-600",
                            showPendingMembersBadge && "text-amber-600"
                          )}
                        />
                        <span className="truncate flex-1">{item.label}</span>
                        {showUnreadBadge && (
                          <span className="ml-auto rounded-full bg-red-600 text-white px-1.5 py-0.5 text-[10px] font-bold font-mono leading-none">
                            {unreadLabel}
                          </span>
                        )}
                        {showPendingMembersBadge && (
                          <span className="ml-auto rounded-full bg-amber-600 text-white px-1.5 py-0.5 text-[10px] font-bold font-mono leading-none">
                            {pendingApplicationsCount}
                          </span>
                        )}
                      </Link>
                    </DropdownMenuItem>
                  )
                })}
              </React.Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </nav>
    </div>
  )

  if (showBar) {
    return (
      <>
        <header
          className={cn(
            "print:hidden hidden md:flex items-center justify-between gap-4 px-5 py-2 border-b border-border bg-card/95 backdrop-blur-md fixed top-0 left-0 right-0 md:left-[var(--sidebar-width,220px)] z-40 shadow-xs h-[52px] transition-[left] duration-200",
            className
          )}
        >
          {navContent}
          <div className="flex items-center gap-2.5 shrink-0">
            <PendingMembersIndicator />
            <BirthdayIndicatorButton />
            <HeaderUserLogout />
          </div>
        </header>
        {/* Placeholder spacer kako sadržaj stranice ne bi bio prekriven fiksnim zaglavljem */}
        <div className="print:hidden hidden md:block h-[52px] w-full shrink-0" aria-hidden="true" />
      </>
    )
  }

  return navContent
}
