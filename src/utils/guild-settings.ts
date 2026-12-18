import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { Platform } from "../types";

export const ALL_PLATFORMS: readonly Platform[] = [
  "x",
  "tiktok",
  "youtube",
  "instagram",
  "facebook",
] as const;

export const LISTENER_SETTING = "listener" as const;

const PLATFORM_SET = new Set<string>(ALL_PLATFORMS);

function isStrictPlatform(value: string): value is Platform {
  return PLATFORM_SET.has(value);
}

function buildBotMentionRegex(botUserId: string): RegExp {
  const escapedId = botUserId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`<@!?${escapedId}>`, "g");
}

export function hasBotMention(content: string, botUserId: string | null | undefined): boolean {
  if (!botUserId || !content.includes(botUserId)) return false;
  return buildBotMentionRegex(botUserId).test(content);
}

export type ParsedMentionCommand =
  | { kind: "update"; enable: Platform[]; disable: Platform[]; listener?: boolean }
  | { kind: "status" }
  | { kind: "invalid"; invalidTokens: string[] };

export interface ParseMentionOptions {
  isReply?: boolean;
}

export function parseBotMentionCommand(
  content: string,
  botUserId: string | null | undefined,
  options?: ParseMentionOptions
): ParsedMentionCommand | null {
  if (!botUserId || !content.includes(botUserId)) return null;

  const mentionPattern = buildBotMentionRegex(botUserId);
  if (!mentionPattern.test(content)) return null;
  mentionPattern.lastIndex = 0;

  const rest = content.replace(mentionPattern, " ").trim();
  if (!rest) {
    return options?.isReply ? null : { kind: "status" };
  }
  if (/^status$/i.test(rest)) {
    return { kind: "status" };
  }

  const directiveRegex = /\b(enable|disable)\s*:\s*([\s\S]*?)(?=\s+\b(?:enable|disable)\s*:|$)/gi;
  const matches = [...rest.matchAll(directiveRegex)];
  if (matches.length === 0) return null;

  const enable: Platform[] = [];
  const disable: Platform[] = [];
  const invalidTokens: string[] = [];
  let listener: boolean | undefined;

  for (const match of matches) {
    const action = match[1]!.toLowerCase() as "enable" | "disable";
    const rawList = match[2]!.trim();
    const parts = rawList
      .split(",")
      .map((token) => token.trim().toLowerCase())
      .filter((token) => token.length > 0);

    if (parts.length === 0) {
      invalidTokens.push(`${action}:`);
      continue;
    }

    const target = action === "enable" ? enable : disable;
    for (const part of parts) {
      if (part === LISTENER_SETTING) {
        listener = action === "enable";
      } else if (!isStrictPlatform(part)) {
        if (!invalidTokens.includes(part)) invalidTokens.push(part);
      } else if (!target.includes(part)) {
        target.push(part);
      }
    }
  }

  if (invalidTokens.length > 0) {
    return { kind: "invalid", invalidTokens };
  }

  return listener === undefined
    ? { kind: "update", enable, disable }
    : { kind: "update", enable, disable, listener };
}

export interface GuildPlatformUpdate {
  enable: readonly Platform[];
  disable: readonly Platform[];
  listener?: boolean;
}

export interface GuildSettingsState {
  platforms: Set<Platform>;
  listener: boolean;
}

interface SerializedGuildSettings {
  platforms: Platform[];
  listener: boolean;
}

function parsePlatformsArray(list: unknown[]): Set<Platform> {
  const valid = new Set<Platform>();
  for (const item of list) {
    if (typeof item === "string" && isStrictPlatform(item)) {
      valid.add(item);
    }
  }
  return valid;
}

export class GuildSettingsStore {
  private readonly filePath: string;
  private readonly guilds: Map<string, GuildSettingsState>;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(filePath: string, initial?: Map<string, GuildSettingsState>) {
    this.filePath = filePath;
    this.guilds = initial ?? new Map();
  }

  static async load(filePath: string): Promise<GuildSettingsStore> {
    const map = new Map<string, GuildSettingsState>();
    try {
      const raw = await readFile(filePath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [guildId, entry] of Object.entries(parsed as Record<string, unknown>)) {
          if (Array.isArray(entry)) {
            const platforms = parsePlatformsArray(entry);
            if (platforms.size < ALL_PLATFORMS.length) {
              map.set(guildId, { platforms, listener: true });
            }
            continue;
          }
          if (entry && typeof entry === "object") {
            const record = entry as { platforms?: unknown; listener?: unknown };
            const hasPlatforms = Array.isArray(record.platforms);
            const hasListener = typeof record.listener === "boolean";
            if (!hasPlatforms && !hasListener) continue;

            const platforms = hasPlatforms
              ? parsePlatformsArray(record.platforms as unknown[])
              : new Set<Platform>(ALL_PLATFORMS);
            const listener = hasListener ? (record.listener as boolean) : true;
            if (platforms.size < ALL_PLATFORMS.length || !listener) {
              map.set(guildId, { platforms, listener });
            }
          }
        }
      }
    } catch (err) {
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code !== "ENOENT") {
        console.warn(`[guild-settings] Failed to read ${filePath}, starting with defaults.`);
      }
    }
    return new GuildSettingsStore(filePath, map);
  }

  isListenerEnabled(guildId: string | null | undefined): boolean {
    if (!guildId) return true;
    const custom = this.guilds.get(guildId);
    return custom ? custom.listener : true;
  }

  isPlatformEnabled(guildId: string | null | undefined, platform: Platform): boolean {
    if (!guildId) return true;
    const custom = this.guilds.get(guildId);
    return custom ? custom.platforms.has(platform) : true;
  }

  getEnabledPlatforms(guildId: string | null | undefined): Platform[] {
    if (!guildId) return [...ALL_PLATFORMS];
    const custom = this.guilds.get(guildId);
    if (!custom) return [...ALL_PLATFORMS];
    return ALL_PLATFORMS.filter((p) => custom.platforms.has(p));
  }

  async update(guildId: string, change: GuildPlatformUpdate): Promise<Platform[]> {
    const current = this.guilds.get(guildId);
    const nextPlatforms = new Set<Platform>(current?.platforms ?? ALL_PLATFORMS);
    for (const p of change.enable) nextPlatforms.add(p);
    for (const p of change.disable) nextPlatforms.delete(p);
    const nextListener = change.listener ?? current?.listener ?? true;

    if (nextPlatforms.size === ALL_PLATFORMS.length && nextListener) {
      this.guilds.delete(guildId);
    } else {
      this.guilds.set(guildId, { platforms: nextPlatforms, listener: nextListener });
    }

    await this.enqueueSave();
    return this.getEnabledPlatforms(guildId);
  }

  private enqueueSave(): Promise<void> {
    const snapshot = this.serialize();
    const nextWrite = this.writeChain.then(() => this.writeAtomically(snapshot));
    this.writeChain = nextWrite.catch(() => undefined);
    return nextWrite;
  }

  private serialize(): string {
    const out: Record<string, SerializedGuildSettings> = {};
    for (const [guildId, state] of this.guilds.entries()) {
      out[guildId] = {
        platforms: ALL_PLATFORMS.filter((p) => state.platforms.has(p)),
        listener: state.listener,
      };
    }
    return `${JSON.stringify(out, null, 2)}\n`;
  }

  private async writeAtomically(json: string): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true });
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmpPath, json, "utf8");
    await rename(tmpPath, this.filePath);
  }
}
