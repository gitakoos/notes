import { describe, expect, it } from "vitest";
import type { Note } from "../src/pass/model";
import { INITIAL_STATE, lastNotes, stageOf } from "../src/state";

const account = { id: "a", name: "a@example.com" };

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
    expect(stageOf({ phase: "loading", signingIn: null, account: null })).toBe("proton");
    expect(stageOf({ phase: "loading", signingIn: null, account })).toBe("vaults");
  });

  it("asks for a sign-in again when the session of a known account is over", () => {
    expect(stageOf({ phase: "login", signingIn: null, account })).toBe("sign-in");
  });

  it("waits for the browser, and for the vaults once it is done", () => {
    expect(stageOf({ phase: "login", signingIn: "browser", account: null })).toBe("browser");
    expect(stageOf({ phase: "login", signingIn: "done", account: null })).toBe("vaults");
  });

  it("shows what went wrong", () => {
    expect(stageOf({ phase: "error", signingIn: null, account: null })).toBe("error");
  });
});
