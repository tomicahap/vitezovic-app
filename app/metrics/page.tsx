import { AppSidebar } from "@/components/app-sidebar"
import { DesktopHeaderNav } from "@/components/desktop-header-nav"
import { ProtectedRoute } from "@/components/protected-route"
import { MetricsDashboard } from "@/components/metrics/metrics-dashboard"

export const dynamic = "force-dynamic"

export default function MetricsPage() {
  return (
    <ProtectedRoute permission="metrics">
      <div className="flex flex-col md:flex-row min-h-screen bg-background">
        <AppSidebar activeItem="metrics" />
        <div className="flex-1 min-w-0">
          <DesktopHeaderNav activeItem="metrics" showBar />
          <MetricsDashboard />
        </div>
      </div>
    </ProtectedRoute>
  )
}
