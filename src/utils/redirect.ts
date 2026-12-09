import type { FetchLike } from "../types";

export interface ResolveRedirectOptions {
  fetchImpl?: FetchLike;
  timeoutMs: number;
  allowedHostSuffix: string;
  preserveQueryKeys?: string[];
}

export async function resolveRedirectUrl(
  shortUrl: string,
  options: ResolveRedirectOptions
): Promise<string> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);

  try {
    const res = await fetchImpl(shortUrl, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
      },
    });
    // Cancel body immediately — we only need the resolved destination URL
    await res.body?.cancel().catch(() => undefined);

    if (res.url) {
      const parsed = new URL(res.url);
      if (parsed.hostname.toLowerCase().includes(options.allowedHostSuffix)) {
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
  } catch {
    return shortUrl;
  } finally {
    clearTimeout(timer);
  }
}
