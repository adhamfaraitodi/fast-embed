import { describe, expect, test } from "bun:test";
import { formatCompactCount } from "../src/utils/format";

describe("formatCompactCount", () => {
  test("returns undefined for zero, negative, NaN, or missing counts", () => {
    expect(formatCompactCount(undefined)).toBeUndefined();
    expect(formatCompactCount(0)).toBeUndefined();
    expect(formatCompactCount(-10)).toBeUndefined();
    expect(formatCompactCount(Number.NaN)).toBeUndefined();
  });

  test("formats integers under 1,000 as plain numbers", () => {
    expect(formatCompactCount(1)).toBe("1");
    expect(formatCompactCount(95)).toBe("95");
    expect(formatCompactCount(999)).toBe("999");
  });

  test("formats thousands with K suffix and strips trailing .0", () => {
    expect(formatCompactCount(1_000)).toBe("1K");
    expect(formatCompactCount(1_223)).toBe("1.2K");
    expect(formatCompactCount(11_740)).toBe("11.7K");
    expect(formatCompactCount(125_600)).toBe("126K");
  });

  test("formats millions with M suffix and strips trailing .0", () => {
    expect(formatCompactCount(1_000_000)).toBe("1M");
    expect(formatCompactCount(2_450_000)).toBe("2.5M");
    expect(formatCompactCount(140_200_000)).toBe("140M");
  });
});
