import { describe, expect, it } from "vitest";
import type { Note, Vault } from "../src/pass/model";
import { INITIAL_STATE, type AppState } from "../src/state";
import { findVaults, likelyVaults, readingProgress, shownVaults, sortVaults, switchVaults, vaultsWithNotes } from "../src/vaults";

const note = { id: "n" } as Note;
const vault = (shareId: string, over: Partial<Vault> = {}): Vault => ({ name: `Széf ${shareId}`, shareId, ...over });
const state = (vaults: Vault[], full: string[], empty: string[], over: Partial<AppState> = {}): AppState => ({
  ...INITIAL_STATE,
  vaults,
  contents: { ...Object.fromEntries(full.map((id) => [id, { notes: [note], folders: [] }])), ...Object.fromEntries(empty.map((id) => [id, { notes: [], folders: [] }])) },
  ...over,
});
const ids = (vaults: Vault[]): string[] => vaults.map((v) => v.shareId);

describe("vaultsWithNotes", () => {
  it("leaves out the empty ones but not the ones that were not read yet", () => {
    expect(ids(vaultsWithNotes(state([vault("a"), vault("b"), vault("c")], ["a"], ["b"])))).toEqual(["a", "c"]);
  });

  it("keeps an empty vault that was made here", () => {
    expect(ids(vaultsWithNotes(state([vault("a", { local: "pending" }), vault("b"), vault("c")], [], ["a", "b", "c"], { madeHere: new Set(["b"]) })))).toEqual(["a", "b"]);
  });
});

describe("while the notes are read the first time", () => {
  const vaults = [vault("a"), vault("b"), vault("c")];
  const half = state(vaults, ["c"], ["a"], { indexing: new Set(["a", "b", "c"]) });

  it("keeps the vaults already found empty in the list", () => {
    expect(ids(vaultsWithNotes(half))).toEqual(["a", "b", "c"]);
  });

  it("does not reorder them by the notes counted so far", () => {
    expect(ids(sortVaults(half, vaults, { by: "notes", asc: false }, []))).toEqual(["a", "b", "c"]);
  });

  it("tells how many are read", () => {
    expect(readingProgress(half)).toEqual({ done: 2, total: 3 });
  });

  it("tells nothing when it is over", () => {
    expect(readingProgress(state(vaults, ["c"], ["a", "b"]))).toBeNull();
  });
});

describe("findVaults", () => {
  it("finds a name by its words, without the accents", () => {
    expect(ids(findVaults([vault("egy"), vault("ket")], "szef ket"))).toEqual(["ket"]);
  });
});

describe("likelyVaults", () => {
  it("gives the ones opened last first, then the ones with notes, up to the limit", () => {
    const some = state([vault("a"), vault("b"), vault("c"), vault("d")], ["c"], ["a", "b", "d"]);
    expect(ids(likelyVaults(some, ["d", "gone"], 3))).toEqual(["d", "c", "a"]);
  });
});

describe("switchVaults", () => {
  const some = state([vault("a"), vault("b"), vault("c"), vault("d")], ["c", "d"], ["a", "b"], { vaultId: "b" });
  const vaultSort = { by: "name", asc: true } as const;

  it("leaves out the empty vaults when the lists do, but not the open one", () => {
    expect(ids(switchVaults(some, { onlyWithNotes: true, vaultSort }, ["a", "d"], 9))).toEqual(["d", "c", "b"]);
  });

  it("has all of them when the lists do", () => {
    expect(ids(switchVaults(some, { onlyWithNotes: false, vaultSort }, ["a", "d"], 9))).toEqual(["a", "d", "c", "b"]);
  });
});

describe("shownVaults", () => {
  const some = state([vault("b"), vault("a"), vault("empty")], ["a", "b"], ["empty"]);
  const vaultSort = { by: "name", asc: true } as const;

  it("leaves out the empty ones when that is chosen", () => {
    expect(ids(shownVaults(some, { onlyWithNotes: true, vaultSort }, []))).toEqual(["a", "b"]);
    expect(ids(shownVaults(some, { onlyWithNotes: false, vaultSort }, []))).toEqual(["a", "b", "empty"]);
  });

  it("has all of them while none has a note", () => {
    expect(ids(shownVaults(state([vault("a")], [], ["a"]), { onlyWithNotes: true, vaultSort }, []))).toEqual(["a"]);
  });
});
