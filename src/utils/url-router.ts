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
  "vxfacebook.com",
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
  "web.instagram.com",
  "mobile.instagram.com",
  "instagr.am",
  "www.instagr.am",
]);
const INSTAGRAM_RESERVED_USERS = new Set([
  "stories",
  "explore",
  "accounts",
  "direct",
  "share",
  "reels",
  "reel",
  "p",
  "tv",
  "clips",
  "video",
  "videos",
  "about",
  "legal",
  "developer",
]);
const INSTAGRAM_NON_SHORTCODES = new Set(["audio"]);

const FACEBOOK_HOSTS = new Set([
  "facebook.com",
  "www.facebook.com",
  "m.facebook.com",
  "mbasic.facebook.com",
  "web.facebook.com",
  "mobile.facebook.com",
  "touch.facebook.com",
  "mtouch.facebook.com",
  "free.facebook.com",
  "d.facebook.com",
  "business.facebook.com",
  "fb.com",
  "www.fb.com",
  "m.fb.com",
]);
const FACEBOOK_RESERVED_USERS = new Set([
  "groups",
  "events",
  "share",
  "watch",
  "marketplace",
  "gaming",
  "plugins",
  "login",
  "dialog",
  "hashtag",
  "pages",
  "help",
  "privacy",
  "policies",
]);
const SHIM_HOSTS = new Set(["l.instagram.com", "l.facebook.com", "lm.facebook.com"]);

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

function unwrapWrapperUrl(url: URL): URL {
  const host = url.hostname.toLowerCase();
  let candidate: string | null = null;

  if (SHIM_HOSTS.has(host) || (FACEBOOK_HOSTS.has(host) && /^\/l\.php\/?$/i.test(url.pathname))) {
    candidate = url.searchParams.get("u");
  } else if (
    FACEBOOK_HOSTS.has(host) &&
    /^\/plugins\/(?:video|post)\.php\/?$/i.test(url.pathname)
  ) {
    candidate = url.searchParams.get("href");
  }

  if (candidate && /^https?:\/\//i.test(candidate)) {
    try {
      return new URL(candidate);
    } catch {
      return url;
    }
  }
  return url;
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
  const shareMatch = url.pathname.match(
    /^\/share\/(?:(p|reel|reels|tv|v|video|videos|clips)\/)?([A-Za-z0-9_-]+)\/?/i
  );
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

  // /reels/videos/<shortcode>
  const reelsVideosMatch = url.pathname.match(/^\/reels\/videos\/([A-Za-z0-9_-]+)(?:\/|$)/i);
  if (reelsVideosMatch?.[1]) {
    const postId = reelsVideosMatch[1];
    if (INSTAGRAM_NON_SHORTCODES.has(postId.toLowerCase())) return null;
    return {
      platform: "instagram",
      rawUrl,
      cleanUrl: `https://www.instagram.com/reel/${postId}/`,
      spoiler,
      postId,
      kind: "reel",
      isShortLink: false,
    };
  }

  // /<optional user>/(p|reel|reels|tv|clips|video|videos)/<shortcode>
  const mediaMatch = url.pathname.match(
    /^(?:\/([A-Za-z0-9._]+))?\/(p|reel|reels|tv|clips|video|videos)\/([A-Za-z0-9_-]+)(?:\/|$)/i
  );
  if (mediaMatch?.[2] && mediaMatch[3]) {
    const maybeUser = mediaMatch[1];
    if (maybeUser && INSTAGRAM_RESERVED_USERS.has(maybeUser.toLowerCase())) {
      return null;
    }
    const postId = mediaMatch[3];
    if (INSTAGRAM_NON_SHORTCODES.has(postId.toLowerCase())) {
      return null;
    }

    const rawKind = mediaMatch[2].toLowerCase();
    const normalizedSegment = rawKind === "p" ? "p" : rawKind === "tv" ? "tv" : "reel";
    const kind =
      rawKind === "p"
        ? "post"
        : rawKind === "tv" || rawKind === "video" || rawKind === "videos"
          ? "video"
          : "reel";

    return {
      platform: "instagram",
      rawUrl,
      cleanUrl: `https://www.instagram.com/${normalizedSegment}/${postId}/`,
      spoiler,
      username: maybeUser,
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
    const codeMatch = url.pathname.match(/^\/(?:([A-Za-z0-9._-]+)\/)?([A-Za-z0-9_-]+)\/?$/);
    if (!codeMatch?.[2]) return null;
    const prefix = codeMatch[1] ? `${codeMatch[1]}/` : "";
    return {
      platform: "facebook",
      rawUrl,
      cleanUrl: `https://fb.watch/${prefix}${codeMatch[2]}/`,
      spoiler,
      postId: codeMatch[2],
      kind: "share",
      isShortLink: true,
    };
  }

  if (host === "fb.gg" || host === "www.fb.gg") {
    const ggMatch = url.pathname.match(/^\/v\/([A-Za-z0-9_-]+)\/?$/i);
    if (!ggMatch?.[1]) return null;
    const id = ggMatch[1];
    if (/^\d+$/.test(id)) {
      return {
        platform: "facebook",
        rawUrl,
        cleanUrl: `https://www.facebook.com/watch/?v=${id}`,
        spoiler,
        postId: id,
        kind: "video",
        isShortLink: false,
      };
    }
    return {
      platform: "facebook",
      rawUrl,
      cleanUrl: `https://fb.gg/v/${id}/`,
      spoiler,
      postId: id,
      kind: "share",
      isShortLink: true,
    };
  }

  if (!FACEBOOK_HOSTS.has(host)) return null;

  // 1. /share/<sub?>/<code>
  const shareMatch = url.pathname.match(
    /^\/share\/(?:(r|v|p|reel|reels|video|videos|post|posts)\/)?([A-Za-z0-9._-]+)\/?/i
  );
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

  // 2. /groups/<group>/(videos|posts|permalink|?multi_permalinks=)
  if (/^\/groups\//i.test(url.pathname)) {
    const groupVideosMatch = url.pathname.match(
      /^\/groups\/([A-Za-z0-9._-]+)\/videos\/(?:[^/]+\/)*(\d+)\/?/i
    );
    if (groupVideosMatch?.[1] && groupVideosMatch[2]) {
      return {
        platform: "facebook",
        rawUrl,
        cleanUrl: `https://www.facebook.com/groups/${groupVideosMatch[1]}/videos/${groupVideosMatch[2]}/`,
        spoiler,
        postId: groupVideosMatch[2],
        kind: "video",
        isShortLink: false,
      };
    }

    const groupPostsMatch = url.pathname.match(
      /^\/groups\/([A-Za-z0-9._-]+)\/(posts|permalink)\/([A-Za-z0-9._-]+)\/?/i
    );
    if (groupPostsMatch?.[1] && groupPostsMatch[2] && groupPostsMatch[3]) {
      const seg = groupPostsMatch[2].toLowerCase();
      return {
        platform: "facebook",
        rawUrl,
        cleanUrl: `https://www.facebook.com/groups/${groupPostsMatch[1]}/${seg}/${groupPostsMatch[3]}/`,
        spoiler,
        postId: groupPostsMatch[3],
        kind: "post",
        isShortLink: false,
      };
    }

    const groupRootMatch = url.pathname.match(/^\/groups\/([A-Za-z0-9._-]+)\/?$/i);
    if (groupRootMatch?.[1]) {
      const multiId = url.searchParams.get("multi_permalinks")?.split(",")[0]?.trim();
      if (multiId && /^[A-Za-z0-9._-]+$/.test(multiId)) {
        return {
          platform: "facebook",
          rawUrl,
          cleanUrl: `https://www.facebook.com/groups/${groupRootMatch[1]}/posts/${multiId}/`,
          spoiler,
          postId: multiId,
          kind: "post",
          isShortLink: false,
        };
      }
    }

    return null;
  }

  // 3. /reel/<id>, /reels/<id>, /<user>/reel/<id>, /<user>/reels/<id>
  const reelMatch = url.pathname.match(/^(?:\/([A-Za-z0-9._-]+))?\/reels?\/([A-Za-z0-9._-]+)\/?/i);
  if (reelMatch?.[2]) {
    const maybeUser = reelMatch[1];
    if (!maybeUser || !FACEBOOK_RESERVED_USERS.has(maybeUser.toLowerCase())) {
      return {
        platform: "facebook",
        rawUrl,
        cleanUrl: `https://www.facebook.com/reel/${reelMatch[2]}/`,
        spoiler,
        username: maybeUser,
        postId: reelMatch[2],
        kind: "reel",
        isShortLink: false,
      };
    }
  }

  // 4. /watch(?:/live)?/?v=<id>, /<page>/watch/?v=<id>, /video.php?v|id=<id>, /videos/<id>, /watch/<slug>/<id>
  const isWatchQueryPath =
    /^\/(?:[A-Za-z0-9._-]+\/)?watch(?:\/live)?\/?$/i.test(url.pathname) ||
    /^\/(?:video\/)?video\.php\/?$/i.test(url.pathname);
  if (isWatchQueryPath) {
    const videoId =
      url.searchParams.get("v") ??
      (/video\.php\/?$/i.test(url.pathname) ? url.searchParams.get("id") : null);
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

  const rootVideoMatch = url.pathname.match(/^\/(?:videos|watch\/[^/]+)\/(\d+)\/?/i);
  if (rootVideoMatch?.[1]) {
    return {
      platform: "facebook",
      rawUrl,
      cleanUrl: `https://www.facebook.com/watch/?v=${rootVideoMatch[1]}`,
      spoiler,
      postId: rootVideoMatch[1],
      kind: "video",
      isShortLink: false,
    };
  }

  // 5. /<page>/videos/(?:<slug_or_vb>/)*<id>
  const videosMatch = url.pathname.match(/^\/([A-Za-z0-9._-]+)\/videos\/(?:[^/]+\/)*(\d+)\/?/i);
  if (videosMatch?.[1] && videosMatch[2]) {
    if (!FACEBOOK_RESERVED_USERS.has(videosMatch[1].toLowerCase())) {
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
  }

  // 6. /story.php & /permalink.php (?story_fbid=...&id=...)
  if (/^\/(?:story|permalink)\.php\/?$/i.test(url.pathname)) {
    const storyFbid = url.searchParams.get("story_fbid");
    const actorId = url.searchParams.get("id");
    if (storyFbid && /^[A-Za-z0-9._-]+$/.test(storyFbid)) {
      const hasActor = Boolean(actorId && /^[A-Za-z0-9._-]+$/.test(actorId));
      const query = hasActor
        ? `story_fbid=${storyFbid}&id=${actorId}`
        : `story_fbid=${storyFbid}`;
      return {
        platform: "facebook",
        rawUrl,
        cleanUrl: `https://www.facebook.com/permalink.php?${query}`,
        spoiler,
        username: hasActor ? (actorId ?? undefined) : undefined,
        postId: storyFbid,
        kind: "post",
        isShortLink: false,
      };
    }
  }

  // 7. /events/<event_id>/permalink/<post_id>
  const eventPostMatch = url.pathname.match(/^\/events\/(\d+)\/permalink\/([A-Za-z0-9._-]+)\/?/i);
  if (eventPostMatch?.[1] && eventPostMatch[2]) {
    return {
      platform: "facebook",
      rawUrl,
      cleanUrl: `https://www.facebook.com/events/${eventPostMatch[1]}/permalink/${eventPostMatch[2]}/`,
      spoiler,
      postId: eventPostMatch[2],
      kind: "post",
      isShortLink: false,
    };
  }

  // 8. /<page_or_user>/(posts|permalink)/(?:<seo_slug>/)*<post_id>
  const postsMatch = url.pathname.match(
    /^\/([A-Za-z0-9._-]+)\/(?:posts|permalink)\/(?:[^/]+\/)*([A-Za-z0-9._-]+)\/?$/i
  );
  if (postsMatch?.[1] && postsMatch[2]) {
    if (!FACEBOOK_RESERVED_USERS.has(postsMatch[1].toLowerCase())) {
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
  }

  // 9. /photo(?:\.php)?/?fbid=<id> & /<page>/photos/(?:<album>/)?<id>
  if (/^\/photo(?:\.php)?\/?$/i.test(url.pathname)) {
    const fbid = url.searchParams.get("fbid");
    if (fbid && /^[A-Za-z0-9._-]+$/.test(fbid)) {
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

  const pagePhotosMatch = url.pathname.match(
    /^\/([A-Za-z0-9._-]+)\/photos\/(?:([A-Za-z0-9._-]+)\/)?(\d+|pfbid[A-Za-z0-9._-]+)\/?/i
  );
  if (pagePhotosMatch?.[1] && pagePhotosMatch[3]) {
    if (!FACEBOOK_RESERVED_USERS.has(pagePhotosMatch[1].toLowerCase())) {
      const albumPrefix = pagePhotosMatch[2] ? `${pagePhotosMatch[2]}/` : "";
      return {
        platform: "facebook",
        rawUrl,
        cleanUrl: `https://www.facebook.com/${pagePhotosMatch[1]}/photos/${albumPrefix}${pagePhotosMatch[3]}/`,
        spoiler,
        username: pagePhotosMatch[1],
        postId: pagePhotosMatch[3],
        kind: "photo",
        isShortLink: false,
      };
    }
  }

  return null;
}

export function detectLinks(content: string): DetectedLink[] {
  if (!content.includes("://")) return [];

  const results: DetectedLink[] = [];
  const seen = new Set<string>();

  for (const match of content.matchAll(URL_TOKEN_REGEX)) {
    const rawMatch = match[0];
    const start = match.index ?? 0;
    const rawEnd = start + rawMatch.length;

    if (isWrappedInAngleBrackets(content, start, rawEnd)) continue;

    const rawUrl = rawMatch.replace(/[.,!?;:]+$/, "");
    if (!rawUrl) continue;
    const end = start + rawUrl.length;

    let parsed: URL;
    try {
      parsed = unwrapWrapperUrl(new URL(rawUrl));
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
