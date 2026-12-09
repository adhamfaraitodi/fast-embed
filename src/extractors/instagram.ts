import type { DetectedLink, ExtractedPost, FetchLike } from "../types";
import type { CircuitBreaker } from "../utils/circuit-breaker";
import type { GalleryDlExtractor } from "../utils/gallerydl-fallback";
import type { ProxyVerifier } from "../utils/proxy-verifier";
import { resolveRedirectUrl } from "../utils/redirect";
import type { YtDlpExtractor } from "../utils/ytdlp-fallback";

export interface InstagramExtractorDeps {
  fetchImpl?: FetchLike;
  timeoutMs: number;
  proxyVerifier: ProxyVerifier;
  ytdlp?: YtDlpExtractor;
  gallerydl?: GalleryDlExtractor;
  circuitBreaker: CircuitBreaker;
}

function buildInstagramProxyCandidates(canonicalUrl: string): string[] {
  try {
    const parsed = new URL(canonicalUrl);
    if (parsed.pathname && parsed.pathname !== "/") {
      return [
        `https://kkinstagram.com${parsed.pathname}`,
        `https://vxinstagram.com${parsed.pathname}`,
        `https://ddinstagram.com${parsed.pathname}`,
      ];
    }
  } catch {
    // ignore malformed URL
  }
  return [];
}

export async function extractInstagramPost(
  link: DetectedLink,
  deps: InstagramExtractorDeps
): Promise<ExtractedPost | null> {
  const fetchImpl = deps.fetchImpl ?? fetch;

  const canonicalUrl = link.isShortLink
    ? await resolveRedirectUrl(link.cleanUrl, {
        fetchImpl,
        timeoutMs: deps.timeoutMs,
        allowedHostSuffix: "instagram.com",
      })
    : link.cleanUrl;

  // 1. Fast Path: Verified embed proxy (<1s, no cookies required)
  const candidates = buildInstagramProxyCandidates(canonicalUrl);
  const workingProxy = await deps.proxyVerifier.pickWorkingProxy(candidates);
  if (workingProxy) {
    return {
      platform: "instagram",
      source: "proxy",
      originalUrl: link.cleanUrl,
      canonicalUrl,
      media: [],
      proxyUrl: workingProxy,
      spoiler: link.spoiler,
    };
  }

  // 2. Safety Net: Metadata-only CLI extractors guarded by Circuit Breaker
  if (deps.circuitBreaker.isOpen("meta")) {
    return null;
  }

  const isReelOrVideo = /\/(reel|reels|tv)\//i.test(canonicalUrl) || link.kind === "reel";
  let result: ExtractedPost | null = null;

  if (isReelOrVideo) {
    if (deps.ytdlp) {
      result = await deps.ytdlp.extract("instagram", canonicalUrl, link.spoiler);
    }
    if (!result && deps.gallerydl) {
      result = await deps.gallerydl.extract("instagram", canonicalUrl, link.spoiler);
    }
  } else {
    if (deps.gallerydl) {
      result = await deps.gallerydl.extract("instagram", canonicalUrl, link.spoiler);
    }
    if (!result && deps.ytdlp) {
      result = await deps.ytdlp.extract("instagram", canonicalUrl, link.spoiler);
    }
  }

  if (result) {
    deps.circuitBreaker.recordSuccess("meta");
    return result;
  }

  if (deps.ytdlp || deps.gallerydl) {
    deps.circuitBreaker.recordFailure("meta");
  }

  return null;
}
