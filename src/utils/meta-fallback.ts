import type { ExtractedPost } from "../types";
import type { CircuitBreaker } from "./circuit-breaker";
import type { GalleryDlExtractor } from "./gallerydl-fallback";
import type { YtDlpExtractor } from "./ytdlp-fallback";

export interface MetaCliFallbackDeps {
  ytdlp?: YtDlpExtractor;
  gallerydl?: GalleryDlExtractor;
  circuitBreaker: CircuitBreaker;
}

export async function runMetaCliFallback(
  platform: "instagram" | "facebook",
  canonicalUrl: string,
  spoiler: boolean,
  preferVideoFirst: boolean,
  deps: MetaCliFallbackDeps
): Promise<ExtractedPost | null> {
  if (deps.circuitBreaker.isOpen("meta")) {
    return null;
  }

  let attempted = false;
  const extractOptions = {
    shouldSkip: () => deps.circuitBreaker.isOpen("meta"),
    onAttempt: () => {
      attempted = true;
    },
  };

  let result: ExtractedPost | null = null;

  if (preferVideoFirst) {
    if (deps.ytdlp) {
      result = await deps.ytdlp.extract(platform, canonicalUrl, spoiler, extractOptions);
    }
    if (!result && !deps.circuitBreaker.isOpen("meta") && deps.gallerydl) {
      result = await deps.gallerydl.extract(platform, canonicalUrl, spoiler, extractOptions);
    }
  } else {
    if (deps.gallerydl) {
      result = await deps.gallerydl.extract(platform, canonicalUrl, spoiler, extractOptions);
    }
    if (!result && !deps.circuitBreaker.isOpen("meta") && deps.ytdlp) {
      result = await deps.ytdlp.extract(platform, canonicalUrl, spoiler, extractOptions);
    }
  }

  if (result) {
    deps.circuitBreaker.recordSuccess("meta");
    return result;
  }

  if (attempted && !deps.circuitBreaker.isOpen("meta")) {
    deps.circuitBreaker.recordFailure("meta");
  }

  return null;
}
