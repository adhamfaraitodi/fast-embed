import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  TextDisplayBuilder,
  type MessageReplyOptions,
} from "discord.js";
import type { ExtractedPost, Platform } from "../types";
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
};

const SAFE_MENTIONS = { parse: [] as const, repliedUser: false };

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1)}…`;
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
  }
  return parts.join(" • ");
}

function buildFallbackProxyUrl(post: ExtractedPost): string {
  if (post.platform === "x") {
    return post.originalUrl.replace(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com/i, "https://fixupx.com");
  }
  try {
    const parsed = new URL(post.canonicalUrl);
    return `https://tnktok.com${parsed.pathname}`;
  } catch {
    return post.originalUrl;
  }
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

  // 1. Proxy fallback path
  if (post.source === "proxy" && post.proxyUrl) {
    const content = post.spoiler
      ? `||${post.proxyUrl}||\n↳ [${meta.label}](<${post.originalUrl}>)`
      : `[ ](${post.proxyUrl})↳ [${meta.label}](<${post.originalUrl}>)`;

    return {
      content,
      allowedMentions: { parse: [], repliedUser: false },
    };
  }

  const firstVideo = post.media.find((m) => m.type === "video" || m.type === "gif");

  // 2. Smart Size Guard: video too large for Discord's inline player
  if (firstVideo && post.oversizedVideo) {
    const infoBits = [
      formatDuration(firstVideo.durationSec),
      formatSizeMb(firstVideo.sizeBytes),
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

    const container = new ContainerBuilder()
      .setAccentColor(meta.colorInt)
      .addTextDisplayComponents(new TextDisplayBuilder().setContent(textLines));

    if (firstVideo.thumbnailUrl) {
      container.addMediaGalleryComponents(
        new MediaGalleryBuilder().addItems(
          new MediaGalleryItemBuilder()
            .setURL(firstVideo.thumbnailUrl)
            .setSpoiler(post.spoiler)
        )
      );
    }

    container.addActionRowComponents(
      new ActionRowBuilder<ButtonBuilder>().addComponents(
        new ButtonBuilder()
          .setStyle(ButtonStyle.Link)
          .setLabel(`Watch on ${meta.label}`)
          .setURL(post.originalUrl)
      )
    );

    return {
      flags: MessageFlags.IsComponentsV2,
      components: [container],
      allowedMentions: { parse: [...SAFE_MENTIONS.parse], repliedUser: SAFE_MENTIONS.repliedUser },
    };
  }

  // 3. Video / GIF via Zero-Storage OpenGraph Bridge (direct CDN pointer)
  if (firstVideo) {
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
        videoUrl: firstVideo.url,
        videoType: "video/mp4",
        imageUrl: firstVideo.thumbnailUrl,
        width: firstVideo.width,
        height: firstVideo.height,
        siteName: meta.siteName,
        themeColor: meta.colorHex,
      });

      const bridgeUrl = `${ctx.publicUrl}/v/${shortId}`;
      const content = post.spoiler
        ? `||${bridgeUrl}||\n↳ [${meta.label}](<${post.originalUrl}>)${timestampSuffix}`
        : `[ ](${bridgeUrl})↳ [${meta.label}](<${post.originalUrl}>)${timestampSuffix}`;

      return {
        content,
        allowedMentions: { parse: [], repliedUser: false },
      };
    }

    // Local dev fallback when PUBLIC_URL is not configured yet
    const proxyUrl = buildFallbackProxyUrl(post);
    const content = post.spoiler
      ? `||${proxyUrl}||\n↳ [${meta.label}](<${post.originalUrl}>)${timestampSuffix}`
      : `[ ](${proxyUrl})↳ [${meta.label}](<${post.originalUrl}>)${timestampSuffix}`;

    return {
      content,
      allowedMentions: { parse: [], repliedUser: false },
    };
  }

  // 4. Image / Carousel / Text Post via Discord Components V2
  const images = post.media.filter((m) => m.type === "image").slice(0, 10);
  const textLines = [
    formatAuthorHeader(post),
    post.caption ? truncate(post.caption, 600) : null,
  ]
    .filter((line): line is string => Boolean(line))
    .join("\n");

  const container = new ContainerBuilder()
    .setAccentColor(meta.colorInt)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(textLines));

  if (images.length > 0) {
    const gallery = new MediaGalleryBuilder().addItems(
      ...images.map((img) => {
        const item = new MediaGalleryItemBuilder()
          .setURL(img.url)
          .setSpoiler(post.spoiler);
        if (img.altText) {
          item.setDescription(truncate(img.altText, 256));
        }
        return item;
      })
    );
    container.addMediaGalleryComponents(gallery);
  }

  container.addActionRowComponents(
    new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel(`Open on ${meta.label}`)
        .setURL(post.originalUrl)
    )
  );

  return {
    flags: MessageFlags.IsComponentsV2,
    components: [container],
    allowedMentions: { parse: [], repliedUser: false },
  };
}
