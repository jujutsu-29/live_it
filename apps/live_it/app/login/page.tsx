import { redirect } from "next/navigation"

interface LoginRedirectPageProps {
  searchParams: Record<string, string | string[] | undefined>
}

export default function LoginRedirectPage({ searchParams }: LoginRedirectPageProps) {
  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(searchParams)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        params.append(key, item)
      }
    } else if (typeof value === "string") {
      params.set(key, value)
    }
  }

  const query = params.toString()
  redirect(query ? `/signin?${query}` : "/signin")
}
