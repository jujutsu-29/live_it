"use client"

import { useEffect, useState, type FormEvent } from "react"
import Link from "next/link"
import {
  BellRing,
  CalendarPlus,
  Check,
  Copy,
  ExternalLink,
  Eye,
  Lock,
  Sparkles,
} from "lucide-react"
import {
  formatStorageBytes,
  listPlans,
  type PlanEntitlements,
} from "@/lib/growth/plans"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Switch } from "@/components/ui/switch"
import { Badge } from "@/components/ui/badge"

interface SharePageItem {
  id: string
  slug: string
  title: string
  description: string
  scheduledAt: string
  durationMinutes: number
  isPublished: boolean
  hideBranding: boolean
  streamUrl: string | null
  viewCount: number
  reminderCount: number
  watchPath: string
  icsPath: string
}

function slugifyTitle(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
}

function defaultStartValue(): string {
  const date = new Date(Date.now() + 24 * 60 * 60 * 1000)
  date.setMinutes(0, 0, 0)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function GrowthToolkitPanel() {
  const plans = listPlans()
  const [currentPlan, setCurrentPlan] = useState<PlanEntitlements>(plans[0])
  const [pages, setPages] = useState<SharePageItem[]>([])
  const [loading, setLoading] = useState(true)
  const [storageReady, setStorageReady] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [title, setTitle] = useState("")
  const [slug, setSlug] = useState("")
  const [slugEdited, setSlugEdited] = useState(false)
  const [description, setDescription] = useState("")
  const [scheduledAt, setScheduledAt] = useState(defaultStartValue)
  const [durationMinutes, setDurationMinutes] = useState("60")
  const [streamUrl, setStreamUrl] = useState("")
  const [hideBranding, setHideBranding] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [formMessage, setFormMessage] = useState<{ kind: "success" | "error"; text: string } | null>(
    null,
  )
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null)

  async function loadSharePages() {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch("/api/share-pages", { cache: "no-store" })
      const payload = (await res.json().catch(() => ({}))) as {
        pages?: SharePageItem[]
        plan?: PlanEntitlements
        storageReady?: boolean
        error?: string
      }
      if (!res.ok) {
        setError(payload.error ?? "Unable to load your share pages.")
        return
      }
      setPages(payload.pages ?? [])
      if (payload.plan) setCurrentPlan(payload.plan)
      if (typeof payload.storageReady === "boolean") setStorageReady(payload.storageReady)
    } catch {
      setError("Network error while loading your growth toolkit.")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadSharePages()
  }, [])

  function handleTitleChange(nextTitle: string) {
    setTitle(nextTitle)
    if (!slugEdited) {
      setSlug(slugifyTitle(nextTitle))
    }
  }

  async function handleCopyWatchLink(watchPath: string, itemSlug: string) {
    try {
      const url = `${window.location.origin}${watchPath}`
      await navigator.clipboard.writeText(url)
      setCopiedSlug(itemSlug)
      window.setTimeout(() => setCopiedSlug(null), 2000)
    } catch {
      setCopiedSlug(null)
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormMessage(null)
    setSubmitting(true)

    try {
      const res = await fetch("/api/share-pages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          slug: slug || slugifyTitle(title),
          description,
          scheduledAt: new Date(scheduledAt).toISOString(),
          durationMinutes: Number(durationMinutes) || 60,
          streamUrl,
          isPublished: true,
          hideBranding: currentPlan.removableBranding ? hideBranding : false,
        }),
      })

      const payload = (await res.json().catch(() => ({}))) as {
        page?: SharePageItem
        error?: string
      }

      if (!res.ok || !payload.page) {
        setFormMessage({
          kind: "error",
          text: payload.error ?? "Could not publish your watch page.",
        })
        return
      }

      setPages((prev) => [payload.page!, ...prev])
      setTitle("")
      setSlug("")
      setSlugEdited(false)
      setDescription("")
      setStreamUrl("")
      setFormMessage({
        kind: "success",
        text: `Published /watch/${payload.page.slug} successfully.`,
      })
    } catch {
      setFormMessage({
        kind: "error",
        text: "Network error while publishing your watch page.",
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Publish a shareable watch page</CardTitle>
            <CardDescription>
              Give viewers a clean countdown link with calendar invites and email reminders before
              you go live.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {!storageReady ? (
              <div className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300">
                Share page storage is waiting for the latest database update in this environment.
              </div>
            ) : null}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="share-title">Broadcast Title</Label>
                  <Input
                    id="share-title"
                    value={title}
                    onChange={(e) => handleTitleChange(e.target.value)}
                    placeholder="Late Night Lo-Fi Marathon"
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="share-slug">Page Link Slug</Label>
                  <div className="flex items-center">
                    <span className="rounded-l-md border border-r-0 bg-muted px-2.5 py-2 text-xs text-muted-foreground">
                      /watch/
                    </span>
                    <Input
                      id="share-slug"
                      value={slug}
                      onChange={(e) => {
                        setSlugEdited(true)
                        setSlug(slugifyTitle(e.target.value))
                      }}
                      placeholder="late-night-lofi"
                      className="rounded-l-none"
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="share-start">Start Date &amp; Time</Label>
                  <Input
                    id="share-start"
                    type="datetime-local"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="share-duration">Duration (minutes)</Label>
                  <Input
                    id="share-duration"
                    type="number"
                    min={15}
                    max={1440}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="share-description">Description</Label>
                <Textarea
                  id="share-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Tell viewers what to expect when the stream starts."
                  rows={3}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="share-stream-url">Live Stream URL (optional)</Label>
                <Input
                  id="share-stream-url"
                  type="url"
                  value={streamUrl}
                  onChange={(e) => setStreamUrl(e.target.value)}
                  placeholder="https://youtube.com/live/..."
                />
              </div>

              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-1.5 text-sm font-medium">
                    Hide &ldquo;Powered by PermaRelay&rdquo; badge
                    {!currentPlan.removableBranding ? (
                      <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                    ) : null}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {currentPlan.removableBranding
                      ? "Available on your current plan."
                      : "Upgrade to Creator or Pro Studio to remove platform branding."}
                  </p>
                </div>
                <Switch
                  checked={currentPlan.removableBranding ? hideBranding : false}
                  onCheckedChange={setHideBranding}
                  disabled={!currentPlan.removableBranding}
                  aria-label="Hide Powered by PermaRelay badge"
                />
              </div>

              {formMessage ? (
                <p
                  className={
                    formMessage.kind === "success"
                      ? "text-xs text-emerald-600 dark:text-emerald-400"
                      : "text-xs text-destructive"
                  }
                  role={formMessage.kind === "error" ? "alert" : "status"}
                >
                  {formMessage.text}
                </p>
              ) : null}

              <Button type="submit" disabled={submitting}>
                {submitting ? "Publishing..." : "Publish Watch Page"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <Sparkles className="h-4 w-4 text-primary" />
                Current Plan
              </CardTitle>
              <Badge variant="secondary">{currentPlan.name}</Badge>
            </div>
            <CardDescription>{currentPlan.tagline}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-md border p-3">
                <dt className="text-xs text-muted-foreground">24/7 Channels</dt>
                <dd className="mt-1 font-semibold tabular-nums">
                  {currentPlan.maxConcurrentChannels}
                </dd>
              </div>
              <div className="rounded-md border p-3">
                <dt className="text-xs text-muted-foreground">Destinations</dt>
                <dd className="mt-1 font-semibold tabular-nums">
                  {currentPlan.maxMultistreamDestinations}
                </dd>
              </div>
              <div className="rounded-md border p-3">
                <dt className="text-xs text-muted-foreground">Storage</dt>
                <dd className="mt-1 font-semibold tabular-nums">
                  {formatStorageBytes(currentPlan.storageQuotaBytes)}
                </dd>
              </div>
              <div className="rounded-md border p-3">
                <dt className="text-xs text-muted-foreground">Max Quality</dt>
                <dd className="mt-1 font-semibold tabular-nums">
                  {currentPlan.maxResolution} &middot; {currentPlan.maxBitrateKbps} kbps
                </dd>
              </div>
              <div className="rounded-md border p-3">
                <dt className="text-xs text-muted-foreground">AI Credits / mo</dt>
                <dd className="mt-1 font-semibold tabular-nums">
                  {currentPlan.monthlyAiCredits}
                </dd>
              </div>
              <div className="rounded-md border p-3">
                <dt className="text-xs text-muted-foreground">Branding</dt>
                <dd className="mt-1 font-semibold">
                  {currentPlan.removableBranding ? "Removable" : "Included"}
                </dd>
              </div>
            </dl>
            <Button asChild variant="outline" className="w-full">
              <Link href="/pricing">Compare Creator &amp; Pro Studio Plans</Link>
            </Button>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Published Share Pages</CardTitle>
          <CardDescription>
            Track views and viewer reminder signups for every upcoming broadcast.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading share pages...</p>
          ) : error ? (
            <p className="text-sm text-destructive">{error}</p>
          ) : pages.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No share pages yet. Publish your first countdown link above to start collecting
              reminders.
            </p>
          ) : (
            <div className="divide-y">
              {pages.map((page) => (
                <div
                  key={page.id}
                  className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{page.title}</span>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        /watch/{page.slug}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Eye className="h-3.5 w-3.5" />
                        {page.viewCount} views
                      </span>
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <BellRing className="h-3.5 w-3.5" />
                        {page.reminderCount} reminders
                      </span>
                      <span>
                        {new Intl.DateTimeFormat(undefined, {
                          dateStyle: "medium",
                          timeStyle: "short",
                        }).format(new Date(page.scheduledAt))}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => handleCopyWatchLink(page.watchPath, page.slug)}
                    >
                      {copiedSlug === page.slug ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedSlug === page.slug ? "Copied" : "Copy Link"}
                    </Button>
                    <Button asChild variant="outline" size="sm" className="gap-1.5">
                      <a href={page.icsPath} download={`${page.slug}.ics`}>
                        <CalendarPlus className="h-3.5 w-3.5" />
                        .ics
                      </a>
                    </Button>
                    <Button asChild size="sm" className="gap-1.5">
                      <Link href={page.watchPath}>
                        Preview
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Link>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
