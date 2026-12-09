import { createDiscordClient } from "./bot/client";
import { loadConfig } from "./config";
import { createOgServer } from "./server/og-server";
import { OgCache } from "./utils/cache";
import { ProxyVerifier } from "./utils/proxy-verifier";
import { YtDlpExtractor } from "./utils/ytdlp-fallback";

const config = loadConfig();

const cache = new OgCache({
  max: config.cacheMaxItems,
  ttlMs: config.cacheTtlMs,
});

const proxyVerifier = new ProxyVerifier({
  timeoutMs: config.proxyTimeoutMs,
});

const ytdlp = new YtDlpExtractor({
  concurrency: config.ytdlpConcurrency,
  timeoutMs: config.ytdlpTimeoutMs,
  maxVideoSizeBytes: config.maxVideoSizeBytes,
});

const server = createOgServer({
  port: config.port,
  cache,
});

console.log(`[og-server] Listening on http://0.0.0.0:${server.port} (PUBLIC_URL=${config.publicUrl ?? "unset"})`);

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
