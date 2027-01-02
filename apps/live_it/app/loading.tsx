import { Loader2 } from "lucide-react"

export default function Loading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground">
      <div className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-3 text-sm shadow-sm">
        <Loader2 className="h-4 w-4 animate-spin text-primary" />
        <span>Loading studio view…</span>
      </div>
    </div>
  )
}
