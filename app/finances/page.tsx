import { Suspense } from "react"
import { AppSidebar } from "@/components/app-sidebar"
import { DesktopHeaderNav } from "@/components/desktop-header-nav"
import { ProtectedRoute } from "@/components/protected-route"
import { FinancesContent } from "@/components/finances-content"

export default function FinancesPage() {
  return (
    <ProtectedRoute permission="finances">
      <div className="flex flex-col md:flex-row min-h-screen bg-background">
        <AppSidebar activeItem="finances" />
        <main className="flex-1 min-w-0">
          <DesktopHeaderNav activeItem="finances" showBar />
          <Suspense fallback={<div className="p-8 text-sm text-muted-foreground">Učitavanje financija i članarina...</div>}>
            <FinancesContent />
          </Suspense>
        </main>
      </div>
    </ProtectedRoute>
  )
}
