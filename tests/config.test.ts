import { describe, expect, test } from "bun:test";
import { loadConfig } from "../src/config";

describe("loadConfig", () => {
  test("parses defaults and strips trailing slashes from PUBLIC_URL", () => {
    const cfg = loadConfig({
      DISCORD_TOKEN: "test-token",
      PUBLIC_URL: "https://fast-embed.up.railway.app///",
      PORT: "8080",
    });

    expect(cfg.discordToken).toBe("test-token");
    expect(cfg.publicUrl).toBe("https://fast-embed.up.railway.app");
    expect(cfg.port).toBe(8080);
    expect(cfg.cacheTtlMs).toBe(14_400_000);
    expect(cfg.cacheMaxItems).toBe(1000);
    expect(cfg.maxVideoSizeBytes).toBe(50 * 1024 * 1024);
    expect(cfg.fetchTimeoutMs).toBe(2500);
    expect(cfg.proxyTimeoutMs).toBe(1800);
    expect(cfg.ytdlpTimeoutMs).toBe(20_000);
    expect(cfg.ytdlpConcurrency).toBe(2);
  });

  test("allows empty PUBLIC_URL as null and ignores invalid numbers safely", () => {
    const cfg = loadConfig({
      DISCORD_TOKEN: "tok",
      PUBLIC_URL: "   ",
      PORT: "not-a-port",
      MAX_VIDEO_SIZE_MB: "-5",
    });

    expect(cfg.publicUrl).toBeNull();
    expect(cfg.port).toBe(3000);
    expect(cfg.maxVideoSizeBytes).toBe(50 * 1024 * 1024);
  });

  test("honors custom numeric overrides", () => {
    const cfg = loadConfig({
      DISCORD_TOKEN: "tok",
      CACHE_TTL_MS: "60000",
      CACHE_MAX_ITEMS: "50",
      MAX_VIDEO_SIZE_MB: "25",
      FETCH_TIMEOUT_MS: "1500",
      PROXY_TIMEOUT_MS: "1000",
      YTDLP_TIMEOUT_MS: "10000",
      YTDLP_CONCURRENCY: "1",
    });

    expect(cfg.cacheTtlMs).toBe(60_000);
    expect(cfg.cacheMaxItems).toBe(50);
    expect(cfg.maxVideoSizeBytes).toBe(25 * 1024 * 1024);
    expect(cfg.fetchTimeoutMs).toBe(1500);
    expect(cfg.proxyTimeoutMs).toBe(1000);
    expect(cfg.ytdlpTimeoutMs).toBe(10_000);
    expect(cfg.ytdlpConcurrency).toBe(1);
  });
});
