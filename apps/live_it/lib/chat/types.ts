export type ChatPlatform = "youtube" | "twitch"

export type ReadOnlyReason =
  | "missing_oauth"
  | "missing_scope"
  | "token_expired"
  | "unsupported_platform"
  | "no_active_broadcast"
  | "destination_disabled"

export interface ChatAuthor {
  id: string
  displayName: string
  avatarUrl?: string | null
  isModerator?: boolean
  isOwner?: boolean
  isVerified?: boolean
}

export interface UnifiedChatMessage {
  /** Canonical deterministic key: `${source}:${externalMessageId}` */
  id: string
  source: ChatPlatform
  externalMessageId: string
  destinationId: string
  destinationLabel: string
  author: ChatAuthor
  /** Strictly sanitized plain-text message content */
  message: string
  /** ISO-8601 UTC timestamp */
  timestamp: string
  /** Epoch milliseconds used for deterministic chronological sorting */
  timestampMs: number
}

export interface ChatDestinationCapability {
  destinationId: string
  platform: ChatPlatform
  label: string
  isEnabled: boolean
  connected: boolean
  canRead: boolean
  canReply: boolean
  readOnlyReason: ReadOnlyReason | null
  readOnlyMessage: string | null
  channelId?: string | null
  liveChatId?: string | null
}

export type ChatErrorCode =
  | "rate_limited"
  | "auth_expired"
  | "forbidden"
  | "not_found"
  | "provider_error"
  | "read_only"

export interface ChatPlatformError {
  code: ChatErrorCode
  platform: ChatPlatform
  destinationId: string
  status: number
  message: string
  retryAfterMs?: number
}

export interface UnifiedChatFeedResponse {
  messages: UnifiedChatMessage[]
  destinations: ChatDestinationCapability[]
  errors: ChatPlatformError[]
  nextPollMs: number
  cursors: Record<string, string>
  fetchedAt: string
}

export interface ChatReplyRequest {
  destinationId: string
  message: string
  liveChatId?: string
}

export interface ChatReplyResult {
  ok: boolean
  status: number
  destinationId: string
  platform?: ChatPlatform
  sentMessage?: UnifiedChatMessage
  canReply: boolean
  readOnlyReason?: ReadOnlyReason | null
  error?: string
  code?: ChatErrorCode | "invalid_request" | "unauthorized"
  retryAfterMs?: number
}

export interface ChatDestinationRecord {
  id: string
  userId: string
  platform: string
  label: string
  isEnabled: boolean
}

export interface ChatAccountCredential {
  userId: string
  provider: string
  providerAccountId: string
  accessToken: string | null
  refreshToken: string | null
  /** Unix timestamp in seconds, matching Prisma Account.expires_at */
  expiresAt: number | null
  scope: string | null
}

export interface ProviderFetchMessagesParams {
  destination: ChatDestinationRecord
  account: ChatAccountCredential
  cursor?: string
  liveChatId?: string
  fetchImpl?: typeof fetch
}

export interface ProviderFetchMessagesResult {
  messages: UnifiedChatMessage[]
  nextCursor?: string
  nextPollMs?: number
  liveChatId?: string | null
  error?: ChatPlatformError
}

export interface ProviderSendReplyParams {
  destination: ChatDestinationRecord
  account: ChatAccountCredential
  message: string
  liveChatId?: string
  fetchImpl?: typeof fetch
}

export interface ProviderSendReplyResult {
  ok: boolean
  status: number
  sentMessage?: UnifiedChatMessage
  error?: ChatPlatformError
}

export interface ChatProviderAdapter {
  platform: ChatPlatform
  evaluateCapability(params: {
    destination: ChatDestinationRecord
    account: ChatAccountCredential | null
    liveChatId?: string | null
    nowMs?: number
  }): ChatDestinationCapability
  fetchMessages(params: ProviderFetchMessagesParams): Promise<ProviderFetchMessagesResult>
  sendReply(params: ProviderSendReplyParams): Promise<ProviderSendReplyResult>
}
