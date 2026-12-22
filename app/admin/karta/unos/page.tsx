import { AppSidebar } from "@/components/app-sidebar"
import { DesktopHeaderNav } from "@/components/desktop-header-nav"
import { ProtectedRoute } from "@/components/protected-route"
import { AdminKartaSingleEntry } from "@/components/karta/admin-karta-single-entry"

export default function AdminKartaUnosPage() {
  return (
    <ProtectedRoute permission="karta">
      <div className="flex flex-col md:flex-row min-h-screen bg-background">
        <AppSidebar activeItem="karta" />
        <div className="flex-1 min-w-0">
          <DesktopHeaderNav activeItem="karta" showBar />
          <AdminKartaSingleEntry />
        </div>
      </div>
    </ProtectedRoute>
  )
}
