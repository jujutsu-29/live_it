import assert from "node:assert/strict"
import test from "node:test"

const {
  TWITCH_OAUTH_PROVIDER,
  TWITCH_OAUTH_SCOPE,
  TWITCH_RTMP_URL,
  TWITCH_STATE_COOKIE,
  TwitchApiError,
  buildTwitchAuthUrl,
  exchangeTwitchCode,
  fetchTwitchStreamKey,
  fetchTwitchUser,
  getTwitchCallbackUrl,
  isTwitchOAuthConfigured,
} = await import("../twitch.ts")

function withEnv(vars, fn) {
  const previous = {}
  for (const [key, value] of Object.entries(vars)) {
    previous[key] = process.env[key]
    if (value === undefined) {
      delete process.env[key]
    } else {
      process.env[key] = value
    }
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) {
          delete process.env[key]
        } else {
          process.env[key] = value
        }
      }
    })
}

async function withMockedFetchAndErrors(fetchImpl, fn) {
  const originalFetch = globalThis.fetch
  const originalConsoleError = console.error
  const errorLogs = []
  globalThis.fetch = fetchImpl
  console.error = (...args) => {
    errorLogs.push(args)
  }
  try {
    return await fn(errorLogs)
  } finally {
    globalThis.fetch = originalFetch
    console.error = originalConsoleError
  }
}

test("exports expected Twitch OAuth constants", () => {
  assert.equal(TWITCH_OAUTH_PROVIDER, "twitch-live")
  assert.equal(TWITCH_OAUTH_SCOPE, "channel:read:stream_key")
  assert.equal(TWITCH_STATE_COOKIE, "twitch_oauth_state")
  assert.equal(TWITCH_RTMP_URL, "rtmps://live.twitch.tv/app")
})

test("isTwitchOAuthConfigured reflects TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET", async () => {
  await withEnv({ TWITCH_CLIENT_ID: undefined, TWITCH_CLIENT_SECRET: undefined }, () => {
    assert.equal(isTwitchOAuthConfigured(), false)
  })
  await withEnv({ TWITCH_CLIENT_ID: "cid", TWITCH_CLIENT_SECRET: undefined }, () => {
    assert.equal(isTwitchOAuthConfigured(), false)
  })
  await withEnv({ TWITCH_CLIENT_ID: "cid", TWITCH_CLIENT_SECRET: "csecret" }, () => {
    assert.equal(isTwitchOAuthConfigured(), true)
  })
})

test("getTwitchCallbackUrl and buildTwitchAuthUrl construct valid authorize URL", async () => {
  assert.equal(
    getTwitchCallbackUrl("https://app.example.com"),
    "https://app.example.com/api/oauth/twitch/callback",
  )

  await withEnv({ TWITCH_CLIENT_ID: undefined, TWITCH_CLIENT_SECRET: undefined }, () => {
    assert.throws(
      () => buildTwitchAuthUrl({ origin: "https://app.example.com", state: "state_123" }),
      (err) => err instanceof TwitchApiError && err.code === "not_configured",
    )
  })

  await withEnv({ TWITCH_CLIENT_ID: "twitch_client_123", TWITCH_CLIENT_SECRET: "secret_xyz" }, () => {
    const raw = buildTwitchAuthUrl({ origin: "https://app.example.com", state: "csrf_state_abc" })
    const url = new URL(raw)
    assert.equal(url.origin, "https://id.twitch.tv")
    assert.equal(url.pathname, "/oauth2/authorize")
    assert.equal(url.searchParams.get("client_id"), "twitch_client_123")
    assert.equal(
      url.searchParams.get("redirect_uri"),
      "https://app.example.com/api/oauth/twitch/callback",
    )
    assert.equal(url.searchParams.get("response_type"), "code")
    assert.equal(url.searchParams.get("scope"), "channel:read:stream_key")
    assert.equal(url.searchParams.get("state"), "csrf_state_abc")
  })
})

test("exchangeTwitchCode posts form-encoded payload and returns tokens", async () => {
  await withEnv({ TWITCH_CLIENT_ID: "twitch_cid", TWITCH_CLIENT_SECRET: "super_secret_val" }, async () => {
    let captured = null
    await withMockedFetchAndErrors(
      async (url, init) => {
        captured = { url: String(url), init }
        return new Response(
          JSON.stringify({
            access_token: "tok_access_secret",
            refresh_token: "tok_refresh_secret",
            expires_in: 14400,
            scope: ["channel:read:stream_key"],
            token_type: "bearer",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      },
      async (errorLogs) => {
        const result = await exchangeTwitchCode({
          code: "auth_code_secret",
          origin: "https://app.example.com",
        })
        assert.equal(captured.url, "https://id.twitch.tv/oauth2/token")
        assert.equal(captured.init.method, "POST")
        const params = new URLSearchParams(captured.init.body)
        assert.equal(params.get("client_id"), "twitch_cid")
        assert.equal(params.get("client_secret"), "super_secret_val")
        assert.equal(params.get("code"), "auth_code_secret")
        assert.equal(params.get("grant_type"), "authorization_code")
        assert.equal(
          params.get("redirect_uri"),
          "https://app.example.com/api/oauth/twitch/callback",
        )
        assert.equal(result.access_token, "tok_access_secret")
        assert.equal(result.refresh_token, "tok_refresh_secret")
        assert.equal(errorLogs.length, 0)
      },
    )
  })
})

test("exchangeTwitchCode maps failures to oauth_failed without logging secrets", async () => {
  await withEnv({ TWITCH_CLIENT_ID: "twitch_cid", TWITCH_CLIENT_SECRET: "super_secret_val" }, async () => {
    await withMockedFetchAndErrors(
      async () =>
        new Response(
          JSON.stringify({
            status: 400,
            message: "Invalid authorization code",
            error: "Bad Request",
          }),
          { status: 400, headers: { "content-type": "application/json" } },
        ),
      async (errorLogs) => {
        await assert.rejects(
          () =>
            exchangeTwitchCode({
              code: "raw_auth_code_do_not_log",
              origin: "https://app.example.com",
            }),
          (err) => err instanceof TwitchApiError && err.code === "oauth_failed",
        )
        assert.equal(errorLogs.length, 1)
        const serialized = JSON.stringify(errorLogs)
        assert.equal(serialized.includes("raw_auth_code_do_not_log"), false)
        assert.equal(serialized.includes("super_secret_val"), false)
      },
    )
  })
})

test("fetchTwitchUser sends Client-Id and Bearer token and handles missing user safely", async () => {
  await withEnv({ TWITCH_CLIENT_ID: "twitch_cid", TWITCH_CLIENT_SECRET: "super_secret_val" }, async () => {
    let capturedHeaders = null
    let capturedUrl = null
    await withMockedFetchAndErrors(
      async (url, init) => {
        capturedUrl = String(url)
        capturedHeaders = init.headers
        return new Response(
          JSON.stringify({
            data: [{ id: "123456", login: "streamer_one", display_name: "Streamer One" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      },
      async () => {
        const user = await fetchTwitchUser("access_tok_secret_value")
        assert.equal(capturedUrl, "https://api.twitch.tv/helix/users")
        assert.equal(capturedHeaders["Client-Id"], "twitch_cid")
        assert.equal(capturedHeaders.Authorization, "Bearer access_tok_secret_value")
        assert.deepEqual(user, {
          id: "123456",
          login: "streamer_one",
          displayName: "Streamer One",
        })
      },
    )

    await withMockedFetchAndErrors(
      async () =>
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      async (errorLogs) => {
        await assert.rejects(
          () => fetchTwitchUser("access_tok_secret_value"),
          (err) => err instanceof TwitchApiError && err.code === "no_channel",
        )
        assert.equal(errorLogs.length, 1)
        assert.equal(JSON.stringify(errorLogs).includes("access_tok_secret_value"), false)
      },
    )
  })
})

test("fetchTwitchStreamKey fetches RTMP stream key and never logs secrets on error", async () => {
  await withEnv({ TWITCH_CLIENT_ID: "twitch_cid", TWITCH_CLIENT_SECRET: "super_secret_val" }, async () => {
    let capturedUrl = null
    let capturedHeaders = null
    await withMockedFetchAndErrors(
      async (url, init) => {
        capturedUrl = String(url)
        capturedHeaders = init.headers
        return new Response(
          JSON.stringify({
            data: [{ stream_key: "live_123456_secretkey" }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )
      },
      async () => {
        const info = await fetchTwitchStreamKey("access_tok_secret_value", "123456")
        assert.equal(capturedUrl, "https://api.twitch.tv/helix/streams/key?broadcaster_id=123456")
        assert.equal(capturedHeaders["Client-Id"], "twitch_cid")
        assert.equal(capturedHeaders.Authorization, "Bearer access_tok_secret_value")
        assert.deepEqual(info, {
          streamKey: "live_123456_secretkey",
          rtmpUrl: "rtmps://live.twitch.tv/app",
        })
      },
    )

    await withMockedFetchAndErrors(
      async () =>
        new Response(
          JSON.stringify({
            error: "Unauthorized",
            status: 401,
            message: "Missing scope channel:read:stream_key",
          }),
          { status: 401, headers: { "content-type": "application/json" } },
        ),
      async (errorLogs) => {
        await assert.rejects(
          () => fetchTwitchStreamKey("access_tok_do_not_log", "123456"),
          (err) => err instanceof TwitchApiError && err.code === "stream_key_failed",
        )
        assert.equal(errorLogs.length, 1)
        const serialized = JSON.stringify(errorLogs)
        assert.equal(serialized.includes("access_tok_do_not_log"), false)
        assert.equal(serialized.includes("live_123456_secretkey"), false)
      },
    )

    await withMockedFetchAndErrors(
      async () =>
        new Response(JSON.stringify({ data: [{}] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
      async (errorLogs) => {
        await assert.rejects(
          () => fetchTwitchStreamKey("access_tok_do_not_log", "123456"),
          (err) => err instanceof TwitchApiError && err.code === "stream_key_failed",
        )
        assert.equal(errorLogs.length, 1)
        assert.equal(JSON.stringify(errorLogs).includes("access_tok_do_not_log"), false)
      },
    )
  })
})
