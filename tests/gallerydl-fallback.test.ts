import { describe, expect, test } from "bun:test";
import PQueue from "p-queue";
import { CircuitBreaker } from "../src/utils/circuit-breaker";
import { GalleryDlExtractor, parseGalleryDlJson } from "../src/utils/gallerydl-fallback";
import { runMetaCliFallback } from "../src/utils/meta-fallback";
import { YtDlpExtractor } from "../src/utils/ytdlp-fallback";

describe("parseGalleryDlJson", () => {
  test("extracts carousel image URLs, author, and caption from gallery-dl -j output", () => {
    const raw = JSON.stringify([
      [2, { username: "traveler", fullname: "Traveler ID", description: "Bali sunset!" }],
      [3, "https://scontent.cdninstagram.com/slide1.jpg", { width: 1080, height: 1350 }],
      [3, "https://scontent.cdninstagram.com/slide2.jpg", { width: 1080, height: 1350 }],
    ]);

    const parsed = parseGalleryDlJson(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.authorHandle).toBe("traveler");
    expect(parsed?.authorName).toBe("Traveler ID");
    expect(parsed?.caption).toBe("Bali sunset!");
    expect(parsed?.media).toHaveLength(2);
    expect(parsed?.media[0]).toMatchObject({
      type: "image",
      url: "https://scontent.cdninstagram.com/slide1.jpg",
      width: 1080,
      height: 1350,
    });
  });

  test("returns null on invalid JSON or when no media URLs are found", () => {
    expect(parseGalleryDlJson("not-json")).toBeNull();
    expect(parseGalleryDlJson(JSON.stringify([[2, { description: "no urls" }]]))).toBeNull();
  });
});

describe("GalleryDlExtractor", () => {
  test("runs metadata-only --dump-json with --range 1-10 and optional --cookies without saving files", async () => {
    let capturedArgs: string[] = [];
    const extractor = new GalleryDlExtractor({
      concurrency: 2,
      timeoutMs: 5000,
      cookiesPath: "/tmp/cookies.txt",
      runCommand: async (args) => {
        capturedArgs = args;
        return {
          exitCode: 0,
          stdout: JSON.stringify([
            [2, { username: "iguser", description: "Photo carousel" }],
            [3, "https://scontent.cdninstagram.com/1.jpg", {}],
            [3, "https://scontent.cdninstagram.com/2.jpg", {}],
          ]),
          stderr: "",
        };
      },
    });

    const post = await extractor.extract("instagram", "https://www.instagram.com/p/ABC123/", false);

    expect(capturedArgs).toContain("--dump-json");
    expect(capturedArgs).toContain("--range");
    expect(capturedArgs).toContain("1-10");
    expect(capturedArgs).toContain("--cookies");
    expect(capturedArgs).toContain("/tmp/cookies.txt");
    expect(post?.source).toBe("gallerydl");
    expect(post?.media).toHaveLength(2);
  });

  test("returns null cleanly on non-zero exit code", async () => {
    const extractor = new GalleryDlExtractor({
      concurrency: 1,
      timeoutMs: 2000,
      runCommand: async () => ({ exitCode: 1, stdout: "", stderr: "login required" }),
    });

    expect(await extractor.extract("instagram", "https://www.instagram.com/p/PRIVATE/", false)).toBeNull();
  });

  test("maxPending drops excess queued calls immediately without invoking runCommand", async () => {
    let runCalls = 0;
    const gates: Array<() => void> = [];

    const extractor = new GalleryDlExtractor({
      concurrency: 1,
      maxPending: 1,
      timeoutMs: 2000,
      runCommand: async () => {
        runCalls += 1;
        await new Promise<void>((resolve) => {
          gates.push(resolve);
        });
        return {
          exitCode: 0,
          stdout: JSON.stringify([[3, "https://scontent.cdninstagram.com/1.jpg", {}]]),
          stderr: "",
        };
      },
    });

    const p1 = extractor.extract("instagram", "https://www.instagram.com/p/1/", false);
    const p2 = extractor.extract("instagram", "https://www.instagram.com/p/2/", false);
    const p3 = extractor.extract("instagram", "https://www.instagram.com/p/3/", false);

    expect(await p3).toBeNull();

    gates.shift()?.();
    await Bun.sleep(5);
    gates.shift()?.();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).not.toBeNull();
    expect(r2).not.toBeNull();
    expect(runCalls).toBe(2);
  });
});

describe("runMetaCliFallback", () => {
  test("trips meta circuit breaker once under a 6-request failing burst and skips remaining queued spawns", async () => {
    const sharedQueue = new PQueue({ concurrency: 1 });
    let tripCount = 0;
    let runCalls = 0;

    const circuitBreaker = new CircuitBreaker({
      threshold: 2,
      cooldownMs: 60_000,
      onTrip: () => {
        tripCount += 1;
      },
    });

    const ytdlp = new YtDlpExtractor({
      concurrency: 1,
      queue: sharedQueue,
      timeoutMs: 2000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: async () => {
        runCalls += 1;
        await Bun.sleep(10);
        return { exitCode: 1, stdout: "", stderr: "rate limited" };
      },
    });

    const results = await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        runMetaCliFallback(
          "instagram",
          `https://www.instagram.com/reel/FAIL${i}/`,
          false,
          true,
          { ytdlp, circuitBreaker }
        )
      )
    );

    expect(results.every((r) => r === null)).toBe(true);
    expect(circuitBreaker.isOpen("meta")).toBe(true);
    expect(tripCount).toBe(1);
    expect(runCalls).toBeLessThan(6);
    expect(runCalls).toBeLessThanOrEqual(3);
  });

  test("respects preferVideoFirst ordering and records success on fallback hit", async () => {
    const order: string[] = [];
    const circuitBreaker = new CircuitBreaker({ threshold: 2, cooldownMs: 60_000 });
    circuitBreaker.recordFailure("meta");

    const ytdlp = new YtDlpExtractor({
      concurrency: 1,
      timeoutMs: 2000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: async () => {
        order.push("ytdlp");
        return {
          exitCode: 0,
          stdout: JSON.stringify({ url: "https://cdn.example/reel.mp4" }),
          stderr: "",
        };
      },
    });

    const gallerydl = new GalleryDlExtractor({
      concurrency: 1,
      timeoutMs: 2000,
      runCommand: async () => {
        order.push("gallerydl");
        return { exitCode: 1, stdout: "", stderr: "not gallery" };
      },
    });

    const post = await runMetaCliFallback(
      "instagram",
      "https://www.instagram.com/p/MIXED/",
      false,
      false,
      { ytdlp, gallerydl, circuitBreaker }
    );

    expect(order).toEqual(["gallerydl", "ytdlp"]);
    expect(post?.source).toBe("ytdlp");
    expect(circuitBreaker.isOpen("meta")).toBe(false);
    // Success reset the prior failure count, so one more failure does not trip threshold=2
    circuitBreaker.recordFailure("meta");
    expect(circuitBreaker.isOpen("meta")).toBe(false);
  });
});
