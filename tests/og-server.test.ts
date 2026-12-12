import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { createOgServer } from "../src/server/og-server";
import { OgCache } from "../src/utils/cache";

describe("OG Bridge Server", () => {
  let server: ReturnType<typeof createOgServer> | null = null;

  afterEach(() => {
    if (server) {
      server.stop(true);
      server = null;
    }
  });

  test("responds 200 OK JSON on GET /health with cache count", async () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    server = createOgServer({ port: 0, cache });

    const res = await fetch(`http://127.0.0.1:${server.port}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; cachedItems: number };
    expect(body.status).toBe("ok");
    expect(body.cachedItems).toBe(0);
  });

  test("serves OpenGraph HTML for cached ID on GET /v/:id", async () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const id = cache.set({
      platform: "x",
      title: "Demo Author",
      description: "Fast embed video",
      originalUrl: "https://x.com/demo/status/99",
      videoUrl: "https://video.twimg.com/sample.mp4",
      videoType: "video/mp4",
      imageUrl: "https://pbs.twimg.com/thumb.jpg",
      width: 1280,
      height: 720,
      siteName: "X",
      themeColor: "#1DA1F2",
    });

    server = createOgServer({ port: 0, cache });
    const res = await fetch(`http://127.0.0.1:${server.port}/v/${id}`);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    const html = await res.text();
    expect(html).toContain(`property="og:video" content="https://video.twimg.com/sample.mp4"`);
    expect(html).toContain(`property="og:title" content="Demo Author"`);
  });

  test("returns 410 Gone for expired or unknown /v/:id and 404 for unknown routes", async () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    server = createOgServer({ port: 0, cache });

    const goneRes = await fetch(`http://127.0.0.1:${server.port}/v/missingId1`);
    expect(goneRes.status).toBe(410);

    const notFoundRes = await fetch(`http://127.0.0.1:${server.port}/unknown`);
    expect(notFoundRes.status).toBe(404);
  });

  test("HEAD /v/:id returns 200 with empty body and text/html without calling getHtml", async () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const id = cache.set({
      platform: "x",
      title: "Head Test",
      description: "Fast embed video",
      originalUrl: "https://x.com/demo/status/100",
      videoUrl: "https://video.twimg.com/sample.mp4",
      videoType: "video/mp4",
      imageUrl: "https://pbs.twimg.com/thumb.jpg",
      width: 1280,
      height: 720,
      siteName: "X",
      themeColor: "#1DA1F2",
    });

    const getHtmlSpy = spyOn(cache, "getHtml");
    server = createOgServer({ port: 0, cache });

    const res = await fetch(`http://127.0.0.1:${server.port}/v/${id}`, { method: "HEAD" });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toBe("");
    expect(getHtmlSpy).not.toHaveBeenCalled();
  });

  test("HEAD /v/:id returns 410 Gone for expired entry", async () => {
    const cache = new OgCache({ max: 10, ttlMs: 30 });
    const id = cache.set({
      platform: "x",
      title: "Expiring Entry",
      description: "Soon gone",
      originalUrl: "https://x.com/demo/status/101",
      siteName: "X",
      themeColor: "#1DA1F2",
    });

    server = createOgServer({ port: 0, cache });
    await Bun.sleep(50);

    const res = await fetch(`http://127.0.0.1:${server.port}/v/${id}`, { method: "HEAD" });
    expect(res.status).toBe(410);
  });
});
