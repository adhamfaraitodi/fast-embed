import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SectionBuilder,
  TextDisplayBuilder,
  ThumbnailBuilder,
  type MessageReplyOptions,
} from "discord.js";
import type { ExtractedPost, MediaItem, Platform } from "../types";
import type { OgCache } from "../utils/cache";

const PLATFORM_META: Record<
  Platform,
  { label: string; siteName: string; colorHex: string; colorInt: number }
> = {
  x: { label: "X", siteName: "X (fast-embed)", colorHex: "#1DA1F2", colorInt: 0x1da1f2 },
  tiktok: {
    label: "TikTok",
    siteName: "TikTok (fast-embed)",
    colorHex: "#00F2EA",
    colorInt: 0x00f2ea,
  },
  youtube: {
    label: "YouTube",
    siteName: "YouTube Community (fast-embed)",
    colorHex: "#FF0000",
    colorInt: 0xff0000,
  },
  instagram: {
    label: "Instagram",
    siteName: "Instagram (fast-embed)",
    colorHex: "#E1306C",
    colorInt: 0xe1306c,
  },
  facebook: {
    label: "Facebook",
    siteName: "Facebook (fast-embed)",
    colorHex: "#1877F2",
    colorInt: 0x1877f2,
  },
};

function safeMentions(): MessageReplyOptions["allowedMentions"] {
  return { parse: [], repliedUser: false };
}

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1)}…`;
}

function isValidHttpUrl(url?: string): url is string {
  if (!url || url.length > 2_048) return false;
  return /^https?:\/\/\S+$/i.test(url);
}

function isDirectGalleryMediaItem(item: MediaItem): boolean {
  if (!isValidHttpUrl(item.url)) return false;
  if (item.type === "image") return true;
  try {
    const pathname = new URL(item.url).pathname;
    return /\.(?:mp4|mov|webm)$/i.test(pathname);
  } catch {
    return false;
  }
}

function formatDuration(seconds?: number): string | null {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function formatSizeMb(bytes?: number): string | null {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatAuthorHeader(post: ExtractedPost): string {
  const parts: string[] = [];
  if (post.authorName && post.authorHandle) {
    parts.push(`**${post.authorName}** (@${post.authorHandle})`);
  } else if (post.authorName) {
    parts.push(`**${post.authorName}**`);
  } else if (post.authorHandle) {
    parts.push(`**@${post.authorHandle}**`);
  } else {
    parts.push(`**${PLATFORM_META[post.platform].label}**`);
  }

  if (post.createdTimestamp) {
    parts.push(`<t:${post.createdTimestamp}:R>`);
  } else if (post.publishedText) {
    parts.push(post.publishedText);
  }

  return parts.join(" • ");
}

function formatStatsFooter(post: ExtractedPost): string | null {
  const stats: string[] = [];
  if (post.likesText) {
    stats.push(`❤️ ${post.likesText}`);
  }
  if (post.repostsText) {
    stats.push(`🔁 ${post.repostsText}`);
  }
  return stats.length > 0 ? `-# ${stats.join("  •  ")}` : null;
}

function appendHeaderSection(
  container: ContainerBuilder,
  textLines: string,
  avatarUrl?: string
): void {
  if (isValidHttpUrl(avatarUrl)) {
    container.addSectionComponents(
      new SectionBuilder()
        .addTextDisplayComponents(new TextDisplayBuilder().setContent(textLines))
        .setThumbnailAccessory(new ThumbnailBuilder().setURL(avatarUrl))
    );
  } else {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(textLines));
  }
}

function appendFooterAndLinkButton(
  container: ContainerBuilder,
  statsFooter: string | null,
  label: string,
  url: string
): void {
  if (statsFooter) {
    container.addTextDisplayComponents(new TextDisplayBuilder().setContent(statsFooter));
  }

  container.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url)
    )
  );
}

function buildFallbackProxyUrl(post: ExtractedPost): string {
  if (post.platform === "x") {
    return post.originalUrl.replace(
      /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com/i,
      "https://fixupx.com"
    );
  }
  try {
    const parsed = new URL(post.canonicalUrl);
    if (post.platform === "tiktok") return `https://tnktok.com${parsed.pathname}`;
    if (post.platform === "instagram") return `https://oginstagram.com${parsed.pathname}`;
    if (post.platform === "facebook") return `https://facebed.com${parsed.pathname}${parsed.search}`;
  } catch {
    // fall through
  }
  return post.originalUrl;
}

export interface FormatterContext {
  cache: OgCache;
  publicUrl: string | null;
}

export function buildReplyPayload(
  post: ExtractedPost,
  ctx: FormatterContext
): MessageReplyOptions {
  const meta = PLATFORM_META[post.platform];
  const timestampSuffix = post.createdTimestamp ? ` • <t:${post.createdTimestamp}:R>` : "";
  const statsFooter = formatStatsFooter(post);

  // 1. Proxy fallback path
  if (post.source === "proxy" && post.proxyUrl) {
    const content = post.spoiler
      ? `||${post.proxyUrl}||\n↳ [${meta.label}](<${post.originalUrl}>)`
      : `[↳](${post.proxyUrl}) [${meta.label}](<${post.originalUrl}>)`;

    return {
      content,
      allowedMentions: safeMentions(),
    };
  }

  const isItemOversized = (m: MediaItem): boolean =>
    Boolean(m.oversized || (post.oversizedVideo && (m.type === "video" || m.type === "gif")));
  const playableMedia = post.media.filter((m) => !isItemOversized(m));
  const oversizedVideo = post.media.find(
    (m) => (m.type === "video" || m.type === "gif") && isItemOversized(m)
  );

  // 2. Smart Size Guard: video too large for Discord's inline player
  if (oversizedVideo && playableMedia.length === 0) {
    const infoBits = [
      formatDuration(oversizedVideo.durationSec),
      formatSizeMb(oversizedVideo.sizeBytes),
    ].filter((v): v is string => Boolean(v));

    const warningLine =
      infoBits.length > 0
        ? `-# Video terlalu besar untuk diputar langsung di Discord (${infoBits.join(" • ")})`
        : `-# Video terlalu besar untuk diputar langsung di Discord`;

    const textLines = [
      formatAuthorHeader(post),
      post.caption ? truncate(post.caption, 400) : null,
      warningLine,
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n");

    const container = new ContainerBuilder().setAccentColor(meta.colorInt);
    appendHeaderSection(container, textLines, post.authorAvatarUrl);

    if (isValidHttpUrl(oversizedVideo.thumbnailUrl)) {
      container.addMediaGalleryComponents(
        new MediaGalleryBuilder().addItems(
          new MediaGalleryItemBuilder()
            .setURL(oversizedVideo.thumbnailUrl)
            .setSpoiler(post.spoiler)
        )
      );
    }

    appendFooterAndLinkButton(container, statsFooter, `Watch on ${meta.label}`, post.originalUrl);

    return {
      flags: MessageFlags.IsComponentsV2,
      components: [container],
      allowedMentions: safeMentions(),
    };
  }

  // 3. Extensionless CDN video streams -> Zero-Storage OpenGraph Bridge (/v/:id)
  const firstPlayableVideo = playableMedia.find((m) => m.type === "video" || m.type === "gif");
  if (firstPlayableVideo && !isDirectGalleryMediaItem(firstPlayableVideo)) {
    if (ctx.publicUrl) {
      const title = post.authorName
        ? post.authorHandle
          ? `${post.authorName} (@${post.authorHandle})`
          : post.authorName
        : meta.label;

      const shortId = ctx.cache.set({
        platform: post.platform,
        title,
        description: post.caption ? truncate(post.caption, 300) : `Watch on ${meta.label}`,
        originalUrl: post.originalUrl,
        videoUrl: firstPlayableVideo.url,
        videoType: "video/mp4",
        imageUrl: firstPlayableVideo.thumbnailUrl,
        width: firstPlayableVideo.width,
        height: firstPlayableVideo.height,
        siteName: meta.siteName,
        themeColor: meta.colorHex,
      });

      const bridgeUrl = `${ctx.publicUrl}/v/${shortId}`;
      const content = post.spoiler
        ? `||${bridgeUrl}||\n↳ [${meta.label}](<${post.originalUrl}>)${timestampSuffix}`
        : `[↳](${bridgeUrl}) [${meta.label}](<${post.originalUrl}>)${timestampSuffix}`;

      return {
        content,
        allowedMentions: safeMentions(),
      };
    }

    const proxyUrl = buildFallbackProxyUrl(post);
    const content = post.spoiler
      ? `||${proxyUrl}||\n↳ [${meta.label}](<${post.originalUrl}>)${timestampSuffix}`
      : `[↳](${proxyUrl}) [${meta.label}](<${post.originalUrl}>)${timestampSuffix}`;

    return {
      content,
      allowedMentions: safeMentions(),
    };
  }

  // 4. Unified Discord Components V2 Card (Direct .mp4 Video / GIF / Photo / Carousel / Community)
  const galleryItems = playableMedia.filter(isDirectGalleryMediaItem).slice(0, 10);
  const textLines = [
    formatAuthorHeader(post),
    post.caption ? truncate(post.caption, 600) : null,
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n");

  const container = new ContainerBuilder().setAccentColor(meta.colorInt);
  appendHeaderSection(container, textLines, post.authorAvatarUrl);

  if (galleryItems.length > 0) {
    const gallery = new MediaGalleryBuilder().addItems(
      ...galleryItems.map((mediaItem) => {
        const item = new MediaGalleryItemBuilder()
          .setURL(mediaItem.url)
          .setSpoiler(post.spoiler);
        if (mediaItem.altText) {
          item.setDescription(truncate(mediaItem.altText, 256));
        }
        return item;
      })
    );
    container.addMediaGalleryComponents(gallery);
  }

  appendFooterAndLinkButton(container, statsFooter, `Open on ${meta.label}`, post.originalUrl);

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: safeMentions(),
  };
}
