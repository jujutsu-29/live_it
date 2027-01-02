import { ImageResponse } from "next/og"
import { SITE_NAME, SITE_TITLE } from "@/lib/seo"

export const runtime = "edge"
export const alt = SITE_TITLE
export const size = {
  width: 1200,
  height: 630,
}
export const contentType = "image/png"

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#09090b",
          backgroundImage:
            "radial-gradient(circle at 50% 0%, rgba(244, 63, 94, 0.24) 0%, rgba(9, 9, 11, 0) 60%)",
          color: "#fafafa",
          padding: "56px 64px",
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "12px",
                backgroundColor: "rgba(244, 63, 94, 0.16)",
                border: "2px solid rgba(244, 63, 94, 0.45)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  width: "16px",
                  height: "16px",
                  borderRadius: "9999px",
                  backgroundColor: "#f43f5e",
                }}
              />
            </div>
            <div
              style={{
                display: "flex",
                fontSize: "34px",
                fontWeight: 700,
                letterSpacing: "-0.02em",
              }}
            >
              <span>Perma</span>
              <span style={{ color: "#f43f5e" }}>Relay</span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              borderRadius: "9999px",
              border: "1px solid rgba(244, 63, 94, 0.45)",
              backgroundColor: "rgba(244, 63, 94, 0.14)",
              padding: "8px 18px",
              fontSize: "18px",
              fontWeight: 600,
              color: "#fb7185",
              letterSpacing: "0.08em",
            }}
          >
            <div
              style={{
                width: "10px",
                height: "10px",
                borderRadius: "9999px",
                backgroundColor: "#f43f5e",
              }}
            />
            <span>ON AIR · 24/7</span>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "20px",
            maxWidth: "960px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              fontSize: "64px",
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
            }}
          >
            <span>Stream pre-recorded videos live.</span>
            <span style={{ color: "#f43f5e" }}>24/7 from the cloud.</span>
          </div>

          <div
            style={{
              display: "flex",
              fontSize: "26px",
              lineHeight: 1.4,
              color: "#a1a1aa",
              maxWidth: "820px",
            }}
          >
            Upload once, connect YouTube, Twitch, Kick, or RTMP, and stay live around the clock
            with no local computer required.
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid #23232e",
            paddingTop: "24px",
            fontSize: "20px",
            color: "#a1a1aa",
          }}
        >
          <span>{SITE_NAME} Cloud Broadcast Studio</span>
          <span style={{ color: "#e4e4e7" }}>YouTube · Twitch · Kick · RTMP · Cloud</span>
        </div>
      </div>
    ),
    {
      ...size,
    },
  )
}
