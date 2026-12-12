import type { DetectedLink, ExtractedPost, FetchLike, MediaItem } from "../types";
import { withTimeoutSignal } from "../utils/http";

export interface YouTubeExtractorDeps {
  fetchImpl?: FetchLike;
  timeoutMs: number;
}

interface YtTextRun {
  text?: string;
}

interface YtTextField {
  simpleText?: string;
  runs?: YtTextRun[];
}

interface YtThumbnail {
  url?: string;
  width?: number;
  height?: number;
}

interface YtThumbnailList {
  thumbnails?: YtThumbnail[];
}

interface BackstagePostRenderer {
  authorText?: YtTextField;
  authorThumbnail?: YtThumbnailList;
  contentText?: YtTextField;
  voteCount?: YtTextField;
  publishedTimeText?: YtTextField;
  backstageAttachment?: {
    backstageImageRenderer?: {
      image?: YtThumbnailList;
    };
    postMultiImageRenderer?: {
      images?: Array<{
        backstageImageRenderer?: {
          image?: YtThumbnailList;
        };
      }>;
    };
  };
}

function readYtText(field?: YtTextField): string | undefined {
  if (!field) return undefined;
  if (typeof field.simpleText === "string" && field.simpleText.trim()) {
    return field.simpleText.trim();
  }
  if (Array.isArray(field.runs)) {
    const joined = field.runs.map((r) => r.text ?? "").join("").trim();
    return joined || undefined;
  }
  return undefined;
}

function normalizeUrl(url?: string): string | undefined {
  if (!url) return undefined;
  if (url.startsWith("//")) return `https:${url}`;
  if (url.startsWith("http://") || url.startsWith("https://")) return url;
  return undefined;
}

function pickBestThumbnail(list?: YtThumbnailList): YtThumbnail | undefined {
  const thumbs = list?.thumbnails;
  if (!Array.isArray(thumbs) || thumbs.length === 0) return undefined;
  let best = thumbs[0];
  let bestWidth = best?.width ?? 0;
  for (let i = 1; i < thumbs.length; i++) {
    const candidate = thumbs[i];
    const width = candidate?.width ?? 0;
    if (width > bestWidth) {
      best = candidate;
      bestWidth = width;
    }
  }
  return best;
}

export function parseYtInitialData(html: string): unknown | null {
  const markers = ["var ytInitialData = ", "window[\"ytInitialData\"] = ", "ytInitialData = "];
  let startIdx = -1;

  for (const marker of markers) {
    const found = html.indexOf(marker);
    if (found !== -1) {
      startIdx = found + marker.length;
      break;
    }
  }

  if (startIdx === -1) return null;

  const braceStart = html.indexOf("{", startIdx);
  if (braceStart === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = braceStart; i < html.length; i++) {
    const ch = html[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(braceStart, i + 1));
        } catch {
          return null;
        }
      }
    }
  }

  return null;
}

function findBackstagePost(node: unknown): BackstagePostRenderer | null {
  if (!node || typeof node !== "object") return null;

  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findBackstagePost(item);
      if (found) return found;
    }
    return null;
  }

  const record = node as Record<string, unknown>;
  if (record.backstagePostRenderer && typeof record.backstagePostRenderer === "object") {
    return record.backstagePostRenderer as BackstagePostRenderer;
  }

  for (const key in record) {
    const found = findBackstagePost(record[key]);
    if (found) return found;
  }

  return null;
}

export async function extractYouTubeCommunityPost(
  link: DetectedLink,
  deps: YouTubeExtractorDeps
): Promise<ExtractedPost | null> {
  const fetchImpl = deps.fetchImpl ?? fetch;

  let html: string | null;
  try {
    html = await withTimeoutSignal(deps.timeoutMs, async (signal) => {
      const res = await fetchImpl(link.cleanUrl, {
        method: "GET",
        redirect: "follow",
        signal,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          "Accept-Language": "en-US,en;q=0.9",
          Cookie: "CONSENT=YES+cb.20210328-17-p0.en+FX+999",
        },
      });
      if (!res.ok) return null;
      return res.text();
    });
  } catch {
    return null;
  }
  if (!html) return null;

  const ytData = parseYtInitialData(html);
  if (!ytData) return null;

  const renderer = findBackstagePost(ytData);
  if (!renderer) return null;

  const media: MediaItem[] = [];
  const multiImages = renderer.backstageAttachment?.postMultiImageRenderer?.images;
  if (Array.isArray(multiImages)) {
    for (const entry of multiImages) {
      const best = pickBestThumbnail(entry.backstageImageRenderer?.image);
      const url = normalizeUrl(best?.url);
      if (url) {
        media.push({
          type: "image",
          url,
          width: best?.width,
          height: best?.height,
        });
      }
    }
  } else if (renderer.backstageAttachment?.backstageImageRenderer?.image) {
    const best = pickBestThumbnail(renderer.backstageAttachment.backstageImageRenderer.image);
    const url = normalizeUrl(best?.url);
    if (url) {
      media.push({
        type: "image",
        url,
        width: best?.width,
        height: best?.height,
      });
    }
  }

  const avatarThumb = pickBestThumbnail(renderer.authorThumbnail);

  return {
    platform: "youtube",
    source: "html",
    originalUrl: link.cleanUrl,
    canonicalUrl: link.cleanUrl,
    authorName: readYtText(renderer.authorText),
    authorAvatarUrl: normalizeUrl(avatarThumb?.url),
    caption: readYtText(renderer.contentText),
    likesText: readYtText(renderer.voteCount),
    publishedText: readYtText(renderer.publishedTimeText),
    media,
    spoiler: link.spoiler,
  };
}
