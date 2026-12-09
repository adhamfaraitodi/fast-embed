import { describe, expect, test } from "bun:test";
import { buildReplyPayload } from "../src/bot/formatter";
import { handleMessageCreate, type MinimalMessage } from "../src/bot/handler";
import { parseYtInitialData } from "../src/extractors/youtube";
import { createOgServer } from "../src/server/og-server";
import type { ExtractedPost, FetchLike, OgCacheEntry } from "../src/types";
import { OgCache } from "../src/utils/cache";
import { renderOgHtml } from "../src/utils/html";
import { ProxyVerifier } from "../src/utils/proxy-verifier";
import { detectLinks } from "../src/utils/url-router";

interface BenchResult {
  name: string;
  iterations: number;
  totalMs: number;
  avgUs: number;
  p95Us: number;
  opsPerSec: number;
}

function measureSync(name: string, iterations: number, fn: (i: number) => void): BenchResult {
  const warmup = Math.min(200, Math.max(20, Math.floor(iterations * 0.1)));
  for (let i = 0; i < warmup; i++) fn(i);

  const samplesUs = new Float64Array(iterations);
  const totalStart = Bun.nanoseconds();
  for (let i = 0; i < iterations; i++) {
    const t0 = Bun.nanoseconds();
    fn(i);
    samplesUs[i] = (Bun.nanoseconds() - t0) / 1_000;
  }
  const totalMs = (Bun.nanoseconds() - totalStart) / 1_000_000;
  const sorted = Float64Array.from(samplesUs).sort();
  const p95Us = sorted[Math.floor(iterations * 0.95)] ?? 0;
  const avgUs = (totalMs * 1_000) / iterations;
  const opsPerSec = Math.round((iterations / totalMs) * 1_000);

  return { name, iterations, totalMs, avgUs, p95Us, opsPerSec };
}

async function measureAsync(
  name: string,
  iterations: number,
  fn: (i: number) => Promise<void>
): Promise<BenchResult> {
  const warmup = Math.min(50, Math.max(10, Math.floor(iterations * 0.1)));
  for (let i = 0; i < warmup; i++) await fn(i);

  const samplesUs = new Float64Array(iterations);
  const totalStart = Bun.nanoseconds();
  for (let i = 0; i < iterations; i++) {
    const t0 = Bun.nanoseconds();
    await fn(i);
    samplesUs[i] = (Bun.nanoseconds() - t0) / 1_000;
  }
  const totalMs = (Bun.nanoseconds() - totalStart) / 1_000_000;
  const sorted = Float64Array.from(samplesUs).sort();
  const p95Us = sorted[Math.floor(iterations * 0.95)] ?? 0;
  const avgUs = (totalMs * 1_000) / iterations;
  const opsPerSec = Math.round((iterations / totalMs) * 1_000);

  return { name, iterations, totalMs, avgUs, p95Us, opsPerSec };
}

describe("Static Performance Benchmark (Zero-Network Hot Paths)", () => {
  const sampleMessage = [
    "cek ini bro https://x.com/BuildByAman/status/2130453337824989443?s=20&t=abc",
    "||https://vt.tiktok.com/ZSj99999/||",
    "https://www.youtube.com/channel/UC123/community?lb=UgkxBenchmark99",
    "https://www.instagram.com/reel/C9Bench123/?igsh=MzRlODBiNWFlZA==",
    "https://www.facebook.com/share/r/1BenchFB/?mibextid=WC7FNe",
    "<https://x.com/ignored/status/111>",
  ].join(" ");

  const sampleOgEntry: OgCacheEntry = {
    platform: "x",
    title: "Aman (@BuildByAman)",
    description: "Static benchmark video/gif payload & escaping <test>",
    originalUrl: "https://x.com/BuildByAman/status/2130453337824989443",
    videoUrl:
      "https://video.twimg.com/amplify_video/2130453097982144513/vid/avc1/720x1114/tNm4t6oGd6GAqu5L.mp4?tag=29",
    videoType: "video/mp4",
    imageUrl:
      "https://pbs.twimg.com/amplify_video_thumb/2130453097982144513/img/kIqK4EXwg13YRAvz.jpg",
    width: 720,
    height: 1114,
    siteName: "X (fast-embed)",
    themeColor: "#1DA1F2",
  };

  const sampleVideoPost: ExtractedPost = {
    platform: "x",
    source: "api",
    originalUrl: "https://x.com/BuildByAman/status/2130453337824989443",
    canonicalUrl: "https://x.com/BuildByAman/status/2130453337824989443",
    authorName: "Aman",
    authorHandle: "BuildByAman",
    caption: "Fast zero-storage video embed",
    createdTimestamp: 1796774632,
    media: [
      {
        type: "video",
        url: sampleOgEntry.videoUrl!,
        thumbnailUrl: sampleOgEntry.imageUrl,
        width: 720,
        height: 1114,
      },
    ],
    spoiler: false,
  };

  const sampleGalleryPost: ExtractedPost = {
    platform: "x",
    source: "api",
    originalUrl: "https://x.com/alice/status/189900112233",
    canonicalUrl: "https://x.com/alice/status/189900112233",
    authorName: "Alice",
    authorHandle: "alice",
    caption: "4-photo Components V2 MediaGallery benchmark",
    createdTimestamp: 1796774632,
    media: [
      { type: "image", url: "https://pbs.twimg.com/media/1.jpg", altText: "Slide 1" },
      { type: "image", url: "https://pbs.twimg.com/media/2.jpg", altText: "Slide 2" },
      { type: "image", url: "https://pbs.twimg.com/media/3.jpg" },
      { type: "image", url: "https://pbs.twimg.com/media/4.jpg" },
    ],
    spoiler: false,
  };

  const sampleYtHtml = `<!DOCTYPE html><html><head></head><body>${"<div class='pad'>youtube</div>".repeat(
    120
  )}<script nonce="bench">var ytInitialData = ${JSON.stringify({
    contents: {
      twoColumnBrowseResultsRenderer: {
        tabs: [
          {
            tabRenderer: {
              content: {
                backstagePostRenderer: {
                  authorText: { simpleText: "Bench Channel" },
                  authorThumbnail: { thumbnails: [{ url: "https://yt3.ggpht.com/a.jpg" }] },
                  contentText: { runs: [{ text: "Static YouTube Community HTML fixture" }] },
                  voteCount: { simpleText: "4.2K" },
                  publishedTimeText: { simpleText: "2 hours ago" },
                  backstageAttachment: {
                    backstageImageRenderer: {
                      image: { thumbnails: [{ url: "https://yt3.ggpht.com/img.jpg" }] },
                    },
                  },
                },
              },
            },
          },
        ],
      },
    },
  })};</script></body></html>`;

  test("benchmarks core static hot paths and enforces sub-millisecond overhead budgets", async () => {
    const results: BenchResult[] = [];

    // 1. URL Router (5 platforms + tracking clean + spoiler + <ignored>)
    results.push(
      measureSync("URL Router: detectLinks (5 URLs + tracking cleanup)", 5_000, () => {
        const detected = detectLinks(sampleMessage);
        if (detected.length !== 5) throw new Error("unexpected link count");
      })
    );

    // 2. Ephemeral LRU Cache (set + get)
    const benchCache = new OgCache({ max: 1_000, ttlMs: 14_400_000 });
    results.push(
      measureSync("LRU Cache: OgCache.set + OgCache.get (1000 cap)", 10_000, () => {
        const id = benchCache.set(sampleOgEntry);
        const hit = benchCache.get(id);
        if (!hit) throw new Error("unexpected cache miss");
      })
    );

    // 3. OpenGraph + Twitter Player HTML Renderer
    let renderedBytes = 0;
    results.push(
      measureSync("OG Renderer: renderOgHtml (video + player tags)", 10_000, () => {
        const html = renderOgHtml(sampleOgEntry);
        renderedBytes = Buffer.byteLength(html, "utf8");
      })
    );

    // 4. YouTube ytInitialData Balanced-Brace Parser
    results.push(
      measureSync("YouTube Parser: parseYtInitialData (~5 KB HTML)", 5_000, () => {
        const parsed = parseYtInitialData(sampleYtHtml);
        if (!parsed) throw new Error("failed to parse ytInitialData");
      })
    );

    // 5. Formatter: Video OG Bridge Payload
    const fmtCache = new OgCache({ max: 1_000, ttlMs: 14_400_000 });
    results.push(
      measureSync("Formatter: buildReplyPayload (Video/GIF OG Bridge)", 5_000, () => {
        const payload = buildReplyPayload(sampleVideoPost, {
          cache: fmtCache,
          publicUrl: "https://fast-embed-production.up.railway.app",
        });
        if (!payload.content) throw new Error("missing content");
      })
    );

    // 6. Formatter: Components V2 Multi-Image Gallery Payload
    results.push(
      measureSync("Formatter: buildReplyPayload (Components V2 4x Photo)", 5_000, () => {
        const payload = buildReplyPayload(sampleGalleryPost, {
          cache: fmtCache,
          publicUrl: "https://fast-embed-production.up.railway.app",
        });
        if (!payload.components?.length) throw new Error("missing components");
      })
    );

    // 7. End-to-End Message Handler Pipeline (Static Mocked API, 0 Network I/O)
    const staticPayloadJson = JSON.stringify({
      code: 200,
      tweet: {
        url: "https://x.com/BuildByAman/status/2130453337824989443",
        text: "Static E2E benchmark",
        created_timestamp: 1796774632,
        author: { name: "Aman", screen_name: "BuildByAman" },
        media: {
          videos: [
            {
              url: sampleOgEntry.videoUrl,
              thumbnail_url: sampleOgEntry.imageUrl,
              width: 720,
              height: 1114,
              type: "video",
            },
          ],
        },
      },
    });
    const staticFetch: FetchLike = async () =>
      new Response(staticPayloadJson, {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    const e2eCache = new OgCache({ max: 1_000, ttlMs: 14_400_000 });
    const e2eVerifier = new ProxyVerifier({ fetchImpl: staticFetch, timeoutMs: 500 });
    const dummyMessage: MinimalMessage = {
      author: { bot: false },
      content: "watch https://x.com/BuildByAman/status/2130453337824989443?s=20",
      reply: async () => undefined,
      suppressEmbeds: async () => undefined,
    };

    results.push(
      await measureAsync("E2E Pipeline: handleMessageCreate (static X video)", 1_000, async () => {
        await handleMessageCreate(dummyMessage, {
          cache: e2eCache,
          publicUrl: "https://fast-embed-production.up.railway.app",
          fetchImpl: staticFetch,
          fetchTimeoutMs: 1_000,
          maxVideoSizeBytes: 50 * 1024 * 1024,
          proxyVerifier: e2eVerifier,
        });
      })
    );

    // 8. Bun.serve Loopback HTTP GET /v/:id
    const serverCache = new OgCache({ max: 100, ttlMs: 14_400_000 });
    const cachedId = serverCache.set(sampleOgEntry);
    const server = createOgServer({ port: 0, cache: serverCache });
    try {
      const targetUrl = `http://127.0.0.1:${server.port}/v/${cachedId}`;
      results.push(
        await measureAsync("OG HTTP Server: Bun.serve GET /v/:id (loopback)", 400, async () => {
          const res = await fetch(targetUrl);
          await res.arrayBuffer();
          if (res.status !== 200) throw new Error(`unexpected status ${res.status}`);
        })
      );
    } finally {
      server.stop(true);
    }

    // Print concise static benchmark report
    console.log(
      `\n[Static Benchmark] OG HTML Payload = ${renderedBytes} bytes (${(
        renderedBytes / 1024
      ).toFixed(2)} KB)`
    );
    for (const r of results) {
      console.log(
        `  • ${r.name.padEnd(54)} | avg ${r.avgUs.toFixed(2).padStart(7)} µs | p95 ${r.p95Us
          .toFixed(2)
          .padStart(7)} µs | ${r.opsPerSec.toLocaleString("en-US").padStart(9)} ops/s`
      );
    }

    // Assertions: ensure zero-storage HTML stays tiny (< 2.5 KB) & hot paths stay fast
    expect(renderedBytes).toBeLessThan(2_560);
    for (const r of results.slice(0, 6)) {
      // CPU-only hot paths must average well under 1,000 µs (1 ms) even on slow CI runners
      expect(r.avgUs).toBeLessThan(1_000);
    }
    // Async E2E + HTTP loopback must average well under 15,000 µs (15 ms)
    expect(results[6]!.avgUs).toBeLessThan(15_000);
    expect(results[7]!.avgUs).toBeLessThan(15_000);
  });
});
