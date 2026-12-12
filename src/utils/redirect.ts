import type { FetchLike } from "../types";
import { withTimeoutSignal } from "./http";

export interface ResolveRedirectOptions {
  fetchImpl?: FetchLike;
  timeoutMs: number;
  allowedHostSuffix: string | string[];
  preserveQueryKeys?: string[];
}

const LOGIN_OR_SHIM_PATH_REGEX =
  /^\/(?:accounts\/login|login(?:\.php)?|checkpoint|l\.php)(?:\/|$)/i;

function matchesAllowedHost(hostname: string, allowed: string | string[]): boolean {
  const lower = hostname.toLowerCase();
  const suffixes = Array.isArray(allowed) ? allowed : [allowed];
  return suffixes.some((suffix) => {
    const clean = suffix.toLowerCase();
    return lower === clean || lower.endsWith(`.${clean}`);
  });
}

export async function resolveRedirectUrl(
  shortUrl: string,
  options: ResolveRedirectOptions
): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;

  try {
    return await withTimeoutSignal(options.timeoutMs, async (signal) => {
      const res = await fetchImpl(shortUrl, {
        method: "GET",
        redirect: "follow",
        signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
        },
      });
      // Cancel body immediately — we only need the resolved destination URL
      await res.body?.cancel().catch(() => undefined);

      if (res.url) {
        let parsed = new URL(res.url);
        if (matchesAllowedHost(parsed.hostname, options.allowedHostSuffix)) {
          if (LOGIN_OR_SHIM_PATH_REGEX.test(parsed.pathname)) {
            const nextParam = parsed.searchParams.get("next") ?? parsed.searchParams.get("u");
            if (!nextParam) return shortUrl;
            try {
              const unwrapped = new URL(nextParam, parsed.origin);
              if (
                !matchesAllowedHost(unwrapped.hostname, options.allowedHostSuffix) ||
                LOGIN_OR_SHIM_PATH_REGEX.test(unwrapped.pathname)
              ) {
                return shortUrl;
              }
              parsed = unwrapped;
            } catch {
              return shortUrl;
            }
          }

          const preserved = new URLSearchParams();
          for (const key of options.preserveQueryKeys ?? []) {
            const val = parsed.searchParams.get(key);
            if (val) preserved.set(key, val);
          }
          parsed.search = preserved.toString() ? `?${preserved.toString()}` : "";
          parsed.hash = "";
          return parsed.toString();
        }
      }
      return shortUrl;
    });
  } catch {
    return shortUrl;
  }
}
