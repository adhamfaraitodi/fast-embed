import PQueue from "p-queue";
import { createDiscordClient } from "./bot/client";
import { loadConfig } from "./config";
import { ExtractionCache } from "./extractors";
import { createOgServer } from "./server/og-server";
import { OgCache } from "./utils/cache";
import { CircuitBreaker } from "./utils/circuit-breaker";
import { writeCookiesFromBase64 } from "./utils/cookies";
import { GalleryDlExtractor } from "./utils/gallerydl-fallback";
import { GuildSettingsStore } from "./utils/guild-settings";
import { ProxyVerifier } from "./utils/proxy-verifier";
import { YtDlpExtractor } from "./utils/ytdlp-fallback";

const config = loadConfig();
const cookiesPath = await writeCookiesFromBase64(config.metaCookiesBase64);
if (cookiesPath) {
  console.log(`[cookies] Loaded Meta cookies into ${cookiesPath}`);
}

const cache = new OgCache({
  max: config.cacheMaxItems,
  ttlMs: config.cacheTtlMs,
});

const proxyVerifier = new ProxyVerifier({
  timeoutMs: config.proxyTimeoutMs,
});

const circuitBreaker = new CircuitBreaker({
  threshold: config.circuitBreakerThreshold,
  cooldownMs: config.circuitBreakerCooldownMs,
  onTrip: (key, failures, cooldownMs) => {
    console.warn(
      `[circuit-breaker] Tripped for "${key}" after ${failures} consecutive failures. Cooldown: ${Math.round(
        cooldownMs / 60_000
      )}m.`
    );
  },
});

const cliQueue = new PQueue({ concurrency: config.ytdlpConcurrency });
const extractionCache = new ExtractionCache({ max: 500, ttlMs: 5 * 60 * 1000 });
const guildSettings = await GuildSettingsStore.load(config.guildSettingsPath);

const ytdlp = new YtDlpExtractor({
  concurrency: config.ytdlpConcurrency,
  queue: cliQueue,
  timeoutMs: config.ytdlpTimeoutMs,
  maxVideoSizeBytes: config.maxVideoSizeBytes,
  cookiesPath,
});

const gallerydl = new GalleryDlExtractor({
  concurrency: config.ytdlpConcurrency,
  queue: cliQueue,
  timeoutMs: config.ytdlpTimeoutMs,
  cookiesPath,
});

const server = createOgServer({
  port: config.port,
  cache,
});

console.log(
  `[og-server] Listening on http://0.0.0.0:${server.port} (PUBLIC_URL=${config.publicUrl ?? "unset"})`
);

if (!config.discordToken) {
  console.warn("[bot] DISCORD_TOKEN is not set. OG server is running in standalone mode.");
} else {
  const client = createDiscordClient({
    cache,
    publicUrl: config.publicUrl,
    fetchTimeoutMs: config.fetchTimeoutMs,
    maxVideoSizeBytes: config.maxVideoSizeBytes,
    proxyVerifier,
    ytdlp,
    gallerydl,
    circuitBreaker,
    extractionCache,
    guildSettings,
  });

  client.login(config.discordToken).catch((err) => {
    console.error("[bot] Failed to login:", err);
    process.exit(1);
  });

  const shutdown = async () => {
    console.log("[app] Shutting down...");
    server.stop(true);
    await client.destroy();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}
