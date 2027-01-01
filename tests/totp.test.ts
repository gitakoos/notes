import { describe, expect, it } from "vitest";
import { parseTotp, secondsLeft, totpCode, type Totp } from "../src/pass/totp";

/** The secrets and codes of RFC 6238, appendix B. */
const rfc = (secret: string, algorithm: Totp["algorithm"]): Totp => ({ secret: new TextEncoder().encode(secret), algorithm, digits: 8, period: 30 });
const SHA1 = rfc("12345678901234567890", "SHA-1");
const SHA256 = rfc("12345678901234567890123456789012", "SHA-256");
const SHA512 = rfc("1234567890123456789012345678901234567890123456789012345678901234", "SHA-512");

describe("totpCode", () => {
  it("gives the SHA-1 codes of the standard", async () => {
    expect(await totpCode(SHA1, 59_000)).toBe("94287082");
    expect(await totpCode(SHA1, 1_111_111_109_000)).toBe("07081804");
    expect(await totpCode(SHA1, 20_000_000_000_000)).toBe("65353130");
  });

  it("gives the SHA-256 and SHA-512 codes of the standard", async () => {
    expect(await totpCode(SHA256, 59_000)).toBe("46119246");
    expect(await totpCode(SHA512, 59_000)).toBe("90693936");
  });
});

describe("parseTotp", () => {
  it("reads a bare secret, also in groups and small letters", () => {
    expect(parseTotp("gezd gnbv gy3t qojq gezd gnbv gy3t qojq")).toEqual({ ...SHA1, digits: 6 });
  });

  it("reads the settings of an otpauth address", () => {
    expect(parseTotp("otpauth://totp/a:b?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&algorithm=SHA256&digits=8&period=60")).toEqual({ ...SHA1, algorithm: "SHA-256", period: 60 });
  });

  it("keeps the defaults for settings out of range", () => {
    expect(parseTotp("otpauth://totp/a?secret=GEZDGNBV&digits=40&period=0")).toMatchObject({ digits: 6, period: 30 });
  });

  it("refuses what is not a TOTP secret", () => {
    expect(parseTotp("")).toBeNull();
    expect(parseTotp("nem j\u00f3!")).toBeNull();
    expect(parseTotp("otpauth://hotp/a?secret=GEZDGNBV")).toBeNull();
    expect(parseTotp("otpauth://totp/a")).toBeNull();
  });
});

describe("secondsLeft", () => {
  it("counts down to the next code", () => {
    expect(secondsLeft(SHA1, 0)).toBe(30);
    expect(secondsLeft(SHA1, 59_000)).toBe(1);
  });
});
