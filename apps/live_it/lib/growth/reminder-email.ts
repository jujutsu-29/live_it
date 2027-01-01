const RESEND_ENDPOINT = "https://api.resend.com/emails"
const DEFAULT_FROM_EMAIL = "PermaRelay <noreply@permarelay.co.in>"

export interface ReminderEmailDeliveryResult {
  sent: boolean
  provider: "resend" | "unconfigured"
  messageId?: string
  reason?: string
}

export interface SendSharePageReminderEmailParams {
  to: string
  title: string
  scheduledAt: string | Date
  durationMinutes: number
  watchUrl: string
  icsUrl: string
}

export interface SendSharePageReminderEmailOptions {
  fetchImpl?: typeof fetch
  env?: Record<string, string | undefined>
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
}

function getResendConfig(
  env: Record<string, string | undefined> = process.env,
): { apiKey: string; from: string } | null {
  const apiKey = env.RESEND_API_KEY?.trim()
  if (!apiKey) return null
  const from = env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM_EMAIL
  return { apiKey, from }
}

function formatScheduledAt(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) {
    return String(value)
  }
  try {
    return `${new Intl.DateTimeFormat("en-US", {
      dateStyle: "full",
      timeStyle: "short",
      timeZone: "UTC",
    }).format(date)} UTC`
  } catch {
    return date.toISOString()
  }
}

export function buildSharePageReminderEmailContent(params: SendSharePageReminderEmailParams): {
  subject: string
  text: string
  html: string
} {
  const formattedWhen = formatScheduledAt(params.scheduledAt)
  const subject = `Reminder set: ${params.title}`

  const text = [
    `Your reminder is confirmed for "${params.title}".`,
    "",
    `When: ${formattedWhen}`,
    `Duration: ${params.durationMinutes} minutes`,
    "",
    `Watch page: ${params.watchUrl}`,
    `Add to calendar (.ics): ${params.icsUrl}`,
    "",
    "See you when the broadcast begins!",
  ].join("\n")

  const safeTitle = escapeHtml(params.title)
  const safeWhen = escapeHtml(formattedWhen)
  const safeWatchUrl = escapeHtml(params.watchUrl)
  const safeIcsUrl = escapeHtml(params.icsUrl)

  const html = `<!doctype html>
<html>
  <body style="font-family:Inter,Arial,sans-serif;background:#09090b;color:#f4f4f5;padding:24px;">
    <div style="max-width:560px;margin:0 auto;border:1px solid #27272a;border-radius:12px;padding:24px;background:#111114;">
      <p style="margin:0 0 8px;color:#10b981;font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;">Reminder Confirmed</p>
      <h1 style="margin:0 0 12px;font-size:20px;color:#ffffff;">${safeTitle}</h1>
      <p style="margin:0 0 16px;color:#d4d4d8;font-size:14px;">You're on the list for this upcoming PermaRelay broadcast.</p>
      <div style="border:1px solid #27272a;border-radius:8px;padding:12px 14px;background:#18181b;margin-bottom:18px;font-size:13px;color:#e4e4e7;">
        <div><strong>When:</strong> ${safeWhen}</div>
        <div style="margin-top:4px;"><strong>Duration:</strong> ${params.durationMinutes} minutes</div>
      </div>
      <p style="margin:0 0 12px;">
        <a href="${safeWatchUrl}" style="display:inline-block;background:#e11d48;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px;">Open Watch Page</a>
      </p>
      <p style="margin:0 0 16px;font-size:13px;">
        <a href="${safeIcsUrl}" style="color:#a1a1aa;text-decoration:underline;">Add to Calendar (.ics)</a>
      </p>
      <p style="margin:0;color:#71717a;font-size:12px;">We saved your email so you don't miss the stream.</p>
    </div>
  </body>
</html>`

  return { subject, text, html }
}

export async function sendSharePageReminderEmail(
  params: SendSharePageReminderEmailParams,
  options?: SendSharePageReminderEmailOptions,
): Promise<ReminderEmailDeliveryResult> {
  const config = getResendConfig(options?.env)
  if (!config) {
    return {
      sent: false,
      provider: "unconfigured",
      reason: "RESEND_API_KEY is not configured. Reminder saved without confirmation email.",
    }
  }

  const { subject, text, html } = buildSharePageReminderEmailContent(params)
  const fetchImpl = options?.fetchImpl ?? fetch

  try {
    const res = await fetchImpl(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: config.from,
        to: [params.to],
        subject,
        text,
        html,
      }),
    })

    if (!res.ok) {
      return {
        sent: false,
        provider: "resend",
        reason: `Email provider returned HTTP ${res.status}.`,
      }
    }

    const data = (await res.json().catch(() => null)) as { id?: string } | null
    return {
      sent: true,
      provider: "resend",
      messageId: data?.id,
    }
  } catch {
    return {
      sent: false,
      provider: "resend",
      reason: "Unable to reach email provider.",
    }
  }
}
