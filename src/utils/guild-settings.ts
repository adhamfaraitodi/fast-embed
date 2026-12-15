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

const PLATFORM_SET = new Set<string>(ALL_PLATFORMS);

function isStrictPlatform(value: string): value is Platform {
  return PLATFORM_SET.has(value);
}

export type ParsedMentionCommand =
  | { kind: "update"; enable: Platform[]; disable: Platform[] }
  | { kind: "status" }
  | { kind: "invalid"; invalidTokens: string[] };

export function parseBotMentionCommand(
  content: string,
  botUserId: string | null | undefined
): ParsedMentionCommand | null {
  if (!botUserId || !content.includes(botUserId)) return null;

  const escapedId = botUserId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const mentionPattern = new RegExp(`<@!?${escapedId}>`, "g");
  if (!mentionPattern.test(content)) return null;

  const rest = content.replace(mentionPattern, " ").trim();
  if (!rest || /^status$/i.test(rest)) {
    return { kind: "status" };
  }

  const directiveRegex = /\b(enable|disable)\s*:\s*([\s\S]*?)(?=\s+\b(?:enable|disable)\s*:|$)/gi;
  const matches = [...rest.matchAll(directiveRegex)];
  if (matches.length === 0) return null;

  const enable: Platform[] = [];
  const disable: Platform[] = [];
  const invalidTokens: string[] = [];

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
      if (!isStrictPlatform(part)) {
        if (!invalidTokens.includes(part)) invalidTokens.push(part);
      } else if (!target.includes(part)) {
        target.push(part);
      }
    }
  }

  if (invalidTokens.length > 0) {
    return { kind: "invalid", invalidTokens };
  }

  return { kind: "update", enable, disable };
}

export interface GuildPlatformUpdate {
  enable: readonly Platform[];
  disable: readonly Platform[];
}

export class GuildSettingsStore {
  private readonly filePath: string;
  private readonly guilds: Map<string, Set<Platform>>;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(filePath: string, initial?: Map<string, Set<Platform>>) {
    this.filePath = filePath;
    this.guilds = initial ?? new Map();
  }

  static async load(filePath: string): Promise<GuildSettingsStore> {
    const map = new Map<string, Set<Platform>>();
    try {
      const raw = await readFile(filePath, "utf8");
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [guildId, list] of Object.entries(parsed as Record<string, unknown>)) {
          if (!Array.isArray(list)) continue;
          const valid = new Set<Platform>();
          for (const item of list) {
            if (typeof item === "string" && isStrictPlatform(item)) {
              valid.add(item);
            }
          }
          if (valid.size < ALL_PLATFORMS.length) {
            map.set(guildId, valid);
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

  isPlatformEnabled(guildId: string | null | undefined, platform: Platform): boolean {
    if (!guildId) return true;
    const custom = this.guilds.get(guildId);
    return custom ? custom.has(platform) : true;
  }

  getEnabledPlatforms(guildId: string | null | undefined): Platform[] {
    if (!guildId) return [...ALL_PLATFORMS];
    const custom = this.guilds.get(guildId);
    if (!custom) return [...ALL_PLATFORMS];
    return ALL_PLATFORMS.filter((p) => custom.has(p));
  }

  async update(guildId: string, change: GuildPlatformUpdate): Promise<Platform[]> {
    const next = new Set<Platform>(this.guilds.get(guildId) ?? ALL_PLATFORMS);
    for (const p of change.enable) next.add(p);
    for (const p of change.disable) next.delete(p);

    if (next.size === ALL_PLATFORMS.length) {
      this.guilds.delete(guildId);
    } else {
      this.guilds.set(guildId, next);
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
    const out: Record<string, Platform[]> = {};
    for (const [guildId, set] of this.guilds.entries()) {
      out[guildId] = ALL_PLATFORMS.filter((p) => set.has(p));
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
