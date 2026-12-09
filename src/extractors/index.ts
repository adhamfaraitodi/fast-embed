import type { DetectedLink, ExtractedPost, FetchLike } from "../types";
import type { ProxyVerifier } from "../utils/proxy-verifier";
import type { YtDlpExtractor } from "../utils/ytdlp-fallback";
import { extractTikTokPost } from "./tiktok";
import { extractXPost } from "./x";

export interface ExtractorRouterDeps {
  fetchImpl?: FetchLike;
  fetchTimeoutMs: number;
  maxVideoSizeBytes: number;
  proxyVerifier: ProxyVerifier;
  ytdlp?: YtDlpExtractor;
}

export async function extractPost(
  link: DetectedLink,
  deps: ExtractorRouterDeps
): Promise<ExtractedPost | null> {
  switch (link.platform) {
    case "x":
      return extractXPost(link, {
        fetchImpl: deps.fetchImpl,
        timeoutMs: deps.fetchTimeoutMs,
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
  }
}
