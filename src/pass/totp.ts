export interface Totp {
  secret: Uint8Array<ArrayBuffer>;
  algorithm: "SHA-1" | "SHA-256" | "SHA-512";
  digits: number;
  period: number;
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const ALGORITHMS: Record<string, Totp["algorithm"]> = { SHA1: "SHA-1", SHA256: "SHA-256", SHA512: "SHA-512" };

function fromBase32(text: string): Uint8Array<ArrayBuffer> | null {
  const clean = text.replace(/[\s=-]/g, "").toUpperCase();
  const bytes = new Uint8Array(Math.floor((clean.length * 5) / 8));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const char of clean) {
    const digit = BASE32.indexOf(char);
    if (digit < 0) return null;
    value = ((value << 5) | digit) & 0xfff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes[at++] = (value >> bits) & 0xff;
    }
  }
  return bytes.length ? bytes : null;
}

const within = (value: string | null, low: number, high: number, otherwise: number): number => {
  const number = Number(value);
  return value !== null && Number.isInteger(number) && number >= low && number <= high ? number : otherwise;
};

/** A one-time code's settings from an `otpauth://totp/` address or a bare base32 secret; null when it is neither. */
export function parseTotp(value: string): Totp | null {
  const text = value.trim();
  if (!/^otpauth:/i.test(text)) {
    const secret = fromBase32(text);
    return secret && { secret, algorithm: "SHA-1", digits: 6, period: 30 };
  }
  if (!/^otpauth:\/\/totp\//i.test(text)) return null;
  const query = new URLSearchParams(text.split("?")[1] ?? "");
  const secret = fromBase32(query.get("secret") ?? "");
  if (!secret) return null;
  return {
    secret,
    algorithm: ALGORITHMS[(query.get("algorithm") ?? "SHA1").toUpperCase().replace("-", "")] ?? "SHA-1",
    digits: within(query.get("digits"), 6, 8, 6),
    period: within(query.get("period"), 1, 600, 30),
  };
}

/** The code at a time in milliseconds (RFC 6238). */
export async function totpCode(totp: Totp, at: number): Promise<string> {
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(Math.floor(at / 1000 / totp.period)));
  const key = await crypto.subtle.importKey("raw", totp.secret, { name: "HMAC", hash: totp.algorithm }, false, ["sign"]);
  const mac = new DataView(await crypto.subtle.sign("HMAC", key, counter));
  const offset = mac.getUint8(mac.byteLength - 1) & 0xf;
  return String((mac.getUint32(offset) & 0x7fffffff) % 10 ** totp.digits).padStart(totp.digits, "0");
}

export const secondsLeft = (totp: Totp, at: number): number => totp.period - (Math.floor(at / 1000) % totp.period);
