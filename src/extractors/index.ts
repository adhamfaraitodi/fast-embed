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

export interface ExtractorRouterDeps {
  fetchImpl?: FetchLike;
  fetchTimeoutMs: number;
  maxVideoSizeBytes: number;
  proxyVerifier: ProxyVerifier;
  ytdlp?: YtDlpExtractor;
  gallerydl?: GalleryDlExtractor;
  circuitBreaker?: CircuitBreaker;
}

const defaultCircuitBreaker = new CircuitBreaker();

export async function extractPost(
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
        timeoutMs: deps.fetchTimeoutMs,
        proxyVerifier: deps.proxyVerifier,
        ytdlp: deps.ytdlp,
        gallerydl: deps.gallerydl,
        circuitBreaker,
      });
  }
}
