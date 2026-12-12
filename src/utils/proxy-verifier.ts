import type { FetchLike } from "../types";
import { withTimeoutSignal } from "./http";

export interface ProxyVerifierOptions {
  timeoutMs?: number;
  unhealthyCooldownMs?: number;
  hedgeDelayMs?: number;
  maxHtmlBytes?: number;
  fetchImpl?: FetchLike;
}

const OG_MEDIA_REGEX =
  /<meta[^>]+(?:property|name)=["'](?:og:video(?::url|:secure_url)?|og:image|twitter:player:stream)["'][^>]+content=["']https?:\/\/[^"']+["']/i;

const OG_CONTENT_FIRST_REGEX =
  /<meta[^>]+content=["']https?:\/\/[^"']+["'][^>]+(?:property|name)=["'](?:og:video(?::url|:secure_url)?|og:image|twitter:player:stream)["']/i;

const ACTIVITY_PUB_EMBED_REGEX =
  /<link[^>]+type=["']application\/activity\+json["'][^>]*>/i;

const ALLOWED_CONTENT_TYPE_REGEX = /^(?:text\/|application\/xhtml\+xml)/i;

export class ProxyVerifier {
  private readonly timeoutMs: number;
  private readonly unhealthyCooldownMs: number;
  private readonly hedgeDelayMs: number;
  private readonly maxHtmlBytes: number;
  private readonly fetchImpl: FetchLike;
  private readonly unhealthyUntil = new Map<string, number>();

  constructor(options: ProxyVerifierOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 1800;
    this.unhealthyCooldownMs = options.unhealthyCooldownMs ?? 5 * 60 * 1000;
    this.hedgeDelayMs = options.hedgeDelayMs ?? 600;
    this.maxHtmlBytes = options.maxHtmlBytes ?? 65_536;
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

  private async readHtmlPrefix(res: Response): Promise<string> {
    if (!res.body) {
      return (await res.text()).slice(0, this.maxHtmlBytes);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let totalBytes = 0;
    let html = "";

    try {
      while (totalBytes < this.maxHtmlBytes) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;

        const remaining = this.maxHtmlBytes - totalBytes;
        const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value;
        totalBytes += chunk.byteLength;
        html += decoder.decode(chunk, { stream: true });

        if (totalBytes >= this.maxHtmlBytes) {
          await reader.cancel().catch(() => undefined);
          break;
        }
      }

      html += decoder.decode();
      return html;
    } finally {
      reader.releaseLock();
    }
  }

  async verify(
    url: string,
    parentSignal?: AbortSignal,
    timeoutMs: number = this.timeoutMs
  ): Promise<boolean> {
    let host: string;
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      return false;
    }

    if (this.isCoolingDown(host) || parentSignal?.aborted) {
      return false;
    }

    try {
      return await withTimeoutSignal(
        timeoutMs,
        async (signal) => {
          const res = await this.fetchImpl(url, {
            method: "GET",
            redirect: "follow",
            signal,
            headers: {
              "User-Agent": "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
              Accept: "text/html,application/xhtml+xml",
            },
          });

          if (!res.ok) {
            if (res.status >= 500 || res.status === 429) {
              this.markUnhealthy(host);
            }
            await res.body?.cancel().catch(() => undefined);
            return false;
          }

          const contentType = res.headers.get("content-type");
          if (contentType && !ALLOWED_CONTENT_TYPE_REGEX.test(contentType.trim())) {
            await res.body?.cancel().catch(() => undefined);
            return false;
          }

          const html = await this.readHtmlPrefix(res);
          return (
            OG_MEDIA_REGEX.test(html) ||
            OG_CONTENT_FIRST_REGEX.test(html) ||
            ACTIVITY_PUB_EMBED_REGEX.test(html)
          );
        },
        parentSignal
      );
    } catch {
      if (!parentSignal?.aborted) {
        this.markUnhealthy(host);
      }
      return false;
    }
  }

  async pickWorkingProxy(candidates: string[], timeoutMs?: number): Promise<string | null> {
    const active: string[] = [];
    for (const candidate of candidates) {
      let host: string;
      try {
        host = new URL(candidate).hostname.toLowerCase();
      } catch {
        continue;
      }
      if (!this.isCoolingDown(host)) {
        active.push(candidate);
      }
    }

    if (active.length === 0) return null;
    if (active.length === 1) {
      const only = active[0]!;
      return (await this.verify(only, undefined, timeoutMs)) ? only : null;
    }

    return new Promise<string | null>((resolve) => {
      const controllers = new Map<number, AbortController>();
      let hedgeTimer: ReturnType<typeof setTimeout> | undefined;
      let nextIndex = 0;
      let settledCount = 0;
      let done = false;

      const clearHedgeTimer = () => {
        if (hedgeTimer !== undefined) {
          clearTimeout(hedgeTimer);
          hedgeTimer = undefined;
        }
      };

      const launchNext = () => {
        if (done || nextIndex >= active.length) return;
        clearHedgeTimer();

        const idx = nextIndex++;
        const candidate = active[idx]!;
        const controller = new AbortController();
        controllers.set(idx, controller);

        if (nextIndex < active.length) {
          hedgeTimer = setTimeout(() => {
            hedgeTimer = undefined;
            launchNext();
          }, this.hedgeDelayMs);
        }

        void this.verify(candidate, controller.signal, timeoutMs).then((ok) => {
          if (done) return;

          if (ok) {
            done = true;
            clearHedgeTimer();
            for (const [otherIdx, ctrl] of controllers) {
              if (otherIdx !== idx) {
                ctrl.abort();
              }
            }
            resolve(candidate);
            return;
          }

          settledCount++;
          if (settledCount >= active.length) {
            done = true;
            clearHedgeTimer();
            resolve(null);
            return;
          }

          if (idx === nextIndex - 1 && nextIndex < active.length) {
            launchNext();
          }
        });
      };

      launchNext();
    });
  }
}
