import { describe, expect, test } from "bun:test";
import { detectLinks } from "../src/utils/url-router";

describe("detectLinks", () => {
  test("detects standard X and Twitter status links and strips tracking query params", () => {
    const content =
      "cek ini https://x.com/elonmusk/status/1899999999999999999?s=20&t=abc123 dan https://mobile.twitter.com/jack/status/20?s=46";
    const links = detectLinks(content);

    expect(links).toHaveLength(2);
    expect(links[0]).toEqual({
      platform: "x",
      rawUrl: "https://x.com/elonmusk/status/1899999999999999999?s=20&t=abc123",
      cleanUrl: "https://x.com/elonmusk/status/1899999999999999999",
      spoiler: false,
      username: "elonmusk",
      postId: "1899999999999999999",
      isShortLink: false,
    });
    expect(links[1]).toEqual({
      platform: "x",
      rawUrl: "https://mobile.twitter.com/jack/status/20?s=46",
      cleanUrl: "https://x.com/jack/status/20",
      spoiler: false,
      username: "jack",
      postId: "20",
      isShortLink: false,
    });
  });

  test("detects i/web/status X links", () => {
    const links = detectLinks("https://x.com/i/web/status/1234567890123456789?ref=share");
    expect(links).toHaveLength(1);
    expect(links[0]?.platform).toBe("x");
    expect(links[0]?.username).toBe("i");
    expect(links[0]?.postId).toBe("1234567890123456789");
    expect(links[0]?.cleanUrl).toBe("https://x.com/i/status/1234567890123456789");
  });

  test("detects full TikTok video and photo URLs and strips tracking params", () => {
    const content = [
      "https://www.tiktok.com/@catlover.id/video/7345678901234567890?is_from_webapp=1&sender_device=pc",
      "https://www.tiktok.com/@photoguy/photo/7399999999999999999?_r=1",
    ].join(" ");

    const links = detectLinks(content);
    expect(links).toHaveLength(2);
    expect(links[0]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://www.tiktok.com/@catlover.id/video/7345678901234567890",
      username: "catlover.id",
      postId: "7345678901234567890",
      isShortLink: false,
    });
    expect(links[1]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://www.tiktok.com/@photoguy/photo/7399999999999999999",
      username: "photoguy",
      postId: "7399999999999999999",
      isShortLink: false,
    });
  });

  test("detects TikTok short links (vt, vm, /t/, m.tiktok.com/v/)", () => {
    const content = [
      "https://vt.tiktok.com/ZSjAbCdEf/",
      "https://vm.tiktok.com/ZM6XyZ123/?_t=123",
      "https://www.tiktok.com/t/ZT8AbCdEf/",
      "https://m.tiktok.com/v/7345678901234567890.html?share=1",
    ].join("\n");

    const links = detectLinks(content);
    expect(links).toHaveLength(4);
    expect(links[0]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://vt.tiktok.com/ZSjAbCdEf/",
      isShortLink: true,
    });
    expect(links[1]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://vm.tiktok.com/ZM6XyZ123/",
      isShortLink: true,
    });
    expect(links[2]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://www.tiktok.com/t/ZT8AbCdEf/",
      isShortLink: true,
    });
    expect(links[3]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://m.tiktok.com/v/7345678901234567890.html",
      postId: "7345678901234567890",
      isShortLink: true,
    });
  });

  test("ignores suppressed links wrapped in angle brackets and already-proxied links", () => {
    const content = [
      "<https://x.com/user/status/11111>",
      "https://fixupx.com/user/status/22222",
      "https://fxtwitter.com/user/status/33333",
      "https://vxtwitter.com/user/status/44444",
      "https://tnktok.com/@user/video/55555",
      "https://vxtiktok.com/@user/video/66666",
      "https://tfxktok.com/@user/video/77777",
      "<https://vt.tiktok.com/ZS99999/>",
    ].join(" ");

    expect(detectLinks(content)).toHaveLength(0);
  });

  test("detects spoiler-wrapped links and marks spoiler=true", () => {
    const links = detectLinks("hati-hati ||https://x.com/foo/status/987654321?s=20||");
    expect(links).toHaveLength(1);
    expect(links[0]?.spoiler).toBe(true);
    expect(links[0]?.cleanUrl).toBe("https://x.com/foo/status/987654321");
  });

  test("deduplicates identical clean URLs in the same message", () => {
    const content =
      "https://x.com/foo/status/12345?s=20 https://twitter.com/foo/status/12345?s=46";
    const links = detectLinks(content);
    expect(links).toHaveLength(1);
  });
});
