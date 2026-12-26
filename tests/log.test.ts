import { describe, expect, it } from "vitest";
import { entriesOf, headerOf, logName } from "../src/log";
import type { Note } from "../src/pass/model";
import { parseSettings } from "../src/settings";
import { INITIAL_STATE, type AppState } from "../src/state";

const note = (over: Partial<Note> = {}): Note => ({ id: "n1", itemId: "i1", shareId: "s1", folderId: null, title: "My diary", text: "Dear diary", fields: [], hasFiles: false, created: "", modified: "", ...over });
const state = (over: Partial<AppState> = {}): AppState => ({ ...INITIAL_STATE, phase: "ready", ...over });
const having = (notes: Note[], over: Partial<AppState> = {}): AppState => state({ vaults: [{ shareId: "s1", name: "Anna", notes: 0 } as never], contents: { s1: { notes, folders: [] } }, ...over });

describe("entriesOf", () => {
  it("says nothing when nothing to tell about changed", () => {
    expect(entriesOf(state(), state({ noteId: "n1" }))).toEqual([]);
  });

  it("tells when Proton cannot be reached and when it can again", () => {
    expect(entriesOf(state(), state({ offline: true }))).toEqual([{ area: "sync", event: "offline" }]);
    expect(entriesOf(state({ offline: true }), state())).toEqual([{ area: "sync", event: "online" }]);
  });

  it("tells how much was in a vault that was read, not which one", () => {
    expect(entriesOf(having([note()]), having([note()], { readAt: { s1: 5 } }))).toEqual([{ area: "sync", event: "vault_read", fields: { notes: 1, folders: 0 } }]);
  });

  it("tells what was done to what in Proton, without its name", () => {
    const uploads = [{ at: 1, deed: "changed" as const, thing: "note" as const, id: "n1", name: "My diary", place: "Anna" }];
    expect(entriesOf(state(), state({ uploads }))).toEqual([{ area: "sync", event: "saved", fields: { deed: "changed", thing: "note" } }]);
  });

  it("does not tell the kept list of uploads again at the start", () => {
    const uploads = [{ at: 1, deed: "made" as const, thing: "note" as const, id: "n1", name: "x", place: "" }];
    expect(entriesOf(state({ phase: "loading" }), state({ phase: "loading", uploads }))).toEqual([]);
  });

  it("counts the notes that were refused, and tells when all are saved", () => {
    expect(entriesOf(having([note({ local: "pending" })]), having([note({ local: "failed" })]))).toEqual([{ area: "sync", event: "not_saved", fields: { notes: 1 } }]);
    expect(entriesOf(having([note({ local: "pending" })]), having([note()]))).toEqual([{ area: "sync", event: "all_saved" }]);
  });
});

describe("headerOf", () => {
  it("has counts and settings, and nothing that tells whose notes they are", () => {
    const secret = having([note({ local: "failed" })], { account: { id: "acc", name: "anna@example.com" } });
    const lines = headerOf(secret, parseSettings('{"lock":true,"lockAfter":15,"assistant":{"service":"local","localUrl":"http://nas.local/v1","localModel":"anna-7b"}}', "en"), "Windows 11 (19.0.0), Edg/159").join("\n");
    expect(lines).toContain("System: Windows 11 (19.0.0), Edg/159");
    expect(lines).toContain("assistant=local, lock=after 15 min");
    expect(lines).toContain("vaults=1, folders=0, notes=1, not saved=1, refused=1");
    for (const word of ["Anna", "anna", "diary", "nas.local", "s1", "acc,"]) expect(lines).not.toContain(word);
  });
});

describe("logName", () => {
  it("has the day and the minute", () => {
    expect(logName(new Date(2026, 0, 5, 9, 7))).toBe("notes-log-20260105-0907.txt");
  });
});
