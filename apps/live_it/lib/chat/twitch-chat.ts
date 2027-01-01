import { buildDedupeKey } from "./dedupe"
import { sanitizeAuthorName, sanitizeChatMessage } from "./sanitize"
import { isCredentialExpired, parseRetryAfterMs } from "./youtube-chat"
import type {
  ChatAccountCredential,
  ChatDestinationCapability,
  ChatDestinationRecord,
  ChatPlatformError,
  ChatProviderAdapter,
  ProviderFetchMessagesParams,
  ProviderFetchMessagesResult,
  ProviderSendReplyParams,
  ProviderSendReplyResult,
  UnifiedChatMessage,
} from "./types"

export const TWITCH_HELIX_API_BASE = "https://api.twitch.tv/helix"

const TWITCH_WRITE_SCOPES = new Set(["user:write:chat", "chat:edit"])
const TWITCH_READ_SCOPES = new Set([
  "user:read:chat",
  "chat:read",
  "user:write:chat",
  "chat:edit",
])

const DEFAULT_TWITCH_POLL_MS = 4000
const DEFAULT_TWITCH_RETRY_MS = 10000

function parseScopeSet(scope: string | null | undefined): Set<string> {
  if (!scope) return new Set()
  return new Set(
    scope
      .split(/[\s,]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  )
}

export function hasTwitchWriteScope(scope: string | null | undefined): boolean {
  const scopes = parseScopeSet(scope)
  for (const required of TWITCH_WRITE_SCOPES) {
    if (scopes.has(required)) return true
  }
  return false
}

export function hasTwitchReadScope(scope: string | null | undefined): boolean {
  const scopes = parseScopeSet(scope)
  for (const allowed of TWITCH_READ_SCOPES) {
    if (scopes.has(allowed)) return true
  }
  return false
}

function parseTwitchRetryAfterMs(headers: Headers): number {
  const resetHeader = headers.get("ratelimit-reset")
  if (resetHeader) {
    const resetUnixSec = Number(resetHeader)
    if (Number.isFinite(resetUnixSec) && resetUnixSec > 0) {
      const diffMs = resetUnixSec * 1000 - Date.now()
      if (diffMs > 0) return Math.ceil(diffMs)
    }
  }
  return parseRetryAfterMs(headers, DEFAULT_TWITCH_RETRY_MS)
}

interface TwitchErrorBody {
  error?: string
  status?: number
  message?: string
}

function classifyTwitchError(
  status: number,
  headers: Headers,
  body: TwitchErrorBody | null,
  destinationId: string,
): ChatPlatformError {
  const rawMessage = body?.message?.trim()

  if (status === 401) {
    return {
      code: "auth_expired",
      platform: "twitch",
      destinationId,
      status: 401,
      message: rawMessage || "Twitch authorization has expired. Please reconnect your Twitch account.",
    }
  }

  if (status === 429) {
    return {
      code: "rate_limited",
      platform: "twitch",
      destinationId,
      status: 429,
      message: rawMessage || "Twitch chat rate limit reached. Backing off before retrying.",
      retryAfterMs: parseTwitchRetryAfterMs(headers),
    }
  }

  if (status === 403) {
    return {
      code: "forbidden",
      platform: "twitch",
      destinationId,
      status: 403,
      message: rawMessage || "Twitch chat permission denied. Reconnect with chat write scope.",
    }
  }

  if (status === 404) {
    return {
      code: "not_found",
      platform: "twitch",
      destinationId,
      status: 404,
      message: rawMessage || "Twitch broadcaster chat channel was not found.",
    }
  }

  return {
    code: "provider_error",
    platform: "twitch",
    destinationId,
    status: status || 502,
    message: rawMessage || "Twitch Chat API returned an unexpected error.",
  }
}

export function evaluateTwitchCapability(params: {
  destination: ChatDestinationRecord
  account: ChatAccountCredential | null
  nowMs?: number
}): ChatDestinationCapability {
  const { destination, account, nowMs = Date.now() } = params

  if (!destination.isEnabled) {
    return {
      destinationId: destination.id,
      platform: "twitch",
      label: destination.label,
      isEnabled: false,
      connected: Boolean(account?.accessToken),
      canRead: false,
      canReply: false,
      readOnlyReason: "destination_disabled",
      readOnlyMessage: "This Twitch destination is currently disabled.",
      channelId: account?.providerAccountId ?? null,
    }
  }

  if (!account || !account.accessToken) {
    return {
      destinationId: destination.id,
      platform: "twitch",
      label: destination.label,
      isEnabled: true,
      connected: false,
      canRead: false,
      canReply: false,
      readOnlyReason: "missing_oauth",
      readOnlyMessage: "Connect your Twitch account with OAuth to read and reply to live chat.",
      channelId: null,
    }
  }

  if (isCredentialExpired(account.expiresAt, nowMs)) {
    return {
      destinationId: destination.id,
      platform: "twitch",
      label: destination.label,
      isEnabled: true,
      connected: true,
      canRead: false,
      canReply: false,
      readOnlyReason: "token_expired",
      readOnlyMessage: "Twitch authorization expired. Reconnect your account to resume chat and replies.",
      channelId: account.providerAccountId,
    }
  }

  const canRead = hasTwitchReadScope(account.scope)
  const canWrite = hasTwitchWriteScope(account.scope)

  if (!canRead) {
    return {
      destinationId: destination.id,
      platform: "twitch",
      label: destination.label,
      isEnabled: true,
      connected: true,
      canRead: false,
      canReply: false,
      readOnlyReason: "missing_scope",
      readOnlyMessage: "Twitch OAuth token is missing required chat scopes (user:read:chat).",
      channelId: account.providerAccountId,
    }
  }

  if (!canWrite) {
    return {
      destinationId: destination.id,
      platform: "twitch",
      label: destination.label,
      isEnabled: true,
      connected: true,
      canRead: true,
      canReply: false,
      readOnlyReason: "missing_scope",
      readOnlyMessage: "Read-only mode: grant user:write:chat scope to reply on Twitch.",
      channelId: account.providerAccountId,
    }
  }

  return {
    destinationId: destination.id,
    platform: "twitch",
    label: destination.label,
    isEnabled: true,
    connected: true,
    canRead: true,
    canReply: true,
    readOnlyReason: null,
    readOnlyMessage: null,
    channelId: account.providerAccountId,
  }
}

interface TwitchChatMessageItem {
  id?: string
  message_id?: string
  user_id?: string
  user_name?: string
  user_login?: string
  message?: string | { text?: string }
  sent_at?: string
  timestamp?: string
  is_moderator?: boolean
  is_broadcaster?: boolean
}

function mapTwitchChatItem(
  item: TwitchChatMessageItem,
  destination: ChatDestinationRecord,
): UnifiedChatMessage | null {
  const externalMessageId = (item.message_id ?? item.id ?? "").trim()
  if (!externalMessageId) return null

  const rawText = typeof item.message === "string" ? item.message : item.message?.text ?? ""
  const sanitized = sanitizeChatMessage(rawText)
  if (!sanitized) return null

  const rawTs = item.sent_at ?? item.timestamp
  const parsedMs = rawTs ? Date.parse(rawTs) : Number.NaN
  const timestampMs = Number.isNaN(parsedMs) ? Date.now() : parsedMs

  return {
    id: buildDedupeKey("twitch", externalMessageId),
    source: "twitch",
    externalMessageId,
    destinationId: destination.id,
    destinationLabel: destination.label,
    author: {
      id: item.user_id?.trim() || "twitch-viewer",
      displayName: sanitizeAuthorName(item.user_name ?? item.user_login, "Twitch Viewer"),
      isModerator: Boolean(item.is_moderator),
      isOwner: Boolean(item.is_broadcaster),
    },
    message: sanitized,
    timestamp: new Date(timestampMs).toISOString(),
    timestampMs,
  }
}

function getTwitchHeaders(accessToken: string): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    Accept: "application/json",
  }
  const clientId = process.env.TWITCH_CLIENT_ID
  if (clientId) {
    headers["Client-Id"] = clientId
  }
  return headers
}

export async function fetchTwitchChatMessages(
  params: ProviderFetchMessagesParams,
): Promise<ProviderFetchMessagesResult> {
  const { destination, account, cursor, fetchImpl = fetch } = params
  if (!account.accessToken) {
    return {
      messages: [],
      error: {
        code: "auth_expired",
        platform: "twitch",
        destinationId: destination.id,
        status: 401,
        message: "Missing Twitch access token.",
      },
    }
  }

  const relayBaseUrl = process.env.TWITCH_CHAT_FEED_URL?.trim()
  if (!relayBaseUrl) {
    // Twitch Helix does not expose a stateless GET /chat/messages history endpoint
    // without an EventSub / IRC relay. Return an empty healthy feed so replies
    // and connected channel status still work seamlessly.
    return {
      messages: [],
      nextPollMs: DEFAULT_TWITCH_POLL_MS,
    }
  }

  const query = new URLSearchParams({
    broadcaster_id: account.providerAccountId,
  })
  if (cursor) {
    query.set("after", cursor)
  }

  const separator = relayBaseUrl.includes("?") ? "&" : "?"
  const response = await fetchImpl(`${relayBaseUrl}${separator}${query.toString()}`, {
    headers: getTwitchHeaders(account.accessToken),
    cache: "no-store",
  })

  const data = (await response.json().catch(() => null)) as
    | ({
        data?: TwitchChatMessageItem[]
        pagination?: { cursor?: string }
      } & TwitchErrorBody)
    | null

  if (!response.ok) {
    return {
      messages: [],
      error: classifyTwitchError(response.status, response.headers, data, destination.id),
    }
  }

  const messages = (data?.data ?? [])
    .map((item) => mapTwitchChatItem(item, destination))
    .filter((item): item is UnifiedChatMessage => item !== null)

  return {
    messages,
    nextCursor: data?.pagination?.cursor,
    nextPollMs: DEFAULT_TWITCH_POLL_MS,
  }
}

export async function sendTwitchChatReply(
  params: ProviderSendReplyParams,
): Promise<ProviderSendReplyResult> {
  const { destination, account, message, fetchImpl = fetch } = params
  if (!account.accessToken) {
    return {
      ok: false,
      status: 401,
      error: {
        code: "auth_expired",
        platform: "twitch",
        destinationId: destination.id,
        status: 401,
        message: "Missing Twitch access token.",
      },
    }
  }

  const response = await fetchImpl(`${TWITCH_HELIX_API_BASE}/chat/messages`, {
    method: "POST",
    headers: {
      ...getTwitchHeaders(account.accessToken),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      broadcaster_id: account.providerAccountId,
      sender_id: account.providerAccountId,
      message,
    }),
    cache: "no-store",
  })

  const data = (await response.json().catch(() => null)) as
    | ({
        data?: Array<{
          message_id?: string
          is_sent?: boolean
          drop_reason?: { code?: string; message?: string }
        }>
      } & TwitchErrorBody)
    | null

  if (!response.ok) {
    const err = classifyTwitchError(response.status, response.headers, data, destination.id)
    return { ok: false, status: err.status, error: err }
  }

  const entry = data?.data?.[0]
  if (entry && entry.is_sent === false) {
    return {
      ok: false,
      status: 403,
      error: {
        code: "forbidden",
        platform: "twitch",
        destinationId: destination.id,
        status: 403,
        message: entry.drop_reason?.message || "Twitch declined to deliver this chat message.",
      },
    }
  }

  const nowMs = Date.now()
  const externalMessageId = entry?.message_id?.trim() || `tw-reply-${nowMs}`
  const sentMessage: UnifiedChatMessage = {
    id: buildDedupeKey("twitch", externalMessageId),
    source: "twitch",
    externalMessageId,
    destinationId: destination.id,
    destinationLabel: destination.label,
    author: {
      id: account.providerAccountId,
      displayName: "You (Host)",
      isOwner: true,
    },
    message: sanitizeChatMessage(message),
    timestamp: new Date(nowMs).toISOString(),
    timestampMs: nowMs,
  }

  return {
    ok: true,
    status: 200,
    sentMessage,
  }
}

export const twitchChatAdapter: ChatProviderAdapter = {
  platform: "twitch",
  evaluateCapability: evaluateTwitchCapability,
  fetchMessages: fetchTwitchChatMessages,
  sendReply: sendTwitchChatReply,
}
