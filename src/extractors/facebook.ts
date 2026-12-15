import type { DetectedLink, ExtractedPost, FetchLike, MediaItem } from "../types";
import type { CircuitBreaker } from "../utils/circuit-breaker";
import type { GalleryDlExtractor } from "../utils/gallerydl-fallback";
import { withTimeoutSignal } from "../utils/http";
import { runMetaCliFallback } from "../utils/meta-fallback";
import type { ProxyVerifier } from "../utils/proxy-verifier";
import { detectLinks } from "../utils/url-router";
import type { YtDlpExtractor } from "../utils/ytdlp-fallback";
import { decodeHtmlEntities } from "./instagram";

export interface FacebookExtractorDeps {
  fetchImpl?: FetchLike;
  timeoutMs: number;
  maxVideoSizeBytes?: number;
  proxyVerifier: ProxyVerifier;
  ytdlp?: YtDlpExtractor;
  gallerydl?: GalleryDlExtractor;
  circuitBreaker: CircuitBreaker;
}

export interface ParsedFacebookPage {
  canonicalUrl?: string;
  title?: string;
  description?: string;
  ogImage?: string;
  videoUrl?: string;
  videoSdUrl?: string;
  durationSec?: number;
  photoUrl?: string;
  caption?: string;
  authorName?: string;
  createdTimestamp?: number;
}

// curl UA gets the logged-out SSR page (OG + inline JSON); browser UAs get 400, Discordbot gets OG only.
const PAGE_USER_AGENT = "curl/8.5.0";
const PLUGIN_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const MAX_PAGE_BYTES = 1_200_000;
const MAX_PLUGIN_BYTES = 300_000;
const STREAM_TAIL_AFTER_READY_BYTES = 32_768;
const HEAD_PROBE_MAX_TIMEOUT_MS = 1500;
// facebed responds in ~1.6-2.3s when healthy; 3s cap avoids 6s stalls when degraded.
const FACEBOOK_PROXY_TIMEOUT_MS = 3000;
const DEFAULT_MAX_VIDEO_BYTES = 100 * 1024 * 1024;

const JSON_STR = `"((?:[^"\\\\]|\\\\.)*)"`;
const VIDEO_HD_REGEX = new RegExp(`"browser_native_hd_url":${JSON_STR}`);
const VIDEO_SD_REGEX = new RegExp(`"browser_native_sd_url":${JSON_STR}`);
const PLUGIN_HD_REGEX = new RegExp(`"hd_src(?:_no_ratelimit)?":${JSON_STR}`);
const PLUGIN_SD_REGEX = new RegExp(`"sd_src(?:_no_ratelimit)?":${JSON_STR}`);
const PHOTO_REGEX = new RegExp(`"photo_image":\\{"uri":${JSON_STR}`);
const MESSAGE_REGEX = new RegExp(`"message":\\{"text":${JSON_STR}`);
const NAME_REGEX = new RegExp(`"name":${JSON_STR}`);
const CREATION_REGEX = /"creation_time":(\d{9,11})\b/;
const DURATION_REGEX = /"playable_duration_in_ms":(\d+)/;

function decodeJsonString(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined;
  try {
    const value = JSON.parse(`"${raw}"`) as string;
    return value.trim() || undefined;
  } catch {
    return undefined;
  }
}

function httpsOnly(url: string | undefined): string | undefined {
  return url && /^https:\/\/\S+$/i.test(url) ? url : undefined;
}

function getOgMeta(head: string, prop: string): string | undefined {
  const match =
    head.match(new RegExp(`<meta[^>]+property="${prop}"[^>]*content="([^"]*)"`, "i")) ??
    head.match(new RegExp(`<meta[^>]+content="([^"]*)"[^>]*property="${prop}"`, "i"));
  const value = match?.[1] ? decodeHtmlEntities(match[1]).trim() : "";
  return value || undefined;
}

export function parseFacebookPageHtml(html: string): ParsedFacebookPage {
  const headEnd = html.indexOf("</head>");
  const head = headEnd > 0 ? html.slice(0, headEnd) : html.slice(0, 200_000);

  const description = getOgMeta(head, "og:description");
  const title = getOgMeta(head, "og:title");
  let caption = decodeJsonString(html.match(MESSAGE_REGEX)?.[1]);
  // First "message" may belong to a comment when the post has no text; trust OG then.
  const ogText = description ?? "";
  if (caption && ogText && !caption.startsWith(ogText.slice(0, 20).replace(/\.\.\.$|…$/, ""))) {
    caption = undefined;
  }

  let authorName: string | undefined;
  const actorsAt = html.indexOf('"actors":[{');
  if (actorsAt >= 0) {
    authorName = decodeJsonString(html.slice(actorsAt, actorsAt + 1500).match(NAME_REGEX)?.[1]);
  }

  const created = Number(html.match(CREATION_REGEX)?.[1]);
  const durationMs = Number(html.match(DURATION_REGEX)?.[1]);
  const hdUrl = httpsOnly(decodeJsonString(html.match(VIDEO_HD_REGEX)?.[1]));
  const sdUrl = httpsOnly(decodeJsonString(html.match(VIDEO_SD_REGEX)?.[1]));

  return {
    canonicalUrl: httpsOnly(getOgMeta(head, "og:url")),
    title,
    description,
    ogImage: httpsOnly(getOgMeta(head, "og:image")),
    videoUrl: hdUrl ?? sdUrl,
    videoSdUrl: hdUrl && sdUrl ? sdUrl : undefined,
    durationSec: durationMs > 0 ? durationMs / 1000 : undefined,
    photoUrl: httpsOnly(decodeJsonString(html.match(PHOTO_REGEX)?.[1])),
    caption,
    authorName,
    createdTimestamp: created > 0 ? created : undefined,
  };
}

async function fetchFacebookPage(
  url: string,
  timeoutMs: number,
  fetchImpl: FetchLike
): Promise<{ html: string; finalUrl: string } | null> {
  try {
    return await withTimeoutSignal(timeoutMs, async (signal) => {
      const res = await fetchImpl(url, {
        method: "GET",
        redirect: "follow",
        signal,
        headers: {
          "User-Agent": PAGE_USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });
      const finalUrl = res.url || url;
      const parsedFinal = new URL(finalUrl);
      if (/\/(?:login|checkpoint)(?:\.php)?(?:\/|$)/i.test(parsedFinal.pathname)) {
        await res.body?.cancel().catch(() => undefined);
        const nextParam = parsedFinal.searchParams.get("next");
        if (nextParam) {
          try {
            const unwrapped = new URL(nextParam, parsedFinal.origin);
            if (!/\/(?:login|checkpoint)(?:\.php)?(?:\/|$)/i.test(unwrapped.pathname)) {
              return { html: "", finalUrl: unwrapped.toString() };
            }
          } catch {
            // ignore invalid next URL
          }
        }
        return null;
      }
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return null;
      }
      if (!res.body) return { html: (await res.text()).slice(0, MAX_PAGE_BYTES), finalUrl };

      // Stream in O(1) per chunk and stop early once media + creation_time (+ caption or 32KB tail) arrive.
      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      const chunks: string[] = [];
      let totalChars = 0;
      let tail = "";
      let hasPhoto = false;
      let hasVideoUrl = false;
      let hasHdKey = false;
      let hasCreation = false;
      let hasMessage = false;
      let videoSeenAt = -1;
      let readyAt = -1;

      try {
        while (totalChars < MAX_PAGE_BYTES) {
          const { done, value } = await reader.read();
          if (done) break;
          const piece = decoder.decode(value, { stream: true });
          if (!piece) continue;

          chunks.push(piece);
          totalChars += piece.length;
          const window = tail + piece;

          if (!hasPhoto && window.includes('"photo_image":{"uri":"')) hasPhoto = true;
          if (!hasHdKey && window.includes('"browser_native_hd_url":')) hasHdKey = true;
          if (
            !hasVideoUrl &&
            (window.includes('"browser_native_hd_url":"') ||
              window.includes('"browser_native_sd_url":"'))
          ) {
            hasVideoUrl = true;
            videoSeenAt = totalChars;
          }
          if (!hasCreation && window.includes('"creation_time":')) hasCreation = true;
          if (
            !hasMessage &&
            (window.includes('"message":{"text":"') || window.includes('"message":null'))
          ) {
            hasMessage = true;
          }

          tail = piece.length >= 64 ? piece.slice(-64) : window.slice(-64);

          const hasMedia =
            hasPhoto ||
            (hasVideoUrl && (hasHdKey || (videoSeenAt >= 0 && totalChars - videoSeenAt >= 4096)));
          if (hasMedia && hasCreation && readyAt < 0) {
            readyAt = totalChars;
          }
          if (
            readyAt >= 0 &&
            (hasMessage || totalChars - readyAt >= STREAM_TAIL_AFTER_READY_BYTES)
          ) {
            break;
          }
        }
        const rest = decoder.decode();
        if (rest) chunks.push(rest);
      } finally {
        await reader.cancel().catch(() => undefined);
      }

      const joined = chunks.join("");
      return {
        html: joined.length > MAX_PAGE_BYTES ? joined.slice(0, MAX_PAGE_BYTES) : joined,
        finalUrl,
      };
    });
  } catch {
    return null;
  }
}

async function fetchFacebookPluginVideo(
  canonicalUrl: string,
  timeoutMs: number,
  fetchImpl: FetchLike
): Promise<{ videoUrl: string; videoSdUrl?: string; durationSec?: number } | null> {
  const pluginUrl = `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(canonicalUrl)}`;
  try {
    return await withTimeoutSignal(timeoutMs, async (signal) => {
      const res = await fetchImpl(pluginUrl, {
        method: "GET",
        redirect: "follow",
        signal,
        headers: {
          "User-Agent": PLUGIN_USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
        },
      });
      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return null;
      }

      let html = "";
      if (!res.body) {
        html = (await res.text()).slice(0, MAX_PLUGIN_BYTES);
      } else {
        const reader = res.body.getReader();
        const decoder = new TextDecoder("utf-8");
        const chunks: string[] = [];
        let totalChars = 0;
        let tail = "";
        let sdSeenAt = -1;
        try {
          while (totalChars < MAX_PLUGIN_BYTES) {
            const { done, value } = await reader.read();
            if (done) break;
            const piece = decoder.decode(value, { stream: true });
            if (!piece) continue;
            chunks.push(piece);
            totalChars += piece.length;
            const window = tail + piece;
            if (sdSeenAt < 0 && window.includes('"sd_src')) {
              sdSeenAt = totalChars;
            }
            tail = piece.length >= 32 ? piece.slice(-32) : window.slice(-32);
            if (sdSeenAt >= 0 && totalChars - sdSeenAt >= 4096) break;
          }
          const rest = decoder.decode();
          if (rest) chunks.push(rest);
        } finally {
          await reader.cancel().catch(() => undefined);
        }
        html = chunks.join("").slice(0, MAX_PLUGIN_BYTES);
      }

      const hdUrl = httpsOnly(decodeJsonString(html.match(PLUGIN_HD_REGEX)?.[1]));
      const sdUrl = httpsOnly(decodeJsonString(html.match(PLUGIN_SD_REGEX)?.[1]));
      const videoUrl = hdUrl ?? sdUrl;
      if (!videoUrl) return null;

      const durationMs = Number(html.match(DURATION_REGEX)?.[1]);
      return {
        videoUrl,
        videoSdUrl: hdUrl && sdUrl ? sdUrl : undefined,
        durationSec: durationMs > 0 ? durationMs / 1000 : undefined,
      };
    });
  } catch {
    return null;
  }
}

async function probeVideoBytes(
  url: string,
  timeoutMs: number,
  fetchImpl: FetchLike
): Promise<number | undefined> {
  try {
    return await withTimeoutSignal(timeoutMs, async (signal) => {
      const res = await fetchImpl(url, { method: "HEAD", signal });
      const len = Number(res.headers.get("content-length"));
      return res.ok && len > 0 ? len : undefined;
    });
  } catch {
    return undefined;
  }
}

async function resolveVideoSizeBytes(
  videoUrl: string,
  durationSec: number | undefined,
  maxBytes: number,
  timeoutMs: number,
  fetchImpl: FetchLike
): Promise<number | undefined> {
  try {
    const rawBitrate = new URL(videoUrl).searchParams.get("bitrate");
    if (rawBitrate !== null) {
      const bitrate = Number(rawBitrate);
      if (Number.isFinite(bitrate) && bitrate > 0 && durationSec && durationSec > 0) {
        return Math.round((bitrate * durationSec) / 8);
      }
      if (bitrate === 0 && durationSec && durationSec > 0 && durationSec <= 90 && maxBytes >= 25_000_000) {
        return undefined;
      }
    }
  } catch {
    // fall back to HEAD probe
  }
  return probeVideoBytes(videoUrl, Math.min(timeoutMs, HEAD_PROBE_MAX_TIMEOUT_MS), fetchImpl);
}

async function buildFacebookVideoItem(
  primaryUrl: string,
  sdUrl: string | undefined,
  durationSec: number | undefined,
  thumbnailUrl: string | undefined,
  maxBytes: number,
  timeoutMs: number,
  fetchImpl: FetchLike
): Promise<MediaItem> {
  const primaryBytes = await resolveVideoSizeBytes(
    primaryUrl,
    durationSec,
    maxBytes,
    timeoutMs,
    fetchImpl
  );
  const primaryOversized = primaryBytes !== undefined && primaryBytes > maxBytes;

  if (primaryOversized && sdUrl && sdUrl !== primaryUrl) {
    const sdBytes = await resolveVideoSizeBytes(sdUrl, durationSec, maxBytes, timeoutMs, fetchImpl);
    if (sdBytes === undefined || sdBytes <= maxBytes) {
      return {
        type: "video",
        url: sdUrl,
        thumbnailUrl,
        durationSec,
        sizeBytes: sdBytes,
      };
    }
  }

  return {
    type: "video",
    url: primaryUrl,
    thumbnailUrl,
    durationSec,
    sizeBytes: primaryBytes,
    oversized: primaryOversized ? true : undefined,
  };
}

function normalizeCanonical(candidate: string | undefined): string | undefined {
  if (!candidate) return undefined;
  const detected = detectLinks(candidate)[0];
  return detected?.platform === "facebook" && !detected.isShortLink ? detected.cleanUrl : undefined;
}

export async function extractFacebookPost(
  link: DetectedLink,
  deps: FacebookExtractorDeps
): Promise<ExtractedPost | null> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const maxBytes = deps.maxVideoSizeBytes ?? DEFAULT_MAX_VIDEO_BYTES;

  // 1A. Fast Path: Facebook's own page (follows share redirects, OG + inline JSON in one request)
  let page = await fetchFacebookPage(link.cleanUrl, deps.timeoutMs, fetchImpl);
  if (page && !page.html) {
    const unwrappedCanonical = normalizeCanonical(page.finalUrl);
    if (unwrappedCanonical && unwrappedCanonical !== link.cleanUrl) {
      const retryPage = await fetchFacebookPage(unwrappedCanonical, deps.timeoutMs, fetchImpl);
      if (retryPage?.html) {
        page = retryPage;
      }
    }
  }

  const parsed = page?.html ? parseFacebookPageHtml(page.html) : null;
  const canonicalUrl =
    normalizeCanonical(parsed?.canonicalUrl) ??
    normalizeCanonical(page?.finalUrl) ??
    link.cleanUrl;

  const isVideoLike =
    /\/(reel|reels|videos|watch)\b/i.test(canonicalUrl) ||
    /\/video\.php\b/i.test(canonicalUrl) ||
    /[?&]v=\d+/i.test(canonicalUrl) ||
    link.kind === "reel" ||
    link.kind === "video";

  const buildHtmlPost = (media: MediaItem[]): ExtractedPost => ({
    platform: "facebook",
    source: "html",
    originalUrl: link.cleanUrl,
    canonicalUrl,
    authorName: parsed?.authorName,
    caption: parsed?.caption ?? parsed?.description ?? parsed?.title,
    createdTimestamp: parsed?.createdTimestamp,
    media,
    oversizedVideo: media.some((m) => m.oversized) || undefined,
    spoiler: link.spoiler,
  });

  if (parsed?.videoUrl) {
    const item = await buildFacebookVideoItem(
      parsed.videoUrl,
      parsed.videoSdUrl,
      parsed.durationSec,
      parsed.ogImage,
      maxBytes,
      deps.timeoutMs,
      fetchImpl
    );
    return buildHtmlPost([item]);
  }

  // shortcut: first photo only (no carousel) and no like counts; add when a verified sample exists.
  const imageUrl = parsed?.photoUrl ?? parsed?.ogImage;
  if (imageUrl && !isVideoLike) {
    return buildHtmlPost([{ type: "image", url: imageUrl }]);
  }

  // 1B. Native lightweight plugins/video.php (~430ms) for watch/videos before third-party proxy
  if (isVideoLike && !/\/reels?\//i.test(canonicalUrl)) {
    const pluginVideo = await fetchFacebookPluginVideo(canonicalUrl, deps.timeoutMs, fetchImpl);
    if (pluginVideo) {
      const item = await buildFacebookVideoItem(
        pluginVideo.videoUrl,
        pluginVideo.videoSdUrl,
        pluginVideo.durationSec ?? parsed?.durationSec,
        parsed?.ogImage,
        maxBytes,
        deps.timeoutMs,
        fetchImpl
      );
      return buildHtmlPost([item]);
    }
  }

  // 2. Tier 2: facebed proxy (slow fallback when Facebook withholds inline JSON)
  let proxyPath = "";
  try {
    const parsedUrl = new URL(canonicalUrl);
    proxyPath = `${parsedUrl.pathname}${parsedUrl.search}`;
  } catch {
    // ignore malformed URL
  }
  if (proxyPath && proxyPath !== "/") {
    const workingProxy = await deps.proxyVerifier.pickWorkingProxy(
      [`https://facebed.com${proxyPath}`],
      FACEBOOK_PROXY_TIMEOUT_MS
    );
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
  }

  // 3. OG-only floor: still a card with image + text
  if (imageUrl) {
    return buildHtmlPost([{ type: "image", url: imageUrl }]);
  }

  // 4. Safety Net: Metadata-only CLI extractors guarded by Circuit Breaker
  return runMetaCliFallback("facebook", canonicalUrl, link.spoiler, isVideoLike, deps);
}
