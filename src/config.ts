import type { AppConfig } from "./types";

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function normalizePublicUrl(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;

  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed.replace(/^\/+/, "")}`;

  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function loadConfig(env: Record<string, string | undefined> = process.env): AppConfig {
  const publicUrl =
    normalizePublicUrl(env.PUBLIC_URL) ?? normalizePublicUrl(env.RAILWAY_PUBLIC_DOMAIN);
  const rawCookies = env.META_COOKIES_BASE64?.trim();
  const metaCookiesBase64 = rawCookies ? rawCookies : null;
  const maxVideoSizeMb = parsePositiveInt(env.MAX_VIDEO_SIZE_MB, 50);
  const guildSettingsPath = env.GUILD_SETTINGS_PATH?.trim() || "data/guild-settings.json";

  return {
    discordToken: env.DISCORD_TOKEN?.trim() ?? "",
    publicUrl,
    port: parsePositiveInt(env.PORT, 3000),
    cacheTtlMs: parsePositiveInt(env.CACHE_TTL_MS, 14_400_000),
    cacheMaxItems: parsePositiveInt(env.CACHE_MAX_ITEMS, 1000),
    maxVideoSizeBytes: maxVideoSizeMb * 1024 * 1024,
    fetchTimeoutMs: parsePositiveInt(env.FETCH_TIMEOUT_MS, 2500),
    proxyTimeoutMs: parsePositiveInt(env.PROXY_TIMEOUT_MS, 1800),
    ytdlpTimeoutMs: parsePositiveInt(env.YTDLP_TIMEOUT_MS, 20_000),
    ytdlpConcurrency: parsePositiveInt(env.YTDLP_CONCURRENCY, 2),
    metaCookiesBase64,
    circuitBreakerThreshold: parsePositiveInt(env.CIRCUIT_BREAKER_THRESHOLD, 5),
    circuitBreakerCooldownMs: parsePositiveInt(env.CIRCUIT_BREAKER_COOLDOWN_MS, 15 * 60 * 1000),
    guildSettingsPath,
  };
}
