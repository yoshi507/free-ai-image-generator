import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BUILTIN_PRESETS,
  SIZE_PRESETS,
  parseCustomPresets,
  serializeCustomPresets,
  upsertCustomPreset,
  validatePreset,
} from "../src/lib/presets";
import { parseGenerateBody } from "../src/lib/validate";
import { buildImageUrl } from "../src/lib/pollinations";

test("builtin presets and sizes are sane", () => {
  assert.ok(BUILTIN_PRESETS.length >= 5);
  for (const p of [...BUILTIN_PRESETS, ...SIZE_PRESETS]) {
    assert.ok(p.width >= 256 && p.width <= 2048, `${p.width}`);
    assert.ok(p.height >= 256 && p.height <= 2048, `${p.height}`);
  }
  const ids = new Set(BUILTIN_PRESETS.map((p) => p.id));
  assert.equal(ids.size, BUILTIN_PRESETS.length);
});

test("custom presets round-trip through localStorage JSON", () => {
  const preset = {
    id: "custom-1",
    name: "My Look",
    style: "watercolour",
    width: 768,
    height: 1024,
    model: "turbo",
  };
  assert.deepEqual(parseCustomPresets(serializeCustomPresets([preset])), [preset]);
});

test("parseCustomPresets never throws on junk", () => {
  assert.deepEqual(parseCustomPresets(null), []);
  assert.deepEqual(parseCustomPresets("not json"), []);
  assert.deepEqual(parseCustomPresets("{}"), []);
  assert.deepEqual(parseCustomPresets("[1, null, {}]"), []);
});

test("validatePreset clamps dimensions and rejects nameless presets", () => {
  assert.equal(validatePreset({ width: 10 }), null);
  const p = validatePreset({ name: " Big ", width: 99999, height: 1, model: "bad model!" });
  assert.equal(p?.name, "Big");
  assert.equal(p?.width, 2048);
  assert.equal(p?.height, 256);
  assert.equal(p?.model, "flux");
});

test("upsert replaces same-name preset instead of duplicating", () => {
  const a = { id: "1", name: "Look", style: "", width: 512, height: 512, model: "flux" };
  const b = { id: "2", name: "look", style: "ink", width: 1024, height: 1024, model: "flux" };
  const list = upsertCustomPreset([a], b);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, "2");
});

test("API validation keeps original defaults (backwards compat)", () => {
  const r = parseGenerateBody({ prompt: "a quiet harbour" });
  assert.deepEqual(r, {
    ok: true,
    value: {
      prompt: "a quiet harbour",
      style: "",
      width: 1024,
      height: 1024,
      model: "flux",
      seed: undefined,
    },
  });
});

test("API validation rejects short/missing prompts like before", () => {
  for (const body of [{}, { prompt: "x" }, { prompt: 42 }, null, "nope", []]) {
    const r = parseGenerateBody(body);
    assert.equal(r.ok, false, JSON.stringify(body));
  }
  const r = parseGenerateBody({ prompt: "x" });
  if (!r.ok) {
    assert.equal(r.error, "Prompt is required and must be at least 2 characters");
  }
});

test("API validation clamps dimensions and accepts seed", () => {
  const r = parseGenerateBody({
    prompt: "harbour",
    width: 100000,
    height: 12.6,
    model: "turbo",
    seed: 42.9,
    unknownField: true,
  });
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.value.width, 2048);
    assert.equal(r.value.height, 256);
    assert.equal(r.value.model, "turbo");
    assert.equal(r.value.seed, 42);
  }
});

test("buildImageUrl shape unchanged", () => {
  const { url, seed, fullPrompt } = buildImageUrl({
    prompt: "a harbour",
    style: "ink wash",
    width: 768,
    height: 1024,
    model: "flux",
    seed: 7,
  });
  assert.equal(seed, 7);
  assert.equal(fullPrompt, "a harbour, ink wash");
  assert.ok(url.startsWith("https://image.pollinations.ai/prompt/"));
  assert.ok(url.includes("width=768&height=1024"));
  assert.ok(url.includes("model=flux&seed=7"));
});
