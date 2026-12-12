import { describe, expect, test } from "bun:test";
import { CircuitBreaker } from "../src/utils/circuit-breaker";

describe("CircuitBreaker", () => {
  test("opens after N consecutive failures and calls onTrip warning callback", () => {
    let trippedKey = "";
    let trippedCount = 0;

    const cb = new CircuitBreaker({
      threshold: 3,
      cooldownMs: 60_000,
      onTrip: (key, count) => {
        trippedKey = key;
        trippedCount = count;
      },
    });

    expect(cb.isOpen("meta")).toBe(false);
    cb.recordFailure("meta");
    cb.recordFailure("meta");
    expect(cb.isOpen("meta")).toBe(false);

    cb.recordFailure("meta");
    expect(cb.isOpen("meta")).toBe(true);
    expect(trippedKey).toBe("meta");
    expect(trippedCount).toBe(3);
  });

  test("resets failure count on success before tripping", () => {
    const cb = new CircuitBreaker({ threshold: 3, cooldownMs: 60_000 });
    cb.recordFailure("meta");
    cb.recordFailure("meta");
    cb.recordSuccess("meta");
    cb.recordFailure("meta");
    expect(cb.isOpen("meta")).toBe(false);
  });

  test("auto-closes after cooldown elapses", async () => {
    const cb = new CircuitBreaker({ threshold: 2, cooldownMs: 30 });
    cb.recordFailure("meta");
    cb.recordFailure("meta");
    expect(cb.isOpen("meta")).toBe(true);

    await Bun.sleep(45);
    expect(cb.isOpen("meta")).toBe(false);
  });

  test("ignores failures while open without extending cooldown or re-firing onTrip", async () => {
    let tripCalls = 0;
    const cb = new CircuitBreaker({
      threshold: 2,
      cooldownMs: 80,
      onTrip: () => {
        tripCalls += 1;
      },
    });

    cb.recordFailure("meta");
    cb.recordFailure("meta");
    expect(cb.isOpen("meta")).toBe(true);
    expect(tripCalls).toBe(1);

    await Bun.sleep(30);
    cb.recordFailure("meta");
    cb.recordFailure("meta");
    cb.recordFailure("meta");
    expect(tripCalls).toBe(1);

    await Bun.sleep(70);
    expect(cb.isOpen("meta")).toBe(false);
  });
});
