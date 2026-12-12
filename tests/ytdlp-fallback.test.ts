import { describe, expect, test } from "bun:test";
import PQueue from "p-queue";
import { GalleryDlExtractor } from "../src/utils/gallerydl-fallback";
import { YtDlpExtractor, selectProgressiveMp4 } from "../src/utils/ytdlp-fallback";

describe("selectProgressiveMp4", () => {
  test("picks progressive mp4 with both audio and video and prefers <= max size", () => {
    const chosen = selectProgressiveMp4(
      {
        formats: [
          {
            url: "https://cdn.example/video-only.mp4",
            ext: "mp4",
            vcodec: "avc1",
            acodec: "none",
            filesize: 5_000_000,
          },
          {
            url: "https://cdn.example/too-big.mp4",
            ext: "mp4",
            vcodec: "avc1",
            acodec: "mp4a",
            width: 1080,
            height: 1920,
            filesize: 80_000_000,
          },
          {
            url: "https://cdn.example/just-right.mp4",
            ext: "mp4",
            vcodec: "avc1",
            acodec: "mp4a",
            width: 720,
            height: 1280,
            filesize: 12_000_000,
          },
        ],
      },
      50 * 1024 * 1024
    );

    expect(chosen?.url).toBe("https://cdn.example/just-right.mp4");
    expect(chosen?.width).toBe(720);
    expect(chosen?.height).toBe(1280);
    expect(chosen?.sizeBytes).toBe(12_000_000);
  });

  test("falls back to top-level url when formats list is absent", () => {
    const chosen = selectProgressiveMp4(
      {
        url: "https://cdn.example/direct.mp4",
        width: 576,
        height: 1024,
        filesize_approx: 4_000_000,
      },
      50 * 1024 * 1024
    );

    expect(chosen).toEqual({
      url: "https://cdn.example/direct.mp4",
      width: 576,
      height: 1024,
      sizeBytes: 4_000_000,
    });
  });
});

describe("YtDlpExtractor", () => {
  test("runs metadata-only --dump-json --no-download with optional --cookies and returns ExtractedPost without storing media", async () => {
    let capturedArgs: string[] = [];
    const runner = async (args: string[]) => {
      capturedArgs = args;
      return {
        exitCode: 0,
        stdout: JSON.stringify({
          title: "Funny Cat",
          uploader: "CatOwner",
          uploader_id: "catowner",
          description: "Cute clip",
          duration: 15,
          thumbnail: "https://cdn.example/thumb.jpg",
          formats: [
            {
              url: "https://cdn.example/cat.mp4",
              ext: "mp4",
              vcodec: "h264",
              acodec: "aac",
              width: 720,
              height: 1280,
              filesize: 3_500_000,
            },
          ],
        }),
        stderr: "",
      };
    };

    const extractor = new YtDlpExtractor({
      concurrency: 2,
      timeoutMs: 5000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      cookiesPath: "/tmp/fast-embed-cookies.txt",
      runCommand: runner,
    });

    const post = await extractor.extract("tiktok", "https://www.tiktok.com/@catowner/video/123", false);

    expect(capturedArgs).toContain("--dump-json");
    expect(capturedArgs).toContain("--no-download");
    expect(capturedArgs).toContain("--skip-download");
    expect(capturedArgs).toContain("--cookies");
    expect(capturedArgs).toContain("/tmp/fast-embed-cookies.txt");
    expect(post).not.toBeNull();
    expect(post?.source).toBe("ytdlp");
    expect(post?.media[0]?.url).toBe("https://cdn.example/cat.mp4");
    expect(post?.media[0]?.oversized).toBeUndefined();
    expect(post?.oversizedVideo).toBe(false);
  });

  test("marks oversizedVideo=true when best video exceeds maxVideoSizeBytes", async () => {
    const extractor = new YtDlpExtractor({
      concurrency: 2,
      timeoutMs: 5000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: async () => ({
        exitCode: 0,
        stdout: JSON.stringify({
          title: "Long 4K clip",
          uploader: "Creator",
          duration: 300,
          thumbnail: "https://cdn.example/big.jpg",
          formats: [
            {
              url: "https://cdn.example/huge.mp4",
              ext: "mp4",
              vcodec: "h264",
              acodec: "aac",
              filesize: 75 * 1024 * 1024,
            },
          ],
        }),
        stderr: "",
      }),
    });

    const post = await extractor.extract("tiktok", "https://www.tiktok.com/@c/video/99", false);
    expect(post?.oversizedVideo).toBe(true);
    expect(post?.media[0]?.oversized).toBe(true);
    expect(post?.media[0]?.thumbnailUrl).toBe("https://cdn.example/big.jpg");
  });

  test("returns null cleanly when yt-dlp exits non-zero or throws", async () => {
    const extractor = new YtDlpExtractor({
      concurrency: 1,
      timeoutMs: 5000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: async () => ({ exitCode: 1, stdout: "", stderr: "unavailable" }),
    });

    expect(await extractor.extract("x", "https://x.com/a/status/1", false)).toBeNull();
  });

  test("shared PQueue limits combined ytdlp and gallerydl active runs to concurrency", async () => {
    const sharedQueue = new PQueue({ concurrency: 2 });
    let active = 0;
    let maxActive = 0;
    let totalCalls = 0;

    const trackRun = async (stdout: string) => {
      active += 1;
      totalCalls += 1;
      if (active > maxActive) maxActive = active;
      await Bun.sleep(25);
      active -= 1;
      return { exitCode: 0, stdout, stderr: "" };
    };

    const ytdlp = new YtDlpExtractor({
      concurrency: 2,
      queue: sharedQueue,
      timeoutMs: 5000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: () =>
        trackRun(
          JSON.stringify({
            title: "Clip",
            url: "https://cdn.example/clip.mp4",
          })
        ),
    });

    const gallerydl = new GalleryDlExtractor({
      concurrency: 2,
      queue: sharedQueue,
      timeoutMs: 5000,
      runCommand: () =>
        trackRun(JSON.stringify([[3, "https://scontent.cdninstagram.com/slide.jpg", {}]])),
    });

    const results = await Promise.all([
      ytdlp.extract("instagram", "https://www.instagram.com/reel/1/", false),
      gallerydl.extract("instagram", "https://www.instagram.com/p/1/", false),
      ytdlp.extract("instagram", "https://www.instagram.com/reel/2/", false),
      gallerydl.extract("instagram", "https://www.instagram.com/p/2/", false),
    ]);

    expect(results.every((r) => r !== null)).toBe(true);
    expect(totalCalls).toBe(4);
    expect(maxActive).toBe(2);
  });

  test("maxPending drops excess queued calls immediately without invoking runCommand", async () => {
    let runCalls = 0;
    const gates: Array<() => void> = [];

    const extractor = new YtDlpExtractor({
      concurrency: 1,
      maxPending: 1,
      timeoutMs: 5000,
      maxVideoSizeBytes: 50 * 1024 * 1024,
      runCommand: async () => {
        runCalls += 1;
        await new Promise<void>((resolve) => {
          gates.push(resolve);
        });
        return {
          exitCode: 0,
          stdout: JSON.stringify({ url: "https://cdn.example/video.mp4" }),
          stderr: "",
        };
      },
    });

    const p1 = extractor.extract("tiktok", "https://www.tiktok.com/@a/video/1", false);
    const p2 = extractor.extract("tiktok", "https://www.tiktok.com/@a/video/2", false);
    const p3 = extractor.extract("tiktok", "https://www.tiktok.com/@a/video/3", false);
    const p4 = extractor.extract("tiktok", "https://www.tiktok.com/@a/video/4", false);

    // Excess calls drop immediately while p1 is active and p2 fills maxPending=1
    expect(await p3).toBeNull();
    expect(await p4).toBeNull();

    // Release p1, then p2 once it starts
    gates.shift()?.();
    await Bun.sleep(5);
    gates.shift()?.();

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).not.toBeNull();
    expect(r2).not.toBeNull();
    expect(runCalls).toBe(2);
  });
});
