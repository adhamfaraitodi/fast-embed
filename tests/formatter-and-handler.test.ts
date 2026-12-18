import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "bun:test";
import { MessageFlags, PermissionFlagsBits } from "discord.js";
import { buildReplyPayload } from "../src/bot/formatter";
import { handleMessageCreate, type MinimalMessage } from "../src/bot/handler";
import { OgCache } from "../src/utils/cache";
import { GuildSettingsStore } from "../src/utils/guild-settings";
import { ProxyVerifier } from "../src/utils/proxy-verifier";
import type { ExtractedPost, FetchLike } from "../src/types";

describe("buildReplyPayload", () => {
  test("renders direct .mp4 video/gif via Unified Components V2 with author avatar, caption, inline MediaGallery video, and likes/retweets footer", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "x",
      source: "api",
      originalUrl: "https://x.com/nikulli/status/2130502950808064100",
      canonicalUrl: "https://x.com/nikulli/status/2130502950808064100",
      authorName: "Nikulli",
      authorHandle: "nikulli",
      authorAvatarUrl: "https://pbs.twimg.com/profile_images/2129/WF6A5_200x200.jpg",
      caption: "#リリー\nThe video seems sharper now. ✨",
      likesText: "1.2K",
      repostsText: "95",
      createdTimestamp: 1796786460,
      media: [
        {
          type: "video",
          url: "https://video.twimg.com/amplify_video/1/vid/avc1/1920x1080/clip.mp4?tag=29",
          thumbnailUrl: "https://pbs.twimg.com/amplify_video_thumb/1/img/thumb.jpg",
          width: 1920,
          height: 1080,
        },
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
    expect(cache.size).toBe(0);

    const json = JSON.stringify(payload.components?.[0]);
    expect(json).toContain("Nikulli");
    expect(json).toContain("@nikulli");
    expect(json).toContain("<t:1796786460:R>");
    expect(json).toContain("https://pbs.twimg.com/profile_images/2129/WF6A5_200x200.jpg");
    expect(json).toContain("#リリー\\nThe video seems sharper now. ✨");
    expect(json).toContain(
      "https://video.twimg.com/amplify_video/1/vid/avc1/1920x1080/clip.mp4?tag=29"
    );
    expect(json).toContain("❤️ 1.2K");
    expect(json).toContain("🔁 95");
    expect(payload.allowedMentions).toEqual({ parse: [], repliedUser: false });
  });

  test("stores extensionless stream video metadata in OgCache and returns [↳](https://.../v/:id) masked link when publicUrl is set", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "tiktok",
      source: "api",
      originalUrl: "https://www.tiktok.com/@chef/video/123",
      canonicalUrl: "https://www.tiktok.com/@chef/video/123",
      authorName: "Chef",
      authorHandle: "chef",
      caption: "Extensionless CDN stream",
      likesText: "15.4K",
      repostsText: "820",
      createdTimestamp: 1730000000,
      media: [
        {
          type: "video",
          url: "https://v16m-default.akamaized.net/abc123/video/tos/useast2a/?mime_type=video_mp4",
          thumbnailUrl: "https://p16.tiktokcdn.com/thumb.jpg",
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
      /^\[↳\]\(https:\/\/fast-embed\.up\.railway\.app\/v\/[A-Za-z0-9]+\) \[TikTok\]\(<https:\/\/www\.tiktok\.com\/@chef\/video\/123>\) • <t:1730000000:R>$/
    );
    expect(payload.allowedMentions).toEqual({ parse: [], repliedUser: false });
  });

  test("falls back to direct proxy URL for extensionless stream videos when publicUrl is null (local dev)", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const tiktokPost: ExtractedPost = {
      platform: "tiktok",
      source: "api",
      originalUrl: "https://vt.tiktok.com/ZS123/",
      canonicalUrl: "https://www.tiktok.com/@u/video/999",
      media: [
        {
          type: "video",
          url: "https://v16m-default.akamaized.net/stream/?mime_type=video_mp4",
        },
      ],
      spoiler: true,
    };

    const tkPayload = buildReplyPayload(tiktokPost, { cache, publicUrl: null });

    expect(tkPayload.content).toContain("||https://tnktok.com/@u/video/999||");
    expect(cache.size).toBe(0);
  });

  test("marks direct .mp4 video item as spoiler inside Components V2 MediaGallery when spoiler=true", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "x",
      source: "api",
      originalUrl: "https://x.com/u/status/1",
      canonicalUrl: "https://x.com/u/status/1",
      media: [{ type: "video", url: "https://video.twimg.com/v.mp4" }],
      spoiler: true,
    };

    const payload = buildReplyPayload(post, {
      cache,
      publicUrl: "https://fast-embed.up.railway.app",
    });

    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    const json = JSON.stringify(payload.components?.[0]);
    expect(json).toContain('"spoiler":true');
  });

  test("renders Components V2 ContainerBuilder + MediaGalleryBuilder for multi-photo posts with avatar and stats", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "x",
      source: "api",
      originalUrl: "https://x.com/alice/status/555",
      canonicalUrl: "https://x.com/alice/status/555",
      authorName: "Alice",
      authorHandle: "alice",
      authorAvatarUrl: "https://pbs.twimg.com/profile_images/1/alice.jpg",
      caption: "Gallery post",
      likesText: "4.5K",
      repostsText: "310",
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
    expect(json).toContain("https://pbs.twimg.com/profile_images/1/alice.jpg");
    expect(json).toContain("https://pbs.twimg.com/1.jpg");
    expect(json).toContain("https://pbs.twimg.com/2.jpg");
    expect(json).toContain("Gallery post");
    expect(json).toContain("❤️ 4.5K");
    expect(json).toContain("🔁 310");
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

  test("renders Smart Size Guard card via Components V2 with avatar and stats when video is oversized", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "tiktok",
      source: "api",
      originalUrl: "https://www.tiktok.com/@big/video/99",
      canonicalUrl: "https://www.tiktok.com/@big/video/99",
      authorName: "BigVid",
      authorAvatarUrl: "https://p16.tiktokcdn.com/big-avatar.jpg",
      caption: "Huge 4K video",
      likesText: "99K",
      repostsText: "4.1K",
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
    expect(json).toContain("https://p16.tiktokcdn.com/big-avatar.jpg");
    expect(json).toContain("https://cdn.tiktok/thumb.jpg");
    expect(json).toContain("❤️ 99K");
    expect(json).toContain("🔁 4.1K");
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

  test("plays playable clip and excludes oversized clip in multi-video post", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "x",
      source: "api",
      originalUrl: "https://x.com/multi/status/101",
      canonicalUrl: "https://x.com/multi/status/101",
      authorName: "Multi",
      authorHandle: "multi",
      caption: "Two clips",
      media: [
        {
          type: "video",
          url: "https://video.twimg.com/clip1-small.mp4",
          sizeBytes: 5 * 1024 * 1024,
        },
        {
          type: "video",
          url: "https://video.twimg.com/clip2-huge.mp4",
          sizeBytes: 80 * 1024 * 1024,
          oversized: true,
        },
      ],
      spoiler: false,
    };

    const payload = buildReplyPayload(post, {
      cache,
      publicUrl: "https://fast-embed.up.railway.app",
    });

    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload.allowedMentions).toEqual({ parse: [], repliedUser: false });
    const json = JSON.stringify(payload.components?.[0]);
    expect(json).toContain("https://video.twimg.com/clip1-small.mp4");
    expect(json).not.toContain("https://video.twimg.com/clip2-huge.mp4");
    expect(json).not.toContain("Video terlalu besar");
  });

  test("renders Smart Size Guard using first oversized clip when all clips are oversized", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const post: ExtractedPost = {
      platform: "x",
      source: "api",
      originalUrl: "https://x.com/multi/status/102",
      canonicalUrl: "https://x.com/multi/status/102",
      authorName: "MultiHuge",
      media: [
        {
          type: "video",
          url: "https://video.twimg.com/clip1-60mb.mp4",
          thumbnailUrl: "https://pbs.twimg.com/thumb1.jpg",
          durationSec: 125,
          sizeBytes: 60 * 1024 * 1024,
          oversized: true,
        },
        {
          type: "video",
          url: "https://video.twimg.com/clip2-80mb.mp4",
          thumbnailUrl: "https://pbs.twimg.com/thumb2.jpg",
          durationSec: 240,
          sizeBytes: 80 * 1024 * 1024,
          oversized: true,
        },
      ],
      spoiler: false,
    };

    const payload = buildReplyPayload(post, {
      cache,
      publicUrl: "https://fast-embed.up.railway.app",
    });

    expect(payload.flags).toBe(MessageFlags.IsComponentsV2);
    expect(payload.allowedMentions).toEqual({ parse: [], repliedUser: false });
    const json = JSON.stringify(payload.components?.[0]);
    expect(json).toContain("Video terlalu besar");
    expect(json).toContain("60.0 MB");
    expect(json).toContain("2:05");
    expect(json).toContain("https://pbs.twimg.com/thumb1.jpg");
    expect(json).not.toContain("https://pbs.twimg.com/thumb2.jpg");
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

  test("extracts X video link, replies with Unified Components V2 card (avatar + caption + video + stats), and suppresses original embeds", async () => {
    const replies: Array<{ flags?: number; components?: unknown[] }> = [];
    let suppressed = false;

    const userMsg: MinimalMessage = {
      author: { bot: false },
      content: "keren nih https://x.com/dev/status/42?s=20",
      reply: async (options) => {
        replies.push(options as { flags?: number; components?: unknown[] });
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
          likes: 1200,
          retweets: 95,
          author: {
            name: "Dev",
            screen_name: "dev",
            avatar_url: "https://pbs.twimg.com/profile_images/1/dev.jpg",
          },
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
    expect(replies[0]?.flags).toBe(MessageFlags.IsComponentsV2);
    const json = JSON.stringify(replies[0]?.components?.[0]);
    expect(json).toContain("https://pbs.twimg.com/profile_images/1/dev.jpg");
    expect(json).toContain("Hello Discord");
    expect(json).toContain("https://video.twimg.com/v42.mp4");
    expect(json).toContain("❤️ 1.2K");
    expect(json).toContain("🔁 95");
    expect(suppressed).toBe(true);
  });

  test("routes TikTok short link with extensionless CDN stream through redirect, TikWM API, OG bridge, and suppressEmbeds", async () => {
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
          play: "https://v16m-default.akamaized.net/stream/?mime_type=video_mp4",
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

  test("routes Instagram /p/ carousel post via Unified Components V2 card end-to-end", async () => {
    const replies: Array<{ flags?: number; components?: unknown[] }> = [];
    let suppressed = false;

    const userMsg: MinimalMessage = {
      author: { bot: false },
      content:
        "lihat post ini https://www.instagram.com/p/DgsJkWXHUew/?utm_source=ig_web_copy_link&lqvp=NTc4MTIwNjQ2YQ==",
      reply: async (options) => {
        replies.push(options as { flags?: number; components?: unknown[] });
      },
      suppressEmbeds: async (flag) => {
        suppressed = flag;
      },
    };

    const polaris = {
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
          caption: { text: "I was scared masuk jurusan IT" },
          carousel_media: [
            { image_versions2: { candidates: [{ url: "https://scontent.cdninstagram.com/v/1.jpg" }] } },
            { image_versions2: { candidates: [{ url: "https://scontent.cdninstagram.com/v/2.jpg" }] } },
          ],
        },
      },
    };

    const mockFetch: FetchLike = async () =>
      new Response(`<script type="application/json">${JSON.stringify(polaris)}</script>`, {
        status: 200,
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
    expect(replies[0]?.flags).toBe(MessageFlags.IsComponentsV2);
    const json = JSON.stringify(replies[0]?.components?.[0]);
    expect(json).toContain("Mareta Ayu Handanari");
    expect(json).toContain("@maretacodes");
    expect(json).toContain("https://scontent.cdninstagram.com/v/avatar.jpg");
    expect(json).toContain("https://scontent.cdninstagram.com/v/1.jpg");
    expect(json).toContain("https://scontent.cdninstagram.com/v/2.jpg");
    expect(json).toContain("❤️ 3.3K");
    expect(json).toContain("Open on Instagram");
    expect(suppressed).toBe(true);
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
      if (url.startsWith("https://oginstagram.com/") || url.startsWith("https://facebed.com/")) {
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
    expect(replies[1]?.content).toContain("https://oginstagram.com/reel/IGReel1/");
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

  test("continues replying to second link and calls suppressEmbeds when first reply rejects", async () => {
    const replies: Array<{ flags?: number; components?: unknown[] }> = [];
    let attempt = 0;
    let suppressCalls = 0;
    let suppressedFlag = false;

    const userMsg: MinimalMessage = {
      author: { bot: false },
      content: "https://x.com/dev/status/101 https://x.com/dev/status/102",
      reply: async (options) => {
        attempt++;
        if (attempt === 1) {
          throw new Error("Missing Permissions");
        }
        replies.push(options as { flags?: number; components?: unknown[] });
      },
      suppressEmbeds: async (flag) => {
        suppressCalls++;
        suppressedFlag = flag;
      },
    };

    const mockFetch: FetchLike = async (input) => {
      const id = String(input).includes("101") ? "101" : "102";
      return Response.json({
        code: 200,
        tweet: {
          text: `Post ${id}`,
          author: { name: "Dev", screen_name: "dev" },
          media: { photos: [{ url: `https://pbs.twimg.com/${id}.jpg` }] },
        },
      });
    };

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

    expect(attempt).toBe(2);
    expect(replies).toHaveLength(1);
    expect(JSON.stringify(replies[0]?.components?.[0])).toContain("Post 102");
    expect(suppressCalls).toBe(1);
    expect(suppressedFlag).toBe(true);
  });

  test("does not throw and skips suppressEmbeds when the only reply rejects", async () => {
    let suppressCalls = 0;

    const userMsg: MinimalMessage = {
      author: { bot: false },
      content: "https://x.com/dev/status/103",
      reply: async () => {
        throw new Error("Missing Permissions");
      },
      suppressEmbeds: async () => {
        suppressCalls++;
      },
    };

    const mockFetch: FetchLike = async () =>
      Response.json({
        code: 200,
        tweet: {
          text: "Only post",
          author: { name: "Dev", screen_name: "dev" },
          media: { photos: [{ url: "https://pbs.twimg.com/103.jpg" }] },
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

    expect(suppressCalls).toBe(0);
  });

  test("allows admin (ManageGuild) to customize enabled/disabled platforms via bot mention and filters subsequent links per guild", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fast-embed-handler-"));
    try {
      const store = await GuildSettingsStore.load(join(dir, "guild-settings.json"));
      const botId = "777000111222";
      const cache = new OgCache({ max: 10, ttlMs: 60_000 });

      const commandReplies: Array<{ content?: string }> = [];
      const adminCmdMsg: MinimalMessage = {
        author: { bot: false },
        guildId: "guild-1",
        client: { user: { id: botId } },
        memberPermissions: {
          has: (perm: bigint) => perm === PermissionFlagsBits.ManageGuild,
        },
        content: `<@!${botId}> enable:facebook, instagram disable:x,youtube, tiktok`,
        reply: async (opts) => {
          commandReplies.push(opts as { content?: string });
        },
        suppressEmbeds: async () => undefined,
      };

      await handleMessageCreate(adminCmdMsg, {
        cache,
        publicUrl: "https://fast-embed.up.railway.app",
        fetchTimeoutMs: 1000,
        maxVideoSizeBytes: 50 * 1024 * 1024,
        proxyVerifier: new ProxyVerifier(),
        guildSettings: store,
      });

      expect(commandReplies).toHaveLength(1);
      expect(commandReplies[0]?.content).toContain("instagram");
      expect(commandReplies[0]?.content).toContain("facebook");
      expect(store.getEnabledPlatforms("guild-1")).toEqual(["instagram", "facebook"]);

      // Non-admin attempt to re-enable x is denied and state remains unchanged
      const nonAdminReplies: Array<{ content?: string }> = [];
      const memberCmdMsg: MinimalMessage = {
        author: { bot: false },
        guildId: "guild-1",
        client: { user: { id: botId } },
        memberPermissions: {
          has: () => false,
        },
        content: `<@${botId}> enable:x`,
        reply: async (opts) => {
          nonAdminReplies.push(opts as { content?: string });
        },
        suppressEmbeds: async () => undefined,
      };

      await handleMessageCreate(memberCmdMsg, {
        cache,
        publicUrl: "https://fast-embed.up.railway.app",
        fetchTimeoutMs: 1000,
        maxVideoSizeBytes: 50 * 1024 * 1024,
        proxyVerifier: new ProxyVerifier(),
        guildSettings: store,
      });

      expect(nonAdminReplies).toHaveLength(1);
      expect(nonAdminReplies[0]?.content).toContain("Manage Server");
      expect(store.getEnabledPlatforms("guild-1")).toEqual(["instagram", "facebook"]);

      // Mixed message in guild-1 containing disabled X link + enabled Facebook link: only Facebook is extracted
      const fetchedUrls: string[] = [];
      const mockFetch: FetchLike = async (input) => {
        const url = String(input);
        fetchedUrls.push(url);
        if (url.startsWith("https://facebed.com/")) {
          return new Response(`<meta property="og:video" content="https://cdn.meta/v.mp4">`, {
            status: 200,
          });
        }
        return Response.json({
          code: 200,
          tweet: {
            text: "Should not be fetched in guild-1",
            author: { name: "Dev", screen_name: "dev" },
            media: { photos: [{ url: "https://pbs.twimg.com/1.jpg" }] },
          },
        });
      };

      const guild1Replies: Array<{ content?: string }> = [];
      const guild1LinkMsg: MinimalMessage = {
        author: { bot: false },
        guildId: "guild-1",
        client: { user: { id: botId } },
        content: "https://x.com/dev/status/99 https://www.facebook.com/reel/555/",
        reply: async (opts) => {
          guild1Replies.push(opts as { content?: string });
        },
        suppressEmbeds: async () => undefined,
      };

      await handleMessageCreate(guild1LinkMsg, {
        cache,
        publicUrl: "https://fast-embed.up.railway.app",
        fetchImpl: mockFetch,
        fetchTimeoutMs: 1000,
        maxVideoSizeBytes: 50 * 1024 * 1024,
        proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
        guildSettings: store,
      });

      expect(guild1Replies).toHaveLength(1);
      expect(guild1Replies[0]?.content).toContain("https://facebed.com/reel/555/");
      expect(fetchedUrls.some((u) => u.includes("fxtwitter") || u.includes("fixupx"))).toBe(false);

      // Different guild (guild-2) still has X enabled by default
      const guild2Replies: unknown[] = [];
      const guild2LinkMsg: MinimalMessage = {
        author: { bot: false },
        guildId: "guild-2",
        client: { user: { id: botId } },
        content: "https://x.com/dev/status/99",
        reply: async (opts) => {
          guild2Replies.push(opts);
        },
        suppressEmbeds: async () => undefined,
      };

      await handleMessageCreate(guild2LinkMsg, {
        cache,
        publicUrl: "https://fast-embed.up.railway.app",
        fetchImpl: mockFetch,
        fetchTimeoutMs: 1000,
        maxVideoSizeBytes: 50 * 1024 * 1024,
        proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
        guildSettings: store,
      });

      expect(guild2Replies).toHaveLength(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("replies with strict validation error on alias/invalid platform names and supports status check & DM guard", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fast-embed-handler-2-"));
    try {
      const store = await GuildSettingsStore.load(join(dir, "guild-settings.json"));
      const botId = "777000111222";
      const cache = new OgCache({ max: 10, ttlMs: 60_000 });

      // Invalid alias attempt by admin
      const invalidReplies: Array<{ content?: string }> = [];
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          memberPermissions: {
            has: (perm: bigint) => perm === PermissionFlagsBits.Administrator,
          },
          content: `<@${botId}> enable:ig,twitter`,
          reply: async (opts) => {
            invalidReplies.push(opts as { content?: string });
          },
          suppressEmbeds: async () => undefined,
        },
        {
          cache,
          publicUrl: null,
          fetchTimeoutMs: 1000,
          maxVideoSizeBytes: 50 * 1024 * 1024,
          proxyVerifier: new ProxyVerifier(),
          guildSettings: store,
        }
      );

      expect(invalidReplies).toHaveLength(1);
      expect(invalidReplies[0]?.content).toContain("ig");
      expect(invalidReplies[0]?.content).toContain("twitter");
      expect(invalidReplies[0]?.content).toContain("x, tiktok, youtube, instagram, facebook");

      // Status check works for regular member
      await store.update("guild-1", { enable: [], disable: ["x"] });
      const statusReplies: Array<{ content?: string }> = [];
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          memberPermissions: { has: () => false },
          content: `<@${botId}> status`,
          reply: async (opts) => {
            statusReplies.push(opts as { content?: string });
          },
          suppressEmbeds: async () => undefined,
        },
        {
          cache,
          publicUrl: null,
          fetchTimeoutMs: 1000,
          maxVideoSizeBytes: 50 * 1024 * 1024,
          proxyVerifier: new ProxyVerifier(),
          guildSettings: store,
        }
      );

      expect(statusReplies).toHaveLength(1);
      expect(statusReplies[0]?.content).toContain("Aktif:");
      expect(statusReplies[0]?.content).toContain("Nonaktif: `x`");

      // DM message (guildId: null) rejects server customization cleanly
      const dmReplies: Array<{ content?: string }> = [];
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: null,
          client: { user: { id: botId } },
          content: `<@${botId}> disable:x`,
          reply: async (opts) => {
            dmReplies.push(opts as { content?: string });
          },
          suppressEmbeds: async () => undefined,
        },
        {
          cache,
          publicUrl: null,
          fetchTimeoutMs: 1000,
          maxVideoSizeBytes: 50 * 1024 * 1024,
          proxyVerifier: new ProxyVerifier(),
          guildSettings: store,
        }
      );

      expect(dmReplies).toHaveLength(1);
      expect(dmReplies[0]?.content).toContain("server Discord");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("enforces disable:listener (tag & reply-tag only) and logical AND with disabled platforms", async () => {
    const dir = await mkdtemp(join(tmpdir(), "fast-embed-handler-listener-"));
    try {
      const store = await GuildSettingsStore.load(join(dir, "guild-settings.json"));
      const botId = "777000111222";
      const cache = new OgCache({ max: 10, ttlMs: 60_000 });

      let fetchCalls = 0;
      const mockFetch: FetchLike = async (input) => {
        fetchCalls++;
        const url = String(input);
        if (url.startsWith("https://facebed.com/")) {
          return new Response(`<meta property="og:video" content="https://cdn.meta/v.mp4">`, {
            status: 200,
          });
        }
        return Response.json({
          code: 200,
          tweet: {
            text: "Tagged X Post",
            author: { name: "Dev", screen_name: "dev" },
            media: { photos: [{ url: "https://pbs.twimg.com/tagged.jpg" }] },
          },
        });
      };

      const baseDeps = {
        cache,
        publicUrl: "https://fast-embed.up.railway.app",
        fetchImpl: mockFetch,
        fetchTimeoutMs: 1000,
        maxVideoSizeBytes: 50 * 1024 * 1024,
        proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
        guildSettings: store,
      };

      // 1. Admin disables listener via "disable: listener"
      const adminReplies: Array<{ content?: string }> = [];
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          memberPermissions: {
            has: (perm: bigint) => perm === PermissionFlagsBits.ManageGuild,
          },
          content: `<@${botId}> disable: listener`,
          reply: async (opts) => {
            adminReplies.push(opts as { content?: string });
          },
          suppressEmbeds: async () => undefined,
        },
        baseDeps
      );

      expect(adminReplies).toHaveLength(1);
      expect(adminReplies[0]?.content).toContain("Listener: `disable`");
      expect(store.isListenerEnabled("guild-1")).toBe(false);

      // 2. Passive link without tagging bot is ignored completely
      const passiveReplies: unknown[] = [];
      let passiveSuppressed = false;
      const originalLinkMsg: MinimalMessage = {
        author: { bot: false },
        guildId: "guild-1",
        client: { user: { id: botId } },
        content: "lihat ini https://x.com/dev/status/500",
        reply: async (opts) => {
          passiveReplies.push(opts);
        },
        suppressEmbeds: async (flag) => {
          passiveSuppressed = flag;
        },
      };

      await handleMessageCreate(originalLinkMsg, baseDeps);
      expect(passiveReplies).toHaveLength(0);
      expect(fetchCalls).toBe(0);
      expect(passiveSuppressed).toBe(false);

      // 3. Direct tag with link embeds immediately
      const directTagReplies: unknown[] = [];
      let directTagSuppressed = false;
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          content: `<@${botId}> https://x.com/dev/status/501`,
          reply: async (opts) => {
            directTagReplies.push(opts);
          },
          suppressEmbeds: async (flag) => {
            directTagSuppressed = flag;
          },
        },
        baseDeps
      );

      expect(directTagReplies).toHaveLength(1);
      expect(directTagSuppressed).toBe(true);

      // 4. Reply tag ("<@botId>" replying to originalLinkMsg) embeds & suppresses on originalLinkMsg
      const replyTriggerReplies: unknown[] = [];
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          content: `<@!${botId}>`,
          reference: { messageId: "msg-500" },
          fetchReference: async () => originalLinkMsg,
          reply: async (opts) => {
            replyTriggerReplies.push(opts);
          },
          suppressEmbeds: async () => undefined,
        },
        baseDeps
      );

      expect(replyTriggerReplies).toHaveLength(0);
      expect(passiveReplies).toHaveLength(1);
      expect(passiveSuppressed).toBe(true);

      // 5. Logical AND: disabling platform X blocks both direct tag and reply tag for X, while Facebook still works
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          memberPermissions: {
            has: (perm: bigint) => perm === PermissionFlagsBits.Administrator,
          },
          content: `<@${botId}> disable:x`,
          reply: async () => undefined,
          suppressEmbeds: async () => undefined,
        },
        baseDeps
      );

      fetchCalls = 0;
      const blockedDirectReplies: unknown[] = [];
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          content: `<@${botId}> https://x.com/dev/status/502`,
          reply: async (opts) => {
            blockedDirectReplies.push(opts);
          },
          suppressEmbeds: async () => undefined,
        },
        baseDeps
      );
      expect(blockedDirectReplies).toHaveLength(0);
      expect(fetchCalls).toBe(0);

      const mixedParentReplies: Array<{ content?: string }> = [];
      const mixedParentMsg: MinimalMessage = {
        author: { bot: false },
        guildId: "guild-1",
        client: { user: { id: botId } },
        content: "https://x.com/dev/status/503 https://www.facebook.com/reel/777/",
        reply: async (opts) => {
          mixedParentReplies.push(opts as { content?: string });
        },
        suppressEmbeds: async () => undefined,
      };

      const replyToMixedTriggerReplies: unknown[] = [];
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          content: `<@${botId}>`,
          reference: { messageId: "msg-mixed" },
          fetchReference: async () => mixedParentMsg,
          reply: async (opts) => {
            replyToMixedTriggerReplies.push(opts);
          },
          suppressEmbeds: async () => undefined,
        },
        baseDeps
      );

      expect(replyToMixedTriggerReplies).toHaveLength(0);
      expect(mixedParentReplies).toHaveLength(1);
      expect(mixedParentReplies[0]?.content).toContain("https://facebed.com/reel/777/");

      // 6. Explicit "@FastEmbed status" inside a reply still shows status; bot-authored or failed fetchReference is safely ignored
      const explicitStatusInReply: Array<{ content?: string }> = [];
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          content: `<@${botId}> status`,
          reference: { messageId: "msg-mixed" },
          fetchReference: async () => mixedParentMsg,
          reply: async (opts) => {
            explicitStatusInReply.push(opts as { content?: string });
          },
          suppressEmbeds: async () => undefined,
        },
        baseDeps
      );
      expect(explicitStatusInReply).toHaveLength(1);
      expect(explicitStatusInReply[0]?.content).toContain("Listener: `disable`");

      let botRefReplied = false;
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          content: `<@${botId}>`,
          reference: { messageId: "msg-bot" },
          fetchReference: async () => ({
            author: { bot: true },
            content: "https://www.facebook.com/reel/888/",
            reply: async () => {
              botRefReplied = true;
            },
            suppressEmbeds: async () => undefined,
          }),
          reply: async () => {
            botRefReplied = true;
          },
          suppressEmbeds: async () => undefined,
        },
        baseDeps
      );
      expect(botRefReplied).toBe(false);

      await expect(
        handleMessageCreate(
          {
            author: { bot: false },
            guildId: "guild-1",
            client: { user: { id: botId } },
            content: `<@${botId}>`,
            reference: { messageId: "msg-deleted" },
            fetchReference: async () => {
              throw new Error("Unknown Message");
            },
            reply: async () => undefined,
            suppressEmbeds: async () => undefined,
          },
          baseDeps
        )
      ).resolves.toBeUndefined();

      // 7. Re-enabling listener via "enable:listener" restores passive auto-embed
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          memberPermissions: {
            has: (perm: bigint) => perm === PermissionFlagsBits.ManageGuild,
          },
          content: `<@${botId}> enable:listener, x`,
          reply: async () => undefined,
          suppressEmbeds: async () => undefined,
        },
        baseDeps
      );

      const restoredReplies: unknown[] = [];
      await handleMessageCreate(
        {
          author: { bot: false },
          guildId: "guild-1",
          client: { user: { id: botId } },
          content: "https://x.com/dev/status/504",
          reply: async (opts) => {
            restoredReplies.push(opts);
          },
          suppressEmbeds: async () => undefined,
        },
        baseDeps
      );
      expect(restoredReplies).toHaveLength(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
