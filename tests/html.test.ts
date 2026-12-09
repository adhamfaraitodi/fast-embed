import { describe, expect, test } from "bun:test";
import { escapeHtml, renderOgHtml } from "../src/utils/html";

describe("html utils", () => {
  test("escapes HTML special characters safely", () => {
    expect(escapeHtml(`<script>"alert('&')"</script>`)).toBe(
      "&lt;script&gt;&quot;alert(&#39;&amp;&#39;)&quot;&lt;/script&gt;"
    );
  });

  test("renders minimal OpenGraph HTML with video, dimensions, and escaped fields", () => {
    const html = renderOgHtml({
      platform: "tiktok",
      title: `Chef <"Best">`,
      description: `Line 1 & "Line 2"`,
      originalUrl: "https://www.tiktok.com/@chef/video/123",
      videoUrl: "https://cdn.example.com/v.mp4?a=1&b=2",
      videoType: "video/mp4",
      imageUrl: "https://cdn.example.com/thumb.jpg?x=1&y=2",
      width: 720,
      height: 1280,
      siteName: "TikTok",
      themeColor: "#00F2EA",
    });

    expect(html).toContain(`<meta property="og:type" content="video.other">`);
    expect(html).toContain(`<meta property="og:title" content="Chef &lt;&quot;Best&quot;&gt;">`);
    expect(html).toContain(`<meta property="og:description" content="Line 1 &amp; &quot;Line 2&quot;">`);
    expect(html).toContain(`<meta property="og:video" content="https://cdn.example.com/v.mp4?a=1&amp;b=2">`);
    expect(html).toContain(`<meta property="og:video:secure_url" content="https://cdn.example.com/v.mp4?a=1&amp;b=2">`);
    expect(html).toContain(`<meta property="og:video:type" content="video/mp4">`);
    expect(html).toContain(`<meta property="og:video:width" content="720">`);
    expect(html).toContain(`<meta property="og:video:height" content="1280">`);
    expect(html).toContain(`<meta property="og:image" content="https://cdn.example.com/thumb.jpg?x=1&amp;y=2">`);
    expect(html).toContain(`<meta name="theme-color" content="#00F2EA">`);
    expect(html).toContain(`<meta name="twitter:card" content="player">`);
  });

  test("omits video meta tags when rendering an image-only card", () => {
    const html = renderOgHtml({
      platform: "x",
      title: "Photo post",
      description: "Caption",
      originalUrl: "https://x.com/a/status/1",
      imageUrl: "https://pbs.twimg.com/media/1.jpg",
      siteName: "X",
      themeColor: "#1DA1F2",
    });

    expect(html).not.toContain(`property="og:video"`);
    expect(html).toContain(`<meta name="twitter:card" content="summary_large_image">`);
    expect(html).toContain(`<meta property="og:image" content="https://pbs.twimg.com/media/1.jpg">`);
  });
});
