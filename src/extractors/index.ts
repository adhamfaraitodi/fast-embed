import { LRUCache } from "lru-cache";
import type { DetectedLink, ExtractedPost, FetchLike } from "../types";
import { CircuitBreaker } from "../utils/circuit-breaker";
import type { GalleryDlExtractor } from "../utils/gallerydl-fallback";
import type { ProxyVerifier } from "../utils/proxy-verifier";
import type { YtDlpExtractor } from "../utils/ytdlp-fallback";
import { extractFacebookPost } from "./facebook";
import { extractInstagramPost } from "./instagram";
import { extractTikTokPost } from "./tiktok";
import { extractXPost } from "./x";
import { extractYouTubeCommunityPost } from "./youtube";

export interface ExtractionCacheOptions {
  max?: number;
  ttlMs?: number;
}

export class ExtractionCache {
  private readonly store: LRUCache<string, ExtractedPost>;
  private readonly inFlight = new Map<string, Promise<ExtractedPost | null>>();

  constructor(options: ExtractionCacheOptions = {}) {
    this.store = new LRUCache<string, ExtractedPost>({
      max: options.max ?? 500,
      ttl: options.ttlMs ?? 5 * 60 * 1000,
    });
  }

  async getOrExtract(
    key: string,
    spoiler: boolean,
    loader: () => Promise<ExtractedPost | null>
  ): Promise<ExtractedPost | null> {
    const cached = this.store.get(key);
    if (cached) {
      return { ...cached, spoiler };
    }

    let pending = this.inFlight.get(key);
    if (!pending) {
      pending = loader()
        .then((result) => {
          if (result) {
            this.store.set(key, { ...result, spoiler: false });
          }
          return result;
        })
        .finally(() => {
          this.inFlight.delete(key);
        });
      this.inFlight.set(key, pending);
    }

    const result = await pending;
    return result ? { ...result, spoiler } : null;
  }
}

export interface ExtractorRouterDeps {
  fetchImpl?: FetchLike;
  fetchTimeoutMs: number;
  maxVideoSizeBytes: number;
  proxyVerifier: ProxyVerifier;
  ytdlp?: YtDlpExtractor;
  gallerydl?: GalleryDlExtractor;
  circuitBreaker?: CircuitBreaker;
  extractionCache?: ExtractionCache;
}

const defaultCircuitBreaker = new CircuitBreaker();

async function extractPostUncached(
  link: DetectedLink,
  deps: ExtractorRouterDeps
): Promise<ExtractedPost | null> {
  const circuitBreaker = deps.circuitBreaker ?? defaultCircuitBreaker;

  switch (link.platform) {
    case "x":
      return extractXPost(link, {
        fetchImpl: deps.fetchImpl,
        timeoutMs: deps.fetchTimeoutMs,
        maxVideoSizeBytes: deps.maxVideoSizeBytes,
        proxyVerifier: deps.proxyVerifier,
        ytdlp: deps.ytdlp,
      });
    case "tiktok":
      return extractTikTokPost(link, {
        fetchImpl: deps.fetchImpl,
        timeoutMs: deps.fetchTimeoutMs,
        maxVideoSizeBytes: deps.maxVideoSizeBytes,
        proxyVerifier: deps.proxyVerifier,
        ytdlp: deps.ytdlp,
      });
    case "youtube":
      return extractYouTubeCommunityPost(link, {
        fetchImpl: deps.fetchImpl,
        timeoutMs: deps.fetchTimeoutMs,
      });
    case "instagram":
      return extractInstagramPost(link, {
        fetchImpl: deps.fetchImpl,
        timeoutMs: Math.max(deps.fetchTimeoutMs, 4000),
        proxyVerifier: deps.proxyVerifier,
        ytdlp: deps.ytdlp,
        gallerydl: deps.gallerydl,
        circuitBreaker,
      });
    case "facebook":
      return extractFacebookPost(link, {
        fetchImpl: deps.fetchImpl,
        timeoutMs: Math.max(deps.fetchTimeoutMs, 4000),
        maxVideoSizeBytes: deps.maxVideoSizeBytes,
        proxyVerifier: deps.proxyVerifier,
        ytdlp: deps.ytdlp,
        gallerydl: deps.gallerydl,
        circuitBreaker,
      });
  }
}

export async function extractPost(
  link: DetectedLink,
  deps: ExtractorRouterDeps
): Promise<ExtractedPost | null> {
  if (deps.extractionCache) {
    return deps.extractionCache.getOrExtract(link.cleanUrl, link.spoiler, () =>
      extractPostUncached(link, deps)
    );
  }
  return extractPostUncached(link, deps);
}
