import { beforeEach, expect, it, vi } from "vitest";
import type { FileReader, WantedFiles } from "../src/pass/api";
import type { Attachment, Note } from "../src/pass/model";

const readFiles = vi.hoisted(() => vi.fn());
vi.mock("../src/pass/api", async (original) => ({ ...(await original<typeof import("../src/pass/api")>()), readFiles }));

const { store } = await import("../src/app-store");
const { listAgain, loadFiles } = await import("../src/attached");
const { pictureOf } = await import("../src/pictures");
const { INITIAL_STATE } = await import("../src/state");

const file = (id: string, name: string): Attachment => ({ id, name, mime: "", size: 1 });
const BYTES = new Uint8Array([1]);
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));
let count = 0;

/** An open note with a new id, because what was read of a note is known until the app stops. */
function open(over: Partial<Note>, files: Record<string, Attachment[]> = {}): Note {
  const note: Note = { id: `n${++count}`, itemId: `i${count}`, shareId: "v", folderId: null, title: "n", text: "", fields: [], hasFiles: true, created: "", modified: "", ...over };
  store.set({ ...INITIAL_STATE, phase: "ready", account: { id: "a", name: "" }, vaults: [{ name: "V", shareId: "v" }], contents: { v: { folders: [], notes: [note] } }, files: Object.fromEntries(Object.values(files).map((list) => [note.id, list])) });
  return note;
}

/** Proton with these files: it gives the named and the asked ones, all others only in the list. */
const answerWith = (files: readonly Attachment[]) => async (_account: string, _share: string, _item: string, { ids, names = [] }: WantedFiles, reader: FileReader): Promise<void> => {
  const coming = files.filter(({ id, name }) => ids.includes(id) || names.includes(name)).map(({ id }) => id);
  reader.listed?.([...files], coming);
  coming.forEach((id) => reader.read(id, BYTES));
};

beforeEach(() => void readFiles.mockReset());

it("reads the list and the pictures of the text with one call", async () => {
  const files = [file("p1", "a.png"), file("p2", "b.png"), file("d1", "c.pdf")];
  readFiles.mockImplementation(answerWith(files));
  const note = open({ text: "![[a.png]]\n![[sub/b.png]]" });
  loadFiles(note);
  await settled();
  expect(store.current.files[note.id]).toEqual(files);
  expect(pictureOf(note, files, "a.png")).toHaveProperty("url");
  expect(pictureOf(note, files, "sub/b.png")).toHaveProperty("url");
  expect(readFiles).toHaveBeenCalledTimes(1);
});

it("reads the list of a note only once", async () => {
  readFiles.mockImplementation(answerWith([file("p3", "a.png")]));
  const note = open({});
  loadFiles(note);
  loadFiles(note);
  await settled();
  loadFiles(note);
  await settled();
  expect(readFiles).toHaveBeenCalledTimes(1);
  listAgain(note.id);
  loadFiles(note);
  await settled();
  expect(readFiles).toHaveBeenCalledTimes(2);
});

it("keeps the known list when Proton cannot be reached", async () => {
  readFiles.mockRejectedValue(new Error("offline"));
  const known = [file("p4", "a.png")];
  const note = open({}, { known });
  loadFiles(note);
  await settled();
  expect(store.current.files[note.id]).toEqual(known);
});

it("tells when an unknown list cannot be read, and tries again only when asked", async () => {
  readFiles.mockRejectedValue(new Error("offline"));
  const note = open({});
  loadFiles(note);
  await settled();
  expect(store.current.files[note.id]).toBe("failed");
  loadFiles(note);
  expect(readFiles).toHaveBeenCalledTimes(1);
});

it("asks for all pictures of a text at once", async () => {
  const files = [file("p5", "a.png"), file("p6", "b.png"), file("p7", "other.png")];
  readFiles.mockImplementation(answerWith(files));
  const note = open({ text: "![[a.png]] ![[b.png]]" });
  expect(pictureOf(note, files, "a.png")).toBe("loading");
  expect(pictureOf(note, files, "b.png")).toBe("loading");
  await settled();
  expect(readFiles).toHaveBeenCalledTimes(1);
  expect(readFiles.mock.calls[0]![3].ids).toEqual(["p5", "p6"]);
  expect(pictureOf(note, files, "b.png")).toHaveProperty("url");
});

it("shows a picture that did not come as missing", async () => {
  readFiles.mockResolvedValue(undefined);
  const files = [file("p8", "a.png")];
  const note = open({ text: "![[a.png]]" });
  expect(pictureOf(note, files, "a.png")).toBe("loading");
  await settled();
  expect(pictureOf(note, files, "a.png")).toBe("missing");
});
