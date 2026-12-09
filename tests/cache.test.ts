import { describe, expect, test } from "bun:test";
import { OgCache } from "../src/utils/cache";
import type { OgCacheEntry } from "../src/types";

const sampleEntry: OgCacheEntry = {
  platform: "x",
  title: "Alice (@alice)",
  description: "Hello world",
  originalUrl: "https://x.com/alice/status/123",
  videoUrl: "https://video.twimg.com/ext_tw_video/123/pu/vid/sample.mp4",
  videoType: "video/mp4",
  imageUrl: "https://pbs.twimg.com/media/thumb.jpg",
  width: 1280,
  height: 720,
  siteName: "X (fast-embed)",
  themeColor: "#1DA1F2",
};

describe("OgCache", () => {
  test("stores and retrieves entries by generated short ID", () => {
    const cache = new OgCache({ max: 10, ttlMs: 60_000 });
    const id = cache.set(sampleEntry);

    expect(id).toMatch(/^[A-Za-z0-9]{8,12}$/);
    expect(cache.get(id)).toEqual(sampleEntry);
    expect(cache.size).toBe(1);
  });

  test("returns undefined for unknown IDs and respects TTL expiry", async () => {
    const cache = new OgCache({ max: 10, ttlMs: 30 });
    const id = cache.set(sampleEntry);
    expect(cache.get("nonexistent")).toBeUndefined();

    await Bun.sleep(50);
    expect(cache.get(id)).toBeUndefined();
  });

  test("evicts oldest entry when max capacity is exceeded", () => {
    const cache = new OgCache({ max: 2, ttlMs: 60_000 });
    const id1 = cache.set({ ...sampleEntry, title: "one" });
    const id2 = cache.set({ ...sampleEntry, title: "two" });
    const id3 = cache.set({ ...sampleEntry, title: "three" });

    expect(cache.get(id1)).toBeUndefined();
    expect(cache.get(id2)?.title).toBe("two");
    expect(cache.get(id3)?.title).toBe("three");
  });
});
