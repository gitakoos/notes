import { describe, expect, it } from "vitest";
import type { Note } from "../src/pass/model";
import { canShare, canWrite, folderBeside, homelessNotes, INITIAL_STATE, lastNotes, stageOf } from "../src/state";

const account = { id: "a", name: "a@example.com" };

describe("a vault shared by somebody else", () => {
  const vaults = [{ name: "Own", shareId: "own" }, { name: "Edited", shareId: "edited", access: "edit" as const }, { name: "Seen", shareId: "seen", access: "view" as const }];

  it("can be written unless it is shared only to be looked at", () => {
    expect(["own", "edited", "seen"].map((id) => canWrite({ vaults }, id))).toEqual([true, true, false]);
  });

  it("cannot be shared on", () => {
    expect(["own", "edited", "seen"].map((id) => canShare({ vaults }, id))).toEqual([true, false, false]);
  });

  it("does not hold back a note whose vault is not known", () => {
    expect(canWrite({ vaults }, "gone")).toBe(true);
  });
});

describe("lastNotes", () => {
  const note = (id: string, modified: string, over: Partial<Note> = {}): Note => ({ id, modified, ...over }) as Note;
  const contents = {
    a: { folders: [], notes: [note("old", "2026-01-01"), note("new", "2026-12-01")] },
    b: { folders: [], notes: [note("middle", "2026-06-01"), note("empty", "2026-12-20", { local: "draft" })] },
  };

  it("has the ones opened last first, then the ones changed last", () => {
    expect(lastNotes({ ...INITIAL_STATE, contents, recent: ["old"] }, 8).map(({ id }) => id)).toEqual(["old", "new", "middle"]);
  });

  it("leaves out an opened note that is gone", () => {
    expect(lastNotes({ ...INITIAL_STATE, contents, recent: ["gone"] }, 8).map(({ id }) => id)).toEqual(["new", "middle", "old"]);
  });

  it("stops at the limit", () => {
    expect(lastNotes({ ...INITIAL_STATE, contents, recent: ["old"] }, 2).map(({ id }) => id)).toEqual(["old", "new"]);
  });
});

describe("stageOf", () => {
  it("waits for Proton until the account is known, then for the vaults", () => {
    expect(stageOf({ phase: "loading", signingIn: null, extraPassword: null, account: null })).toBe("proton");
    expect(stageOf({ phase: "loading", signingIn: null, extraPassword: null, account })).toBe("vaults");
  });

  it("asks for a sign-in again when the session of a known account is over", () => {
    expect(stageOf({ phase: "login", signingIn: null, extraPassword: null, account })).toBe("sign-in");
  });

  it("waits for the browser, and for the vaults once it is done", () => {
    expect(stageOf({ phase: "login", signingIn: "browser", extraPassword: null, account: null })).toBe("browser");
    expect(stageOf({ phase: "login", signingIn: "done", extraPassword: null, account: null })).toBe("vaults");
  });

  it("asks for the extra password, again after a wrong one, and waits while it is checked", () => {
    expect(stageOf({ phase: "login", signingIn: "browser", extraPassword: "wanted", account: null })).toBe("extra-password");
    expect(stageOf({ phase: "login", signingIn: "browser", extraPassword: "wrong", account: null })).toBe("extra-password");
    expect(stageOf({ phase: "login", signingIn: "browser", extraPassword: "given", account: null })).toBe("proton");
  });

  it("goes on to the vaults after the extra password", () => {
    expect(stageOf({ phase: "login", signingIn: "done", extraPassword: "given", account: null })).toBe("vaults");
  });

  it("shows what went wrong", () => {
    expect(stageOf({ phase: "error", signingIn: null, extraPassword: null, account: null })).toBe("error");
  });
});

describe("homelessNotes", () => {
  it("has the unsaved notes of vaults that are gone, and no others", () => {
    const note = (id: string, shareId: string, over: Partial<Note> = {}): Note => ({ id, itemId: null, shareId, folderId: null, title: id, text: "", fields: [], hasFiles: false, created: "", modified: "", ...over });
    const contents = {
      here: { folders: [], notes: [note("waits", "here", { local: "dirty" })] },
      gone: { folders: [], notes: [note("lost", "gone", { local: "failed" }), note("saved", "gone", { itemId: "i" })] },
    };
    const state = { ...INITIAL_STATE, phase: "ready" as const, vaults: [{ name: "Here", shareId: "here" }], contents };
    expect(homelessNotes(state).map((n) => n.id)).toEqual(["lost"]);
    expect(homelessNotes({ ...state, phase: "loading" })).toEqual([]);
  });
});

describe("folderBeside", () => {
  const folders = [
    { id: "flat", name: "Flat", parentId: null },
    { id: "renovation", name: "Renovation", parentId: "flat" },
    { id: "network", name: "Network", parentId: null },
  ];
  const at = (folderId: string | null) => ({ vaultId: "home", folderId, contents: { home: { notes: [], folders } } });

  it("keeps the list a note is opened from", () => {
    expect(folderBeside(at(null), "home", "renovation")).toBeNull();
    expect(folderBeside(at("flat"), "home", "renovation")).toBe("flat");
  });

  it("goes to the folder of a note that is not in the list", () => {
    expect(folderBeside(at("network"), "home", "renovation")).toBe("renovation");
    expect(folderBeside(at("network"), "home", null)).toBeNull();
    expect(folderBeside(at(null), "work", "servers")).toBe("servers");
  });
});
