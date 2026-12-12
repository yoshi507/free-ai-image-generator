import { test } from "node:test";
import assert from "node:assert/strict";
import {
  RateLimitedQueue,
  backoffMs,
  isRetryableError,
} from "../src/lib/queue";

const noSleep = async () => {};

test("concurrency cap is never exceeded", async () => {
  let inFlight = 0;
  let peak = 0;
  const queue = new RateLimitedQueue({
    concurrency: 2,
    minIntervalMs: 0,
    sleep: noSleep,
  });
  const tasks = Array.from({ length: 8 }, () => async () => {
    inFlight++;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 10));
    inFlight--;
    return true;
  });
  const results = await queue.runAll(tasks);
  assert.equal(peak, 2);
  assert.ok(results.every((r) => r.status === "fulfilled"));
});

test("transient 429 failures retry with backoff then succeed", async () => {
  const sleeps: number[] = [];
  let calls = 0;
  const queue = new RateLimitedQueue({
    concurrency: 1,
    minIntervalMs: 0,
    maxRetries: 3,
    baseDelayMs: 100,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0,
  });
  const [result] = await queue.runAll([
    async () => {
      calls++;
      if (calls < 3) {
        throw Object.assign(new Error("rate limited"), { status: 429 });
      }
      return "ok";
    },
  ]);
  assert.deepEqual(result, { status: "fulfilled", value: "ok" });
  assert.equal(calls, 3);
  // Backoff grows: 50ms then 100ms with zero jitter (half of 100, 200).
  assert.deepEqual(sleeps, [50, 100]);
});

test("Retry-After hint overrides shorter backoff", async () => {
  const sleeps: number[] = [];
  let calls = 0;
  const queue = new RateLimitedQueue({
    concurrency: 1,
    minIntervalMs: 0,
    baseDelayMs: 100,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    random: () => 0,
  });
  await queue.runAll([
    async () => {
      calls++;
      if (calls === 1) {
        throw Object.assign(new Error("slow down"), {
          status: 429,
          retryAfterMs: 5000,
        });
      }
      return "ok";
    },
  ]);
  assert.deepEqual(sleeps, [5000]);
});

test("non-retryable 400 fails fast without retries", async () => {
  let calls = 0;
  const queue = new RateLimitedQueue({
    concurrency: 1,
    minIntervalMs: 0,
    sleep: noSleep,
  });
  const [result] = await queue.runAll([
    async () => {
      calls++;
      throw Object.assign(new Error("bad prompt"), { status: 400 });
    },
  ]);
  assert.equal(calls, 1);
  assert.equal(result.status, "rejected");
});

test("retries are capped", async () => {
  let calls = 0;
  const queue = new RateLimitedQueue({
    concurrency: 1,
    minIntervalMs: 0,
    maxRetries: 2,
    sleep: noSleep,
  });
  const [result] = await queue.runAll([
    async () => {
      calls++;
      throw Object.assign(new Error("boom"), { status: 503 });
    },
  ]);
  assert.equal(calls, 3); // first attempt + 2 retries
  assert.equal(result.status, "rejected");
});

test("minimum interval spaces out task starts", async () => {
  let clock = 1000;
  const starts: number[] = [];
  const queue = new RateLimitedQueue({
    concurrency: 4,
    minIntervalMs: 500,
    now: () => clock,
    sleep: async (ms) => {
      clock += ms;
    },
  });
  await queue.runAll(
    Array.from({ length: 3 }, () => async () => {
      starts.push(clock);
      return true;
    })
  );
  assert.deepEqual(starts, [1000, 1500, 2000]);
});

test("cancel stops queued tasks from starting", async () => {
  const queue = new RateLimitedQueue({
    concurrency: 1,
    minIntervalMs: 0,
    sleep: noSleep,
  });
  let ran = 0;
  const results = await queue.runAll([
    async () => {
      ran++;
      queue.cancel();
      return "first";
    },
    async () => {
      ran++;
      return "second";
    },
    async () => {
      ran++;
      return "third";
    },
  ]);
  assert.equal(ran, 1);
  assert.equal(results[0].status, "fulfilled");
  assert.equal(results[1].status, "cancelled");
  assert.equal(results[2].status, "cancelled");
});

test("status updates report queued/running/retrying/done", async () => {
  const statuses: string[] = [];
  let calls = 0;
  const queue = new RateLimitedQueue({
    concurrency: 1,
    minIntervalMs: 0,
    sleep: noSleep,
  });
  await queue.runAll(
    [
      async () => {
        calls++;
        if (calls === 1) throw Object.assign(new Error("x"), { status: 500 });
        return 1;
      },
    ],
    (u) => statuses.push(u.status)
  );
  assert.deepEqual(statuses, ["queued", "running", "retrying", "running", "done"]);
});

test("isRetryableError classification", () => {
  assert.equal(isRetryableError({ status: 429 }), true);
  assert.equal(isRetryableError({ status: 500 }), true);
  assert.equal(isRetryableError({ status: 400 }), false);
  assert.equal(isRetryableError({ status: 404 }), false);
  assert.equal(isRetryableError(new Error("network down")), true);
});

test("backoffMs doubles and caps", () => {
  const opts = { baseDelayMs: 1000, maxDelayMs: 4000 };
  assert.equal(backoffMs(1, opts, () => 1), 1000);
  assert.equal(backoffMs(2, opts, () => 1), 2000);
  assert.equal(backoffMs(3, opts, () => 1), 4000);
  assert.equal(backoffMs(9, opts, () => 1), 4000);
  assert.equal(backoffMs(1, opts, () => 0, 9000), 9000);
});
