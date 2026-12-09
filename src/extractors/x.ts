import type { DetectedLink, ExtractedPost, FetchLike, MediaItem } from "../types";
import type { ProxyVerifier } from "../utils/proxy-verifier";
import type { YtDlpExtractor } from "../utils/ytdlp-fallback";

interface FxTwitterPhoto {
  url: string;
  width?: number;
  height?: number;
  altText?: string;
  type?: string;
}

interface FxTwitterVideoVariant {
  url?: string;
  bitrate?: number;
  content_type?: string;
  container?: string;
}

interface FxTwitterVideo {
  url: string;
  thumbnail_url?: string;
  width?: number;
  height?: number;
  duration?: number;
  type?: string;
  variants?: FxTwitterVideoVariant[];
  formats?: FxTwitterVideoVariant[];
}

type FxTwitterMediaItem = FxTwitterVideo & FxTwitterPhoto;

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
      all?: FxTwitterMediaItem[];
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

function isDirectMp4Url(url: string): boolean {
  return /\.mp4(?:$|\?)/i.test(url) && !/\.m3u8(?:$|\?)/i.test(url);
}

function pickBestMp4Url(vid: FxTwitterVideo): string | null {
  if (vid.url && isDirectMp4Url(vid.url)) {
    return vid.url;
  }

  const candidates = [...(vid.variants ?? []), ...(vid.formats ?? [])].filter(
    (v): v is FxTwitterVideoVariant & { url: string } =>
      Boolean(
        v.url &&
          (v.content_type === "video/mp4" || v.container === "mp4" || isDirectMp4Url(v.url))
      )
  );

  if (candidates.length > 0) {
    candidates.sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
    return candidates[0]?.url ?? null;
  }

  return vid.url || null;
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
    const seenUrls = new Set<string>();

    const videoSources: FxTwitterVideo[] =
      tweet.media?.videos && tweet.media.videos.length > 0
        ? tweet.media.videos
        : (tweet.media?.all ?? []).filter(
            (item) =>
              item.type === "video" || item.type === "gif" || item.type === "animated_gif"
          );

    for (const vid of videoSources) {
      const mp4Url = pickBestMp4Url(vid);
      if (!mp4Url || seenUrls.has(mp4Url)) continue;
      seenUrls.add(mp4Url);
      media.push({
        type: vid.type === "gif" || vid.type === "animated_gif" ? "gif" : "video",
        url: mp4Url,
        thumbnailUrl: vid.thumbnail_url,
        width: vid.width,
        height: vid.height,
        durationSec: vid.duration,
      });
    }

    const photoSources: FxTwitterPhoto[] =
      tweet.media?.photos && tweet.media.photos.length > 0
        ? tweet.media.photos
        : (tweet.media?.all ?? []).filter((item) => item.type === "photo");

    for (const photo of photoSources) {
      if (!photo.url || seenUrls.has(photo.url)) continue;
      seenUrls.add(photo.url);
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
