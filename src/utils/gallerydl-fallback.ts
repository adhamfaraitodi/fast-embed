import PQueue from "p-queue";
import type { ExtractedPost, MediaItem, Platform } from "../types";
import type { CommandResult, CommandRunner } from "./ytdlp-fallback";

export interface ParsedGalleryDl {
  authorName?: string;
  authorHandle?: string;
  caption?: string;
  media: MediaItem[];
}

export function parseGalleryDlJson(stdout: string): ParsedGalleryDl | null {
  let rows: unknown;
  try {
    rows = JSON.parse(stdout);
  } catch {
    return null;
  }

  if (!Array.isArray(rows)) return null;

  let authorName: string | undefined;
  let authorHandle: string | undefined;
  let caption: string | undefined;
  const media: MediaItem[] = [];

  for (const row of rows) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const tag = row[0];

    if (tag === 2 && typeof row[1] === "object" && row[1] !== null) {
      const meta = row[1] as Record<string, unknown>;
      if (typeof meta.fullname === "string" && meta.fullname.trim()) {
        authorName = meta.fullname.trim();
      }
      if (typeof meta.username === "string" && meta.username.trim()) {
        authorHandle = meta.username.trim();
      }
      if (typeof meta.description === "string" && meta.description.trim()) {
        caption = meta.description.trim();
      }
    }

    if (tag === 3 && typeof row[1] === "string" && row[1].startsWith("http")) {
      const url = row[1];
      const meta = (typeof row[2] === "object" && row[2] !== null ? row[2] : {}) as Record<
        string,
        unknown
      >;
      if (!authorName && typeof meta.fullname === "string" && meta.fullname.trim()) {
        authorName = meta.fullname.trim();
      }
      if (!authorHandle && typeof meta.username === "string" && meta.username.trim()) {
        authorHandle = meta.username.trim();
      }
      if (!caption && typeof meta.description === "string" && meta.description.trim()) {
        caption = meta.description.trim();
      }

      const ext = typeof meta.extension === "string" ? meta.extension.toLowerCase() : "";
      const isVideo = ext === "mp4" || /\.mp4(?:[?#]|$)/i.test(url);

      media.push({
        type: isVideo ? "video" : "image",
        url,
        width: typeof meta.width === "number" ? meta.width : undefined,
        height: typeof meta.height === "number" ? meta.height : undefined,
      });
    }
  }

  if (media.length === 0) return null;

  return {
    authorName,
    authorHandle,
    caption,
    media: media.slice(0, 10),
  };
}

async function defaultGalleryDlRunner(args: string[], timeoutMs: number): Promise<CommandResult> {
  const proc = Bun.spawn(["gallery-dl", ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });

  const timeout = setTimeout(() => {
    try {
      proc.kill();
    } catch {
      // ignore if already exited
    }
  }, timeoutMs);

  try {
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    return { exitCode, stdout, stderr };
  } finally {
    clearTimeout(timeout);
  }
}

export interface GalleryDlExtractorOptions {
  concurrency: number;
  timeoutMs: number;
  cookiesPath?: string | null;
  runCommand?: CommandRunner;
}

export class GalleryDlExtractor {
  private readonly queue: PQueue;
  private readonly timeoutMs: number;
  private readonly cookiesPath: string | null;
  private readonly runCommand: CommandRunner;

  constructor(options: GalleryDlExtractorOptions) {
    this.queue = new PQueue({ concurrency: options.concurrency });
    this.timeoutMs = options.timeoutMs;
    this.cookiesPath = options.cookiesPath ?? null;
    this.runCommand = options.runCommand ?? defaultGalleryDlRunner;
  }

  async extract(
    platform: Platform,
    url: string,
    spoiler: boolean
  ): Promise<ExtractedPost | null> {
    const result = await this.queue.add(async (): Promise<ExtractedPost | null> => {
      // --dump-json prints metadata JSON only and never downloads files to disk
      const args = ["--dump-json", "--range", "1-10"];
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

      const parsed = parseGalleryDlJson(cmdResult.stdout);
      if (!parsed) return null;

      return {
        platform,
        source: "gallerydl",
        originalUrl: url,
        canonicalUrl: url,
        authorName: parsed.authorName,
        authorHandle: parsed.authorHandle,
        caption: parsed.caption,
        media: parsed.media,
        spoiler,
      };
    });

    return result ?? null;
  }
}
