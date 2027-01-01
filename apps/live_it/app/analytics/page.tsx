"use client"

import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { AudienceComparisonPanel } from "@/components/audience-comparison-panel"

export default function AnalyticsPage() {
  return (
    <AuthGuard>
      <AppShell
        title="Audience Analytics"
        description="Compare provider-reported live viewers, peak viewers, and watch time across your connected stream destinations."
      >
        <AudienceComparisonPanel />
      </AppShell>
    </AuthGuard>
  )
}
