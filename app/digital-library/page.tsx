import { AppSidebar } from "@/components/app-sidebar"
import { DigitalLibraryContent } from "@/components/digital-library-content"
import { ProtectedRoute } from "@/components/protected-route"

export const dynamic = "force-dynamic"

export default function DigitalLibraryPage() {
  return (
    <ProtectedRoute permission="digital_library">
      <div className="flex flex-col md:flex-row min-h-screen bg-background">
        <AppSidebar activeItem="digital_library" />
        <DigitalLibraryContent />
      </div>
    </ProtectedRoute>
  )
}
