import { describe, expect, it } from "vitest";
import type { LocalMark, Note } from "../src/pass/model";
import { offlineWords, saveStatus } from "../src/save-status";
import { INITIAL_STATE, type AppState } from "../src/state";
import { TEXT } from "../src/text";

const note = (id: string, local?: LocalMark): Note => ({ id, itemId: id, shareId: "s", folderId: null, title: "", text: "", fields: [], hasFiles: false, created: "", modified: "", ...(local ? { local } : {}) });
const state = (notes: Note[], noteId: string | null = null): AppState => ({ ...INITIAL_STATE, vaultId: "s", contents: { s: { folders: [], notes } }, noteId });

describe("offlineWords", () => {
  const offline = (notes: Note[]): AppState => ({ ...state(notes), phase: "ready", offline: true });

  it("says nothing with a connection", () => {
    expect(offlineWords({ ...offline([]), offline: false })).toBeNull();
  });

  it("says nothing before the notes are shown", () => {
    expect(offlineWords({ ...offline([]), phase: "loading" })).toBeNull();
  });

  it("says that there is no connection", () => {
    expect(offlineWords(offline([note("a")]))).toBe(TEXT.offline);
  });

  it("counts what waits for one", () => {
    expect(offlineWords(offline([note("a", "dirty"), note("b", "failed")]))).toBe(`${TEXT.offline}, 2 ${TEXT.waits}`);
  });
});

describe("saveStatus", () => {
  it("is saved when nothing waits", () => {
    expect(saveStatus(state([note("a")], "a"))).toEqual({ status: "saved", waiting: 0 });
  });

  it("tells the worst of them", () => {
    expect(saveStatus(state([note("a"), note("b", "pending"), note("c", "failed")], "a"))).toEqual({ status: "failed", waiting: 2 });
  });

  it("counts a folder and a vault that are only here, and a note on its way to another folder", () => {
    const some = state([{ ...note("a"), moving: true }]);
    some.vaults = [{ name: "V", shareId: "s", local: "pending" }];
    some.contents.s!.folders = [{ id: "f", name: "F", parentId: null, local: "failed" }];
    expect(saveStatus(some)).toEqual({ status: "failed", waiting: 3 });
  });

  it("is saving while a folder's new name or place is on its way", () => {
    expect(saveStatus({ ...state([note("a")]), changing: new Set(["f"]) })).toEqual({ status: "saving", waiting: 1 });
  });

  it("does not count a note nothing was written in", () => {
    expect(saveStatus(state([note("a", "draft")], "a"))).toEqual({ status: "saved", waiting: 0 });
  });
});
