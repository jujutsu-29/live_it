"use client"

import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { WebinarManagerPanel } from "@/components/webinar-manager-panel"

export default function WebinarsPage() {
  return (
    <AuthGuard>
      <AppShell
        title="Private Webinars"
        description="Host invite-only webinars with timezone-aware registration, bound access tokens, organizer-only CSV attendance exports, and automated retention controls."
      >
        <WebinarManagerPanel />
      </AppShell>
    </AuthGuard>
  )
}
