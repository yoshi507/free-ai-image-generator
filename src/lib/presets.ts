import { STYLE_PRESETS } from "./pollinations";

export { STYLE_PRESETS };

export const MODELS = [
  { label: "Flux", value: "flux" },
  { label: "Turbo", value: "turbo" },
  { label: "GPT Image", value: "gptimage" },
] as const;

export interface SizePreset {
  label: string;
  width: number;
  height: number;
}

export const SIZE_PRESETS: SizePreset[] = [
  { label: "Square", width: 1024, height: 1024 },
  { label: "Portrait", width: 768, height: 1024 },
  { label: "Landscape", width: 1024, height: 768 },
  { label: "Wide", width: 1280, height: 720 },
  { label: "Story", width: 720, height: 1280 },
];

/** A full generation setup: style + size + model. */
export interface Preset {
  id: string;
  name: string;
  /** Style text appended to the prompt ("" for none). */
  style: string;
  width: number;
  height: number;
  model: string;
}

function styleValue(label: string): string {
  return STYLE_PRESETS.find((p) => p.label === label)?.value ?? "";
}

export const BUILTIN_PRESETS: Preset[] = [
  { id: "builtin-photo", name: "Photo", style: styleValue("Documentary"), width: 1024, height: 1024, model: "flux" },
  { id: "builtin-cinematic", name: "Cinematic", style: styleValue("Editorial"), width: 1280, height: 720, model: "flux" },
  { id: "builtin-poster", name: "Poster", style: styleValue("Ink"), width: 768, height: 1024, model: "flux" },
  { id: "builtin-product", name: "Product", style: styleValue("Studio"), width: 1024, height: 1024, model: "flux" },
  { id: "builtin-noir-story", name: "Noir Story", style: styleValue("Noir"), width: 720, height: 1280, model: "flux" },
  { id: "builtin-3d", name: "3D Render", style: styleValue("Render"), width: 1024, height: 768, model: "flux" },
  { id: "builtin-fast", name: "Fast Draft", style: "", width: 768, height: 768, model: "turbo" },
];

export const CUSTOM_PRESETS_KEY = "pixelforge-presets";
export const MAX_CUSTOM_PRESETS = 24;

const MIN_DIM = 256;
const MAX_DIM = 2048;

function clampDim(v: unknown, fallback: number): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return fallback;
  return Math.min(MAX_DIM, Math.max(MIN_DIM, Math.round(v)));
}

/** Validate/normalise an unknown value into a Preset, or null. */
export function validatePreset(raw: unknown): Preset | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const name = typeof r.name === "string" ? r.name.trim().slice(0, 40) : "";
  if (!name) return null;
  const model =
    typeof r.model === "string" && /^[a-z0-9][a-z0-9-]*$/i.test(r.model)
      ? r.model
      : "flux";
  return {
    id:
      typeof r.id === "string" && r.id
        ? r.id.slice(0, 64)
        : `custom-${name.toLowerCase().replace(/\s+/g, "-")}`,
    name,
    style: typeof r.style === "string" ? r.style.slice(0, 300) : "",
    width: clampDim(r.width, 1024),
    height: clampDim(r.height, 1024),
    model,
  };
}

/** Parse custom presets from localStorage JSON. Never throws. */
export function parseCustomPresets(json: string | null): Preset[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: Preset[] = [];
    for (const item of parsed) {
      const preset = validatePreset(item);
      if (!preset || seen.has(preset.id)) continue;
      seen.add(preset.id);
      out.push(preset);
      if (out.length >= MAX_CUSTOM_PRESETS) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function serializeCustomPresets(presets: Preset[]): string {
  return JSON.stringify(presets.slice(0, MAX_CUSTOM_PRESETS));
}

/** Add a preset, replacing any existing one with the same name. */
export function upsertCustomPreset(list: Preset[], preset: Preset): Preset[] {
  const rest = list.filter(
    (p) => p.id !== preset.id && p.name.toLowerCase() !== preset.name.toLowerCase()
  );
  return [preset, ...rest].slice(0, MAX_CUSTOM_PRESETS);
}
