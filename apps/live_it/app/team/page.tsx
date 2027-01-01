"use client"

import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { TeamWorkspacePanel } from "@/components/team-workspace-panel"

export default function TeamPage() {
  return (
    <AuthGuard>
      <AppShell
        title="Team Workspaces"
        description="Manage producer roles, expiring workspace invites, immediate access revocation, and redacted security audit logs."
      >
        <TeamWorkspacePanel />
      </AppShell>
    </AuthGuard>
  )
}
