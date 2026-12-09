import { describe, expect, test } from "bun:test";
import { unlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeCookiesFromBase64 } from "../src/utils/cookies";

describe("writeCookiesFromBase64", () => {
  test("decodes base64 cookies and writes them to target path", async () => {
    const target = join(tmpdir(), `fast-embed-test-cookies-${Date.now()}.txt`);
    const sample = "# Netscape HTTP Cookie File\n.instagram.com\tTRUE\t/\tTRUE\t0\tsessionid\tabc123\n";
    const encoded = Buffer.from(sample, "utf8").toString("base64");

    try {
      const writtenPath = await writeCookiesFromBase64(encoded, target);
      expect(writtenPath).toBe(target);
      const content = await Bun.file(target).text();
      expect(content).toBe(sample);
    } finally {
      await unlink(target).catch(() => undefined);
    }
  });

  test("returns null when input is null, blank, or decodes to empty whitespace", async () => {
    expect(await writeCookiesFromBase64(null)).toBeNull();
    expect(await writeCookiesFromBase64("   ")).toBeNull();
    expect(await writeCookiesFromBase64(Buffer.from("   ").toString("base64"))).toBeNull();
  });
});
