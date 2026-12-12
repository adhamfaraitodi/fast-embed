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

  test("rejects binary content-type even when body contains OG tags and cancels stream", async () => {
    let cancelled = false;
    let pulls = 0;
    const encoder = new TextEncoder();

    const mockFetch: FetchLike = async () => {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls++;
          controller.enqueue(
            encoder.encode(`<meta property="og:video" content="https://cdn.example/v.mp4">`)
          );
        },
        cancel() {
          cancelled = true;
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "video/mp4" },
      });
    };

    const verifier = new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 500 });
    expect(await verifier.verify("https://media.example/video.mp4")).toBe(false);
    expect(cancelled).toBe(true);
    expect(pulls).toBeLessThanOrEqual(1);
  });

  test("caps streamed HTML read near maxHtmlBytes without draining full >200 KB body", async () => {
    const encoder = new TextEncoder();
    const chunkSize = 4096;
    const totalChunks = 60; // 240 KB
    const metaTag = `<meta property="og:video" content="https://cdn.example/v.mp4">`;

    const makeStreamedFetch = (metaChunkIndex: number) => {
      let bytesEmitted = 0;
      let cancelled = false;

      const mockFetch: FetchLike = async () => {
        let index = 0;
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (index >= totalChunks) {
              controller.close();
              return;
            }
            const chunkText =
              index === metaChunkIndex
                ? metaTag + "a".repeat(chunkSize - metaTag.length)
                : "a".repeat(chunkSize);
            index++;
            const bytes = encoder.encode(chunkText);
            bytesEmitted += bytes.byteLength;
            controller.enqueue(bytes);
          },
          cancel() {
            cancelled = true;
          },
        });
        return new Response(stream, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        });
      };

      return {
        mockFetch,
        getStats: () => ({ bytesEmitted, cancelled }),
      };
    };

    // Case 1: <meta> in first 4 KB returns true and cancels without draining 240 KB
    const early = makeStreamedFetch(0);
    const earlyVerifier = new ProxyVerifier({ fetchImpl: early.mockFetch, timeoutMs: 1000 });
    expect(await earlyVerifier.verify("https://early.example/post/1")).toBe(true);
    expect(early.getStats().cancelled).toBe(true);
    expect(early.getStats().bytesEmitted).toBeLessThanOrEqual(72 * 1024);

    // Case 2: <meta> after 100 KB (chunk 26 = 104 KB) returns false and cancels near 64 KB
    const late = makeStreamedFetch(26);
    const lateVerifier = new ProxyVerifier({ fetchImpl: late.mockFetch, timeoutMs: 1000 });
    expect(await lateVerifier.verify("https://late.example/post/1")).toBe(false);
    expect(late.getStats().cancelled).toBe(true);
    expect(late.getStats().bytesEmitted).toBeLessThanOrEqual(72 * 1024);
  });

  test("hedges to candidate #2 when candidate #1 is slow, aborts #1 without marking it unhealthy", async () => {
    let slowCalls = 0;
    let slowAborted = false;

    const mockFetch: FetchLike = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;

      if (url.includes("slow.example")) {
        slowCalls++;
        if (slowCalls === 1) {
          return new Promise<Response>((resolve, reject) => {
            const timer = setTimeout(() => {
              resolve(
                new Response(`<meta property="og:video" content="https://cdn.example/slow.mp4">`, {
                  status: 200,
                  headers: { "content-type": "text/html" },
                })
              );
            }, 500);

            init?.signal?.addEventListener(
              "abort",
              () => {
                clearTimeout(timer);
                slowAborted = true;
                reject(new DOMException("Aborted", "AbortError"));
              },
              { once: true }
            );
          });
        }

        // Subsequent request proves slow.example was not placed in unhealthy cooldown
        return new Response(`<meta property="og:video" content="https://cdn.example/slow2.mp4">`, {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      }

      return new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(
            new Response(`<meta property="og:video" content="https://cdn.example/fast.mp4">`, {
              status: 200,
              headers: { "content-type": "text/html" },
            })
          );
        }, 20);

        init?.signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true }
        );
      });
    };

    const verifier = new ProxyVerifier({
      fetchImpl: mockFetch,
      hedgeDelayMs: 50,
      timeoutMs: 1000,
      unhealthyCooldownMs: 60_000,
    });

    const start = performance.now();
    const picked = await verifier.pickWorkingProxy([
      "https://slow.example/post/1",
      "https://fast.example/post/1",
    ]);
    const elapsedMs = performance.now() - start;

    expect(picked).toBe("https://fast.example/post/1");
    expect(elapsedMs).toBeLessThan(250);
    expect(slowAborted).toBe(true);

    // Candidate #1 must not be marked unhealthy after hedge cancellation
    expect(await verifier.verify("https://slow.example/post/2")).toBe(true);
    expect(slowCalls).toBe(2);
  });

  test("fast candidate #1 under hedgeDelayMs never calls candidate #2", async () => {
    const calls: string[] = [];
    const mockFetch: FetchLike = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push(url);
      return new Response(`<meta property="og:image" content="https://cdn.example/img.jpg">`, {
        status: 200,
        headers: { "content-type": "text/html" },
      });
    };

    const verifier = new ProxyVerifier({
      fetchImpl: mockFetch,
      hedgeDelayMs: 150,
      timeoutMs: 1000,
    });

    const picked = await verifier.pickWorkingProxy([
      "https://primary.example/post/1",
      "https://secondary.example/post/1",
    ]);

    expect(picked).toBe("https://primary.example/post/1");
    expect(calls).toEqual(["https://primary.example/post/1"]);
  });

  test("respects per-call timeoutMs override on pickWorkingProxy", async () => {
    const mockFetch: FetchLike = async (_input, init) =>
      new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(
            new Response(`<meta property="og:image" content="https://cdn.example/img.jpg">`, {
              status: 200,
              headers: { "content-type": "text/html" },
            })
          );
        }, 120);

        init?.signal?.addEventListener(
          "abort",
          () => {
            clearTimeout(timer);
            reject(new DOMException("Aborted", "AbortError"));
          },
          { once: true }
        );
      });

    const url = "https://facebed.com/share/p/1FHA5SPkBS/";
    const shortVerifier = new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 40 });
    expect(await shortVerifier.pickWorkingProxy([url])).toBeNull();

    const overrideVerifier = new ProxyVerifier({ fetchImpl: mockFetch, timeoutMs: 40 });
    expect(await overrideVerifier.pickWorkingProxy([url], 500)).toBe(url);
  });
});
