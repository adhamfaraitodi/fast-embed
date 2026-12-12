import { describe, expect, test } from "bun:test";
import { ExtractionCache, extractPost } from "../src/extractors";
import type { DetectedLink, FetchLike } from "../src/types";
import { ProxyVerifier } from "../src/utils/proxy-verifier";

const sampleXLink: DetectedLink = {
  platform: "x",
  rawUrl: "https://x.com/alice/status/777",
  cleanUrl: "https://x.com/alice/status/777",
  spoiler: false,
  username: "alice",
  postId: "777",
  kind: "post",
  isShortLink: false,
};

describe("ExtractionCache & extractPost deduplication", () => {
  test("caches successful extraction across repeated calls and preserves caller spoiler flag", async () => {
    let fetchCalls = 0;
    const mockFetch: FetchLike = async () => {
      fetchCalls++;
      return Response.json({
        code: 200,
        tweet: {
          url: "https://x.com/alice/status/777",
          text: "Cached tweet",
          author: { name: "Alice", screen_name: "alice" },
          media: { photos: [{ url: "https://pbs.twimg.com/cached.jpg" }] },
        },
      });
    };

    const extractionCache = new ExtractionCache({ max: 10, ttlMs: 60_000 });
    const deps = {
      fetchImpl: mockFetch,
      fetchTimeoutMs: 1_000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
      extractionCache,
    };

    const first = await extractPost({ ...sampleXLink, spoiler: false }, deps);
    const second = await extractPost({ ...sampleXLink, spoiler: true }, deps);

    expect(fetchCalls).toBe(1);
    expect(first?.caption).toBe("Cached tweet");
    expect(first?.spoiler).toBe(false);
    expect(second?.caption).toBe("Cached tweet");
    expect(second?.spoiler).toBe(true);
  });

  test("coalesces concurrent in-flight requests for the same URL without mutating cached spoiler", async () => {
    let fetchCalls = 0;
    const mockFetch: FetchLike = async () => {
      fetchCalls++;
      await Bun.sleep(30);
      return Response.json({
        code: 200,
        tweet: {
          url: "https://x.com/alice/status/777",
          text: "Concurrent tweet",
          author: { name: "Alice", screen_name: "alice" },
          media: { photos: [{ url: "https://pbs.twimg.com/concurrent.jpg" }] },
        },
      });
    };

    const extractionCache = new ExtractionCache({ max: 10, ttlMs: 60_000 });
    const deps = {
      fetchImpl: mockFetch,
      fetchTimeoutMs: 1_000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
      extractionCache,
    };

    const [spoilerTrue, spoilerFalse] = await Promise.all([
      extractPost({ ...sampleXLink, spoiler: true }, deps),
      extractPost({ ...sampleXLink, spoiler: false }, deps),
    ]);
    const third = await extractPost({ ...sampleXLink, spoiler: false }, deps);

    expect(fetchCalls).toBe(1);
    expect(spoilerTrue?.spoiler).toBe(true);
    expect(spoilerFalse?.spoiler).toBe(false);
    expect(third?.spoiler).toBe(false);
  });

  test("does not cache null results from failed extractions", async () => {
    let fetchCalls = 0;
    const mockFetch: FetchLike = async () => {
      fetchCalls++;
      if (fetchCalls === 1) {
        return new Response("down", { status: 503 });
      }
      return Response.json({
        code: 200,
        tweet: {
          url: "https://x.com/alice/status/777",
          text: "Recovered tweet",
          author: { name: "Alice", screen_name: "alice" },
          media: { photos: [{ url: "https://pbs.twimg.com/ok.jpg" }] },
        },
      });
    };

    const extractionCache = new ExtractionCache({ max: 10, ttlMs: 60_000 });
    const deps = {
      fetchImpl: mockFetch,
      fetchTimeoutMs: 1_000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: async () => new Response("no", { status: 502 }) }),
      extractionCache,
    };

    const failed = await extractPost(sampleXLink, deps);
    const recovered = await extractPost(sampleXLink, deps);

    expect(failed).toBeNull();
    expect(recovered?.caption).toBe("Recovered tweet");
    expect(fetchCalls).toBe(2);
  });
});
