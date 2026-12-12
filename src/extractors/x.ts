import type { DetectedLink, ExtractedPost, FetchLike, MediaItem } from "../types";
import { formatCompactCount } from "../utils/format";
import { withTimeoutSignal } from "../utils/http";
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
    likes?: number;
    retweets?: number;
    author?: {
      name?: string;
      screen_name?: string;
      avatar_url?: string;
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
  maxVideoSizeBytes?: number;
  proxyVerifier: ProxyVerifier;
  ytdlp?: YtDlpExtractor;
}

const DEFAULT_MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const SAFE_MEDIA_GALLERY_BYTES = 42 * 1024 * 1024;

function isDirectMp4Url(url: string): boolean {
  return /\.mp4(?:$|\?)/i.test(url) && !/\.m3u8(?:$|\?)/i.test(url);
}

interface PickedMp4Variant {
  url: string;
  estimatedBytes?: number;
  oversized: boolean;
}

function pickBestMp4Variant(vid: FxTwitterVideo, maxVideoSizeBytes: number): PickedMp4Variant | null {
  const seen = new Set<string>();
  const candidates: Array<{ url: string; bitrate: number }> = [];

  for (const v of [...(vid.variants ?? []), ...(vid.formats ?? [])]) {
    if (!v.url || seen.has(v.url)) continue;
    if (v.content_type === "video/mp4" || v.container === "mp4" || isDirectMp4Url(v.url)) {
      seen.add(v.url);
      candidates.push({ url: v.url, bitrate: v.bitrate ?? 0 });
    }
  }

  if (candidates.length === 0) {
    if (!vid.url) return null;
    return { url: vid.url, oversized: false };
  }

  candidates.sort((a, b) => b.bitrate - a.bitrate);

  const durationSec = vid.duration && Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
  if (durationSec > 0) {
    const safeCeiling = Math.min(maxVideoSizeBytes, SAFE_MEDIA_GALLERY_BYTES);
    for (const c of candidates) {
      if (c.bitrate <= 0) {
        return { url: c.url, oversized: false };
      }
      const estimatedBytes = Math.round((c.bitrate * durationSec) / 8);
      if (estimatedBytes <= safeCeiling) {
        return { url: c.url, estimatedBytes, oversized: false };
      }
    }

    const smallest = candidates[candidates.length - 1]!;
    const smallestBytes =
      smallest.bitrate > 0 ? Math.round((smallest.bitrate * durationSec) / 8) : undefined;
    return {
      url: smallest.url,
      estimatedBytes: smallestBytes,
      oversized: smallestBytes !== undefined && smallestBytes > maxVideoSizeBytes,
    };
  }

  return { url: candidates[0]!.url, oversized: false };
}

async function fetchJsonWithTimeout<T>(
  url: string,
  timeoutMs: number,
  fetchImpl: FetchLike
): Promise<T | null> {
  try {
    return await withTimeoutSignal(timeoutMs, async (signal) => {
      const res = await fetchImpl(url, {
        method: "GET",
        signal,
        headers: {
          "User-Agent": "fast-embed/0.1 (+https://github.com/fast-embed)",
          Accept: "application/json",
        },
      });
      if (!res.ok) return null;
      return (await res.json()) as T;
    });
  } catch {
    return null;
  }
}

export async function extractXPost(
  link: DetectedLink,
  deps: XExtractorDeps
): Promise<ExtractedPost | null> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const maxVideoSizeBytes = deps.maxVideoSizeBytes ?? DEFAULT_MAX_VIDEO_BYTES;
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
    let videoCount = 0;
    let oversizedVideoCount = 0;
    let photoCount = 0;

    const videoSources: FxTwitterVideo[] =
      tweet.media?.videos && tweet.media.videos.length > 0
        ? tweet.media.videos
        : (tweet.media?.all ?? []).filter(
            (item) =>
              item.type === "video" || item.type === "gif" || item.type === "animated_gif"
          );

    for (const vid of videoSources) {
      const picked = pickBestMp4Variant(vid, maxVideoSizeBytes);
      if (!picked || seenUrls.has(picked.url)) continue;
      seenUrls.add(picked.url);
      videoCount++;
      if (picked.oversized) {
        oversizedVideoCount++;
      }
      media.push({
        type: vid.type === "gif" || vid.type === "animated_gif" ? "gif" : "video",
        url: picked.url,
        thumbnailUrl: vid.thumbnail_url,
        width: vid.width,
        height: vid.height,
        durationSec: vid.duration,
        sizeBytes: picked.estimatedBytes,
        oversized: picked.oversized || undefined,
      });
    }

    const photoSources: FxTwitterPhoto[] =
      tweet.media?.photos && tweet.media.photos.length > 0
        ? tweet.media.photos
        : (tweet.media?.all ?? []).filter((item) => item.type === "photo");

    for (const photo of photoSources) {
      if (!photo.url || seenUrls.has(photo.url)) continue;
      seenUrls.add(photo.url);
      photoCount++;
      media.push({
        type: "image",
        url: photo.url,
        width: photo.width,
        height: photo.height,
        altText: photo.altText,
      });
    }

    const oversizedVideo = videoCount > 0 && oversizedVideoCount === videoCount && photoCount === 0;

    return {
      platform: "x",
      source: "api",
      originalUrl: link.cleanUrl,
      canonicalUrl: tweet.url ?? link.cleanUrl,
      authorName: tweet.author?.name,
      authorHandle: tweet.author?.screen_name ?? (user !== "i" ? user : undefined),
      authorAvatarUrl: tweet.author?.avatar_url,
      caption: tweet.text?.trim() || undefined,
      likesText: formatCompactCount(tweet.likes),
      repostsText: formatCompactCount(tweet.retweets),
      createdTimestamp: tweet.created_timestamp,
      media,
      oversizedVideo: oversizedVideo || undefined,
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
