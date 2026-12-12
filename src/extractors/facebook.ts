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
  durationSec?: number;
  photoUrl?: string;
  caption?: string;
  authorName?: string;
  createdTimestamp?: number;
}

// curl UA gets the logged-out SSR page (OG + inline JSON); browser UAs get 400, Discordbot gets OG only.
const PAGE_USER_AGENT = "curl/8.5.0";
const MAX_PAGE_BYTES = 1_200_000;
// facebed observed at 2-7s; the global proxy timeout (1.8s) is too short for it.
const FACEBOOK_PROXY_TIMEOUT_MS = 6000;
const DEFAULT_MAX_VIDEO_BYTES = 100 * 1024 * 1024;

const JSON_STR = `"((?:[^"\\\\]|\\\\.)*)"`;
const VIDEO_HD_REGEX = new RegExp(`"browser_native_hd_url":${JSON_STR}`);
const VIDEO_SD_REGEX = new RegExp(`"browser_native_sd_url":${JSON_STR}`);
const PHOTO_REGEX = new RegExp(`"photo_image":\\{"uri":${JSON_STR}`);
const MESSAGE_REGEX = new RegExp(`"message":\\{"text":${JSON_STR}`);
const NAME_REGEX = new RegExp(`"name":${JSON_STR}`);
const CREATION_REGEX = /"creation_time":(\d{9,11})\b/;
const DURATION_REGEX = /"playable_duration_in_ms":(\d+)/;

const STOP_MARKERS = ['"message":{"text":"', '"creation_time":'];
const MEDIA_MARKERS = ['"browser_native_hd_url":', '"photo_image":{"uri":"'];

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

  return {
    canonicalUrl: httpsOnly(getOgMeta(head, "og:url")),
    title,
    description,
    ogImage: httpsOnly(getOgMeta(head, "og:image")),
    videoUrl: httpsOnly(
      decodeJsonString(html.match(VIDEO_HD_REGEX)?.[1]) ??
        decodeJsonString(html.match(VIDEO_SD_REGEX)?.[1])
    ),
    durationSec: durationMs > 0 ? durationMs / 1000 : undefined,
    photoUrl: httpsOnly(decodeJsonString(html.match(PHOTO_REGEX)?.[1])),
    caption,
    authorName,
    createdTimestamp: created > 0 ? created : undefined,
  };
}

function hasEnoughData(html: string): boolean {
  const parsed = parseFacebookPageHtml(html);
  return Boolean((parsed.videoUrl || parsed.photoUrl) && parsed.caption && parsed.createdTimestamp);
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

      // Stream and stop early: media + caption sit at ~400-500KB of a ~900KB page.
      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      const seen = new Set<string>();
      let html = "";
      try {
        while (html.length < MAX_PAGE_BYTES) {
          const { done, value } = await reader.read();
          if (done) break;
          const prevLen = html.length;
          html += decoder.decode(value, { stream: true });

          const window = html.slice(Math.max(0, prevLen - 64));
          for (const marker of [...STOP_MARKERS, ...MEDIA_MARKERS]) {
            if (!seen.has(marker) && window.includes(marker)) seen.add(marker);
          }
          const markersReady =
            STOP_MARKERS.every((m) => seen.has(m)) && MEDIA_MARKERS.some((m) => seen.has(m));
          if (markersReady && hasEnoughData(html)) break;
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      return { html, finalUrl };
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

  // 1. Fast Path: Facebook's own page (follows share redirects, OG + inline JSON in one request)
  const page = await fetchFacebookPage(link.cleanUrl, deps.timeoutMs, fetchImpl);
  const parsed = page ? parseFacebookPageHtml(page.html) : null;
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
    const sizeBytes = await probeVideoBytes(parsed.videoUrl, deps.timeoutMs, fetchImpl);
    const maxBytes = deps.maxVideoSizeBytes ?? DEFAULT_MAX_VIDEO_BYTES;
    return buildHtmlPost([
      {
        type: "video",
        url: parsed.videoUrl,
        thumbnailUrl: parsed.ogImage,
        durationSec: parsed.durationSec,
        sizeBytes,
        oversized: sizeBytes !== undefined && sizeBytes > maxBytes ? true : undefined,
      },
    ]);
  }

  // shortcut: first photo only (no carousel) and no like counts; add when a verified sample exists.
  const imageUrl = parsed?.photoUrl ?? parsed?.ogImage;
  if (imageUrl && !isVideoLike) {
    return buildHtmlPost([{ type: "image", url: imageUrl }]);
  }

  // 2. Tier 2: facebed proxy (slow but plays video when Facebook withholds inline JSON)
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
