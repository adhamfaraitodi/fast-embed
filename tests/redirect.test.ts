import { describe, expect, test } from "bun:test";
import { resolveRedirectUrl } from "../src/utils/redirect";
import type { FetchLike } from "../src/types";

function mockRedirectFetch(resolvedUrl: string): FetchLike {
  return async () => {
    const res = new Response("ok", { status: 200 });
    Object.defineProperty(res, "url", { value: resolvedUrl });
    return res;
  };
}

describe("resolveRedirectUrl", () => {
  test("unwraps login-wall ?next= back to allowed host with preserved query keys", async () => {
    const shortUrl = "https://www.instagram.com/share/reel/SHORT123";
    const loginWallUrl =
      "https://www.instagram.com/accounts/login/?next=" +
      encodeURIComponent("https://www.instagram.com/reel/ABC123/?img_index=2&igsh=tracking#frag");

    const resolved = await resolveRedirectUrl(shortUrl, {
      fetchImpl: mockRedirectFetch(loginWallUrl),
      timeoutMs: 1000,
      allowedHostSuffix: "instagram.com",
      preserveQueryKeys: ["img_index"],
    });

    expect(resolved).toBe("https://www.instagram.com/reel/ABC123/?img_index=2");
  });

  test("rejects disallowed host inside ?next= and returns original shortUrl", async () => {
    const shortUrl = "https://www.instagram.com/share/reel/SHORT123";
    const loginWallUrl =
      "https://www.instagram.com/accounts/login/?next=" +
      encodeURIComponent("https://evil.example/reel/ABC123/?img_index=2");

    const resolved = await resolveRedirectUrl(shortUrl, {
      fetchImpl: mockRedirectFetch(loginWallUrl),
      timeoutMs: 1000,
      allowedHostSuffix: "instagram.com",
      preserveQueryKeys: ["img_index"],
    });

    expect(resolved).toBe(shortUrl);
  });

  test("rejects nested /login inside ?next= and returns original shortUrl", async () => {
    const shortUrl = "https://www.instagram.com/share/reel/SHORT123";
    const nestedLoginUrl =
      "https://www.instagram.com/accounts/login/?next=" +
      encodeURIComponent("https://www.instagram.com/login/?next=/reel/ABC123/");

    const resolved = await resolveRedirectUrl(shortUrl, {
      fetchImpl: mockRedirectFetch(nestedLoginUrl),
      timeoutMs: 1000,
      allowedHostSuffix: "instagram.com",
    });

    expect(resolved).toBe(shortUrl);
  });

  test("rejects malformed ?next= and returns original shortUrl", async () => {
    const shortUrl = "https://www.instagram.com/share/reel/SHORT123";
    const malformedNextUrl =
      "https://www.instagram.com/accounts/login/?next=" + encodeURIComponent("http://[::1");

    const resolved = await resolveRedirectUrl(shortUrl, {
      fetchImpl: mockRedirectFetch(malformedNextUrl),
      timeoutMs: 1000,
      allowedHostSuffix: "instagram.com",
    });

    expect(resolved).toBe(shortUrl);
  });

  test("returns original shortUrl on network error", async () => {
    const shortUrl = "https://www.instagram.com/share/reel/SHORT123";
    const failingFetch: FetchLike = async () => {
      throw new Error("connection reset");
    };

    const resolved = await resolveRedirectUrl(shortUrl, {
      fetchImpl: failingFetch,
      timeoutMs: 1000,
      allowedHostSuffix: "instagram.com",
    });

    expect(resolved).toBe(shortUrl);
  });
});
