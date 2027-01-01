"use client"

import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { GrowthToolkitPanel } from "@/components/growth-toolkit-panel"

export default function GrowthPage() {
  return (
    <AuthGuard>
      <AppShell
        title="Growth Toolkit"
        description="Publish shareable countdown watch pages, capture viewer reminders, and track your plan limits."
      >
        <GrowthToolkitPanel />
      </AppShell>
    </AuthGuard>
  )
}
