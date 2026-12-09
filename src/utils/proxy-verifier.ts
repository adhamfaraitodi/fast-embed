import type { FetchLike } from "../types";

export interface ProxyVerifierOptions {
  timeoutMs?: number;
  unhealthyCooldownMs?: number;
  fetchImpl?: FetchLike;
}

const OG_MEDIA_REGEX =
  /<meta[^>]+(?:property|name)=["'](?:og:video(?::url|:secure_url)?|og:image|twitter:player:stream)["'][^>]+content=["']https?:\/\/[^"']+["']/i;

const OG_CONTENT_FIRST_REGEX =
  /<meta[^>]+content=["']https?:\/\/[^"']+["'][^>]+(?:property|name)=["'](?:og:video(?::url|:secure_url)?|og:image|twitter:player:stream)["']/i;

const ACTIVITY_PUB_EMBED_REGEX =
  /<link[^>]+type=["']application\/activity\+json["'][^>]*>/i;

export class ProxyVerifier {
  private readonly timeoutMs: number;
  private readonly unhealthyCooldownMs: number;
  private readonly fetchImpl: FetchLike;
  private readonly unhealthyUntil = new Map<string, number>();

  constructor(options: ProxyVerifierOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 1800;
    this.unhealthyCooldownMs = options.unhealthyCooldownMs ?? 5 * 60 * 1000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private isCoolingDown(host: string): boolean {
    const until = this.unhealthyUntil.get(host);
    if (!until) return false;
    if (Date.now() >= until) {
      this.unhealthyUntil.delete(host);
      return false;
    }
    return true;
  }

  private markUnhealthy(host: string): void {
    this.unhealthyUntil.set(host, Date.now() + this.unhealthyCooldownMs);
  }

  async verify(url: string): Promise<boolean> {
    let host: string;
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      return false;
    }

    if (this.isCoolingDown(host)) {
      return false;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      const res = await this.fetchImpl(url, {
        method: "GET",
        redirect: "follow",
        signal: controller.signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
          Accept: "text/html,application/xhtml+xml",
        },
      });

      if (!res.ok) {
        if (res.status >= 500 || res.status === 429) {
          this.markUnhealthy(host);
        }
        return false;
      }

      const html = await res.text();
      return (
        OG_MEDIA_REGEX.test(html) ||
        OG_CONTENT_FIRST_REGEX.test(html) ||
        ACTIVITY_PUB_EMBED_REGEX.test(html)
      );
    } catch {
      this.markUnhealthy(host);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async pickWorkingProxy(candidates: string[]): Promise<string | null> {
    for (const candidate of candidates) {
      if (await this.verify(candidate)) {
        return candidate;
      }
    }
    return null;
  }
}
