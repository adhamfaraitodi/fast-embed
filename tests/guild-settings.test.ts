import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  ALL_PLATFORMS,
  GuildSettingsStore,
  hasBotMention,
  parseBotMentionCommand,
} from "../src/utils/guild-settings";

describe("hasBotMention", () => {
  const botId = "999888777666555444";

  test("detects standard and nickname bot mentions accurately", () => {
    expect(hasBotMention(`<@${botId}> https://x.com/a/status/1`, botId)).toBe(true);
    expect(hasBotMention(`cek <@!${botId}>`, botId)).toBe(true);
    expect(hasBotMention(`<@111222333> https://x.com/a/status/1`, botId)).toBe(false);
    expect(hasBotMention(`999888777666555444`, botId)).toBe(false);
    expect(hasBotMention(`<@${botId}>`, null)).toBe(false);
  });
});

describe("parseBotMentionCommand", () => {
  const botId = "999888777666555444";

  test("returns null when bot is not mentioned", () => {
    expect(parseBotMentionCommand("enable:instagram,facebook", botId)).toBeNull();
    expect(parseBotMentionCommand("<@111222333> enable:x", botId)).toBeNull();
  });

  test("parses combined enable and disable directives with spaces around commas", () => {
    const parsed = parseBotMentionCommand(
      `<@!${botId}> enable:facebook, instagram disable:x,youtube, tiktok`,
      botId
    );

    expect(parsed).toEqual({
      kind: "update",
      enable: ["facebook", "instagram"],
      disable: ["x", "youtube", "tiktok"],
    });
  });

  test("parses single enable or disable directive case-insensitively on strict platform names", () => {
    expect(parseBotMentionCommand(`<@${botId}> ENABLE:Instagram,Facebook`, botId)).toEqual({
      kind: "update",
      enable: ["instagram", "facebook"],
      disable: [],
    });

    expect(parseBotMentionCommand(`<@${botId}> disable:X`, botId)).toEqual({
      kind: "update",
      enable: [],
      disable: ["x"],
    });
  });

  test("rejects aliases or unknown platform names strictly", () => {
    const aliasAttempt = parseBotMentionCommand(`<@${botId}> enable:ig,twitter,fb`, botId);
    expect(aliasAttempt).toEqual({
      kind: "invalid",
      invalidTokens: ["ig", "twitter", "fb"],
    });

    const emptyDirective = parseBotMentionCommand(`<@${botId}> enable: , `, botId);
    expect(emptyDirective).toEqual({
      kind: "invalid",
      invalidTokens: ["enable:"],
    });
  });

  test("parses status command when bot is mentioned alone or with status, except bare mention on reply", () => {
    expect(parseBotMentionCommand(`<@${botId}>`, botId)).toEqual({ kind: "status" });
    expect(parseBotMentionCommand(`  <@!${botId}>   status  `, botId)).toEqual({ kind: "status" });
    expect(parseBotMentionCommand(`<@${botId}>`, botId, { isReply: true })).toBeNull();
    expect(parseBotMentionCommand(`<@${botId}> status`, botId, { isReply: true })).toEqual({
      kind: "status",
    });
  });

  test("parses enable:listener and disable:listener standalone or combined with platforms", () => {
    expect(parseBotMentionCommand(`<@${botId}> enable: listener`, botId)).toEqual({
      kind: "update",
      enable: [],
      disable: [],
      listener: true,
    });

    expect(parseBotMentionCommand(`<@!${botId}> disable:listener`, botId)).toEqual({
      kind: "update",
      enable: [],
      disable: [],
      listener: false,
    });

    expect(
      parseBotMentionCommand(`<@${botId}> disable: listener, x enable:instagram`, botId)
    ).toEqual({
      kind: "update",
      enable: ["instagram"],
      disable: ["x"],
      listener: false,
    });

    expect(
      parseBotMentionCommand(`<@${botId}> disable:listener enable: listener`, botId)
    ).toEqual({
      kind: "update",
      enable: [],
      disable: [],
      listener: true,
    });
  });

  test("returns null when bot is mentioned in normal conversation without command keywords", () => {
    expect(
      parseBotMentionCommand(`halo <@${botId}> keren banget https://x.com/dev/status/1`, botId)
    ).toBeNull();
  });
});

describe("GuildSettingsStore", () => {
  let tempDir = "";
  let filePath = "";

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "fast-embed-guild-"));
    filePath = join(tempDir, "nested", "guild-settings.json");
  });

  afterEach(async () => {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true });
    }
  });

  test("defaults all 5 platforms and listener to enabled for unknown guilds or null guildId", async () => {
    const store = await GuildSettingsStore.load(filePath);

    expect(store.getEnabledPlatforms("guild-new")).toEqual([...ALL_PLATFORMS]);
    expect(store.isListenerEnabled("guild-new")).toBe(true);
    expect(store.isListenerEnabled(null)).toBe(true);
    for (const platform of ALL_PLATFORMS) {
      expect(store.isPlatformEnabled("guild-new", platform)).toBe(true);
      expect(store.isPlatformEnabled(null, platform)).toBe(true);
    }
  });

  test("persists per-guild enable/disable updates to a single JSON file and reloads accurately", async () => {
    const store = await GuildSettingsStore.load(filePath);

    // Server A disables x, youtube, tiktok
    const updatedA = await store.update("guild-a", {
      enable: ["facebook", "instagram"],
      disable: ["x", "youtube", "tiktok"],
    });
    expect(updatedA).toEqual(["instagram", "facebook"]);
    expect(store.isPlatformEnabled("guild-a", "instagram")).toBe(true);
    expect(store.isPlatformEnabled("guild-a", "facebook")).toBe(true);
    expect(store.isPlatformEnabled("guild-a", "x")).toBe(false);
    expect(store.isPlatformEnabled("guild-a", "tiktok")).toBe(false);
    expect(store.isPlatformEnabled("guild-a", "youtube")).toBe(false);

    // Server B disables instagram only (independent from Server A)
    const updatedB = await store.update("guild-b", {
      enable: [],
      disable: ["instagram"],
    });
    expect(updatedB).toEqual(["x", "tiktok", "youtube", "facebook"]);

    // Re-enable x on Server A
    const updatedA2 = await store.update("guild-a", {
      enable: ["x"],
      disable: [],
    });
    expect(updatedA2).toEqual(["x", "instagram", "facebook"]);

    // Verify JSON file contents on disk use structured per-guild settings with strict platform names
    const rawJson = JSON.parse(await readFile(filePath, "utf8")) as Record<
      string,
      { platforms: string[]; listener: boolean }
    >;
    expect(rawJson).toEqual({
      "guild-a": { platforms: ["x", "instagram", "facebook"], listener: true },
      "guild-b": { platforms: ["x", "tiktok", "youtube", "facebook"], listener: true },
    });

    // Reload from disk in a fresh instance
    const reloaded = await GuildSettingsStore.load(filePath);
    expect(reloaded.getEnabledPlatforms("guild-a")).toEqual(["x", "instagram", "facebook"]);
    expect(reloaded.isListenerEnabled("guild-a")).toBe(true);
    expect(reloaded.getEnabledPlatforms("guild-b")).toEqual(["x", "tiktok", "youtube", "facebook"]);
    expect(reloaded.getEnabledPlatforms("guild-c")).toEqual([...ALL_PLATFORMS]);
  });

  test("persists listener disable/enable per guild and deletes entry only when both platforms and listener return to defaults", async () => {
    const store = await GuildSettingsStore.load(filePath);

    await store.update("guild-tag-only", {
      enable: [],
      disable: [],
      listener: false,
    });
    expect(store.isListenerEnabled("guild-tag-only")).toBe(false);
    expect(store.getEnabledPlatforms("guild-tag-only")).toEqual([...ALL_PLATFORMS]);
    expect(store.isListenerEnabled("guild-other")).toBe(true);

    const reloaded = await GuildSettingsStore.load(filePath);
    expect(reloaded.isListenerEnabled("guild-tag-only")).toBe(false);
    expect(reloaded.getEnabledPlatforms("guild-tag-only")).toEqual([...ALL_PLATFORMS]);

    // Re-enabling listener when all 5 platforms are active removes guild from JSON
    await reloaded.update("guild-tag-only", {
      enable: [],
      disable: [],
      listener: true,
    });
    expect(reloaded.isListenerEnabled("guild-tag-only")).toBe(true);
    const rawJson = JSON.parse(await readFile(filePath, "utf8")) as Record<string, unknown>;
    expect(rawJson).toEqual({});
  });

  test("loads legacy Sprint 8 array format with listener defaulted to true", async () => {
    const legacyPath = join(tempDir, "legacy-sprint8.json");
    await writeFile(
      legacyPath,
      JSON.stringify({
        "guild-legacy": ["instagram", "facebook"],
      }),
      "utf8"
    );

    const store = await GuildSettingsStore.load(legacyPath);
    expect(store.getEnabledPlatforms("guild-legacy")).toEqual(["instagram", "facebook"]);
    expect(store.isListenerEnabled("guild-legacy")).toBe(true);
  });

  test("allows disabling all platforms for a guild and preserves empty array on reload", async () => {
    const store = await GuildSettingsStore.load(filePath);
    const updated = await store.update("guild-off", {
      enable: [],
      disable: [...ALL_PLATFORMS],
    });
    expect(updated).toEqual([]);

    const reloaded = await GuildSettingsStore.load(filePath);
    expect(reloaded.getEnabledPlatforms("guild-off")).toEqual([]);
    expect(reloaded.isPlatformEnabled("guild-off", "x")).toBe(false);
  });

  test("removes guild entry from JSON when reset back to all 5 platforms enabled", async () => {
    const store = await GuildSettingsStore.load(filePath);
    await store.update("guild-a", { enable: [], disable: ["x"] });
    await store.update("guild-a", { enable: ["x"], disable: [] });

    const rawJson = JSON.parse(await readFile(filePath, "utf8")) as Record<string, string[]>;
    expect(rawJson).toEqual({});
    expect(store.getEnabledPlatforms("guild-a")).toEqual([...ALL_PLATFORMS]);
  });

  test("ignores invalid platform strings or corrupt JSON gracefully on load", async () => {
    const badPath = join(tempDir, "bad.json");
    await writeFile(
      badPath,
      JSON.stringify({
        "guild-mixed": ["instagram", "ig", "twitter", "facebook", 123],
        "guild-listener-only-obj": { listener: false },
        "guild-empty-obj": { unknown: 1 },
        "guild-bad-type": "not-an-array",
      }),
      "utf8"
    );

    const store = await GuildSettingsStore.load(badPath);
    expect(store.getEnabledPlatforms("guild-mixed")).toEqual(["instagram", "facebook"]);
    expect(store.isListenerEnabled("guild-listener-only-obj")).toBe(false);
    expect(store.getEnabledPlatforms("guild-listener-only-obj")).toEqual([...ALL_PLATFORMS]);
    expect(store.getEnabledPlatforms("guild-empty-obj")).toEqual([...ALL_PLATFORMS]);
    expect(store.getEnabledPlatforms("guild-bad-type")).toEqual([...ALL_PLATFORMS]);

    const corruptPath = join(tempDir, "corrupt.json");
    await writeFile(corruptPath, "{not-valid-json", "utf8");
    const corruptStore = await GuildSettingsStore.load(corruptPath);
    expect(corruptStore.getEnabledPlatforms("any")).toEqual([...ALL_PLATFORMS]);
  });
});
