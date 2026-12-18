import { PermissionFlagsBits, type MessageReplyOptions } from "discord.js";
import { extractPost, type ExtractorRouterDeps } from "../extractors";
import type { Platform } from "../types";
import type { OgCache } from "../utils/cache";
import {
  ALL_PLATFORMS,
  LISTENER_SETTING,
  hasBotMention,
  parseBotMentionCommand,
  type GuildSettingsStore,
} from "../utils/guild-settings";
import { detectLinks } from "../utils/url-router";
import { buildReplyPayload } from "./formatter";

export interface PermissionHolder {
  has: (permission: bigint) => boolean;
}

export interface MinimalMessage {
  author: { bot: boolean };
  content: string;
  guildId?: string | null;
  client?: { user?: { id: string } | null };
  memberPermissions?: PermissionHolder | null;
  member?: { permissions?: PermissionHolder | string } | null;
  reference?: { messageId?: string | undefined } | null;
  fetchReference?: () => Promise<MinimalMessage>;
  reply: (options: MessageReplyOptions) => Promise<unknown>;
  suppressEmbeds: (suppress: boolean) => Promise<unknown>;
}

export interface MessageHandlerDeps extends ExtractorRouterDeps {
  cache: OgCache;
  publicUrl: string | null;
  maxLinksPerMessage?: number;
  guildSettings?: GuildSettingsStore;
}

const SAFE_MENTIONS: MessageReplyOptions["allowedMentions"] = {
  parse: [],
  repliedUser: false,
};

function hasGuildAdminPermission(message: MinimalMessage): boolean {
  const perms =
    message.memberPermissions ??
    (typeof message.member?.permissions === "object" ? message.member.permissions : null);
  if (!perms) return false;
  return (
    perms.has(PermissionFlagsBits.ManageGuild) || perms.has(PermissionFlagsBits.Administrator)
  );
}

function formatGuildStatus(enabled: readonly Platform[], listenerEnabled: boolean): string {
  const enabledSet = new Set(enabled);
  const disabled = ALL_PLATFORMS.filter((p) => !enabledSet.has(p));
  const enabledText = enabled.length > 0 ? enabled.map((p) => `\`${p}\``).join(", ") : "_tidak ada_";
  const disabledText =
    disabled.length > 0 ? disabled.map((p) => `\`${p}\``).join(", ") : "_tidak ada_";
  const listenerText = listenerEnabled
    ? "`enable` (Auto-Embed semua link)"
    : "`disable` (Hanya saat di-tag & reply tag)";
  return [
    `Listener: ${listenerText}`,
    `Aktif: ${enabledText}`,
    `Nonaktif: ${disabledText}`,
    `-# Contoh ubah (Admin): \`@FastEmbed enable:instagram,facebook disable:x,listener\``,
  ].join("\n");
}

async function safeReply(message: MinimalMessage, content: string): Promise<void> {
  try {
    await message.reply({ content, allowedMentions: SAFE_MENTIONS });
  } catch {
    // Missing Send Messages permission in this channel
  }
}

export async function handleMessageCreate(
  message: MinimalMessage,
  deps: MessageHandlerDeps
): Promise<void> {
  if (message.author.bot || !message.content) return;

  const botId = message.client?.user?.id;
  const isReply = Boolean(message.reference?.messageId);
  const botMentioned = hasBotMention(message.content, botId);

  if (deps.guildSettings) {
    if (botMentioned) {
      const command = parseBotMentionCommand(message.content, botId, { isReply });
      if (command) {
        if (!message.guildId) {
          await safeReply(message, "Pengaturan server hanya bisa digunakan di dalam server Discord.");
          return;
        }

        if (command.kind === "status") {
          const enabled = deps.guildSettings.getEnabledPlatforms(message.guildId);
          const listenerEnabled = deps.guildSettings.isListenerEnabled(message.guildId);
          await safeReply(
            message,
            `**Status Auto-Embed Server Ini**\n${formatGuildStatus(enabled, listenerEnabled)}`
          );
          return;
        }

        if (!hasGuildAdminPermission(message)) {
          await safeReply(
            message,
            "Hanya admin server dengan izin **Manage Server** atau **Administrator** yang dapat mengubah pengaturan server."
          );
          return;
        }

        if (command.kind === "invalid") {
          const bad = command.invalidTokens.map((t) => `\`${t}\``).join(", ");
          await safeReply(
            message,
            `Pilihan tidak valid: ${bad}.\nPilihan yang didukung (tanpa singkatan): \`${ALL_PLATFORMS.join(", ")}\` atau \`${LISTENER_SETTING}\`.`
          );
          return;
        }

        const updated = await deps.guildSettings.update(message.guildId, {
          enable: command.enable,
          disable: command.disable,
          listener: command.listener,
        });
        const listenerEnabled = deps.guildSettings.isListenerEnabled(message.guildId);
        await safeReply(
          message,
          `**Pengaturan Auto-Embed Diperbarui**\n${formatGuildStatus(updated, listenerEnabled)}`
        );
        return;
      }
    }

    if (!deps.guildSettings.isListenerEnabled(message.guildId) && !botMentioned) {
      return;
    }
  }

  let sourceMessage: MinimalMessage = message;
  let detected = detectLinks(message.content);

  if (detected.length === 0 && botMentioned && isReply && message.fetchReference) {
    const refMsg = await message.fetchReference().catch(() => null);
    if (!refMsg || refMsg.author.bot || !refMsg.content) return;
    sourceMessage = refMsg;
    detected = detectLinks(refMsg.content);
  }

  const filtered = deps.guildSettings
    ? detected.filter((link) =>
        deps.guildSettings!.isPlatformEnabled(message.guildId, link.platform)
      )
    : detected;
  const links = filtered.slice(0, deps.maxLinksPerMessage ?? 3);
  if (links.length === 0) return;

  const extractedList = await Promise.all(
    links.map((link) => extractPost(link, deps).catch(() => null))
  );

  let repliedCount = 0;
  for (const post of extractedList) {
    if (!post) continue;
    const payload = buildReplyPayload(post, {
      cache: deps.cache,
      publicUrl: deps.publicUrl,
    });
    try {
      await sourceMessage.reply(payload);
      repliedCount++;
    } catch {
      // Missing Send Messages / Embed Links permission in this channel
    }
  }

  if (repliedCount > 0) {
    await sourceMessage.suppressEmbeds(true).catch(() => undefined);
  }
}
