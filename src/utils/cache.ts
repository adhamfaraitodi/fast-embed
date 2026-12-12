import { LRUCache } from "lru-cache";
import type { OgCacheEntry } from "../types";
import { renderOgHtml } from "./html";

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

interface OgCacheRecord {
  entry: OgCacheEntry;
  html?: string;
}

export class OgCache {
  private readonly store: LRUCache<string, OgCacheRecord>;

  constructor(options: OgCacheOptions) {
    this.store = new LRUCache<string, OgCacheRecord>({
      max: options.max,
      ttl: options.ttlMs,
    });
  }

  set(entry: OgCacheEntry): string {
    const id = generateShortId();
    this.store.set(id, { entry });
    return id;
  }

  get(id: string): OgCacheEntry | undefined {
    return this.store.get(id)?.entry;
  }

  has(id: string): boolean {
    return this.store.has(id);
  }

  getHtml(id: string, render: (entry: OgCacheEntry) => string = renderOgHtml): string | undefined {
    const record = this.store.get(id);
    if (!record) return undefined;
    record.html ??= render(record.entry);
    return record.html;
  }

  get size(): number {
    return this.store.size;
  }
}
