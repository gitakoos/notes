import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Note } from "../src/pass/model";

const api = vi.hoisted(() => ({
  attachFile: vi.fn(),
  closeOpened: vi.fn(),
  createFolder: vi.fn(),
  createVault: vi.fn(),
  exportHost: { open: vi.fn(), note: vi.fn(), file: vi.fn() },
  importNotes: vi.fn(),
  listAttachments: vi.fn(),
  listVaults: vi.fn(),
  pickFolder: vi.fn(),
  readContent: vi.fn(),
  readPicked: vi.fn(),
  localStore: {},
  OfflineError: class OfflineError extends Error {},
  SignedOutError: class SignedOutError extends Error {},
}));
vi.mock("../src/pass/api", () => api);
vi.mock("../src/phone", () => ({ isPhone: false }));

const { store } = await import("../src/app-store");
const { INITIAL_STATE } = await import("../src/state");
const { TEXT } = await import("../src/text");
const { exportVault, importInto } = await import("../src/transfer");

const file = (id: number, place: string) => ({ id, place, size: 1, created: 1, modified: 2 });
const TEXTS: Record<number, string> = { 1: "# Beds\nsee [[Welcome]]\n![[bed.png]]", 2: "hello" };
const BEDS = file(1, "Garden/Beds.md");
const WELCOME = file(2, "Welcome.md");
const PICTURE = file(3, "bed.png");
const SOURCE = { folder: { name: "Vault", files: [] }, notes: [BEDS, WELCOME], folders: ["Garden"], others: [PICTURE, file(4, "unused.png")] };
const note = (id: string, over: Partial<Note>): Note => ({ id, itemId: id, shareId: "v", folderId: null, title: id, text: "", modified: "2026-01-02 10:00:00", fields: [], hasFiles: false, ...over }) as Note;
const quiet = { step: () => undefined, isStopped: () => false };

let there: Note[];

beforeEach(() => {
  vi.resetAllMocks();
  there = [];
  store.set({ ...INITIAL_STATE, vaults: [{ shareId: "v", vaultId: "v", name: "Mine" }] as never, contents: { v: { folders: [], notes: [] } } });
  api.readContent.mockImplementation(async () => ({ folders: [{ id: "f", parentId: null, name: "Garden" }].slice(api.createFolder.mock.calls.length ? 0 : 1), notes: there, unopened: new Set() }));
  api.readPicked.mockImplementation(async (id: number) => new TextEncoder().encode(TEXTS[id]));
  api.createFolder.mockResolvedValue("f");
  api.listAttachments.mockResolvedValue([]);
  api.importNotes.mockImplementation(async (_: string, notes: unknown[]) => notes.map((_note, index) => `new${index}`));
});

describe("importInto", () => {
  it("makes the folders, then the notes in them, then attaches what their text shows", async () => {
    const result = await importInto(SOURCE as never, "v", quiet);
    expect(api.createFolder.mock.calls[0]).toContain("Garden");
    expect(api.importNotes.mock.calls[0]![1]).toMatchObject([{ title: "Beds", folderId: "f", created: 1, modified: 2 }, { title: "Welcome", note: "hello", folderId: null }]);
    expect(api.attachFile.mock.calls).toEqual([["v", "new0", 3, "bed.png"]]);
    expect(result).toMatchObject({ notes: 2, files: 1, same: 0, left: 1, failures: [] });
  });

  it("does not make a note again, but attaches the file it still lacks", async () => {
    await importInto(SOURCE as never, "v", quiet);
    const made = api.importNotes.mock.calls[0]![1] as { title: string; note: string }[];
    const folders = [{ id: "f", parentId: null, name: "Garden" }];
    there = [note("a", { title: made[0]!.title, text: made[0]!.note, folderId: "f" }), note("b", { title: "Welcome", text: "hello" })];
    api.readContent.mockImplementation(async () => ({ folders, notes: there, unopened: new Set() }));
    store.set({ contents: { v: { folders, notes: there } } as never });
    api.importNotes.mockClear();
    api.attachFile.mockClear();
    const result = await importInto(SOURCE as never, "v", quiet);
    expect(api.importNotes).not.toHaveBeenCalled();
    expect(api.attachFile.mock.calls).toEqual([["v", "a", 3, "bed.png"]]);
    expect(result).toMatchObject({ notes: 0, same: 2 });
  });

  it("takes over the rest when Proton refuses one note", async () => {
    api.importNotes.mockImplementation(async (_: string, notes: { title: string }[]) => {
      if (notes.some(({ title }) => title === "Welcome")) throw new Error("refused");
      return ["new"];
    });
    const result = await importInto(SOURCE as never, "v", quiet);
    expect(result.notes).toBe(1);
    expect(result.failures).toEqual([{ name: "Welcome.md", why: "refused" }]);
  });

  it("does not make a note again that is there although Proton answered with an error", async () => {
    api.importNotes.mockImplementationOnce(async (_: string, notes: { title: string; note: string }[]) => {
      there = [note("w", { title: notes[1]!.title, text: notes[1]!.note })];
      throw new Error("unexpected answer");
    });
    const result = await importInto(SOURCE as never, "v", quiet);
    expect(api.importNotes.mock.calls.map(([, notes]) => notes.map(({ title }: Note) => title))).toEqual([["Beds", "Welcome"], ["Beds"]]);
    expect(result).toMatchObject({ notes: 2, failures: [] });
  });

  it("stops at once when the connection is lost", async () => {
    api.importNotes.mockRejectedValue(new api.OfflineError("offline"));
    await expect(importInto(SOURCE as never, "v", quiet)).rejects.toThrow();
    expect(api.importNotes).toHaveBeenCalledTimes(1);
  });
});

describe("exportVault", () => {
  it("leaves the secrets out and counts them", async () => {
    store.set({ contents: { v: { folders: [], notes: [note("a", { title: "Door", text: "inside", fields: [{ name: "PIN", kind: "hidden", value: "4711" }] })] } } });
    api.exportHost.open.mockResolvedValue(1);
    const result = await exportVault("v", "Mine", quiet);
    expect(api.exportHost.note.mock.calls[0]![1]).toEqual(["Door.md"]);
    expect(JSON.stringify(api.exportHost.note.mock.calls)).not.toContain("4711");
    expect(result).toMatchObject({ notes: 1, secrets: 1, failures: [] });
  });

  it("writes nothing when no folder was chosen", async () => {
    api.exportHost.open.mockResolvedValue(null);
    expect(await exportVault("v", "Mine", quiet)).toBeNull();
    expect(api.exportHost.note).not.toHaveBeenCalled();
  });

  it("writes the text of a note although its files cannot be listed", async () => {
    store.set({ contents: { v: { folders: [], notes: [note("a", { title: "Door", text: "inside", hasFiles: true })] } } });
    api.exportHost.open.mockResolvedValue(1);
    api.listAttachments.mockRejectedValue(new Error("no"));
    const result = await exportVault("v", "Mine", quiet);
    expect(api.exportHost.note).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ notes: 1, failures: [{ name: "Door", why: "no" }] });
  });

  it("has a word for a note that could not be written", async () => {
    store.set({ contents: { v: { folders: [], notes: [note("a", { title: "" })] } } });
    api.exportHost.open.mockResolvedValue(1);
    api.exportHost.note.mockRejectedValue(new Error("disk full"));
    expect((await exportVault("v", "Mine", quiet))!.failures).toEqual([{ name: TEXT.untitled, why: "disk full" }]);
  });
});
