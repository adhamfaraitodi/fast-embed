import { describe, expect, test } from "bun:test";
import { ProxyVerifier } from "../src/utils/proxy-verifier";
import type { FetchLike } from "../src/types";

describe("ProxyVerifier", () => {
  test("returns the first candidate proxy that responds with valid OG media meta tags", async () => {
    const calls: string[] = [];
    const mockFetch: FetchLike = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push(url);
      expect((init?.headers as Record<string, string>)["User-Agent"]).toContain("Discordbot/2.0");

      if (url.includes("dead.example")) {
        return new Response("down", { status: 502 });
      }
      return new Response(
        `<html><head><meta property="og:video" content="https://cdn.example/v.mp4"></head></html>`,
        { status: 200, headers: { "content-type": "text/html" } }
      );
    };

    const verifier = new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 1000, unhealthyCooldownMs: 60_000 });
    const picked = await verifier.pickWorkingProxy([
      "https://dead.example/@u/video/1",
      "https://alive.example/@u/video/1",
    ]);

    expect(picked).toBe("https://alive.example/@u/video/1");
    expect(calls).toEqual([
      "https://dead.example/@u/video/1",
      "https://alive.example/@u/video/1",
    ]);
  });

  test("accepts FxEmbed/fixupx ActivityPub embed pages served to Discordbot", async () => {
    const mockFetch: FetchLike = async () =>
      new Response(
        `<html><head><meta property="twitter:card" content="player"/><link href='https://fixupx.com/users/u/statuses/123' rel='alternate' type='application/activity+json'></head></html>`,
        { status: 200, headers: { "content-type": "text/html" } }
      );

    const verifier = new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 });
    expect(await verifier.pickWorkingProxy(["https://fixupx.com/u/status/123"])).toBe(
      "https://fixupx.com/u/status/123"
    );
  });

  test("skips recently failed proxy host during cooldown to stay fast", async () => {
    let deadAttempts = 0;
    const mockFetch: FetchLike = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("dead.example")) {
        deadAttempts++;
        throw new Error("network timeout");
      }
      return new Response(`<meta property="og:image" content="https://cdn.example/img.jpg">`, { status: 200 });
    };

    const verifier = new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500, unhealthyCooldownMs: 60_000 });

    const first = await verifier.pickWorkingProxy([
      "https://dead.example/post/1",
      "https://healthy.example/post/1",
    ]);
    const second = await verifier.pickWorkingProxy([
      "https://dead.example/post/2",
      "https://healthy.example/post/2",
    ]);

    expect(first).toBe("https://healthy.example/post/1");
    expect(second).toBe("https://healthy.example/post/2");
    expect(deadAttempts).toBe(1);
  });

  test("returns null when no candidate exposes OG media tags or URL is invalid", async () => {
    const mockFetch: FetchLike = async () =>
      new Response("<html><head><title>Nothing here</title></head></html>", { status: 200 });

    const verifier = new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 });
    expect(await verifier.pickWorkingProxy(["not-a-valid-url", "https://empty.example/post/1"])).toBeNull();
  });
});
