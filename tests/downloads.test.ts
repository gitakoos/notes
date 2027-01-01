import { describe, expect, it } from "vitest";
import { version } from "../package.json";
import downloads from "../site/src/downloads.json";
import { fileUrl, sizeText } from "../site/src/downloads";

describe("the downloads of the website", () => {
  it("are the files of this version, one for each system", () => {
    expect(downloads.map(({ system }) => system)).toEqual(["windows", "linux", "android"]);
    expect(downloads.filter(({ name, sha256 }) => name.includes(version) && /^[0-9a-f]{64}$/.test(sha256))).toHaveLength(3);
  });

  it("lead to the file itself", () => {
    expect(fileUrl("https://github.com/a/b", "1.2.3", "x.apk")).toBe("https://github.com/a/b/releases/download/v1.2.3/x.apk");
  });

  it("show their size in megabytes", () => {
    expect(sizeText(15_724_654)).toBe("15.7 MB");
  });
});
