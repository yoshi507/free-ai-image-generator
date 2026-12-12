import { ImageResponse } from "next/og";
import { NextRequest } from "next/server";

/**
 * PWA / favicon icons, generated server-side so the repo needs no
 * binary assets. /icons/192, /icons/512, /icons/180 (apple touch).
 * Add ?maskable=1 for a maskable variant with extra safe-zone padding.
 */
const ALLOWED = new Set([180, 192, 512]);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ size: string }> }
) {
  const { size: sizeParam } = await params;
  const size = Number(sizeParam);
  if (!ALLOWED.has(size)) {
    return new Response("Unsupported icon size", { status: 404 });
  }
  const maskable = req.nextUrl.searchParams.get("maskable") === "1";
  const pad = maskable ? size * 0.18 : size * 0.08;
  const inner = size - pad * 2;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0a0a0b",
        }}
      >
        <div
          style={{
            width: inner,
            height: inner,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            borderRadius: inner * 0.22,
            background: "linear-gradient(135deg, #f4f4f5 0%, #a1a1aa 100%)",
            color: "#0a0a0b",
            fontSize: inner * 0.58,
            fontWeight: 700,
            fontFamily: "Georgia, serif",
          }}
        >
          P
        </div>
      </div>
    ),
    {
      width: size,
      height: size,
      headers: {
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    }
  );
}
