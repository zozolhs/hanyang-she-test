// Google OTP (TOTP, RFC 6238: SHA-1, 6 digits, 30 seconds) for the login step after the password.
// Pure crypto only: no database access and no request handling, so it can be tested on its own.
// SHE_V24_OTP_KEY (an Edge Function secret) encrypts the OTP secrets at rest and keys the backup-code
// hashes. If it is lost or changed, every registration has to be made again.
const enc = new TextEncoder();
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
// Backup codes leave out letters and digits that look alike (0/O, 1/I/L).
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const BACKUP_COUNT = 8;
const STEP_SECONDS = 30;

const hex = (b: ArrayBuffer | Uint8Array) => Array.from(b instanceof Uint8Array ? b : new Uint8Array(b), x => x.toString(16).padStart(2, "0")).join("");
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export function toBase32(bytes: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const b of bytes) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
    value &= (1 << bits) - 1;
  }
  return bits ? out + B32[(value << (5 - bits)) & 31] : out;
}
export function fromBase32(text: string): Uint8Array {
  let bits = 0, value = 0; const out: number[] = [];
  for (const c of text) {
    const i = B32.indexOf(c); if (i < 0) throw new Error("invalid base32");
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    value &= (1 << bits) - 1;
  }
  return new Uint8Array(out);
}
export const newSecret = () => toBase32(crypto.getRandomValues(new Uint8Array(20)));

async function subkey(master: string, use: string, usage: "aes" | "hmac"): Promise<CryptoKey> {
  if (master.length < 32) throw new Error("SHE_V24_OTP_KEY is missing or too short");
  const base = await crypto.subtle.importKey("raw", enc.encode(master), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const raw = await crypto.subtle.sign("HMAC", base, enc.encode("she-v24-otp:" + use));
  return usage === "aes" ? crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"])
    : crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
// The account ID is authenticated data: a stored value copied to another account does not decrypt.
export async function sealSecret(master: string, account: string, secret: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(account) }, await subkey(master, "secret", "aes"), enc.encode(secret));
  return "v1." + b64(iv) + "." + b64(new Uint8Array(data));
}
export async function openSecret(master: string, account: string, sealed: string): Promise<string> {
  const [v, iv, data] = sealed.split(".");
  if (v !== "v1" || !iv || !data) throw new Error("unknown OTP secret format");
  return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv), additionalData: enc.encode(account) }, await subkey(master, "secret", "aes"), unb64(data)));
}
export async function totp(secret: string, step: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", fromBase32(secret), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const counter = new Uint8Array(8); new DataView(counter.buffer).setBigUint64(0, BigInt(step));
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter)), at = mac[19] & 15;
  const n = ((mac[at] & 127) << 24) | (mac[at + 1] << 16) | (mac[at + 2] << 8) | mac[at + 3];
  return String(n % 1000000).padStart(6, "0");
}
// The step whose number was typed (previous, current or next 30 seconds), or null.
export async function matchStep(secret: string, code: string, now = Date.now()): Promise<number | null> {
  const current = Math.floor(now / 1000 / STEP_SECONDS); let found: number | null = null;
  for (const step of [current - 1, current, current + 1]) {
    const want = await totp(secret, step); let diff = 0;
    for (let i = 0; i < 6; i++) diff |= want.charCodeAt(i) ^ code.charCodeAt(i);
    if (diff === 0) found = step;
  }
  return found;
}
export function newBackupCodes(): string[] {
  return Array.from({ length: BACKUP_COUNT }, () => {
    let s = "";
    while (s.length < 10) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < 248) s += CODE_CHARS[b % 31]; }
    return s.slice(0, 5) + "-" + s.slice(5);
  });
}
export const normalBackup = (text: string) => text.toUpperCase().replace(/[\s-]/g, "");
export async function backupHash(master: string, account: string, code: string): Promise<string> {
  return hex(await crypto.subtle.sign("HMAC", await subkey(master, "backup", "hmac"), enc.encode(account + ":" + normalBackup(code))));
}
// SHA-1, 6 digits and 30 seconds are the defaults of the format; leaving them out keeps the QR coarse.
export function otpauthUri(secret: string, loginId: string): string {
  return "otpauth://totp/" + encodeURIComponent("한양EHS:" + loginId) + "?secret=" + secret + "&issuer=" + encodeURIComponent("한양EHS");
}
