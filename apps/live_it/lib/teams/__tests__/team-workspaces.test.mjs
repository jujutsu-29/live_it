import assert from "node:assert/strict"
import test from "node:test"
import {
  applyMemberRevocation,
  assertActiveMembership,
  assertNotLastOwner,
  assertWorkspaceResourceAccess,
  buildAuditEntry,
  computeInviteExpiry,
  generateInviteToken,
  hashInviteToken,
  hasPermission,
  PERMISSION_MATRIX,
  REDACTED_VALUE,
  sanitizeAuditMetadata,
  serializeInvite,
  validateInviteForAcceptance,
  WorkspaceError,
} from "../permissions.ts"

const NOW = new Date("2027-01-01T12:00:00.000Z")

function makeMember(overrides = {}) {
  return {
    id: "mem_1",
    workspaceId: "ws_alpha",
    userId: "user_owner",
    role: "OWNER",
    status: "ACTIVE",
    invitedByUserId: "user_owner",
    revokedAt: null,
    revokedByUserId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  }
}

function makeInvite(rawToken, overrides = {}) {
  return {
    id: "inv_1",
    workspaceId: "ws_alpha",
    email: "producer@example.com",
    role: "PRODUCER",
    tokenHash: hashInviteToken(rawToken),
    invitedByUserId: "user_owner",
    expiresAt: computeInviteExpiry(48, NOW),
    acceptedAt: null,
    acceptedByUserId: null,
    revokedAt: null,
    revokedByUserId: null,
    createdAt: NOW,
    ...overrides,
  }
}

test("permission matrix grants expected OWNER, PRODUCER, and VIEWER access", () => {
  assert.ok(PERMISSION_MATRIX.OWNER)
  assert.ok(PERMISSION_MATRIX.PRODUCER)
  assert.ok(PERMISSION_MATRIX.VIEWER)

  // OWNER has full access across all resources
  for (const resource of ["jobs", "media", "recordings", "destinations", "members", "audit"]) {
    for (const action of ["read", "create", "update", "delete", "execute", "manage"]) {
      assert.equal(hasPermission("OWNER", resource, action), true)
    }
  }

  // PRODUCER can operate broadcasts but cannot manage members, view audit, or mutate destination secrets
  assert.equal(hasPermission("PRODUCER", "jobs", "create"), true)
  assert.equal(hasPermission("PRODUCER", "jobs", "execute"), true)
  assert.equal(hasPermission("PRODUCER", "jobs", "delete"), false)
  assert.equal(hasPermission("PRODUCER", "media", "create"), true)
  assert.equal(hasPermission("PRODUCER", "media", "delete"), false)
  assert.equal(hasPermission("PRODUCER", "recordings", "execute"), true)
  assert.equal(hasPermission("PRODUCER", "destinations", "execute"), true)
  assert.equal(hasPermission("PRODUCER", "destinations", "update"), false)
  assert.equal(hasPermission("PRODUCER", "members", "manage"), false)
  assert.equal(hasPermission("PRODUCER", "audit", "read"), false)

  // VIEWER is strictly read-only and has no audit access
  assert.equal(hasPermission("VIEWER", "jobs", "read"), true)
  assert.equal(hasPermission("VIEWER", "media", "read"), true)
  assert.equal(hasPermission("VIEWER", "recordings", "read"), true)
  assert.equal(hasPermission("VIEWER", "destinations", "read"), true)
  assert.equal(hasPermission("VIEWER", "jobs", "execute"), false)
  assert.equal(hasPermission("VIEWER", "media", "create"), false)
  assert.equal(hasPermission("VIEWER", "members", "manage"), false)
  assert.equal(hasPermission("VIEWER", "audit", "read"), false)
})

test("workspace boundary enforcement rejects cross-workspace access across jobs, media, recordings, and destinations", () => {
  const owner = makeMember({ workspaceId: "ws_alpha", role: "OWNER" })

  for (const resource of ["jobs", "media", "recordings", "destinations"]) {
    // Same workspace allowed
    assert.equal(
      assertWorkspaceResourceAccess({
        membership: owner,
        resource,
        action: "read",
        resourceWorkspaceId: "ws_alpha",
      }).workspaceId,
      "ws_alpha",
    )

    // Cross-workspace rejected
    assert.throws(
      () =>
        assertWorkspaceResourceAccess({
          membership: owner,
          resource,
          action: "read",
          resourceWorkspaceId: "ws_beta",
        }),
      (err) => err instanceof WorkspaceError && err.code === "WORKSPACE_BOUNDARY_VIOLATION",
    )

    // Missing resourceWorkspaceId rejected
    assert.throws(
      () =>
        assertWorkspaceResourceAccess({
          membership: owner,
          resource,
          action: "read",
          resourceWorkspaceId: null,
        }),
      (err) => err instanceof WorkspaceError && err.code === "WORKSPACE_BOUNDARY_VIOLATION",
    )
  }
})

test("expiring invite tokens are SHA-256 hashed at rest, expire after TTL, are single-use, and respect revocation", () => {
  const rawToken = generateInviteToken()
  const invite = makeInvite(rawToken)

  // Plaintext token is never stored or serialized
  assert.notEqual(invite.tokenHash, rawToken)
  assert.equal(invite.tokenHash.length, 64)
  const serialized = serializeInvite(invite, NOW)
  assert.equal("tokenHash" in serialized, false)
  assert.equal(serialized.status, "pending")

  // Valid acceptance succeeds
  assert.equal(validateInviteForAcceptance(invite, rawToken, NOW).id, invite.id)

  // Wrong token rejected
  assert.throws(
    () => validateInviteForAcceptance(invite, "wrong-token-value", NOW),
    (err) => err instanceof WorkspaceError && err.code === "INVITE_TOKEN_INVALID",
  )

  // Expired token rejected
  const afterExpiry = new Date(invite.expiresAt.getTime() + 1000)
  assert.throws(
    () => validateInviteForAcceptance(invite, rawToken, afterExpiry),
    (err) => err instanceof WorkspaceError && err.code === "INVITE_EXPIRED",
  )
  assert.equal(serializeInvite(invite, afterExpiry).status, "expired")

  // Single-use replay rejected
  const accepted = makeInvite(rawToken, { acceptedAt: NOW, acceptedByUserId: "user_2" })
  assert.throws(
    () => validateInviteForAcceptance(accepted, rawToken, NOW),
    (err) => err instanceof WorkspaceError && err.code === "INVITE_ALREADY_USED",
  )

  // Explicitly revoked invite rejected
  const revoked = makeInvite(rawToken, { revokedAt: NOW, revokedByUserId: "user_owner" })
  assert.throws(
    () => validateInviteForAcceptance(revoked, rawToken, NOW),
    (err) => err instanceof WorkspaceError && err.code === "INVITE_REVOKED",
  )
})

test("last-owner protection blocks removing or demoting the final active OWNER", () => {
  const singleOwner = [
    makeMember({ id: "m1", userId: "owner_1", role: "OWNER" }),
    makeMember({ id: "m2", userId: "prod_1", role: "PRODUCER" }),
  ]

  assert.throws(
    () => assertNotLastOwner(singleOwner, "owner_1", { type: "revoke" }),
    (err) => err instanceof WorkspaceError && err.code === "LAST_OWNER_PROTECTED",
  )

  assert.throws(
    () => assertNotLastOwner(singleOwner, "owner_1", { type: "change_role", role: "PRODUCER" }),
    (err) => err instanceof WorkspaceError && err.code === "LAST_OWNER_PROTECTED",
  )

  // Allowed when a second active OWNER exists
  const twoOwners = [
    ...singleOwner,
    makeMember({ id: "m3", userId: "owner_2", role: "OWNER" }),
  ]
  assert.doesNotThrow(() => assertNotLastOwner(twoOwners, "owner_1", { type: "revoke" }))
  assert.doesNotThrow(() =>
    assertNotLastOwner(twoOwners, "owner_1", { type: "change_role", role: "VIEWER" }),
  )
})

test("immediate revocation blocks access on the very next check", () => {
  const producer = makeMember({ id: "m_prod", userId: "prod_1", role: "PRODUCER" })

  // Active before revocation
  assert.equal(assertActiveMembership(producer, "ws_alpha").userId, "prod_1")

  // Revoke now
  const revoked = applyMemberRevocation(producer, "owner_1", NOW)
  assert.equal(revoked.status, "REVOKED")
  assert.equal(revoked.revokedAt?.toISOString(), NOW.toISOString())

  // Next check fails immediately
  assert.throws(
    () => assertActiveMembership(revoked, "ws_alpha"),
    (err) => err instanceof WorkspaceError && err.code === "MEMBERSHIP_REVOKED",
  )
  assert.throws(
    () =>
      assertWorkspaceResourceAccess({
        membership: revoked,
        resource: "jobs",
        action: "read",
        resourceWorkspaceId: "ws_alpha",
      }),
    (err) => err instanceof WorkspaceError && err.code === "MEMBERSHIP_REVOKED",
  )
})

test("audit metadata sanitization strips streamKey, token, password, secret, authorization, cookie, and RTMP URLs", () => {
  const dirty = {
    streamKey: "live_abc_123_secret_key",
    token: "eyJhbGciOiJIUzI1NiJ9.payload.sig",
    password: "super-secret-password",
    secret: "my-hmac-secret",
    authorization: "Bearer sk_live_987654321",
    cookie: "next-auth.session-token=xyz",
    ingestUrl: "rtmp://a.rtmp.youtube.com/live2/xxxx-yyyy-zzzz",
    backupNote: "Connected to rtmps://live.twitch.tv/app/live_999 using Bearer abc.def.ghi",
    nested: {
      apiKey: "ak_123",
      safeLabel: "Main Stage",
      stream_key: "nested_key",
    },
    actionCount: 3,
  }

  const sanitized = sanitizeAuditMetadata(dirty)
  assert.equal(sanitized.streamKey, REDACTED_VALUE)
  assert.equal(sanitized.token, REDACTED_VALUE)
  assert.equal(sanitized.password, REDACTED_VALUE)
  assert.equal(sanitized.secret, REDACTED_VALUE)
  assert.equal(sanitized.authorization, REDACTED_VALUE)
  assert.equal(sanitized.cookie, REDACTED_VALUE)
  assert.equal(sanitized.ingestUrl, "[REDACTED_RTMP_URL]")
  assert.equal(String(sanitized.backupNote).includes("rtmps://"), false)
  assert.equal(String(sanitized.backupNote).includes("abc.def.ghi"), false)
  assert.equal(sanitized.nested.apiKey, REDACTED_VALUE)
  assert.equal(sanitized.nested.stream_key, REDACTED_VALUE)
  assert.equal(sanitized.nested.safeLabel, "Main Stage")
  assert.equal(sanitized.actionCount, 3)

  const entry = buildAuditEntry({
    workspaceId: "ws_alpha",
    actorUserId: "owner_1",
    action: "destination.updated",
    targetType: "destination",
    targetId: "dest_1",
    metadata: dirty,
    now: NOW,
  })
  assert.equal(JSON.stringify(entry).includes("live_abc_123_secret_key"), false)
  assert.equal(JSON.stringify(entry).includes("super-secret-password"), false)
  assert.equal(JSON.stringify(entry).includes("xxxx-yyyy-zzzz"), false)
})
