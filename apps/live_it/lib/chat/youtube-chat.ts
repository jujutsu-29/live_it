import { buildDedupeKey } from "./dedupe"
import { sanitizeAuthorName, sanitizeChatMessage } from "./sanitize"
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

export const YOUTUBE_LIVE_CHAT_API_BASE = "https://www.googleapis.com/youtube/v3"

const YOUTUBE_WRITE_SCOPES = new Set([
  "https://www.googleapis.com/auth/youtube",
  "https://www.googleapis.com/auth/youtube.force-ssl",
])

const YOUTUBE_READ_SCOPES = new Set([
  ...YOUTUBE_WRITE_SCOPES,
  "https://www.googleapis.com/auth/youtube.readonly",
])

const TOKEN_EXPIRY_SKEW_SECONDS = 60
const DEFAULT_POLL_INTERVAL_MS = 5000
const DEFAULT_RATE_LIMIT_RETRY_MS = 15000

function parseScopeSet(scope: string | null | undefined): Set<string> {
  if (!scope) return new Set()
  return new Set(
    scope
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter(Boolean),
  )
}

export function hasYouTubeWriteScope(scope: string | null | undefined): boolean {
  const scopes = parseScopeSet(scope)
  for (const required of YOUTUBE_WRITE_SCOPES) {
    if (scopes.has(required)) return true
  }
  return false
}

export function hasYouTubeReadScope(scope: string | null | undefined): boolean {
  const scopes = parseScopeSet(scope)
  for (const allowed of YOUTUBE_READ_SCOPES) {
    if (scopes.has(allowed)) return true
  }
  return false
}

export function isCredentialExpired(
  expiresAt: number | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) return false
  const nowSec = Math.floor(nowMs / 1000)
  return expiresAt <= nowSec + TOKEN_EXPIRY_SKEW_SECONDS
}

export function parseRetryAfterMs(headers: Headers, fallbackMs: number = DEFAULT_RATE_LIMIT_RETRY_MS): number {
  const retryAfter = headers.get("retry-after")
  if (retryAfter) {
    const asSeconds = Number(retryAfter)
    if (Number.isFinite(asSeconds) && asSeconds > 0) {
      return Math.ceil(asSeconds * 1000)
    }
    const asDate = Date.parse(retryAfter)
    if (!Number.isNaN(asDate)) {
      const diff = asDate - Date.now()
      if (diff > 0) return diff
    }
  }
  return fallbackMs
}

interface YouTubeApiErrorBody {
  error?: {
    code?: number
    message?: string
    errors?: Array<{ reason?: string; message?: string }>
  }
}

function classifyYouTubeError(
  status: number,
  headers: Headers,
  body: YouTubeApiErrorBody | null,
  destinationId: string,
): ChatPlatformError {
  const reasons = body?.error?.errors?.map((e) => (e.reason ?? "").toLowerCase()) ?? []
  const rawMessage = body?.error?.message?.trim()

  if (status === 401) {
    return {
      code: "auth_expired",
      platform: "youtube",
      destinationId,
      status: 401,
      message: rawMessage || "YouTube authorization has expired. Please reconnect your YouTube account.",
    }
  }

  if (
    status === 429 ||
    (status === 403 &&
      reasons.some(
        (r) =>
          r === "ratelimitexceeded" ||
          r === "quotaexceeded" ||
          r === "userratelimitexceeded",
      ))
  ) {
    return {
      code: "rate_limited",
      platform: "youtube",
      destinationId,
      status: 429,
      message: rawMessage || "YouTube Live Chat rate limit reached. Backing off before retrying.",
      retryAfterMs: parseRetryAfterMs(headers, DEFAULT_RATE_LIMIT_RETRY_MS),
    }
  }

  if (status === 403) {
    return {
      code: "forbidden",
      platform: "youtube",
      destinationId,
      status: 403,
      message: rawMessage || "YouTube Live Chat permission denied. Reconnect with YouTube chat scope.",
    }
  }

  if (status === 404) {
    return {
      code: "not_found",
      platform: "youtube",
      destinationId,
      status: 404,
      message: rawMessage || "Active YouTube live chat was not found.",
    }
  }

  return {
    code: "provider_error",
    platform: "youtube",
    destinationId,
    status: status || 502,
    message: rawMessage || "YouTube Live Chat API returned an unexpected error.",
  }
}

export function evaluateYouTubeCapability(params: {
  destination: ChatDestinationRecord
  account: ChatAccountCredential | null
  liveChatId?: string | null
  nowMs?: number
}): ChatDestinationCapability {
  const { destination, account, liveChatId = null, nowMs = Date.now() } = params

  if (!destination.isEnabled) {
    return {
      destinationId: destination.id,
      platform: "youtube",
      label: destination.label,
      isEnabled: false,
      connected: Boolean(account?.accessToken),
      canRead: false,
      canReply: false,
      readOnlyReason: "destination_disabled",
      readOnlyMessage: "This YouTube destination is currently disabled.",
      channelId: account?.providerAccountId ?? null,
      liveChatId,
    }
  }

  if (!account || !account.accessToken) {
    return {
      destinationId: destination.id,
      platform: "youtube",
      label: destination.label,
      isEnabled: true,
      connected: false,
      canRead: false,
      canReply: false,
      readOnlyReason: "missing_oauth",
      readOnlyMessage: "Connect your YouTube account with OAuth to read and reply to live chat.",
      channelId: null,
      liveChatId: null,
    }
  }

  if (isCredentialExpired(account.expiresAt, nowMs)) {
    return {
      destinationId: destination.id,
      platform: "youtube",
      label: destination.label,
      isEnabled: true,
      connected: true,
      canRead: false,
      canReply: false,
      readOnlyReason: "token_expired",
      readOnlyMessage: "YouTube authorization expired. Reconnect your account to resume chat and replies.",
      channelId: account.providerAccountId,
      liveChatId,
    }
  }

  const canRead = hasYouTubeReadScope(account.scope)
  const canWriteScope = hasYouTubeWriteScope(account.scope)

  if (!canRead) {
    return {
      destinationId: destination.id,
      platform: "youtube",
      label: destination.label,
      isEnabled: true,
      connected: true,
      canRead: false,
      canReply: false,
      readOnlyReason: "missing_scope",
      readOnlyMessage: "YouTube OAuth token is missing required YouTube chat scopes.",
      channelId: account.providerAccountId,
      liveChatId,
    }
  }

  if (!canWriteScope) {
    return {
      destinationId: destination.id,
      platform: "youtube",
      label: destination.label,
      isEnabled: true,
      connected: true,
      canRead: true,
      canReply: false,
      readOnlyReason: "missing_scope",
      readOnlyMessage: "Read-only mode: grant full YouTube OAuth scope to send chat replies.",
      channelId: account.providerAccountId,
      liveChatId,
    }
  }

  return {
    destinationId: destination.id,
    platform: "youtube",
    label: destination.label,
    isEnabled: true,
    connected: true,
    canRead: true,
    canReply: true,
    readOnlyReason: null,
    readOnlyMessage: null,
    channelId: account.providerAccountId,
    liveChatId,
  }
}

export async function resolveActiveYouTubeLiveChatId(
  accessToken: string,
  destinationId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ liveChatId: string | null; error?: ChatPlatformError }> {
  const url = `${YOUTUBE_LIVE_CHAT_API_BASE}/liveBroadcasts?part=snippet,status&broadcastStatus=active&mine=true`
  const response = await fetchImpl(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  })

  const data = (await response.json().catch(() => null)) as
    | ({
        items?: Array<{
          id?: string
          snippet?: { liveChatId?: string }
        }>
      } & YouTubeApiErrorBody)
    | null

  if (!response.ok) {
    return {
      liveChatId: null,
      error: classifyYouTubeError(response.status, response.headers, data, destinationId),
    }
  }

  const activeChatId = data?.items?.find((item) => Boolean(item.snippet?.liveChatId))?.snippet
    ?.liveChatId
  return { liveChatId: activeChatId ?? null }
}

interface YouTubeLiveChatItem {
  id?: string
  snippet?: {
    publishedAt?: string
    displayMessage?: string
    textMessageDetails?: { messageText?: string }
  }
  authorDetails?: {
    channelId?: string
    displayName?: string
    profileImageUrl?: string
    isChatOwner?: boolean
    isChatModerator?: boolean
    isVerified?: boolean
  }
}

function mapYouTubeChatItem(
  item: YouTubeLiveChatItem,
  destination: ChatDestinationRecord,
): UnifiedChatMessage | null {
  const externalMessageId = item.id?.trim()
  if (!externalMessageId) return null

  const rawText =
    item.snippet?.displayMessage ?? item.snippet?.textMessageDetails?.messageText ?? ""
  const sanitized = sanitizeChatMessage(rawText)
  if (!sanitized) return null

  const publishedAt = item.snippet?.publishedAt
  const parsedMs = publishedAt ? Date.parse(publishedAt) : Number.NaN
  const timestampMs = Number.isNaN(parsedMs) ? Date.now() : parsedMs

  return {
    id: buildDedupeKey("youtube", externalMessageId),
    source: "youtube",
    externalMessageId,
    destinationId: destination.id,
    destinationLabel: destination.label,
    author: {
      id: item.authorDetails?.channelId?.trim() || "youtube-viewer",
      displayName: sanitizeAuthorName(item.authorDetails?.displayName, "YouTube Viewer"),
      avatarUrl: item.authorDetails?.profileImageUrl ?? null,
      isModerator: Boolean(item.authorDetails?.isChatModerator),
      isOwner: Boolean(item.authorDetails?.isChatOwner),
      isVerified: Boolean(item.authorDetails?.isVerified),
    },
    message: sanitized,
    timestamp: new Date(timestampMs).toISOString(),
    timestampMs,
  }
}

export async function fetchYouTubeChatMessages(
  params: ProviderFetchMessagesParams,
): Promise<ProviderFetchMessagesResult> {
  const { destination, account, cursor, fetchImpl = fetch } = params
  if (!account.accessToken) {
    return {
      messages: [],
      error: {
        code: "auth_expired",
        platform: "youtube",
        destinationId: destination.id,
        status: 401,
        message: "Missing YouTube access token.",
      },
    }
  }

  let liveChatId = params.liveChatId ?? null
  if (!liveChatId) {
    const resolved = await resolveActiveYouTubeLiveChatId(
      account.accessToken,
      destination.id,
      fetchImpl,
    )
    if (resolved.error) {
      return { messages: [], error: resolved.error }
    }
    liveChatId = resolved.liveChatId
  }

  if (!liveChatId) {
    return {
      messages: [],
      liveChatId: null,
      nextPollMs: DEFAULT_POLL_INTERVAL_MS,
    }
  }

  const query = new URLSearchParams({
    liveChatId,
    part: "id,snippet,authorDetails",
    maxResults: "100",
  })
  if (cursor) {
    query.set("pageToken", cursor)
  }

  const response = await fetchImpl(
    `${YOUTUBE_LIVE_CHAT_API_BASE}/liveChat/messages?${query.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${account.accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    },
  )

  const data = (await response.json().catch(() => null)) as
    | ({
        nextPageToken?: string
        pollingIntervalMillis?: number
        items?: YouTubeLiveChatItem[]
      } & YouTubeApiErrorBody)
    | null

  if (!response.ok) {
    return {
      messages: [],
      liveChatId,
      error: classifyYouTubeError(response.status, response.headers, data, destination.id),
    }
  }

  const messages = (data?.items ?? [])
    .map((item) => mapYouTubeChatItem(item, destination))
    .filter((item): item is UnifiedChatMessage => item !== null)

  return {
    messages,
    liveChatId,
    nextCursor: data?.nextPageToken,
    nextPollMs:
      typeof data?.pollingIntervalMillis === "number" && data.pollingIntervalMillis >= 1500
        ? data.pollingIntervalMillis
        : DEFAULT_POLL_INTERVAL_MS,
  }
}

export async function sendYouTubeChatReply(
  params: ProviderSendReplyParams,
): Promise<ProviderSendReplyResult> {
  const { destination, account, message, fetchImpl = fetch } = params
  if (!account.accessToken) {
    return {
      ok: false,
      status: 401,
      error: {
        code: "auth_expired",
        platform: "youtube",
        destinationId: destination.id,
        status: 401,
        message: "Missing YouTube access token.",
      },
    }
  }

  let liveChatId = params.liveChatId ?? null
  if (!liveChatId) {
    const resolved = await resolveActiveYouTubeLiveChatId(
      account.accessToken,
      destination.id,
      fetchImpl,
    )
    if (resolved.error) {
      return { ok: false, status: resolved.error.status, error: resolved.error }
    }
    liveChatId = resolved.liveChatId
  }

  if (!liveChatId) {
    return {
      ok: false,
      status: 404,
      error: {
        code: "not_found",
        platform: "youtube",
        destinationId: destination.id,
        status: 404,
        message: "No active YouTube live broadcast chat found for this channel.",
      },
    }
  }

  const response = await fetchImpl(
    `${YOUTUBE_LIVE_CHAT_API_BASE}/liveChat/messages?part=snippet`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${account.accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        snippet: {
          liveChatId,
          type: "textMessageEvent",
          textMessageDetails: {
            messageText: message,
          },
        },
      }),
      cache: "no-store",
    },
  )

  const data = (await response.json().catch(() => null)) as
    | (YouTubeLiveChatItem & YouTubeApiErrorBody)
    | null

  if (!response.ok) {
    const err = classifyYouTubeError(response.status, response.headers, data, destination.id)
    return { ok: false, status: err.status, error: err }
  }

  const nowMs = Date.now()
  const externalMessageId = data?.id?.trim() || `yt-reply-${nowMs}`
  const sentMessage: UnifiedChatMessage =
    (data ? mapYouTubeChatItem(data, destination) : null) ?? {
      id: buildDedupeKey("youtube", externalMessageId),
      source: "youtube",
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

export const youtubeChatAdapter: ChatProviderAdapter = {
  platform: "youtube",
  evaluateCapability: evaluateYouTubeCapability,
  fetchMessages: fetchYouTubeChatMessages,
  sendReply: sendYouTubeChatReply,
}
