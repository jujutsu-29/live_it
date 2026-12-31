"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { addDays, format, isSameDay, startOfDay } from "date-fns"
import {
  CalendarClock,
  Check,
  Clock,
  Film,
  Globe,
  Library,
  Loader2,
  Radio,
  Repeat,
  Trash2,
  Upload,
} from "lucide-react"
import { AppShell } from "@/components/app-shell"
import { AuthGuard } from "@/components/auth-guard"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useToast } from "@/hooks/use-toast"
import { fetchVideos } from "@/lib/actions/videos"
import { cn } from "@/lib/utils"

interface TimeSlot {
  time: string
  label: string
  period: "Morning" | "Afternoon" | "Evening"
}

interface CreatorVideo {
  id: string
  title: string
  status: string
  duration: number | null
  size: string | null
}

interface ScheduledBroadcast {
  jobId: number
  videoId: string
  status: string
  scheduledStartAt: string
  scheduledEndAt: string | null
  durationMinutes: number | null
  video: {
    id: string
    title: string
    description: string | null
    thumbnail: string | null
    status: string
  }
}

const TIME_SLOTS: TimeSlot[] = [
  { time: "08:00", label: "8:00 AM", period: "Morning" },
  { time: "09:00", label: "9:00 AM", period: "Morning" },
  { time: "10:00", label: "10:00 AM", period: "Morning" },
  { time: "11:00", label: "11:00 AM", period: "Morning" },
  { time: "12:00", label: "12:00 PM", period: "Afternoon" },
  { time: "13:00", label: "1:00 PM", period: "Afternoon" },
  { time: "14:00", label: "2:00 PM", period: "Afternoon" },
  { time: "15:00", label: "3:00 PM", period: "Afternoon" },
  { time: "16:00", label: "4:00 PM", period: "Afternoon" },
  { time: "17:00", label: "5:00 PM", period: "Evening" },
  { time: "18:00", label: "6:00 PM", period: "Evening" },
  { time: "19:00", label: "7:00 PM", period: "Evening" },
  { time: "20:00", label: "8:00 PM", period: "Evening" },
  { time: "21:00", label: "9:00 PM", period: "Evening" },
]

const DURATIONS = [
  { value: 15, label: "15 min" },
  { value: 30, label: "30 min" },
  { value: 60, label: "1 hour" },
  { value: 120, label: "2 hours" },
  { value: 240, label: "4 hours" },
  { value: 1440, label: "24/7 Loop" },
]

const PERIODS: Array<TimeSlot["period"]> = ["Morning", "Afternoon", "Evening"]

function combineLocalDateAndTime(date: Date, timeHHMM: string): Date | null {
  const parts = timeHHMM.split(":")
  if (parts.length !== 2) return null
  const hours = Number(parts[0])
  const minutes = Number(parts[1])
  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes) ||
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59
  ) {
    return null
  }
  const combined = new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    hours,
    minutes,
    0,
    0,
  )
  return Number.isNaN(combined.getTime()) ? null : combined
}

function formatDurationLabel(minutes: number | null): string {
  if (!minutes) return "Scheduled"
  if (minutes === 1440) return "24/7 Loop"
  if (minutes < 60) return `${minutes} min`
  const hrs = minutes / 60
  return Number.isInteger(hrs) ? `${hrs} ${hrs === 1 ? "hour" : "hours"}` : `${minutes} min`
}

export default function SchedulePage() {
  const { data: session } = useSession()
  const userId = session?.user?.id

  const today = useMemo(() => startOfDay(new Date()), [])
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(() => addDays(startOfDay(new Date()), 1))
  const [selectedTime, setSelectedTime] = useState<string>("14:00")
  const [duration, setDuration] = useState<number>(60)
  const [timezone, setTimezone] = useState<string>("UTC")

  const [videos, setVideos] = useState<CreatorVideo[]>([])
  const [selectedVideoId, setSelectedVideoId] = useState<string>("")
  const [isLoadingVideos, setIsLoadingVideos] = useState<boolean>(true)

  const [schedules, setSchedules] = useState<ScheduledBroadcast[]>([])
  const [isLoadingSchedules, setIsLoadingSchedules] = useState<boolean>(true)
  const [cancellingJobId, setCancellingJobId] = useState<number | null>(null)

  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const { toast } = useToast()

  useEffect(() => {
    try {
      setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")
    } catch {
      setTimezone("UTC")
    }
  }, [])

  const loadSchedules = useCallback(async () => {
    setIsLoadingSchedules(true)
    try {
      const response = await fetch("/api/schedule", { cache: "no-store" })
      if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        throw new Error(err.error || "Failed to load scheduled broadcasts.")
      }
      const data = (await response.json()) as { schedules?: ScheduledBroadcast[] }
      setSchedules(data.schedules ?? [])
    } catch (error) {
      toast({
        title: "Could not load schedules",
        description:
          error instanceof Error ? error.message : "Failed to load scheduled broadcasts.",
        variant: "destructive",
      })
    } finally {
      setIsLoadingSchedules(false)
    }
  }, [toast])

  useEffect(() => {
    if (!userId) return
    let active = true

    const loadData = async () => {
      setIsLoadingVideos(true)
      try {
        const fetched = await fetchVideos(userId)
        if (!active) return
        const available = fetched
          .filter((v) => v.status !== "deleted")
          .map((v) => ({
            id: v.id,
            title: v.title,
            status: v.status,
            duration: v.duration,
            size: v.size,
          }))
        setVideos(available)
        setSelectedVideoId((prev) => {
          if (prev && available.some((v) => v.id === prev)) return prev
          return available[0]?.id ?? ""
        })
      } catch (error) {
        if (!active) return
        toast({
          title: "Could not load videos",
          description:
            error instanceof Error ? error.message : "Failed to load your video library.",
          variant: "destructive",
        })
      } finally {
        if (active) setIsLoadingVideos(false)
      }
    }

    void loadData()
    void loadSchedules()

    return () => {
      active = false
    }
  }, [userId, loadSchedules, toast])

  const selectedSlot = TIME_SLOTS.find((s) => s.time === selectedTime)
  const selectedDuration = DURATIONS.find((d) => d.value === duration)
  const selectedVideo = videos.find((v) => v.id === selectedVideoId)
  const scheduledVideoIds = useMemo(
    () => new Set(schedules.map((s) => s.videoId)),
    [schedules],
  )

  const combinedStartDate = useMemo(() => {
    if (!selectedDate || !selectedTime) return null
    return combineLocalDateAndTime(selectedDate, selectedTime)
  }, [selectedDate, selectedTime])

  const isStartInFuture = useMemo(() => {
    if (!combinedStartDate) return false
    return combinedStartDate.getTime() > Date.now() + 60_000
  }, [combinedStartDate])

  const isSlotUnavailable = useCallback(
    (slotTime: string) => {
      if (!selectedDate) return true
      const slotStart = combineLocalDateAndTime(selectedDate, slotTime)
      if (!slotStart) return true
      if (slotStart.getTime() <= Date.now() + 60_000) return true

      const slotEnd = new Date(slotStart.getTime() + duration * 60_000)
      return schedules.some((s) => {
        const existingStart = new Date(s.scheduledStartAt)
        const existingEnd = s.scheduledEndAt
          ? new Date(s.scheduledEndAt)
          : new Date(existingStart.getTime() + 60 * 60_000)
        return slotStart < existingEnd && slotEnd > existingStart
      })
    },
    [selectedDate, duration, schedules],
  )

  const quickDates = [
    { label: "Today", date: today },
    { label: "Tomorrow", date: addDays(today, 1) },
    { label: "+3 Days", date: addDays(today, 3) },
  ]

  const canConfigure =
    Boolean(selectedVideoId) &&
    Boolean(combinedStartDate) &&
    isStartInFuture &&
    !scheduledVideoIds.has(selectedVideoId)

  const handleScheduleSubmit = async () => {
    if (!selectedVideoId || !combinedStartDate) {
      toast({
        title: "Missing details",
        description: "Please select a video, date, and start time.",
        variant: "destructive",
      })
      return
    }

    if (combinedStartDate.getTime() <= Date.now() + 60_000) {
      toast({
        title: "Invalid start time",
        description: "Scheduled start time must be at least 1 minute in the future.",
        variant: "destructive",
      })
      return
    }

    setIsSubmitting(true)
    try {
      const response = await fetch("/api/schedule", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoId: selectedVideoId,
          scheduledStartAt: combinedStartDate.toISOString(),
          durationMinutes: duration,
        }),
      })

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error || "Failed to schedule broadcast.")
      }

      toast({
        title: "Broadcast scheduled",
        description: `"${selectedVideo?.title ?? "Your video"}" is scheduled for ${format(combinedStartDate, "PPP 'at' p")}.`,
      })
      setIsDialogOpen(false)
      await loadSchedules()
    } catch (error) {
      toast({
        title: "Could not schedule broadcast",
        description:
          error instanceof Error ? error.message : "Failed to schedule broadcast.",
        variant: "destructive",
      })
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleCancelSchedule = async (schedule: ScheduledBroadcast) => {
    setCancellingJobId(schedule.jobId)
    try {
      const response = await fetch("/api/schedule", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: schedule.jobId }),
      })

      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        throw new Error(data.error || "Failed to cancel scheduled broadcast.")
      }

      toast({
        title: "Schedule cancelled",
        description: `Cancelled scheduled broadcast for "${schedule.video.title}".`,
      })
      await loadSchedules()
    } catch (error) {
      toast({
        title: "Could not cancel schedule",
        description:
          error instanceof Error ? error.message : "Failed to cancel scheduled broadcast.",
        variant: "destructive",
      })
    } finally {
      setCancellingJobId(null)
    }
  }

  return (
    <AuthGuard>
      <AppShell
        title="Schedule"
        description="Plan upcoming YouTube broadcasts and timed 24/7 loop windows."
        headerActions={
          <Button asChild size="sm" variant="outline" className="h-8 gap-1.5 bg-transparent">
            <Link href="/video-library">
              <Library className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Video Library</span>
            </Link>
          </Button>
        }
      >
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[360px_1fr]">
            {/* Left Column: Date & Timezone */}
            <Card className="border-border bg-card h-fit">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">Select Date</CardTitle>
                    <CardDescription className="mt-0.5 text-xs">
                      Choose when your broadcast should start.
                    </CardDescription>
                  </div>
                  <Badge
                    variant="outline"
                    className="gap-1 font-mono text-[10px] text-muted-foreground"
                  >
                    <Globe className="h-3 w-3" />
                    {timezone}
                  </Badge>
                </div>

                {/* Quick Date Presets */}
                <div className="flex items-center gap-1.5 pt-2">
                  {quickDates.map((preset) => {
                    const active = selectedDate ? isSameDay(selectedDate, preset.date) : false
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setSelectedDate(preset.date)}
                        className={cn(
                          "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                          active
                            ? "border-primary/50 bg-primary/15 text-primary"
                            : "border-border bg-background/60 text-muted-foreground hover:bg-secondary hover:text-foreground",
                        )}
                      >
                        {preset.label}
                      </button>
                    )
                  })}
                </div>
              </CardHeader>

              <CardContent className="pt-0">
                <div className="rounded-xl border border-border bg-background/60">
                  <Calendar
                    mode="single"
                    selected={selectedDate}
                    onSelect={setSelectedDate}
                    disabled={(date) => startOfDay(date) < today}
                  />
                </div>
              </CardContent>
            </Card>

            {/* Right Column: Video, Time Slots & Duration */}
            <div className="space-y-6">
              <Card className="border-border bg-card">
                <CardHeader className="pb-4">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle className="text-base">Broadcast Video, Time & Duration</CardTitle>
                      <CardDescription className="mt-0.5 text-xs">
                        {selectedDate
                          ? `Configure your timed broadcast for ${format(selectedDate, "EEEE, MMMM d, yyyy")}`
                          : "Select a date on the calendar to pick a start time."}
                      </CardDescription>
                    </div>
                    {combinedStartDate && (
                      <Badge
                        variant="outline"
                        className="w-fit border-primary/40 bg-primary/10 font-mono text-[11px] text-primary"
                      >
                        {format(combinedStartDate, "MMM d · p")}
                      </Badge>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-6">
                  {/* Select Video Dropdown */}
                  <div className="space-y-2">
                    <Label htmlFor="schedule-video" className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                      Select Video
                    </Label>
                    {isLoadingVideos ? (
                      <div className="flex h-10 items-center gap-2 rounded-md border border-border bg-background/60 px-3 text-xs text-muted-foreground">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        Loading your uploaded videos…
                      </div>
                    ) : videos.length === 0 ? (
                      <div className="flex flex-col gap-3 rounded-xl border border-dashed border-border bg-background/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-start gap-3">
                          <Film className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                          <div className="space-y-0.5">
                            <p className="text-xs font-medium text-foreground">
                              No uploaded videos found
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Upload a video in your Video Library before scheduling a broadcast.
                            </p>
                          </div>
                        </div>
                        <Button asChild size="sm" variant="outline" className="shrink-0 bg-transparent">
                          <Link href="/video-library">
                            <Upload className="mr-1.5 h-3.5 w-3.5" />
                            Go to Video Library
                          </Link>
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Select value={selectedVideoId} onValueChange={setSelectedVideoId}>
                          <SelectTrigger id="schedule-video" className="w-full bg-background/60">
                            <SelectValue placeholder="Choose a video from your library" />
                          </SelectTrigger>
                          <SelectContent>
                            {videos.map((video) => {
                              const alreadyScheduled = scheduledVideoIds.has(video.id)
                              return (
                                <SelectItem
                                  key={video.id}
                                  value={video.id}
                                  disabled={alreadyScheduled}
                                >
                                  <span className="truncate">
                                    {video.title}
                                    {alreadyScheduled ? " (Already scheduled)" : ""}
                                  </span>
                                </SelectItem>
                              )
                            })}
                          </SelectContent>
                        </Select>
                        {selectedVideoId && scheduledVideoIds.has(selectedVideoId) && (
                          <p className="text-[11px] text-amber-400">
                            This video already has a pending schedule. Cancel it below or pick another video.
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {selectedDate ? (
                    <>
                      {/* Grouped Time Slots */}
                      <div className="space-y-4 border-t border-border pt-5">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <p className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                            Start Time ({timezone})
                          </p>
                          <div className="flex items-center gap-2">
                            <Label htmlFor="custom-time" className="text-[11px] text-muted-foreground">
                              Custom time:
                            </Label>
                            <Input
                              id="custom-time"
                              type="time"
                              value={selectedTime}
                              onChange={(e) => setSelectedTime(e.target.value)}
                              className="h-8 w-32 bg-background/60 font-mono text-xs"
                            />
                          </div>
                        </div>

                        {PERIODS.map((period) => {
                          const slots = TIME_SLOTS.filter((s) => s.period === period)
                          return (
                            <div key={period} className="space-y-2">
                              <p className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                                {period}
                              </p>
                              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                                {slots.map((slot) => {
                                  const isSelected = selectedTime === slot.time
                                  const unavailable = isSlotUnavailable(slot.time)
                                  return (
                                    <button
                                      key={slot.time}
                                      type="button"
                                      disabled={unavailable}
                                      onClick={() => setSelectedTime(slot.time)}
                                      className={cn(
                                        "flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors",
                                        unavailable
                                          ? "cursor-not-allowed border-border/50 bg-secondary/30 text-muted-foreground/40 line-through"
                                          : isSelected
                                            ? "border-primary bg-primary/15 text-foreground shadow-[0_0_0_1px_rgba(244,63,94,0.25)]"
                                            : "border-border bg-background/60 text-foreground hover:border-primary/40 hover:bg-secondary/60",
                                      )}
                                    >
                                      <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                                        <Clock className="h-3 w-3 text-muted-foreground" />
                                        {slot.label}
                                      </span>
                                      {isSelected && !unavailable && (
                                        <Check className="h-3.5 w-3.5 text-primary" />
                                      )}
                                    </button>
                                  )
                                })}
                              </div>
                            </div>
                          )
                        })}
                      </div>

                      {/* Duration Selector */}
                      <div className="space-y-2.5 border-t border-border pt-5">
                        <p className="font-mono text-[10px] font-medium uppercase tracking-widest text-muted-foreground">
                          Broadcast Duration
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {DURATIONS.map((d) => {
                            const active = duration === d.value
                            return (
                              <button
                                key={d.value}
                                type="button"
                                onClick={() => setDuration(d.value)}
                                className={cn(
                                  "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors",
                                  active
                                    ? "border-primary bg-primary/15 text-primary"
                                    : "border-border bg-background/60 text-muted-foreground hover:bg-secondary hover:text-foreground",
                                )}
                              >
                                {d.value === 1440 && <Repeat className="h-3 w-3" />}
                                {d.label}
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      {/* Summary Bar */}
                      <div className="flex flex-col gap-3 rounded-xl border border-border bg-background/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                        <div className="space-y-0.5">
                          <p className="text-xs font-medium text-foreground">
                            {combinedStartDate
                              ? format(combinedStartDate, "EEE, MMM d, yyyy 'at' p")
                              : `${format(selectedDate, "EEE, MMM d, yyyy")} at ${selectedSlot?.label ?? selectedTime}`}
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            {selectedVideo ? `Video: ${selectedVideo.title} · ` : ""}
                            Duration: {selectedDuration?.label} · Timezone: {timezone}
                          </p>
                          {combinedStartDate && !isStartInFuture && (
                            <p className="text-[11px] text-destructive">
                              Pick a start time at least 1 minute in the future.
                            </p>
                          )}
                        </div>
                        <Button
                          size="sm"
                          onClick={() => setIsDialogOpen(true)}
                          disabled={!canConfigure}
                          className="shrink-0"
                        >
                          <CalendarClock className="mr-1.5 h-3.5 w-3.5" />
                          Schedule Broadcast
                        </Button>
                      </div>
                    </>
                  ) : (
                    <div className="rounded-xl border border-dashed border-border py-14 text-center">
                      <CalendarClock className="mx-auto mb-3 h-8 w-8 text-muted-foreground/50" />
                      <p className="text-sm font-medium text-foreground">No date selected</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Pick a date on the calendar to view available broadcast times.
                      </p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          {/* Upcoming Scheduled Broadcasts */}
          <Card className="border-border bg-card">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Upcoming Scheduled Broadcasts</CardTitle>
                  <CardDescription className="mt-0.5 text-xs">
                    Pending timed broadcasts queued for automated YouTube RTMP streaming.
                  </CardDescription>
                </div>
                <Badge variant="outline" className="font-mono text-[11px]">
                  {schedules.length} pending
                </Badge>
              </div>
            </CardHeader>
            <CardContent>
              {isLoadingSchedules ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading upcoming broadcasts…
                </div>
              ) : schedules.length === 0 ? (
                <div className="rounded-xl border border-dashed border-border py-10 text-center">
                  <Radio className="mx-auto mb-2.5 h-7 w-7 text-muted-foreground/50" />
                  <p className="text-sm font-medium text-foreground">No upcoming broadcasts</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Select a video, date, and time above to schedule your next automated stream.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {schedules.map((schedule) => {
                    const startDate = new Date(schedule.scheduledStartAt)
                    const endDate = schedule.scheduledEndAt
                      ? new Date(schedule.scheduledEndAt)
                      : null
                    const isCancelling = cancellingJobId === schedule.jobId

                    return (
                      <div
                        key={schedule.jobId}
                        className="flex flex-col gap-3 rounded-xl border border-border bg-background/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-medium text-foreground">
                              {schedule.video.title}
                            </p>
                            <Badge
                              variant="outline"
                              className="border-primary/40 bg-primary/10 font-mono text-[10px] uppercase text-primary"
                            >
                              {schedule.status}
                            </Badge>
                            <Badge
                              variant="outline"
                              className="font-mono text-[10px] text-muted-foreground"
                            >
                              {formatDurationLabel(schedule.durationMinutes)}
                            </Badge>
                          </div>
                          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs text-muted-foreground">
                            <span>Starts: {format(startDate, "EEE, MMM d, yyyy 'at' p")}</span>
                            {endDate && <span>· Ends: {format(endDate, "p")}</span>}
                          </p>
                        </div>

                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isCancelling}
                          onClick={() => void handleCancelSchedule(schedule)}
                          className="shrink-0 border-destructive/40 bg-transparent text-destructive hover:bg-destructive/10 hover:text-destructive"
                        >
                          {isCancelling ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                          )}
                          {isCancelling ? "Cancelling…" : "Cancel"}
                        </Button>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Confirm Broadcast Dialog */}
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent className="sm:max-w-md border-border bg-card">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <Radio className="h-4 w-4 text-primary" />
                Confirm Scheduled Broadcast
              </DialogTitle>
              <DialogDescription className="text-xs">
                Review your broadcast details before queuing this timed stream.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-1">
              <div className="rounded-lg border border-border bg-background/60 p-3.5 space-y-2 text-xs">
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Video</span>
                  <span className="truncate font-medium text-foreground">
                    {selectedVideo?.title ?? "Selected video"}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Start</span>
                  <span className="font-mono text-foreground">
                    {combinedStartDate ? format(combinedStartDate, "MMM d, yyyy · p") : "—"}
                  </span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Duration</span>
                  <span className="font-mono text-foreground">{selectedDuration?.label}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Timezone</span>
                  <span className="font-mono text-foreground">{timezone}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-muted-foreground">Destination</span>
                  <span className="text-foreground">YouTube RTMP (Configured Stream Key)</span>
                </div>
              </div>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setIsDialogOpen(false)}
                disabled={isSubmitting}
                className="bg-transparent"
              >
                Back
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleScheduleSubmit()}
                disabled={isSubmitting || !canConfigure}
              >
                {isSubmitting ? "Scheduling…" : "Confirm Schedule"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </AppShell>
    </AuthGuard>
  )
}
