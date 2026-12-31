"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { addDays, format, isSameDay, startOfDay } from "date-fns"
import {
  CalendarClock,
  Check,
  Clock,
  Globe,
  Info,
  Library,
  Radio,
  Repeat,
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
import { Textarea } from "@/components/ui/textarea"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"

interface TimeSlot {
  time: string
  label: string
  period: "Morning" | "Afternoon" | "Evening"
  available: boolean
}

const TIME_SLOTS: TimeSlot[] = [
  { time: "08:00", label: "8:00 AM", period: "Morning", available: true },
  { time: "09:00", label: "9:00 AM", period: "Morning", available: true },
  { time: "10:00", label: "10:00 AM", period: "Morning", available: false },
  { time: "11:00", label: "11:00 AM", period: "Morning", available: true },
  { time: "12:00", label: "12:00 PM", period: "Afternoon", available: true },
  { time: "13:00", label: "1:00 PM", period: "Afternoon", available: false },
  { time: "14:00", label: "2:00 PM", period: "Afternoon", available: true },
  { time: "15:00", label: "3:00 PM", period: "Afternoon", available: true },
  { time: "16:00", label: "4:00 PM", period: "Afternoon", available: true },
  { time: "17:00", label: "5:00 PM", period: "Evening", available: false },
  { time: "18:00", label: "6:00 PM", period: "Evening", available: true },
  { time: "19:00", label: "7:00 PM", period: "Evening", available: true },
  { time: "20:00", label: "8:00 PM", period: "Evening", available: true },
  { time: "21:00", label: "9:00 PM", period: "Evening", available: true },
]

const DURATIONS = [
  { value: 30, label: "30 min" },
  { value: 60, label: "1 hour" },
  { value: 120, label: "2 hours" },
  { value: 240, label: "4 hours" },
  { value: 1440, label: "24/7 Loop" },
]

const PERIODS: Array<TimeSlot["period"]> = ["Morning", "Afternoon", "Evening"]

export default function SchedulePage() {
  const today = useMemo(() => startOfDay(new Date()), [])
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(today)
  const [selectedTime, setSelectedTime] = useState<string>("14:00")
  const [duration, setDuration] = useState<number>(60)
  const [timezone, setTimezone] = useState<string>("UTC")
  const [isDialogOpen, setIsDialogOpen] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const { toast } = useToast()

  useEffect(() => {
    try {
      setTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC")
    } catch {
      setTimezone("UTC")
    }
  }, [])

  const selectedSlot = TIME_SLOTS.find((s) => s.time === selectedTime)
  const selectedDuration = DURATIONS.find((d) => d.value === duration)

  const quickDates = [
    { label: "Today", date: today },
    { label: "Tomorrow", date: addDays(today, 1) },
    { label: "+3 Days", date: addDays(today, 3) },
  ]

  const handleScheduleSubmit = async () => {
    if (!title.trim() || !selectedDate || !selectedTime) {
      toast({
        title: "Missing details",
        description: "Please enter a broadcast title and pick a date and time.",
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
          title: title.trim(),
          description: description.trim(),
          date: selectedDate.toISOString(),
          time: selectedTime,
          duration,
          timezone,
        }),
      })

      if (!response.ok) {
        const err = await response.json().catch(() => ({}))
        throw new Error(err.error || "Timed cloud scheduling backend is not enabled yet (Issue #10).")
      }

      toast({
        title: "Stream scheduled",
        description: `"${title.trim()}" scheduled for ${format(selectedDate, "PPP")} at ${selectedSlot?.label ?? selectedTime}.`,
      })
      setIsDialogOpen(false)
      setTitle("")
      setDescription("")
    } catch (error) {
      toast({
        title: "Scheduling unavailable in beta",
        description:
          error instanceof Error
            ? error.message
            : "Timed execution is tracked in P0 issue #10. Start instant streams from your Video Library.",
        variant: "destructive",
      })
    } finally {
      setIsSubmitting(false)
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
              <span className="hidden sm:inline">Go Live Now</span>
            </Link>
          </Button>
        }
      >
        <div className="space-y-6">
          {/* Transparent P0 Beta Notice */}
          <div className="flex flex-col gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="space-y-0.5">
                <p className="text-xs font-semibold text-foreground">
                  Automated timed scheduling is in progress (P0 Issue #10)
                </p>
                <p className="text-xs text-muted-foreground">
                  The scheduler UI is ready to preview, while backend timed execution is being wired
                  to the worker queue. To broadcast right now, launch directly from your Video Library.
                </p>
              </div>
            </div>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="shrink-0 border-amber-500/40 bg-background/60 text-amber-300 hover:bg-amber-500/20 hover:text-amber-200"
            >
              <Link href="/video-library">Open Video Library</Link>
            </Button>
          </div>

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

            {/* Right Column: Time Slots & Duration */}
            <div className="space-y-6">
              <Card className="border-border bg-card">
                <CardHeader className="pb-4">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <CardTitle className="text-base">Broadcast Time & Duration</CardTitle>
                      <CardDescription className="mt-0.5 text-xs">
                        {selectedDate
                          ? `Available start times for ${format(selectedDate, "EEEE, MMMM d, yyyy")}`
                          : "Select a date on the calendar to pick a start time."}
                      </CardDescription>
                    </div>
                    {selectedDate && selectedSlot && (
                      <Badge
                        variant="outline"
                        className="w-fit border-primary/40 bg-primary/10 font-mono text-[11px] text-primary"
                      >
                        {format(selectedDate, "MMM d")} · {selectedSlot.label}
                      </Badge>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-6">
                  {selectedDate ? (
                    <>
                      {/* Grouped Time Slots */}
                      <div className="space-y-4">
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
                                  return (
                                    <button
                                      key={slot.time}
                                      type="button"
                                      disabled={!slot.available}
                                      onClick={() => setSelectedTime(slot.time)}
                                      className={cn(
                                        "flex items-center justify-between rounded-lg border px-3 py-2.5 text-xs font-medium transition-colors",
                                        !slot.available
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
                                      {isSelected && <Check className="h-3.5 w-3.5 text-primary" />}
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
                            {format(selectedDate, "EEE, MMM d, yyyy")} at{" "}
                            <span className="font-mono">{selectedSlot?.label ?? selectedTime}</span>
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            Duration: {selectedDuration?.label} · Timezone: {timezone}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          onClick={() => setIsDialogOpen(true)}
                          disabled={!selectedSlot?.available}
                          className="shrink-0"
                        >
                          <CalendarClock className="mr-1.5 h-3.5 w-3.5" />
                          Configure Broadcast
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
        </div>

        {/* Configure Broadcast Dialog */}
        <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
          <DialogContent className="sm:max-w-md border-border bg-card">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-base">
                <Radio className="h-4 w-4 text-primary" />
                Schedule Cloud Broadcast
              </DialogTitle>
              <DialogDescription className="text-xs">
                {selectedDate && format(selectedDate, "EEEE, MMMM d, yyyy")} at{" "}
                {selectedSlot?.label ?? selectedTime} ({timezone})
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-1">
              <div className="space-y-2">
                <Label htmlFor="schedule-title" className="text-xs font-medium">
                  Stream Title *
                </Label>
                <Input
                  id="schedule-title"
                  placeholder="e.g. Late Night Lo-Fi Study Session"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="bg-background"
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="schedule-desc" className="text-xs font-medium">
                  Description (optional)
                </Label>
                <Textarea
                  id="schedule-desc"
                  placeholder="Notes or YouTube broadcast description…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  className="bg-background"
                />
              </div>

              <div className="rounded-lg border border-border bg-background/60 p-3 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Start</span>
                  <span className="font-mono text-foreground">
                    {selectedDate && format(selectedDate, "MMM d, yyyy")} ·{" "}
                    {selectedSlot?.label ?? selectedTime}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Duration</span>
                  <span className="font-mono text-foreground">{selectedDuration?.label}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Destination</span>
                  <span className="text-foreground">YouTube RTMP (Default)</span>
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
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void handleScheduleSubmit()}
                disabled={isSubmitting || !title.trim()}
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
