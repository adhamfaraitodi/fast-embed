import type { DetectedLink, ExtractedPost, FetchLike, MediaItem } from "../types";
import type { ProxyVerifier } from "../utils/proxy-verifier";
import type { YtDlpExtractor } from "../utils/ytdlp-fallback";

interface FxTwitterPhoto {
  url: string;
  width?: number;
  height?: number;
  altText?: string;
}

interface FxTwitterVideo {
  url: string;
  thumbnail_url?: string;
  width?: number;
  height?: number;
  duration?: number;
  type?: string;
}

interface FxTwitterResponse {
  code?: number;
  tweet?: {
    url?: string;
    text?: string;
    created_timestamp?: number;
    author?: {
      name?: string;
      screen_name?: string;
    };
    media?: {
      photos?: FxTwitterPhoto[];
      videos?: FxTwitterVideo[];
    };
  };
}

export interface XExtractorDeps {
  fetchImpl?: FetchLike;
  timeoutMs: number;
  proxyVerifier: ProxyVerifier;
  ytdlp?: YtDlpExtractor;
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs: number,
  fetchImpl: FetchLike
): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetchImpl(url, {
      method: "GET",
      signal: controller.signal,
      headers: {
        "User-Agent": "fast-embed/0.1 (+https://github.com/fast-embed)",
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function extractXPost(
  link: DetectedLink,
  deps: XExtractorDeps
): Promise<ExtractedPost | null> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const user = link.username ?? "i";
  const postId = link.postId;

  if (!postId) return null;

  // 1. Fast Path: FxTwitter metadata JSON API
  const apiUrl = `https://api.fxtwitter.com/${user}/status/${postId}`;
  const data = await fetchJsonWithTimeout<FxTwitterResponse>(apiUrl, deps.timeoutMs, fetchImpl);
  const tweet = data?.tweet;

  if (tweet) {
    const media: MediaItem[] = [];

    for (const vid of tweet.media?.videos ?? []) {
      if (!vid.url) continue;
      media.push({
        type: vid.type === "gif" ? "gif" : "video",
        url: vid.url,
        thumbnailUrl: vid.thumbnail_url,
        width: vid.width,
        height: vid.height,
        durationSec: vid.duration,
      });
    }

    for (const photo of tweet.media?.photos ?? []) {
      if (!photo.url) continue;
      media.push({
        type: "image",
        url: photo.url,
        width: photo.width,
        height: photo.height,
        altText: photo.altText,
      });
    }

    return {
      platform: "x",
      source: "api",
      originalUrl: link.cleanUrl,
      canonicalUrl: tweet.url ?? link.cleanUrl,
      authorName: tweet.author?.name,
      authorHandle: tweet.author?.screen_name ?? (user !== "i" ? user : undefined),
      caption: tweet.text?.trim() || undefined,
      createdTimestamp: tweet.created_timestamp,
      media,
      spoiler: link.spoiler,
    };
  }

  // 2. Fallback Path: Verified public embed proxies
  const proxyCandidates = [
    `https://fixupx.com/${user}/status/${postId}`,
    `https://vxtwitter.com/${user}/status/${postId}`,
  ];
  const workingProxy = await deps.proxyVerifier.pickWorkingProxy(proxyCandidates);
  if (workingProxy) {
    return {
      platform: "x",
      source: "proxy",
      originalUrl: link.cleanUrl,
      canonicalUrl: link.cleanUrl,
      media: [],
      proxyUrl: workingProxy,
      spoiler: link.spoiler,
    };
  }

  // 3. Safety Net: Metadata-only yt-dlp fallback
  if (deps.ytdlp) {
    return deps.ytdlp.extract("x", link.cleanUrl, link.spoiler);
  }

  return null;
}
