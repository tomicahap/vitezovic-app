import { ProtectedRoute } from "@/components/protected-route"
import { AppSidebar } from "@/components/app-sidebar"
import { AdminIndeksDashboard } from "@/components/indeks/admin-indeks-dashboard"

export const dynamic = "force-dynamic"

export default function AdminIndeksPage() {
  return (
    <ProtectedRoute permission="indeks">
      <div className="flex min-h-screen bg-background">
        <AppSidebar />
        <main className="flex-1 min-w-0">
          <AdminIndeksDashboard />
        </main>
      </div>
    </ProtectedRoute>
  )
}
