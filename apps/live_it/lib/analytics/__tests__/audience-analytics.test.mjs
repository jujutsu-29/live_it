import test from "node:test";
import assert from "node:assert/strict";

import {
  aggregateAudienceComparison,
  deduplicateSamples,
  formatMetricValue,
  OVERLAP_DISCLOSURE,
} from "../aggregator.ts";
import {
  CSV_HEADERS,
  csvEscapeField,
  exportAudienceReportToCsv,
  neutralizeFormulaCell,
} from "../csv.ts";

const NOW = "2027-01-01T12:00:00.000Z";

function makeFixtures() {
  const destinations = [
    {
      id: "dest-yt",
      userId: "user-a",
      platform: "youtube",
      label: "YouTube Main",
      isEnabled: true,
      lastConnectedAt: "2027-01-01T11:55:00.000Z",
    },
    {
      id: "dest-tw",
      userId: "user-a",
      platform: "twitch",
      label: "Twitch Channel",
      isEnabled: true,
      lastConnectedAt: "2027-01-01T11:50:00.000Z",
    },
    {
      id: "dest-kick",
      userId: "user-a",
      platform: "kick",
      label: "Kick Live",
      isEnabled: true,
      lastConnectedAt: "2027-01-01T11:40:00.000Z",
    },
    {
      id: "dest-other",
      userId: "user-b",
      platform: "facebook",
      label: "Other Account Page",
      isEnabled: true,
      lastConnectedAt: "2027-01-01T11:59:00.000Z",
    },
  ];

  const samples = [
    // Verified zero on Twitch (must NOT be treated as unavailable)
    {
      destinationId: "dest-tw",
      userId: "user-a",
      platform: "twitch",
      label: "Twitch Channel",
      sampledAt: "2027-01-01T11:58:00.000Z",
      source: "provider_api",
      liveViewers: 0,
      peakViewers: 0,
      watchTimeMinutes: 0,
      status: "connected",
    },
    // Late out-of-order YouTube samples + duplicate entry for 11:59:00Z
    {
      destinationId: "dest-yt",
      userId: "user-a",
      platform: "youtube",
      label: "YouTube Main",
      sampledAt: "2027-01-01T11:59:00.000Z",
      source: "provider_api",
      liveViewers: 120,
      peakViewers: 150,
      watchTimeMinutes: 420,
      status: "connected",
    },
    {
      destinationId: "dest-yt",
      userId: "user-a",
      platform: "youtube",
      label: "YouTube Main",
      // Older sample arrives later — must NOT overwrite latest liveViewers,
      // but its higher peakViewers (210) MUST be preserved.
      sampledAt: "2027-01-01T11:50:00.000Z",
      source: "provider_api",
      liveViewers: 210,
      peakViewers: 210,
      watchTimeMinutes: 180,
      status: "connected",
    },
    {
      destinationId: "dest-yt",
      userId: "user-a",
      platform: "youtube",
      label: "YouTube Main",
      // Exact timestamp+source duplicate with less complete metrics
      sampledAt: "2027-01-01T11:59:00.000Z",
      source: "provider_api",
      liveViewers: null,
      peakViewers: null,
      watchTimeMinutes: null,
      status: "connected",
    },
    // Kick is unauthorized — metrics unavailable (null), NOT zero
    {
      destinationId: "dest-kick",
      userId: "user-a",
      platform: "kick",
      label: "Kick Live",
      sampledAt: "2027-01-01T11:45:00.000Z",
      source: "unavailable",
      liveViewers: null,
      peakViewers: null,
      watchTimeMinutes: null,
      status: "unauthorized",
      statusDetail: "OAuth token expired",
    },
    // Another user's sample — must be strictly excluded
    {
      destinationId: "dest-other",
      userId: "user-b",
      platform: "facebook",
      label: "Other Account Page",
      sampledAt: "2027-01-01T11:59:30.000Z",
      source: "provider_api",
      liveViewers: 9999,
      peakViewers: 9999,
      watchTimeMinutes: 9999,
      status: "connected",
    },
  ];

  return { destinations, samples };
}

test("strictly distinguishes null (unavailable) from verified 0", () => {
  const { destinations, samples } = makeFixtures();
  const report = aggregateAudienceComparison({
    userId: "user-a",
    destinations,
    samples,
    now: NOW,
    timezone: "America/New_York",
  });

  const twitch = report.destinations.find((d) => d.destinationId === "dest-tw");
  const kick = report.destinations.find((d) => d.destinationId === "dest-kick");

  assert.ok(twitch);
  assert.equal(twitch.liveViewers, 0);
  assert.equal(twitch.peakViewers, 0);
  assert.equal(twitch.watchTimeMinutes, 0);
  assert.equal(formatMetricValue(twitch.liveViewers), "0");

  assert.ok(kick);
  assert.equal(kick.liveViewers, null);
  assert.equal(kick.peakViewers, null);
  assert.equal(kick.watchTimeMinutes, null);
  assert.equal(formatMetricValue(kick.liveViewers), "Unavailable");
  assert.equal(kick.isStale, true);

  // Summary counts Twitch (0) as reporting, Kick (null) as unavailable.
  assert.equal(report.summary.reportingDestinations, 2);
  assert.equal(report.summary.unavailableDestinations, 1);

  // All-unavailable account returns null gross sums, never 0.
  const emptyReport = aggregateAudienceComparison({
    userId: "user-a",
    destinations: [destinations[2]],
    samples: [],
    now: NOW,
  });
  assert.equal(emptyReport.summary.grossLiveViewers, null);
  assert.equal(emptyReport.summary.grossPeakViewersSum, null);
  assert.equal(emptyReport.summary.grossWatchTimeMinutes, null);
});

test("includes overlap disclosure and refuses to claim unique combined viewers", () => {
  const { destinations, samples } = makeFixtures();
  const report = aggregateAudienceComparison({
    userId: "user-a",
    destinations,
    samples,
    now: NOW,
  });

  assert.equal(report.summary.isUniqueViewerCount, false);
  assert.equal(report.overlapDisclosure, OVERLAP_DISCLOSURE);
  assert.match(report.overlapDisclosure, /NOT unique combined viewers/i);
  assert.match(report.summary.grossLabel, /not unique combined viewers/i);
  assert.equal(report.summary.grossLiveViewers, 120);
  assert.equal(report.summary.grossPeakViewersSum, 210);
  assert.equal(report.summary.grossWatchTimeMinutes, 420);
});

test("handles late out-of-order samples and deterministic deduplication", () => {
  const { destinations, samples } = makeFixtures();
  const ytSamples = samples.filter((s) => s.destinationId === "dest-yt");

  const deduped = deduplicateSamples(ytSamples);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].sampledAt, "2027-01-01T11:50:00.000Z");
  assert.equal(deduped[1].sampledAt, "2027-01-01T11:59:00.000Z");
  // Deterministic winner keeps complete sample over null duplicate
  assert.equal(deduped[1].liveViewers, 120);

  const report = aggregateAudienceComparison({
    userId: "user-a",
    destinations,
    samples,
    now: NOW,
  });
  const yt = report.destinations.find((d) => d.destinationId === "dest-yt");
  assert.ok(yt);
  assert.equal(yt.sampleCount, 3);
  assert.equal(yt.dedupedSampleCount, 2);
  assert.equal(yt.liveViewers, 120);
  assert.equal(yt.peakViewers, 210);
  assert.equal(yt.watchTimeMinutes, 420);
  assert.equal(yt.freshnessAt, "2027-01-01T11:59:00.000Z");
  assert.equal(yt.isStale, false);
});

test("handles disconnected and unauthorized providers gracefully", () => {
  const report = aggregateAudienceComparison({
    userId: "user-a",
    destinations: [
      {
        id: "dest-paused",
        userId: "user-a",
        platform: "linkedin",
        label: "Paused LinkedIn",
        isEnabled: false,
        lastConnectedAt: null,
      },
      {
        id: "dest-kick",
        userId: "user-a",
        platform: "kick",
        label: "Kick Live",
        isEnabled: true,
        lastConnectedAt: "2027-01-01T11:40:00.000Z",
      },
    ],
    samples: [
      {
        destinationId: "dest-kick",
        userId: "user-a",
        platform: "kick",
        label: "Kick Live",
        sampledAt: "2027-01-01T11:45:00.000Z",
        source: "provider_api",
        liveViewers: null,
        peakViewers: null,
        watchTimeMinutes: null,
        status: "unauthorized",
        statusDetail: "Token revoked",
      },
    ],
    now: NOW,
  });

  const paused = report.destinations.find((d) => d.destinationId === "dest-paused");
  const kick = report.destinations.find((d) => d.destinationId === "dest-kick");

  assert.equal(paused?.connectionStatus, "disconnected");
  assert.equal(paused?.source, "unavailable");
  assert.equal(paused?.liveViewers, null);

  assert.equal(kick?.connectionStatus, "unauthorized");
  assert.equal(kick?.source, "unavailable");
  assert.equal(kick?.statusDetail, "Token revoked");
  assert.equal(kick?.liveViewers, null);
});

test("enforces account scoping and CSV formula-injection neutralization", () => {
  const { destinations, samples } = makeFixtures();

  // Inject malicious labels to verify formula neutralization & RFC-4180 quoting
  const formulaDestinations = [
    {
      ...destinations[0],
      label: '=CMD|" /C calc"!A0',
    },
    {
      ...destinations[1],
      label: '+SUM(1,2), "quoted"',
    },
    {
      ...destinations[2],
      label: "@risky-handle",
    },
    destinations[3], // user-b — must NOT appear in CSV
  ];

  const report = aggregateAudienceComparison({
    userId: "user-a",
    destinations: formulaDestinations,
    samples,
    now: NOW,
    timezone: "UTC",
  });

  // Cross-account isolation check
  assert.equal(report.destinations.length, 3);
  assert.ok(!report.destinations.some((d) => d.destinationId === "dest-other"));

  // Reject mismatched account export
  assert.throws(
    () => exportAudienceReportToCsv(report, { requestedByUserId: "user-b" }),
    /Account scope mismatch/,
  );

  const csv = exportAudienceReportToCsv(report, { requestedByUserId: "user-a" });
  const lines = csv.trimEnd().split("\r\n");

  assert.equal(lines[0], CSV_HEADERS.join(","));
  assert.equal(lines.length, 4); // header + 3 user-a destinations
  assert.ok(!csv.includes("dest-other"));
  assert.ok(!csv.includes("9999"));

  // Formula-injection neutralization checks
  assert.equal(neutralizeFormulaCell("=1+1"), "'=1+1");
  assert.equal(neutralizeFormulaCell("+1+1"), "'+1+1");
  assert.equal(neutralizeFormulaCell("-1+1"), "'-1+1");
  assert.equal(neutralizeFormulaCell("@foo"), "'@foo");
  assert.equal(csvEscapeField('=CMD|" /C calc"!A0'), '"\'=CMD|"" /C calc""!A0"');

  assert.ok(csv.includes('"\'=CMD|"" /C calc""!A0"'));
  assert.ok(csv.includes('"\'+SUM(1,2), ""quoted"""'));
  assert.ok(csv.includes('"\'@risky-handle"'));

  // Verify CSV preserves 0/reported vs empty/unavailable distinction
  assert.ok(csv.includes(",0,reported,0,reported,0,reported,"));
  assert.ok(csv.includes(",,unavailable,,unavailable,,unavailable,"));
  assert.ok(csv.includes(",false,"));
});
