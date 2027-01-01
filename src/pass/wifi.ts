import type { ExtraField } from "./model";

/** What stands for itself in the text of the code and would end a value there. */
const escaped = (value: string): string => value.replace(/[\\;,:"]/g, "\\$&");

/** The text of the QR code that phones join a network with; null while the network has no name. */
export function wifiCode(fields: readonly ExtraField[]): string | null {
  const valueAt = (place: string): string => fields.find((field) => field.place === place)?.value ?? "";
  const [name, password, security] = [valueAt("ssid"), valueAt("password"), valueAt("security")];
  if (!name) return null;
  // (phones take WPA for WPA2 and WPA3 too)
  const kind = !password ? "nopass" : /^wep$/i.test(security) ? "WEP" : "WPA";
  return `WIFI:T:${kind};S:${escaped(name)};${password ? `P:${escaped(password)};` : ""};`;
}
