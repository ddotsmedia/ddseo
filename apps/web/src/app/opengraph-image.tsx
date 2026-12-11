import { ImageResponse } from "next/og";

export const alt = "DDSEO: see how your website shows up on Google and in AI answers";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 80, background: "#0b1b34", color: "#fff" }}>
        <div style={{ fontSize: 120, fontWeight: 800, color: "#10b981" }}>DDSEO</div>
        <div style={{ fontSize: 48, marginTop: 24, maxWidth: 900 }}>See how your website shows up on Google and in AI answers</div>
        <div style={{ fontSize: 30, marginTop: 32, color: "#9fb3cc" }}>SEO · AEO · GEO · Arabic and English</div>
      </div>
    ),
    size,
  );
}
