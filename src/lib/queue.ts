/**
 * Rate-limit-aware task queue.
 *
 * Runs async tasks with:
 *  - a concurrency cap (never more than N in flight),
 *  - a minimum interval between task starts (spreads requests out so a
 *    free upstream like Pollinations is not hammered),
 *  - retry with exponential backoff + jitter for transient failures
 *    (HTTP 429 / 5xx / network errors), honouring a `retryAfterMs`
 *    hint carried on the thrown error when present,
 *  - per-task status callbacks for progress UI,
 *  - cooperative cancellation (queued tasks never start; in-flight
 *    tasks are left to settle).
 */

export type QueueTaskStatus =
  | "queued"
  | "running"
  | "retrying"
  | "done"
  | "failed"
  | "cancelled";

export interface QueueTaskUpdate<T> {
  index: number;
  status: QueueTaskStatus;
  /** 1-based attempt number for running/retrying updates. */
  attempt: number;
  result?: T;
  error?: unknown;
  /** Delay before the next attempt, for retrying updates. */
  retryInMs?: number;
}

export interface QueueOptions {
  /** Max tasks in flight at once. Default 2. */
  concurrency?: number;
  /** Minimum gap between starting two tasks, ms. Default 1200. */
  minIntervalMs?: number;
  /** Retries after the first attempt for transient errors. Default 3. */
  maxRetries?: number;
  /** Base backoff delay, doubled each retry. Default 1500. */
  baseDelayMs?: number;
  /** Cap for a single backoff delay. Default 20000. */
  maxDelayMs?: number;
  /** Injectable sleep (tests). */
  sleep?: (ms: number) => Promise<void>;
  /** Injectable clock (tests). */
  now?: () => number;
  /** Injectable randomness for jitter, 0..1 (tests). */
  random?: () => number;
}

export type Settled<T> =
  | { status: "fulfilled"; value: T }
  | { status: "rejected"; reason: unknown }
  | { status: "cancelled" };

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Errors that are worth retrying: 429, 5xx, or no HTTP status (network). */
export function isRetryableError(err: unknown): boolean {
  if (err && typeof err === "object") {
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number") {
      return status === 429 || status >= 500;
    }
    if ((err as { retryable?: unknown }).retryable === false) return false;
  }
  // No status at all: treat as a transient network failure.
  return true;
}

export function retryAfterMs(err: unknown): number | null {
  if (err && typeof err === "object") {
    const v = (err as { retryAfterMs?: unknown }).retryAfterMs;
    if (typeof v === "number" && Number.isFinite(v) && v >= 0) return v;
  }
  return null;
}

/** Backoff for retry `attempt` (1 = first retry), with full jitter. */
export function backoffMs(
  attempt: number,
  opts: Required<Pick<QueueOptions, "baseDelayMs" | "maxDelayMs">>,
  random: () => number = Math.random,
  hintMs: number | null = null
): number {
  const exp = Math.min(opts.maxDelayMs, opts.baseDelayMs * 2 ** (attempt - 1));
  const jittered = Math.round(exp / 2 + random() * (exp / 2));
  // A server-provided Retry-After always wins if it is longer.
  return hintMs !== null ? Math.max(jittered, hintMs) : jittered;
}

export class RateLimitedQueue {
  private readonly concurrency: number;
  private readonly minIntervalMs: number;
  private readonly maxRetries: number;
  private readonly baseDelayMs: number;
  private readonly maxDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly random: () => number;
  private cancelled = false;
  private lastStartAt = 0;
  private startGate: Promise<void> = Promise.resolve();

  constructor(opts: QueueOptions = {}) {
    this.concurrency = Math.max(1, Math.floor(opts.concurrency ?? 2));
    this.minIntervalMs = Math.max(0, opts.minIntervalMs ?? 1200);
    this.maxRetries = Math.max(0, Math.floor(opts.maxRetries ?? 3));
    this.baseDelayMs = opts.baseDelayMs ?? 1500;
    this.maxDelayMs = opts.maxDelayMs ?? 20000;
    this.sleep = opts.sleep ?? defaultSleep;
    this.now = opts.now ?? Date.now;
    this.random = opts.random ?? Math.random;
  }

  cancel() {
    this.cancelled = true;
  }

  get isCancelled() {
    return this.cancelled;
  }

  /** Serialises task starts so minIntervalMs is respected globally. */
  private waitForStartSlot(): Promise<void> {
    const gate = this.startGate.then(async () => {
      if (this.minIntervalMs > 0 && this.lastStartAt > 0) {
        const wait = this.lastStartAt + this.minIntervalMs - this.now();
        if (wait > 0) await this.sleep(wait);
      }
      this.lastStartAt = this.now();
    });
    // Keep the chain alive even if a sleep rejects.
    this.startGate = gate.catch(() => undefined);
    return gate;
  }

  async runAll<T>(
    tasks: Array<() => Promise<T>>,
    onUpdate?: (update: QueueTaskUpdate<T>) => void
  ): Promise<Array<Settled<T>>> {
    const results: Array<Settled<T>> = new Array(tasks.length);
    tasks.forEach((_, index) =>
      onUpdate?.({ index, status: "queued", attempt: 0 })
    );

    let nextIndex = 0;
    const worker = async () => {
      for (;;) {
        const index = nextIndex++;
        if (index >= tasks.length) return;
        if (this.cancelled) {
          results[index] = { status: "cancelled" };
          onUpdate?.({ index, status: "cancelled", attempt: 0 });
          continue;
        }
        results[index] = await this.runOne(tasks[index], index, onUpdate);
      }
    };

    const workers = Array.from(
      { length: Math.min(this.concurrency, tasks.length) },
      () => worker()
    );
    await Promise.all(workers);
    return results;
  }

  private async runOne<T>(
    task: () => Promise<T>,
    index: number,
    onUpdate?: (update: QueueTaskUpdate<T>) => void
  ): Promise<Settled<T>> {
    let attempt = 0;
    for (;;) {
      attempt++;
      await this.waitForStartSlot();
      if (this.cancelled && attempt === 1) {
        onUpdate?.({ index, status: "cancelled", attempt: 0 });
        return { status: "cancelled" };
      }
      onUpdate?.({ index, status: "running", attempt });
      try {
        const value = await task();
        onUpdate?.({ index, status: "done", attempt, result: value });
        return { status: "fulfilled", value };
      } catch (err) {
        const retriesLeft = attempt <= this.maxRetries;
        if (!retriesLeft || !isRetryableError(err) || this.cancelled) {
          onUpdate?.({ index, status: "failed", attempt, error: err });
          return { status: "rejected", reason: err };
        }
        const delay = backoffMs(
          attempt,
          { baseDelayMs: this.baseDelayMs, maxDelayMs: this.maxDelayMs },
          this.random,
          retryAfterMs(err)
        );
        onUpdate?.({
          index,
          status: "retrying",
          attempt,
          error: err,
          retryInMs: delay,
        });
        await this.sleep(delay);
      }
    }
  }
}
