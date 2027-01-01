import { dedupeMessages } from "./dedupe"
import { sanitizeAuthorName, sanitizeChatMessage, sanitizeReplyInput } from "./sanitize"
import { twitchChatAdapter } from "./twitch-chat"
import type {
  ChatAccountCredential,
  ChatDestinationCapability,
  ChatDestinationRecord,
  ChatPlatform,
  ChatPlatformError,
  ChatProviderAdapter,
  ChatReplyResult,
  UnifiedChatFeedResponse,
  UnifiedChatMessage,
} from "./types"
import { youtubeChatAdapter } from "./youtube-chat"

export const DEFAULT_CHAT_ADAPTERS: Record<ChatPlatform, ChatProviderAdapter> = {
  youtube: youtubeChatAdapter,
  twitch: twitchChatAdapter,
}

const YOUTUBE_PROVIDERS = new Set(["youtube-live", "youtube", "google"])
const TWITCH_PROVIDERS = new Set(["twitch", "twitch-live"])

export function isSupportedChatPlatform(platform: string): platform is ChatPlatform {
  return platform === "youtube" || platform === "twitch"
}

export function findAccountForPlatform(
  accounts: readonly ChatAccountCredential[],
  userId: string,
  platform: ChatPlatform,
): ChatAccountCredential | null {
  const owned = accounts.filter((acc) => acc.userId === userId)

  if (platform === "youtube") {
    return (
      owned.find((acc) => acc.provider === "youtube-live") ??
      owned.find((acc) => YOUTUBE_PROVIDERS.has(acc.provider)) ??
      null
    )
  }

  return (
    owned.find((acc) => acc.provider === "twitch") ??
    owned.find((acc) => TWITCH_PROVIDERS.has(acc.provider)) ??
    null
  )
}

export function buildDestinationCapabilities(params: {
  userId: string
  destinations: readonly ChatDestinationRecord[]
  accounts: readonly ChatAccountCredential[]
  liveChatIds?: Record<string, string | null | undefined>
  adapters?: Partial<Record<ChatPlatform, ChatProviderAdapter>>
  nowMs?: number
}): ChatDestinationCapability[] {
  const {
    userId,
    destinations,
    accounts,
    liveChatIds = {},
    adapters = DEFAULT_CHAT_ADAPTERS,
    nowMs = Date.now(),
  } = params

  const ownedDestinations = destinations.filter(
    (dest) => dest.userId === userId && isSupportedChatPlatform(dest.platform),
  )

  return ownedDestinations.map((destination) => {
    const platform = destination.platform as ChatPlatform
    const adapter = adapters[platform] ?? DEFAULT_CHAT_ADAPTERS[platform]
    const account = findAccountForPlatform(accounts, userId, platform)

    return adapter.evaluateCapability({
      destination,
      account,
      liveChatId: liveChatIds[destination.id] ?? null,
      nowMs,
    })
  })
}

function normalizeMessage(msg: UnifiedChatMessage): UnifiedChatMessage {
  return {
    ...msg,
    author: {
      ...msg.author,
      displayName: sanitizeAuthorName(msg.author.displayName),
    },
    message: sanitizeChatMessage(msg.message),
  }
}

export async function aggregateUnifiedChat(params: {
  userId: string
  destinations: readonly ChatDestinationRecord[]
  accounts: readonly ChatAccountCredential[]
  cursors?: Record<string, string | undefined>
  liveChatIds?: Record<string, string | null | undefined>
  adapters?: Partial<Record<ChatPlatform, ChatProviderAdapter>>
  fetchImpl?: typeof fetch
  nowMs?: number
}): Promise<UnifiedChatFeedResponse> {
  const {
    userId,
    destinations,
    accounts,
    cursors = {},
    liveChatIds = {},
    adapters = DEFAULT_CHAT_ADAPTERS,
    fetchImpl,
    nowMs = Date.now(),
  } = params

  // Strict account isolation: never inspect destinations or accounts of other users.
  const ownedDestinations = destinations.filter(
    (dest) => dest.userId === userId && isSupportedChatPlatform(dest.platform),
  )

  const capabilities = buildDestinationCapabilities({
    userId,
    destinations: ownedDestinations,
    accounts,
    liveChatIds,
    adapters,
    nowMs,
  })

  const capabilityMap = new Map(capabilities.map((cap) => [cap.destinationId, cap]))
  const rawMessages: UnifiedChatMessage[] = []
  const errors: ChatPlatformError[] = []
  const nextCursors: Record<string, string> = {}
  let nextPollMs = 5000

  const fetchTasks = ownedDestinations.map(async (destination) => {
    const platform = destination.platform as ChatPlatform
    const cap = capabilityMap.get(destination.id)
    if (!cap || !cap.canRead) {
      return
    }

    const account = findAccountForPlatform(accounts, userId, platform)
    if (!account) {
      return
    }

    const adapter = adapters[platform] ?? DEFAULT_CHAT_ADAPTERS[platform]
    const result = await adapter.fetchMessages({
      destination,
      account,
      cursor: cursors[destination.id],
      liveChatId: liveChatIds[destination.id] ?? undefined,
      fetchImpl,
    })

    if (result.liveChatId) {
      cap.liveChatId = result.liveChatId
    }

    if (result.nextCursor) {
      nextCursors[destination.id] = result.nextCursor
    }

    if (typeof result.nextPollMs === "number" && result.nextPollMs > 0) {
      nextPollMs = Math.max(nextPollMs, result.nextPollMs)
    }

    if (result.error) {
      errors.push(result.error)
      if (result.error.code === "auth_expired") {
        cap.canRead = false
        cap.canReply = false
        cap.readOnlyReason = "token_expired"
        cap.readOnlyMessage = result.error.message
      } else if (result.error.code === "rate_limited" && result.error.retryAfterMs) {
        nextPollMs = Math.max(nextPollMs, result.error.retryAfterMs)
      }
    }

    for (const msg of result.messages) {
      rawMessages.push(normalizeMessage(msg))
    }
  })

  await Promise.allSettled(fetchTasks)

  const { messages } = dedupeMessages(rawMessages)

  return {
    messages,
    destinations: capabilities,
    errors,
    nextPollMs,
    cursors: nextCursors,
    fetchedAt: new Date(nowMs).toISOString(),
  }
}

export async function routeChatReply(params: {
  userId: string
  destinationId: string
  message: string
  liveChatId?: string
  destinations: readonly ChatDestinationRecord[]
  accounts: readonly ChatAccountCredential[]
  adapters?: Partial<Record<ChatPlatform, ChatProviderAdapter>>
  fetchImpl?: typeof fetch
  nowMs?: number
}): Promise<ChatReplyResult> {
  const {
    userId,
    destinationId,
    message,
    liveChatId,
    destinations,
    accounts,
    adapters = DEFAULT_CHAT_ADAPTERS,
    fetchImpl,
    nowMs = Date.now(),
  } = params

  const sanitizedReply = sanitizeReplyInput(message)
  if (!sanitizedReply.ok) {
    return {
      ok: false,
      status: 400,
      destinationId,
      canReply: false,
      code: "invalid_request",
      error: sanitizedReply.error,
    }
  }

  // Strict account isolation: destination MUST belong to the authenticated userId.
  const destination = destinations.find(
    (d) => d.id === destinationId && d.userId === userId,
  )

  if (!destination) {
    return {
      ok: false,
      status: 404,
      destinationId,
      canReply: false,
      code: "not_found",
      error: "Selected destination was not found for this account.",
    }
  }

  if (!isSupportedChatPlatform(destination.platform)) {
    return {
      ok: false,
      status: 403,
      destinationId: destination.id,
      canReply: false,
      readOnlyReason: "unsupported_platform",
      code: "read_only",
      error: `Live chat replies are not supported for platform "${destination.platform}".`,
    }
  }

  const platform: ChatPlatform = destination.platform
  const adapter = adapters[platform] ?? DEFAULT_CHAT_ADAPTERS[platform]
  const account = findAccountForPlatform(accounts, userId, platform)

  const capability = adapter.evaluateCapability({
    destination,
    account,
    liveChatId: liveChatId ?? null,
    nowMs,
  })

  if (!capability.canReply || !account) {
    return {
      ok: false,
      status: capability.readOnlyReason === "token_expired" ? 401 : 403,
      destinationId: destination.id,
      platform,
      canReply: false,
      readOnlyReason: capability.readOnlyReason ?? "missing_oauth",
      code: capability.readOnlyReason === "token_expired" ? "auth_expired" : "read_only",
      error:
        capability.readOnlyMessage ??
        "Replies are unavailable for this destination (read-only mode).",
    }
  }

  // Route strictly and exclusively to the selected destination's adapter.
  const sendResult = await adapter.sendReply({
    destination,
    account,
    message: sanitizedReply.text,
    liveChatId,
    fetchImpl,
  })

  if (!sendResult.ok) {
    const err = sendResult.error
    const isAuthExpired = err?.code === "auth_expired" || sendResult.status === 401
    const isRateLimited = err?.code === "rate_limited" || sendResult.status === 429

    return {
      ok: false,
      status: sendResult.status,
      destinationId: destination.id,
      platform,
      canReply: !isAuthExpired && err?.code !== "forbidden",
      readOnlyReason: isAuthExpired
        ? "token_expired"
        : err?.code === "forbidden"
          ? "missing_scope"
          : null,
      code: err?.code ?? "provider_error",
      error: err?.message ?? "Failed to send chat reply.",
      ...(isRateLimited && err?.retryAfterMs ? { retryAfterMs: err.retryAfterMs } : {}),
    }
  }

  return {
    ok: true,
    status: 200,
    destinationId: destination.id,
    platform,
    canReply: true,
    readOnlyReason: null,
    sentMessage: sendResult.sentMessage
      ? normalizeMessage(sendResult.sentMessage)
      : undefined,
  }
}
