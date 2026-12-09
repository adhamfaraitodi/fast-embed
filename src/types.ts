export type Platform = "x" | "tiktok";

export type FetchLike = (
  input: string | URL | Request,
  init?: RequestInit
) => Promise<Response>;

export interface DetectedLink {
  platform: Platform;
  rawUrl: string;
  cleanUrl: string;
  spoiler: boolean;
  /** Platform-specific parsed parts */
  username?: string;
  postId?: string;
  isShortLink?: boolean;
}

export interface MediaItem {
  type: "image" | "video" | "gif";
  url: string;
  thumbnailUrl?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  sizeBytes?: number;
  altText?: string;
}

export interface ExtractedPost {
  platform: Platform;
  source: "api" | "proxy" | "ytdlp";
  originalUrl: string;
  canonicalUrl: string;
  authorName?: string;
  authorHandle?: string;
  caption?: string;
  createdTimestamp?: number;
  media: MediaItem[];
  /** Present when resolved via an external verified embed proxy */
  proxyUrl?: string;
  /** True when the video exceeds Discord's safe playback size guard */
  oversizedVideo?: boolean;
  spoiler: boolean;
}

export interface OgCacheEntry {
  platform: Platform;
  title: string;
  description: string;
  originalUrl: string;
  videoUrl?: string;
  videoType?: string;
  imageUrl?: string;
  width?: number;
  height?: number;
  siteName: string;
  themeColor: string;
}

export interface AppConfig {
  discordToken: string;
  publicUrl: string | null;
  port: number;
  cacheTtlMs: number;
  cacheMaxItems: number;
  maxVideoSizeBytes: number;
  fetchTimeoutMs: number;
  proxyTimeoutMs: number;
  ytdlpTimeoutMs: number;
  ytdlpConcurrency: number;
}
