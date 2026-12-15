import type { DetectedLink, ExtractedPost, FetchLike, MediaItem } from "../types";
import type { CircuitBreaker } from "../utils/circuit-breaker";
import { formatCompactCount } from "../utils/format";
import type { GalleryDlExtractor } from "../utils/gallerydl-fallback";
import { withTimeoutSignal } from "../utils/http";
import { runMetaCliFallback } from "../utils/meta-fallback";
import type { ProxyVerifier } from "../utils/proxy-verifier";
import { detectLinks } from "../utils/url-router";
import type { YtDlpExtractor } from "../utils/ytdlp-fallback";

export interface InstagramExtractorDeps {
  fetchImpl?: FetchLike;
  timeoutMs: number;
  proxyVerifier: ProxyVerifier;
  ytdlp?: YtDlpExtractor;
  gallerydl?: GalleryDlExtractor;
  circuitBreaker: CircuitBreaker;
}

interface PolarisImageCandidate {
  url?: string;
  width?: number;
  height?: number;
}

interface PolarisVideoVersion {
  type?: number;
  url?: string;
  width?: number;
  height?: number;
}

interface PolarisMediaNode {
  code?: string;
  media_type?: number;
  taken_at?: number;
  like_count?: number;
  original_width?: number;
  original_height?: number;
  accessibility_caption?: string;
  display_uri?: string;
  user?: {
    username?: string;
    full_name?: string;
    profile_pic_url?: string;
    profile_image_uri?: string;
  };
  caption?: {
    text?: string;
  } | null;
  image_versions2?: {
    candidates?: PolarisImageCandidate[];
  };
  video_versions?: PolarisVideoVersion[];
  carousel_media?: PolarisMediaNode[];
}

interface ParsedInstagramHtmlData {
  authorName?: string;
  authorHandle?: string;
  authorAvatarUrl?: string;
  caption?: string;
  likesText?: string;
  createdTimestamp?: number;
  media: MediaItem[];
}

const CRAWLER_USER_AGENT =
  "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)";
const NOSCRIPT_USER_AGENT = "curl/8.5.0";
const MAX_POLARIS_HTML_BYTES = 1_500_000;
const MAX_EMBED_HTML_BYTES = 256_000;
const POLARIS_MARKER = "if_not_gated_logged_out";

const LOGIN_OR_SHIM_PATH_REGEX =
  /^\/(?:accounts\/login|login(?:\.php)?|checkpoint|l\.php)(?:\/|$)/i;

const APPLICATION_JSON_SCRIPT_REGEX =
  /<script[^>]*type=["']application\/json["'][^>]*>([\s\S]*?)<\/script>/gi;

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : _;
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : _;
    })
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function normalizeInstagramCanonical(urlStr: string): {
  canonicalUrl: string;
  shortcode?: string;
  segment?: string;
  username?: string;
  kind?: DetectedLink["kind"];
} {
  const detected = detectLinks(urlStr)[0];
  if (detected && detected.platform === "instagram" && !detected.isShortLink) {
    const segMatch = detected.cleanUrl.match(/instagram\.com\/(p|reel|tv)\//i);
    return {
      canonicalUrl: detected.cleanUrl,
      shortcode: detected.postId,
      segment: segMatch?.[1]?.toLowerCase(),
      username: detected.username,
      kind: detected.kind,
    };
  }
  return { canonicalUrl: urlStr };
}

function pickBestPolarisImage(node: PolarisMediaNode): {
  url: string;
  width?: number;
  height?: number;
} | null {
  const candidates = node.image_versions2?.candidates ?? [];
  for (const candidate of candidates) {
    if (candidate.url && /^https?:\/\//i.test(candidate.url)) {
      return {
        url: candidate.url,
        width: candidate.width ?? node.original_width,
        height: candidate.height ?? node.original_height,
      };
    }
  }
  if (node.display_uri && /^https?:\/\//i.test(node.display_uri)) {
    return {
      url: node.display_uri,
      width: node.original_width,
      height: node.original_height,
    };
  }
  return null;
}

function findPolarisMediaNode(root: unknown, shortcode?: string): PolarisMediaNode | null {
  let fallbackMatch: PolarisMediaNode | null = null;

  function walk(node: unknown): PolarisMediaNode | null {
    if (!node || typeof node !== "object") return null;

    if (Array.isArray(node)) {
      for (const item of node) {
        const found = walk(item);
        if (found) return found;
      }
      return null;
    }

    const record = node as Record<string, unknown>;
    const candidate = record.if_not_gated_logged_out;
    if (candidate && typeof candidate === "object") {
      const media = candidate as PolarisMediaNode;
      const hasMediaPayload = Boolean(
        media.carousel_media?.length ||
          media.video_versions?.length ||
          media.image_versions2?.candidates?.length ||
          media.display_uri
      );
      if (hasMediaPayload) {
        if (!shortcode || media.code === shortcode) {
          return media;
        }
        fallbackMatch ??= media;
      }
    }

    for (const key in record) {
      const found = walk(record[key]);
      if (found) return found;
    }
    return null;
  }

  return walk(root) ?? fallbackMatch;
}

function extractMediaItemFromPolarisNode(node: PolarisMediaNode): MediaItem | null {
  const bestImage = pickBestPolarisImage(node);
  const bestVideo = node.video_versions?.find(
    (v) => Boolean(v.url && /^https?:\/\//i.test(v.url))
  );

  if (bestVideo?.url) {
    return {
      type: "video",
      url: bestVideo.url,
      thumbnailUrl: bestImage?.url,
      width: bestVideo.width ?? node.original_width,
      height: bestVideo.height ?? node.original_height,
    };
  }

  if (bestImage?.url) {
    return {
      type: "image",
      url: bestImage.url,
      width: bestImage.width,
      height: bestImage.height,
      altText: node.accessibility_caption || undefined,
    };
  }

  return null;
}

export function parseInstagramPolarisHtml(
  html: string,
  shortcode?: string
): ParsedInstagramHtmlData | null {
  if (!html.includes("if_not_gated_logged_out")) {
    return null;
  }

  for (const match of html.matchAll(APPLICATION_JSON_SCRIPT_REGEX)) {
    const body = match[1];
    if (!body || !body.includes("if_not_gated_logged_out")) continue;

    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      continue;
    }

    const mediaNode = findPolarisMediaNode(parsed, shortcode);
    if (!mediaNode) continue;

    const media: MediaItem[] = [];
    const seenUrls = new Set<string>();

    if (Array.isArray(mediaNode.carousel_media) && mediaNode.carousel_media.length > 0) {
      for (const slide of mediaNode.carousel_media.slice(0, 10)) {
        const item = extractMediaItemFromPolarisNode(slide);
        if (item && !seenUrls.has(item.url)) {
          seenUrls.add(item.url);
          media.push(item);
        }
      }
    } else {
      const single = extractMediaItemFromPolarisNode(mediaNode);
      if (single) {
        media.push(single);
      }
    }

    if (media.length === 0) continue;

    return {
      authorName: mediaNode.user?.full_name?.trim() || undefined,
      authorHandle: mediaNode.user?.username?.trim() || undefined,
      authorAvatarUrl:
        mediaNode.user?.profile_pic_url || mediaNode.user?.profile_image_uri || undefined,
      caption: mediaNode.caption?.text?.trim() || undefined,
      likesText: formatCompactCount(mediaNode.like_count),
      createdTimestamp:
        typeof mediaNode.taken_at === "number" && mediaNode.taken_at > 0
          ? mediaNode.taken_at
          : undefined,
      media,
    };
  }

  return null;
}

export function parseInstagramEmbedNoscriptHtml(html: string): ParsedInstagramHtmlData | null {
  const mediaTypeMatch = html.match(/data-media-type=["']([^"']+)["']/i);
  if (mediaTypeMatch?.[1] === "GraphVideo") {
    // Noscript embed only renders a static poster image for videos; let video proxy/CLI handle video playback
    return null;
  }

  const imageMatch =
    html.match(/<img[^>]+class=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]+src=["']([^"']+)["']/i) ??
    html.match(/<img[^>]+src=["']([^"']+)["'][^>]+class=["'][^"']*EmbeddedMediaImage[^"']*["']/i);
  const rawImageUrl = imageMatch?.[1] ? decodeHtmlEntities(imageMatch[1]) : undefined;
  if (!rawImageUrl || !/^https?:\/\//i.test(rawImageUrl)) {
    return null;
  }

  const avatarMatch = html.match(
    /<a[^>]+class=["'][^"']*\bAvatar\b[^"']*["'][^>]*>\s*<img[^>]+src=["']([^"']+)["']/i
  );
  const authorAvatarUrl = avatarMatch?.[1] ? decodeHtmlEntities(avatarMatch[1]) : undefined;

  const usernameMatch = html.match(
    /<span[^>]+class=["'][^"']*\bUsernameText\b[^"']*["'][^>]*>([^<]+)<\/span>/i
  );
  const authorHandle = usernameMatch?.[1]
    ? decodeHtmlEntities(usernameMatch[1]).trim() || undefined
    : undefined;

  const likesMatch = html.match(
    /<div[^>]+class=["'][^"']*\bSocialProof\b[^"']*["'][\s\S]*?>\s*([\d,.]+)\s+likes\b/i
  );
  const likesCount = likesMatch?.[1]
    ? Number.parseInt(likesMatch[1].replace(/[,.]/g, ""), 10)
    : undefined;

  let caption: string | undefined;
  const captionMatch = html.match(/<div[^>]+class=["']Caption["'][^>]*>([\s\S]*?)<\/div>/i);
  if (captionMatch?.[1]) {
    const cleanedCaption = decodeHtmlEntities(
      captionMatch[1]
        .replace(/<div[^>]+class=["'][^"']*CaptionComments[\s\S]*$/i, "")
        .replace(/<a[^>]+class=["'][^"']*CaptionUsername[^"']*["'][^>]*>[\s\S]*?<\/a>/i, "")
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<[^>]+>/g, "")
    ).trim();
    if (cleanedCaption) {
      caption = cleanedCaption;
    }
  }

  return {
    authorHandle,
    authorAvatarUrl:
      authorAvatarUrl && /^https?:\/\//i.test(authorAvatarUrl) ? authorAvatarUrl : undefined,
    caption,
    likesText: formatCompactCount(likesCount),
    media: [{ type: "image", url: rawImageUrl }],
  };
}

function isAllowedInstagramHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "instagram.com" ||
    lower.endsWith(".instagram.com") ||
    lower === "instagr.am" ||
    lower.endsWith(".instagr.am")
  );
}

interface PolarisPageResult {
  parsed: ParsedInstagramHtmlData | null;
  finalUrl: string;
  loginRedirect: boolean;
}

async function fetchInstagramPolarisPage(
  url: string,
  userAgent: string,
  timeoutMs: number,
  fetchImpl: FetchLike
): Promise<PolarisPageResult | null> {
  try {
    return await withTimeoutSignal(timeoutMs, async (signal) => {
      const res = await fetchImpl(url, {
        method: "GET",
        redirect: "follow",
        signal,
        headers: {
          "User-Agent": userAgent,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });

      let finalUrl = url;
      if (res.url) {
        const parsedFinal = new URL(res.url);
        if (!isAllowedInstagramHost(parsedFinal.hostname)) {
          await res.body?.cancel().catch(() => undefined);
          return { parsed: null, finalUrl: url, loginRedirect: false };
        }
        if (LOGIN_OR_SHIM_PATH_REGEX.test(parsedFinal.pathname)) {
          await res.body?.cancel().catch(() => undefined);
          const nextParam =
            parsedFinal.searchParams.get("next") ?? parsedFinal.searchParams.get("u");
          if (nextParam) {
            try {
              const unwrapped = new URL(nextParam, parsedFinal.origin);
              if (
                isAllowedInstagramHost(unwrapped.hostname) &&
                !LOGIN_OR_SHIM_PATH_REGEX.test(unwrapped.pathname)
              ) {
                return { parsed: null, finalUrl: unwrapped.toString(), loginRedirect: true };
              }
            } catch {
              // ignore malformed next URL
            }
          }
          return { parsed: null, finalUrl: url, loginRedirect: true };
        }
        finalUrl = res.url;
      }

      if (!res.ok) {
        await res.body?.cancel().catch(() => undefined);
        return { parsed: null, finalUrl, loginRedirect: false };
      }

      const { shortcode } = normalizeInstagramCanonical(finalUrl);
      if (!res.body) {
        const html = (await res.text()).slice(0, MAX_POLARIS_HTML_BYTES);
        return {
          parsed: html ? parseInstagramPolarisHtml(html, shortcode) : null,
          finalUrl,
          loginRedirect: false,
        };
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      const chunks: string[] = [];
      let totalChars = 0;
      let tail = "";
      let searchFrom = 0;
      let markerEnd = -1;
      let earlyParsed: ParsedInstagramHtmlData | null = null;

      try {
        while (totalChars < MAX_POLARIS_HTML_BYTES) {
          const { done, value } = await reader.read();
          if (done) break;
          const piece = decoder.decode(value, { stream: true });
          if (!piece) continue;

          const windowStart = totalChars - tail.length;
          chunks.push(piece);
          totalChars += piece.length;
          const window = tail + piece;

          while (true) {
            if (markerEnd < 0) {
              const relIdx = window.indexOf(POLARIS_MARKER, Math.max(0, searchFrom - windowStart));
              if (relIdx === -1) break;
              markerEnd = windowStart + relIdx + POLARIS_MARKER.length;
            }
            const closeFrom = Math.max(0, markerEnd - windowStart);
            const closeRelIdx = window.toLowerCase().indexOf("</script>", closeFrom);
            if (closeRelIdx === -1) break;

            earlyParsed = parseInstagramPolarisHtml(chunks.join(""), shortcode);
            if (earlyParsed) break;

            searchFrom = windowStart + closeRelIdx + 9;
            markerEnd = -1;
          }

          if (earlyParsed) break;
          tail = window.length > 32 ? window.slice(-32) : window;
        }

        if (!earlyParsed) {
          const rest = decoder.decode();
          if (rest) {
            chunks.push(rest);
            if (markerEnd >= 0 || rest.includes(POLARIS_MARKER)) {
              earlyParsed = parseInstagramPolarisHtml(chunks.join(""), shortcode);
            }
          }
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }

      return { parsed: earlyParsed, finalUrl, loginRedirect: false };
    });
  } catch {
    return null;
  }
}

async function fetchBoundedHtml(
  url: string,
  userAgent: string,
  maxBytes: number,
  timeoutMs: number,
  fetchImpl: FetchLike
): Promise<string | null> {
  try {
    return await withTimeoutSignal(timeoutMs, async (signal) => {
      const res = await fetchImpl(url, {
        method: "GET",
        redirect: "follow",
        signal,
        headers: {
          "User-Agent": userAgent,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });
      if (!res.ok || (res.url && LOGIN_OR_SHIM_PATH_REGEX.test(new URL(res.url).pathname))) {
        await res.body?.cancel().catch(() => undefined);
        return null;
      }
      if (!res.body) return (await res.text()).slice(0, maxBytes);

      const reader = res.body.getReader();
      const decoder = new TextDecoder("utf-8");
      const chunks: string[] = [];
      let totalChars = 0;
      try {
        while (totalChars < maxBytes) {
          const { done, value } = await reader.read();
          if (done) break;
          const piece = decoder.decode(value, { stream: true });
          if (!piece) continue;
          chunks.push(piece);
          totalChars += piece.length;
        }
        const rest = decoder.decode();
        if (rest) chunks.push(rest);
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      return chunks.join("").slice(0, maxBytes);
    });
  } catch {
    return null;
  }
}

function buildInstagramProxyCandidates(canonicalUrl: string): string[] {
  try {
    const parsed = new URL(canonicalUrl);
    if (parsed.pathname && parsed.pathname !== "/") {
      return [
        `https://oginstagram.com${parsed.pathname}`,
        `https://uuinstagram.com${parsed.pathname}`,
        `https://eeinstagram.com${parsed.pathname}`,
        `https://zzinstagram.com${parsed.pathname}`,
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

  // 1A. Fast Path: Single GET follows /share/ redirects and stops streaming once Polaris JSON closes
  let page = await fetchInstagramPolarisPage(
    link.cleanUrl,
    CRAWLER_USER_AGENT,
    deps.timeoutMs,
    fetchImpl
  );

  let normalized = normalizeInstagramCanonical(page?.finalUrl ?? link.cleanUrl);
  if (page?.loginRedirect && normalized.canonicalUrl !== link.cleanUrl) {
    const retryPage = await fetchInstagramPolarisPage(
      normalized.canonicalUrl,
      CRAWLER_USER_AGENT,
      deps.timeoutMs,
      fetchImpl
    );
    if (retryPage?.parsed) {
      page = retryPage;
      normalized = normalizeInstagramCanonical(retryPage.finalUrl);
    }
  }

  const { canonicalUrl, shortcode, segment, username, kind } = normalized;
  const effectiveUsername = link.username ?? username;
  const effectiveKind = kind ?? link.kind;

  if (page?.parsed) {
    const polarisData = page.parsed;
    return {
      platform: "instagram",
      source: "html",
      originalUrl: link.cleanUrl,
      canonicalUrl,
      authorName: polarisData.authorName,
      authorHandle: polarisData.authorHandle ?? effectiveUsername,
      authorAvatarUrl: polarisData.authorAvatarUrl,
      caption: polarisData.caption,
      likesText: polarisData.likesText,
      createdTimestamp: polarisData.createdTimestamp,
      media: polarisData.media,
      spoiler: link.spoiler,
    };
  }

  // 1B. Fast Path Fallback for /p/ posts: Instagram's public /embed/captioned/?_fb_noscript=1 widget
  if (shortcode && (segment === "p" || effectiveKind === "post")) {
    const embedUrl = `https://www.instagram.com/p/${shortcode}/embed/captioned/?_fb_noscript=1`;
    const embedHtml = await fetchBoundedHtml(
      embedUrl,
      NOSCRIPT_USER_AGENT,
      MAX_EMBED_HTML_BYTES,
      deps.timeoutMs,
      fetchImpl
    );
    if (embedHtml) {
      const embedData = parseInstagramEmbedNoscriptHtml(embedHtml);
      if (embedData) {
        return {
          platform: "instagram",
          source: "html",
          originalUrl: link.cleanUrl,
          canonicalUrl,
          authorHandle: embedData.authorHandle ?? effectiveUsername,
          authorAvatarUrl: embedData.authorAvatarUrl,
          caption: embedData.caption,
          likesText: embedData.likesText,
          media: embedData.media,
          spoiler: link.spoiler,
        };
      }
    }
  }

  // 2. Fallback Tier 2: Verified clean open-source embed proxies (<1s, no cookies required)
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

  // 3. Safety Net: Metadata-only CLI extractors guarded by Circuit Breaker
  const isReelOrVideo =
    /\/(reel|reels|tv|clips)\//i.test(canonicalUrl) ||
    effectiveKind === "reel" ||
    effectiveKind === "video";

  return runMetaCliFallback("instagram", canonicalUrl, link.spoiler, isReelOrVideo, deps);
}
