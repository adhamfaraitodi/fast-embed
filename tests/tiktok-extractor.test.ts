import { describe, expect, test } from "bun:test";
import { extractTikTokPost } from "../src/extractors/tiktok";
import { ProxyVerifier } from "../src/utils/proxy-verifier";
import { resolveRedirectUrl } from "../src/utils/redirect";
import { YtDlpExtractor } from "../src/utils/ytdlp-fallback";
import type { DetectedLink, FetchLike } from "../src/types";

describe("TikTok redirect resolution", () => {
  test("resolves vt.tiktok.com short link to clean canonical URL without tracking query params", async () => {
    const mockFetch: FetchLike = async () => {
      const res = new Response(null, { status: 200 });
      Object.defineProperty(res, "url", {
        value: "https://www.tiktok.com/@creator/video/7355555555555555555?_t=abc&_r=1",
      });
      return res;
    };

    const resolved = await resolveRedirectUrl("https://vt.tiktok.com/ZSjAbCdEf/", {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      allowedHostSuffix: "tiktok.com",
    });

    expect(resolved).toBe("https://www.tiktok.com/@creator/video/7355555555555555555");
  });
});

describe("extractTikTokPost", () => {
  const fullLink: DetectedLink = {
    platform: "tiktok",
    rawUrl: "https://www.tiktok.com/@chef/video/7355555555555555555?is_from_webapp=1",
    cleanUrl: "https://www.tiktok.com/@chef/video/7355555555555555555",
    spoiler: false,
    username: "chef",
    postId: "7355555555555555555",
    isShortLink: false,
  };

  test("extracts direct video metadata, avatar, likes, and shares via TikWM JSON API (fast path)", async () => {
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      expect(url).toContain("https://www.tikwm.com/api/?url=");
      return Response.json({
        code: 0,
        data: {
          title: "30-second fried rice!",
          play: "https://v16m.tiktokcdn.com/video/no-watermark.mp4",
          cover: "https://p16.tiktokcdn.com/cover.jpg",
          duration: 30,
          size: 8_500_000,
          create_time: 1730100000,
          digg_count: 15400,
          share_count: 820,
          author: {
            nickname: "Chef ID",
            unique_id: "chef",
            avatar: "https://p16.tiktokcdn.com/avatar.jpg",
          },
        },
      });
    };

    const post = await extractTikTokPost(fullLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
    });

    expect(post).not.toBeNull();
    expect(post?.source).toBe("api");
    expect(post?.authorName).toBe("Chef ID");
    expect(post?.authorHandle).toBe("chef");
    expect(post?.authorAvatarUrl).toBe("https://p16.tiktokcdn.com/avatar.jpg");
    expect(post?.likesText).toBe("15.4K");
    expect(post?.repostsText).toBe("820");
    expect(post?.oversizedVideo).toBe(false);
    expect(post?.media[0]).toMatchObject({
      type: "video",
      url: "https://v16m.tiktokcdn.com/video/no-watermark.mp4",
      thumbnailUrl: "https://p16.tiktokcdn.com/cover.jpg",
      durationSec: 30,
      sizeBytes: 8_500_000,
    });
  });

  test("extracts TikTok photo slideshow into image media items", async () => {
    const mockFetch: FetchLike = async () =>
      Response.json({
        code: 0,
        data: {
          title: "Photo dump",
          images: [
            "https://p16.tiktokcdn.com/slide1.jpg",
            "https://p16.tiktokcdn.com/slide2.jpg",
          ],
          create_time: 1730100200,
          digg_count: 940,
          share_count: 12,
          author: {
            nickname: "Slides",
            unique_id: "slides",
            avatar: "https://p16.tiktokcdn.com/slides-avatar.jpg",
          },
        },
      });

    const post = await extractTikTokPost(fullLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
    });

    expect(post?.source).toBe("api");
    expect(post?.authorAvatarUrl).toBe("https://p16.tiktokcdn.com/slides-avatar.jpg");
    expect(post?.likesText).toBe("940");
    expect(post?.repostsText).toBe("12");
    expect(post?.media).toHaveLength(2);
    expect(post?.media[0]?.type).toBe("image");
    expect(post?.media[1]?.url).toBe("https://p16.tiktokcdn.com/slide2.jpg");
  });

  test("flags oversizedVideo=true via Smart Size Guard when video exceeds 50 MB", async () => {
    const mockFetch: FetchLike = async () =>
      Response.json({
        code: 0,
        data: {
          title: "Huge vlog",
          play: "https://v16m.tiktokcdn.com/big.mp4",
          cover: "https://p16.tiktokcdn.com/big-cover.jpg",
          duration: 420,
          size: 65 * 1024 * 1024,
          author: { nickname: "Vlogger", unique_id: "vlogger" },
        },
      });

    const post = await extractTikTokPost(fullLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
    });

    expect(post?.oversizedVideo).toBe(true);
    expect(post?.media[0]?.thumbnailUrl).toBe("https://p16.tiktokcdn.com/big-cover.jpg");
  });

  test("falls back to verified tnktok/tfxktok proxy when TikWM API fails", async () => {
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.includes("tikwm.com")) {
        return new Response("rate limit", { status: 429 });
      }
      if (url.startsWith("https://tnktok.com/")) {
        return new Response(
          `<meta property="og:video" content="https://cdn.tiktok/v.mp4">`,
          { status: 200 }
        );
      }
      return new Response("fail", { status: 502 });
    };

    const post = await extractTikTokPost(fullLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
    });

    expect(post?.source).toBe("proxy");
    expect(post?.proxyUrl).toBe("https://tnktok.com/@chef/video/7355555555555555555");
  });

  test("falls back to yt-dlp metadata-only safety net when API and proxies all fail", async () => {
    const failingFetch: FetchLike = async () => new Response("down", { status: 502 });
    const ytdlp = new YtDlpExtractor({
      concurrency: 1,
      timeoutMs: 2000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: async () => ({
        exitCode: 0,
        stdout: JSON.stringify({
          uploader: "Chef",
          uploader_id: "chef",
          description: "Rescued by yt-dlp",
          duration: 18,
          thumbnail: "https://p16.tiktokcdn.com/t.jpg",
          formats: [
            {
              url: "https://v16m.tiktokcdn.com/rescued.mp4",
              ext: "mp4",
              vcodec: "h264",
              acodec: "aac",
              width: 720,
              height: 1280,
              filesize: 4_000_000,
            },
          ],
        }),
        stderr: "",
      }),
    });

    const post = await extractTikTokPost(fullLink, {
      fetchImpl: failingFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: failingFetch, timeoutMs: 500 }),
      ytdlp,
    });

    expect(post?.source).toBe("ytdlp");
    expect(post?.media[0]?.url).toBe("https://v16m.tiktokcdn.com/rescued.mp4");
  });
});
