import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  ALL_PLATFORMS,
  GuildSettingsStore,
  parseBotMentionCommand,
} from "../src/utils/guild-settings";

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

  test("parses status command when bot is mentioned alone or with status", () => {
    expect(parseBotMentionCommand(`<@${botId}>`, botId)).toEqual({ kind: "status" });
    expect(parseBotMentionCommand(`  <@!${botId}>   status  `, botId)).toEqual({ kind: "status" });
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

  test("defaults all 5 platforms to enabled for unknown guilds or null guildId", async () => {
    const store = await GuildSettingsStore.load(filePath);

    expect(store.getEnabledPlatforms("guild-new")).toEqual([...ALL_PLATFORMS]);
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

    // Verify JSON file contents on disk use strict platform names only
    const rawJson = JSON.parse(await readFile(filePath, "utf8")) as Record<string, string[]>;
    expect(rawJson).toEqual({
      "guild-a": ["x", "instagram", "facebook"],
      "guild-b": ["x", "tiktok", "youtube", "facebook"],
    });

    // Reload from disk in a fresh instance
    const reloaded = await GuildSettingsStore.load(filePath);
    expect(reloaded.getEnabledPlatforms("guild-a")).toEqual(["x", "instagram", "facebook"]);
    expect(reloaded.getEnabledPlatforms("guild-b")).toEqual(["x", "tiktok", "youtube", "facebook"]);
    expect(reloaded.getEnabledPlatforms("guild-c")).toEqual([...ALL_PLATFORMS]);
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
        "guild-bad-type": "not-an-array",
      }),
      "utf8"
    );

    const store = await GuildSettingsStore.load(badPath);
    expect(store.getEnabledPlatforms("guild-mixed")).toEqual(["instagram", "facebook"]);
    expect(store.getEnabledPlatforms("guild-bad-type")).toEqual([...ALL_PLATFORMS]);

    const corruptPath = join(tempDir, "corrupt.json");
    await writeFile(corruptPath, "{not-valid-json", "utf8");
    const corruptStore = await GuildSettingsStore.load(corruptPath);
    expect(corruptStore.getEnabledPlatforms("any")).toEqual([...ALL_PLATFORMS]);
  });
});
