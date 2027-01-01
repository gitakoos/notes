import { beforeEach, expect, it, vi } from "vitest";
import type { Note } from "../src/pass/model";

const api = vi.hoisted(() => ({ createNote: vi.fn(), createFolder: vi.fn(), updateNote: vi.fn(), moveNote: vi.fn(), readNote: vi.fn(), readContent: vi.fn() }));
vi.mock("../src/pass/api", async (original) => ({ ...(await original<typeof import("../src/pass/api")>()), ...api }));

vi.mock("../src/phone", () => ({ isPhone: false }));

const { patchNote, store } = await import("../src/app-store");
const { createHands } = await import("../src/hands");
const { saves } = await import("../src/saving");
const { findNote, INITIAL_STATE } = await import("../src/state");
const { TEXT } = await import("../src/text");

const NOTE: Note = { id: "n", itemId: "real", shareId: "v", folderId: null, title: "Old", text: "one", fields: [], hasFiles: false, created: "", modified: "" };
const hands = createHands({
  commit: () => undefined,
  changeNote: (id, change) => {
    patchNote(id, { ...change, local: "dirty" });
    saves.touch(id);
  },
});

beforeEach(() => {
  vi.resetAllMocks();
  api.createNote.mockResolvedValue("made");
  api.createFolder.mockResolvedValue("folder");
  api.readContent.mockResolvedValue({ notes: [NOTE], folders: [], unopened: new Set() });
  api.readNote.mockResolvedValue(NOTE);
  store.set({ ...INITIAL_STATE, phase: "ready", account: { id: "a", name: "" }, vaults: [{ name: "V", shareId: "v" }], contents: { v: { folders: [], notes: [NOTE] } } });
});

it("makes a note in a new folder and waits until Proton has it", async () => {
  const { id, saved } = await hands.makeNote("v", ["Bills"], "Plan", "text");
  expect(saved).toBe("saved");
  expect(api.createFolder).toHaveBeenCalledWith("v", null, "Bills");
  expect(api.createNote).toHaveBeenCalledWith("v", "folder", "Plan", "text");
  expect(findNote(store.current, id)).toMatchObject({ itemId: "made", title: "Plan", text: "text" });
});

it("keeps a note on this device without a connection", async () => {
  store.set({ offline: true });
  const { id, saved } = await hands.makeNote("v", [], "Plan", "text");
  expect(saved).toBe("waits");
  expect(findNote(store.current, id)).toMatchObject({ local: "dirty" });
  expect(api.createNote).not.toHaveBeenCalled();
});

it("does not make a note that is too long", async () => {
  await expect(hands.makeNote("v", [], "Plan", "x".repeat(25_001))).rejects.toThrow("too long");
  expect(store.current.contents.v!.notes).toHaveLength(1);
});

it("puts an earlier text back only while nobody changed it since", async () => {
  const written = { title: "Old", text: "two" };
  expect(await hands.change("n", written)).toBe("saved");
  expect(api.updateNote).toHaveBeenCalledWith("v", "real", "Old", "two");
  hands.putBack("n", written, { title: "Old", text: "one" });
  expect(findNote(store.current, "n")!.text).toBe("one");
  patchNote("n", { text: "typed" });
  hands.putBack("n", written, { title: "Old", text: "one" });
  expect(findNote(store.current, "n")!.text).toBe("typed");
  expect(store.current.toast?.text).toBe(TEXT.undoGone);
});

it("tells when a note cannot be moved back because it is gone", async () => {
  store.set({ contents: { v: { folders: [], notes: [] } } });
  hands.moveBack("n", []);
  await vi.waitFor(() => expect(store.current.toast?.text).toBe(`${TEXT.moveFailed} The note is gone.`));
});

it("tells that Proton refused a change", async () => {
  api.updateNote.mockRejectedValue(new Error("the note is too long"));
  expect(await hands.change("n", { title: "Old", text: "two" })).toBe("refused");
});

it("tells whether Proton took a move, and puts the note back when not", async () => {
  api.moveNote.mockResolvedValueOnce(undefined);
  expect(await hands.move("n", ["Bills"])).toBe("saved");
  api.moveNote.mockRejectedValueOnce(new Error("no"));
  expect(await hands.move("n", [])).toBe("refused");
  expect(findNote(store.current, "n")!.folderId).toBe("folder");
});
