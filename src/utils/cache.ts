import { LRUCache } from "lru-cache";
import type { OgCacheEntry } from "../types";

const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function generateShortId(length = 10): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let id = "";
  for (const byte of bytes) {
    id += BASE62[byte % BASE62.length];
  }
  return id;
}

export interface OgCacheOptions {
  max: number;
  ttlMs: number;
}

export class OgCache {
  private readonly store: LRUCache<string, OgCacheEntry>;

  constructor(options: OgCacheOptions) {
    this.store = new LRUCache<string, OgCacheEntry>({
      max: options.max,
      ttl: options.ttlMs,
    });
  }

  set(entry: OgCacheEntry): string {
    const id = generateShortId();
    this.store.set(id, entry);
    return id;
  }

  get(id: string): OgCacheEntry | undefined {
    return this.store.get(id);
  }

  get size(): number {
    return this.store.size;
  }
}
