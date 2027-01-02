import assert from "node:assert/strict";
import test from "node:test";
import { buildStreamFfmpegArgs } from "../../dist/stream.js";

function getFlagValue(args, flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

function hasPair(args, flag, value) {
  return args.some((token, idx) => token === flag && args[idx + 1] === value);
}

test("buildStreamFfmpegArgs default path enforces YouTube-compliant H.264 and AAC", () => {
  const args = buildStreamFfmpegArgs("test-key-123", "/media/loop.webm");

  // Input flags preserved
  assert.deepEqual(args.slice(0, 9), [
    "-nostdin",
    "-hide_banner",
    "-loglevel",
    "error",
    "-re",
    "-stream_loop",
    "-1",
    "-i",
    "/media/loop.webm",
  ]);

  // No stream copy fallbacks
  assert.equal(hasPair(args, "-c:v", "copy"), false);
  assert.equal(hasPair(args, "-c:a", "copy"), false);

  // Compliant low-CPU H.264 video settings
  assert.equal(getFlagValue(args, "-c:v"), "libx264");
  assert.equal(getFlagValue(args, "-preset"), "superfast");
  assert.equal(hasPair(args, "-tune", "zerolatency"), false);
  assert.equal(args.includes("-tune"), false);
  assert.equal(getFlagValue(args, "-pix_fmt"), "yuv420p");
  assert.equal(getFlagValue(args, "-r"), "30");
  assert.equal(getFlagValue(args, "-g"), "60");
  assert.equal(getFlagValue(args, "-keyint_min"), "60");
  assert.equal(getFlagValue(args, "-sc_threshold"), "0");
  assert.equal(getFlagValue(args, "-force_key_frames"), "expr:gte(t,n_forced*2)");
  assert.equal(getFlagValue(args, "-b:v"), "2500k");
  assert.equal(getFlagValue(args, "-maxrate"), "3000k");
  assert.equal(getFlagValue(args, "-bufsize"), "6000k");

  // Compliant AAC stereo audio
  assert.equal(getFlagValue(args, "-c:a"), "aac");
  assert.equal(getFlagValue(args, "-b:a"), "128k");
  assert.equal(getFlagValue(args, "-ar"), "44100");
  assert.equal(getFlagValue(args, "-ac"), "2");

  // FLV flags immediately before -f flv <rtmps url>
  const flvIdx = args.indexOf("-f");
  assert.equal(args[flvIdx - 2], "-flvflags");
  assert.equal(args[flvIdx - 1], "no_duration_filesize");
  assert.equal(args[flvIdx + 1], "flv");
  assert.equal(args[flvIdx + 2], "rtmps://a.rtmps.youtube.com:443/live2/test-key-123");
});

test("buildStreamFfmpegArgs overlay path preserves filter args and ensures GOP + AAC flags", () => {
  const args = buildStreamFfmpegArgs("overlay-key", "/media/video.mp4", {
    watermarkPath: "/tmp/logo.png",
    overlayConfig: {
      enabled: true,
      brand: {
        accentColor: "#e11d48",
        fontFamily: "inter",
      },
      watermark: {
        enabled: true,
        url: "https://example.com/logo.png",
        position: "top-right",
        opacity: 0.9,
        scale: 0.12,
      },
      lowerThird: {
        enabled: false,
        headline: "",
        subtitle: "",
        position: "bottom-left",
      },
      nowPlaying: {
        enabled: false,
        prefix: "NOW PLAYING",
        trackTitle: "",
        position: "top-left",
      },
      countdown: {
        enabled: false,
        label: "STARTING IN",
        durationSeconds: 60,
        position: "center",
      },
      ticker: {
        enabled: false,
        text: "",
        speed: "medium",
        position: "bottom",
      },
    },
  });

  // Watermark input + filter graph present
  assert.ok(hasPair(args, "-i", "/tmp/logo.png"));
  assert.ok(args.includes("-filter_complex"));
  const filterComplex = getFlagValue(args, "-filter_complex");
  assert.ok(
    filterComplex?.startsWith(
      "[0:v]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[vcanvas];",
    ),
  );
  assert.ok(filterComplex?.includes("[vcanvas][wm]overlay="));
  assert.ok(hasPair(args, "-map", "[vout]"));

  // No stream copy fallbacks
  assert.equal(hasPair(args, "-c:v", "copy"), false);
  assert.equal(hasPair(args, "-c:a", "copy"), false);

  // Required GOP / pixel format flags present once each
  assert.equal(getFlagValue(args, "-preset"), "superfast");
  assert.equal(hasPair(args, "-tune", "zerolatency"), false);
  assert.equal(getFlagValue(args, "-pix_fmt"), "yuv420p");
  assert.equal(getFlagValue(args, "-g"), "60");
  assert.equal(getFlagValue(args, "-keyint_min"), "60");
  assert.equal(getFlagValue(args, "-sc_threshold"), "0");
  assert.equal(getFlagValue(args, "-force_key_frames"), "expr:gte(t,n_forced*2)");
  assert.equal(args.filter((t) => t === "-g").length, 1);
  assert.equal(args.filter((t) => t === "-pix_fmt").length, 1);
  assert.equal(args.filter((t) => t === "-force_key_frames").length, 1);

  // Compliant AAC audio + flvflags
  assert.equal(getFlagValue(args, "-c:a"), "aac");
  assert.equal(getFlagValue(args, "-ar"), "44100");
  assert.equal(getFlagValue(args, "-flvflags"), "no_duration_filesize");
  assert.equal(getFlagValue(args, "-f"), "flv");
  assert.equal(args.at(-1), "rtmps://a.rtmps.youtube.com:443/live2/overlay-key");
});

test("buildStreamFfmpegArgs single Twitch destination pushes directly to Twitch RTMP", () => {
  const args = buildStreamFfmpegArgs("fallback-yt-key", "/media/loop.mp4", {
    destinations: [
      {
        platform: "twitch",
        label: "Main Twitch",
        rtmpUrl: "rtmps://live.twitch.tv/app/",
        streamKey: "live_123456_secret",
      },
    ],
  });

  const flvIdx = args.indexOf("-f");
  assert.equal(args[flvIdx - 2], "-flvflags");
  assert.equal(args[flvIdx - 1], "no_duration_filesize");
  assert.equal(args[flvIdx + 1], "flv");
  assert.equal(args[flvIdx + 2], "rtmps://live.twitch.tv/app/live_123456_secret");
  assert.equal(args.includes("tee"), false);
  assert.equal(args.some((t) => t.includes("youtube.com")), false);
  assert.equal(args.some((t) => t.includes("fallback-yt-key")), false);
});

test("buildStreamFfmpegArgs multiple destinations uses tee muxer with onfail=ignore", () => {
  const args = buildStreamFfmpegArgs("fallback-key", "/media/loop.mp4", {
    destinations: [
      {
        platform: "youtube",
        label: "YouTube",
        rtmpUrl: "rtmps://a.rtmps.youtube.com:443/live2",
        streamKey: "yt-secret-key",
      },
      {
        platform: "twitch",
        label: "Twitch",
        rtmpUrl: "rtmps://live.twitch.tv/app/",
        streamKey: "tw-secret-key",
      },
    ],
  });

  const teeIdx = args.indexOf("-f");
  assert.equal(getFlagValue(args, "-flags"), "+global_header");
  assert.equal(args[teeIdx + 1], "tee");
  assert.ok(hasPair(args, "-map", "0:v"));
  assert.ok(hasPair(args, "-map", "0:a?"));
  assert.equal(
    args[teeIdx + 2],
    "[f=flv:flvflags=no_duration_filesize:onfail=ignore]rtmps://a.rtmps.youtube.com:443/live2/yt-secret-key|[f=flv:flvflags=no_duration_filesize:onfail=ignore]rtmps://live.twitch.tv/app/tw-secret-key",
  );
  assert.equal(args.includes("-flvflags"), false);
});
