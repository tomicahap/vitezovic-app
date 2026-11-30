import { Suspense } from "react"
import { AppSidebar } from "@/components/app-sidebar"
import { DesktopHeaderNav } from "@/components/desktop-header-nav"
import { DonationsContent } from "@/components/donations-content"
import { ProtectedRoute } from "@/components/protected-route"

export default function DonationsPage() {
  return (
    <ProtectedRoute requiredRole="admin">
      <div className="flex flex-col md:flex-row min-h-screen bg-background">
        <AppSidebar activeItem="donations" />
        <div className="flex-1 min-w-0">
          <DesktopHeaderNav activeItem="donations" showBar />
          <Suspense fallback={<div className="flex-1 flex items-center justify-center p-8">Učitavanje modula za donacije...</div>}>
            <DonationsContent />
          </Suspense>
        </div>
      </div>
    </ProtectedRoute>
  )
}
