"use client";

import { useState, useEffect, useRef } from "react";
import {
  Sparkles,
  Key,
  History,
  BookOpen,
  Download,
  ExternalLink,
  Copy,
  Check,
  Plus,
  Trash2,
  Image as ImageIcon,
  Zap,
  Bot,
  Layers,
  Shuffle,
  Bookmark,
  X,
  DownloadCloud,
} from "lucide-react";
import { STYLE_PRESETS, buildImageUrl } from "@/lib/pollinations";
import { RateLimitedQueue, type QueueTaskStatus } from "@/lib/queue";
import {
  BUILTIN_PRESETS,
  CUSTOM_PRESETS_KEY,
  MODELS,
  SIZE_PRESETS,
  parseCustomPresets,
  serializeCustomPresets,
  upsertCustomPreset,
  type Preset,
} from "@/lib/presets";

type JobState = {
  index: number;
  status: QueueTaskStatus;
  attempt: number;
  url?: string;
  error?: string;
};

const BATCH_COUNTS = [1, 2, 4, 6, 8] as const;

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};

type GeneratedImage = {
  id: string;
  prompt: string;
  url: string;
  createdAt: number;
};

type ApiKey = {
  id: string;
  name: string;
  key: string;
  createdAt: number;
};

type Tab = "generate" | "keys" | "history" | "docs";

const TABS: { id: Tab; label: string; icon: typeof ImageIcon }[] = [
  { id: "generate", label: "Generate", icon: ImageIcon },
  { id: "keys", label: "API Keys", icon: Key },
  { id: "history", label: "History", icon: History },
  { id: "docs", label: "Docs", icon: BookOpen },
];

function cn(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function preload(src: string) {
  return new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Image failed to load"));
    img.src = src;
  });
}

export default function Home() {
  const [tab, setTab] = useState<Tab>("generate");
  const [hydrated, setHydrated] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [style, setStyle] = useState("");
  const [loading, setLoading] = useState(false);
  const [currentUrl, setCurrentUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<GeneratedImage[]>([]);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [keyName, setKeyName] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [width, setWidth] = useState(1024);
  const [height, setHeight] = useState(1024);
  const [model, setModel] = useState("flux");
  const [batchCount, setBatchCount] = useState<number>(1);
  const [jobs, setJobs] = useState<JobState[]>([]);
  const [batchResults, setBatchResults] = useState<GeneratedImage[]>([]);
  const [customPresets, setCustomPresets] = useState<Preset[]>([]);
  const [presetName, setPresetName] = useState("");
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const queueRef = useRef<RateLimitedQueue | null>(null);

  useEffect(() => {
    try {
      const h = localStorage.getItem("pixelforge-history");
      if (h) setHistory(JSON.parse(h));
      const k = localStorage.getItem("pixelforge-keys");
      if (k) setApiKeys(JSON.parse(k));
      setCustomPresets(parseCustomPresets(localStorage.getItem(CUSTOM_PRESETS_KEY)));
    } catch {}
    setHydrated(true);
    const onInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as InstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => window.removeEventListener("beforeinstallprompt", onInstall);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem("pixelforge-history", JSON.stringify(history.slice(0, 36)));
  }, [history, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem("pixelforge-keys", JSON.stringify(apiKeys));
  }, [apiKeys, hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    localStorage.setItem(CUSTOM_PRESETS_KEY, serializeCustomPresets(customPresets));
  }, [customPresets, hydrated]);

  async function generateOne(seed: number): Promise<GeneratedImage> {
    const res = await fetch("/api/v1/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: prompt.trim(), style, width, height, model, seed }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success || !data.image_url) {
      const err = new Error(data.error || "Generation failed") as Error & {
        status?: number;
        retryAfterMs?: number;
      };
      err.status = res.status;
      const retryAfter = Number(res.headers.get("retry-after"));
      if (Number.isFinite(retryAfter) && retryAfter > 0) {
        err.retryAfterMs = retryAfter * 1000;
      }
      throw err;
    }
    try {
      await preload(data.image_url);
    } catch {
      // Upstream image not ready / rate limited: retryable via the queue.
      const err = new Error("Image failed to load") as Error & { status?: number };
      err.status = 502;
      throw err;
    }
    return {
      id: crypto.randomUUID(),
      prompt: data.prompt || prompt,
      url: data.image_url,
      createdAt: Date.now(),
    };
  }

  async function generateBatch(count: number) {
    if (!prompt.trim() || loading) return;
    setLoading(true);
    setError(null);
    if (count === 1) setCurrentUrl(null);
    setBatchResults([]);
    setJobs(
      Array.from({ length: count }, (_, index) => ({
        index,
        status: "queued" as QueueTaskStatus,
        attempt: 0,
      }))
    );
    const queue = new RateLimitedQueue({
      concurrency: 2,
      minIntervalMs: 1500,
      maxRetries: 3,
      baseDelayMs: 2000,
    });
    queueRef.current = queue;
    const tasks = Array.from({ length: count }, () => async () => {
      // Fresh seed per attempt: retries and variations never collide.
      try {
        return await generateOne(Math.floor(Math.random() * 1_000_000));
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 429 || (status && status < 500)) throw err; // 429: let the queue back off
        // Fall back to a direct Pollinations URL before giving up to retry.
        const fallback = buildImageUrl({
          prompt,
          style,
          width,
          height,
          model,
          seed: Math.floor(Math.random() * 1_000_000),
        });
        await preload(fallback.url);
        return {
          id: crypto.randomUUID(),
          prompt: fallback.fullPrompt,
          url: fallback.url,
          createdAt: Date.now(),
        } satisfies GeneratedImage;
      }
    });
    const settled = await queue.runAll(tasks, (update) => {
      setJobs((prev) =>
        prev.map((job) =>
          job.index === update.index
            ? {
                ...job,
                status: update.status,
                attempt: update.attempt,
                url: update.result?.url ?? job.url,
                error:
                  update.status === "failed"
                    ? update.error instanceof Error
                      ? update.error.message
                      : "Failed"
                    : job.error,
              }
            : job
        )
      );
      if (update.status === "done" && update.result) {
        const image = update.result;
        setBatchResults((prev) => [...prev, image]);
        setCurrentUrl(image.url);
        setHistory((prev) => [image, ...prev].slice(0, 36));
      }
    });
    const failed = settled.filter((r) => r.status === "rejected").length;
    const cancelled = settled.filter((r) => r.status === "cancelled").length;
    if (failed > 0) {
      setError(
        `${failed} of ${count} image${count === 1 ? "" : "s"} failed after retries — the free upstream may be rate limiting. Try again in a moment.`
      );
    } else if (cancelled > 0) {
      setError(`Cancelled — ${cancelled} image${cancelled === 1 ? "" : "s"} not generated.`);
    }
    queueRef.current = null;
    setLoading(false);
  }

  function generate() {
    return generateBatch(batchCount);
  }

  function variations() {
    return generateBatch(4);
  }

  function applyPreset(preset: Preset) {
    setStyle(preset.style);
    setWidth(preset.width);
    setHeight(preset.height);
    setModel(preset.model);
  }

  function savePreset() {
    const name = presetName.trim();
    if (!name) return;
    setCustomPresets((prev) =>
      upsertCustomPreset(prev, {
        id: `custom-${crypto.randomUUID()}`,
        name: name.slice(0, 40),
        style,
        width,
        height,
        model,
      })
    );
    setPresetName("");
  }

  function createKey() {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    const key: ApiKey = {
      id: crypto.randomUUID(),
      name: keyName.trim() || `Key ${apiKeys.length + 1}`,
      key: `sk_live_${hex}`,
      createdAt: Date.now(),
    };
    setApiKeys((prev) => [key, ...prev]);
    setKeyName("");
  }

  function copy(text: string) {
    void navigator.clipboard.writeText(text);
    setCopied(text);
    window.setTimeout(() => setCopied(null), 1600);
  }

  async function download(url: string, name: string) {
    try {
      const res = await fetch(url);
      const blob = await res.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `pixelforge-${name.slice(0, 24).replace(/\s+/g, "-")}.png`;
      a.click();
    } catch {
      window.open(url, "_blank");
    }
  }

  return (
    <div className="min-h-dvh flex flex-col">
      <header className="sticky top-0 z-40 border-b border-border bg-bg/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 items-center justify-center rounded-lg border border-border-strong bg-subtle">
              <Sparkles className="size-4 text-primary" strokeWidth={1.75} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <p className="font-[family-name:var(--font-display)] text-lg leading-tight tracking-tight">
                  PixelForge
                </p>
                <span className="rounded-md bg-subtle border border-border px-1.5 py-0.5 text-[10px] font-medium text-muted tabular-nums">
                  v0.6
                </span>
              </div>
              <p className="text-xs text-faint">Image API</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {installPrompt && (
              <button
                type="button"
                onClick={() => {
                  void installPrompt.prompt();
                  void installPrompt.userChoice.then(() => setInstallPrompt(null));
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-primary/60 bg-subtle px-2.5 py-1 text-[11px] font-medium text-fg hover:border-primary"
              >
                <DownloadCloud className="size-3.5" strokeWidth={1.75} />
                Install app
              </button>
            )}
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-border bg-subtle px-2.5 py-1 text-[11px] font-medium text-muted">
              <Bot className="size-3.5 text-primary" strokeWidth={1.75} />
              MCP Ready
            </span>
            <nav className="hidden md:flex items-center gap-1">
              {TABS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "flex h-11 items-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors",
                    tab === item.id
                      ? "bg-subtle text-fg"
                      : "text-muted hover:text-fg hover:bg-subtle/60"
                  )}
                >
                  <item.icon className="size-4" strokeWidth={1.75} />
                  {item.label}
                </button>
              ))}
            </nav>
          </div>
        </div>
        <div className="flex md:hidden border-t border-border">
          {TABS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={cn(
                "flex-1 h-12 text-sm font-medium",
                tab === item.id
                  ? "text-fg border-b-2 border-primary"
                  : "text-faint"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        {tab === "generate" && (
          <section className="space-y-8">
            <div className="max-w-xl">
              <h1 className="font-[family-name:var(--font-display)] text-3xl md:text-4xl tracking-tight leading-tight">
                Still images, on demand
              </h1>
              <p className="mt-3 text-muted leading-relaxed">
                Describe a scene. PixelForge returns a still from open models —
                free, unlimited, no account. Now with MCP for AI agents.
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-5 md:p-6">
              <label className="block text-sm font-medium text-muted mb-2" htmlFor="prompt">
                Prompt
              </label>
              <textarea
                id="prompt"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="A quiet reading room at dusk, oak shelves, a single lamp, dust in the air"
                className="min-h-28 w-full rounded-xl border border-border bg-bg px-3 py-3 text-sm text-fg placeholder:text-faint resize-none focus:outline-none focus:border-border-strong focus:ring-2 focus:ring-primary/30"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void generate();
                  }
                }}
              />
              <p className="mt-5 mb-3 text-sm font-medium text-muted">Style</p>
              <div className="flex flex-wrap gap-2">
                {STYLE_PRESETS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setStyle(style === preset.value ? "" : preset.value)
                    }
                    className={cn(
                      "h-10 px-3 rounded-lg text-sm font-medium border transition-colors",
                      style === preset.value
                        ? "bg-primary text-primary-fg border-primary"
                        : "bg-subtle text-muted border-border hover:text-fg"
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <p className="mt-5 mb-3 text-sm font-medium text-muted">Size</p>
              <div className="flex flex-wrap gap-2">
                {SIZE_PRESETS.map((size) => (
                  <button
                    key={size.label}
                    type="button"
                    onClick={() => { setWidth(size.width); setHeight(size.height); }}
                    className={cn(
                      "h-10 px-3 rounded-lg text-sm font-medium border transition-colors",
                      width === size.width && height === size.height
                        ? "bg-primary text-primary-fg border-primary"
                        : "bg-subtle text-muted border-border hover:text-fg"
                    )}
                  >
                    {size.label} <span className="opacity-70 tabular-nums">{size.width}×{size.height}</span>
                  </button>
                ))}
              </div>

              <p className="mt-5 mb-3 text-sm font-medium text-muted">Model</p>
              <div className="flex flex-wrap gap-2">
                {MODELS.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setModel(m.value)}
                    className={cn(
                      "h-10 px-3 rounded-lg text-sm font-medium border transition-colors",
                      model === m.value
                        ? "bg-primary text-primary-fg border-primary"
                        : "bg-subtle text-muted border-border hover:text-fg"
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <p className="mt-5 mb-3 flex items-center gap-1.5 text-sm font-medium text-muted">
                <Bookmark className="size-4" strokeWidth={1.75} /> Presets
              </p>
              <div className="flex flex-wrap gap-2">
                {BUILTIN_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    title={`${preset.width}×${preset.height} · ${preset.model}`}
                    onClick={() => applyPreset(preset)}
                    className="h-10 px-3 rounded-lg text-sm font-medium border bg-subtle text-muted border-border hover:text-fg transition-colors"
                  >
                    {preset.name}
                  </button>
                ))}
                {customPresets.map((preset) => (
                  <span
                    key={preset.id}
                    className="inline-flex h-10 items-center rounded-lg border border-primary/50 bg-subtle text-sm font-medium text-fg"
                  >
                    <button
                      type="button"
                      title={`${preset.width}×${preset.height} · ${preset.model}`}
                      onClick={() => applyPreset(preset)}
                      className="h-full px-3"
                    >
                      {preset.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete preset ${preset.name}`}
                      onClick={() =>
                        setCustomPresets((prev) => prev.filter((x) => x.id !== preset.id))
                      }
                      className="flex h-full items-center px-2 text-faint hover:text-danger"
                    >
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
              <div className="mt-3 flex flex-col sm:flex-row gap-3">
                <input
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="Save current style + size + model as…"
                  maxLength={40}
                  className="h-11 flex-1 rounded-xl border border-border bg-bg px-3 text-sm text-fg placeholder:text-faint focus:outline-none focus:border-border-strong focus:ring-2 focus:ring-primary/30"
                  onKeyDown={(e) => { if (e.key === "Enter") savePreset(); }}
                />
                <button
                  type="button"
                  disabled={!presetName.trim()}
                  onClick={savePreset}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-subtle px-5 text-sm font-medium text-fg hover:border-border-strong disabled:opacity-40"
                >
                  <Plus className="size-4" /> Save preset
                </button>
              </div>

              <p className="mt-5 mb-3 flex items-center gap-1.5 text-sm font-medium text-muted">
                <Layers className="size-4" strokeWidth={1.75} /> Batch
                <span className="font-normal text-faint">— queued, max 2 at a time</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {BATCH_COUNTS.map((count) => (
                  <button
                    key={count}
                    type="button"
                    onClick={() => setBatchCount(count)}
                    className={cn(
                      "h-10 px-3 rounded-lg text-sm font-medium border transition-colors tabular-nums",
                      batchCount === count
                        ? "bg-primary text-primary-fg border-primary"
                        : "bg-subtle text-muted border-border hover:text-fg"
                    )}
                  >
                    {count === 1 ? "Single" : `${count} images`}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={loading || !prompt.trim()}
                onClick={() => void generate()}
                className="mt-6 w-full h-12 rounded-xl font-semibold bg-primary text-primary-fg hover:opacity-90 disabled:opacity-40 transition-all flex items-center justify-center gap-2 active:scale-[0.98]"
              >
                {loading ? (
                  <>
                    <span className="size-4 rounded-full border-2 border-primary-fg/30 border-t-primary-fg animate-spin" />
                    Rendering
                  </>
                ) : (
                  <>
                    <Zap className="size-4" strokeWidth={1.75} />
                    {batchCount === 1 ? "Generate" : `Generate ${batchCount} images`}
                  </>
                )}
              </button>
              {error && (
                <p className="mt-4 text-center text-sm text-danger">{error}</p>
              )}
            </div>


            {jobs.length > 0 && (
              <div className="rounded-2xl border border-border bg-surface p-5">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium text-muted">
                    {loading ? "Generating" : "Batch"} —{" "}
                    <span className="tabular-nums">
                      {jobs.filter((j) => j.status === "done").length}/{jobs.length} done
                    </span>
                  </p>
                  {loading && (
                    <button
                      type="button"
                      onClick={() => queueRef.current?.cancel()}
                      className="flex h-9 items-center gap-1.5 rounded-lg border border-border bg-subtle px-3 text-sm hover:border-border-strong"
                    >
                      <X className="size-4" /> Cancel queue
                    </button>
                  )}
                </div>
                <div
                  className="mt-3 h-2 overflow-hidden rounded-full bg-subtle"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={jobs.length}
                  aria-valuenow={jobs.filter((j) => ["done", "failed", "cancelled"].includes(j.status)).length}
                >
                  <div
                    className="h-full rounded-full bg-primary transition-all duration-300"
                    style={{
                      width: `${(jobs.filter((j) => ["done", "failed", "cancelled"].includes(j.status)).length / jobs.length) * 100}%`,
                    }}
                  />
                </div>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {jobs.map((job) => (
                    <li
                      key={job.index}
                      className={cn(
                        "rounded-lg border px-2.5 py-1 text-xs font-medium tabular-nums",
                        job.status === "done" && "border-ok/50 text-ok",
                        job.status === "failed" && "border-danger/50 text-danger",
                        job.status === "running" && "border-primary/60 text-fg",
                        job.status === "retrying" && "border-danger/40 text-muted",
                        (job.status === "queued" || job.status === "cancelled") &&
                          "border-border text-faint"
                      )}
                      title={job.error}
                    >
                      #{job.index + 1} {job.status}
                      {job.attempt > 1 ? ` · try ${job.attempt}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {batchResults.length > 1 && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                {batchResults.map((item) => (
                  <div
                    key={item.id}
                    className="group relative overflow-hidden rounded-xl border border-border bg-subtle"
                    style={{ aspectRatio: `${width} / ${height}` }}
                  >
                    <img src={item.url} alt="" className="h-full w-full object-cover" />
                    <div className="absolute bottom-2 right-2 flex gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        type="button"
                        aria-label="Download image"
                        onClick={() => void download(item.url, item.prompt)}
                        className="flex size-9 items-center justify-center rounded-lg bg-bg/80 border border-border backdrop-blur hover:bg-bg"
                      >
                        <Download className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="View image"
                        onClick={() => setCurrentUrl(item.url)}
                        className="flex size-9 items-center justify-center rounded-lg bg-bg/80 border border-border backdrop-blur hover:bg-bg"
                      >
                        <ExternalLink className="size-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {(currentUrl || loading) && (
              <div className="rounded-2xl border border-border bg-surface overflow-hidden">
                <div className="relative max-w-xl mx-auto bg-subtle" style={{ aspectRatio: `${width} / ${height}` }}>
                  {loading && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                      <div className="size-10 rounded-full border-2 border-border-strong border-t-primary animate-spin" />
                      <p className="text-sm text-muted">Composing the frame</p>
                    </div>
                  )}
                  {currentUrl && !loading && (
                    <>
                      <img
                        src={currentUrl}
                        alt="Generated still"
                        className="h-full w-full object-cover"
                      />
                      <div className="absolute bottom-4 right-4 flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          disabled={loading || !prompt.trim()}
                          onClick={() => void variations()}
                          className="flex h-10 items-center gap-1.5 rounded-lg bg-bg/80 border border-border px-3 text-sm backdrop-blur hover:bg-bg disabled:opacity-40"
                        >
                          <Shuffle className="size-4" /> 4 variations
                        </button>
                        <button
                          type="button"
                          onClick={() => void download(currentUrl, prompt)}
                          className="flex h-10 items-center gap-1.5 rounded-lg bg-bg/80 border border-border px-3 text-sm backdrop-blur hover:bg-bg"
                        >
                          <Download className="size-4" /> Download
                        </button>
                        <a
                          href={currentUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex h-10 items-center gap-1.5 rounded-lg bg-bg/80 border border-border px-3 text-sm backdrop-blur hover:bg-bg"
                        >
                          <ExternalLink className="size-4" /> Open
                        </a>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        )}

        {tab === "keys" && (
          <section className="mx-auto max-w-2xl space-y-6">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-2xl tracking-tight">
                API keys
              </h2>
              <p className="mt-2 text-sm text-muted leading-relaxed">
                Issue a key, then call the generate endpoint from your own app.
                Keys stay in this browser.
              </p>
            </div>
            <div className="rounded-2xl border border-border bg-surface p-5">
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  placeholder="Key name, e.g. Studio script"
                  className="h-11 flex-1 rounded-xl border border-border bg-bg px-3 text-sm text-fg placeholder:text-faint focus:outline-none focus:border-border-strong focus:ring-2 focus:ring-primary/30"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") createKey();
                  }}
                />
                <button
                  type="button"
                  onClick={createKey}
                  className="flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-medium text-primary-fg hover:opacity-90"
                >
                  <Plus className="size-4" /> Create key
                </button>
              </div>
            </div>
            {!hydrated ? (
              <div className="h-32 rounded-xl bg-subtle animate-pulse" />
            ) : apiKeys.length === 0 ? (
              <div className="rounded-2xl border border-border bg-surface py-16 text-center">
                <Key className="mx-auto size-8 text-faint" strokeWidth={1.5} />
                <p className="mt-3 text-sm text-muted">No keys yet</p>
              </div>
            ) : (
              <ul className="space-y-3">
                {apiKeys.map((k) => (
                  <li
                    key={k.id}
                    className="rounded-xl border border-border bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="font-medium">{k.name}</p>
                      <p className="text-xs text-faint mt-0.5 tabular-nums">
                        {new Date(k.createdAt).toLocaleDateString()}
                      </p>
                      <code className="mt-2 block truncate text-xs font-mono text-muted">
                        {k.key}
                      </code>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copy(k.key)}
                        className="flex h-9 items-center gap-1.5 rounded-lg border border-border bg-subtle px-3 text-sm hover:border-border-strong"
                      >
                        {copied === k.key ? (
                          <Check className="size-4 text-ok" />
                        ) : (
                          <Copy className="size-4" />
                        )}
                        {copied === k.key ? "Copied" : "Copy"}
                      </button>
                      <button
                        type="button"
                        aria-label="Delete key"
                        onClick={() =>
                          setApiKeys((prev) => prev.filter((x) => x.id !== k.id))
                        }
                        className="flex size-9 items-center justify-center rounded-lg hover:bg-danger/15"
                      >
                        <Trash2 className="size-4 text-danger" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {tab === "history" && (
          <section className="space-y-6">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-2xl tracking-tight">
                History
              </h2>
              <p className="mt-2 text-sm text-muted">
                Recent stills from this browser
              </p>
            </div>
            {!hydrated ? (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="aspect-square rounded-xl bg-subtle animate-pulse"
                  />
                ))}
              </div>
            ) : history.length === 0 ? (
              <div className="rounded-2xl border border-border bg-surface py-20 text-center">
                <History className="mx-auto size-8 text-faint" strokeWidth={1.5} />
                <p className="mt-3 text-sm text-muted">Nothing generated yet</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                {history.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="group relative aspect-square overflow-hidden rounded-xl border border-border bg-subtle text-left"
                    onClick={() => {
                      setCurrentUrl(item.url);
                      setPrompt(item.prompt);
                      setTab("generate");
                    }}
                  >
                    <img
                      src={item.url}
                      alt=""
                      className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
                    />
                    <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-bg/90 to-transparent p-3 text-xs opacity-0 group-hover:opacity-100 transition-opacity line-clamp-2">
                      {item.prompt}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {tab === "docs" && (
          <section className="mx-auto max-w-2xl space-y-6">
            <div>
              <h2 className="font-[family-name:var(--font-display)] text-2xl tracking-tight">
                API & MCP
              </h2>
              <p className="mt-2 text-sm text-muted">
                Call PixelForge from any client that can POST JSON, or connect AI agents via MCP.
              </p>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-5 space-y-5">
              <div>
                <p className="text-sm font-medium text-muted mb-2">REST Endpoint</p>
                <code className="block rounded-xl bg-bg border border-border px-3 py-3 text-sm font-mono text-fg">
                  POST /api/v1/generate
                </code>
              </div>
              <div>
                <p className="text-sm font-medium text-muted mb-2">Body</p>
                <pre className="rounded-xl bg-bg border border-border px-3 py-3 text-sm font-mono text-muted overflow-x-auto">{`{
  "prompt": "a quiet harbour at dawn",
  "style": "editorial photography",
  "width": 1024,
  "height": 1024
}`}</pre>
              </div>
              <div>
                <p className="text-sm font-medium text-muted mb-2">
                  Header (optional)
                </p>
                <pre className="rounded-xl bg-bg border border-border px-3 py-3 text-sm font-mono text-muted overflow-x-auto">
                  Authorization: Bearer sk_live_…
                </pre>
              </div>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Bot className="size-4 text-primary" strokeWidth={1.75} />
                <h3 className="font-medium">MCP Endpoint</h3>
                <span className="rounded-md bg-subtle border border-border px-1.5 py-0.5 text-[10px] font-medium text-muted">
                  Streamable HTTP
                </span>
              </div>
              <code className="block rounded-xl bg-bg border border-border px-3 py-3 text-sm font-mono text-fg">
                /api/mcp
              </code>
              <p className="text-sm text-muted leading-relaxed">
                Point Cursor, Claude Desktop, or any MCP client at this URL.
                Authentication: <strong className="text-fg">none</strong> — fully open,
                same as the free generation API. No OAuth, no DCR, no API key required.
              </p>
              <pre className="rounded-xl bg-bg border border-border px-3 py-3 text-xs font-mono text-muted overflow-x-auto">{`{
  "mcpServers": {
    "pixelforge": {
      "url": "https://free-ai-image-generator-yoshi507s-projects.vercel.app/api/mcp"
    }
  }
}`}</pre>
            </div>

            <div className="rounded-2xl border border-border bg-surface p-5">
              <h3 className="font-medium">Who renders the image</h3>
              <p className="mt-2 text-sm text-muted leading-relaxed">
                Frames are produced by Pollinations, a public open-model service
                (Flux and related checkpoints). PixelForge does not bill for
                generation and does not require an account.
              </p>
            </div>
          </section>
        )}
      </main>

      <footer className="border-t border-border py-6 text-center text-xs text-faint">
        PixelForge v0.6 · open models via Pollinations · MCP Ready
      </footer>
    </div>
  );
}
