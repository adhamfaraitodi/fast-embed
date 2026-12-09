import { describe, expect, test } from "bun:test";
import { extractInstagramPost } from "../src/extractors/instagram";
import { CircuitBreaker } from "../src/utils/circuit-breaker";
import { GalleryDlExtractor } from "../src/utils/gallerydl-fallback";
import { ProxyVerifier } from "../src/utils/proxy-verifier";
import { YtDlpExtractor } from "../src/utils/ytdlp-fallback";
import type { DetectedLink, FetchLike } from "../src/types";

const reelLink: DetectedLink = {
  platform: "instagram",
  rawUrl: "https://www.instagram.com/reel/D1xyz987/?igsh=abc",
  cleanUrl: "https://www.instagram.com/reel/D1xyz987/",
  postId: "D1xyz987",
  kind: "reel",
  spoiler: false,
  isShortLink: false,
};

const postLink: DetectedLink = {
  platform: "instagram",
  rawUrl: "https://www.instagram.com/p/C9abcDEF123/",
  cleanUrl: "https://www.instagram.com/p/C9abcDEF123/",
  postId: "C9abcDEF123",
  kind: "post",
  spoiler: false,
  isShortLink: false,
};

describe("extractInstagramPost", () => {
  test("Fast Path: returns verified kkinstagram/vxinstagram proxy immediately without spawning CLI", async () => {
    let cliCalled = false;
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.startsWith("https://kkinstagram.com/")) {
        return new Response(`<meta property="og:video" content="https://scontent.cdninstagram.com/r.mp4">`, {
          status: 200,
        });
      }
      return new Response("fail", { status: 502 });
    };

    const ytdlp = new YtDlpExtractor({
      concurrency: 1,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: async () => {
        cliCalled = true;
        return { exitCode: 1, stdout: "", stderr: "" };
      },
    });

    const post = await extractInstagramPost(reelLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
      ytdlp,
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("proxy");
    expect(post?.proxyUrl).toBe("https://kkinstagram.com/reel/D1xyz987/");
    expect(cliCalled).toBe(false);
  });

  test("resolves /share/ short links before selecting proxy", async () => {
    const shareLink: DetectedLink = {
      platform: "instagram",
      rawUrl: "https://www.instagram.com/share/reel/BAcDef123",
      cleanUrl: "https://www.instagram.com/share/reel/BAcDef123",
      postId: "BAcDef123",
      kind: "share",
      spoiler: false,
      isShortLink: true,
    };

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.startsWith("https://www.instagram.com/share/")) {
        const res = new Response(null, { status: 200 });
        Object.defineProperty(res, "url", {
          value: "https://www.instagram.com/reel/RESOLVED99/?igsh=track",
        });
        return res;
      }
      if (url === "https://kkinstagram.com/reel/RESOLVED99/") {
        return new Response(`<meta property="og:video" content="https://cdn.ig/v.mp4">`, { status: 200 });
      }
      return new Response("fail", { status: 404 });
    };

    const post = await extractInstagramPost(shareLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("proxy");
    expect(post?.canonicalUrl).toBe("https://www.instagram.com/reel/RESOLVED99/");
    expect(post?.proxyUrl).toBe("https://kkinstagram.com/reel/RESOLVED99/");
  });

  test("falls back to gallery-dl for photo carousel posts when proxies are down", async () => {
    const downFetch: FetchLike = async () => new Response("down", { status: 503 });
    const gallerydl = new GalleryDlExtractor({
      concurrency: 1,
      timeoutMs: 2000,
      runCommand: async () => ({
        exitCode: 0,
        stdout: JSON.stringify([
          [2, { username: "photog", description: "Carousel!" }],
          [3, "https://scontent.cdninstagram.com/p1.jpg", {}],
          [3, "https://scontent.cdninstagram.com/p2.jpg", {}],
        ]),
        stderr: "",
      }),
    });

    const post = await extractInstagramPost(postLink, {
      fetchImpl: downFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: downFetch, timeoutMs: 500 }),
      gallerydl,
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("gallerydl");
    expect(post?.media).toHaveLength(2);
  });

  test("skips CLI fallback when Meta circuit breaker is open", async () => {
    let cliCalled = false;
    const downFetch: FetchLike = async () => new Response("down", { status: 503 });
    const cb = new CircuitBreaker({ threshold: 1, cooldownMs: 60_000 });
    cb.recordFailure("meta");

    const ytdlp = new YtDlpExtractor({
      concurrency: 1,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: async () => {
        cliCalled = true;
        return { exitCode: 0, stdout: "{}", stderr: "" };
      },
    });

    const post = await extractInstagramPost(reelLink, {
      fetchImpl: downFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: downFetch, timeoutMs: 500 }),
      ytdlp,
      circuitBreaker: cb,
    });

    expect(post).toBeNull();
    expect(cliCalled).toBe(false);
  });
});
