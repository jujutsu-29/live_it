import { Radio } from "lucide-react"
import { cn } from "@/lib/utils"

interface BrandLogoProps {
  compact?: boolean
  className?: string
  showBadge?: boolean
}

export function BrandLogo({ compact = false, className, showBadge = false }: BrandLogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-2.5 select-none", className)}>
      <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary/15 text-primary shadow-[inset_0_1px_0_0_rgba(255,255,255,0.12)]">
        <Radio className="h-4 w-4" strokeWidth={2.2} />
        <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-primary ring-2 ring-background animate-live-pulse" />
      </span>
      {!compact && (
        <span className="inline-flex items-center gap-2">
          <span className="text-[15px] font-semibold tracking-tight text-foreground">
            Perma<span className="text-primary">Relay</span>
          </span>
          {showBadge && (
            <span className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              Beta
            </span>
          )}
        </span>
      )}
    </span>
  )
}
