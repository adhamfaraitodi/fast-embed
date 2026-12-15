import { describe, expect, test } from "bun:test";
import {
  extractInstagramPost,
  parseInstagramEmbedNoscriptHtml,
} from "../src/extractors/instagram";
import { CircuitBreaker } from "../src/utils/circuit-breaker";
import { GalleryDlExtractor } from "../src/utils/gallerydl-fallback";
import { ProxyVerifier } from "../src/utils/proxy-verifier";
import { YtDlpExtractor } from "../src/utils/ytdlp-fallback";
import type { DetectedLink, FetchLike } from "../src/types";

const reelLink: DetectedLink = {
  platform: "instagram",
  rawUrl: "https://www.instagram.com/reel/DgrRJArBcXY/?igsh=abc",
  cleanUrl: "https://www.instagram.com/reel/DgrRJArBcXY/",
  postId: "DgrRJArBcXY",
  kind: "reel",
  spoiler: false,
  isShortLink: false,
};

const postLink: DetectedLink = {
  platform: "instagram",
  rawUrl: "https://www.instagram.com/p/DgsJkWXHUew/?utm_source=ig_web_copy_link&lqvp=NTc4MTIwNjQ2YQ==",
  cleanUrl: "https://www.instagram.com/p/DgsJkWXHUew/",
  postId: "DgsJkWXHUew",
  kind: "post",
  spoiler: false,
  isShortLink: false,
};

describe("extractInstagramPost", () => {
  test("Fast Path 1A: extracts /p/ multi-slide carousel, avatar, caption, and likes directly from Instagram Polaris SSR JSON", async () => {
    let proxyOrCliCalled = false;
    const polarisPayload = {
      require: [
        [
          "ScheduledServerJS",
          "handle",
          null,
          [
            {
              __bbox: {
                result: {
                  data: {
                    xig_polaris_media: {
                      if_not_gated_logged_out: {
                        code: "DgsJkWXHUew",
                        media_type: 8,
                        taken_at: 1796737770,
                        like_count: 3349,
                        user: {
                          username: "maretacodes",
                          full_name: "Mareta Ayu Handanari",
                          profile_pic_url: "https://scontent.cdninstagram.com/v/avatar.jpg",
                        },
                        caption: {
                          text: "I was scared masuk jurusan IT\nNggak suka coding haha😭",
                        },
                        carousel_media: [
                          {
                            media_type: 1,
                            original_width: 1080,
                            original_height: 1350,
                            accessibility_caption: "Slide 1",
                            image_versions2: {
                              candidates: [
                                {
                                  url: "https://scontent.cdninstagram.com/v/slide1_1080.jpg",
                                  width: 1080,
                                  height: 1350,
                                },
                              ],
                            },
                          },
                          {
                            media_type: 1,
                            original_width: 1080,
                            original_height: 1350,
                            accessibility_caption: "Slide 2",
                            image_versions2: {
                              candidates: [
                                {
                                  url: "https://scontent.cdninstagram.com/v/slide2_1080.jpg",
                                  width: 1080,
                                  height: 1350,
                                },
                              ],
                            },
                          },
                        ],
                      },
                    },
                  },
                },
              },
            },
          ],
        ],
      ],
    };

    const html = `<!doctype html><html><head></head><body><script type="application/json" data-sjs>${JSON.stringify(polarisPayload)}</script></body></html>`;

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://www.instagram.com/p/DgsJkWXHUew/") {
        return new Response(html, { status: 200 });
      }
      proxyOrCliCalled = true;
      return new Response("unexpected", { status: 500 });
    };

    const post = await extractInstagramPost(postLink, {
      fetchImpl: mockFetch,
      timeoutMs: 2000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(proxyOrCliCalled).toBe(false);
    expect(post).not.toBeNull();
    expect(post?.source).toBe("html");
    expect(post?.authorName).toBe("Mareta Ayu Handanari");
    expect(post?.authorHandle).toBe("maretacodes");
    expect(post?.authorAvatarUrl).toBe("https://scontent.cdninstagram.com/v/avatar.jpg");
    expect(post?.caption).toBe("I was scared masuk jurusan IT\nNggak suka coding haha😭");
    expect(post?.likesText).toBe("3.3K");
    expect(post?.createdTimestamp).toBe(1796737770);
    expect(post?.media).toHaveLength(2);
    expect(post?.media[0]).toMatchObject({
      type: "image",
      url: "https://scontent.cdninstagram.com/v/slide1_1080.jpg",
      width: 1080,
      height: 1350,
    });
    expect(post?.media[1]).toMatchObject({
      type: "image",
      url: "https://scontent.cdninstagram.com/v/slide2_1080.jpg",
    });
  });

  test("Fast Path 1A: extracts direct .mp4 video_versions from Instagram Polaris SSR JSON for /reel/ or video /p/", async () => {
    const polarisVideo = {
      data: {
        xig_polaris_media: {
          if_not_gated_logged_out: {
            code: "DgrRJArBcXY",
            media_type: 2,
            taken_at: 1796700000,
            like_count: 850,
            original_width: 720,
            original_height: 1280,
            user: {
              username: "maretacodes",
              full_name: "Mareta Ayu Handanari",
              profile_pic_url: "https://scontent.cdninstagram.com/v/avatar.jpg",
            },
            caption: { text: "AI reel!" },
            image_versions2: {
              candidates: [{ url: "https://scontent.cdninstagram.com/v/thumb.jpg" }],
            },
            video_versions: [
              {
                type: 101,
                url: "https://scontent.cdninstagram.com/o1/v/t2/f2/m86/clip.mp4?_nc_cat=102",
              },
            ],
          },
        },
      },
    };

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://www.instagram.com/reel/DgrRJArBcXY/") {
        return new Response(
          `<script type="application/json">${JSON.stringify(polarisVideo)}</script>`,
          { status: 200 }
        );
      }
      return new Response("not found", { status: 404 });
    };

    const post = await extractInstagramPost(reelLink, {
      fetchImpl: mockFetch,
      timeoutMs: 2000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("html");
    expect(post?.likesText).toBe("850");
    expect(post?.media).toHaveLength(1);
    expect(post?.media[0]).toMatchObject({
      type: "video",
      url: "https://scontent.cdninstagram.com/o1/v/t2/f2/m86/clip.mp4?_nc_cat=102",
      thumbnailUrl: "https://scontent.cdninstagram.com/v/thumb.jpg",
      width: 720,
      height: 1280,
    });
  });

  test("Fast Path 1B: falls back to /embed/captioned/?_fb_noscript=1 for /p/ photo posts when main page is login-gated", async () => {
    const embedNoscriptHtml = `
      <div class="Embed" data-media-type="GraphSidecar">
        <div class="Header">
          <a class="Avatar InsideRing"><img src="https://scontent.cdninstagram.com/v/avatar150.jpg?a=1&amp;b=2" alt="maretacodes" /></a>
          <span class="UsernameText">maretacodes</span>
        </div>
        <a class="EmbeddedMedia">
          <img class="EmbeddedMediaImage" src="https://scontent.cdninstagram.com/v/photo1080.jpg?x=1&amp;y=2" />
        </a>
        <div class="SocialProof"><a>3,363 likes</a></div>
        <div class="Caption">
          <a class="CaptionUsername">maretacodes</a><br /><br />I was scared masuk jurusan IT<br />Nggak suka coding &amp; salah jurusan<div class="CaptionComments"><a>View all 17 comments</a></div>
        </div>
      </div>
    `;

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://www.instagram.com/p/DgsJkWXHUew/") {
        return new Response("<html><body>Login required</body></html>", { status: 200 });
      }
      if (url === "https://www.instagram.com/p/DgsJkWXHUew/embed/captioned/?_fb_noscript=1") {
        return new Response(embedNoscriptHtml, { status: 200 });
      }
      return new Response("fail", { status: 404 });
    };

    const post = await extractInstagramPost(postLink, {
      fetchImpl: mockFetch,
      timeoutMs: 2000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("html");
    expect(post?.authorHandle).toBe("maretacodes");
    expect(post?.authorAvatarUrl).toBe("https://scontent.cdninstagram.com/v/avatar150.jpg?a=1&b=2");
    expect(post?.likesText).toBe("3.4K");
    expect(post?.caption).toBe("I was scared masuk jurusan IT\nNggak suka coding & salah jurusan");
    expect(post?.media).toEqual([
      {
        type: "image",
        url: "https://scontent.cdninstagram.com/v/photo1080.jpg?x=1&y=2",
      },
    ]);
  });

  test("parseInstagramEmbedNoscriptHtml tolerates out-of-range numeric HTML entities without throwing", () => {
    const html = `
      <div class="Embed" data-media-type="GraphImage">
        <a class="EmbeddedMedia">
          <img class="EmbeddedMediaImage" src="https://scontent.cdninstagram.com/v/photo.jpg" />
        </a>
        <div class="Caption">
          <a class="CaptionUsername">user</a>Weird &#99999999; and &#x110000; and &#x1F525;
        </div>
      </div>
    `;

    const parsed = parseInstagramEmbedNoscriptHtml(html);
    expect(parsed).not.toBeNull();
    expect(parsed?.caption).toBe("Weird &#99999999; and &#x110000; and 🔥");
    expect(parsed?.media[0]?.url).toBe("https://scontent.cdninstagram.com/v/photo.jpg");
  });

  test("Fallback Tier 2: returns verified oginstagram proxy when direct HTML endpoints are unavailable without spawning CLI", async () => {
    let cliCalled = false;
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.startsWith("https://oginstagram.com/")) {
        return new Response(
          `<meta property="og:image" content="https://oginstagram.com/offload/DgrRJArBcXY/1">`,
          { status: 200 }
        );
      }
      return new Response("blocked", { status: 429 });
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
    expect(post?.proxyUrl).toBe("https://oginstagram.com/reel/DgrRJArBcXY/");
    expect(cliCalled).toBe(false);
  });

  test("resolves /share/ short links and normalizes canonical shortcode path before extracting", async () => {
    const shareLink: DetectedLink = {
      platform: "instagram",
      rawUrl: "https://www.instagram.com/share/p/BAcDef123",
      cleanUrl: "https://www.instagram.com/share/p/BAcDef123",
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
          value: "https://www.instagram.com/maretacodes/p/DgsJkWXHUew/?igsh=track",
        });
        return res;
      }
      if (url === "https://oginstagram.com/p/DgsJkWXHUew/") {
        return new Response(`<meta property="og:image" content="https://oginstagram.com/offload/1">`, {
          status: 200,
        });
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
    expect(post?.canonicalUrl).toBe("https://www.instagram.com/p/DgsJkWXHUew/");
    expect(post?.proxyUrl).toBe("https://oginstagram.com/p/DgsJkWXHUew/");
  });

  test("recovers canonical shortcode when /share/v/ redirects through /accounts/login/?next= to /clips/<shortcode>/", async () => {
    const shareVideoLink: DetectedLink = {
      platform: "instagram",
      rawUrl: "https://www.instagram.com/share/v/BShareVid01/",
      cleanUrl: "https://www.instagram.com/share/v/BShareVid01",
      postId: "BShareVid01",
      kind: "share",
      spoiler: false,
      isShortLink: true,
    };

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === "https://www.instagram.com/share/v/BShareVid01") {
        const res = new Response(null, { status: 200 });
        Object.defineProperty(res, "url", {
          value:
            "https://www.instagram.com/accounts/login/?next=%2Fcreator.id%2Fclips%2FC8clipReel1%2F%3Figsh%3Dxyz",
        });
        return res;
      }
      if (url === "https://oginstagram.com/reel/C8clipReel1/") {
        return new Response(`<meta property="og:video" content="https://oginstagram.com/v/1.mp4">`, {
          status: 200,
        });
      }
      return new Response("gated", { status: 404 });
    };

    const post = await extractInstagramPost(shareVideoLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("proxy");
    expect(post?.canonicalUrl).toBe("https://www.instagram.com/reel/C8clipReel1/");
    expect(post?.proxyUrl).toBe("https://oginstagram.com/reel/C8clipReel1/");
  });

  test("falls back to gallery-dl for photo carousel posts when HTML and proxies are down", async () => {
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

  test("extracts /share/p/ short link in a single GET request when redirect serves Polaris HTML", async () => {
    const shareLink: DetectedLink = {
      platform: "instagram",
      rawUrl: "https://www.instagram.com/share/p/BAcOneHop/",
      cleanUrl: "https://www.instagram.com/share/p/BAcOneHop",
      postId: "BAcOneHop",
      kind: "share",
      spoiler: false,
      isShortLink: true,
    };

    const polaris = {
      data: {
        xig_polaris_media: {
          if_not_gated_logged_out: {
            code: "DgsJkWXHUew",
            media_type: 1,
            taken_at: 1796737770,
            like_count: 420,
            user: { username: "onehop", full_name: "One Hop" },
            caption: { text: "Single request share!" },
            image_versions2: {
              candidates: [{ url: "https://scontent.cdninstagram.com/v/onehop.jpg" }],
            },
          },
        },
      },
    };

    const calls: string[] = [];
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      calls.push(url);
      if (url === "https://www.instagram.com/share/p/BAcOneHop") {
        const res = new Response(
          `<html><body><script type="application/json">${JSON.stringify(polaris)}</script></body></html>`,
          { status: 200 }
        );
        Object.defineProperty(res, "url", {
          value: "https://www.instagram.com/onehop/p/DgsJkWXHUew/?igsh=xyz",
        });
        return res;
      }
      return new Response("unexpected second call", { status: 500 });
    };

    const post = await extractInstagramPost(shareLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(calls).toEqual(["https://www.instagram.com/share/p/BAcOneHop"]);
    expect(post?.source).toBe("html");
    expect(post?.canonicalUrl).toBe("https://www.instagram.com/p/DgsJkWXHUew/");
    expect(post?.authorHandle).toBe("onehop");
    expect(post?.media[0]?.url).toBe("https://scontent.cdninstagram.com/v/onehop.jpg");
  });

  test("stops streaming Polaris HTML right after the if_not_gated_logged_out script closes", async () => {
    const polaris = {
      data: {
        xig_polaris_media: {
          if_not_gated_logged_out: {
            code: "DgrRJArBcXY",
            media_type: 2,
            user: { username: "faststream" },
            video_versions: [{ url: "https://scontent.cdninstagram.com/v/fast.mp4" }],
          },
        },
      },
    };

    let chunksPulled = 0;
    const chunks = [
      "<!doctype html><html><head></head><body>",
      `<script type="application/json">${JSON.stringify(polaris)}</script>`,
      `<script type="application/json">{"trailing":"${"x".repeat(250_000)}"}</script>`,
      `<script type="application/json">{"more":"${"y".repeat(250_000)}"}</script></body></html>`,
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

    const post = await extractInstagramPost(reelLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(post?.source).toBe("html");
    expect(post?.media[0]?.url).toBe("https://scontent.cdninstagram.com/v/fast.mp4");
    expect(chunksPulled).toBeLessThan(chunks.length);
  });

  test("aborts body stream immediately when redirected to /accounts/login/", async () => {
    let loginBodyPulled = 0;
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url === reelLink.cleanUrl) {
        const stream = new ReadableStream<Uint8Array>(
          {
            pull(controller) {
              loginBodyPulled++;
              if (loginBodyPulled >= 5) {
                controller.close();
                return;
              }
              controller.enqueue(new TextEncoder().encode("L".repeat(100_000)));
            },
          },
          { highWaterMark: 0 }
        );
        const res = new Response(stream, { status: 200 });
        Object.defineProperty(res, "url", {
          value: "https://www.instagram.com/accounts/login/",
        });
        return res;
      }
      if (url === "https://uuinstagram.com/reel/DgrRJArBcXY/") {
        return new Response(`<meta property="og:video" content="https://uuinstagram.com/v/1.mp4">`, {
          status: 200,
        });
      }
      return new Response("down", { status: 503 });
    };

    const post = await extractInstagramPost(reelLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 }),
      circuitBreaker: new CircuitBreaker(),
    });

    expect(loginBodyPulled).toBe(0);
    expect(post?.source).toBe("proxy");
    expect(post?.proxyUrl).toBe("https://uuinstagram.com/reel/DgrRJArBcXY/");
  });
});
