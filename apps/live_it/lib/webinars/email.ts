import type { CancellationNotice } from "./types";

const RESEND_ENDPOINT = "https://api.resend.com/emails";
const DEFAULT_FROM_EMAIL = "PermaRelay <noreply@permarelay.co.in>";

export interface EmailDeliveryResult {
  sent: boolean;
  provider: "resend" | "unconfigured";
  messageId?: string;
  reason?: string;
}

export interface BatchEmailDeliveryResult {
  sentCount: number;
  failedCount: number;
  provider: "resend" | "unconfigured";
  reason?: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function isValidPrivatePlaybackUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

export function buildPrivateInviteUrl(params: {
  origin: string;
  webinarSlug: string;
  accessToken: string;
}): string {
  const url = new URL("/webinars", params.origin);
  url.searchParams.set("invite", params.webinarSlug);
  url.searchParams.set("token", params.accessToken);
  return url.toString();
}

function getResendConfig(): { apiKey: string; from: string } | null {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) return null;
  const from = process.env.RESEND_FROM_EMAIL?.trim() || DEFAULT_FROM_EMAIL;
  return { apiKey, from };
}

async function sendViaResend(
  config: { apiKey: string; from: string },
  payload: { to: string; subject: string; text: string; html: string },
  fetchImpl: typeof fetch,
): Promise<EmailDeliveryResult> {
  try {
    const res = await fetchImpl(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: config.from,
        to: [payload.to],
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      }),
    });

    if (!res.ok) {
      return {
        sent: false,
        provider: "resend",
        reason: `Email provider returned HTTP ${res.status}.`,
      };
    }

    const data = (await res.json().catch(() => null)) as { id?: string } | null;
    return {
      sent: true,
      provider: "resend",
      messageId: data?.id,
    };
  } catch {
    return {
      sent: false,
      provider: "resend",
      reason: "Unable to reach email provider.",
    };
  }
}

export async function sendWebinarInviteEmail(
  params: {
    to: string;
    attendeeName?: string | null;
    webinarTitle: string;
    formattedScheduledAt: string;
    timezone: string;
    durationMinutes: number;
    inviteUrl?: string | null;
    playbackUrl?: string | null;
  },
  options?: { fetchImpl?: typeof fetch },
): Promise<EmailDeliveryResult> {
  const config = getResendConfig();
  if (!config) {
    return {
      sent: false,
      provider: "unconfigured",
      reason: "RESEND_API_KEY is not configured. Copy and share the invite link manually.",
    };
  }

  const greetingName = params.attendeeName?.trim() || "there";
  const subject = `You're invited: ${params.webinarTitle}`;
  const joinUrl = params.inviteUrl || params.playbackUrl || "";
  const lines = [
    `Hi ${greetingName},`,
    "",
    `You have been invited to the private webinar "${params.webinarTitle}".`,
    `When: ${params.formattedScheduledAt} (${params.timezone})`,
    `Duration: ${params.durationMinutes} minutes`,
    "",
  ];
  if (joinUrl) {
    lines.push(`Private join link: ${joinUrl}`, "");
  }
  lines.push("This link is personal to your registration — please do not share it publicly.");
  const text = lines.join("\n");

  const safeTitle = escapeHtml(params.webinarTitle);
  const safeName = escapeHtml(greetingName);
  const safeWhen = escapeHtml(`${params.formattedScheduledAt} (${params.timezone})`);
  const safeJoinUrl = joinUrl ? escapeHtml(joinUrl) : "";

  const html = `<!doctype html>
<html>
  <body style="font-family:Inter,Arial,sans-serif;background:#09090b;color:#f4f4f5;padding:24px;">
    <div style="max-width:560px;margin:0 auto;border:1px solid #27272a;border-radius:12px;padding:24px;background:#111114;">
      <p style="margin:0 0 8px;color:#10b981;font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;">Private Webinar Invite</p>
      <h1 style="margin:0 0 12px;font-size:20px;color:#ffffff;">${safeTitle}</h1>
      <p style="margin:0 0 16px;color:#d4d4d8;font-size:14px;">Hi ${safeName}, you're registered for this invite-only session on PermaRelay.</p>
      <div style="border:1px solid #27272a;border-radius:8px;padding:12px 14px;background:#18181b;margin-bottom:18px;font-size:13px;color:#e4e4e7;">
        <div><strong>When:</strong> ${safeWhen}</div>
        <div style="margin-top:4px;"><strong>Duration:</strong> ${params.durationMinutes} minutes</div>
      </div>
      ${
        safeJoinUrl
          ? `<p style="margin:0 0 16px;"><a href="${safeJoinUrl}" style="display:inline-block;background:#e11d48;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px;">Open Private Invite Link</a></p>`
          : ""
      }
      <p style="margin:0;color:#71717a;font-size:12px;">This invite is bound to your registration. Please do not forward or post it publicly.</p>
    </div>
  </body>
</html>`;

  return sendViaResend(
    config,
    { to: params.to, subject, text, html },
    options?.fetchImpl ?? fetch,
  );
}

export async function sendWebinarCancellationEmail(
  params: { notice: CancellationNotice },
  options?: { fetchImpl?: typeof fetch },
): Promise<BatchEmailDeliveryResult> {
  const config = getResendConfig();
  if (!config) {
    return {
      sentCount: 0,
      failedCount: 0,
      provider: "unconfigured",
      reason: "RESEND_API_KEY is not configured. Cancellation notice prepared for manual sharing.",
    };
  }

  const fetchImpl = options?.fetchImpl ?? fetch;
  let sentCount = 0;
  let failedCount = 0;

  for (const recipient of params.notice.recipients) {
    const safeTitle = escapeHtml(params.notice.webinarTitle);
    const safeReason = escapeHtml(params.notice.reason);
    const safeWhen = escapeHtml(
      `${params.notice.formattedOriginalStart} (${params.notice.timezone})`,
    );
    const safeName = escapeHtml(recipient.name?.trim() || "there");

    const html = `<!doctype html>
<html>
  <body style="font-family:Inter,Arial,sans-serif;background:#09090b;color:#f4f4f5;padding:24px;">
    <div style="max-width:560px;margin:0 auto;border:1px solid #27272a;border-radius:12px;padding:24px;background:#111114;">
      <p style="margin:0 0 8px;color:#fb7185;font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;">Session Canceled</p>
      <h1 style="margin:0 0 12px;font-size:20px;color:#ffffff;">${safeTitle}</h1>
      <p style="margin:0 0 14px;color:#d4d4d8;font-size:14px;">Hi ${safeName}, this private webinar originally scheduled for <strong>${safeWhen}</strong> has been canceled.</p>
      <div style="border:1px solid #3f3f46;border-radius:8px;padding:12px 14px;background:#18181b;font-size:13px;color:#e4e4e7;">
        <strong>Reason:</strong> ${safeReason}
      </div>
    </div>
  </body>
</html>`;

    const result = await sendViaResend(
      config,
      {
        to: recipient.email,
        subject: params.notice.subject,
        text: params.notice.bodyText,
        html,
      },
      fetchImpl,
    );

    if (result.sent) {
      sentCount += 1;
    } else {
      failedCount += 1;
    }
  }

  return {
    sentCount,
    failedCount,
    provider: "resend",
  };
}
