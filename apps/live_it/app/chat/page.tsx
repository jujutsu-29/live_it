"use client"

import Link from "next/link"
import { Share2 } from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { Button } from "@/components/ui/button"
import { UnifiedChatPanel } from "@/components/unified-chat-panel"

export default function UnifiedChatPage() {
  return (
    <AuthGuard>
      <AppShell
        title="Unified Live Chat"
        description="Monitor and reply to YouTube and Twitch live chats from a single Creator Studio feed."
        headerActions={
          <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 bg-transparent text-xs">
            <Link href="/destinations">
              <Share2 className="h-3.5 w-3.5" />
              Manage Destinations
            </Link>
          </Button>
        }
      >
        <UnifiedChatPanel />
      </AppShell>
    </AuthGuard>
  )
}
