"use client"

import { useState, useEffect } from "react"
import Link from "next/link"
import {
  AlertCircle,
  Calendar,
  CheckCircle,
  Clock,
  Info,
  KeyRound,
  Library,
  Play,
  Radio,
  TrendingUp,
  Users,
  Video,
  XCircle,
} from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

interface BookingSlot {
  id: string
  title: string
  date: string
  time: string
  duration: number
  status: "upcoming" | "completed" | "cancelled" | "live"
  viewers?: number
  revenue?: number
  youtubeUrl?: string
}

interface DashboardStats {
  totalBookings: number
  upcomingStreams: number
  totalViewers: number
  totalRevenue: number
}

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats>({
    totalBookings: 0,
    upcomingStreams: 0,
    totalViewers: 0,
    totalRevenue: 0,
  })
  const [bookings, setBookings] = useState<BookingSlot[]>([])
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const loadDashboardData = async () => {
      await new Promise((resolve) => setTimeout(resolve, 400))

      setStats({
        totalBookings: 24,
        upcomingStreams: 3,
        totalViewers: 12500,
        totalRevenue: 2400,
      })

      setBookings([
        {
          id: "1",
          title: "Weekly Tech Talk",
          date: "2024-12-15",
          time: "14:00",
          duration: 60,
          status: "upcoming",
        },
        {
          id: "2",
          title: "Product Launch Stream",
          date: "2024-12-12",
          time: "16:00",
          duration: 90,
          status: "completed",
          viewers: 850,
          revenue: 150,
          youtubeUrl: "https://youtube.com/watch?v=example1",
        },
        {
          id: "3",
          title: "Q&A Session",
          date: "2024-12-10",
          time: "18:00",
          duration: 45,
          status: "completed",
          viewers: 420,
          revenue: 75,
          youtubeUrl: "https://youtube.com/watch?v=example2",
        },
        {
          id: "4",
          title: "Tutorial Series Ep 5",
          date: "2024-12-08",
          time: "15:30",
          duration: 120,
          status: "cancelled",
        },
        {
          id: "5",
          title: "Live Coding Session",
          date: "2024-12-18",
          time: "20:00",
          duration: 180,
          status: "upcoming",
        },
      ])

      setIsLoading(false)
    }

    void loadDashboardData()
  }, [])

  const getStatusIcon = (status: BookingSlot["status"]) => {
    switch (status) {
      case "upcoming":
        return <Clock className="h-3.5 w-3.5" />
      case "completed":
        return <CheckCircle className="h-3.5 w-3.5" />
      case "cancelled":
        return <XCircle className="h-3.5 w-3.5" />
      case "live":
        return <Radio className="h-3.5 w-3.5" />
      default:
        return <AlertCircle className="h-3.5 w-3.5" />
    }
  }

  const getStatusColor = (status: BookingSlot["status"]) => {
    switch (status) {
      case "upcoming":
        return "border-sky-500/30 bg-sky-500/10 text-sky-400"
      case "completed":
        return "border-emerald-500/30 bg-emerald-500/10 text-emerald-400"
      case "cancelled":
        return "border-rose-500/30 bg-rose-500/10 text-rose-400"
      case "live":
        return "border-primary/40 bg-primary/15 text-primary"
      default:
        return "border-border bg-secondary text-muted-foreground"
    }
  }

  const renderBookingRows = (items: BookingSlot[]) => {
    if (items.length === 0) {
      return (
        <div className="rounded-lg border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
          No sessions in this view.
        </div>
      )
    }

    return items.map((booking) => (
      <div
        key={booking.id}
        className="flex flex-col gap-3 rounded-lg border border-border bg-background/60 p-4 transition-colors hover:border-border/80 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
          <Badge variant="outline" className={`w-fit gap-1.5 font-mono text-[10px] uppercase tracking-wider ${getStatusColor(booking.status)}`}>
            {getStatusIcon(booking.status)}
            {booking.status}
          </Badge>
          <div>
            <h3 className="text-sm font-medium text-foreground">{booking.title}</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {new Date(booking.date).toLocaleDateString(undefined, {
                month: "short",
                day: "numeric",
                year: "numeric",
              })}{" "}
              at {booking.time} · <span className="font-mono">{booking.duration}m</span>
              {booking.viewers ? ` · ${booking.viewers.toLocaleString()} viewers` : ""}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {booking.youtubeUrl && (
            <Button variant="outline" size="sm" asChild className="h-8 bg-transparent">
              <a href={booking.youtubeUrl} target="_blank" rel="noopener noreferrer">
                <Video className="mr-1.5 h-3.5 w-3.5" />
                Watch
              </a>
            </Button>
          )}
          {booking.status === "upcoming" && (
            <Button asChild size="sm" className="h-8">
              <Link href="/video-library">
                <Play className="mr-1.5 h-3.5 w-3.5" />
                Open Library
              </Link>
            </Button>
          )}
        </div>
      </div>
    ))
  }

  return (
    <AuthGuard>
      <AppShell
        title="Dashboard"
        description="Overview of your LiveIt broadcast workspace and activity."
        headerActions={
          <Button asChild size="sm" className="h-8 gap-1.5">
            <Link href="/video-library">
              <Library className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Video Library</span>
            </Link>
          </Button>
        }
      >
        <div className="space-y-6">
          {/* Transparent Beta Notice */}
          <div className="flex items-center gap-3 rounded-xl border border-border bg-card/80 px-4 py-3 text-xs text-muted-foreground">
            <Info className="h-4 w-4 shrink-0 text-primary" />
            <p>
              <span className="font-medium text-foreground">Sample Preview Data:</span> Live telemetry
              and real-time booking metrics are tracked in issue{" "}
              <span className="font-mono text-foreground">#12</span>. Launch live streams from your{" "}
              <Link href="/video-library" className="font-medium text-primary hover:underline">
                Video Library
              </Link>
              .
            </p>
          </div>

          {/* KPI Grid */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: "Total Sessions", value: stats.totalBookings, sub: "Historical preview", icon: Calendar },
              { label: "Upcoming Streams", value: stats.upcomingStreams, sub: "Scheduled queue", icon: Clock },
              { label: "Total Viewers", value: stats.totalViewers.toLocaleString(), sub: "Sample reach", icon: Users },
              { label: "Revenue", value: `$${stats.totalRevenue.toLocaleString()}`, sub: "Sample estimate", icon: TrendingUp },
            ].map((item) => {
              const Icon = item.icon
              return (
                <div key={item.label} className="rounded-xl border border-border bg-card p-5">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                      {item.label}
                    </span>
                    <Icon className="h-4 w-4 text-muted-foreground" />
                  </div>
                  {isLoading ? (
                    <Skeleton className="mt-3 h-7 w-20" />
                  ) : (
                    <div className="mt-2.5 font-mono text-2xl font-semibold tabular-nums text-foreground">
                      {item.value}
                    </div>
                  )}
                  <p className="mt-1 text-xs text-muted-foreground">{item.sub}</p>
                </div>
              )
            })}
          </div>

          {/* Quick Actions */}
          <Card className="border-border bg-card">
            <CardHeader>
              <CardTitle className="text-base">Quick Actions</CardTitle>
              <CardDescription>Jump directly to core LiveIt broadcast workflows.</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3">
              <Button asChild size="sm">
                <Link href="/video-library">
                  <Library className="mr-2 h-4 w-4" />
                  Go to Video Library
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="bg-transparent">
                <Link href="/profile">
                  <KeyRound className="mr-2 h-4 w-4" />
                  Configure Stream Key
                </Link>
              </Button>
              <Button asChild variant="outline" size="sm" className="bg-transparent">
                <Link href="/schedule">
                  <Calendar className="mr-2 h-4 w-4" />
                  Open Schedule
                </Link>
              </Button>
            </CardContent>
          </Card>

          {/* Activity History */}
          <Card className="border-border bg-card">
            <CardHeader className="flex flex-row items-center justify-between gap-4">
              <div>
                <CardTitle className="text-base">Broadcast History</CardTitle>
                <CardDescription>Recent and upcoming streaming sessions.</CardDescription>
              </div>
              <Badge variant="outline" className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Preview
              </Badge>
            </CardHeader>
            <CardContent>
              {isLoading ? (
                <div className="space-y-3">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <Skeleton key={i} className="h-16 w-full rounded-lg" />
                  ))}
                </div>
              ) : (
                <Tabs defaultValue="all" className="w-full space-y-4">
                  <TabsList className="grid w-full grid-cols-4 bg-background border border-border">
                    <TabsTrigger value="all">All</TabsTrigger>
                    <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
                    <TabsTrigger value="completed">Completed</TabsTrigger>
                    <TabsTrigger value="cancelled">Cancelled</TabsTrigger>
                  </TabsList>

                  <TabsContent value="all" className="space-y-3">
                    {renderBookingRows(bookings)}
                  </TabsContent>
                  <TabsContent value="upcoming" className="space-y-3">
                    {renderBookingRows(bookings.filter((b) => b.status === "upcoming"))}
                  </TabsContent>
                  <TabsContent value="completed" className="space-y-3">
                    {renderBookingRows(bookings.filter((b) => b.status === "completed"))}
                  </TabsContent>
                  <TabsContent value="cancelled" className="space-y-3">
                    {renderBookingRows(bookings.filter((b) => b.status === "cancelled"))}
                  </TabsContent>
                </Tabs>
              )}
            </CardContent>
          </Card>
        </div>
      </AppShell>
    </AuthGuard>
  )
}
