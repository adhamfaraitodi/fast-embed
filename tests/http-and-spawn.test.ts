import { describe, expect, test } from "bun:test";
import { withTimeoutSignal } from "../src/utils/http";
import { spawnWithTimeout } from "../src/utils/spawn";

describe("withTimeoutSignal", () => {
  test("passes active signal and clears timer on fast resolve", async () => {
    let capturedSignal: AbortSignal | undefined;

    const result = await withTimeoutSignal(40, async (signal) => {
      capturedSignal = signal;
      expect(signal.aborted).toBe(false);
      return "fast-ok";
    });

    expect(result).toBe("fast-ok");
    expect(capturedSignal).toBeDefined();

    await Bun.sleep(70);
    expect(capturedSignal!.aborted).toBe(false);
  });

  test("aborts signal after timeoutMs", async () => {
    const start = Date.now();

    const aborted = await withTimeoutSignal(40, (signal) => {
      return new Promise<boolean>((resolve) => {
        signal.addEventListener("abort", () => resolve(signal.aborted), { once: true });
      });
    });

    const elapsed = Date.now() - start;
    expect(aborted).toBe(true);
    expect(elapsed).toBeGreaterThanOrEqual(25);
    expect(elapsed).toBeLessThan(1000);
  });

  test("aborts immediately when parentSignal is already aborted", async () => {
    const parent = new AbortController();
    const reason = new Error("pre-aborted");
    parent.abort(reason);

    let capturedSignal: AbortSignal | undefined;
    await withTimeoutSignal(
      5000,
      async (signal) => {
        capturedSignal = signal;
      },
      parent.signal
    );

    expect(capturedSignal?.aborted).toBe(true);
    expect(capturedSignal?.reason).toBe(reason);
  });

  test("aborts immediately when parentSignal aborts mid-flight and cleans up listener", async () => {
    const parent = new AbortController();
    const reason = new Error("mid-flight-abort");

    const start = Date.now();
    const abortReason = await withTimeoutSignal(
      5000,
      (signal) => {
        setTimeout(() => parent.abort(reason), 25);
        return new Promise<unknown>((resolve) => {
          signal.addEventListener("abort", () => resolve(signal.reason), { once: true });
        });
      },
      parent.signal
    );

    const elapsed = Date.now() - start;
    expect(abortReason).toBe(reason);
    expect(elapsed).toBeLessThan(1000);

    // Verify listener cleanup on normal completion
    const parent2 = new AbortController();
    let signal2: AbortSignal | undefined;
    await withTimeoutSignal(
      5000,
      async (signal) => {
        signal2 = signal;
      },
      parent2.signal
    );
    parent2.abort(new Error("late-abort"));
    expect(signal2?.aborted).toBe(false);
  });
});

describe("spawnWithTimeout", () => {
  test("runs subprocess and captures stdout with exitCode 0", async () => {
    const result = await spawnWithTimeout(
      process.execPath,
      ["-e", "console.log('ok')"],
      5000
    );

    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toBe("ok");
    expect(result.timedOut).toBeUndefined();
  });

  test("force-kills a hung subprocess ignoring SIGTERM on timeout", async () => {
    const start = Date.now();
    const result = await spawnWithTimeout(
      process.execPath,
      ["-e", "process.on('SIGTERM', () => {}); setTimeout(() => {}, 10000);"],
      150
    );
    const elapsed = Date.now() - start;

    expect(elapsed).toBeLessThan(2000);
    expect(result.timedOut).toBe(true);
    expect(result.exitCode).not.toBe(0);
  });
});
