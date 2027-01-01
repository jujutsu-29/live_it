import type { NextRequest } from "next/server"

export const TWITCH_OAUTH_PROVIDER = "twitch-live"
export const TWITCH_OAUTH_SCOPE = "channel:read:stream_key"
export const TWITCH_STATE_COOKIE = "twitch_oauth_state"
export const TWITCH_RTMP_URL = "rtmps://live.twitch.tv/app"

export type TwitchErrorCode =
  | "not_configured"
  | "access_denied"
  | "oauth_failed"
  | "no_channel"
  | "stream_key_failed"

export class TwitchApiError extends Error {
  readonly code: TwitchErrorCode

  constructor(code: TwitchErrorCode, message: string) {
    super(message)
    this.name = "TwitchApiError"
    this.code = code
  }
}

export interface TwitchTokenResponse {
  access_token: string
  refresh_token?: string
  expires_in?: number
  scope?: string[] | string
  token_type?: string
}

export interface TwitchUserInfo {
  id: string
  login: string
  displayName: string
}

export interface TwitchStreamKeyInfo {
  streamKey: string
  rtmpUrl: string
}

export function isTwitchOAuthConfigured(): boolean {
  return Boolean(process.env.TWITCH_CLIENT_ID && process.env.TWITCH_CLIENT_SECRET)
}

function getTwitchOAuthConfig() {
  const clientId = process.env.TWITCH_CLIENT_ID
  const clientSecret = process.env.TWITCH_CLIENT_SECRET

  if (!clientId || !clientSecret) {
    throw new TwitchApiError(
      "not_configured",
      "Twitch OAuth credentials are not configured on the server.",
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

export function getTwitchCallbackUrl(origin: string): string {
  return `${origin}/api/oauth/twitch/callback`
}

export function buildTwitchAuthUrl({
  origin,
  state,
}: {
  origin: string
  state: string
}): string {
  const { clientId } = getTwitchOAuthConfig()
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getTwitchCallbackUrl(origin),
    response_type: "code",
    scope: TWITCH_OAUTH_SCOPE,
    state,
  })
  return `https://id.twitch.tv/oauth2/authorize?${params.toString()}`
}

interface TwitchErrorPayload {
  error?: string
  status?: number
  message?: string
}

function summarizeTwitchError(payload: TwitchErrorPayload | null) {
  return {
    error: payload?.error,
    errorStatus: payload?.status,
    message: payload?.message,
  }
}

export async function exchangeTwitchCode({
  code,
  origin,
}: {
  code: string
  origin: string
}): Promise<TwitchTokenResponse> {
  const { clientId, clientSecret } = getTwitchOAuthConfig()

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    grant_type: "authorization_code",
    redirect_uri: getTwitchCallbackUrl(origin),
  })

  const response = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
    cache: "no-store",
  })

  const data = (await response.json().catch(() => null)) as
    | (TwitchTokenResponse & TwitchErrorPayload)
    | null

  if (!response.ok || !data?.access_token) {
    console.error("[Twitch oauth2/token]", {
      status: response.status,
      ...summarizeTwitchError(data),
      hasAccessToken: Boolean(data?.access_token),
    })
    throw new TwitchApiError(
      "oauth_failed",
      data?.message || data?.error || "Failed to exchange Twitch authorization code for tokens.",
    )
  }

  return data
}

export async function fetchTwitchUser(accessToken: string): Promise<TwitchUserInfo> {
  const { clientId } = getTwitchOAuthConfig()

  const response = await fetch("https://api.twitch.tv/helix/users", {
    headers: {
      "Client-Id": clientId,
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  })

  const data = (await response.json().catch(() => null)) as
    | ({
        data?: Array<{
          id?: string
          login?: string
          display_name?: string
        }>
      } & TwitchErrorPayload)
    | null

  if (!response.ok) {
    console.error("[Twitch helix/users]", {
      status: response.status,
      ...summarizeTwitchError(data),
    })
    throw new TwitchApiError(
      "oauth_failed",
      data?.message || data?.error || "Failed to fetch Twitch user details.",
    )
  }

  const user = data?.data?.[0]
  if (!user?.id || !user?.login) {
    console.error("[Twitch helix/users] no channel", {
      status: response.status,
      itemCount: data?.data?.length ?? 0,
    })
    throw new TwitchApiError(
      "no_channel",
      "No Twitch channel was found on this account.",
    )
  }

  return {
    id: user.id,
    login: user.login,
    displayName: user.display_name?.trim() || user.login,
  }
}

export async function fetchTwitchStreamKey(
  accessToken: string,
  broadcasterId: string,
): Promise<TwitchStreamKeyInfo> {
  const { clientId } = getTwitchOAuthConfig()
  const url = `https://api.twitch.tv/helix/streams/key?broadcaster_id=${encodeURIComponent(broadcasterId)}`

  const response = await fetch(url, {
    headers: {
      "Client-Id": clientId,
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  })

  const data = (await response.json().catch(() => null)) as
    | ({
        data?: Array<{
          stream_key?: string
        }>
      } & TwitchErrorPayload)
    | null

  if (!response.ok) {
    console.error("[Twitch helix/streams/key]", {
      status: response.status,
      ...summarizeTwitchError(data),
    })
    throw new TwitchApiError(
      "stream_key_failed",
      data?.message || data?.error || "Failed to fetch Twitch RTMP stream key.",
    )
  }

  const streamKey = data?.data?.[0]?.stream_key?.trim()
  if (!streamKey) {
    console.error("[Twitch helix/streams/key] missing stream key", {
      status: response.status,
      hasStreamKey: false,
      itemCount: data?.data?.length ?? 0,
    })
    throw new TwitchApiError(
      "stream_key_failed",
      "Twitch did not return an RTMP stream key for this channel.",
    )
  }

  return {
    streamKey,
    rtmpUrl: TWITCH_RTMP_URL,
  }
}
