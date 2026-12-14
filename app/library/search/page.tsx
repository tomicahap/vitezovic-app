import { redirect } from "next/navigation"

export const dynamic = "force-dynamic"

export default function LibraryBookSearchRedirectPage() {
  redirect("/library?tab=digital")
}
