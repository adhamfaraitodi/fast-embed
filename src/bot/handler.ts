import type { MessageReplyOptions } from "discord.js";
import { extractPost, type ExtractorRouterDeps } from "../extractors";
import type { OgCache } from "../utils/cache";
import { detectLinks } from "../utils/url-router";
import { buildReplyPayload } from "./formatter";

export interface MinimalMessage {
  author: { bot: boolean };
  content: string;
  reply: (options: MessageReplyOptions) => Promise<unknown>;
  suppressEmbeds: (suppress: boolean) => Promise<unknown>;
}

export interface MessageHandlerDeps extends ExtractorRouterDeps {
  cache: OgCache;
  publicUrl: string | null;
  maxLinksPerMessage?: number;
}

export async function handleMessageCreate(
  message: MinimalMessage,
  deps: MessageHandlerDeps
): Promise<void> {
  if (message.author.bot || !message.content) return;

  const links = detectLinks(message.content).slice(0, deps.maxLinksPerMessage ?? 3);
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
      await message.reply(payload);
      repliedCount++;
    } catch {
      // Missing Send Messages / Embed Links permission in this channel
    }
  }

  if (repliedCount > 0) {
    await message.suppressEmbeds(true).catch(() => undefined);
  }
}
