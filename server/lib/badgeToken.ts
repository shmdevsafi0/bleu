import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const PREFIX = "A1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

export function readBadgeKeys(): Buffer[] {
  return [process.env.BADGE_ENCRYPTION_KEY, process.env.BADGE_ENCRYPTION_KEY_NEXT]
    .flatMap((raw) => {
      if (!raw?.trim()) return [];
      const key = Buffer.from(raw.trim(), "base64");
      return key.length === 32 ? [key] : [];
    });
}

export function readBadgeKey(): Buffer | null {
  return readBadgeKeys()[0] ?? null;
}

export function decryptBadgeToken(token: string, key: Buffer): string | null {
  if (token.length > 4096) return null;
  const [prefix, encoded, extra] = token.split(".");
  if (prefix !== PREFIX || !encoded || extra !== undefined) return null;

  const payload = Buffer.from(encoded, "base64url");
  if (payload.length <= IV_BYTES + TAG_BYTES) return null;

  try {
    const iv = payload.subarray(0, IV_BYTES);
    const ciphertext = payload.subarray(IV_BYTES, -TAG_BYTES);
    const tag = payload.subarray(-TAG_BYTES);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(PREFIX));
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    const decoded: unknown = JSON.parse(plaintext);
    if (typeof decoded !== "object" || decoded === null || !("m" in decoded)) return null;
    const generatedId = (decoded as { m?: unknown }).m;
    return typeof generatedId === "string" && generatedId.length > 0 && generatedId.length <= 64
      ? generatedId
      : null;
  } catch {
    return null;
  }
}

export function encryptBadgeToken(generatedId: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(PREFIX));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify({ m: generatedId }), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}.${Buffer.concat([iv, ciphertext, tag]).toString("base64url")}`;
}
