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
  "oginstagram.com",
  "d.oginstagram.com",
  "g.oginstagram.com",
  "zzinstagram.com",
  "hhinstagram.com",
  "uuinstagram.com",
  "kkinstagram.com",
  "ddinstagram.com",
  "vxinstagram.com",
  "eeinstagram.com",
  "instagramez.com",
  "facebed.com",
  "fxfb.com",
  "fxfacebook.com",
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
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com"]);
const INSTAGRAM_HOSTS = new Set([
  "instagram.com",
  "www.instagram.com",
  "m.instagram.com",
  "instagr.am",
  "www.instagr.am",
]);
const FACEBOOK_HOSTS = new Set([
  "facebook.com",
  "www.facebook.com",
  "m.facebook.com",
  "mbasic.facebook.com",
  "web.facebook.com",
]);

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
      kind: "post",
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
      kind: "post",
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
      kind: "share",
      isShortLink: true,
    };
  }

  if (!TIKTOK_MAIN_HOSTS.has(host)) return null;

  const fullMatch = url.pathname.match(/^\/@([^/]+)\/(video|photo)\/(\d+)/i);
  if (fullMatch?.[1] && fullMatch[2] && fullMatch[3]) {
    const username = fullMatch[1];
    const kind = fullMatch[2].toLowerCase() as "video" | "photo";
    const postId = fullMatch[3];
    return {
      platform: "tiktok",
      rawUrl,
      cleanUrl: `https://www.tiktok.com/@${username}/${kind}/${postId}`,
      spoiler,
      username,
      postId,
      kind,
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
      kind: "share",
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
      kind: "video",
      isShortLink: true,
    };
  }

  return null;
}

function parseYouTubeCommunityUrl(url: URL, rawUrl: string, spoiler: boolean): DetectedLink | null {
  if (!YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) return null;

  const postMatch = url.pathname.match(/^\/post\/([A-Za-z0-9_-]+)/);
  if (postMatch?.[1]) {
    const postId = postMatch[1];
    return {
      platform: "youtube",
      rawUrl,
      cleanUrl: `https://www.youtube.com/post/${postId}`,
      spoiler,
      postId,
      kind: "community",
      isShortLink: false,
    };
  }

  if (/\/community\/?$/i.test(url.pathname)) {
    const lb = url.searchParams.get("lb");
    if (lb && /^[A-Za-z0-9_-]+$/.test(lb)) {
      return {
        platform: "youtube",
        rawUrl,
        cleanUrl: `https://www.youtube.com/post/${lb}`,
        spoiler,
        postId: lb,
        kind: "community",
        isShortLink: false,
      };
    }
  }

  return null;
}

function parseInstagramUrl(url: URL, rawUrl: string, spoiler: boolean): DetectedLink | null {
  if (!INSTAGRAM_HOSTS.has(url.hostname.toLowerCase())) return null;

  // /share/<type>/<code...> or /share/<code...>
  const shareMatch = url.pathname.match(/^\/share\/(?:(p|reel|reels)\/)?([A-Za-z0-9_-]+)\/?/i);
  if (shareMatch?.[2]) {
    const cleanPath = shareMatch[1]
      ? `/share/${shareMatch[1].toLowerCase()}/${shareMatch[2]}`
      : `/share/${shareMatch[2]}`;
    return {
      platform: "instagram",
      rawUrl,
      cleanUrl: `https://www.instagram.com${cleanPath}`,
      spoiler,
      postId: shareMatch[2],
      kind: "share",
      isShortLink: true,
    };
  }

  // /<optional user>/(p|reel|reels|tv)/<shortcode>
  const mediaMatch = url.pathname.match(
    /^(?:\/([A-Za-z0-9._]+))?\/(p|reel|reels|tv)\/([A-Za-z0-9_-]+)\/?/i
  );
  if (mediaMatch?.[2] && mediaMatch[3]) {
    const rawKind = mediaMatch[2].toLowerCase();
    const normalizedSegment = rawKind === "reels" ? "reel" : rawKind;
    const postId = mediaMatch[3];
    const kind = normalizedSegment === "p" ? "post" : "reel";
    return {
      platform: "instagram",
      rawUrl,
      cleanUrl: `https://www.instagram.com/${normalizedSegment}/${postId}/`,
      spoiler,
      username: mediaMatch[1],
      postId,
      kind,
      isShortLink: false,
    };
  }

  return null;
}

function parseFacebookUrl(url: URL, rawUrl: string, spoiler: boolean): DetectedLink | null {
  const host = url.hostname.toLowerCase();

  if (host === "fb.watch" || host === "www.fb.watch") {
    const codeMatch = url.pathname.match(/^\/([A-Za-z0-9_-]+)\/?$/);
    if (!codeMatch?.[1]) return null;
    return {
      platform: "facebook",
      rawUrl,
      cleanUrl: `https://fb.watch/${codeMatch[1]}/`,
      spoiler,
      postId: codeMatch[1],
      kind: "share",
      isShortLink: true,
    };
  }

  if (!FACEBOOK_HOSTS.has(host)) return null;

  const shareMatch = url.pathname.match(/^\/share\/(?:([rvp])\/)?([A-Za-z0-9_-]+)\/?/i);
  if (shareMatch?.[2]) {
    const sub = shareMatch[1] ? `${shareMatch[1].toLowerCase()}/` : "";
    return {
      platform: "facebook",
      rawUrl,
      cleanUrl: `https://www.facebook.com/share/${sub}${shareMatch[2]}/`,
      spoiler,
      postId: shareMatch[2],
      kind: "share",
      isShortLink: true,
    };
  }

  const reelMatch = url.pathname.match(/^\/reel\/(\d+)\/?/i);
  if (reelMatch?.[1]) {
    return {
      platform: "facebook",
      rawUrl,
      cleanUrl: `https://www.facebook.com/reel/${reelMatch[1]}/`,
      spoiler,
      postId: reelMatch[1],
      kind: "reel",
      isShortLink: false,
    };
  }

  if (/^\/watch\/?$/i.test(url.pathname)) {
    const videoId = url.searchParams.get("v");
    if (videoId && /^\d+$/.test(videoId)) {
      return {
        platform: "facebook",
        rawUrl,
        cleanUrl: `https://www.facebook.com/watch/?v=${videoId}`,
        spoiler,
        postId: videoId,
        kind: "video",
        isShortLink: false,
      };
    }
  }

  const videosMatch = url.pathname.match(/^\/([^/]+)\/videos\/(?:[^/]+\/)?(\d+)\/?/i);
  if (videosMatch?.[1] && videosMatch[2]) {
    return {
      platform: "facebook",
      rawUrl,
      cleanUrl: `https://www.facebook.com/${videosMatch[1]}/videos/${videosMatch[2]}/`,
      spoiler,
      username: videosMatch[1],
      postId: videosMatch[2],
      kind: "video",
      isShortLink: false,
    };
  }

  const postsMatch = url.pathname.match(/^\/([^/]+)\/posts\/([A-Za-z0-9._-]+)\/?/i);
  if (postsMatch?.[1] && postsMatch[2]) {
    return {
      platform: "facebook",
      rawUrl,
      cleanUrl: `https://www.facebook.com/${postsMatch[1]}/posts/${postsMatch[2]}`,
      spoiler,
      username: postsMatch[1],
      postId: postsMatch[2],
      kind: "post",
      isShortLink: false,
    };
  }

  if (/^\/photo\/?$/i.test(url.pathname)) {
    const fbid = url.searchParams.get("fbid");
    if (fbid && /^\d+$/.test(fbid)) {
      return {
        platform: "facebook",
        rawUrl,
        cleanUrl: `https://www.facebook.com/photo/?fbid=${fbid}`,
        spoiler,
        postId: fbid,
        kind: "photo",
        isShortLink: false,
      };
    }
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
      parseXUrl(parsed, rawUrl, spoiler) ??
      parseTikTokUrl(parsed, rawUrl, spoiler) ??
      parseYouTubeCommunityUrl(parsed, rawUrl, spoiler) ??
      parseInstagramUrl(parsed, rawUrl, spoiler) ??
      parseFacebookUrl(parsed, rawUrl, spoiler);

    if (!detected) continue;
    if (seen.has(detected.cleanUrl)) continue;

    seen.add(detected.cleanUrl);
    results.push(detected);
  }

  return results;
}
