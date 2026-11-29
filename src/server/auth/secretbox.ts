import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { env } from "../env";

/**
 * AES-256-GCM for small secrets at rest (TOTP seeds), keyed from SESSION_SECRET via HKDF so a
 * database dump alone doesn't reveal them. Rotating SESSION_SECRET makes them unreadable, which
 * resets two-step sign-in (documented in OPERATIONS.md).
 */
function key(): Buffer {
  return Buffer.from(hkdfSync("sha256", env().SESSION_SECRET, "gallerykit", "secretbox:v1", 32));
}

export function seal(plaintext: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const body = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return `v1.${Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url")}`;
}

export function open(sealed: string): string | null {
  try {
    if (!sealed.startsWith("v1.")) return null;
    const raw = Buffer.from(sealed.slice(3), "base64url");
    const d = createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
