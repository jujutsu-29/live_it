import { ImageResponse } from "next/og"

export const runtime = "edge"
export const size = {
  width: 32,
  height: 32,
}
export const contentType = "image/png"

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#09090b",
          borderRadius: "7px",
          border: "2px solid #f43f5e",
          fontFamily: "sans-serif",
          fontSize: "15px",
          fontWeight: 800,
          letterSpacing: "-0.04em",
        }}
      >
        <span style={{ color: "#fafafa" }}>P</span>
        <span style={{ color: "#f43f5e" }}>R</span>
      </div>
    ),
    {
      ...size,
    },
  )
}
