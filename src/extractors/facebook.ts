import type { DetectedLink, ExtractedPost, FetchLike } from "../types";
import type { CircuitBreaker } from "../utils/circuit-breaker";
import type { GalleryDlExtractor } from "../utils/gallerydl-fallback";
import type { ProxyVerifier } from "../utils/proxy-verifier";
import { resolveRedirectUrl } from "../utils/redirect";
import { detectLinks } from "../utils/url-router";
import type { YtDlpExtractor } from "../utils/ytdlp-fallback";

export interface FacebookExtractorDeps {
  fetchImpl?: FetchLike;
  timeoutMs: number;
  proxyVerifier: ProxyVerifier;
  ytdlp?: YtDlpExtractor;
  gallerydl?: GalleryDlExtractor;
  circuitBreaker: CircuitBreaker;
}

function buildFacebookProxyCandidates(canonicalUrl: string): string[] {
  try {
    const parsed = new URL(canonicalUrl);
    const pathWithQuery = `${parsed.pathname}${parsed.search}`;
    if (pathWithQuery && pathWithQuery !== "/") {
      return [
        `https://facebed.com${pathWithQuery}`,
        `https://fxfb.com${pathWithQuery}`,
        `https://fxfacebook.com${pathWithQuery}`,
      ];
    }
  } catch {
    // ignore malformed URL
  }
  return [];
}

export async function extractFacebookPost(
  link: DetectedLink,
  deps: FacebookExtractorDeps
): Promise<ExtractedPost | null> {
  const fetchImpl = deps.fetchImpl ?? fetch;

  const resolvedUrl = link.isShortLink
    ? await resolveRedirectUrl(link.cleanUrl, {
        fetchImpl,
        timeoutMs: deps.timeoutMs,
        allowedHostSuffix: ["facebook.com", "fb.com"],
        preserveQueryKeys: ["v", "fbid", "story_fbid", "id", "multi_permalinks"],
      })
    : link.cleanUrl;

  const reParsed = link.isShortLink ? detectLinks(resolvedUrl)[0] : undefined;
  const canonicalUrl =
    reParsed && reParsed.platform === "facebook" && !reParsed.isShortLink
      ? reParsed.cleanUrl
      : resolvedUrl;
  const effectiveKind = reParsed?.kind ?? link.kind;

  // 1. Fast Path: Verified embed proxy (<1s, no cookies required)
  const candidates = buildFacebookProxyCandidates(canonicalUrl);
  const workingProxy = await deps.proxyVerifier.pickWorkingProxy(candidates);
  if (workingProxy) {
    return {
      platform: "facebook",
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

  const isVideoLike =
    /\/(reel|reels|videos|watch)\b/i.test(canonicalUrl) ||
    /\/video\.php\b/i.test(canonicalUrl) ||
    /[?&]v=\d+/i.test(canonicalUrl) ||
    effectiveKind === "reel" ||
    effectiveKind === "video";

  let result: ExtractedPost | null = null;
  if (isVideoLike) {
    if (deps.ytdlp) {
      result = await deps.ytdlp.extract("facebook", canonicalUrl, link.spoiler);
    }
    if (!result && deps.gallerydl) {
      result = await deps.gallerydl.extract("facebook", canonicalUrl, link.spoiler);
    }
  } else {
    if (deps.gallerydl) {
      result = await deps.gallerydl.extract("facebook", canonicalUrl, link.spoiler);
    }
    if (!result && deps.ytdlp) {
      result = await deps.ytdlp.extract("facebook", canonicalUrl, link.spoiler);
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
