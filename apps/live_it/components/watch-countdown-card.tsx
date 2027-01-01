"use client"

import { useEffect, useState, type FormEvent } from "react"
import Link from "next/link"
import { BellRing, CalendarPlus, Check, Copy, ExternalLink, Radio } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"

export interface WatchCountdownCardProps {
  slug: string
  title: string
  description: string
  scheduledAt: string
  durationMinutes: number
  streamUrl: string | null
  initialReminderCount: number
  showBranding: boolean
}

interface TimeRemaining {
  isLive: boolean
  days: number
  hours: number
  minutes: number
  seconds: number
}

function computeTimeRemaining(targetIso: string, nowMs: number): TimeRemaining {
  const targetMs = Date.parse(targetIso)
  const diff = Math.max(0, targetMs - nowMs)
  if (diff <= 0) {
    return { isLive: true, days: 0, hours: 0, minutes: 0, seconds: 0 }
  }
  const totalSeconds = Math.floor(diff / 1000)
  return {
    isLive: false,
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  }
}

function padUnit(value: number): string {
  return String(value).padStart(2, "0")
}

export function WatchCountdownCard({
  slug,
  title,
  description,
  scheduledAt,
  durationMinutes,
  streamUrl,
  initialReminderCount,
  showBranding,
}: WatchCountdownCardProps) {
  const [remaining, setRemaining] = useState<TimeRemaining>(() =>
    computeTimeRemaining(scheduledAt, Date.now()),
  )
  const [email, setEmail] = useState("")
  const [reminderCount, setReminderCount] = useState(initialReminderCount)
  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  )
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const tick = () => setRemaining(computeTimeRemaining(scheduledAt, Date.now()))
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [scheduledAt])

  const formattedStart = (() => {
    try {
      return new Intl.DateTimeFormat(undefined, {
        dateStyle: "full",
        timeStyle: "short",
      }).format(new Date(scheduledAt))
    } catch {
      return scheduledAt
    }
  })()

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  async function handleReminderSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFeedback(null)

    const trimmed = email.trim()
    if (!trimmed) {
      setFeedback({ kind: "error", text: "Please enter your email address." })
      return
    }

    setSubmitting(true)
    try {
      const res = await fetch(`/api/share-pages/${encodeURIComponent(slug)}/reminders`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: trimmed }),
      })
      const payload = (await res.json().catch(() => ({}))) as {
        error?: string
        message?: string
        reminderCount?: number
        alreadyRegistered?: boolean
        emailDelivery?: { sent?: boolean; provider?: string; reason?: string }
      }

      if (!res.ok) {
        setFeedback({
          kind: "error",
          text: payload.error ?? "Unable to save your reminder right now.",
        })
        return
      }

      if (typeof payload.reminderCount === "number") {
        setReminderCount(payload.reminderCount)
      }
      setEmail("")
      const confirmationText =
        payload.emailDelivery?.sent === true
          ? "Reminder saved & confirmation email sent!"
          : payload.alreadyRegistered
            ? payload.message ?? "You are already on the reminder list for this stream."
            : "Reminder saved! Add to Calendar above so you don't miss it."
      setFeedback({
        kind: "success",
        text: confirmationText,
      })
    } catch {
      setFeedback({
        kind: "error",
        text: "Network error while saving your reminder. Please try again.",
      })
    } finally {
      setSubmitting(false)
    }
  }

  const units = [
    { label: "Days", value: padUnit(remaining.days) },
    { label: "Hours", value: padUnit(remaining.hours) },
    { label: "Minutes", value: padUnit(remaining.minutes) },
    { label: "Seconds", value: padUnit(remaining.seconds) },
  ]

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <Card className="overflow-hidden border-border/70 bg-card shadow-lg">
        <CardHeader className="space-y-4 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge
              variant={remaining.isLive ? "default" : "secondary"}
              className="gap-1.5 font-medium"
            >
              <Radio className={remaining.isLive ? "h-3.5 w-3.5 animate-pulse" : "h-3.5 w-3.5"} />
              {remaining.isLive ? "Live Now" : "Upcoming Broadcast"}
            </Badge>
            <Button variant="outline" size="sm" onClick={handleCopyLink} className="gap-1.5">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Share Link"}
            </Button>
          </div>
          <div className="space-y-2">
            <CardTitle className="text-2xl font-semibold tracking-tight sm:text-3xl">
              {title}
            </CardTitle>
            {description ? (
              <CardDescription className="text-sm leading-relaxed sm:text-base">
                {description}
              </CardDescription>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground sm:text-sm">
            {formattedStart} &middot; {durationMinutes} min
          </p>
        </CardHeader>

        <CardContent className="space-y-6">
          {remaining.isLive ? (
            <div className="rounded-lg border border-primary/30 bg-primary/5 p-6 text-center">
              <p className="text-sm font-medium text-primary">This broadcast is live now.</p>
              {streamUrl ? (
                <Button asChild className="mt-4 gap-2">
                  <a href={streamUrl} target="_blank" rel="noopener noreferrer">
                    Watch Stream
                    <ExternalLink className="h-4 w-4" />
                  </a>
                </Button>
              ) : null}
            </div>
          ) : (
            <div
              className="grid grid-cols-4 gap-2 sm:gap-3"
              aria-label="Countdown to broadcast start"
            >
              {units.map((unit) => (
                <div
                  key={unit.label}
                  className="flex flex-col items-center justify-center rounded-lg border bg-muted/40 px-2 py-4 sm:py-5"
                >
                  <span className="font-mono text-2xl font-semibold tabular-nums sm:text-4xl">
                    {unit.value}
                  </span>
                  <span className="mt-1 text-[11px] uppercase tracking-wider text-muted-foreground">
                    {unit.label}
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row">
            <Button asChild variant="outline" className="gap-2 sm:w-auto">
              <a href={`/api/share-pages/${encodeURIComponent(slug)}/ics`} download={`${slug}.ics`}>
                <CalendarPlus className="h-4 w-4" />
                Add to Calendar (.ics)
              </a>
            </Button>
            {streamUrl && !remaining.isLive ? (
              <Button asChild variant="ghost" className="gap-2 sm:w-auto">
                <a href={streamUrl} target="_blank" rel="noopener noreferrer">
                  Stream Link
                  <ExternalLink className="h-4 w-4" />
                </a>
              </Button>
            ) : null}
          </div>

          <div className="rounded-lg border bg-background/60 p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-medium">
                <BellRing className="h-4 w-4 text-primary" />
                Get a reminder before we go live
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                {reminderCount} waiting
              </span>
            </div>

            <form onSubmit={handleReminderSubmit} className="flex flex-col gap-2 sm:flex-row">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                required
                aria-label="Email address for stream reminder"
              />
              <Button type="submit" disabled={submitting} className="shrink-0">
                {submitting ? "Saving..." : "Notify me"}
              </Button>
            </form>

            {feedback ? (
              <p
                className={
                  feedback.kind === "success"
                    ? "mt-2 text-xs text-emerald-600 dark:text-emerald-400"
                    : "mt-2 text-xs text-destructive"
                }
                role={feedback.kind === "error" ? "alert" : "status"}
              >
                {feedback.text}
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      {showBranding ? (
        <p className="text-center text-xs text-muted-foreground">
          Powered by{" "}
          <Link href="/" className="font-medium underline underline-offset-4 hover:text-foreground">
            PermaRelay
          </Link>
        </p>
      ) : null}
    </div>
  )
}
