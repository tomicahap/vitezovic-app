"use client"

import { useEffect } from "react"
import { usePathname, useRouter } from "next/navigation"
import { useAuth } from "@/contexts/auth-context"
import { useSettings } from "@/contexts/settings-context"
import { LoginForm } from "@/components/login-form"
import { BootSplash } from "@/components/boot-splash"
import {
  getInquiryPermissions,
  canAccessFinancesModule,
  getUserAccessRights,
  isLibraryOnlyUser,
  getPhysicalLibraryPermissions,
  getDigitalLibraryPermissions,
  canManageKarta,
} from "@/lib/inquiry-permissions"
import type { AccessCategory } from "@/contexts/members-context"

interface ProtectedRouteProps {
  children: React.ReactNode
  requiredRole?: 'admin' | 'moderator' | 'member' | 'external'
  permission?: AccessCategory | 'research'
}

export function ProtectedRoute({ children, requiredRole, permission }: ProtectedRouteProps) {
  const { user, isAuthenticated, isLoading } = useAuth()
  const { settings } = useSettings()
  const router = useRouter()
  const pathname = usePathname()

  const isExternalRestricted = Boolean(
    !isLoading && isAuthenticated && user?.role === 'external' && permission !== 'research'
  )
  const isLibraryOnlyRestricted = Boolean(
    !isLoading &&
      isAuthenticated &&
      isLibraryOnlyUser(user) &&
      !pathname?.startsWith('/knjiznica')
  )

  useEffect(() => {
    if (isExternalRestricted) {
      router.replace('/research')
    } else if (isLibraryOnlyRestricted) {
      router.replace('/knjiznica')
    }
  }, [isExternalRestricted, isLibraryOnlyRestricted, router])

  if (isLoading) {
    return <BootSplash logoUrl={settings?.logoUrl} />
  }

  if (!isAuthenticated) {
    return <LoginForm />
  }

  if (isExternalRestricted) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#F2EFE9]">
        <div className="text-center space-y-2">
          <p className="font-serif text-lg font-bold text-[#1B2B36]">
            Preusmjeravanje na modul Istraživanja…
          </p>
          <p className="text-xs text-muted-foreground">
            Vanjski suradnici imaju pristup isključivo istraživačkim predmetima.
          </p>
        </div>
      </div>
    )
  }

  if (isLibraryOnlyRestricted) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#F2EFE9]">
        <div className="text-center space-y-2">
          <p className="font-serif text-lg font-bold text-[#1B2B36]">
            Preusmjeravanje na Digitalnu knjižnicu…
          </p>
          <p className="text-xs text-muted-foreground">
            Vaš korisnički račun ima pristup isključivo samostalnom portalu Digitalne knjižnice.
          </p>
        </div>
      </div>
    )
  }

  if (requiredRole && user?.role !== requiredRole && user?.role !== 'admin') {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Pristup odbijen</h1>
          <p className="text-muted-foreground mb-4">
            Nemate dozvolu za pristup ovoj stranici.
          </p>
          <p className="text-sm text-muted-foreground">
            Zahtijevana uloga: {requiredRole}
          </p>
        </div>
      </div>
    )
  }

  if (permission && user?.role !== 'admin') {
    const ar = getUserAccessRights(user)
    let hasAccess = false

    if (permission === 'research') {
      hasAccess = getInquiryPermissions(user).canViewAny
    } else if (permission === 'finances') {
      hasAccess = canAccessFinancesModule(user)
    } else if (permission === 'library') {
      hasAccess = getPhysicalLibraryPermissions(user).view
    } else if (permission === 'digital_library') {
      hasAccess = getDigitalLibraryPermissions(user).view
    } else if (permission === 'karta') {
      hasAccess = canManageKarta(user)
    } else if (permission === 'meetings') {
      hasAccess = Boolean(
        user?.role === 'moderator' ||
          ar.meetings?.view === true ||
          ar.meetings?.edit === true ||
          ar.polls?.view === true ||
          ar.polls?.edit === true
      )
    } else {
      const rights = ar[permission]
      hasAccess = Boolean(user?.role === 'moderator' || rights?.view || rights?.edit)

      // Kompatibilnost starih poveznica (/projects?tab=inquiries -> preusmjerava na /research)
      if (
        !hasAccess &&
        permission === 'projects' &&
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('tab') === 'inquiries'
      ) {
        hasAccess = getInquiryPermissions(user).canViewAny
      }

      // Stranica Članovi sadrži i pregled "Funkcije u društvu" ako je izričito odobren
      if (!hasAccess && permission === 'members') {
        hasAccess = Boolean(ar.functions?.view === true || ar.functions?.edit === true)
      }
    }

    const permissionLabel =
      permission === 'research'
        ? 'ISTRAŽIVANJA'
        : permission === 'finances'
        ? 'FINANCIJE I ČLANARINE'
        : permission === 'projects'
        ? 'PROJEKTI'
        : permission === 'library'
        ? 'FIZIČKA KNJIŽNICA'
        : permission === 'digital_library'
        ? 'DIGITALNA KNJIŽNICA'
        : permission === 'karta'
        ? 'KARTA RODOSLOVNIH ISTRAŽIVANJA'
        : permission === 'indeks'
        ? 'RODOSLOVNI INDEKS'
        : permission === 'metrics'
        ? 'METRIKA I STATISTIKA'
        : permission === 'ai_library'
        ? 'AI KNJIŽNICA'
        : permission

    if (!hasAccess) {
      return (
        <div className="min-h-screen flex items-center justify-center p-4">
          <div className="text-center">
            <h1 className="text-2xl font-bold mb-4">Pristup odbijen</h1>
            <p className="text-muted-foreground mb-4">
              Nemate dozvolu za pristup modulu: <span className="font-bold uppercase">{permissionLabel}</span>.
            </p>
          </div>
        </div>
      )
    }
  }

  return <>{children}</>
}
