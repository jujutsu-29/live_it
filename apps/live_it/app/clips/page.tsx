"use client"

import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { AiPostProdStudio } from "@/components/ai-postprod-studio"

export default function ClipsPage() {
  return (
    <AuthGuard>
      <AppShell
        title="AI Clips & Captions"
        description="Search transcripts, download closed captions, draft YouTube chapters, and export vertical 9:16 highlight clips."
      >
        <AiPostProdStudio />
      </AppShell>
    </AuthGuard>
  )
}
