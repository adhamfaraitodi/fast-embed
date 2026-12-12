import PQueue from "p-queue";
import type { ExtractedPost, Platform } from "../types";
import { spawnWithTimeout, type CommandResult, type CommandRunner } from "./spawn";

export type { CommandResult, CommandRunner } from "./spawn";

export interface YtDlpFormat {
  url?: string;
  ext?: string;
  vcodec?: string;
  acodec?: string;
  width?: number;
  height?: number;
  filesize?: number;
  filesize_approx?: number;
}

export interface YtDlpJson {
  title?: string;
  uploader?: string;
  uploader_id?: string;
  description?: string;
  duration?: number;
  timestamp?: number;
  thumbnail?: string;
  webpage_url?: string;
  url?: string;
  width?: number;
  height?: number;
  filesize?: number;
  filesize_approx?: number;
  formats?: YtDlpFormat[];
}

export interface SelectedVideoFormat {
  url: string;
  width?: number;
  height?: number;
  sizeBytes?: number;
}

export function selectProgressiveMp4(
  info: YtDlpJson,
  maxVideoSizeBytes: number
): SelectedVideoFormat | null {
  const formats = Array.isArray(info.formats) ? info.formats : [];

  const progressive = formats.filter(
    (f) =>
      typeof f.url === "string" &&
      f.url.startsWith("http") &&
      (f.ext === "mp4" || !f.ext) &&
      f.vcodec !== "none" &&
      f.acodec !== "none"
  );

  if (progressive.length > 0) {
    const withinLimit = progressive.filter((f) => {
      const size = f.filesize ?? f.filesize_approx;
      return size === undefined || size <= maxVideoSizeBytes;
    });

    const pool = withinLimit.length > 0 ? withinLimit : progressive;
    pool.sort((a, b) => {
      const aPixels = (a.width ?? 0) * (a.height ?? 0);
      const bPixels = (b.width ?? 0) * (b.height ?? 0);
      return bPixels - aPixels;
    });

    const best = pool[0];
    if (best?.url) {
      return {
        url: best.url,
        width: best.width,
        height: best.height,
        sizeBytes: best.filesize ?? best.filesize_approx,
      };
    }
  }

  if (info.url && info.url.startsWith("http")) {
    return {
      url: info.url,
      width: info.width,
      height: info.height,
      sizeBytes: info.filesize ?? info.filesize_approx,
    };
  }

  return null;
}

export interface YtDlpExtractorOptions {
  concurrency: number;
  timeoutMs: number;
  maxVideoSizeBytes: number;
  cookiesPath?: string | null;
  runCommand?: CommandRunner;
  queue?: PQueue;
  maxPending?: number;
}

export class YtDlpExtractor {
  private readonly queue: PQueue;
  private readonly maxPending: number;
  private readonly timeoutMs: number;
  private readonly maxVideoSizeBytes: number;
  private readonly cookiesPath: string | null;
  private readonly runCommand: CommandRunner;

  constructor(options: YtDlpExtractorOptions) {
    this.queue = options.queue ?? new PQueue({ concurrency: options.concurrency });
    this.maxPending = options.maxPending ?? 10;
    this.timeoutMs = options.timeoutMs;
    this.maxVideoSizeBytes = options.maxVideoSizeBytes;
    this.cookiesPath = options.cookiesPath ?? null;
    this.runCommand =
      options.runCommand ?? ((args, timeoutMs) => spawnWithTimeout("yt-dlp", args, timeoutMs));
  }

  async extract(
    platform: Platform,
    url: string,
    spoiler: boolean,
    options?: { shouldSkip?: () => boolean; onAttempt?: () => void }
  ): Promise<ExtractedPost | null> {
    if (options?.shouldSkip?.() || this.queue.size >= this.maxPending) {
      return null;
    }

    const result = await this.queue.add(async (): Promise<ExtractedPost | null> => {
      if (options?.shouldSkip?.()) {
        return null;
      }
      options?.onAttempt?.();
      const args = [
        "--dump-json",
        "--no-download",
        "--skip-download",
        "--no-playlist",
        "--no-warnings",
      ];
      if (this.cookiesPath) {
        args.push("--cookies", this.cookiesPath);
      }
      args.push(url);

      let cmdResult: CommandResult;
      try {
        cmdResult = await this.runCommand(args, this.timeoutMs);
      } catch {
        return null;
      }

      if (cmdResult.exitCode !== 0 || !cmdResult.stdout.trim()) {
        return null;
      }

      let info: YtDlpJson;
      try {
        info = JSON.parse(cmdResult.stdout) as YtDlpJson;
      } catch {
        return null;
      }

      const selected = selectProgressiveMp4(info, this.maxVideoSizeBytes);
      if (!selected) return null;

      const oversized =
        selected.sizeBytes !== undefined && selected.sizeBytes > this.maxVideoSizeBytes;

      return {
        platform,
        source: "ytdlp",
        originalUrl: url,
        canonicalUrl: info.webpage_url ?? url,
        authorName: info.uploader,
        authorHandle: info.uploader_id,
        caption: info.description || info.title,
        createdTimestamp: info.timestamp,
        media: [
          {
            type: "video",
            url: selected.url,
            thumbnailUrl: info.thumbnail,
            width: selected.width,
            height: selected.height,
            durationSec: info.duration,
            sizeBytes: selected.sizeBytes,
            oversized: oversized || undefined,
          },
        ],
        oversizedVideo: oversized,
        spoiler,
      };
    });

    return result ?? null;
  }
}
