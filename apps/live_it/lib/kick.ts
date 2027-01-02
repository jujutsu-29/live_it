import crypto from "node:crypto"
import type { NextRequest } from "next/server"

export const KICK_OAUTH_PROVIDER = "kick-live"
export const KICK_OAUTH_SCOPE = "user:read channel:read streamkey:read"
export const KICK_STATE_COOKIE = "kick_oauth_state"
export const KICK_PKCE_COOKIE = "kick_oauth_verifier"
export const KICK_DEFAULT_RTMP_URL =
  "rtmps://fa723fc1b171.global-contribute.live-video.net/app"

export type KickErrorCode =
  | "not_configured"
  | "access_denied"
  | "oauth_failed"
  | "no_channel"
  | "stream_key_failed"
  | "destination_limit"

export class KickApiError extends Error {
  readonly code: KickErrorCode

  constructor(code: KickErrorCode, message: string) {
    super(message)
    this.name = "KickApiError"
    this.code = code
  }
}

export interface KickTokenResponse {
  access_token: string
  refresh_token?: string
  expires_in?: number
  scope?: string
  token_type?: string
}

export interface KickUserInfo {
  id: string
  username: string
  displayName: string
}

export interface KickStreamKeyInfo {
  streamKey: string
  rtmpUrl: string
}

export function isKickOAuthConfigured(): boolean {
  return Boolean(process.env.KICK_CLIENT_ID && process.env.KICK_CLIENT_SECRET)
}

function getKickOAuthConfig() {
  const clientId = process.env.KICK_CLIENT_ID
  const clientSecret = process.env.KICK_CLIENT_SECRET

  if (!clientId || !clientSecret) {
    throw new KickApiError(
      "not_configured",
      "Kick OAuth credentials are not configured on the server.",
    )
  }

  return { clientId, clientSecret }
}

export function generatePkceVerifier(): string {
  return crypto.randomBytes(32).toString("base64url")
}

export function derivePkceChallenge(verifier: string): string {
  return crypto.createHash("sha256").update(verifier, "ascii").digest("base64url")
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

export function getKickCallbackUrl(origin: string): string {
  return `${origin}/api/oauth/kick/callback`
}

export function buildKickAuthUrl({
  origin,
  state,
  codeChallenge,
}: {
  origin: string
  state: string
  codeChallenge: string
}): string {
  const { clientId } = getKickOAuthConfig()
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: getKickCallbackUrl(origin),
    response_type: "code",
    scope: KICK_OAUTH_SCOPE,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  })
  return `https://id.kick.com/oauth/authorize?${params.toString()}`
}

interface KickErrorPayload {
  error?: string
  error_description?: string
  message?: string
}

function summarizeKickError(payload: KickErrorPayload | null) {
  return {
    error: payload?.error,
    errorDescription: payload?.error_description,
    message: payload?.message,
  }
}

export async function exchangeKickCode({
  code,
  origin,
  codeVerifier,
}: {
  code: string
  origin: string
  codeVerifier: string
}): Promise<KickTokenResponse> {
  const { clientId, clientSecret } = getKickOAuthConfig()

  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    grant_type: "authorization_code",
    redirect_uri: getKickCallbackUrl(origin),
    code_verifier: codeVerifier,
  })

  const response = await fetch("https://id.kick.com/oauth/token", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Accept: "application/json",
    },
    body: body.toString(),
    cache: "no-store",
  })

  const data = (await response.json().catch(() => null)) as
    | (KickTokenResponse & KickErrorPayload)
    | null

  if (!response.ok || !data?.access_token) {
    console.error("[Kick oauth/token]", {
      status: response.status,
      ...summarizeKickError(data),
      hasAccessToken: Boolean(data?.access_token),
    })
    throw new KickApiError(
      "oauth_failed",
      data?.error_description ||
        data?.message ||
        data?.error ||
        "Failed to exchange Kick authorization code for tokens.",
    )
  }

  return data
}

interface KickUserApiItem {
  user_id?: number | string
  id?: number | string
  name?: string
  username?: string
  slug?: string
}

export async function fetchKickUser(accessToken: string): Promise<KickUserInfo> {
  const response = await fetch("https://api.kick.com/public/v1/users", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  })

  const payload = (await response.json().catch(() => null)) as
    | ({ data?: KickUserApiItem[] | KickUserApiItem } & KickErrorPayload)
    | null

  if (!response.ok) {
    console.error("[Kick public/v1/users]", {
      status: response.status,
      ...summarizeKickError(payload),
    })
    throw new KickApiError(
      "oauth_failed",
      payload?.message || "Failed to fetch authenticated Kick user.",
    )
  }

  const raw = Array.isArray(payload?.data) ? payload?.data[0] : payload?.data
  const rawId = raw?.user_id ?? raw?.id
  const username = (raw?.username ?? raw?.slug ?? raw?.name ?? "").trim()

  if (rawId === undefined || rawId === null || !username) {
    console.error("[Kick public/v1/users] missing user", {
      status: response.status,
      hasData: Boolean(raw),
    })
    throw new KickApiError(
      "no_channel",
      "No Kick channel was found on this Kick account.",
    )
  }

  return {
    id: String(rawId),
    username,
    displayName: (raw?.name ?? username).trim(),
  }
}

interface KickChannelApiItem {
  broadcaster_user_id?: number | string
  slug?: string
  stream?: {
    key?: string
    url?: string
  }
  stream_key?: string
  stream_url?: string
}

export async function fetchKickStreamKey(
  accessToken: string,
): Promise<KickStreamKeyInfo> {
  const response = await fetch("https://api.kick.com/public/v1/channels", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  })

  const payload = (await response.json().catch(() => null)) as
    | ({ data?: KickChannelApiItem[] | KickChannelApiItem } & KickErrorPayload)
    | null

  if (!response.ok) {
    console.error("[Kick public/v1/channels]", {
      status: response.status,
      ...summarizeKickError(payload),
    })
    throw new KickApiError(
      "stream_key_failed",
      payload?.message || "Failed to retrieve Kick RTMP stream key.",
    )
  }

  const channel = Array.isArray(payload?.data) ? payload?.data[0] : payload?.data
  const streamKey = (channel?.stream?.key ?? channel?.stream_key ?? "").trim()
  if (!streamKey) {
    console.error("[Kick public/v1/channels] missing stream key", {
      status: response.status,
      hasChannel: Boolean(channel),
      hasStreamKey: false,
    })
    throw new KickApiError(
      "stream_key_failed",
      "Kick did not return an RTMP stream key for this channel.",
    )
  }

  const candidateUrl = (channel?.stream?.url ?? channel?.stream_url ?? "").trim()
  let rtmpUrl = KICK_DEFAULT_RTMP_URL
  if (
    candidateUrl &&
    (candidateUrl.startsWith("rtmp://") || candidateUrl.startsWith("rtmps://"))
  ) {
    try {
      const parsed = new URL(candidateUrl)
      const cleanPath = parsed.pathname.replace(/\/+$/, "")
      rtmpUrl =
        cleanPath === "" || cleanPath === "/"
          ? `${parsed.protocol}//${parsed.host}/app`
          : candidateUrl.replace(/\/+$/, "")
    } catch {
      rtmpUrl = candidateUrl.replace(/\/+$/, "")
    }
  }

  return {
    streamKey,
    rtmpUrl,
  }
}
