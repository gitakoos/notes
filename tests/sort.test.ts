import { describe, expect, it } from "vitest";
import type { Folder, Note, Vault } from "../src/pass/model";
import { naturalSort, sortFolders, sortNotes } from "../src/pass/sort";
import { INITIAL_STATE, type AppState } from "../src/state";
import { sortVaults } from "../src/vaults";

const note = (id: string, title: string, created: string, modified: string): Note => ({ id, itemId: id, shareId: "s", folderId: null, title, text: "", fields: [], hasFiles: false, created, modified });
const notes = [note("1", "Öböl", "2026-01-01", "2026-03-01"), note("2", "Alma", "2026-02-01", "2026-02-01"), note("3", "Alma 10", "2026-03-01", "2026-01-01"), note("4", "Alma 9", "2026-04-01", "2026-04-01")];
const ids = (list: readonly { id: string }[]): string => list.map((item) => item.id).join("");

describe("sortNotes", () => {
  it("starts with the note changed last", () => {
    expect(ids(sortNotes(notes, naturalSort("modified")))).toBe("4123");
  });

  it("sorts by when they were made, the oldest first", () => {
    expect(ids(sortNotes(notes, { by: "created", asc: true }))).toBe("1234");
  });

  it("sorts titles as in a Hungarian list, numbers by their value", () => {
    expect(ids(sortNotes(notes, naturalSort("title")))).toBe("2431");
  });

  it("leaves the list it got as it was", () => {
    sortNotes(notes, naturalSort("title"));
    expect(ids(notes)).toBe("1234");
  });
});

describe("sortFolders", () => {
  const folders: Folder[] = [{ id: "a", name: "A", parentId: null }, { id: "b", name: "B", parentId: null }];

  it("turns round only for titles from Z", () => {
    expect(ids(sortFolders(folders, { by: "title", asc: false }))).toBe("ba");
    expect(ids(sortFolders(folders, naturalSort("modified")))).toBe("ab");
  });
});

describe("sortVaults", () => {
  const vaults: Vault[] = [{ name: "A", shareId: "a" }, { name: "B", shareId: "b" }, { name: "C", shareId: "c" }];
  const state: AppState = { ...INITIAL_STATE, vaults, contents: { b: { notes, folders: [] }, c: { notes: [notes[0]!], folders: [] } } };
  const order = (list: Vault[]): string => list.map((vault) => vault.shareId).join("");

  it("puts the one with the most notes first", () => {
    expect(order(sortVaults(state, vaults, naturalSort("notes"), []))).toBe("bca");
  });

  it("puts the one used last first, the never used ones after them by name", () => {
    expect(order(sortVaults(state, vaults, naturalSort("recent"), ["c"]))).toBe("cab");
  });

  it("sorts by name from Z", () => {
    expect(order(sortVaults(state, vaults, { by: "name", asc: false }, []))).toBe("cba");
  });
});
