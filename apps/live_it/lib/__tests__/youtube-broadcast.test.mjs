import assert from "node:assert/strict"
import test from "node:test"

const {
  YouTubeApiError,
  createAndBindYouTubeBroadcast,
  isYouTubePrivacyStatus,
  refreshYouTubeAccessToken,
} = await import("../youtube.ts")

function createJsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return body
    },
  }
}

function captureConsoleErrors(fn) {
  const originalError = console.error
  const logged = []
  console.error = (...args) => {
    logged.push(args)
  }
  return Promise.resolve()
    .then(fn)
    .then(
      (result) => {
        console.error = originalError
        return { result, logged }
      },
      (err) => {
        console.error = originalError
        err.__logged = logged
        throw err
      },
    )
}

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

function withMockFetch(handler, fn) {
  const originalFetch = globalThis.fetch
  globalThis.fetch = handler
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      globalThis.fetch = originalFetch
    })
}

test("isYouTubePrivacyStatus validates allowed privacy values", () => {
  assert.equal(isYouTubePrivacyStatus("public"), true)
  assert.equal(isYouTubePrivacyStatus("unlisted"), true)
  assert.equal(isYouTubePrivacyStatus("private"), true)
  assert.equal(isYouTubePrivacyStatus("friends"), false)
  assert.equal(isYouTubePrivacyStatus(""), false)
  assert.equal(isYouTubePrivacyStatus(undefined), false)
  assert.equal(isYouTubePrivacyStatus(null), false)
})

test("refreshYouTubeAccessToken refreshes access token using grant_type=refresh_token", async () => {
  const calls = []
  const secretClientId = "test-client-id-123"
  const secretClientSecret = "SUPER_SECRET_CLIENT_SECRET_XYZ"
  const secretRefreshToken = "SUPER_SECRET_REFRESH_TOKEN_ABC"

  await withEnv(
    { GOOGLE_CLIENT_ID: secretClientId, GOOGLE_CLIENT_SECRET: secretClientSecret },
    () =>
      withMockFetch(
        async (url, init) => {
          calls.push({ url: String(url), init })
          return createJsonResponse(200, {
            access_token: "ya29.fresh-access-token",
            expires_in: 3600,
            token_type: "Bearer",
          })
        },
        async () => {
          const result = await refreshYouTubeAccessToken(secretRefreshToken)
          assert.equal(result.access_token, "ya29.fresh-access-token")
          assert.equal(result.expires_in, 3600)
          assert.equal(calls.length, 1)
          assert.equal(calls[0].url, "https://oauth2.googleapis.com/token")
          assert.equal(calls[0].init.method, "POST")
          const body = new URLSearchParams(calls[0].init.body)
          assert.equal(body.get("grant_type"), "refresh_token")
          assert.equal(body.get("refresh_token"), secretRefreshToken)
          assert.equal(body.get("client_id"), secretClientId)
          assert.equal(body.get("client_secret"), secretClientSecret)
        },
      ),
  )
})

test("refreshYouTubeAccessToken throws YouTubeApiError and never logs secrets", async () => {
  const secretClientSecret = "SUPER_SECRET_CLIENT_SECRET_999"
  const secretRefreshToken = "SUPER_SECRET_REFRESH_TOKEN_888"

  await withEnv(
    { GOOGLE_CLIENT_ID: "client-id", GOOGLE_CLIENT_SECRET: secretClientSecret },
    () =>
      withMockFetch(
        async () =>
          createJsonResponse(400, {
            error: "invalid_grant",
            error_description: "Token has been expired or revoked.",
          }),
        async () => {
          let caught = null
          try {
            await captureConsoleErrors(() => refreshYouTubeAccessToken(secretRefreshToken))
          } catch (err) {
            caught = err
          }
          assert.ok(caught instanceof YouTubeApiError)
          assert.equal(caught.code, "oauth_failed")
          assert.equal(caught.message, "Token has been expired or revoked.")
          const serializedLogs = JSON.stringify(caught.__logged)
          assert.equal(serializedLogs.includes(secretRefreshToken), false)
          assert.equal(serializedLogs.includes(secretClientSecret), false)
        },
      ),
  )
})

test("createAndBindYouTubeBroadcast inserts and binds broadcast with explicit streamId", async () => {
  const calls = []
  const secretAccessToken = "ya29.SECRET_ACCESS_TOKEN_111"

  await withMockFetch(
    async (url, init) => {
      const urlStr = String(url)
      calls.push({ url: urlStr, init })
      if (urlStr.includes("/liveBroadcasts?")) {
        return createJsonResponse(200, { id: "bc_12345" })
      }
      if (urlStr.includes("/liveBroadcasts/bind?")) {
        return createJsonResponse(200, { id: "bc_12345" })
      }
      throw new Error(`Unexpected fetch URL: ${urlStr}`)
    },
    async () => {
      const result = await createAndBindYouTubeBroadcast({
        accessToken: secretAccessToken,
        title: "24/7 Chill Beats",
        privacyStatus: "unlisted",
        streamId: "stream_reusable_01",
      })

      assert.deepEqual(result, {
        broadcastId: "bc_12345",
        watchUrl: "https://youtube.com/watch?v=bc_12345",
        privacyStatus: "unlisted",
        streamId: "stream_reusable_01",
      })

      assert.equal(calls.length, 2)
      assert.equal(
        calls[0].url,
        "https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status,contentDetails",
      )
      assert.equal(calls[0].init.method, "POST")
      assert.equal(calls[0].init.headers.Authorization, `Bearer ${secretAccessToken}`)

      const insertBody = JSON.parse(calls[0].init.body)
      assert.equal(insertBody.snippet.title, "24/7 Chill Beats")
      assert.ok(Date.parse(insertBody.snippet.scheduledStartTime))
      assert.equal(insertBody.status.privacyStatus, "unlisted")
      assert.deepEqual(insertBody.contentDetails, {
        enableAutoStart: true,
        enableAutoStop: true,
      })

      assert.equal(
        calls[1].url,
        "https://www.googleapis.com/youtube/v3/liveBroadcasts/bind?id=bc_12345&part=id,contentDetails&streamId=stream_reusable_01",
      )
      assert.equal(calls[1].init.method, "POST")
      assert.equal(calls[1].init.headers.Authorization, `Bearer ${secretAccessToken}`)
    },
  )
})

test("createAndBindYouTubeBroadcast resolves reusable streamId when omitted", async () => {
  const calls = []
  const secretStreamKey = "abcd-efgh-SECRET-KEY-9999"

  await withMockFetch(
    async (url, init) => {
      const urlStr = String(url)
      calls.push({ url: urlStr, method: init?.method ?? "GET" })
      if (urlStr.includes("/liveStreams?")) {
        return createJsonResponse(200, {
          items: [
            {
              id: "stream_from_list",
              snippet: { title: "PermaRelay Default Stream" },
              cdn: {
                ingestionType: "rtmp",
                ingestionInfo: {
                  streamName: secretStreamKey,
                  ingestionAddress: "rtmp://a.rtmp.youtube.com/live2",
                },
              },
              contentDetails: { isReusable: true },
              status: { streamStatus: "ready" },
            },
          ],
        })
      }
      if (urlStr.includes("/liveBroadcasts?")) {
        return createJsonResponse(200, { id: "bc_auto_stream" })
      }
      if (urlStr.includes("/liveBroadcasts/bind?")) {
        return createJsonResponse(200, { id: "bc_auto_stream" })
      }
      throw new Error(`Unexpected fetch URL: ${urlStr}`)
    },
    async () => {
      const result = await createAndBindYouTubeBroadcast({
        accessToken: "ya29.token",
        title: "Auto Stream Test",
        privacyStatus: "public",
      })
      assert.equal(result.streamId, "stream_from_list")
      assert.equal(result.broadcastId, "bc_auto_stream")
      assert.equal(result.watchUrl, "https://youtube.com/watch?v=bc_auto_stream")
      assert.equal(result.privacyStatus, "public")
      assert.equal(calls.length, 3)
      assert.ok(calls[2].url.includes("streamId=stream_from_list"))
    },
  )
})

test("createAndBindYouTubeBroadcast handles live_not_enabled and bind errors without leaking secrets", async () => {
  const secretAccessToken = "ya29.SUPER_SECRET_ACCESS_TOKEN_777"
  const secretStreamKey = "SECRET-RTMP-STREAM-KEY-666"

  // Case 1: liveStreamingNotEnabled on insert
  await withMockFetch(
    async () =>
      createJsonResponse(403, {
        error: {
          code: 403,
          message: "The user is not enabled for live streaming.",
          errors: [{ reason: "liveStreamingNotEnabled" }],
        },
      }),
    async () => {
      let caught = null
      try {
        await captureConsoleErrors(() =>
          createAndBindYouTubeBroadcast({
            accessToken: secretAccessToken,
            title: "Blocked Channel",
            privacyStatus: "private",
            streamId: "stream_01",
          }),
        )
      } catch (err) {
        caught = err
      }
      assert.ok(caught instanceof YouTubeApiError)
      assert.equal(caught.code, "live_not_enabled")
      const serialized = JSON.stringify(caught.__logged)
      assert.equal(serialized.includes(secretAccessToken), false)
      assert.equal(serialized.includes(secretStreamKey), false)
      assert.equal(serialized.includes("liveStreamingNotEnabled"), true)
    },
  )

  // Case 2: bind failure
  await withMockFetch(
    async (url) => {
      if (String(url).includes("/liveBroadcasts/bind?")) {
        return createJsonResponse(400, {
          error: {
            code: 400,
            message: "Stream not found",
            errors: [{ reason: "invalidStreamId" }],
          },
        })
      }
      return createJsonResponse(200, { id: "bc_bind_fail" })
    },
    async () => {
      let caught = null
      try {
        await captureConsoleErrors(() =>
          createAndBindYouTubeBroadcast({
            accessToken: secretAccessToken,
            title: "Bind Fail Test",
            privacyStatus: "unlisted",
            streamId: "stream_missing",
          }),
        )
      } catch (err) {
        caught = err
      }
      assert.ok(caught instanceof YouTubeApiError)
      assert.equal(caught.code, "stream_key_failed")
      assert.equal(caught.message, "Stream not found")
      const serialized = JSON.stringify(caught.__logged)
      assert.equal(serialized.includes(secretAccessToken), false)
      assert.equal(serialized.includes("invalidStreamId"), true)
    },
  )
})
