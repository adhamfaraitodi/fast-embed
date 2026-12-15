import { describe, expect, test } from "bun:test";
import { extractFacebookPost, parseFacebookPageHtml } from "../src/extractors/facebook";
import type { DetectedLink, FetchLike } from "../src/types";
import { CircuitBreaker } from "../src/utils/circuit-breaker";
import { GalleryDlExtractor } from "../src/utils/gallerydl-fallback";
import { ProxyVerifier } from "../src/utils/proxy-verifier";
import { YtDlpExtractor } from "../src/utils/ytdlp-fallback";

describe("parseFacebookPageHtml", () => {
  test("extracts OG metadata, inline JSON photo, author, caption, and creation timestamp", () => {
    const html = `<!doctype html><html><head>
      <meta property="og:title" content="esp32 Indonesia | Ijin pamer suhu &amp; PCB | Facebook" />
      <meta property="og:description" content="Ijin pamer suhu &amp; PCB..." />
      <meta property="og:url" content="https://www.facebook.com/groups/645206779232295/posts/2883979272021690/" />
      <meta property="og:image" content="https://scontent.fbcdn.net/og.jpg?a=1&amp;b=2" />
    </head><body><script type="application/json">{
      "creation_time":1797043939,
      "actors":[{"__typename":"User","name":"Mikodemos Ragil"}],
      "photo_image":{"uri":"https:\\/\\/scontent.fbcdn.net\\/full.jpg?a=1&b=2"},
      "message":{"text":"Ijin pamer suhu & PCB full text \\u2764"}
    }</script></body></html>`;

    const parsed = parseFacebookPageHtml(html);
    expect(parsed.canonicalUrl).toBe(
      "https://www.facebook.com/groups/645206779232295/posts/2883979272021690/"
    );
    expect(parsed.ogImage).toBe("https://scontent.fbcdn.net/og.jpg?a=1&b=2");
    expect(parsed.photoUrl).toBe("https://scontent.fbcdn.net/full.jpg?a=1&b=2");
    expect(parsed.authorName).toBe("Mikodemos Ragil");
    expect(parsed.caption).toBe("Ijin pamer suhu & PCB full text ❤");
    expect(parsed.createdTimestamp).toBe(1797043939);
    expect(parsed.videoUrl).toBeUndefined();
  });

  test("prefers browser_native_hd_url and falls back to browser_native_sd_url", () => {
    const hdHtml = `<head></head>{"browser_native_sd_url":"https:\\/\\/video.fbcdn.net\\/sd.mp4","browser_native_hd_url":"https:\\/\\/video.fbcdn.net\\/hd.mp4","playable_duration_in_ms":12500}`;
    const hdParsed = parseFacebookPageHtml(hdHtml);
    expect(hdParsed.videoUrl).toBe("https://video.fbcdn.net/hd.mp4");
    expect(hdParsed.durationSec).toBe(12.5);

    const sdHtml = `<head></head>{"browser_native_sd_url":"https:\\/\\/video.fbcdn.net\\/sd.mp4"}`;
    expect(parseFacebookPageHtml(sdHtml).videoUrl).toBe("https://video.fbcdn.net/sd.mp4");
  });

  test("returns undefined fields for empty or non-matching HTML", () => {
    const parsed = parseFacebookPageHtml("<html><head></head><body>nothing</body></html>");
    expect(parsed.canonicalUrl).toBeUndefined();
    expect(parsed.videoUrl).toBeUndefined();
    expect(parsed.photoUrl).toBeUndefined();
    expect(parsed.ogImage).toBeUndefined();
    expect(parsed.authorName).toBeUndefined();
  });
});

describe("extractFacebookPost", () => {
  test("extracts share/p group photo post directly in one request without proxy", async () => {
    const shareLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/share/p/1FHA5SPkBS/",
      cleanUrl: "https://www.facebook.com/share/p/1FHA5SPkBS/",
      postId: "1FHA5SPkBS",
      kind: "share",
      spoiler: false,
      isShortLink: true,
    };

    const calls: string[] = [];
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url === "https://www.facebook.com/share/p/1FHA5SPkBS/") {
        const html = `<head>
          <meta property="og:url" content="https://www.facebook.com/groups/645206779232295/posts/2883979272021690/" />
          <meta property="og:description" content="Ijin pamer suhu..." />
          <meta property="og:image" content="https://scontent.fbcdn.net/og.jpg" />
        </head>{"creation_time":1797043939,"actors":[{"name":"Mikodemos Ragil"}],"photo_image":{"uri":"https:\\/\\/scontent.fbcdn.net\\/photo.jpg"},"message":{"text":"Ijin pamer suhu full caption"}}`;
        const res = new Response(html, { status: 200 });
        Object.defineProperty(res, "url", {
          value: "https://www.facebook.com/groups/645206779232295/permalink/2883979272021690/",
        });
        return res;
      }
      return new Response("unexpected", { status: 500 });
    };

    const post = await extractFacebookPost(shareLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(calls).toEqual(["https://www.facebook.com/share/p/1FHA5SPkBS/"]);
    expect(post?.source).toBe("html");
    expect(post?.canonicalUrl).toBe(
      "https://www.facebook.com/groups/645206779232295/posts/2883979272021690/"
    );
    expect(post?.authorName).toBe("Mikodemos Ragil");
    expect(post?.caption).toBe("Ijin pamer suhu full caption");
    expect(post?.createdTimestamp).toBe(1797043939);
    expect(post?.media).toEqual([{ type: "image", url: "https://scontent.fbcdn.net/photo.jpg" }]);
  });

  test("extracts direct video mp4 and marks oversized when HEAD exceeds maxVideoSizeBytes", async () => {
    const videoLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/watch/?v=10155529876156509",
      cleanUrl: "https://www.facebook.com/watch/?v=10155529876156509",
      postId: "10155529876156509",
      kind: "video",
      spoiler: false,
      isShortLink: false,
    };

    const mockFetch: FetchLike = async (input, init) => {
      const url = String(input);
      if (url === videoLink.cleanUrl) {
        const html = `<head>
          <meta property="og:url" content="https://www.facebook.com/reel/10155529876156509/" />
          <meta property="og:image" content="https://scontent.fbcdn.net/thumb.jpg" />
        </head>{"browser_native_hd_url":"https:\\/\\/video.fbcdn.net\\/clip.mp4","playable_duration_in_ms":30000,"creation_time":1477818095,"actors":[{"name":"CNN"}],"message":{"text":"Breaking story"}}`;
        return new Response(html, { status: 200 });
      }
      if (url === "https://video.fbcdn.net/clip.mp4" && init?.method === "HEAD") {
        return new Response(null, { status: 200, headers: { "content-length": "60000000" } });
      }
      return new Response("unexpected", { status: 500 });
    };

    const post = await extractFacebookPost(videoLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50_000_000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("html");
    expect(post?.canonicalUrl).toBe("https://www.facebook.com/reel/10155529876156509/");
    expect(post?.oversizedVideo).toBe(true);
    expect(post?.media[0]).toEqual({
      type: "video",
      url: "https://video.fbcdn.net/clip.mp4",
      thumbnailUrl: "https://scontent.fbcdn.net/thumb.jpg",
      durationSec: 30,
      sizeBytes: 60_000_000,
      oversized: true,
    });
  });

  test("stops streaming early once inline media, caption, and creation_time arrive", async () => {
    const link: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/reel/1195289147628387/",
      cleanUrl: "https://www.facebook.com/reel/1195289147628387/",
      postId: "1195289147628387",
      kind: "reel",
      spoiler: false,
      isShortLink: false,
    };

    let chunksPulled = 0;
    const chunks = [
      `<head><meta property="og:url" content="https://www.facebook.com/reel/1195289147628387/" /></head>`,
      `{"browser_native_hd_url":"https:\\/\\/video.fbcdn.net\\/early.mp4","creation_time":1637502609,"message":{"text":"Early stop test"}}`,
      "x".repeat(200_000),
      "y".repeat(200_000),
    ];

    const mockFetch: FetchLike = async (input, init) => {
      if (init?.method === "HEAD") {
        return new Response(null, { status: 200, headers: { "content-length": "1000000" } });
      }
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          const next = chunks[chunksPulled];
          if (next === undefined) {
            controller.close();
            return;
          }
          chunksPulled++;
          controller.enqueue(new TextEncoder().encode(next));
        },
      });
      return new Response(stream, { status: 200 });
    };

    const post = await extractFacebookPost(link, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("html");
    expect(post?.media[0]?.url).toBe("https://video.fbcdn.net/early.mp4");
    expect(chunksPulled).toBeLessThan(chunks.length);
  });

  test("falls back to facebed.com when video page is degraded (OG only), then OG card if facebed is down", async () => {
    const reelLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/reel/555666777888/",
      cleanUrl: "https://www.facebook.com/reel/555666777888/",
      postId: "555666777888",
      kind: "reel",
      spoiler: false,
      isShortLink: false,
    };

    const degradedHtml = `<head>
      <meta property="og:title" content="Degraded Reel" />
      <meta property="og:url" content="https://www.facebook.com/reel/555666777888/" />
      <meta property="og:image" content="https://scontent.fbcdn.net/poster.jpg" />
    </head><body>no inline json</body>`;

    const facebedUpFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === reelLink.cleanUrl) return new Response(degradedHtml, { status: 200 });
      if (url === "https://facebed.com/reel/555666777888/") {
        return new Response(`<meta property="og:video" content="https://video.fbcdn.net/v.mp4">`, {
          status: 200,
        });
      }
      return new Response("fail", { status: 502 });
    };

    const proxyPost = await extractFacebookPost(reelLink, {
      fetchImpl: facebedUpFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: facebedUpFetch, timeoutMs: 500 }),
      circuitBreaker: new CircuitBreaker(),
    });
    expect(proxyPost?.source).toBe("proxy");
    expect(proxyPost?.proxyUrl).toBe("https://facebed.com/reel/555666777888/");

    const facebedDownFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === reelLink.cleanUrl) return new Response(degradedHtml, { status: 200 });
      return new Response("down", { status: 503 });
    };

    const ogFloorPost = await extractFacebookPost(reelLink, {
      fetchImpl: facebedDownFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: facebedDownFetch, timeoutMs: 500 }),
      circuitBreaker: new CircuitBreaker(),
    });
    expect(ogFloorPost?.source).toBe("html");
    expect(ogFloorPost?.caption).toBe("Degraded Reel");
    expect(ogFloorPost?.media).toEqual([{ type: "image", url: "https://scontent.fbcdn.net/poster.jpg" }]);
  });

  test("unwraps /login.php?next= redirect and falls back to facebed.com", async () => {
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
        const res = new Response("login", { status: 200 });
        Object.defineProperty(res, "url", {
          value:
            "https://m.facebook.com/login.php?next=https%3A%2F%2Fm.facebook.com%2Fwatch%2Flive%2F%3Fv%3D9988776655%26mibextid%3Dabc",
        });
        return res;
      }
      if (url === "https://facebed.com/watch/?v=9988776655") {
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
    expect(post?.proxyUrl).toBe("https://facebed.com/watch/?v=9988776655");
  });

  test("preserves original /share/p/ URL on bare /login/ redirect and falls back to gallery-dl", async () => {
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
        const res = new Response("login", { status: 200 });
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

  test("falls back to yt-dlp metadata-only extraction when direct fetch and facebed fail", async () => {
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

  test("calculates video sizeBytes from CDN URL bitrate param without sending a HEAD request", async () => {
    const watchLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/watch/?v=10155529876156509",
      cleanUrl: "https://www.facebook.com/watch/?v=10155529876156509",
      postId: "10155529876156509",
      kind: "video",
      spoiler: false,
      isShortLink: false,
    };

    let headCalled = false;
    const mockFetch: FetchLike = async (input, init) => {
      if (init?.method === "HEAD") {
        headCalled = true;
        return new Response(null, { status: 500 });
      }
      const url = String(input);
      if (url === watchLink.cleanUrl) {
        const html = `<head>
          <meta property="og:url" content="https://www.facebook.com/watch/?v=10155529876156509" />
          <meta property="og:image" content="https://scontent.fbcdn.net/thumb.jpg" />
        </head>{"browser_native_hd_url":"https:\\/\\/video.fbcdn.net\\/clip.mp4?oe=6B27&bitrate=800000&tag=sve_hd","playable_duration_in_ms":40000,"creation_time":1477818095,"actors":[{"name":"CNN"}],"message":{"text":"Fast watch"}}`;
        return new Response(html, { status: 200 });
      }
      return new Response("unexpected", { status: 500 });
    };

    const post = await extractFacebookPost(watchLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50_000_000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(headCalled).toBe(false);
    expect(post?.source).toBe("html");
    expect(post?.media[0]?.sizeBytes).toBe(4_000_000);
    expect(post?.oversizedVideo).toBeUndefined();
  });

  test("skips HEAD request on short <=90s reels when CDN URL carries bitrate=0", async () => {
    const reelLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/reel/1195289147628387/",
      cleanUrl: "https://www.facebook.com/reel/1195289147628387/",
      postId: "1195289147628387",
      kind: "reel",
      spoiler: false,
      isShortLink: false,
    };

    let headCalled = false;
    const mockFetch: FetchLike = async (_input, init) => {
      if (init?.method === "HEAD") {
        headCalled = true;
        return new Response(null, { status: 500 });
      }
      return new Response(
        `<head><meta property="og:url" content="https://www.facebook.com/reel/1195289147628387/" /></head>{"browser_native_hd_url":"https:\\/\\/video.fbcdn.net\\/reel.mp4?bitrate=0&tag=dash_360p","playable_duration_in_ms":12000,"creation_time":1637502609,"message":{"text":"Quick reel"}}`,
        { status: 200 }
      );
    };

    const post = await extractFacebookPost(reelLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50_000_000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(headCalled).toBe(false);
    expect(post?.source).toBe("html");
    expect(post?.media[0]?.url).toContain("video.fbcdn.net/reel.mp4");
    expect(post?.oversizedVideo).toBeUndefined();
  });

  test("falls back to browser_native_sd_url when browser_native_hd_url exceeds maxVideoSizeBytes", async () => {
    const watchLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/watch/?v=777888999",
      cleanUrl: "https://www.facebook.com/watch/?v=777888999",
      postId: "777888999",
      kind: "video",
      spoiler: false,
      isShortLink: false,
    };

    const mockFetch: FetchLike = async () =>
      new Response(
        `<head><meta property="og:url" content="https://www.facebook.com/watch/?v=777888999" /></head>{"browser_native_sd_url":"https:\\/\\/video.fbcdn.net\\/sd.mp4?bitrate=500000","browser_native_hd_url":"https:\\/\\/video.fbcdn.net\\/hd.mp4?bitrate=4000000","playable_duration_in_ms":150000,"creation_time":1700000000,"message":{"text":"Long HD clip"}}`,
        { status: 200 }
      );

    const post = await extractFacebookPost(watchLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50_000_000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 }),
      circuitBreaker: new CircuitBreaker(),
    });

    // HD is 75 MB (>50 MB), SD is 9.375 MB (<=50 MB) -> plays SD inline!
    expect(post?.oversizedVideo).toBeUndefined();
    expect(post?.media[0]?.url).toBe("https://video.fbcdn.net/sd.mp4?bitrate=500000");
    expect(post?.media[0]?.sizeBytes).toBe(9_375_000);
  });

  test("stops streaming early on captionless SD-only video posts without downloading trailing bloat", async () => {
    const reelLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/reel/444555666/",
      cleanUrl: "https://www.facebook.com/reel/444555666/",
      postId: "444555666",
      kind: "reel",
      spoiler: false,
      isShortLink: false,
    };

    let chunksPulled = 0;
    const chunks = [
      `<head><meta property="og:title" content="Captionless Meme" /><meta property="og:url" content="https://www.facebook.com/reel/444555666/" /></head>`,
      `{"browser_native_hd_url":null,"browser_native_sd_url":"https:\\/\\/video.fbcdn.net\\/sd_only.mp4?bitrate=0","playable_duration_in_ms":10000,"creation_time":1700000000,"message":null}`,
      "a".repeat(40_000),
      "b".repeat(300_000),
      "c".repeat(300_000),
    ];

    const mockFetch: FetchLike = async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          const next = chunks[chunksPulled];
          if (next === undefined) {
            controller.close();
            return;
          }
          chunksPulled++;
          controller.enqueue(new TextEncoder().encode(next));
        },
      });
      return new Response(stream, { status: 200 });
    };

    const post = await extractFacebookPost(reelLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("html");
    expect(post?.media[0]?.url).toBe("https://video.fbcdn.net/sd_only.mp4?bitrate=0");
    expect(chunksPulled).toBeLessThanOrEqual(3);
  });

  test("fetches unwrapped /login.php?next= canonical URL to extract inline JSON without hitting facebed", async () => {
    const shareReelLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/share/r/1LoginHop/",
      cleanUrl: "https://www.facebook.com/share/r/1LoginHop/",
      postId: "1LoginHop",
      kind: "share",
      spoiler: false,
      isShortLink: true,
    };

    let facebedCalled = false;
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://www.facebook.com/share/r/1LoginHop/") {
        const res = new Response("login gate", { status: 200 });
        Object.defineProperty(res, "url", {
          value:
            "https://www.facebook.com/login.php?next=https%3A%2F%2Fwww.facebook.com%2Freel%2F888999000%2F%3Fmibextid%3Dabc",
        });
        return res;
      }
      if (url === "https://www.facebook.com/reel/888999000/") {
        return new Response(
          `<head><meta property="og:url" content="https://www.facebook.com/reel/888999000/" /></head>{"browser_native_hd_url":"https:\\/\\/video.fbcdn.net\\/rescued.mp4?bitrate=600000","playable_duration_in_ms":15000,"creation_time":1710000000,"message":{"text":"Rescued directly"}}`,
          { status: 200 }
        );
      }
      if (url.includes("facebed.com")) {
        facebedCalled = true;
      }
      return new Response("down", { status: 503 });
    };

    const post = await extractFacebookPost(shareReelLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(facebedCalled).toBe(false);
    expect(post?.source).toBe("html");
    expect(post?.canonicalUrl).toBe("https://www.facebook.com/reel/888999000/");
    expect(post?.media[0]?.url).toBe("https://video.fbcdn.net/rescued.mp4?bitrate=600000");
  });

  test("rescues degraded watch/video pages via native plugins/video.php before touching facebed", async () => {
    const watchLink: DetectedLink = {
      platform: "facebook",
      rawUrl: "https://www.facebook.com/watch/?v=123123123",
      cleanUrl: "https://www.facebook.com/watch/?v=123123123",
      postId: "123123123",
      kind: "video",
      spoiler: false,
      isShortLink: false,
    };

    let facebedCalled = false;
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === watchLink.cleanUrl) {
        return new Response(
          `<head><meta property="og:title" content="Watch Clip" /><meta property="og:url" content="https://www.facebook.com/watch/?v=123123123" /><meta property="og:image" content="https://scontent.fbcdn.net/poster.jpg" /></head><body>og only</body>`,
          { status: 200 }
        );
      }
      if (url.startsWith("https://www.facebook.com/plugins/video.php?href=")) {
        return new Response(
          `<html><body><script>{"hd_src":"https:\\/\\/video.fbcdn.net\\/plugin_hd.mp4?bitrate=1000000","sd_src":"https:\\/\\/video.fbcdn.net\\/plugin_sd.mp4?bitrate=400000","playable_duration_in_ms":20000}</script></body></html>`,
          { status: 200 }
        );
      }
      if (url.includes("facebed.com")) {
        facebedCalled = true;
      }
      return new Response("down", { status: 503 });
    };

    const post = await extractFacebookPost(watchLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(facebedCalled).toBe(false);
    expect(post?.source).toBe("html");
    expect(post?.media[0]?.url).toBe("https://video.fbcdn.net/plugin_hd.mp4?bitrate=1000000");
    expect(post?.media[0]?.thumbnailUrl).toBe("https://scontent.fbcdn.net/poster.jpg");
  });
});
