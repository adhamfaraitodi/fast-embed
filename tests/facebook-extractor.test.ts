import { describe, expect, test } from "bun:test";
import { extractFacebookPost } from "../src/extractors/facebook";
import { CircuitBreaker } from "../src/utils/circuit-breaker";
import { GalleryDlExtractor } from "../src/utils/gallerydl-fallback";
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

  test("unwraps Facebook /login/?next= redirect on /share/v/ short links, normalizes mobile watch/live URL, and falls back to fxfacebook.com", async () => {
    const shareVideoLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://fb.watch/v/AbCdEf987/",
      cleanUrl: "https://fb.watch/v/AbCdEf987/",
      postId: "AbCdEf987",
      kind: "share",
      spoiler: false,
      isShortLink: true,
    };

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://fb.watch/v/AbCdEf987/") {
        const res = new Response(null, { status: 200 });
        Object.defineProperty(res, "url", {
          value:
            "https://m.facebook.com/login.php?next=https%3A%2F%2Fm.facebook.com%2Fwatch%2Flive%2F%3Fv%3D9988776655%26mibextid%3Dabc",
        });
        return res;
      }
      if (url === "https://fxfacebook.com/watch/?v=9988776655") {
        return new Response(`<meta property="og:video" content="https://video.fbcdn.net/live.mp4">`, {
          status: 200,
        });
      }
      return new Response("down", { status: 502 });
    };

    const post = await extractFacebookPost(shareVideoLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("proxy");
    expect(post?.canonicalUrl).toBe("https://www.facebook.com/watch/?v=9988776655");
    expect(post?.proxyUrl).toBe("https://fxfacebook.com/watch/?v=9988776655");
  });

  test("preserves original /share/p/ URL when Facebook redirects to bare /login/ without ?next=, and falls back to gallery-dl for photo/group posts", async () => {
    const sharePostLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/share/p/5P6Q7R/",
      cleanUrl: "https://www.facebook.com/share/p/5P6Q7R/",
      postId: "5P6Q7R",
      kind: "share",
      spoiler: false,
      isShortLink: true,
    };

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://www.facebook.com/share/p/5P6Q7R/") {
        const res = new Response(null, { status: 200 });
        Object.defineProperty(res, "url", {
          value: "https://www.facebook.com/login/",
        });
        return res;
      }
      return new Response("proxy down", { status: 503 });
    };

    const gallerydl = new GalleryDlExtractor({
      concurrency: 1,
      timeoutMs: 2000,
      runCommand: async () => ({
        exitCode: 0,
        stdout: JSON.stringify([
          [2, { username: "fbgroup", description: "Group post photos" }],
          [3, "https://scontent.fbcdn.net/p1.jpg", {}],
        ]),
        stderr: "",
      }),
    });

    const post = await extractFacebookPost(sharePostLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 }),
      gallerydl,
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("gallerydl");
    expect(post?.canonicalUrl).toBe("https://www.facebook.com/share/p/5P6Q7R/");
    expect(post?.media).toHaveLength(1);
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
