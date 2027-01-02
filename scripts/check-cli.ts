/** Checks before an installer is made that the pass-cli files beside it are the known ones: our build, and what Proton and Microsoft published (docs/WINDOWS.md). */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const SUMS = {
  "notes-pass.exe": "ad930963c68f97a629f66eade74283beec63baf6e53d86238bf0f2def78c12da",
  "libcrypto-3-x64.dll": "88b1760db84d724cf5bc40be5dcbcd0a835e42c3ed239e397a61f73acabbf4c8",
  "vcruntime140.dll": "d5e4d9a3e835fa679450145d6a7d94e36573a509317111904d9b3712c30d9066",
};

for (const [name, sum] of Object.entries(SUMS)) {
  const found = createHash("sha256").update(readFileSync(`src-tauri/pass-cli/${name}`)).digest("hex");
  if (found !== sum) throw new Error(`src-tauri/pass-cli/${name} is not the known file: ${found}`);
}
