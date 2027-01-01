"use client"

import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { OverlayStudio } from "@/components/overlay-studio"

export default function OverlaysPage() {
  return (
    <AuthGuard>
      <AppShell
        title="Brand & Overlays"
        description="Design cloud-composited logos, lower-thirds, countdowns, and tickers for every live broadcast."
      >
        <OverlayStudio />
      </AppShell>
    </AuthGuard>
  )
}
