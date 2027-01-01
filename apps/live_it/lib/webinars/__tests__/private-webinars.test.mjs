import test from "node:test";
import assert from "node:assert/strict";

import {
  ATTENDANCE_CSV_HEADERS,
  assertPrivateWebinarDestinationSafe,
  authorizeWebinarPlayback,
  buildAttendanceReport,
  exportAttendanceCsv,
  formatInTimezone,
  generateCancellationNotice,
  isValidIanaTimezone,
  issueWebinarAccessToken,
  purgeExpiredAttendanceFromDb,
  purgeExpiredAttendanceRecords,
  sha256Hex,
} from "../service.ts";
import {
  buildPrivateInviteUrl,
  isValidPrivatePlaybackUrl,
  sendWebinarCancellationEmail,
  sendWebinarInviteEmail,
} from "../email.ts";

const SECRET = "test-webinar-hmac-secret-at-least-32-chars";
const NOW = new Date("2027-02-01T15:00:00.000Z");

function makeWebinar(overrides = {}) {
  return {
    id: "web-1",
    organizerId: "org-user-1",
    slug: "q1-executive-briefing",
    title: "Q1 Executive Briefing",
    description: "Confidential product roadmap walkthrough.",
    visibility: "invite_only",
    status: "scheduled",
    scheduledAt: new Date("2027-02-05T18:00:00.000Z"),
    durationMinutes: 60,
    timezone: "America/New_York",
    inviteExpiresAt: new Date("2027-02-05T21:00:00.000Z"),
    remindersEnabledDefault: true,
    retentionDays: 90,
    privatePlaybackUrl: "https://cdn.example.com/private/q1-briefing/master.m3u8",
    canceledAt: null,
    cancellationReason: null,
    createdAt: new Date("2027-01-20T12:00:00.000Z"),
    updatedAt: new Date("2027-01-20T12:00:00.000Z"),
    ...overrides,
  };
}

function makeRegistration(overrides = {}) {
  return {
    id: "reg-1",
    webinarId: "web-1",
    email: "alice@example.com",
    name: "Alice Johnson",
    status: "registered",
    remindersEnabled: true,
    inviteTokenHash: sha256Hex("raw-invite-secret-1"),
    activeTokenFingerprint: null,
    boundSessionFingerprint: "sess-alice-device-1",
    inviteExpiresAt: new Date("2027-02-05T21:00:00.000Z"),
    revokedAt: null,
    createdAt: new Date("2027-01-21T10:00:00.000Z"),
    updatedAt: new Date("2027-01-21T10:00:00.000Z"),
    ...overrides,
  };
}

test("timezone validation and formatting for webinar registration", () => {
  assert.equal(isValidIanaTimezone("America/New_York"), true);
  assert.equal(isValidIanaTimezone("Asia/Kolkata"), true);
  assert.equal(isValidIanaTimezone("Mars/Olympus_Mons"), false);

  const formatted = formatInTimezone("2027-02-05T18:00:00.000Z", "America/New_York");
  assert.match(formatted, /America\/New_York/);
  assert.match(formatted, /2027/);
});

test("private webinar blocks public RTMP and social destinations", () => {
  assert.doesNotThrow(() =>
    assertPrivateWebinarDestinationSafe(
      ["https://cdn.example.com/private/stream.m3u8"],
      { visibility: "invite_only" },
    ),
  );

  for (const blocked of [
    "rtmp://a.rtmp.youtube.com/live2/secret-key",
    "rtmps://live.twitch.tv/app/live_key",
    "rtmps://live-api-s.facebook.com:443/rtmp/key",
    "https://www.youtube.com/watch?v=public123",
    "https://kick.com/mychannel",
    "rtmp://ingest.example.com/live/key",
  ]) {
    assert.throws(
      () => assertPrivateWebinarDestinationSafe([blocked], { visibility: "invite_only" }),
      /public destination|RTMP/i,
      `Expected destination to be blocked: ${blocked}`,
    );
  }

  assert.throws(
    () => assertPrivateWebinarDestinationSafe([], { visibility: "public" }),
    /invite_only/,
  );
});

test("authorized playback succeeds for bound registrant session and valid token", () => {
  const webinar = makeWebinar();
  const baseReg = makeRegistration();
  const issued = issueWebinarAccessToken({
    webinarId: webinar.id,
    registrationId: baseReg.id,
    email: baseReg.email,
    sessionFingerprint: "sess-alice-device-1",
    expiresAt: webinar.inviteExpiresAt,
    secret: SECRET,
    now: NOW,
  });
  const reg = { ...baseReg, activeTokenFingerprint: issued.tokenFingerprint };

  const decision = authorizeWebinarPlayback({
    webinar,
    registration: reg,
    token: issued.token,
    sessionFingerprint: "sess-alice-device-1",
    secret: SECRET,
    now: NOW,
  });

  assert.equal(decision.allowed, true);
  assert.equal(decision.webinarId, webinar.id);
  assert.equal(decision.playbackUrl, webinar.privatePlaybackUrl);
});

test("rejects expired invite, revoked attendee, canceled webinar, and link sharing", () => {
  const webinar = makeWebinar();
  const baseReg = makeRegistration();
  const issued = issueWebinarAccessToken({
    webinarId: webinar.id,
    registrationId: baseReg.id,
    email: baseReg.email,
    sessionFingerprint: "sess-alice-device-1",
    expiresAt: webinar.inviteExpiresAt,
    secret: SECRET,
    now: NOW,
  });
  const reg = { ...baseReg, activeTokenFingerprint: issued.tokenFingerprint };

  // 1. Expired invite
  const expired = authorizeWebinarPlayback({
    webinar,
    registration: reg,
    token: issued.token,
    sessionFingerprint: "sess-alice-device-1",
    secret: SECRET,
    now: new Date("2027-02-06T00:00:00.000Z"),
  });
  assert.equal(expired.allowed, false);
  assert.equal(expired.code, "INVITE_EXPIRED");

  // 2. Revoked attendee
  const revoked = authorizeWebinarPlayback({
    webinar,
    registration: { ...reg, status: "revoked", revokedAt: NOW },
    token: issued.token,
    sessionFingerprint: "sess-alice-device-1",
    secret: SECRET,
    now: NOW,
  });
  assert.equal(revoked.allowed, false);
  assert.equal(revoked.code, "ATTENDEE_REVOKED");

  // 3. Canceled webinar
  const canceled = authorizeWebinarPlayback({
    webinar: { ...webinar, status: "canceled", cancellationReason: "Speaker unavailable" },
    registration: reg,
    token: issued.token,
    sessionFingerprint: "sess-alice-device-1",
    secret: SECRET,
    now: NOW,
  });
  assert.equal(canceled.allowed, false);
  assert.equal(canceled.code, "WEBINAR_CANCELED");

  // 4. Unauthorized link sharing (different viewer session fingerprint)
  const shared = authorizeWebinarPlayback({
    webinar,
    registration: reg,
    token: issued.token,
    sessionFingerprint: "sess-intruder-device-9",
    secret: SECRET,
    now: NOW,
  });
  assert.equal(shared.allowed, false);
  assert.equal(shared.code, "LINK_SHARING_DETECTED");

  // 5. Superseded / mismatched active token fingerprint
  const otherToken = issueWebinarAccessToken({
    webinarId: webinar.id,
    registrationId: baseReg.id,
    email: baseReg.email,
    sessionFingerprint: "sess-alice-device-1",
    expiresAt: webinar.inviteExpiresAt,
    secret: SECRET,
    now: new Date(NOW.getTime() + 1000),
  });
  const superseded = authorizeWebinarPlayback({
    webinar,
    registration: reg,
    token: otherToken.token,
    sessionFingerprint: "sess-alice-device-1",
    secret: SECRET,
    now: NOW,
  });
  assert.equal(superseded.allowed, false);
  assert.equal(superseded.code, "LINK_SHARING_DETECTED");
});

test("cancellation notice targets active registrants with localized timezone", () => {
  const webinar = makeWebinar();
  const regs = [
    makeRegistration({ id: "r1", email: "active@example.com", name: "Active User" }),
    makeRegistration({
      id: "r2",
      email: "revoked@example.com",
      name: "Revoked User",
      status: "revoked",
      revokedAt: NOW,
    }),
  ];

  const notice = generateCancellationNotice({
    webinar,
    registrations: regs,
    reason: "Rescheduling for Q2",
    now: NOW,
  });

  assert.equal(notice.icsMethod, "CANCEL");
  assert.equal(notice.recipients.length, 1);
  assert.equal(notice.recipients[0].email, "active@example.com");
  assert.match(notice.formattedOriginalStart, /America\/New_York/);
  assert.match(notice.bodyText, /Rescheduling for Q2/);
});

test("organizer-only attendance report and CSV export neutralize formula injection", () => {
  const webinar = makeWebinar();
  const regs = [
    makeRegistration({ id: "reg-1", email: "alice@example.com", name: "Alice" }),
    makeRegistration({ id: "reg-2", email: "bob@example.com", name: "=SUM(1,2)" }),
  ];
  const attendance = [
    {
      id: "att-1",
      webinarId: webinar.id,
      registrationId: "reg-1",
      email: "alice@example.com",
      name: "Alice",
      joinedAt: new Date("2027-02-05T18:02:00.000Z"),
      leftAt: new Date("2027-02-05T18:52:00.000Z"),
      durationMinutes: 50,
      sessionFingerprint: "sess-1",
      createdAt: new Date("2027-02-05T18:02:00.000Z"),
    },
    {
      id: "att-2",
      webinarId: webinar.id,
      registrationId: "reg-2",
      email: "bob@example.com",
      name: "=HYPERLINK(\"https://evil.example\")",
      joinedAt: new Date("2027-02-05T18:05:00.000Z"),
      leftAt: null,
      durationMinutes: 30,
      sessionFingerprint: "sess-2",
      createdAt: new Date("2027-02-05T18:05:00.000Z"),
    },
  ];

  // Non-organizer rejected
  assert.throws(
    () =>
      buildAttendanceReport({
        webinar,
        registrations: regs,
        attendanceRecords: attendance,
        requestedByUserId: "other-user",
        now: NOW,
      }),
    /Organizer scope mismatch/,
  );

  const report = buildAttendanceReport({
    webinar,
    registrations: regs,
    attendanceRecords: attendance,
    requestedByUserId: "org-user-1",
    now: NOW,
  });
  assert.equal(report.totalRegistered, 2);
  assert.equal(report.totalAttended, 2);
  assert.equal(report.averageDurationMinutes, 40);

  // Non-organizer CSV export rejected
  assert.throws(
    () => exportAttendanceCsv(report, { requestedByUserId: "other-user" }),
    /Organizer scope mismatch/,
  );

  const csv = exportAttendanceCsv(report, { requestedByUserId: "org-user-1" });
  const lines = csv.trim().split("\r\n");
  assert.equal(lines[0], ATTENDANCE_CSV_HEADERS.join(","));
  assert.equal(lines.length, 3);
  assert.match(lines[2], /"'=HYPERLINK/);
});

test("retention window purge removes expired attendance records and calls deleteMany", async () => {
  const recent = { id: "a1", joinedAt: new Date("2027-01-10T00:00:00.000Z") }; // 22 days old
  const expired = { id: "a2", joinedAt: new Date("2026-10-01T00:00:00.000Z") }; // 123 days old

  const result = purgeExpiredAttendanceRecords([recent, expired], 90, NOW);
  assert.equal(result.kept.length, 1);
  assert.equal(result.kept[0].id, "a1");
  assert.equal(result.purged.length, 1);
  assert.equal(result.purged[0].id, "a2");
  assert.equal(result.retentionDays, 90);

  let capturedWhere = null;
  const mockDelegate = {
    async findMany() {
      return [];
    },
    async create(args) {
      return args.data;
    },
    async count() {
      return 0;
    },
    async deleteMany(args) {
      capturedWhere = args.where;
      return { count: 1 };
    },
  };

  const dbPurge = await purgeExpiredAttendanceFromDb(mockDelegate, "web-1", 90, NOW);
  assert.equal(dbPurge.deletedCount, 1);
  assert.equal(capturedWhere.webinarId, "web-1");
  assert.ok(capturedWhere.joinedAt.lt instanceof Date);
});

test("private playback URL validation requires valid https URL", () => {
  assert.equal(isValidPrivatePlaybackUrl("https://cdn.example.com/private/stream.m3u8"), true);
  assert.equal(isValidPrivatePlaybackUrl(""), false);
  assert.equal(isValidPrivatePlaybackUrl("   "), false);
  assert.equal(isValidPrivatePlaybackUrl("http://cdn.example.com/insecure.m3u8"), false);
  assert.equal(isValidPrivatePlaybackUrl("not-a-url"), false);
});

test("invite and cancellation email helpers handle unconfigured fallback and Resend delivery with HTML escaping", async () => {
  const originalKey = process.env.RESEND_API_KEY;
  const originalFrom = process.env.RESEND_FROM_EMAIL;
  try {
    delete process.env.RESEND_API_KEY;

    const unconfigured = await sendWebinarInviteEmail({
      to: "alice@example.com",
      attendeeName: "Alice",
      webinarTitle: "Q1 Briefing",
      formattedScheduledAt: "Feb 5, 2027, 1:00 PM",
      timezone: "America/New_York",
      durationMinutes: 60,
      inviteUrl: buildPrivateInviteUrl({
        origin: "https://permarelay.co.in",
        webinarSlug: "q1-briefing",
        accessToken: "tok_abc123",
      }),
    });
    assert.equal(unconfigured.sent, false);
    assert.equal(unconfigured.provider, "unconfigured");

    process.env.RESEND_API_KEY = "re_test_key_redacted";
    process.env.RESEND_FROM_EMAIL = "PermaRelay <invites@permarelay.co.in>";
    const sentPayloads = [];
    const mockFetch = async (_url, init) => {
      sentPayloads.push(JSON.parse(init.body));
      return {
        ok: true,
        status: 200,
        async json() {
          return { id: "msg_123" };
        },
      };
    };

    const inviteRes = await sendWebinarInviteEmail(
      {
        to: "alice@example.com",
        attendeeName: "<script>alert(1)</script>",
        webinarTitle: "Roadmap & Q&A",
        formattedScheduledAt: "Feb 5, 2027, 1:00 PM",
        timezone: "Asia/Kolkata",
        durationMinutes: 45,
        inviteUrl: buildPrivateInviteUrl({
          origin: "https://permarelay.co.in",
          webinarSlug: "roadmap-qa",
          accessToken: "tok_xyz",
        }),
      },
      { fetchImpl: mockFetch },
    );
    assert.equal(inviteRes.sent, true);
    assert.equal(inviteRes.provider, "resend");
    assert.equal(inviteRes.messageId, "msg_123");
    assert.doesNotMatch(sentPayloads[0].html, /<script>/);
    assert.match(sentPayloads[0].html, /&lt;script&gt;/);
    assert.match(sentPayloads[0].text, /invite=roadmap-qa&token=tok_xyz/);

    const notice = generateCancellationNotice({
      webinar: makeWebinar(),
      registrations: [makeRegistration()],
      reason: "Speaker rescheduled <b>next week</b>",
      now: NOW,
    });
    const cancelRes = await sendWebinarCancellationEmail({ notice }, { fetchImpl: mockFetch });
    assert.equal(cancelRes.provider, "resend");
    assert.equal(cancelRes.sentCount, 1);
    assert.equal(cancelRes.failedCount, 0);
    assert.doesNotMatch(sentPayloads[1].html, /<b>next week<\/b>/);
  } finally {
    if (originalKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalKey;
    if (originalFrom === undefined) delete process.env.RESEND_FROM_EMAIL;
    else process.env.RESEND_FROM_EMAIL = originalFrom;
  }
});
