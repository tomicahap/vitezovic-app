import { AppSidebar } from "@/components/app-sidebar"
import { DesktopHeaderNav } from "@/components/desktop-header-nav"
import { BookIndexSearch } from "@/components/book-index-search"
import { ProtectedRoute } from "@/components/protected-route"

export default function AiLibraryPage() {
  return (
    <ProtectedRoute permission="ai_library">
      <div className="flex flex-col md:flex-row min-h-screen bg-background">
        <AppSidebar activeItem="ai_library" />
        <main className="flex-1 min-w-0 overflow-auto">
          <DesktopHeaderNav activeItem="ai_library" showBar />
          <div className="p-4 md:p-8 space-y-6">
            <div>
              <h2 className="font-serif text-2xl font-bold md:text-4xl text-foreground">
                AI Knjižnica
              </h2>
              <p className="mt-1.5 text-sm text-muted-foreground">
                Pretražujte sadržaj indeksiranih knjiga po imenima, pojmovima ili opisnim pitanjima i pregledajte knjige obuhvaćene AI bazom.
              </p>
            </div>
            <BookIndexSearch />
          </div>
        </main>
      </div>
    </ProtectedRoute>
  )
}
