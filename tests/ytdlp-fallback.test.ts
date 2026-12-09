import { describe, expect, test } from "bun:test";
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
});
