import type { DetectedLink } from "../types";

const IGNORED_HOSTS = new Set([
  "fixupx.com",
  "fxtwitter.com",
  "vxtwitter.com",
  "fixvx.com",
  "twittpr.com",
  "tnktok.com",
  "vxtiktok.com",
  "tfxktok.com",
  "tiktxk.com",
  "a.tnktok.com",
  "d.tnktok.com",
]);

const X_HOSTS = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
]);

const TIKTOK_SHORT_HOSTS = new Set(["vt.tiktok.com", "vm.tiktok.com"]);
const TIKTOK_MAIN_HOSTS = new Set(["tiktok.com", "www.tiktok.com", "m.tiktok.com"]);

const URL_TOKEN_REGEX = /https?:\/\/[^\s<>|"')\]}]+/gi;

function isWrappedInAngleBrackets(content: string, start: number, end: number): boolean {
  return start > 0 && content[start - 1] === "<" && content[end] === ">";
}

function isWrappedInSpoiler(content: string, start: number, end: number): boolean {
  const before = content.slice(0, start);
  const after = content.slice(end);
  const lastOpen = before.lastIndexOf("||");
  if (lastOpen === -1) return false;
  const openCountBefore = (before.match(/\|\|/g) ?? []).length;
  if (openCountBefore % 2 === 0) return false;
  return after.includes("||");
}

function parseXUrl(url: URL, rawUrl: string, spoiler: boolean): DetectedLink | null {
  if (!X_HOSTS.has(url.hostname.toLowerCase())) return null;

  // Match /i/web/status/<id> or /<user>/status/<id>
  const webMatch = url.pathname.match(/^\/i\/web\/status\/(\d+)/i);
  if (webMatch?.[1]) {
    const postId = webMatch[1];
    return {
      platform: "x",
      rawUrl,
      cleanUrl: `https://x.com/i/status/${postId}`,
      spoiler,
      username: "i",
      postId,
      isShortLink: false,
    };
  }

  const userMatch = url.pathname.match(/^\/([A-Za-z0-9_]{1,30})\/status(?:es)?\/(\d+)/i);
  if (userMatch?.[1] && userMatch[2]) {
    const username = userMatch[1];
    const postId = userMatch[2];
    return {
      platform: "x",
      rawUrl,
      cleanUrl: `https://x.com/${username}/status/${postId}`,
      spoiler,
      username,
      postId,
      isShortLink: false,
    };
  }

  return null;
}

function parseTikTokUrl(url: URL, rawUrl: string, spoiler: boolean): DetectedLink | null {
  const host = url.hostname.toLowerCase();

  if (TIKTOK_SHORT_HOSTS.has(host)) {
    const codeMatch = url.pathname.match(/^\/([A-Za-z0-9_-]+)\/?$/);
    if (!codeMatch?.[1]) return null;
    return {
      platform: "tiktok",
      rawUrl,
      cleanUrl: `https://${host}/${codeMatch[1]}/`,
      spoiler,
      isShortLink: true,
    };
  }

  if (!TIKTOK_MAIN_HOSTS.has(host)) return null;

  const fullMatch = url.pathname.match(/^\/@([^/]+)\/(video|photo)\/(\d+)/i);
  if (fullMatch?.[1] && fullMatch[2] && fullMatch[3]) {
    const username = fullMatch[1];
    const kind = fullMatch[2].toLowerCase();
    const postId = fullMatch[3];
    return {
      platform: "tiktok",
      rawUrl,
      cleanUrl: `https://www.tiktok.com/@${username}/${kind}/${postId}`,
      spoiler,
      username,
      postId,
      isShortLink: false,
    };
  }

  const shortTMatch = url.pathname.match(/^\/t\/([A-Za-z0-9_-]+)\/?$/);
  if (shortTMatch?.[1]) {
    return {
      platform: "tiktok",
      rawUrl,
      cleanUrl: `https://www.tiktok.com/t/${shortTMatch[1]}/`,
      spoiler,
      isShortLink: true,
    };
  }

  const mobileVMatch = url.pathname.match(/^\/v\/(\d+)(?:\.html)?\/?$/i);
  if (mobileVMatch?.[1]) {
    const postId = mobileVMatch[1];
    return {
      platform: "tiktok",
      rawUrl,
      cleanUrl: `https://m.tiktok.com/v/${postId}.html`,
      spoiler,
      postId,
      isShortLink: true,
    };
  }

  return null;
}

export function detectLinks(content: string): DetectedLink[] {
  const results: DetectedLink[] = [];
  const seen = new Set<string>();

  for (const match of content.matchAll(URL_TOKEN_REGEX)) {
    const rawUrl = match[0];
    const start = match.index ?? 0;
    const end = start + rawUrl.length;

    if (isWrappedInAngleBrackets(content, start, end)) continue;

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      continue;
    }

    const host = parsed.hostname.toLowerCase();
    if (IGNORED_HOSTS.has(host)) continue;

    const spoiler = isWrappedInSpoiler(content, start, end);
    const detected =
      parseXUrl(parsed, rawUrl, spoiler) ?? parseTikTokUrl(parsed, rawUrl, spoiler);

    if (!detected) continue;
    if (seen.has(detected.cleanUrl)) continue;

    seen.add(detected.cleanUrl);
    results.push(detected);
  }

  return results;
}
