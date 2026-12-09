import { describe, expect, test } from "bun:test";
import { extractFacebookPost } from "../src/extractors/facebook";
import { CircuitBreaker } from "../src/utils/circuit-breaker";
import { ProxyVerifier } from "../src/utils/proxy-verifier";
import { YtDlpExtractor } from "../src/utils/ytdlp-fallback";
import type { DetectedLink, FetchLike } from "../src/types";

describe("extractFacebookPost", () => {
  test("resolves fb.watch / /share/r/ short link and picks verified facebed.com proxy (fast path)", async () => {
    const shareLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/share/r/1A2B3C4D/?mibextid=wwXIfr",
      cleanUrl: "https://www.facebook.com/share/r/1A2B3C4D/",
      postId: "1A2B3C4D",
      kind: "share",
      spoiler: false,
      isShortLink: true,
    };

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.startsWith("https://www.facebook.com/share/")) {
        const res = new Response(null, { status: 200 });
        Object.defineProperty(res, "url", {
          value: "https://www.facebook.com/reel/555666777888/?mibextid=track",
        });
        return res;
      }
      if (url === "https://facebed.com/reel/555666777888/") {
        return new Response(`<meta property="og:video" content="https://video.fbcdn.net/v.mp4">`, {
          status: 200,
        });
      }
      return new Response("fail", { status: 502 });
    };

    const post = await extractFacebookPost(shareLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("proxy");
    expect(post?.canonicalUrl).toBe("https://www.facebook.com/reel/555666777888/");
    expect(post?.proxyUrl).toBe("https://facebed.com/reel/555666777888/");
  });

  test("falls back to yt-dlp metadata-only extraction when Facebook proxies are down and records circuit breaker failure on error", async () => {
    const watchLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/watch/?v=99887766",
      cleanUrl: "https://www.facebook.com/watch/?v=99887766",
      postId: "99887766",
      kind: "video",
      spoiler: false,
      isShortLink: false,
    };

    const downFetch: FetchLike = async () => new Response("down", { status: 503 });
    const cb = new CircuitBreaker({ threshold: 2, cooldownMs: 60_000 });

    const ytdlp = new YtDlpExtractor({
      concurrency: 1,
      timeoutMs: 2000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: async () => ({
        exitCode: 0,
        stdout: JSON.stringify({
          uploader: "FB Page",
          description: "Rescued FB watch video",
          duration: 45,
          thumbnail: "https://scontent.fbcdn.net/thumb.jpg",
          formats: [
            {
              url: "https://video.fbcdn.net/watch.mp4",
              ext: "mp4",
              vcodec: "h264",
              acodec: "aac",
              width: 1280,
              height: 720,
              filesize: 9_000_000,
            },
          ],
        }),
        stderr: "",
      }),
    });

    const post = await extractFacebookPost(watchLink, {
      fetchImpl: downFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: downFetch, timeoutMs: 500 }),
      ytdlp,
      circuitBreaker: cb,
    });

    expect(post?.source).toBe("ytdlp");
    expect(post?.media[0]?.url).toBe("https://video.fbcdn.net/watch.mp4");
    expect(cb.isOpen("meta")).toBe(false);
  });

  test("trips Meta circuit breaker after repeated extractor failures", async () => {
    const watchLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/reel/123/",
      cleanUrl: "https://www.facebook.com/reel/123/",
      postId: "123",
      kind: "reel",
      spoiler: false,
      isShortLink: false,
    };
    const downFetch: FetchLike = async () => new Response("down", { status: 503 });
    const cb = new CircuitBreaker({ threshold: 2, cooldownMs: 60_000 });
    const failingYtdlp = new YtDlpExtractor({
      concurrency: 1,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: async () => ({ exitCode: 1, stdout: "", stderr: "blocked" }),
    });

    await extractFacebookPost(watchLink, {
      fetchImpl: downFetch,
      timeoutMs: 500,
      proxyVerifier: new ProxyVerifier({ fetchImpl: downFetch, timeoutMs: 500 }),
      ytdlp: failingYtdlp,
      circuitBreaker: cb,
    });
    expect(cb.isOpen("meta")).toBe(false);

    await extractFacebookPost(watchLink, {
      fetchImpl: downFetch,
      timeoutMs: 500,
      proxyVerifier: new ProxyVerifier({ fetchImpl: downFetch, timeoutMs: 500 }),
      ytdlp: failingYtdlp,
      circuitBreaker: cb,
    });
    expect(cb.isOpen("meta")).toBe(true);
  });
});
