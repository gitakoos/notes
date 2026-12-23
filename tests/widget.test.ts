import { describe, expect, it } from "vitest";
import { placeName, placeState } from "../src/pass/widget";

const vaults = [{ name: "Home", shareId: "home" }];
const folders = [
  { id: "diary", name: "Diary", parentId: null },
  { id: "2026", name: "2026", parentId: "diary" },
];
const contents = { home: { notes: [], folders } };

describe("placeState", () => {
  it("is unset for a widget that has no place yet", () => {
    expect(placeState({ shareId: null, folderId: null }, vaults, contents)).toBe("unset");
  });

  it("is unset again when the vault is gone", () => {
    expect(placeState({ shareId: "work", folderId: null }, vaults, contents)).toBe("unset");
  });

  it("is unset again when the folder is gone", () => {
    expect(placeState({ shareId: "home", folderId: "old" }, vaults, contents)).toBe("unset");
  });

  it("is unread until the notes of the vault are there", () => {
    expect(placeState({ shareId: "home", folderId: "diary" }, vaults, {})).toBe("unread");
  });

  it("is ready for a folder and for the top of the vault", () => {
    expect(placeState({ shareId: "home", folderId: "2026" }, vaults, contents)).toBe("ready");
    expect(placeState({ shareId: "home", folderId: null }, vaults, contents)).toBe("ready");
  });
});

describe("placeName", () => {
  it("names the vault and the folders down to the place", () => {
    expect(placeName(vaults[0]!, folders, "2026")).toBe("Home › Diary › 2026");
    expect(placeName(vaults[0]!, folders, null)).toBe("Home");
  });
});
