import jsQR from "jsqr";
import { describe, expect, it } from "vitest";
import type { ExtraField } from "../src/pass/model";
import { wifiCode } from "../src/pass/wifi";
import { qrSquares } from "../src/ui/qr";

const network = (ssid: string, password: string, security = ""): ExtraField[] => [
  { name: "ssid", kind: "text", place: "ssid", value: ssid },
  { name: "password", kind: "hidden", place: "password", value: password },
  { name: "security", kind: "text", place: "security", value: security },
];

describe("the text of a network's code", () => {
  it("has the name, the password and the kind of the network", () => {
    expect(wifiCode(network("home", "pass"))).toBe("WIFI:T:WPA;S:home;P:pass;;");
    expect(wifiCode(network("home", "pass", "WPA3"))).toBe("WIFI:T:WPA;S:home;P:pass;;");
    expect(wifiCode(network("home", "pass", "WEP"))).toBe("WIFI:T:WEP;S:home;P:pass;;");
  });

  it("is of an open network without a password", () => {
    expect(wifiCode(network("cafe", ""))).toBe("WIFI:T:nopass;S:cafe;;");
  });

  it("escapes the marks that would end a value", () => {
    expect(wifiCode(network('a;b"c', "1:2,3\\4"))).toBe('WIFI:T:WPA;S:a\\;b\\"c;P:1\\:2\\,3\\\\4;;');
  });

  it("needs the name of the network", () => {
    expect(wifiCode(network("", "pass"))).toBeNull();
  });
});

const SCALE = 4;
const EDGE = 4;

/** What a camera reads out of the squares. */
function scanned(text: string): string | undefined {
  const squares = qrSquares(text);
  const size = (squares.length + 2 * EDGE) * SCALE;
  const pixels = new Uint8ClampedArray(size * size * 4).fill(255);
  squares.forEach((row, y) =>
    row.forEach((isDark, x) => {
      for (let at = 0; isDark && at < SCALE * SCALE; at++) {
        const pixel = ((y + EDGE) * SCALE + Math.floor(at / SCALE)) * size + (x + EDGE) * SCALE + (at % SCALE);
        pixels.fill(0, pixel * 4, pixel * 4 + 3);
      }
    }),
  );
  return jsQR(pixels, size, size)?.data;
}

describe("the picture of a code", () => {
  it("is read back as the same text", () => {
    expect(scanned("WIFI:T:WPA;S:home;P:pass;;")).toBe("WIFI:T:WPA;S:home;P:pass;;");
  });

  it("keeps accented letters", () => {
    expect(scanned("WIFI:T:WPA;S:Kávézó;P:őűá;;")).toBe("WIFI:T:WPA;S:Kávézó;P:őűá;;");
  });

  it("holds the longest name and password a network can have", () => {
    const text = `WIFI:T:WPA;S:${"n".repeat(32)};P:${"p".repeat(63)};;`;
    expect(scanned(text)).toBe(text);
  });
});
