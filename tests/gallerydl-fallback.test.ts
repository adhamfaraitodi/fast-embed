import { describe, expect, test } from "bun:test";
import { GalleryDlExtractor, parseGalleryDlJson } from "../src/utils/gallerydl-fallback";

describe("parseGalleryDlJson", () => {
  test("extracts carousel image URLs, author, and caption from gallery-dl -j output", () => {
    const raw = JSON.stringify([
      [2, { username: "traveler", fullname: "Traveler ID", description: "Bali sunset!" }],
      [3, "https://scontent.cdninstagram.com/slide1.jpg", { width: 1080, height: 1350 }],
      [3, "https://scontent.cdninstagram.com/slide2.jpg", { width: 1080, height: 1350 }],
    ]);

    const parsed = parseGalleryDlJson(raw);
    expect(parsed).not.toBeNull();
    expect(parsed?.authorHandle).toBe("traveler");
    expect(parsed?.authorName).toBe("Traveler ID");
    expect(parsed?.caption).toBe("Bali sunset!");
    expect(parsed?.media).toHaveLength(2);
    expect(parsed?.media[0]).toMatchObject({
      type: "image",
      url: "https://scontent.cdninstagram.com/slide1.jpg",
      width: 1080,
      height: 1350,
    });
  });

  test("returns null on invalid JSON or when no media URLs are found", () => {
    expect(parseGalleryDlJson("not-json")).toBeNull();
    expect(parseGalleryDlJson(JSON.stringify([[2, { description: "no urls" }]]))).toBeNull();
  });
});

describe("GalleryDlExtractor", () => {
  test("runs metadata-only --dump-json with --range 1-10 and optional --cookies without saving files", async () => {
    let capturedArgs: string[] = [];
    const extractor = new GalleryDlExtractor({
      concurrency: 2,
      timeoutMs: 5000,
      cookiesPath: "/tmp/cookies.txt",
      runCommand: async (args) => {
        capturedArgs = args;
        return {
          exitCode: 0,
          stdout: JSON.stringify([
            [2, { username: "iguser", description: "Photo carousel" }],
            [3, "https://scontent.cdninstagram.com/1.jpg", {}],
            [3, "https://scontent.cdninstagram.com/2.jpg", {}],
          ]),
          stderr: "",
        };
      },
    });

    const post = await extractor.extract("instagram", "https://www.instagram.com/p/ABC123/", false);

    expect(capturedArgs).toContain("--dump-json");
    expect(capturedArgs).toContain("--range");
    expect(capturedArgs).toContain("1-10");
    expect(capturedArgs).toContain("--cookies");
    expect(capturedArgs).toContain("/tmp/cookies.txt");
    expect(post?.source).toBe("gallerydl");
    expect(post?.media).toHaveLength(2);
  });

  test("returns null cleanly on non-zero exit code", async () => {
    const extractor = new GalleryDlExtractor({
      concurrency: 1,
      timeoutMs: 2000,
      runCommand: async () => ({ exitCode: 1, stdout: "", stderr: "login required" }),
    });

    expect(await extractor.extract("instagram", "https://www.instagram.com/p/PRIVATE/", false)).toBeNull();
  });
});
