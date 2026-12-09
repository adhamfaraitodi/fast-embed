import { tmpdir } from "node:os";
import { join } from "node:path";

export async function writeCookiesFromBase64(
  base64: string | null | undefined,
  targetPath: string = join(tmpdir(), "fast-embed-cookies.txt")
): Promise<string | null> {
  const trimmed = base64?.trim();
  if (!trimmed) return null;

  let decoded: string;
  try {
    decoded = Buffer.from(trimmed, "base64").toString("utf8");
  } catch {
    return null;
  }

  if (!decoded.trim()) return null;

  await Bun.write(targetPath, decoded);
  return targetPath;
}
