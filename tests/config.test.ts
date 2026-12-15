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
    expect(cfg.metaCookiesBase64).toBeNull();
    expect(cfg.circuitBreakerThreshold).toBe(5);
    expect(cfg.circuitBreakerCooldownMs).toBe(15 * 60 * 1000);
    expect(cfg.guildSettingsPath).toBe("data/guild-settings.json");
  });

  test("prepends https:// when PUBLIC_URL is set as a bare Railway domain without scheme", () => {
    const cfg = loadConfig({
      DISCORD_TOKEN: "tok",
      PUBLIC_URL: "fast-embed-production.up.railway.app/",
    });

    expect(cfg.publicUrl).toBe("https://fast-embed-production.up.railway.app");
  });

  test("falls back to RAILWAY_PUBLIC_DOMAIN with https:// when PUBLIC_URL is empty", () => {
    const cfg = loadConfig({
      DISCORD_TOKEN: "tok",
      PUBLIC_URL: "   ",
      RAILWAY_PUBLIC_DOMAIN: "fast-embed-production.up.railway.app",
    });

    expect(cfg.publicUrl).toBe("https://fast-embed-production.up.railway.app");
  });

  test("returns null for malformed PUBLIC_URL values", () => {
    const cfg = loadConfig({
      DISCORD_TOKEN: "tok",
      PUBLIC_URL: "http://[invalid-host",
    });

    expect(cfg.publicUrl).toBeNull();
  });

  test("allows empty PUBLIC_URL as null and ignores invalid numbers safely", () => {
    const cfg = loadConfig({
      DISCORD_TOKEN: "tok",
      PUBLIC_URL: "   ",
      PORT: "not-a-port",
      MAX_VIDEO_SIZE_MB: "-5",
      META_COOKIES_BASE64: "   ",
    });

    expect(cfg.publicUrl).toBeNull();
    expect(cfg.port).toBe(3000);
    expect(cfg.maxVideoSizeBytes).toBe(50 * 1024 * 1024);
    expect(cfg.metaCookiesBase64).toBeNull();
  });

  test("honors custom numeric and cookies overrides", () => {
    const cfg = loadConfig({
      DISCORD_TOKEN: "tok",
      CACHE_TTL_MS: "60000",
      CACHE_MAX_ITEMS: "50",
      MAX_VIDEO_SIZE_MB: "25",
      FETCH_TIMEOUT_MS: "1500",
      PROXY_TIMEOUT_MS: "1000",
      YTDLP_TIMEOUT_MS: "10000",
      YTDLP_CONCURRENCY: "1",
      META_COOKIES_BASE64: "YWJj",
      CIRCUIT_BREAKER_THRESHOLD: "3",
      CIRCUIT_BREAKER_COOLDOWN_MS: "30000",
      GUILD_SETTINGS_PATH: "  /data/custom-guilds.json  ",
    });

    expect(cfg.cacheTtlMs).toBe(60_000);
    expect(cfg.cacheMaxItems).toBe(50);
    expect(cfg.maxVideoSizeBytes).toBe(25 * 1024 * 1024);
    expect(cfg.fetchTimeoutMs).toBe(1500);
    expect(cfg.proxyTimeoutMs).toBe(1000);
    expect(cfg.ytdlpTimeoutMs).toBe(10_000);
    expect(cfg.ytdlpConcurrency).toBe(1);
    expect(cfg.metaCookiesBase64).toBe("YWJj");
    expect(cfg.circuitBreakerThreshold).toBe(3);
    expect(cfg.circuitBreakerCooldownMs).toBe(30_000);
    expect(cfg.guildSettingsPath).toBe("/data/custom-guilds.json");
  });
});
