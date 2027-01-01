"use client"

import { useCallback, useEffect, useState } from "react"
import {
  CalendarClock,
  Download,
  Lock,
  Mail,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserX,
  XCircle,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import type {
  CancellationNotice,
  PrivateWebinarDTO,
  WebinarRegistrationDTO,
} from "@/lib/webinars/types"

const COMMON_TIMEZONES = [
  "UTC",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Berlin",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
]

function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
}

export function WebinarManagerPanel() {
  const [webinars, setWebinars] = useState<PrivateWebinarDTO[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [registrations, setRegistrations] = useState<WebinarRegistrationDTO[]>([])
  const [storageReady, setStorageReady] = useState(true)
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{ kind: "ok" | "error"; message: string } | null>(null)
  const [cancellationNotice, setCancellationNotice] = useState<CancellationNotice | null>(null)

  // Create form state
  const [title, setTitle] = useState("")
  const [slug, setSlug] = useState("")
  const [description, setDescription] = useState("")
  const [scheduledAt, setScheduledAt] = useState("")
  const [durationMinutes, setDurationMinutes] = useState("60")
  const [timezone, setTimezone] = useState("UTC")
  const [remindersDefault, setRemindersDefault] = useState(true)
  const [retentionDays, setRetentionDays] = useState("90")
  const [privatePlaybackUrl, setPrivatePlaybackUrl] = useState("")
  const [submitting, setSubmitting] = useState(false)

  // Registration & cancel controls
  const [regEmail, setRegEmail] = useState("")
  const [regName, setRegName] = useState("")
  const [regReminders, setRegReminders] = useState(true)
  const [cancelReason, setCancelReason] = useState("")

  const selected = webinars.find((w) => w.id === selectedId) ?? webinars[0] ?? null

  const loadWebinars = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch("/api/webinars", { cache: "no-store" })
      const data = await res.json()
      if (!res.ok) {
        setFeedback({ kind: "error", message: data.error ?? "Failed to load private webinars." })
        return
      }
      setWebinars(data.webinars ?? [])
      setStorageReady(data.storageReady !== false)
      if (!selectedId && data.webinars?.length) {
        setSelectedId(data.webinars[0].id)
      }
    } catch {
      setFeedback({ kind: "error", message: "Unable to reach webinar service." })
    } finally {
      setLoading(false)
    }
  }, [selectedId])

  const loadRegistrations = useCallback(async (webinarId: string) => {
    try {
      const res = await fetch(`/api/webinars/${encodeURIComponent(webinarId)}/register`, {
        cache: "no-store",
      })
      const data = await res.json()
      if (res.ok) {
        setRegistrations(data.registrations ?? [])
      }
    } catch {
      setRegistrations([])
    }
  }, [])

  useEffect(() => {
    loadWebinars()
  }, [loadWebinars])

  useEffect(() => {
    if (selected?.id) {
      loadRegistrations(selected.id)
    } else {
      setRegistrations([])
    }
  }, [selected?.id, loadRegistrations])

  async function handleCreateWebinar(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setFeedback(null)
    setCancellationNotice(null)
    try {
      const res = await fetch("/api/webinars", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          slug: slug || slugify(title),
          description,
          scheduledAt: scheduledAt ? new Date(scheduledAt).toISOString() : new Date(Date.now() + 86400000).toISOString(),
          durationMinutes: Number(durationMinutes) || 60,
          timezone,
          remindersEnabledDefault: remindersDefault,
          retentionDays: Number(retentionDays) || 90,
          privatePlaybackUrl,
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setFeedback({ kind: "error", message: data.error ?? "Unable to create webinar." })
        return
      }
      setFeedback({ kind: "ok", message: `Created invite-only webinar "${data.webinar.title}".` })
      setTitle("")
      setSlug("")
      setDescription("")
      setPrivatePlaybackUrl("")
      setSelectedId(data.webinar.id)
      await loadWebinars()
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRegisterAttendee(e: React.FormEvent) {
    e.preventDefault()
    if (!selected) return
    setFeedback(null)
    const res = await fetch(`/api/webinars/${encodeURIComponent(selected.id)}/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: regEmail,
        name: regName,
        remindersEnabled: regReminders,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      setFeedback({ kind: "error", message: data.error ?? "Registration failed." })
      return
    }
    setFeedback({ kind: "ok", message: `Registered ${data.registration.email} (${data.timezone}).` })
    setRegEmail("")
    setRegName("")
    await Promise.all([loadRegistrations(selected.id), loadWebinars()])
  }

  async function handleRevoke(registrationId: string) {
    if (!selected) return
    setFeedback(null)
    const res = await fetch(`/api/webinars/${encodeURIComponent(selected.id)}/register`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ registrationId, action: "revoke" }),
    })
    const data = await res.json()
    if (!res.ok) {
      setFeedback({ kind: "error", message: data.error ?? "Unable to revoke attendee." })
      return
    }
    setFeedback({ kind: "ok", message: `Revoked access for ${data.registration.email}.` })
    await Promise.all([loadRegistrations(selected.id), loadWebinars()])
  }

  async function handleCancelWebinar() {
    if (!selected) return
    setFeedback(null)
    const res = await fetch("/api/webinars", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: selected.id,
        action: "cancel",
        reason: cancelReason || "Session canceled by organizer.",
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      setFeedback({ kind: "error", message: data.error ?? "Unable to cancel webinar." })
      return
    }
    setCancellationNotice(data.cancellationNotice ?? null)
    setFeedback({
      kind: "ok",
      message: `Webinar canceled. Cancellation notice prepared for ${data.cancellationNotice?.recipients?.length ?? 0} registrant(s).`,
    })
    setCancelReason("")
    await loadWebinars()
  }

  async function handlePurgeExpired() {
    if (!selected) return
    setFeedback(null)
    const res = await fetch(`/api/webinars/${encodeURIComponent(selected.id)}/attendance`, {
      method: "DELETE",
    })
    const data = await res.json()
    if (!res.ok) {
      setFeedback({ kind: "error", message: data.error ?? "Unable to purge expired records." })
      return
    }
    setFeedback({
      kind: "ok",
      message: `Purged ${data.deletedCount} expired attendance record(s) older than ${data.retentionDays} days.`,
    })
    await loadWebinars()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-medium text-zinc-100">Invite-Only Isolation Active</p>
            <p className="text-xs text-zinc-400">
              Private webinars block public RTMP/social destinations (YouTube, Twitch, Facebook) and bind each playback token to a single registrant session.
            </p>
          </div>
        </div>
        <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 text-emerald-300">
          visibility: invite_only
        </Badge>
      </div>

      {!storageReady && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Database migration pending: apply the <code className="font-mono">PrivateWebinar</code> schema migration before persisting webinars in this environment.
          </span>
        </div>
      )}

      {feedback && (
        <div
          className={
            feedback.kind === "ok"
              ? "rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-200"
              : "rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-sm text-rose-200"
          }
        >
          {feedback.message}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="border-zinc-800 bg-zinc-950/60 lg:col-span-5">
          <CardHeader>
            <CardTitle className="text-base text-zinc-100">Create Private Webinar</CardTitle>
            <CardDescription className="text-zinc-400">
              Configure IANA timezone, reminder defaults, and attendance retention window.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateWebinar} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="webinar-title">Title</Label>
                <Input
                  id="webinar-title"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value)
                    if (!slug) setSlug(slugify(e.target.value))
                  }}
                  placeholder="Q1 Partner Architecture Briefing"
                  required
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="webinar-slug">Slug</Label>
                  <Input
                    id="webinar-slug"
                    value={slug}
                    onChange={(e) => setSlug(slugify(e.target.value))}
                    placeholder="q1-partner-briefing"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="webinar-tz">IANA Timezone</Label>
                  <select
                    id="webinar-tz"
                    value={timezone}
                    onChange={(e) => setTimezone(e.target.value)}
                    className="h-9 w-full rounded-md border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100"
                  >
                    {COMMON_TIMEZONES.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="webinar-start">Start Date / Time</Label>
                  <Input
                    id="webinar-start"
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="webinar-duration">Minutes</Label>
                  <Input
                    id="webinar-duration"
                    type="number"
                    min={15}
                    max={1440}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="webinar-retention">Retention (Days)</Label>
                  <Input
                    id="webinar-retention"
                    type="number"
                    min={1}
                    max={3650}
                    value={retentionDays}
                    onChange={(e) => setRetentionDays(e.target.value)}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2">
                  <Label htmlFor="webinar-reminders" className="text-xs text-zinc-300">
                    Email Reminders
                  </Label>
                  <Switch
                    id="webinar-reminders"
                    checked={remindersDefault}
                    onCheckedChange={setRemindersDefault}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="webinar-playback">Private Playback URL (https:// only)</Label>
                <Input
                  id="webinar-playback"
                  value={privatePlaybackUrl}
                  onChange={(e) => setPrivatePlaybackUrl(e.target.value)}
                  placeholder="https://cdn.example.com/private/stream.m3u8"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="webinar-desc">Description</Label>
                <Textarea
                  id="webinar-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Invite-only session notes and agenda..."
                  rows={2}
                />
              </div>

              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? "Creating..." : "Create Invite-Only Webinar"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-7">
          <Card className="border-zinc-800 bg-zinc-950/60">
            <CardHeader>
              <CardTitle className="text-base text-zinc-100">Scheduled Private Webinars</CardTitle>
              <CardDescription className="text-zinc-400">
                Select a session to manage registrations, revocation, cancellations, CSV exports, and retention purge.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {loading ? (
                <p className="text-sm text-zinc-400">Loading private webinars...</p>
              ) : webinars.length === 0 ? (
                <p className="text-sm text-zinc-500">No private webinars yet.</p>
              ) : (
                webinars.map((item) => {
                  const isActive = selected?.id === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedId(item.id)}
                      className={`w-full rounded-lg border p-3 text-left transition ${
                        isActive
                          ? "border-emerald-500/60 bg-emerald-500/10"
                          : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-zinc-100">{item.title}</span>
                        <Badge
                          variant="outline"
                          className={
                            item.status === "canceled"
                              ? "border-rose-500/40 text-rose-300"
                              : "border-zinc-700 text-zinc-300"
                          }
                        >
                          {item.status}
                        </Badge>
                      </div>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-400">
                        <span className="inline-flex items-center gap-1">
                          <CalendarClock className="h-3.5 w-3.5" />
                          {item.formattedScheduledAt}
                        </span>
                        <span>Registered: {item.registrationCount}</span>
                        <span>Revoked: {item.revokedCount}</span>
                        <span>Attended: {item.attendanceCount}</span>
                        <span>Retention: {item.retentionDays}d</span>
                      </div>
                    </button>
                  )
                })
              )}
            </CardContent>
          </Card>

          {selected && (
            <Card className="border-zinc-800 bg-zinc-950/60">
              <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
                <div>
                  <CardTitle className="text-base text-zinc-100">{selected.title}</CardTitle>
                  <CardDescription className="text-zinc-400">
                    Timezone: {selected.timezone} • Data retention: {selected.retentionDays} days
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button asChild size="sm" variant="outline">
                    <a
                      href={`/api/webinars/${encodeURIComponent(selected.id)}/attendance?format=csv`}
                      download
                    >
                      <Download className="mr-1.5 h-3.5 w-3.5" />
                      Export CSV
                    </a>
                  </Button>
                  <Button size="sm" variant="outline" onClick={handlePurgeExpired}>
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                    Purge Expired
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-5">
                <form
                  onSubmit={handleRegisterAttendee}
                  className="grid gap-3 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3 sm:grid-cols-12"
                >
                  <div className="sm:col-span-5">
                    <Input
                      type="email"
                      placeholder="attendee@company.com"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      required
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      placeholder="Full name"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                    />
                  </div>
                  <div className="flex items-center gap-2 sm:col-span-2">
                    <Switch
                      id="reg-reminders"
                      checked={regReminders}
                      onCheckedChange={setRegReminders}
                    />
                    <Label htmlFor="reg-reminders" className="text-xs text-zinc-400">
                      <Mail className="h-3.5 w-3.5" />
                    </Label>
                  </div>
                  <div className="sm:col-span-2">
                    <Button type="submit" size="sm" className="w-full">
                      Invite
                    </Button>
                  </div>
                </form>

                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-400">
                    Registrations ({registrations.length})
                  </h4>
                  {registrations.length === 0 ? (
                    <p className="text-xs text-zinc-500">No attendees registered yet.</p>
                  ) : (
                    <div className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
                      {registrations.map((reg) => (
                        <div
                          key={reg.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm"
                        >
                          <div>
                            <p className="text-zinc-100">
                              {reg.name || reg.email}{" "}
                              <span className="text-xs text-zinc-500">({reg.email})</span>
                            </p>
                            <p className="text-xs text-zinc-500">
                              Reminders: {reg.remindersEnabled ? "On" : "Off"} • Status: {reg.status}
                            </p>
                          </div>
                          {reg.status === "registered" ? (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="text-rose-300 hover:bg-rose-500/10 hover:text-rose-200"
                              onClick={() => handleRevoke(reg.id)}
                            >
                              <UserX className="mr-1.5 h-3.5 w-3.5" />
                              Revoke
                            </Button>
                          ) : (
                            <Badge variant="outline" className="border-rose-500/40 text-rose-300">
                              <UserCheck className="mr-1 h-3 w-3" />
                              Revoked
                            </Badge>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {selected.status !== "canceled" && (
                  <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rose-500/20 bg-rose-500/5 p-3">
                    <Input
                      className="flex-1"
                      placeholder="Optional cancellation notice reason..."
                      value={cancelReason}
                      onChange={(e) => setCancelReason(e.target.value)}
                    />
                    <Button size="sm" variant="destructive" onClick={handleCancelWebinar}>
                      <XCircle className="mr-1.5 h-3.5 w-3.5" />
                      Cancel &amp; Prepare Notice
                    </Button>
                  </div>
                )}

                {cancellationNotice && cancellationNotice.webinarId === selected.id && (
                  <div className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 text-xs text-zinc-300">
                    <p className="font-semibold text-zinc-100">{cancellationNotice.subject}</p>
                    <pre className="mt-2 whitespace-pre-wrap font-sans text-zinc-400">
                      {cancellationNotice.bodyText}
                    </pre>
                    <p className="mt-2 text-zinc-500">
                      ICS method: {cancellationNotice.icsMethod} • Recipients:{" "}
                      {cancellationNotice.recipients.length}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  )
}
