"use client"

import { useEffect, type ReactNode } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import { BrandLogo } from "@/components/brand-logo"

interface AuthGuardProps {
  children: ReactNode
}

export function AuthGuard({ children }: AuthGuardProps) {
  const { data: session, status } = useSession()
  const router = useRouter()

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/signin")
    }
  }, [status, router])

  if (status === "loading") {
    return (
      <div className="min-h-screen bg-background studio-glow flex flex-col items-center justify-center gap-4 px-4">
        <div className="animate-pulse">
          <BrandLogo showBadge />
        </div>
        <div className="h-1 w-32 overflow-hidden rounded-full bg-secondary">
          <div className="h-full w-1/2 rounded-full bg-primary/80 animate-pulse" />
        </div>
        <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">
          Initializing studio…
        </p>
      </div>
    )
  }

  if (status === "unauthenticated" || !session) {
    return null
  }

  return <>{children}</>
}
