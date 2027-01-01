/** Writes site/src/downloads.json: the size and the SHA-256 of the files of a release, for the website. Run it on the finished files: `npm run downloads -- <files>`. */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";
import type { Download } from "../site/src/downloads.ts";

const SYSTEMS: Record<string, Download["system"]> = { exe: "windows", flatpak: "linux", apk: "android" };

const downloads = process.argv.slice(2).map((path): Download => {
  const data = readFileSync(path);
  const system = SYSTEMS[path.split(".").pop() ?? ""];
  if (!system) throw new Error(`not a file of a release: ${path}`);
  return { system, name: basename(path), size: data.length, sha256: createHash("sha256").update(data).digest("hex") };
});
if (new Set(downloads.map(({ system }) => system)).size !== 3) throw new Error("one file for each system: exe, flatpak, apk");
writeFileSync("site/src/downloads.json", `${JSON.stringify(downloads, null, 2)}\n`);
