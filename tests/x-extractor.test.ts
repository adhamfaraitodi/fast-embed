import { describe, expect, test } from "bun:test";
import { extractXPost } from "../src/extractors/x";
import { ProxyVerifier } from "../src/utils/proxy-verifier";
import { YtDlpExtractor } from "../src/utils/ytdlp-fallback";
import type { DetectedLink, FetchLike } from "../src/types";

const sampleXLink: DetectedLink = {
  platform: "x",
  rawUrl: "https://x.com/alice/status/189900112233?s=20",
  cleanUrl: "https://x.com/alice/status/189900112233",
  spoiler: false,
  username: "alice",
  postId: "189900112233",
  isShortLink: false,
};

describe("extractXPost", () => {
  test("extracts multi-photo tweet with author avatar, likes, and retweets via fxtwitter JSON API", async () => {
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      expect(url).toBe("https://api.fxtwitter.com/alice/status/189900112233");
      return Response.json({
        code: 200,
        tweet: {
          url: "https://x.com/alice/status/189900112233",
          text: "Check out these 2 shots!",
          created_timestamp: 1730000000,
          likes: 1223,
          retweets: 95,
          author: {
            name: "Alice",
            screen_name: "alice",
            avatar_url: "https://pbs.twimg.com/profile_images/1/alice_200x200.jpg",
          },
          media: {
            photos: [
              { url: "https://pbs.twimg.com/media/p1.jpg", width: 1200, height: 800, altText: "Shot 1" },
              { url: "https://pbs.twimg.com/media/p2.jpg", width: 1200, height: 800 },
            ],
          },
        },
      });
    };

    const post = await extractXPost(sampleXLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
    });

    expect(post).not.toBeNull();
    expect(post?.source).toBe("api");
    expect(post?.authorName).toBe("Alice");
    expect(post?.authorHandle).toBe("alice");
    expect(post?.authorAvatarUrl).toBe("https://pbs.twimg.com/profile_images/1/alice_200x200.jpg");
    expect(post?.caption).toBe("Check out these 2 shots!");
    expect(post?.likesText).toBe("1.2K");
    expect(post?.repostsText).toBe("95");
    expect(post?.createdTimestamp).toBe(1730000000);
    expect(post?.media).toHaveLength(2);
    expect(post?.media[0]).toMatchObject({
      type: "image",
      url: "https://pbs.twimg.com/media/p1.jpg",
      altText: "Shot 1",
    });
  });

  test("extracts video/gif tweet via fxtwitter JSON API", async () => {
    const mockFetch: FetchLike = async () =>
      Response.json({
        code: 200,
        tweet: {
          url: "https://x.com/alice/status/189900112233",
          text: "Watch this clip",
          created_timestamp: 1730000100,
          likes: 260,
          retweets: 24,
          author: {
            name: "Alice",
            screen_name: "alice",
            avatar_url: "https://pbs.twimg.com/profile_images/1/alice_200x200.jpg",
          },
          media: {
            videos: [
              {
                url: "https://video.twimg.com/ext_tw_video/1/pu/vid/clip.mp4",
                thumbnail_url: "https://pbs.twimg.com/ext_tw_video_thumb/1/img/thumb.jpg",
                width: 1280,
                height: 720,
                duration: 12.5,
                type: "video",
              },
            ],
          },
        },
      });

    const post = await extractXPost(sampleXLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
    });

    expect(post?.source).toBe("api");
    expect(post?.authorAvatarUrl).toBe("https://pbs.twimg.com/profile_images/1/alice_200x200.jpg");
    expect(post?.likesText).toBe("260");
    expect(post?.repostsText).toBe("24");
    expect(post?.media).toHaveLength(1);
    expect(post?.media[0]).toMatchObject({
      type: "video",
      url: "https://video.twimg.com/ext_tw_video/1/pu/vid/clip.mp4",
      thumbnailUrl: "https://pbs.twimg.com/ext_tw_video_thumb/1/img/thumb.jpg",
      width: 1280,
      height: 720,
      durationSec: 12.5,
    });
  });

  test("selects highest-bitrate direct MP4 variant when primary X video URL is m3u8 and supports animated_gif in media.all", async () => {
    const mockFetch: FetchLike = async () =>
      Response.json({
        code: 200,
        tweet: {
          url: "https://x.com/alice/status/189900112233",
          text: "HLS + GIF fallback",
          author: { name: "Alice", screen_name: "alice" },
          media: {
            all: [
              {
                url: "https://video.twimg.com/amplify_video/1/pl/master.m3u8?tag=29",
                thumbnail_url: "https://pbs.twimg.com/thumb.jpg",
                width: 720,
                height: 1114,
                type: "animated_gif",
                variants: [
                  {
                    url: "https://video.twimg.com/amplify_video/1/pl/master.m3u8?tag=29",
                    bitrate: 0,
                    content_type: "application/x-mpegURL",
                  },
                  {
                    url: "https://video.twimg.com/amplify_video/1/vid/avc1/320x494/low.mp4?tag=29",
                    bitrate: 632000,
                    content_type: "video/mp4",
                  },
                  {
                    url: "https://video.twimg.com/amplify_video/1/vid/avc1/720x1114/high.mp4?tag=29",
                    bitrate: 2176000,
                    content_type: "video/mp4",
                  },
                ],
              },
            ],
          },
        },
      });

    const post = await extractXPost(sampleXLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
    });

    expect(post?.media).toHaveLength(1);
    expect(post?.media[0]).toMatchObject({
      type: "gif",
      url: "https://video.twimg.com/amplify_video/1/vid/avc1/720x1114/high.mp4?tag=29",
      thumbnailUrl: "https://pbs.twimg.com/thumb.jpg",
    });
  });

  test("steps down from 4K variant to 1080p MP4 when 4K estimated byte size approaches Discord MediaGallery 50 MB limit", async () => {
    const mockFetch: FetchLike = async () =>
      Response.json({
        code: 200,
        tweet: {
          url: "https://x.com/nikulli/status/2130502950808064100",
          text: "#リリー\nThe video seems sharper now.✨",
          likes: 1223,
          retweets: 95,
          author: {
            name: "Nikulli",
            screen_name: "nikulli",
            avatar_url: "https://pbs.twimg.com/profile_images/2129/WF6A5_200x200.jpg",
          },
          media: {
            videos: [
              {
                url: "https://video.twimg.com/amplify_video/1/vid/avc1/3840x2160/4k.mp4?tag=29",
                thumbnail_url: "https://pbs.twimg.com/amplify_video_thumb/1/img/thumb.jpg",
                duration: 15.583,
                width: 3840,
                height: 2160,
                type: "video",
                variants: [
                  {
                    url: "https://video.twimg.com/amplify_video/1/vid/avc1/1280x720/720p.mp4?tag=29",
                    bitrate: 2_176_000,
                    content_type: "video/mp4",
                  },
                  {
                    url: "https://video.twimg.com/amplify_video/1/vid/avc1/1920x1080/1080p.mp4?tag=29",
                    bitrate: 10_368_000,
                    content_type: "video/mp4",
                  },
                  {
                    url: "https://video.twimg.com/amplify_video/1/vid/avc1/3840x2160/4k.mp4?tag=29",
                    bitrate: 25_128_000,
                    content_type: "video/mp4",
                  },
                ],
              },
            ],
          },
        },
      });

    const post = await extractXPost(sampleXLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
    });

    expect(post?.oversizedVideo).toBeFalsy();
    expect(post?.media[0]?.url).toBe(
      "https://video.twimg.com/amplify_video/1/vid/avc1/1920x1080/1080p.mp4?tag=29"
    );
  });

  test("marks oversizedVideo=true when even the smallest MP4 variant exceeds maxVideoSizeBytes", async () => {
    const mockFetch: FetchLike = async () =>
      Response.json({
        code: 200,
        tweet: {
          url: "https://x.com/long/status/99",
          text: "Long 4K podcast",
          author: { name: "Long", screen_name: "long" },
          media: {
            videos: [
              {
                url: "https://video.twimg.com/long.mp4",
                thumbnail_url: "https://pbs.twimg.com/long.jpg",
                duration: 900,
                type: "video",
                variants: [
                  {
                    url: "https://video.twimg.com/long-low.mp4",
                    bitrate: 832_000,
                    content_type: "video/mp4",
                  },
                ],
              },
            ],
          },
        },
      });

    const post = await extractXPost(sampleXLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
    });

    expect(post?.oversizedVideo).toBe(true);
    expect(post?.media[0]?.oversized).toBe(true);
    expect(post?.media[0]?.sizeBytes).toBeGreaterThan(50 * 1024 * 1024);
  });

  test("marks oversized per-item on multi-video tweets so playable clips are not blocked", async () => {
    const mockFetch: FetchLike = async () =>
      Response.json({
        code: 200,
        tweet: {
          url: "https://x.com/mixed/status/100",
          text: "Short clip + huge clip",
          author: { name: "Mixed", screen_name: "mixed" },
          media: {
            videos: [
              {
                url: "https://video.twimg.com/small.mp4",
                duration: 20,
                type: "video",
                variants: [
                  {
                    url: "https://video.twimg.com/small.mp4",
                    bitrate: 2_000_000,
                    content_type: "video/mp4",
                  },
                ],
              },
              {
                url: "https://video.twimg.com/huge.mp4",
                duration: 900,
                type: "video",
                variants: [
                  {
                    url: "https://video.twimg.com/huge.mp4",
                    bitrate: 800_000,
                    content_type: "video/mp4",
                  },
                ],
              },
            ],
          },
        },
      });

    const post = await extractXPost(sampleXLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch }),
    });

    expect(post?.media).toHaveLength(2);
    expect(post?.media[0]?.oversized).toBeFalsy();
    expect(post?.media[1]?.oversized).toBe(true);
    expect(post?.oversizedVideo).toBeFalsy();
  });

  test("falls back to verified fixupx/vxtwitter proxy when JSON API fails", async () => {
    const mockFetch: FetchLike = async (input) => {
      const url = String(input);
      if (url.startsWith("https://api.fxtwitter.com")) {
        return new Response("rate limited", { status: 429 });
      }
      if (url.startsWith("https://fixupx.com")) {
        return new Response(
          `<meta property="og:video" content="https://video.twimg.com/ok.mp4">`,
          { status: 200 }
        );
      }
      return new Response("error", { status: 500 });
    };

    const post = await extractXPost(sampleXLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000 }),
    });

    expect(post?.source).toBe("proxy");
    expect(post?.proxyUrl).toBe("https://fixupx.com/alice/status/189900112233");
  });

  test("falls back to yt-dlp metadata-only safety net when both API and proxies fail", async () => {
    const failingFetch: FetchLike = async () => new Response("down", { status: 503 });
    const ytdlp = new YtDlpExtractor({
      concurrency: 1,
      timeoutMs: 2000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: async () => ({
        exitCode: 0,
        stdout: JSON.stringify({
          uploader: "Alice",
          uploader_id: "alice",
          description: "Backup clip",
          thumbnail: "https://pbs.twimg.com/thumb.jpg",
          formats: [
            {
              url: "https://video.twimg.com/backup.mp4",
              ext: "mp4",
              vcodec: "h264",
              acodec: "aac",
              width: 720,
              height: 720,
              filesize: 2_000_000,
            },
          ],
        }),
        stderr: "",
      }),
    });

    const post = await extractXPost(sampleXLink, {
      fetchImpl: failingFetch,
      timeoutMs: 1000,
      proxyVerifier: new ProxyVerifier({ fetchImpl: failingFetch, timeoutMs: 500 }),
      ytdlp,
    });

    expect(post?.source).toBe("ytdlp");
    expect(post?.media[0]?.url).toBe("https://video.twimg.com/backup.mp4");
  });
});
