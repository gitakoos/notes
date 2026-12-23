import { describe, expect, it } from "vitest";
import type { LocalMark, Note } from "../src/pass/model";
import { saveStatus } from "../src/save-status";
import { INITIAL_STATE, type AppState } from "../src/state";

const note = (id: string, local?: LocalMark): Note => ({ id, itemId: id, shareId: "s", folderId: null, title: "", text: "", fields: [], hasFiles: false, created: "", modified: "", ...(local ? { local } : {}) });
const state = (notes: Note[], noteId: string | null = null): AppState => ({ ...INITIAL_STATE, vaultId: "s", contents: { s: { folders: [], notes } }, noteId });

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
