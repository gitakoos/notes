import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ExtraField, Folder, Note } from "../src/pass/model";

const api = vi.hoisted(() => ({
  changeField: vi.fn(),
  changeVault: vi.fn(),
  createFolder: vi.fn(),
  createNote: vi.fn(),
  createVault: vi.fn(),
  deleteFolder: vi.fn(),
  listVaults: vi.fn(),
  moveFolder: vi.fn(),
  moveNote: vi.fn(),
  readContent: vi.fn(),
  readNote: vi.fn(),
  readTrashed: vi.fn(),
  renameFolder: vi.fn(),
  trashNote: vi.fn(),
  updateNote: vi.fn(),
  localStore: {},
  OfflineError: class OfflineError extends Error {},
  RefusedError: class RefusedError extends Error {},
  SignedOutError: class SignedOutError extends Error {},
}));
vi.mock("../src/pass/api", () => api);

const { store } = await import("../src/app-store");
const { addFolder, addVault, changeVault, dropFolder, dropVault, moveFolder, nameFolder, retryPlace, retryPlaces } = await import("../src/places");
const { putInFolder, rehome, saveAll, saveNotes, saves, trashNotes } = await import("../src/saving");
const { INITIAL_STATE } = await import("../src/state");
const { TEXT } = await import("../src/text");
const { onUndo } = await import("../src/undoing");

const folder = (id: string, over: Partial<Folder> = {}): Folder => ({ id, name: id, parentId: null, ...over });
const note = (id: string, over: Partial<Note> = {}): Note => ({ id, itemId: id, shareId: "v", folderId: null, title: id, text: "", fields: [], hasFiles: false, created: "", modified: "", ...over });
const show = (folders: Folder[], notes: Note[] = []): void => store.set({ ...INITIAL_STATE, phase: "ready", vaults: [{ name: "V", shareId: "v" }], vaultId: "v", contents: { v: { folders, notes } } });
const folders = (id = "v"): Folder[] => store.current.contents[id]!.folders;
const theNote = (id: string): Note | undefined => store.current.contents.v!.notes.find((n) => n.id === id);
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  vi.resetAllMocks();
  api.readContent.mockResolvedValue({ notes: [], folders: [], unopened: new Set() });
  api.readNote.mockImplementation(async (_shareId: string, id: string) => note(id));
  show([]);
});

describe("a new folder", () => {
  it("is there at once and gets its Proton id later, with the notes in it", async () => {
    api.createFolder.mockResolvedValue("real");
    const id = addFolder("v", null, "Levesek");
    expect(folders()).toMatchObject([{ id, name: "Levesek", local: "pending" }]);
    store.set({ contents: { v: { folders: folders(), notes: [note("n", { folderId: id })] } }, folderId: id });
    await settled();
    expect(folders()).toMatchObject([{ id: "real", name: "Levesek" }]);
    expect(folders()[0]?.local).toBeUndefined();
    expect(theNote("n")?.folderId).toBe("real");
    expect(store.current.folderId).toBe("real");
  });

  it("stays with a mark when it is refused, and can be tried again", async () => {
    api.createFolder.mockRejectedValueOnce(new Error("refused")).mockResolvedValueOnce("real");
    addFolder("v", null, "Levesek");
    await settled();
    expect(folders()[0]?.local).toBe("failed");
    expect(store.current.toast?.kind).toBe("error");
    await retryPlaces();
    expect(folders()).toMatchObject([{ id: "real" }]);
  });

  it("is not made twice when the answer was lost", async () => {
    api.createFolder.mockRejectedValueOnce(new Error("lost"));
    addFolder("v", null, "Levesek");
    await settled();
    api.readContent.mockResolvedValue({ notes: [], folders: [folder("real", { name: "Levesek" })] });
    await retryPlaces();
    expect(api.createFolder).toHaveBeenCalledTimes(1);
    expect(folders()).toMatchObject([{ id: "real" }]);
  });

  it("is not made twice when it was renamed after the answer was lost", async () => {
    api.createFolder.mockRejectedValueOnce(new Error("lost"));
    const id = addFolder("v", null, "Levesek");
    await settled();
    nameFolder(id, "Leves");
    api.readContent.mockResolvedValue({ notes: [], folders: [folder("real", { name: "Levesek" })] });
    await retryPlaces();
    await settled();
    expect(api.createFolder).toHaveBeenCalledTimes(1);
    expect(api.renameFolder).toHaveBeenCalledWith("v", "real", "Leves");
    expect(folders()).toMatchObject([{ id: "real", name: "Leves" }]);
  });

  it("can still be meant by its first id when Proton has already answered", async () => {
    api.createFolder.mockResolvedValueOnce("outer").mockResolvedValueOnce("inner");
    const id = addFolder("v", null, "Kint");
    await settled();
    store.set({ contents: { v: { folders: folders(), notes: [note("n")] } } });
    addFolder("v", id, "Bent");
    putInFolder(["n"], id);
    await settled();
    expect(folders().find((f) => f.name === "Bent")).toMatchObject({ id: "inner", parentId: "outer" });
    expect(theNote("n")).toMatchObject({ folderId: "outer", moving: undefined });
  });

  it("waits for the folder it is in", async () => {
    api.createFolder.mockResolvedValueOnce("outer").mockResolvedValueOnce("inner");
    const outer = addFolder("v", null, "Kint");
    addFolder("v", outer, "Bent");
    await settled();
    expect(api.createFolder.mock.calls).toEqual([
      ["v", null, "Kint"],
      ["v", "outer", "Bent"],
    ]);
  });

  it("is not sent at all when it is deleted right away", async () => {
    dropFolder(addFolder("v", null, "Levesek"));
    await settled();
    expect(api.createFolder).not.toHaveBeenCalled();
  });

  it("is deleted in Proton too when it is deleted here while it is made", async () => {
    let answer: (id: string) => void = () => undefined;
    api.createFolder.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const id = addFolder("v", null, "Levesek");
    await settled();
    dropFolder(id);
    answer("real");
    await settled();
    expect(folders()).toEqual([]);
    expect(api.deleteFolder).toHaveBeenCalledWith("v", "real");
  });
});

describe("a new vault", () => {
  it("is made first, then what was written in it", async () => {
    api.createVault.mockResolvedValue("real-v");
    api.createFolder.mockResolvedValue("real-f");
    api.createNote.mockResolvedValue("real-n");
    const id = addVault("Utazás");
    store.set({ vaultId: id });
    const inside = addFolder(id, null, "Róma");
    store.set({ contents: { ...store.current.contents, [id]: { folders: folders(id), notes: [note("n", { itemId: null, shareId: id, folderId: inside, title: "Jegyek", local: "dirty" })] } } });
    await saveAll();
    expect(store.current.vaultId).toBe("real-v");
    expect(api.createFolder).toHaveBeenCalledWith("real-v", null, "Róma");
    expect(api.createNote).toHaveBeenCalledWith("real-v", "real-f", "Jegyek", "");
    expect(store.current.contents["real-v"]?.notes).toMatchObject([{ id: "n", itemId: "real-n", folderId: "real-f" }]);
  });
});

describe("a refused vault", () => {
  it("can get another name and be tried again", async () => {
    api.createVault.mockRejectedValueOnce(new Error("refused")).mockResolvedValueOnce("real-v");
    api.listVaults.mockResolvedValue({ vaults: [], unopened: new Set() });
    const id = addVault("Rossz");
    await settled();
    expect(store.current.vaults.find((v) => v.shareId === id)?.local).toBe("failed");
    changeVault(id, { name: "Jó" });
    expect(await retryPlace(id)).toBe(true);
    expect(api.createVault).toHaveBeenLastCalledWith("Jó");
    expect(store.current.vaults).toMatchObject([{ shareId: "real-v" }, { shareId: "v" }]);
  });

  it("can be forgotten", async () => {
    api.createVault.mockRejectedValue(new Error("refused"));
    const id = addVault("Rossz");
    await settled();
    dropVault(id);
    expect(store.current.vaults.map((v) => v.shareId)).toEqual(["v"]);
    expect(store.current.contents[id]).toBeUndefined();
  });

  it("keeps what was written meanwhile in the same vault read from Proton", async () => {
    api.createVault.mockRejectedValueOnce(new Error("lost"));
    const id = addVault("Utazás");
    await settled();
    store.set({
      vaults: [...store.current.vaults, { name: "Utazás", shareId: "real-v" }],
      contents: { ...store.current.contents, [id]: { folders: [], notes: [note("a", { itemId: null, shareId: id })] }, "real-v": { folders: [], notes: [note("b", { shareId: "real-v" })] } },
    });
    api.listVaults.mockResolvedValue({ vaults: [{ name: "Utazás", shareId: "real-v" }], unopened: new Set() });
    await retryPlace(id);
    expect(store.current.contents["real-v"]?.notes.map((n) => [n.id, n.shareId])).toEqual([
      ["a", "real-v"],
      ["b", "real-v"],
    ]);
    expect(store.current.vaults.map((v) => v.shareId)).toEqual(["real-v", "v"]);
  });
});

describe("an existing folder", () => {
  it("gets its old name back when the new one is refused", async () => {
    show([folder("f", { name: "Régi" })]);
    api.renameFolder.mockRejectedValue(new Error("refused"));
    nameFolder("f", "Új");
    expect(folders()[0]?.name).toBe("Új");
    await settled();
    expect(folders()[0]?.name).toBe("Régi");
  });

  it("comes back when it cannot be deleted", async () => {
    show([folder("f")]);
    api.deleteFolder.mockRejectedValue(new Error("the folder is not empty"));
    dropFolder("f");
    expect(folders()).toEqual([]);
    await settled();
    expect(folders()).toMatchObject([{ id: "f" }]);
  });
});

describe("moving a folder", () => {
  it("shows it in the other one at once and tells Proton", async () => {
    show([folder("a"), folder("b")]);
    moveFolder("a", "b");
    expect(folders().find((f) => f.id === "a")?.parentId).toBe("b");
    expect([...store.current.changing]).toEqual(["a"]);
    await settled();
    expect(api.moveFolder.mock.calls).toEqual([["v", "a", "b"]]);
    expect(store.current.changing.size).toBe(0);
  });

  it("goes back where it was when it is refused", async () => {
    show([folder("a", { parentId: "b" }), folder("b")]);
    api.moveFolder.mockRejectedValue(new Error("refused"));
    moveFolder("a", null);
    await settled();
    expect(folders().find((f) => f.id === "a")?.parentId).toBe("b");
    expect(store.current.toast?.kind).toBe("error");
  });

  it("goes back to what Proton has when two moves are refused", async () => {
    show([folder("a"), folder("b"), folder("c")]);
    api.moveFolder.mockRejectedValue(new Error("refused"));
    moveFolder("a", "b");
    moveFolder("a", "c");
    await settled();
    expect(folders().find((f) => f.id === "a")?.parentId).toBeNull();
  });

  it("does nothing when it would go into itself", async () => {
    show([folder("a"), folder("b", { parentId: "a" })]);
    moveFolder("a", "b");
    await settled();
    expect(api.moveFolder).not.toHaveBeenCalled();
    expect(folders().find((f) => f.id === "a")?.parentId).toBeNull();
  });

  it("sends moves in the order they were made", async () => {
    show([folder("a"), folder("b", { parentId: "a" })]);
    let answer: () => void = () => undefined;
    api.moveFolder.mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
    moveFolder("b", null);
    moveFolder("a", "b");
    await settled();
    expect(api.moveFolder.mock.calls).toEqual([["v", "b", null]]);
    answer();
    await settled();
    expect(api.moveFolder.mock.calls).toEqual([
      ["v", "b", null],
      ["v", "a", "b"],
    ]);
  });

  it("never leaves two folders in each other when the first move is refused", async () => {
    show([folder("a", { parentId: "b" }), folder("b")]);
    let answer: () => void = () => undefined;
    api.moveFolder.mockRejectedValueOnce(new Error("refused")).mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
    moveFolder("a", null);
    moveFolder("b", "a");
    await settled();
    expect(folders().map((f) => [f.id, f.parentId])).toEqual([
      ["a", null],
      ["b", "a"],
    ]);
    answer();
    await settled();
  });

  it("is sent before the folder it left is deleted", async () => {
    show([folder("a"), folder("b", { parentId: "a" })]);
    let answer: () => void = () => undefined;
    api.moveFolder.mockReturnValue(new Promise<void>((resolve) => (answer = resolve)));
    moveFolder("b", null);
    dropFolder("a");
    await settled();
    expect(api.deleteFolder).not.toHaveBeenCalled();
    answer();
    await settled();
    expect(api.deleteFolder).toHaveBeenCalledWith("v", "a");
  });

  it("waits for a new folder it was put in", async () => {
    show([folder("a")]);
    api.createFolder.mockResolvedValue("real");
    moveFolder("a", addFolder("v", null, "Új"));
    await settled();
    expect(api.moveFolder).toHaveBeenCalledWith("v", "a", "real");
    expect(folders().find((f) => f.id === "a")?.parentId).toBe("real");
  });

  it("is told to Proton later when the folder is still being made", async () => {
    show([folder("b")]);
    let answer: (id: string) => void = () => undefined;
    api.createFolder.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const id = addFolder("v", null, "Új");
    await settled();
    moveFolder(id, "b");
    expect(api.moveFolder).not.toHaveBeenCalled();
    answer("real");
    await settled();
    expect(api.moveFolder).toHaveBeenCalledWith("v", "real", "b");
    expect(folders().find((f) => f.id === "real")?.parentId).toBe("b");
  });
});

describe("moving notes", () => {
  it("shows them in the folder at once and tells Proton about each", async () => {
    show([folder("f")], [note("a"), note("b")]);
    putInFolder(["a", "b"], "f");
    expect(theNote("a")).toMatchObject({ folderId: "f", moving: true });
    await settled();
    expect(api.moveNote.mock.calls).toEqual([
      ["v", "a", "f"],
      ["v", "b", "f"],
    ]);
    expect(theNote("a")?.moving).toBeUndefined();
  });

  it("waits without a connection and goes again with the next save", async () => {
    show([folder("f")], [note("a")]);
    api.moveNote.mockRejectedValueOnce(new api.OfflineError("offline"));
    putInFolder(["a"], "f");
    await settled();
    expect(theNote("a")).toMatchObject({ folderId: "f", moving: true });
    await saveAll();
    expect(api.moveNote).toHaveBeenCalledTimes(1);
    store.set({ offline: false });
    await saveAll();
    expect(api.moveNote).toHaveBeenCalledTimes(2);
    expect(theNote("a")?.moving).toBeUndefined();
  });

  it("waits for a folder Proton refused, and goes when it is made", async () => {
    api.createFolder.mockRejectedValue(new Error("refused"));
    show([], [note("a")]);
    const id = addFolder("v", null, "Levesek");
    await settled();
    putInFolder(["a"], id);
    await settled();
    expect(theNote("a")).toMatchObject({ folderId: id, moving: true });
    api.createFolder.mockResolvedValue("real");
    await retryPlace(id);
    await saveNotes();
    expect(api.moveNote).toHaveBeenCalledWith("v", "a", "real");
    expect(theNote("a")).toMatchObject({ folderId: "real", moving: undefined });
  });

  it("goes to the top of the vault when the folder is gone, and is done with it", async () => {
    show([], [note("a", { folderId: "gone", moving: true })]);
    await saveAll();
    expect(api.moveNote).toHaveBeenCalledWith("v", "a", null);
    expect(theNote("a")).toMatchObject({ folderId: null, moving: undefined });
  });

  it("puts a note in the folder chosen while it was being made", async () => {
    show([folder("f")], [note("n", { itemId: null, local: "dirty" })]);
    let answer: (id: string) => void = () => undefined;
    api.createNote.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    saves.touch("n");
    const saving = saves.flush("n");
    await settled();
    putInFolder(["n"], "f");
    answer("real");
    await saving;
    await settled();
    expect(api.moveNote).toHaveBeenCalledWith("v", "real", "f");
  });
});

describe("a refused move of a note", () => {
  it("puts the note back at once", async () => {
    show([folder("a"), folder("b")], [note("n", { folderId: "a" })]);
    api.moveNote.mockRejectedValue(new Error("refused"));
    putInFolder(["n"], "b");
    await settled();
    expect(theNote("n")).toMatchObject({ folderId: "a", moving: undefined });
    expect(store.current.toast?.kind).toBe("error");
  });

  it("does not undo the move made after it", async () => {
    show([folder("a"), folder("b"), folder("c")], [note("n", { folderId: "a" })]);
    let refuse = (): void => undefined;
    api.moveNote.mockImplementationOnce(() => new Promise((_, reject) => (refuse = () => reject(new Error("refused"))))).mockResolvedValue(undefined);
    putInFolder(["n"], "b");
    await settled();
    putInFolder(["n"], "c");
    refuse();
    await settled();
    expect(theNote("n")).toMatchObject({ folderId: "c", moving: undefined });
    expect(api.moveNote).toHaveBeenLastCalledWith("v", "n", "c");
  });
});

describe("putting back what Proton refused", () => {
  it("goes through what keeps the links, for a folder and for a note", async () => {
    const vaults: string[] = [];
    onUndo((shareId, back) => {
      vaults.push(shareId);
      back();
    });
    show([folder("a"), folder("b")], [note("n", { folderId: "a" })]);
    api.renameFolder.mockRejectedValue(new Error("refused"));
    api.moveNote.mockRejectedValue(new Error("refused"));
    nameFolder("a", "New");
    putInFolder(["n"], "b");
    await settled();
    onUndo((_, back) => back());
    expect(vaults).toEqual(["v", "v"]);
    expect(folders()).toMatchObject([{ name: "a" }, { name: "b" }]);
    expect(theNote("n")?.folderId).toBe("a");
  });
});

describe("trashing several notes", () => {
  it("tells how many went to the trash and brings back the refused one", async () => {
    show([], [note("a"), note("b"), note("c")]);
    api.trashNote.mockImplementation(async (_: string, id: string) => {
      if (id === "b") throw new Error("refused");
    });
    await trashNotes(["a", "b", "c"]);
    expect(store.current.contents.v!.notes.map((n) => n.id)).toEqual(["b"]);
    expect(store.current.toast?.text).toMatch(/: 2$/);
  });

  it("saves the last changes of a note first", async () => {
    show([], [note("a", { text: "új", local: "dirty" })]);
    saves.touch("a");
    await trashNotes(["a"]);
    expect(api.updateNote).toHaveBeenCalledWith("v", "a", "a", "új");
    expect(api.trashNote).toHaveBeenCalledWith("v", "a");
  });
});

describe("saving a note another device changed too", () => {
  const known = [{ title: "a", text: "before" }];

  it("keeps the other text as a note of its own", async () => {
    api.readNote.mockResolvedValue(note("a", { text: "theirs" }));
    api.createNote.mockResolvedValue("b");
    show([], [note("a", { text: "mine", local: "dirty", known })]);
    await saveNotes();
    expect(api.updateNote).toHaveBeenCalledWith("v", "a", "a", "mine");
    const other = store.current.contents.v!.notes.find((n) => n.id !== "a");
    expect(other?.text).toBe("theirs");
    expect(store.current.contents.v!.notes).toHaveLength(2);
  });

  it("makes no copy when the other device changed nothing", async () => {
    api.readNote.mockResolvedValue(note("a", { text: "before" }));
    show([], [note("a", { text: "mine", local: "dirty", known })]);
    await saveNotes();
    expect(api.updateNote).toHaveBeenCalledWith("v", "a", "a", "mine");
    expect(store.current.contents.v!.notes).toHaveLength(1);
  });

  it("writes nothing when the note cannot be read first", async () => {
    api.readNote.mockRejectedValue(new api.OfflineError());
    show([], [note("a", { text: "mine", local: "dirty", known })]);
    await saveNotes();
    expect(api.updateNote).not.toHaveBeenCalled();
    expect(theNote("a")).toMatchObject({ text: "mine", local: "dirty" });
    expect(store.current.offline).toBe(true);
  });
});

describe("saving many notes", () => {
  it("does not save one again that was saved while it waited for its turn", async () => {
    show([], [note("a")]);
    saves.touch("a");
    await saves.flush("a");
    expect(api.updateNote).not.toHaveBeenCalled();
  });

  const many = (count: number): Note[] => Array.from({ length: count }, (_, at) => note(`n${at}`, { local: "dirty" }));

  it("runs the CLI for a few of them at the same time", async () => {
    let [now, most] = [0, 0];
    api.updateNote.mockImplementation(async () => {
      most = Math.max(most, ++now);
      await settled();
      now--;
    });
    show([], many(20));
    await saveNotes();
    expect(api.updateNote).toHaveBeenCalledTimes(20);
    expect(most).toBeLessThanOrEqual(4);
  });

  it("asks nothing more once Proton cannot be reached", async () => {
    api.readNote.mockRejectedValue(new api.OfflineError());
    show([], many(20));
    await saveNotes();
    expect(api.readNote.mock.calls.length).toBeLessThanOrEqual(4);
    await saveNotes();
    expect(api.readNote.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it("goes to the sign-in when nobody is signed in any more", async () => {
    api.readNote.mockRejectedValue(new api.SignedOutError());
    show([], many(1));
    await saveNotes();
    expect(store.current.phase).toBe("login");
    expect(theNote("n0")?.local).toBe("dirty");
  });

  it("makes a new note of one that is gone from the vault", async () => {
    api.readNote.mockRejectedValue(new Error("Error retrieving item"));
    api.createNote.mockResolvedValue("again");
    show([], [note("a", { text: "mine", local: "dirty" })]);
    await saveNotes();
    expect(api.createNote).toHaveBeenCalledWith("v", null, "a", "mine");
    expect(theNote("a")?.itemId).toBe("again");
  });

  it("makes no new note of one the CLI could not open", async () => {
    api.readNote.mockRejectedValue(new Error("Error retrieving item"));
    api.readContent.mockResolvedValue({ notes: [], folders: [], unopened: new Set(["a"]) });
    show([], [note("a", { text: "mine", local: "dirty" })]);
    await saveNotes();
    expect(api.createNote).not.toHaveBeenCalled();
    expect(theNote("a")).toMatchObject({ itemId: "a", local: "failed" });
  });
});

describe("deleting a note whose changes Proton refuses", () => {
  beforeEach(() => {
    api.updateNote.mockRejectedValue(new Error("the note is too long"));
    show([], [note("a", { text: "changed", local: "failed" })]);
  });

  it("keeps it when nobody agreed to lose them", async () => {
    await trashNotes(["a"]);
    expect(theNote("a")?.text).toBe("changed");
    expect(api.trashNote).not.toHaveBeenCalled();
  });

  it("trashes what Proton has when it was agreed to", async () => {
    await trashNotes(["a"], true);
    expect(theNote("a")).toBeUndefined();
    expect(api.trashNote).toHaveBeenCalledWith("v", "a");
  });

  it("brings it back with its changes when the trash is refused too", async () => {
    api.trashNote.mockRejectedValue(new Error("no"));
    await trashNotes(["a"], true);
    expect(theNote("a")?.text).toBe("changed");
  });
});

describe("a note whose vault is gone from Proton", () => {
  const lost = (over: Partial<Note> = {}): Note => note("a", { shareId: "gone", itemId: null, text: "words", local: "dirty", ...over });
  const showLost = (over?: Partial<Note>): void => {
    show([]);
    store.set({ contents: { ...store.current.contents, gone: { folders: [], notes: [lost(over)] } } });
  };

  it("says why it is not saved and asks Proton for nothing", async () => {
    showLost();
    await saveNotes();
    expect(store.current.contents.gone?.notes[0]).toMatchObject({ local: "failed", problem: TEXT.vaultGone });
    expect(api.createNote).not.toHaveBeenCalled();
  });

  it("becomes a new note in the vault it is put in", async () => {
    showLost({ itemId: "old" });
    api.createNote.mockResolvedValue("new");
    rehome("a", "v");
    await settled();
    expect(api.createNote).toHaveBeenCalledWith("v", null, "a", "words");
    expect(store.current.contents.v!.notes).toMatchObject([{ itemId: "new", shareId: "v", local: undefined }]);
    expect(store.current.contents.gone?.notes).toEqual([]);
  });

  it("gets an id of its own, since the old one can come back with the next reading", async () => {
    showLost({ itemId: "a" });
    rehome("a", "v");
    await settled();
    expect(store.current.contents.v!.notes).toHaveLength(1);
    expect(theNote("a")).toBeUndefined();
  });

  it("takes the fields along that have their value", async () => {
    showLost({ itemId: "old", hasFiles: true, fields: [{ name: "Code", kind: "text", value: "12" }, { name: "Key", kind: "hidden", value: "" }] });
    api.createNote.mockResolvedValue("new");
    rehome("a", "v");
    await settled();
    expect(api.createNote).toHaveBeenCalledWith("v", null, "a", "words");
    expect(api.changeField.mock.calls).toEqual([["v", "new", null, { name: "Code", kind: "text", value: "12" }]]);
    expect(store.current.contents.v!.notes).toMatchObject([{ fields: [{ name: "Code", kind: "text", value: "12" }], hasFiles: false }]);
  });

  it("is only taken off this computer when it is deleted", async () => {
    showLost({ itemId: "old", local: "failed" });
    await trashNotes(["a"]);
    expect(store.current.contents.gone?.notes).toEqual([]);
    expect(api.trashNote).not.toHaveBeenCalled();
  });
});

describe("the list of what reached Proton", () => {
  const deeds = (): string[] => store.current.uploads.map(({ deed, thing, name, place }) => `${deed} ${thing} ${name}, ${place}`);

  it("has a saved note with its place", async () => {
    show([folder("Flat")], [note("a", { folderId: "Flat", local: "dirty" })]);
    await saveNotes();
    expect(deeds()).toEqual(["changed note a, V › Flat"]);
  });

  it("has nothing of a save that was refused", async () => {
    show([], [note("a", { local: "dirty" })]);
    api.updateNote.mockRejectedValue(new Error("no"));
    await saveNotes();
    expect(deeds()).toEqual([]);
    expect(theNote("a")).toMatchObject({ local: "failed", problem: "no" });
  });

  it("has a new folder", async () => {
    api.createFolder.mockResolvedValue("f1");
    addFolder("v", null, "Flat");
    await settled();
    expect(deeds()).toEqual(["made folder Flat, V"]);
  });
});

describe("saving a note", () => {
  it("makes a new note of one that was trashed somewhere else", async () => {
    show([], [note("a", { text: "new words", local: "dirty", known: [{ title: "a", text: "" }] })]);
    api.readNote.mockResolvedValue(null);
    api.createNote.mockResolvedValue("b");
    await saveNotes();
    expect(api.updateNote).not.toHaveBeenCalled();
    expect(theNote("a")).toMatchObject({ itemId: "b", text: "new words", local: undefined });
  });

  it("waits while somebody signs in", async () => {
    show([], [note("a", { text: "words", local: "dirty" })]);
    store.set({ signingIn: "browser" });
    await saveNotes();
    expect(api.updateNote).not.toHaveBeenCalled();
    expect(theNote("a")?.local).toBe("dirty");
  });

  it("keeps what was written into Proton's copy of a note whose answer was lost", async () => {
    show([], [note("a", { itemId: null, text: "one", local: "dirty", sent: { title: "a", text: "one", known: [] } }), note("i", { title: "a", text: "one and two", local: "dirty" })]);
    api.readContent.mockResolvedValue({ folders: [], notes: [note("i", { title: "a", text: "one" })] });
    api.createNote.mockResolvedValue("j");
    saves.touch("a");
    await saves.flush("a");
    expect(theNote("a")?.itemId).toBe("i");
    expect(theNote("i")).toMatchObject({ itemId: null, text: "one and two", local: "dirty" });
  });

  it("trashes a new note Proton got, though its answer was lost", async () => {
    show([], [note("a", { itemId: null, text: "one", local: "dirty", sent: { title: "a", text: "one", known: [] } })]);
    api.readContent.mockResolvedValue({ folders: [], notes: [note("i", { title: "a", text: "one" })] });
    await trashNotes(["a"]);
    expect(api.trashNote).toHaveBeenCalledWith("v", "i");
  });
});

describe("a sign-in that is over", () => {
  it("leads to the sign-in page from a move, which waits", async () => {
    show([folder("f")], [note("n")]);
    api.moveNote.mockRejectedValue(new api.SignedOutError("over"));
    putInFolder(["n"], "f");
    await settled();
    expect(store.current.phase).toBe("login");
    expect(theNote("n")).toMatchObject({ folderId: "f", moving: true });
  });

  it("leads there from a folder's new name too", async () => {
    show([folder("f")]);
    api.renameFolder.mockRejectedValue(new api.SignedOutError("over"));
    nameFolder("f", "New");
    await settled();
    expect(store.current.phase).toBe("login");
    expect(folders()).toMatchObject([{ name: "f" }]);
  });
});

describe("a note deleted somewhere else while it was written here", () => {
  it("is told to be a new one", async () => {
    show([], [note("n", { local: "dirty", text: "mine", hasFiles: true })]);
    api.readNote.mockResolvedValue(null);
    api.createNote.mockResolvedValue("m");
    await saveNotes();
    expect(theNote("n")?.itemId).toBe("m");
    expect(store.current.toast?.text).toBe(`${TEXT.madeAgain} n. ${TEXT.withoutFiles}`);
  });

  it("gets its hidden values back from the trash", async () => {
    const secret: ExtraField = { name: "Pin", kind: "hidden", value: "" };
    show([], [note("n", { local: "dirty", text: "mine", fields: [secret] })]);
    api.readNote.mockResolvedValue(null);
    api.readTrashed.mockResolvedValue(note("n", { fields: [{ ...secret, value: "1234" }] }));
    api.createNote.mockResolvedValue("m");
    await saveNotes();
    await settled();
    expect(api.changeField.mock.calls[0]).toContainEqual({ ...secret, value: "1234" });
  });
});

describe("a new note with only a file", () => {
  it("is made in Proton without a title too", async () => {
    show([], [note("n", { itemId: null, title: "", local: "dirty", waiting: [{ id: "c", kind: "attach", name: "a.png", size: 1 }] })]);
    api.createNote.mockResolvedValue("m");
    await saveNotes();
    expect(api.createNote).toHaveBeenCalledWith("v", null, TEXT.untitled, "");
  });
});

describe("a changed vault", () => {
  const vault = () => store.current.vaults.find(({ shareId }) => shareId === "v");
  const withLook = (): void => store.set({ vaults: [{ name: "V", shareId: "v", icon: 1, color: 2 }] });

  it("looks new at once and only what changed is sent", async () => {
    withLook();
    changeVault("v", { icon: 5 });
    expect(vault()).toMatchObject({ name: "V", icon: 5, color: 2 });
    expect(store.current.changing.has("v")).toBe(true);
    await settled();
    expect(api.changeVault.mock.calls).toEqual([["v", { icon: 5 }]]);
    expect(store.current.changing.size).toBe(0);
  });

  it("sends together what changed while an answer was on its way", async () => {
    withLook();
    let answer = (): void => undefined;
    api.changeVault.mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
    changeVault("v", { icon: 5 });
    await settled();
    changeVault("v", { icon: 6 });
    changeVault("v", { color: 7 });
    changeVault("v", { icon: 8 });
    answer();
    await settled();
    expect(api.changeVault.mock.calls).toEqual([["v", { icon: 5 }], ["v", { icon: 8, color: 7 }]]);
    expect(vault()).toMatchObject({ icon: 8, color: 7 });
  });

  it("goes back to what Proton has when it is refused", async () => {
    withLook();
    api.changeVault.mockRejectedValue(new Error("refused"));
    changeVault("v", { name: "New", color: 4 });
    await settled();
    expect(vault()).toMatchObject({ name: "V", icon: 1, color: 2 });
    expect(store.current.toast?.kind).toBe("error");
  });

  it("still sends what was changed after the refused one", async () => {
    withLook();
    let refuse = (_: Error): void => undefined;
    api.changeVault.mockReturnValueOnce(new Promise<void>((_, reject) => (refuse = reject)));
    changeVault("v", { name: "New" });
    await settled();
    changeVault("v", { color: 4 });
    refuse(new Error("refused"));
    await settled();
    expect(api.changeVault.mock.calls).toEqual([["v", { name: "New" }], ["v", { color: 4 }]]);
    expect(vault()).toMatchObject({ name: "V", color: 4 });
  });

  it("sends nothing when nothing is different", async () => {
    withLook();
    changeVault("v", { icon: 1 });
    await settled();
    expect(api.changeVault).not.toHaveBeenCalled();
  });

  it("keeps what was chosen while it was made in Proton", async () => {
    api.createVault.mockResolvedValue("real-v");
    const id = addVault("Trips");
    changeVault(id, { color: 3 });
    await settled();
    expect(api.changeVault.mock.calls).toEqual([["real-v", { color: 3 }]]);
    expect(store.current.vaults.find(({ shareId }) => shareId === "real-v")).toMatchObject({ name: "Trips", color: 3 });
  });
});
