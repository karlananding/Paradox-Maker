import { ImageResponse } from "next/og";

export const alt = "Paradox Maker — AI Cross-Domain Innovation Engine by Gunu Kim";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Social preview card (Open Graph and Twitter) for links shared on LinkedIn, resumes, etc. */
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "72px 80px",
          background: "#faf9f7",
          color: "#1c1917",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", fontSize: 26, letterSpacing: 6, textTransform: "uppercase", color: "#a8a29e" }}>
          AI Cross-Domain Innovation Engine
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          <div style={{ display: "flex", fontSize: 128, fontWeight: 800, letterSpacing: -4, lineHeight: 1 }}>
            Paradox Maker
          </div>
          <div style={{ display: "flex", fontSize: 36, color: "#57534e", maxWidth: 940, lineHeight: 1.3 }}>
            Skip the obvious. Collide your idea with distant domains into 3 original paradoxes.
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 28 }}>
          <div style={{ display: "flex", gap: 14 }}>
            {["No Direct Match", "No Direct Match", "Similar Match"].map((label, i) => (
              <div
                key={i}
                style={{
                  display: "flex",
                  padding: "8px 20px",
                  borderRadius: 999,
                  fontSize: 22,
                  background: i === 2 ? "#eef2ff" : "#f5f3ff",
                  color: i === 2 ? "#3730a3" : "#475569",
                  border: `2px solid ${i === 2 ? "#c7d2fe" : "#ddd6fe"}`,
                }}
              >
                {label}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", color: "#78716c" }}>by Gunu Kim</div>
        </div>
      </div>
    ),
    size,
  );
}
