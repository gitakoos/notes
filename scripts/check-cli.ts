/** Checks before an installer is made that the pass-cli files beside it are the known ones: our build, and what Proton and Microsoft published (docs/WINDOWS.md). */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const SUMS = {
  "notes-pass.exe": "cf7a89a93aa0d5e383da579643a9c912bbc1401363b3605040bb5cfe911d6564",
  "libcrypto-3-x64.dll": "88b1760db84d724cf5bc40be5dcbcd0a835e42c3ed239e397a61f73acabbf4c8",
  "vcruntime140.dll": "d5e4d9a3e835fa679450145d6a7d94e36573a509317111904d9b3712c30d9066",
};

for (const [name, sum] of Object.entries(SUMS)) {
  const found = createHash("sha256").update(readFileSync(`src-tauri/pass-cli/${name}`)).digest("hex");
  if (found !== sum) throw new Error(`src-tauri/pass-cli/${name} is not the known file: ${found}`);
}
