/**
 * Validation for POST /api/v1/generate.
 *
 * Backwards compatible with the original endpoint: same required prompt
 * (min 2 chars), same defaults (1024x1024, flux), unknown fields ignored.
 * Dimensions are now clamped to the same 256..2048 range the MCP tool
 * already enforced, and an optional integer `seed` is accepted (additive).
 */

export interface GenerateRequest {
  prompt: string;
  style: string;
  width: number;
  height: number;
  model: string;
  seed?: number;
}

export type ValidationResult =
  | { ok: true; value: GenerateRequest }
  | { ok: false; error: string };

export const MIN_DIMENSION = 256;
export const MAX_DIMENSION = 2048;
export const MAX_PROMPT_LENGTH = 1500;

function dimension(v: unknown, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.min(MAX_DIMENSION, Math.max(MIN_DIMENSION, Math.round(v)));
}

export function parseGenerateBody(body: unknown): ValidationResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }
  const b = body as Record<string, unknown>;

  const prompt = typeof b.prompt === "string" ? b.prompt : "";
  if (prompt.trim().length < 2) {
    return {
      ok: false,
      error: "Prompt is required and must be at least 2 characters",
    };
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    return {
      ok: false,
      error: `Prompt must be at most ${MAX_PROMPT_LENGTH} characters`,
    };
  }

  const style = typeof b.style === "string" ? b.style.slice(0, 300) : "";
  const model =
    typeof b.model === "string" && /^[a-z0-9][a-z0-9-]*$/i.test(b.model)
      ? b.model
      : "flux";
  const seed =
    typeof b.seed === "number" && Number.isFinite(b.seed)
      ? Math.trunc(b.seed)
      : undefined;

  return {
    ok: true,
    value: {
      prompt,
      style,
      width: dimension(b.width, 1024),
      height: dimension(b.height, 1024),
      model,
      seed,
    },
  };
}
