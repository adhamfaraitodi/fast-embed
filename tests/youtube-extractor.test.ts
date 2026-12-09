import { describe, expect, test } from "bun:test";
import { extractYouTubeCommunityPost, parseYtInitialData } from "../src/extractors/youtube";
import type { DetectedLink, FetchLike } from "../src/types";

const sampleLink: DetectedLink = {
  platform: "youtube",
  rawUrl: "https://www.youtube.com/post/UgkxDemo123?si=abc",
  cleanUrl: "https://www.youtube.com/post/UgkxDemo123",
  postId: "UgkxDemo123",
  kind: "community",
  spoiler: false,
  isShortLink: false,
};

describe("parseYtInitialData", () => {
  test("extracts JSON object assigned to var ytInitialData cleanly", () => {
    const html = `<html><script>var ytInitialData = {"nested":{"text":"hello; } world"}};</script></html>`;
    const parsed = parseYtInitialData(html) as { nested?: { text?: string } } | null;
    expect(parsed?.nested?.text).toBe("hello; } world");
  });

  test("returns null when ytInitialData marker is absent", () => {
    expect(parseYtInitialData("<html><body>No data</body></html>")).toBeNull();
  });
});

describe("extractYouTubeCommunityPost", () => {
  test("extracts author, avatar, text, likes, and multi-image carousel from ytInitialData", async () => {
    const ytData = {
      contents: {
        twoColumnBrowseResultsRenderer: {
          tabs: [
            {
              tabRenderer: {
                content: {
                  sectionListRenderer: {
                    contents: [
                      {
                        backstagePostThreadRenderer: {
                          post: {
                            backstagePostRenderer: {
                              authorText: { runs: [{ text: "Tech Channel" }] },
                              authorThumbnail: {
                                thumbnails: [
                                  { url: "//yt3.ggpht.com/small.jpg", width: 48 },
                                  { url: "//yt3.ggpht.com/large.jpg", width: 176 },
                                ],
                              },
                              contentText: {
                                runs: [
                                  { text: "New studio tour! " },
                                  { text: "Check photos below." },
                                ],
                              },
                              voteCount: { simpleText: "12K" },
                              publishedTimeText: { runs: [{ text: "2 hours ago" }] },
                              backstageAttachment: {
                                postMultiImageRenderer: {
                                  images: [
                                    {
                                      backstageImageRenderer: {
                                        image: {
                                          thumbnails: [
                                            { url: "https://yt3.ggpht.com/img1-sm.jpg", width: 320 },
                                            { url: "https://yt3.ggpht.com/img1-lg.jpg", width: 1200 },
                                          ],
                                        },
                                      },
                                    },
                                    {
                                      backstageImageRenderer: {
                                        image: {
                                          thumbnails: [
                                            { url: "https://yt3.ggpht.com/img2-lg.jpg", width: 1200 },
                                          ],
                                        },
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
                  },
                },
              },
            },
          ],
        },
      },
    };

    const mockFetch: FetchLike = async (input) => {
      expect(String(input)).toBe("https://www.youtube.com/post/UgkxDemo123");
      return new Response(
        `<html><head></head><body><script>var ytInitialData = ${JSON.stringify(ytData)};</script></body></html>`,
        { status: 200 }
      );
    };

    const post = await extractYouTubeCommunityPost(sampleLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
    });

    expect(post).not.toBeNull();
    expect(post?.source).toBe("html");
    expect(post?.authorName).toBe("Tech Channel");
    expect(post?.authorAvatarUrl).toBe("https://yt3.ggpht.com/large.jpg");
    expect(post?.caption).toBe("New studio tour! Check photos below.");
    expect(post?.likesText).toBe("12K");
    expect(post?.publishedText).toBe("2 hours ago");
    expect(post?.media).toHaveLength(2);
    expect(post?.media[0]?.url).toBe("https://yt3.ggpht.com/img1-lg.jpg");
    expect(post?.media[1]?.url).toBe("https://yt3.ggpht.com/img2-lg.jpg");
  });

  test("extracts single backstageImageRenderer community post", async () => {
    const ytData = {
      post: {
        backstagePostRenderer: {
          authorText: { simpleText: "Solo Creator" },
          contentText: { runs: [{ text: "Single image update" }] },
          backstageAttachment: {
            backstageImageRenderer: {
              image: {
                thumbnails: [{ url: "https://yt3.ggpht.com/single.jpg", width: 1080 }],
              },
            },
          },
        },
      },
    };

    const mockFetch: FetchLike = async () =>
      new Response(`<script>var ytInitialData = ${JSON.stringify(ytData)};</script>`, { status: 200 });

    const post = await extractYouTubeCommunityPost(sampleLink, {
      fetchImpl: mockFetch,
      timeoutMs: 1000,
    });

    expect(post?.authorName).toBe("Solo Creator");
    expect(post?.media).toHaveLength(1);
    expect(post?.media[0]?.url).toBe("https://yt3.ggpht.com/single.jpg");
  });

  test("returns null when fetch fails or backstagePostRenderer is missing", async () => {
    const mockFetch: FetchLike = async () => new Response("Not Found", { status: 404 });
    expect(
      await extractYouTubeCommunityPost(sampleLink, { fetchImpl: mockFetch, timeoutMs: 1000 })
    ).toBeNull();
  });
});
