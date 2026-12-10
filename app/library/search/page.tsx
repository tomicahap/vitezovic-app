import { AppSidebar } from "@/components/app-sidebar"
import { DesktopHeaderNav } from "@/components/desktop-header-nav"
import { BookIndexSearch } from "@/components/book-index-search"
import { ProtectedRoute } from "@/components/protected-route"

export default function LibraryBookSearchPage() {
  return (
    <ProtectedRoute permission="library">
      <div className="flex flex-col md:flex-row min-h-screen bg-background">
        <AppSidebar activeItem="library" />
        <main className="flex-1 min-w-0 overflow-auto">
          <DesktopHeaderNav activeItem="library" showBar />
          <div className="p-4 md:p-8 space-y-6">
            <div>
              <h2 className="font-serif text-2xl font-bold md:text-3xl text-foreground">
                Pretraga sadržaja knjiga
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Pretražujte indeksirane knjige po imenima, pojmovima ili opisnim pitanjima s podesivim pragom sličnosti.
              </p>
            </div>
            <BookIndexSearch />
          </div>
        </main>
      </div>
    </ProtectedRoute>
  )
}
