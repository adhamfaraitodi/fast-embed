import type { DetectedLink, ExtractedPost, FetchLike, MediaItem } from "../types";
import type { ProxyVerifier } from "../utils/proxy-verifier";
import type { YtDlpExtractor } from "../utils/ytdlp-fallback";

interface TikWmResponse {
  code?: number;
  data?: {
    title?: string;
    play?: string;
    cover?: string;
    origin_cover?: string;
    duration?: number;
    size?: number;
    create_time?: number;
    images?: string[];
    author?: {
      nickname?: string;
      unique_id?: string;
    };
  };
}

export interface TikTokExtractorDeps {
  fetchImpl?: FetchLike;
  timeoutMs: number;
  maxVideoSizeBytes: number;
  proxyVerifier: ProxyVerifier;
  ytdlp?: YtDlpExtractor;
}

export async function resolveTikTokRedirect(
  shortUrl: string,
  options: { fetchImpl?: FetchLike; timeoutMs: number }
): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);

  try {
    const res = await fetchImpl(shortUrl, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      },
    });
    // Cancel body immediately — we only need the final redirected URL
    await res.body?.cancel().catch(() => undefined);

    if (res.url) {
      const parsed = new URL(res.url);
      if (parsed.hostname.toLowerCase().includes("tiktok.com")) {
        parsed.search = "";
        parsed.hash = "";
        return parsed.toString();
      }
    }
    return shortUrl;
  } catch {
    return shortUrl;
  } finally {
    clearTimeout(timer);
  }
}

function buildTikTokProxyCandidates(canonicalUrl: string): string[] {
  try {
    const parsed = new URL(canonicalUrl);
    const path = parsed.pathname;
    if (path && path !== "/") {
      return [
        `https://tnktok.com${path}`,
        `https://tfxktok.com${path}`,
        `https://vxtiktok.com${path}`,
      ];
    }
  } catch {
    // fall through
  }
  return [];
}

async function fetchTikWm(
  canonicalUrl: string,
  timeoutMs: number,
  fetchImpl: FetchLike
): Promise<TikWmResponse | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(canonicalUrl)}`;
    const res = await fetchImpl(apiUrl, {
      method: "GET",
      signal: controller.signal,
      headers: {
        "User-Agent": "fast-embed/0.1",
        Accept: "application/json",
      },
    });
    if (!res.ok) return null;
    const json = (await res.json()) as TikWmResponse;
    return json.code === 0 && json.data ? json : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function extractTikTokPost(
  link: DetectedLink,
  deps: TikTokExtractorDeps
): Promise<ExtractedPost | null> {
  const fetchImpl = deps.fetchImpl ?? fetch;

  const canonicalUrl = link.isShortLink
    ? await resolveTikTokRedirect(link.cleanUrl, {
        fetchImpl,
        timeoutMs: deps.timeoutMs,
      })
    : link.cleanUrl;

  // 1. Fast Path: TikWM metadata-only JSON API (returns direct CDN pointers, zero storage)
  const apiRes = await fetchTikWm(canonicalUrl, deps.timeoutMs, fetchImpl);
  const data = apiRes?.data;

  if (data) {
    const images = Array.isArray(data.images)
      ? data.images.filter((u): u is string => typeof u === "string" && u.startsWith("http"))
      : [];

    if (images.length > 0) {
      const media: MediaItem[] = images.map((url) => ({
        type: "image",
        url,
      }));
      return {
        platform: "tiktok",
        source: "api",
        originalUrl: link.cleanUrl,
        canonicalUrl,
        authorName: data.author?.nickname,
        authorHandle: data.author?.unique_id,
        caption: data.title?.trim() || undefined,
        createdTimestamp: data.create_time,
        media,
        spoiler: link.spoiler,
      };
    }

    if (data.play && data.play.startsWith("http")) {
      const sizeBytes = typeof data.size === "number" && data.size > 0 ? data.size : undefined;
      const oversizedVideo =
        sizeBytes !== undefined && sizeBytes > deps.maxVideoSizeBytes;

      return {
        platform: "tiktok",
        source: "api",
        originalUrl: link.cleanUrl,
        canonicalUrl,
        authorName: data.author?.nickname,
        authorHandle: data.author?.unique_id,
        caption: data.title?.trim() || undefined,
        createdTimestamp: data.create_time,
        media: [
          {
            type: "video",
            url: data.play,
            thumbnailUrl: data.origin_cover ?? data.cover,
            durationSec: data.duration,
            sizeBytes,
          },
        ],
        oversizedVideo,
        spoiler: link.spoiler,
      };
    }
  }

  // 2. Fallback Path: Verified public embed proxies
  const candidates = buildTikTokProxyCandidates(canonicalUrl);
  const workingProxy = await deps.proxyVerifier.pickWorkingProxy(candidates);
  if (workingProxy) {
    return {
      platform: "tiktok",
      source: "proxy",
      originalUrl: link.cleanUrl,
      canonicalUrl,
      media: [],
      proxyUrl: workingProxy,
      spoiler: link.spoiler,
    };
  }

  // 3. Safety Net: Metadata-only yt-dlp fallback
  if (deps.ytdlp) {
    return deps.ytdlp.extract("tiktok", canonicalUrl, link.spoiler);
  }

  return null;
}
