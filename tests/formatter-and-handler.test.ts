import { describe, expect, test } from "bun:test";
import { MessageFlags } from "discord.js";
import { buildReplyPayload } from "../src/bot/formatter";
import { handleMessageCreate, type MinimalMessage } from "../src/bot/handler";
import { OgCache } from "../src/utils/cache";
import { ProxyVerifier } from "../src/utils/proxy-verifier";
import type { ExtractedPost, FetchLike } from "../src/types";

describe("buildReplyPayload", () => {
  test("stores video/gif metadata in OgCache and returns clean [↳](https://.../v/:id) masked link when publicUrl is set", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "x",
      source: "api",
      originalUrl: "https://x.com/alice/status/123",
      canonicalUrl: "https://x.com/alice/status/123",
      authorName: "Alice",
      authorHandle: "alice",
      caption: "Cool clip",
      createdTimestamp: 1730000000,
      media: [
        {
          type: "gif",
          url: "https://video.twimg.com/tweet_video/clip.mp4",
          thumbnailUrl: "https://pbs.twimg.com/tweet_video_thumb/thumb.jpg",
          width: 1280,
          height: 720,
        },
      ],
      spoiler: false,
    };

    const payload = buildReplyPayload(post, {
      cache,
      publicUrl: "https://fast-embed.up.railway.app",
    });

    expect(cache.size).toBe(1);
    expect(payload.content).toMatch(
      /^\[↳\]\(https:\/\/fast-embed\.up\.railway\.app\/v\/[A-Za-z0-9]+\) \[X\]\(<https:\/\/x\.com\/alice\/status\/123>\) • <t:1730000000:R>$/
    );
    expect(payload.allowedMentions).toEqual({ parse: [], repliedUser: false });
  });

  test("falls back to direct proxy URL for videos when publicUrl is null (local dev)", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const xPost: ExtractedPost = {
      platform: "x",
      source: "api",
      originalUrl: "https://x.com/alice/status/123",
      canonicalUrl: "https://x.com/alice/status/123",
      media: [{ type: "video", url: "https://video.twimg.com/clip.mp4" }],
      spoiler: false,
    };
    const tiktokPost: ExtractedPost = {
      platform: "tiktok",
      source: "api",
      originalUrl: "https://vt.tiktok.com/ZS123/",
      canonicalUrl: "https://www.tiktok.com/@u/video/999",
      media: [{ type: "video", url: "https://cdn.tiktok/v.mp4" }],
      spoiler: true,
    };

    const xPayload = buildReplyPayload(xPost, { cache, publicUrl: null });
    const tkPayload = buildReplyPayload(tiktokPost, { cache, publicUrl: null });

    expect(xPayload.content).toBe("[↳](https://fixupx.com/alice/status/123) [X](<https://x.com/alice/status/123>)");
    expect(tkPayload.content).toContain("||https://tnktok.com/@u/video/999||");
    expect(cache.size).toBe(0);
  });

  test("wraps spoiler video bridge link in Discord spoiler pipes", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "tiktok",
      source: "api",
      originalUrl: "https://www.tiktok.com/@u/video/1",
      canonicalUrl: "https://www.tiktok.com/@u/video/1",
      media: [{ type: "video", url: "https://cdn.tiktok/v.mp4" }],
      spoiler: true,
    };

    const payload = buildReplyPayload(post, {
      cache,
      publicUrl: "https://fast-embed.up.railway.app",
    });

    expect(payload.content).toMatch(/\|\|https:\/\/fast-embed\.up\.railway\.app\/v\/[A-Za-z0-9]+\|\|/);
  });

  test("renders Components V2 ContainerBuilder + MediaGalleryBuilder for multi-photo posts without content field", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "x",
      source: "api",
      originalUrl: "https://x.com/alice/status/555",
      canonicalUrl: "https://x.com/alice/status/555",
      authorName: "Alice",
      authorHandle: "alice",
      caption: "Gallery post",
      createdTimestamp: 1730000500,
      media: [
        { type: "image", url: "https://pbs.twimg.com/1.jpg", altText: "One" },
        { type: "image", url: "https://pbs.twimg.com/2.jpg" },
      ],
      spoiler: false,
    };

    const payload = buildReplyPayload(post, {
      cache,
      publicUrl: "https://fast-embed.up.railway.app",
    });

    expect(payload.content).toBeUndefined();
    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload.components).toHaveLength(1);
    const json = JSON.stringify(payload.components?.[0]);
    expect(json).toContain("https://pbs.twimg.com/1.jpg");
    expect(json).toContain("https://pbs.twimg.com/2.jpg");
    expect(json).toContain("Gallery post");
    expect(cache.size).toBe(0);
  });

  test("renders YouTube Community Post with SectionBuilder avatar thumbnail, likes, and gallery", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "youtube",
      source: "html",
      originalUrl: "https://www.youtube.com/post/UgkxDemo",
      canonicalUrl: "https://www.youtube.com/post/UgkxDemo",
      authorName: "Tech Channel",
      authorAvatarUrl: "https://yt3.ggpht.com/avatar.jpg",
      caption: "Big announcement!",
      likesText: "15K",
      publishedText: "1 hour ago",
      media: [{ type: "image", url: "https://yt3.ggpht.com/photo.jpg" }],
      spoiler: false,
    };

    const payload = buildReplyPayload(post, { cache, publicUrl: null });
    expect(payload.content).toBeUndefined();
    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    const json = JSON.stringify(payload.components?.[0]);
    expect(json).toContain("https://yt3.ggpht.com/avatar.jpg");
    expect(json).toContain("https://yt3.ggpht.com/photo.jpg");
    expect(json).toContain("15K");
    expect(json).toContain("1 hour ago");
  });

  test("renders Smart Size Guard card via Components V2 instead of og:video when video is oversized", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "tiktok",
      source: "api",
      originalUrl: "https://www.tiktok.com/@big/video/99",
      canonicalUrl: "https://www.tiktok.com/@big/video/99",
      authorName: "BigVid",
      caption: "Huge 4K video",
      oversizedVideo: true,
      media: [
        {
          type: "video",
          url: "https://cdn.tiktok/huge.mp4",
          thumbnailUrl: "https://cdn.tiktok/thumb.jpg",
          durationSec: 185,
          sizeBytes: 72 * 1024 * 1024,
        },
      ],
      spoiler: false,
    };

    const payload = buildReplyPayload(post, {
      cache,
      publicUrl: "https://fast-embed.up.railway.app",
    });

    expect(cache.size).toBe(0);
    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    const json = JSON.stringify(payload.components?.[0]);
    expect(json).toContain("72.0 MB");
    expect(json).toContain("3:05");
    expect(json).toContain("https://cdn.tiktok/thumb.jpg");
  });

  test("formats proxy fallback links cleanly including spoilers", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const normalPost: ExtractedPost = {
      platform: "x",
      source: "proxy",
      originalUrl: "https://x.com/a/status/1",
      canonicalUrl: "https://x.com/a/status/1",
      proxyUrl: "https://fixupx.com/a/status/1",
      media: [],
      spoiler: false,
    };
    const spoilerPost: ExtractedPost = { ...normalPost, spoiler: true };

    const normalPayload = buildReplyPayload(normalPost, { cache, publicUrl: null });
    const spoilerPayload = buildReplyPayload(spoilerPost, { cache, publicUrl: null });

    expect(normalPayload.content).toBe("[↳](https://fixupx.com/a/status/1) [X](<https://x.com/a/status/1>)");
    expect(spoilerPayload.content).toContain("||https://fixupx.com/a/status/1||");
  });
});

describe("handleMessageCreate", () => {
  test("ignores bot messages and messages without supported links", async () => {
    let replied = false;
    const botMsg: MinimalMessage = {
      author: { bot: true },
      content: "https://x.com/a/status/1",
      reply: async () => {
        replied = true;
      },
      suppressEmbeds: async () => undefined,
    };

    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    await handleMessageCreate(botMsg, {
      cache,
      publicUrl: "https://example.up.railway.app",
      fetchTimeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier(),
    });

    expect(replied).toBe(false);
  });

  test("extracts X link, replies with embed payload, and suppresses original embeds", async () => {
    const replies: unknown[] = [];
    let suppressed = false;

    const userMsg: MinimalMessage = {
      author: { bot: false },
      content: "keren nih https://x.com/dev/status/42?s=20",
      reply: async (options) => {
        replies.push(options);
      },
      suppressEmbeds: async (flag) => {
        suppressed = flag;
      },
    };

    const mockFetch: FetchLike = async () =>
      Response.json({
        code: 200,
        tweet: {
          url: "https://x.com/dev/status/42",
          text: "Hello Discord",
          created_timestamp: 1730000000,
          author: { name: "Dev", screen_name: "dev" },
          media: {
            videos: [
              {
                url: "https://video.twimg.com/v42.mp4",
                thumbnail_url: "https://pbs.twimg.com/t42.jpg",
                width: 1280,
                height: 720,
              },
            ],
          },
        },
      });

    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    await handleMessageCreate(userMsg, {
      cache,
      publicUrl: "https://fast-embed.up.railway.app",
      fetchImpl: mockFetch,
      fetchTimeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
    });

    expect(replies).toHaveLength(1);
    expect(suppressed).toBe(true);
    expect(cache.size).toBe(1);
  });

  test("routes TikTok short link end-to-end through redirect, TikWM API, OG bridge, and suppressEmbeds", async () => {
    const replies: Array<{ content?: string }> = [];
    let suppressed = false;

    const userMsg: MinimalMessage = {
      author: { bot: false },
      content: "wkwk https://vt.tiktok.com/ZSj99999/",
      reply: async (options) => {
        replies.push(options as { content?: string });
      },
      suppressEmbeds: async (flag) => {
        suppressed = flag;
      },
    };

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.startsWith("https://vt.tiktok.com/")) {
        const res = new Response(null, { status: 200 });
        Object.defineProperty(res, "url", {
          value: "https://www.tiktok.com/@funny/video/7400000000000000000?_t=1",
        });
        return res;
      }
      return Response.json({
        code: 0,
        data: {
          title: "Funny clip",
          play: "https://v16m.tiktokcdn.com/funny.mp4",
          cover: "https://p16.tiktokcdn.com/funny.jpg",
          duration: 12,
          size: 3_000_000,
          author: { nickname: "Funny", unique_id: "funny" },
        },
      });
    };

    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    await handleMessageCreate(userMsg, {
      cache,
      publicUrl: "https://fast-embed.up.railway.app",
      fetchImpl: mockFetch,
      fetchTimeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
    });

    expect(replies).toHaveLength(1);
    expect(replies[0]?.content).toContain("https://fast-embed.up.railway.app/v/");
    expect(suppressed).toBe(true);
    expect(cache.size).toBe(1);
  });

  test("routes YouTube Community, Instagram, and Facebook links in a single message end-to-end", async () => {
    const replies: Array<{ content?: string; flags?: number }> = [];
    let suppressed = false;

    const userMsg: MinimalMessage = {
      author: { bot: false },
      content: [
        "https://www.youtube.com/post/UgkxMix1",
        "https://www.instagram.com/reel/IGReel1/",
        "https://www.facebook.com/reel/987654321/",
      ].join(" "),
      reply: async (options) => {
        replies.push(options as { content?: string; flags?: number });
      },
      suppressEmbeds: async (flag) => {
        suppressed = flag;
      },
    };

    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.includes("youtube.com/post/")) {
        const yt = {
          backstagePostRenderer: {
            authorText: { simpleText: "YT Creator" },
            contentText: { runs: [{ text: "Hello YT" }] },
          },
        };
        return new Response(`<script>var ytInitialData = ${JSON.stringify(yt)};</script>`, {
          status: 200,
        });
      }
      if (url.startsWith("https://kkinstagram.com/") || url.startsWith("https://facebed.com/")) {
        return new Response(`<meta property="og:video" content="https://cdn.meta/v.mp4">`, {
          status: 200,
        });
      }
      return new Response("fail", { status: 502 });
    };

    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    await handleMessageCreate(userMsg, {
      cache,
      publicUrl: "https://fast-embed.up.railway.app",
      fetchImpl: mockFetch,
      fetchTimeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
    });

    expect(replies).toHaveLength(3);
    expect(replies[0]?.flags).toBe(MessageFlags.IsComponentsV2);
    expect(replies[1]?.content).toContain("https://kkinstagram.com/reel/IGReel1/");
    expect(replies[2]?.content).toContain("https://facebed.com/reel/987654321/");
    expect(suppressed).toBe(true);
  });

  test("does not throw if suppressEmbeds fails due to missing Manage Messages permission", async () => {
    let replied = false;
    const userMsg: MinimalMessage = {
      author: { bot: false },
      content: "https://x.com/dev/status/43",
      reply: async () => {
        replied = true;
      },
      suppressEmbeds: async () => {
        throw new Error("Missing Permissions");
      },
    };

    const mockFetch: FetchLike = async () =>
      Response.json({
        code: 200,
        tweet: {
          text: "No perm test",
          author: { name: "Dev", screen_name: "dev" },
          media: { photos: [{ url: "https://pbs.twimg.com/p.jpg" }] },
        },
      });

    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    await expect(
      handleMessageCreate(userMsg, {
        cache,
        publicUrl: "https://fast-embed.up.railway.app",
        fetchImpl: mockFetch,
        fetchTimeoutMs: 1000,
        maxVideoSizeBytes: 50 * 1024 * 1024,
        proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
      })
    ).resolves.toBeUndefined();

    expect(replied).toBe(true);
  });
});
