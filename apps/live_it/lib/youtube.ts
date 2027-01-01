import type { NextRequest } from "next/server"

export const YOUTUBE_OAUTH_PROVIDER = "youtube-live"
export const YOUTUBE_OAUTH_SCOPE = "https://www.googleapis.com/auth/youtube"
export const YOUTUBE_STATE_COOKIE = "yt_oauth_state"

export type YouTubeErrorCode =
  | "live_not_enabled"
  | "no_channel"
  | "oauth_failed"
  | "stream_key_failed"
  | "access_denied"

export class YouTubeApiError extends Error {
  readonly code: YouTubeErrorCode

  constructor(code: YouTubeErrorCode, message: string) {
    super(message)
    this.name = "YouTubeApiError"
    this.code = code
  }
}

export interface YouTubeTokenResponse {
  access_token: string
  refresh_token?: string
  expires_in?: number
  scope?: string
  token_type?: string
  id_token?: string
}

export interface YouTubeChannelInfo {
  id: string
  title: string
  handle: string
}

export type YouTubePrivacyStatus = "public" | "unlisted" | "private"

const YOUTUBE_PRIVACY_STATUSES: ReadonlySet<string> = new Set([
  "public",
  "unlisted",
  "private",
])

export function isYouTubePrivacyStatus(value: unknown): value is YouTubePrivacyStatus {
  return typeof value === "string" && YOUTUBE_PRIVACY_STATUSES.has(value)
}

export interface YouTubeStreamInfo {
  streamId: string
  streamKey: string
  ingestionAddress: string
}

export interface YouTubeBroadcastInfo {
  broadcastId: string
  watchUrl: string
  privacyStatus: YouTubePrivacyStatus
  streamId: string
}

function getGoogleOAuthConfig() {
  const clientId = process.env.GOOGLE_CLIENT_ID
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET

  if (!clientId || !clientSecret) {
    throw new YouTubeApiError(
      "oauth_failed",
      "Google OAuth credentials are not configured on the server.",
    )
  }

  return { clientId, clientSecret }
}

export function getRequestOrigin(request: NextRequest): string {
  const forwardedHost = request.headers.get("x-forwarded-host")
  if (forwardedHost) {
    const forwardedProto =
      request.headers.get("x-forwarded-proto") ||
      (forwardedHost.startsWith("localhost") || forwardedHost.startsWith("127.0.0.1")
        ? "http"
        : "https")
    return `${forwardedProto}://${forwardedHost}`
  }
  return request.nextUrl.origin
}

export function getYouTubeCallbackUrl(origin: string): string {
  return `${origin}/api/oauth/youtube/callback`
}

export function buildYouTubeAuthUrl({
  origin,
  state,
}: {
  origin: string
  state: string
}): string {
  const { clientId } = getGoogleOAuthConfig()
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getYouTubeCallbackUrl(origin),
    response_type: "code",
    scope: YOUTUBE_OAUTH_SCOPE,
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  })
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
}

export async function exchangeYouTubeCode({
  code,
  origin,
}: {
  code: string
  origin: string
}): Promise<YouTubeTokenResponse> {
  const { clientId, clientSecret } = getGoogleOAuthConfig()

  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: getYouTubeCallbackUrl(origin),
    grant_type: "authorization_code",
  })

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  })

  const data = (await response.json().catch(() => null)) as
    | (YouTubeTokenResponse & { error?: string; error_description?: string })
    | null

  if (!response.ok || !data?.access_token) {
    console.error("[YouTube oauth2/token]", {
      status: response.status,
      error: data?.error,
      errorDescription: data?.error_description,
      hasAccessToken: Boolean(data?.access_token),
    })
    throw new YouTubeApiError(
      "oauth_failed",
      data?.error_description || data?.error || "Failed to exchange authorization code for tokens.",
    )
  }

  return data
}

export async function refreshYouTubeAccessToken(
  refreshToken: string,
): Promise<YouTubeTokenResponse> {
  const { clientId, clientSecret } = getGoogleOAuthConfig()

  const body = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: "refresh_token",
  })

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  })

  const data = (await response.json().catch(() => null)) as
    | (YouTubeTokenResponse & { error?: string; error_description?: string })
    | null

  if (!response.ok || !data?.access_token) {
    console.error("[YouTube oauth2/token refresh]", {
      status: response.status,
      error: data?.error,
      errorDescription: data?.error_description,
      hasAccessToken: Boolean(data?.access_token),
    })
    throw new YouTubeApiError(
      "oauth_failed",
      data?.error_description ||
        data?.error ||
        "Failed to refresh YouTube access token. Please reconnect your YouTube account.",
    )
  }

  return data
}

interface GoogleApiErrorPayload {
  error?: {
    code?: number
    message?: string
    errors?: Array<{
      reason?: string
      domain?: string
      message?: string
    }>
  }
}

function summarizeGoogleError(payload: GoogleApiErrorPayload | null) {
  return {
    code: payload?.error?.code,
    message: payload?.error?.message,
    reasons: payload?.error?.errors?.map((e) => e.reason).filter(Boolean) ?? [],
  }
}

function isLiveStreamingNotEnabled(status: number, payload: GoogleApiErrorPayload | null): boolean {
  if (status !== 403 && status !== 400) return false
  const reasons = payload?.error?.errors?.map((e) => e.reason?.toLowerCase() ?? "") ?? []
  if (
    reasons.some(
      (r) =>
        r === "livestreamingnotenabled" ||
        r === "live_streaming_not_enabled" ||
        r === "livepermissionblocked" ||
        r === "insufficientlivepermissions",
    )
  ) {
    return true
  }
  const msg = (payload?.error?.message ?? "").toLowerCase()
  return (
    msg.includes("live streaming is not enabled") ||
    msg.includes("livestreamingnotenabled") ||
    msg.includes("not enabled for live streaming") ||
    msg.includes("blocked from live streaming") ||
    msg.includes("live streaming permission")
  )
}

export async function fetchYouTubeChannel(accessToken: string): Promise<YouTubeChannelInfo> {
  const response = await fetch(
    "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    },
  )

  const data = (await response.json().catch(() => null)) as
    | ({
        items?: Array<{
          id?: string
          snippet?: {
            title?: string
            customUrl?: string
          }
        }>
      } & GoogleApiErrorPayload)
    | null

  if (!response.ok) {
    console.error("[YouTube channels.list]", {
      status: response.status,
      ...summarizeGoogleError(data),
    })
    throw new YouTubeApiError(
      "oauth_failed",
      data?.error?.message || "Failed to fetch YouTube channel details.",
    )
  }

  const channel = data?.items?.[0]
  if (!channel?.id) {
    console.error("[YouTube channels.list] no channel", {
      status: response.status,
      itemCount: data?.items?.length ?? 0,
    })
    throw new YouTubeApiError(
      "no_channel",
      "No YouTube channel was found on this Google account.",
    )
  }

  const title = channel.snippet?.title?.trim() || "YouTube Channel"
  const rawCustomUrl = channel.snippet?.customUrl?.trim()
  let handle = title
  if (rawCustomUrl) {
    handle =
      rawCustomUrl.startsWith("@") || rawCustomUrl.startsWith("http")
        ? rawCustomUrl
        : `@${rawCustomUrl}`
  }

  return {
    id: channel.id,
    title,
    handle,
  }
}

interface YouTubeLiveStreamResource {
  id?: string
  snippet?: {
    title?: string
  }
  cdn?: {
    ingestionType?: string
    ingestionInfo?: {
      streamName?: string
      ingestionAddress?: string
    }
  }
  contentDetails?: {
    isReusable?: boolean
  }
  status?: {
    streamStatus?: string
  }
}

function extractStreamInfo(stream: YouTubeLiveStreamResource | undefined): YouTubeStreamInfo | null {
  const streamKey = stream?.cdn?.ingestionInfo?.streamName?.trim()
  if (!stream?.id || !streamKey) return null
  return {
    streamId: stream.id,
    streamKey,
    ingestionAddress:
      stream.cdn?.ingestionInfo?.ingestionAddress?.trim() || "rtmp://a.rtmp.youtube.com/live2",
  }
}

export async function fetchOrCreateReusableStreamKey(
  accessToken: string,
): Promise<YouTubeStreamInfo> {
  const listResponse = await fetch(
    "https://www.googleapis.com/youtube/v3/liveStreams?part=cdn,snippet,contentDetails,status&mine=true&maxResults=25",
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
    },
  )

  const listData = (await listResponse.json().catch(() => null)) as
    | ({ items?: YouTubeLiveStreamResource[] } & GoogleApiErrorPayload)
    | null

  if (!listResponse.ok) {
    console.error("[YouTube liveStreams.list]", {
      status: listResponse.status,
      ...summarizeGoogleError(listData),
    })
    if (isLiveStreamingNotEnabled(listResponse.status, listData)) {
      throw new YouTubeApiError(
        "live_not_enabled",
        "Live streaming is not enabled on this YouTube channel.",
      )
    }
    throw new YouTubeApiError(
      "stream_key_failed",
      listData?.error?.message || "Failed to list YouTube live streams.",
    )
  }

  const items = listData?.items ?? []
  const rtmpStreams = items.filter(
    (s) =>
      s.cdn?.ingestionType === "rtmp" &&
      Boolean(s.cdn?.ingestionInfo?.streamName?.trim()) &&
      s.status?.streamStatus !== "error",
  )

  const preferred =
    rtmpStreams.find(
      (s) =>
        s.contentDetails?.isReusable !== false &&
        (s.snippet?.title === "PermaRelay Default Stream" ||
          s.snippet?.title === "LiveIt Default Stream"),
    ) ??
    rtmpStreams.find((s) => s.contentDetails?.isReusable !== false) ??
    rtmpStreams[0]

  const existingInfo = extractStreamInfo(preferred)
  if (existingInfo) {
    return existingInfo
  }

  const createResponse = await fetch(
    "https://www.googleapis.com/youtube/v3/liveStreams?part=snippet,cdn,contentDetails",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        snippet: {
          title: "PermaRelay Default Stream",
          description: "Reusable RTMP stream key managed by PermaRelay",
        },
        cdn: {
          frameRate: "variable",
          ingestionType: "rtmp",
          resolution: "variable",
        },
        contentDetails: {
          isReusable: true,
        },
      }),
      cache: "no-store",
    },
  )

  const createData = (await createResponse.json().catch(() => null)) as
    | (YouTubeLiveStreamResource & GoogleApiErrorPayload)
    | null

  if (!createResponse.ok) {
    console.error("[YouTube liveStreams.insert]", {
      status: createResponse.status,
      ...summarizeGoogleError(createData),
    })
    if (isLiveStreamingNotEnabled(createResponse.status, createData)) {
      throw new YouTubeApiError(
        "live_not_enabled",
        "Live streaming is not enabled on this YouTube channel.",
      )
    }
    throw new YouTubeApiError(
      "stream_key_failed",
      createData?.error?.message || "Failed to create a reusable YouTube live stream.",
    )
  }

  const createdInfo = extractStreamInfo(createData ?? undefined)
  if (!createdInfo) {
    console.error("[YouTube stream key missing]", {
      status: createResponse.status,
      hasStreamId: Boolean(createData?.id),
      hasStreamKey: Boolean(createData?.cdn?.ingestionInfo?.streamName),
    })
    throw new YouTubeApiError(
      "stream_key_failed",
      "YouTube created a live stream but did not return an RTMP stream key.",
    )
  }

  return createdInfo
}

export async function createAndBindYouTubeBroadcast({
  accessToken,
  title,
  privacyStatus,
  streamId,
}: {
  accessToken: string
  title: string
  privacyStatus: YouTubePrivacyStatus
  streamId?: string
}): Promise<YouTubeBroadcastInfo> {
  const normalizedTitle = title.trim().slice(0, 100) || "Live Stream"
  const resolvedStreamId =
    streamId?.trim() || (await fetchOrCreateReusableStreamKey(accessToken)).streamId

  const insertResponse = await fetch(
    "https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status,contentDetails",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        snippet: {
          title: normalizedTitle,
          scheduledStartTime: new Date().toISOString(),
        },
        status: {
          privacyStatus,
        },
        contentDetails: {
          enableAutoStart: true,
          enableAutoStop: true,
        },
      }),
      cache: "no-store",
    },
  )

  const insertData = (await insertResponse.json().catch(() => null)) as
    | ({ id?: string } & GoogleApiErrorPayload)
    | null

  if (!insertResponse.ok) {
    console.error("[YouTube liveBroadcasts.insert]", {
      status: insertResponse.status,
      error: summarizeGoogleError(insertData),
    })
    if (isLiveStreamingNotEnabled(insertResponse.status, insertData)) {
      throw new YouTubeApiError(
        "live_not_enabled",
        "Live streaming is not enabled on this YouTube channel.",
      )
    }
    throw new YouTubeApiError(
      "stream_key_failed",
      insertData?.error?.message || "Failed to create YouTube live broadcast.",
    )
  }

  const broadcastId = insertData?.id?.trim()
  if (!broadcastId) {
    console.error("[YouTube liveBroadcasts.insert] missing id", {
      status: insertResponse.status,
      hasBroadcastId: false,
    })
    throw new YouTubeApiError(
      "stream_key_failed",
      "YouTube created a live broadcast but did not return a broadcast ID.",
    )
  }

  const bindUrl = `https://www.googleapis.com/youtube/v3/liveBroadcasts/bind?id=${encodeURIComponent(
    broadcastId,
  )}&part=id,contentDetails&streamId=${encodeURIComponent(resolvedStreamId)}`

  const bindResponse = await fetch(bindUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  })

  const bindData = (await bindResponse.json().catch(() => null)) as
    | ({ id?: string } & GoogleApiErrorPayload)
    | null

  if (!bindResponse.ok) {
    console.error("[YouTube liveBroadcasts.bind]", {
      status: bindResponse.status,
      error: summarizeGoogleError(bindData),
    })
    if (isLiveStreamingNotEnabled(bindResponse.status, bindData)) {
      throw new YouTubeApiError(
        "live_not_enabled",
        "Live streaming is not enabled on this YouTube channel.",
      )
    }
    throw new YouTubeApiError(
      "stream_key_failed",
      bindData?.error?.message || "Failed to bind YouTube live broadcast to stream.",
    )
  }

  return {
    broadcastId,
    watchUrl: `https://youtube.com/watch?v=${broadcastId}`,
    privacyStatus,
    streamId: resolvedStreamId,
  }
}
