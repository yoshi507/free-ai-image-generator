import { NextRequest, NextResponse } from "next/server";
import { buildImageUrl } from "@/lib/pollinations";
import { parseGenerateBody } from "@/lib/validate";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = parseGenerateBody(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }
    const { prompt, style, width, height, model, seed } = parsed.value;

    const authHeader = req.headers.get("authorization");
    const apiKeyUsed = Boolean(authHeader?.startsWith("Bearer "));

    const result = buildImageUrl({ prompt, style, width, height, model, seed });

    return NextResponse.json({
      success: true,
      image_url: result.url,
      prompt: result.fullPrompt,
      model,
      width,
      height,
      seed: result.seed,
      api_key_used: apiKeyUsed,
      generated_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to generate image" }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const prompt = searchParams.get("prompt");

  if (!prompt) {
    return NextResponse.json({
      message: "PixelForge image API",
      usage: "POST /api/v1/generate with JSON { prompt, style?, width?, height? }",
      auth: "Optional: Authorization: Bearer YOUR_API_KEY",
    });
  }

  const result = buildImageUrl({ prompt });
  return NextResponse.json({
    success: true,
    image_url: result.url,
    prompt: result.fullPrompt,
    seed: result.seed,
  });
}
