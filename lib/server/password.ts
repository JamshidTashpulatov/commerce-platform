import "server-only";
import { randomBytes, randomInt, scrypt } from "node:crypto";

/** The same scrypt settings the admin sign-in uses. */
export function derivePassword(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, key) => (error ? reject(error) : resolve(key))));
}

// No 0/o, 1/l/i: easy to read out over the phone and to type on a phone keyboard.
const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";

/** Twelve random characters shown as xxxx-xxxx-xxxx (about 59 bits). */
export function generatePassword() {
  let raw = "";
  for (let i = 0; i < 12; i++) raw += alphabet[randomInt(alphabet.length)];
  return raw.slice(0, 4) + "-" + raw.slice(4, 8) + "-" + raw.slice(8);
}

/** What is hashed: case, spaces and dashes do not matter when the investor types it. */
export function normalizedPassword(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export const newSalt = () => randomBytes(16);
