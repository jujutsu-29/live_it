import { AppShell } from "@/components/app-shell"
import { StreamHealthMonitor } from "@/components/stream-health-monitor"

export default function HealthPage() {
  return (
    <AppShell
      title="Stream Health"
      description="Real-time broadcast quality, bitrate trends, and automatic recovery."
    >
      <StreamHealthMonitor />
    </AppShell>
  )
}
