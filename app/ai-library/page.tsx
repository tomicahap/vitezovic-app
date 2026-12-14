import { redirect } from "next/navigation"

export const dynamic = "force-dynamic"

export default function AiLibraryRedirectPage() {
  redirect("/library?tab=digital")
}
