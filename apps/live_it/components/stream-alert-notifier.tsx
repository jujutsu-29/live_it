"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { AlertTriangle, Bell, X } from "lucide-react"

const POLL_INTERVAL_MS = 15_000
const DISMISSED_STORAGE_KEY = "permarelay:dismissed-stream-alerts"
const ALERT_MESSAGE =
  "Your broadcast stopped unexpectedly. Check your destination settings or restart from Video Library."

export interface StreamAlert {
  id: string
  videoId: string
  title: string
  failedAt: string
  message: string
}

function readDismissedIds(): Set<string> {
  if (typeof window === "undefined") return new Set()
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_STORAGE_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((id): id is string => typeof id === "string"))
  } catch {
    return new Set()
  }
}

function writeDismissedIds(ids: Set<string>) {
  if (typeof window === "undefined") return
  try {
    window.sessionStorage.setItem(
      DISMISSED_STORAGE_KEY,
      JSON.stringify(Array.from(ids)),
    )
  } catch {
    // Ignore storage errors in restricted browsers.
  }
}

function getNotificationPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported"
  }
  return Notification.permission
}

export function StreamAlertNotifier() {
  const [alerts, setAlerts] = useState<StreamAlert[]>([])
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set())
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | "unsupported"
  >("unsupported")
  const notifiedIdsRef = useRef<Set<string>>(new Set())
  const dismissedIdsRef = useRef<Set<string>>(new Set())

  useEffect(() => {
    const stored = readDismissedIds()
    dismissedIdsRef.current = stored
    setDismissedIds(stored)
    setNotificationPermission(getNotificationPermission())
  }, [])

  const notifyIfAllowed = useCallback((incoming: StreamAlert[]) => {
    if (typeof window === "undefined" || !("Notification" in window)) return
    if (Notification.permission !== "granted") return

    for (const alert of incoming) {
      if (
        dismissedIdsRef.current.has(alert.id) ||
        notifiedIdsRef.current.has(alert.id)
      ) {
        continue
      }
      notifiedIdsRef.current.add(alert.id)
      try {
        new Notification("PermaRelay: Stream Interrupted", {
          body: `${alert.title} — ${alert.message || ALERT_MESSAGE}`,
        })
      } catch {
        // Ignore browsers that block Notification construction outside SW.
      }
    }
  }, [])

  const fetchAlerts = useCallback(async () => {
    try {
      const response = await fetch("/api/streams/alerts", { cache: "no-store" })
      if (!response.ok) return
      const data = (await response.json()) as { alerts?: StreamAlert[] }
      const incoming = Array.isArray(data?.alerts) ? data.alerts : []
      setAlerts(incoming)
      notifyIfAllowed(incoming)
    } catch {
      // Silently ignore transient polling errors.
    }
  }, [notifyIfAllowed])

  useEffect(() => {
    void fetchAlerts()

    const intervalId = window.setInterval(() => {
      void fetchAlerts()
    }, POLL_INTERVAL_MS)

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void fetchAlerts()
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange)

    return () => {
      window.clearInterval(intervalId)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [fetchAlerts])

  const handleDismiss = (alertId: string) => {
    const next = new Set(dismissedIdsRef.current)
    next.add(alertId)
    dismissedIdsRef.current = next
    setDismissedIds(next)
    writeDismissedIds(next)
  }

  const handleEnableDesktopAlerts = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) return
    try {
      const permission = await Notification.requestPermission()
      setNotificationPermission(permission)
    } catch {
      setNotificationPermission(getNotificationPermission())
    }
  }

  const visibleAlerts = alerts.filter((alert) => !dismissedIds.has(alert.id))

  if (visibleAlerts.length === 0) {
    return null
  }

  return (
    <div
      role="region"
      aria-label="Stream alerts"
      className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm space-y-2"
    >
      {visibleAlerts.map((alert) => (
        <div
          key={alert.id}
          role="alert"
          aria-live="assertive"
          className="rounded-xl border border-red-500/40 bg-zinc-950/95 p-4 text-zinc-100 shadow-2xl backdrop-blur-md"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold leading-tight text-red-300">
                    Stream interrupted
                  </p>
                  <p className="mt-0.5 truncate text-xs font-medium text-zinc-200">
                    {alert.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDismiss(alert.id)}
                  aria-label={`Dismiss alert for ${alert.title}`}
                  className="shrink-0 rounded-md p-1 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="text-xs leading-relaxed text-zinc-300">
                {alert.message || ALERT_MESSAGE}
              </p>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Link
                  href="/video-library"
                  className="inline-flex items-center rounded-md bg-red-500/20 px-2.5 py-1 text-xs font-medium text-red-200 ring-1 ring-inset ring-red-500/40 transition-colors hover:bg-red-500/30"
                >
                  Open Video Library
                </Link>
                <Link
                  href="/destinations"
                  className="inline-flex items-center rounded-md border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:bg-zinc-800"
                >
                  Destinations
                </Link>
                {notificationPermission === "default" && (
                  <button
                    type="button"
                    onClick={() => void handleEnableDesktopAlerts()}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-zinc-400 transition-colors hover:bg-zinc-800/80 hover:text-zinc-200"
                  >
                    <Bell className="h-3 w-3" />
                    Enable desktop alerts
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
