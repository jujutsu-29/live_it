"use client"

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { signOut, useSession } from "next-auth/react"
import {
  Activity,
  BarChart3,
  CalendarClock,
  Cast,
  CreditCard,
  Film,
  KeyRound,
  Layers,
  LayoutDashboard,
  Library,
  Link2,
  ListVideo,
  Loader2,
  Lock,
  LogOut,
  Megaphone,
  Menu,
  MessageSquare,
  PanelLeft,
  PanelLeftClose,
  Radio,
  Scissors,
  Settings,
  Share2,
  Sparkles,
  User,
  Users,
} from "lucide-react"
import { cn } from "@/lib/utils"
import { features, isStaging, type FeatureFlag } from "@/lib/features"
import { BrandLogo } from "@/components/brand-logo"
import { StreamAlertNotifier } from "@/components/stream-alert-notifier"
import { ThemeToggle } from "@/components/theme-toggle"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"

interface NavItem {
  name: string
  href: string
  icon: typeof Library
  feature?: FeatureFlag
}

const allWorkspaceNav: NavItem[] = [
  { name: "Video Library", href: "/video-library", icon: Library },
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { name: "24/7 Playlists", href: "/playlists", icon: ListVideo, feature: "playlists" },
  { name: "OBS Live Relay", href: "/obs-relay", icon: Cast, feature: "obsRelay" },
  { name: "Destinations", href: "/destinations", icon: Share2, feature: "destinations" },
  { name: "Recordings", href: "/recordings", icon: Film, feature: "recordings" },
  { name: "Unified Chat", href: "/chat", icon: MessageSquare, feature: "unifiedChat" },
  { name: "Brand & Overlays", href: "/overlays", icon: Layers, feature: "overlays" },
  { name: "Stream Health", href: "/health", icon: Activity, feature: "streamHealth" },
  { name: "Growth Toolkit", href: "/growth", icon: Megaphone, feature: "creatorGrowth" },
  { name: "Analytics", href: "/analytics", icon: BarChart3, feature: "audienceAnalytics" },
  { name: "Billing & Plans", href: "/billing", icon: CreditCard, feature: "billing" },
  { name: "AI Clips", href: "/clips", icon: Scissors, feature: "aiPostProd" },
  { name: "Team", href: "/team", icon: Users, feature: "teamWorkspaces" },
  { name: "Private Webinars", href: "/webinars", icon: Lock, feature: "privateWebinars" },
  { name: "Schedule", href: "/schedule", icon: CalendarClock, feature: "schedule" },
  { name: "Studio", href: "/studio", icon: Radio, feature: "studio" },
  { name: "YouTube Links", href: "/youtube-links", icon: Link2, feature: "youtubeLinks" },
]

const workspaceNav: NavItem[] = allWorkspaceNav.filter(
  (item) => !item.feature || features[item.feature],
)

const accountNav: NavItem[] = [
  { name: "Destinations & Profile", href: "/profile", icon: KeyRound },
  { name: "Settings", href: "/settings", icon: Settings },
  ...(!features.billing ? [{ name: "Plans & Pricing", href: "/pricing", icon: Sparkles }] : []),
]

export interface AppShellProps {
  title: string
  description?: string
  headerActions?: ReactNode
  liveStatus?: {
    isLive: boolean
    label?: string
  }
  children: ReactNode
}

function SidebarNavGroup({
  label,
  items,
  pathname,
  collapsed,
  pendingHref,
  onItemClick,
  isMobile = false,
}: {
  label: string
  items: NavItem[]
  pathname: string
  collapsed: boolean
  pendingHref?: string | null
  onItemClick?: (href: string) => void
  isMobile?: boolean
}) {
  return (
    <div className="space-y-1">
      {(!collapsed || isMobile) && (
        <p className="px-3 pb-1.5 font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground/70">
          {label}
        </p>
      )}
      {items.map((item) => {
        const Icon = item.icon
        const active = pathname === item.href || pathname.startsWith(`${item.href}/`)
        const isPending = pendingHref === item.href && !active
        const highlighted = active || isPending
        const link = (
          <Link
            key={item.href}
            href={item.href}
            prefetch
            onClick={() => {
              if (!active) onItemClick?.(item.href)
            }}
            title={collapsed && !isMobile ? item.name : undefined}
            className={cn(
              "group relative flex items-center gap-3 rounded-lg border px-2.5 py-2 text-sm font-medium transition-colors duration-150",
              collapsed && !isMobile ? "justify-center px-2" : "",
              highlighted
                ? "border-border/80 bg-sidebar-accent text-foreground shadow-[inset_0_1px_0_0_rgba(255,255,255,0.04)]"
                : "border-transparent text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground",
            )}
          >
            {highlighted && (
              <span
                aria-hidden="true"
                className="absolute left-0 top-1.5 bottom-1.5 w-[2.5px] rounded-full bg-primary"
              />
            )}
            <Icon
              className={cn(
                "h-4 w-4 shrink-0 transition-colors",
                highlighted ? "text-primary" : "text-muted-foreground group-hover:text-foreground",
              )}
            />
            {(!collapsed || isMobile) && <span className="truncate">{item.name}</span>}
            {(!collapsed || isMobile) && isPending && (
              <Loader2 className="ml-auto h-3.5 w-3.5 shrink-0 animate-spin text-primary" />
            )}
          </Link>
        )

        if (isMobile) {
          return (
            <SheetClose asChild key={item.href}>
              {link}
            </SheetClose>
          )
        }
        return link
      })}
    </div>
  )
}

const SIDEBAR_SCROLL_STORAGE_KEY = "permarelay:sidebar-scroll"
const SIDEBAR_PLAN_USAGE_STORAGE_KEY = "permarelay:sidebar-plan-usage"

interface SidebarPlanUsage {
  planId: string
  planName: string
  isPaidActive: boolean
  usedMinutes: number
  limitMinutes: number
  remainingMinutes: number
}

export function AppShell({
  title,
  description,
  headerActions,
  liveStatus,
  children,
}: AppShellProps) {
  const pathname = usePathname()
  const { data: session } = useSession()
  const user = session?.user
  const [collapsed, setCollapsed] = useState(false)
  const [pendingHref, setPendingHref] = useState<string | null>(null)
  const [planUsage, setPlanUsage] = useState<SidebarPlanUsage | null>(null)
  const navScrollRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setPendingHref(null)
  }, [pathname])

  const handleNavItemClick = (href: string) => {
    setPendingHref(href)
  }

  useEffect(() => {
    if (!user) return
    try {
      const cached = window.sessionStorage.getItem(SIDEBAR_PLAN_USAGE_STORAGE_KEY)
      if (cached) {
        const parsed = JSON.parse(cached) as Partial<SidebarPlanUsage>
        if (parsed && typeof parsed.planName === "string") {
          setPlanUsage({
            planId: String(parsed.planId ?? "free"),
            planName: parsed.planName,
            isPaidActive: Boolean(parsed.isPaidActive),
            usedMinutes: Number(parsed.usedMinutes ?? 0),
            limitMinutes: Number(parsed.limitMinutes ?? 600),
            remainingMinutes: Number(parsed.remainingMinutes ?? 0),
          })
        }
      }
    } catch {
      // Ignore storage access errors in restricted browsers.
    }
    let cancelled = false
    const refreshPlanUsage = () => {
      fetch("/api/quotas/status", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data && typeof data.planName === "string") {
            const usage: SidebarPlanUsage = {
              planId: String(data.planId ?? "free"),
              planName: data.planName,
              isPaidActive: Boolean(data.isPaidActive),
              usedMinutes: Number(data.usedMinutes ?? 0),
              limitMinutes: Number(data.limitMinutes ?? 600),
              remainingMinutes: Number(data.remainingMinutes ?? 0),
            }
            setPlanUsage(usage)
            try {
              window.sessionStorage.setItem(
                SIDEBAR_PLAN_USAGE_STORAGE_KEY,
                JSON.stringify(usage),
              )
            } catch {
              // Ignore storage access errors in restricted browsers.
            }
          }
        })
        .catch(() => {})
    }
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        refreshPlanUsage()
      }
    }
    refreshPlanUsage()
    window.addEventListener("focus", refreshPlanUsage)
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => {
      cancelled = true
      window.removeEventListener("focus", refreshPlanUsage)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [user])

  useLayoutEffect(() => {
    const el = navScrollRef.current
    if (!el) return
    try {
      const saved = window.sessionStorage.getItem(SIDEBAR_SCROLL_STORAGE_KEY)
      if (saved !== null) {
        const parsed = Number.parseInt(saved, 10)
        if (Number.isFinite(parsed) && parsed >= 0) {
          el.scrollTop = parsed
        }
      }
    } catch {
      // Ignore storage access errors in restricted browsers.
    }
  }, [pathname])

  const handleNavScroll = () => {
    const el = navScrollRef.current
    if (!el) return
    try {
      window.sessionStorage.setItem(SIDEBAR_SCROLL_STORAGE_KEY, String(el.scrollTop))
    } catch {
      // Ignore storage access errors.
    }
  }

  const initials =
    user?.name
      ?.split(" ")
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "PR"

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      {/* Desktop Persistent Sidebar */}
      <aside
        className={cn(
          "hidden md:flex shrink-0 flex-col border-r border-sidebar-border bg-sidebar sticky top-0 h-screen transition-[width] duration-200 ease-out",
          collapsed ? "w-[68px]" : "w-60",
        )}
      >
        {/* Sidebar Header */}
        <div
          className={cn(
            "flex h-14 shrink-0 items-center border-b border-sidebar-border px-3",
            collapsed ? "justify-center" : "justify-between",
          )}
        >
          <Link href="/video-library" className="flex items-center overflow-hidden">
            <BrandLogo compact={collapsed} showBadge={!collapsed} />
          </Link>
          {!collapsed && (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(true)}
              className="h-7 w-7 text-muted-foreground hover:text-foreground"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          )}
        </div>

        {/* Navigation Links */}
        <div
          ref={navScrollRef}
          onScroll={handleNavScroll}
          className="flex-1 overflow-y-auto px-2.5 py-4 space-y-6"
        >
          <SidebarNavGroup
            label="Workspace"
            items={workspaceNav}
            pathname={pathname}
            collapsed={collapsed}
            pendingHref={pendingHref}
            onItemClick={handleNavItemClick}
          />
          <SidebarNavGroup
            label="Account"
            items={accountNav}
            pathname={pathname}
            collapsed={collapsed}
            pendingHref={pendingHref}
            onItemClick={handleNavItemClick}
          />
        </div>

        {/* Collapse toggle when collapsed */}
        {collapsed && (
          <div className="flex justify-center pb-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(false)}
              className="h-8 w-8 text-muted-foreground hover:text-foreground"
              aria-label="Expand sidebar"
            >
              <PanelLeft className="h-4 w-4" />
            </Button>
          </div>
        )}

        {/* Compact Plan & Broadcast Hours Meter */}
        {!collapsed && planUsage && (
          <div className="shrink-0 border-t border-sidebar-border px-3 py-2.5">
            <Link
              href="/billing"
              className="block rounded-lg border border-sidebar-border bg-background/50 p-2.5 transition-colors hover:border-primary/40 hover:bg-background/80"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-foreground">
                  <Sparkles className="h-3 w-3 text-primary" />
                  {planUsage.planName} Plan
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {planUsage.isPaidActive ? "Active" : "Upgrade"}
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div
                  className={cn(
                    "h-full rounded-full transition-all",
                    planUsage.remainingMinutes <= 60 ? "bg-amber-400" : "bg-primary",
                  )}
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (planUsage.usedMinutes / Math.max(1, planUsage.limitMinutes)) * 100,
                      ),
                    )}%`,
                  }}
                />
              </div>
              <p className="mt-1 font-mono text-[10px] tabular-nums text-muted-foreground">
                {(() => {
                  if (planUsage.limitMinutes >= 1440) {
                    const limitDays = Math.floor(planUsage.limitMinutes / 1440)
                    if (planUsage.usedMinutes < 60) {
                      return `${Math.round(planUsage.usedMinutes)} min / ${limitDays} days used`
                    }
                    if (planUsage.usedMinutes < 1440) {
                      return `${(planUsage.usedMinutes / 60).toFixed(1)} hrs / ${limitDays} days used`
                    }
                    return `${(planUsage.usedMinutes / 1440).toFixed(1)} / ${limitDays} days used`
                  }
                  const limitHours = Math.round(planUsage.limitMinutes / 60)
                  if (planUsage.usedMinutes < 60) {
                    return `${Math.round(planUsage.usedMinutes)} min / ${limitHours} hrs used`
                  }
                  return `${(planUsage.usedMinutes / 60).toFixed(1)} / ${limitHours} hrs used`
                })()}
              </p>
            </Link>
          </div>
        )}

        {/* Sidebar Footer — User Profile + Theme */}
        <div className="shrink-0 border-t border-sidebar-border p-2.5">
          {collapsed ? (
            <div className="flex flex-col items-center gap-2">
              <ThemeToggle />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    className="h-9 w-9 rounded-full p-0"
                    aria-label="User menu"
                  >
                    <Avatar className="h-8 w-8 border border-border">
                      <AvatarImage src={user?.image || undefined} alt={user?.name || "Creator"} />
                      <AvatarFallback className="bg-secondary text-xs font-medium">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="right" align="end" className="w-56">
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex flex-col space-y-1">
                      <p className="text-sm font-medium leading-none">{user?.name || "Creator"}</p>
                      <p className="text-xs leading-none text-muted-foreground truncate">
                        {user?.email || ""}
                      </p>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/profile">
                      <User className="mr-2 h-4 w-4" />
                      Profile & Keys
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/settings">
                      <Settings className="mr-2 h-4 w-4" />
                      Settings
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => void signOut({ callbackUrl: "/signin" })}>
                    <LogOut className="mr-2 h-4 w-4" />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 rounded-lg border border-sidebar-border bg-card/50 p-1.5">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 items-center gap-2.5 rounded-md p-1 text-left transition-colors hover:bg-sidebar-accent"
                  >
                    <Avatar className="h-8 w-8 shrink-0 border border-border">
                      <AvatarImage src={user?.image || undefined} alt={user?.name || "Creator"} />
                      <AvatarFallback className="bg-secondary text-xs font-medium">
                        {initials}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-foreground">
                        {user?.name || "Creator"}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {user?.email || "Signed in"}
                      </p>
                    </div>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="start" className="w-56">
                  <DropdownMenuLabel className="font-normal">
                    <div className="flex flex-col space-y-1">
                      <p className="text-sm font-medium leading-none">{user?.name || "Creator"}</p>
                      <p className="text-xs leading-none text-muted-foreground truncate">
                        {user?.email || ""}
                      </p>
                    </div>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link href="/profile">
                      <User className="mr-2 h-4 w-4" />
                      Profile & Keys
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem asChild>
                    <Link href="/settings">
                      <Settings className="mr-2 h-4 w-4" />
                      Settings
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => void signOut({ callbackUrl: "/signin" })}>
                    <LogOut className="mr-2 h-4 w-4" />
                    Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <ThemeToggle />
            </div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Sticky Top Bar */}
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-background/80 px-4 backdrop-blur-md sm:px-6 lg:px-8">
          {pendingHref !== null && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-primary animate-pulse"
            />
          )}
          <div className="flex min-w-0 items-center gap-3">
            {/* Mobile Drawer Trigger */}
            <div className="md:hidden">
              <Sheet>
                <SheetTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 bg-transparent"
                    aria-label="Open navigation menu"
                  >
                    <Menu className="h-4 w-4" />
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-72 border-sidebar-border bg-sidebar p-0">
                  <SheetHeader className="flex h-14 flex-row items-center border-b border-sidebar-border px-4">
                    <SheetTitle className="text-left">
                      <BrandLogo showBadge />
                    </SheetTitle>
                  </SheetHeader>
                  <div className="flex h-[calc(100%-3.5rem)] flex-col justify-between">
                    <div className="space-y-6 overflow-y-auto px-3 py-4">
                      <SidebarNavGroup
                        label="Workspace"
                        items={workspaceNav}
                        pathname={pathname}
                        collapsed={false}
                        pendingHref={pendingHref}
                        onItemClick={handleNavItemClick}
                        isMobile
                      />
                      <SidebarNavGroup
                        label="Account"
                        items={accountNav}
                        pathname={pathname}
                        collapsed={false}
                        pendingHref={pendingHref}
                        onItemClick={handleNavItemClick}
                        isMobile
                      />
                    </div>
                    <div className="space-y-2 border-t border-sidebar-border p-3">
                      <div className="flex items-center justify-between rounded-lg border border-sidebar-border bg-card/50 px-3 py-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <Avatar className="h-7 w-7 border border-border">
                            <AvatarImage src={user?.image || undefined} alt={user?.name || "Creator"} />
                            <AvatarFallback className="text-[11px]">{initials}</AvatarFallback>
                          </Avatar>
                          <span className="truncate text-xs font-medium">
                            {user?.name || "Creator"}
                          </span>
                        </div>
                        <ThemeToggle />
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="w-full justify-start text-muted-foreground hover:text-foreground"
                        onClick={() => void signOut({ callbackUrl: "/signin" })}
                      >
                        <LogOut className="mr-2 h-4 w-4" />
                        Sign out
                      </Button>
                    </div>
                  </div>
                </SheetContent>
              </Sheet>
            </div>

            <div className="flex min-w-0 items-baseline gap-3">
              <h1 className="truncate text-sm font-semibold tracking-tight text-foreground sm:text-base">
                {title}
              </h1>
              {description && (
                <p className="hidden truncate text-xs text-muted-foreground lg:block">
                  {description}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {isStaging && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400"
                title="Staging environment — beta features enabled"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-amber-500 dark:bg-amber-400" />
                STAGING
              </span>
            )}

            {liveStatus && (
              <div
                className={cn(
                  "inline-flex items-center gap-2 rounded-full border px-2.5 py-1 font-mono text-[11px] font-medium tracking-wide",
                  liveStatus.isLive
                    ? "border-primary/40 bg-primary/10 text-primary"
                    : "border-border bg-secondary/70 text-muted-foreground",
                )}
                title={liveStatus.label || undefined}
              >
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    liveStatus.isLive
                      ? "bg-primary animate-live-pulse"
                      : "bg-muted-foreground/50",
                  )}
                />
                <span>{liveStatus.isLive ? "ON AIR" : "STANDBY"}</span>
              </div>
            )}

            {headerActions}

            <div className="md:hidden">
              <ThemeToggle />
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8 animate-fade-in">
          {children}
        </main>
      </div>
      {user && <StreamAlertNotifier />}
    </div>
  )
}
