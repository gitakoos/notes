import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Attachment, ExtraField, Note } from "../src/pass/model";

const api = vi.hoisted(() => ({
  changeField: vi.fn(),
  createItem: vi.fn(),
  createNote: vi.fn(),
  detachFile: vi.fn(),
  listAttachments: vi.fn(),
  readContent: vi.fn(),
  readFiles: vi.fn(),
  readItem: vi.fn(),
  readNote: vi.fn(),
  trashNote: vi.fn(),
  updateNote: vi.fn(),
  waitingStore: { keep: vi.fn(), read: vi.fn(), attach: vi.fn(), attachFiles: vi.fn(), drop: vi.fn(), settle: vi.fn(), keepOnly: vi.fn() },
  seenStore: { drop: vi.fn(), keepOnly: vi.fn() },
  localStore: {},
  OfflineError: class OfflineError extends Error {},
  SignedOutError: class SignedOutError extends Error {},
}));
vi.mock("../src/pass/api", () => api);

const { store } = await import("../src/app-store");
const { saveAll, trashNotes } = await import("../src/saving");
const { countUnsaved, INITIAL_STATE } = await import("../src/state");
const { TEXT } = await import("../src/text");
const { attach, changeField, detach, readOne, waitingQueue, writeField } = await import("../src/waiting");

const PIN: ExtraField = { name: "Pin", kind: "hidden", value: "12" };
const file = (id: string, name: string): Attachment => ({ id, name, mime: "", size: 1 });
const note = (over: Partial<Note> = {}): Note => ({ id: "n", itemId: "real", shareId: "v", folderId: null, title: "n", text: "", fields: [], hasFiles: false, created: "", modified: "", ...over });
const show = (over: Partial<Note> = {}, files: Record<string, Attachment[]> = {}): void =>
  store.set({ ...INITIAL_STATE, phase: "ready", account: { id: "a", name: "" }, vaults: [{ name: "V", shareId: "v" }], vaultId: "v", contents: { v: { folders: [], notes: [note(over)] } }, files });
const here = (): Note => store.current.contents.v!.notes[0]!;
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  vi.resetAllMocks();
  waitingQueue.forget("n");
  api.waitingStore.keep.mockResolvedValue(undefined);
  api.waitingStore.drop.mockResolvedValue(undefined);
  api.waitingStore.settle.mockResolvedValue(undefined);
  api.seenStore.drop.mockResolvedValue(undefined);
  api.readItem.mockResolvedValue({ note: note(), files: [] });
  show();
});

describe("a new field", () => {
  it("is there at once and is saved in the background", async () => {
    changeField("n", null, PIN);
    expect(here().waiting).toMatchObject([{ kind: "field", to: PIN }]);
    expect(countUnsaved(store.current)).toBe(1);
    await settled();
    expect(api.changeField.mock.calls).toEqual([["v", "real", null, PIN]]);
    expect(here()).toMatchObject({ fields: [PIN], waiting: undefined });
    expect(countUnsaved(store.current)).toBe(0);
  });

  it("asks Proton for nothing else than that", async () => {
    changeField("n", null, PIN);
    await settled();
    expect(api.readItem).not.toHaveBeenCalled();
    expect(api.readContent).not.toHaveBeenCalled();
  });

  it("waits without a connection and goes with the next save", async () => {
    api.changeField.mockRejectedValueOnce(new api.OfflineError());
    changeField("n", null, PIN);
    await settled();
    expect(store.current.offline).toBe(true);
    expect(here().waiting).toMatchObject([{ to: PIN, mark: undefined }]);
    store.set({ offline: false });
    await saveAll();
    expect(here()).toMatchObject({ fields: [PIN], waiting: undefined });
  });

  it("is not added twice when the answer was lost", async () => {
    api.changeField.mockRejectedValueOnce(new api.OfflineError());
    changeField("n", null, PIN);
    await settled();
    api.readItem.mockResolvedValue({ note: note({ fields: [PIN] }), files: [] });
    store.set({ offline: false });
    await saveAll();
    expect(api.changeField).toHaveBeenCalledTimes(1);
    expect(here()).toMatchObject({ fields: [PIN], waiting: undefined });
  });

  it("stays with the reason when it is refused", async () => {
    api.changeField.mockRejectedValue(new Error("the note is too long"));
    changeField("n", null, PIN);
    await settled();
    expect(here().waiting).toMatchObject([{ to: PIN, mark: "failed", problem: TEXT.tooLong }]);
    expect(store.current.toast?.kind).toBe("error");
  });

  it("goes after its note was made", async () => {
    api.createNote.mockResolvedValue("made");
    show({ itemId: null, local: "draft", title: "" });
    changeField("n", null, PIN);
    await settled();
    expect(api.createNote).toHaveBeenCalledWith("v", null, TEXT.untitled, "");
    expect(api.changeField.mock.calls).toEqual([["v", "made", null, PIN]]);
    expect(here()).toMatchObject({ itemId: "made", fields: [PIN], waiting: undefined });
  });
});

describe("a hidden field that was kept without its value", () => {
  it("is read before it is changed", async () => {
    show({ fields: [{ ...PIN, value: "" }] });
    api.readItem.mockResolvedValue({ note: note({ fields: [PIN] }), files: [] });
    changeField("n", { ...PIN, value: "" }, { ...PIN, value: "34" });
    await settled();
    expect(api.changeField).toHaveBeenCalledWith("v", "real", PIN, { ...PIN, value: "34" });
    expect(here()).toMatchObject({ fields: [{ ...PIN, value: "34" }], waiting: undefined });
  });
});

describe("a deleted field", () => {
  it("is gone at once and tells when Proton deleted it", async () => {
    show({ fields: [PIN] });
    changeField("n", PIN, null);
    expect(store.current.toast).toBeNull();
    await settled();
    expect(here()).toMatchObject({ fields: [], waiting: undefined });
    expect(store.current.toast).toMatchObject({ kind: "ok", text: TEXT.fieldDropped });
  });

  it("comes back as Proton has it when that refuses", async () => {
    const other = { ...PIN, value: "changed elsewhere" };
    show({ fields: [PIN] });
    api.changeField.mockRejectedValue(new Error("The field is not there any more"));
    api.readItem.mockResolvedValue({ note: note({ fields: [other] }), files: [] });
    changeField("n", PIN, null);
    await settled();
    expect(here()).toMatchObject({ fields: [other], waiting: undefined });
    expect(store.current.toast?.kind).toBe("error");
  });
});

describe("an attached file", () => {
  it("is there when its copy is kept, and the copy is that of the file once Proton has it", async () => {
    api.readItem.mockResolvedValue({ note: note({ hasFiles: true }), files: [file("f1", "a.png")] });
    await attach("n", 3, "a.png", 9);
    const { id } = here().waiting![0]!;
    expect(api.waitingStore.keep).toHaveBeenCalledWith("a", id, 3);
    await settled();
    expect(api.waitingStore.attach).toHaveBeenCalledWith("a", id, "v", "real", "a.png");
    expect(here()).toMatchObject({ hasFiles: true, waiting: undefined });
    expect(store.current.files.n).toEqual([file("f1", "a.png")]);
    expect(api.waitingStore.settle).toHaveBeenCalledWith("a", id, "f1");
  });

  it("keeps a new note that is left before the copy is made", async () => {
    show({ itemId: null, local: "draft", title: "" });
    void attach("n", 3, "a.png", 9);
    expect(here().local).toBe("dirty");
    await settled();
  });

  it("is looked for again when its id in Proton could not be read", async () => {
    api.readItem.mockRejectedValueOnce(new Error("no answer"));
    await attach("n", 3, "a.png", 9);
    await settled();
    expect(here().waiting).toMatchObject([{ kind: "attach", tried: true }]);
    api.readItem.mockResolvedValue({ note: note({ hasFiles: true }), files: [file("f1", "a.png")] });
    await saveAll();
    expect(api.waitingStore.attach).toHaveBeenCalledTimes(1);
    expect(store.current.files.n).toEqual([file("f1", "a.png")]);
  });

  it("is not attached at all when it cannot be kept", async () => {
    api.waitingStore.keep.mockRejectedValue(new Error("disk full"));
    await expect(attach("n", 3, "a.png", 9)).rejects.toThrow("disk full");
    expect(here().waiting).toBeUndefined();
  });

  it("can be opened while it waits", async () => {
    store.set({ offline: true });
    await attach("n", 3, "a.png", 9);
    const { id } = here().waiting![0]!;
    api.waitingStore.read.mockResolvedValue(new Uint8Array([1]));
    expect(await readOne(here(), id)).toEqual(new Uint8Array([1]));
    expect(api.waitingStore.read).toHaveBeenCalledWith("a", id);
    expect(api.readFiles).not.toHaveBeenCalled();
  });

  it("goes with its copy when it is deleted before it was sent", async () => {
    store.set({ offline: true });
    await attach("n", 3, "a.png", 9);
    const { id } = here().waiting![0]!;
    detach("n", { id, name: "a.png", mime: "", size: 9 });
    await settled();
    expect(here().waiting).toBeUndefined();
    expect(api.waitingStore.drop).toHaveBeenCalledWith("a", id);
    expect(api.detachFile).not.toHaveBeenCalled();
  });

  it("is deleted in Proton too when it is deleted here while it is sent", async () => {
    let sent = (): void => undefined;
    api.waitingStore.attach.mockReturnValue(new Promise<void>((resolve) => (sent = resolve)));
    api.readItem.mockResolvedValue({ note: note({ hasFiles: true }), files: [file("f1", "a.png")] });
    await attach("n", 3, "a.png", 9);
    await settled();
    detach("n", { id: here().waiting![0]!.id, name: "a.png", mime: "", size: 9 });
    sent();
    await settled();
    expect(api.detachFile).toHaveBeenCalledWith("v", "real", "f1");
    expect(here()).toMatchObject({ hasFiles: false, waiting: undefined });
  });

  it("is not attached twice when the answer was lost", async () => {
    show({ hasFiles: true }, { n: [file("f0", "a.png")] });
    api.waitingStore.attach.mockRejectedValueOnce(new api.OfflineError());
    await attach("n", 3, "a.png", 9);
    await settled();
    api.readItem.mockResolvedValue({ note: note({ hasFiles: true }), files: [file("f0", "a.png"), file("f1", "a.png")] });
    store.set({ offline: false });
    await saveAll();
    expect(api.waitingStore.attach).toHaveBeenCalledTimes(1);
    expect(here().waiting).toBeUndefined();
  });

  it("holds up nothing that was added after it when it is refused", async () => {
    api.waitingStore.attach.mockRejectedValue(new Error("exceeds the maximum allowed size"));
    await attach("n", 3, "a.png", 9);
    changeField("n", null, PIN);
    await settled();
    expect(here().fields).toEqual([PIN]);
    expect(here().waiting).toMatchObject([{ kind: "attach", mark: "failed", problem: TEXT.fileTooBig }]);
  });
});

describe("two files with one name", () => {
  it("both reach Proton when the first is refused at first", async () => {
    api.waitingStore.attachFiles.mockResolvedValueOnce([new Error("something else"), null]);
    api.waitingStore.attach.mockRejectedValueOnce(new Error("something else"));
    api.readItem.mockResolvedValueOnce({ note: note(), files: [] }).mockResolvedValue({ note: note({ hasFiles: true }), files: [file("f2", "a.png")] });
    store.set({ offline: true });
    await attach("n", 3, "a.png", 9);
    await attach("n", 4, "a.png", 9);
    const [first, second] = here().waiting!;
    store.set({ offline: false });
    await saveAll();
    await saveAll();
    expect(api.waitingStore.attach.mock.calls.map(([, id]) => id)).toEqual([first!.id, second!.id, first!.id]);
  });
});

describe("several files of a note", () => {
  const [A, B, C] = [file("f1", "a.png"), file("f2", "b.png"), file("f3", "a.png")];
  const inProton = (...files: Attachment[]) => ({ note: note({ hasFiles: files.length > 0 }), files });
  const waitWith = async (...names: string[]): Promise<string[]> => {
    store.set({ offline: true });
    for (const name of names) await attach("n", 3, name, 9);
    await settled();
    store.set({ offline: false });
    return here().waiting!.map(({ id }) => id);
  };

  it("go with one call and one reading after it", async () => {
    const [a, b, c] = await waitWith("a.png", "b.png", "a.png");
    api.waitingStore.attachFiles.mockResolvedValue([true, true, true]);
    api.readItem.mockResolvedValue(inProton(A!, B!, C!));
    await saveAll();
    expect(api.waitingStore.attachFiles).toHaveBeenCalledOnce();
    expect(api.waitingStore.attachFiles.mock.calls[0]).toMatchObject(["a", "v", "real", [{ id: a, name: "a.png" }, { id: b, name: "b.png" }, { id: c, name: "a.png" }]]);
    expect(api.waitingStore.attach).not.toHaveBeenCalled();
    expect(api.readItem).toHaveBeenCalledOnce();
    expect(here()).toMatchObject({ hasFiles: true, waiting: undefined });
    expect(api.waitingStore.settle.mock.calls).toEqual([["a", a, "f1"], ["a", b, "f2"], ["a", c, "f3"]]);
  });

  it("go on after one that is refused, which stays with its reason", async () => {
    const [a, b, c] = await waitWith("a.png", "b.png", "c.png");
    api.waitingStore.attachFiles.mockResolvedValueOnce([true, new Error("exceeds the maximum allowed size"), null]);
    api.waitingStore.attach.mockImplementation(async (_account: string, id: string) => {
      if (id === b) throw new Error("exceeds the maximum allowed size");
    });
    api.readItem.mockResolvedValue(inProton(A!));
    await saveAll();
    expect(api.waitingStore.attach.mock.calls.map(([, id]) => id)).toEqual([b, c]);
    expect(here().waiting).toMatchObject([{ id: b, mark: "failed", problem: TEXT.fileTooBig }]);
    expect(api.waitingStore.settle).toHaveBeenCalledWith("a", a, "f1");
  });

  it("are not attached twice when the answer was lost", async () => {
    await waitWith("a.png", "b.png");
    api.waitingStore.attachFiles.mockRejectedValueOnce(new api.OfflineError());
    api.readItem.mockResolvedValue(inProton(A!, B!));
    await saveAll();
    expect(api.waitingStore.attachFiles).toHaveBeenCalledOnce();
    expect(api.waitingStore.attach).not.toHaveBeenCalled();
    expect(here().waiting).toBeUndefined();
  });

  it("wait without a connection", async () => {
    await waitWith("a.png", "b.png");
    api.waitingStore.attachFiles.mockRejectedValue(new api.OfflineError());
    api.readItem.mockRejectedValue(new api.OfflineError());
    await saveAll();
    expect(here().waiting).toMatchObject([{ kind: "attach", mark: undefined }, { kind: "attach", mark: undefined }]);
    expect(store.current.offline).toBe(true);
  });
});

describe("a deleted file", () => {
  it("that was refused before is gone without asking Proton", async () => {
    let refuse = (_: Error): void => undefined;
    api.waitingStore.attach.mockReturnValue(new Promise<void>((_, reject) => (refuse = reject)));
    await attach("n", 3, "a.png", 9);
    await settled();
    const { id } = here().waiting![0]!;
    detach("n", { id, name: "a.png", mime: "", size: 9 });
    refuse(new Error("exceeds the maximum allowed size"));
    await settled();
    expect(here().waiting).toBeUndefined();
    expect(api.detachFile).not.toHaveBeenCalled();
    expect(api.waitingStore.drop).toHaveBeenCalledWith("a", id);
  });

  it("is the one in Proton when the list still shows it as it waited", async () => {
    api.readItem.mockResolvedValue({ note: note({ hasFiles: true }), files: [file("f1", "a.png")] });
    await attach("n", 3, "a.png", 9);
    const { id } = here().waiting![0]!;
    await settled();
    detach("n", { id, name: "a.png", mime: "", size: 9 });
    await settled();
    expect(api.detachFile).toHaveBeenCalledWith("v", "real", "f1");
  });

  it("is taken off the list and tells when it is done", async () => {
    show({ hasFiles: true }, { n: [file("f1", "a.png"), file("f2", "b.png")] });
    detach("n", file("f1", "a.png"));
    await settled();
    expect(api.detachFile).toHaveBeenCalledWith("v", "real", "f1");
    expect(store.current.files.n).toEqual([file("f2", "b.png")]);
    expect(store.current.toast).toMatchObject({ kind: "ok", text: TEXT.fileDropped });
  });
});

describe("a note with something that waits", () => {
  it("goes to the trash with it", async () => {
    changeField("n", null, PIN);
    await trashNotes(["n"]);
    expect(api.changeField).toHaveBeenCalledOnce();
    expect(api.trashNote).toHaveBeenCalledWith("v", "real");
  });

  it("stays when that could not be saved and nobody agreed to lose it", async () => {
    api.changeField.mockRejectedValue(new Error("the note is too long"));
    changeField("n", null, PIN);
    await trashNotes(["n"]);
    expect(api.trashNote).not.toHaveBeenCalled();
    expect(store.current.contents.v!.notes).toHaveLength(1);
  });
});

describe("a file whose upload broke off", () => {
  it("has the reason and does not stop the rest while Proton can be reached", async () => {
    api.waitingStore.attach.mockRejectedValue(new api.OfflineError("timed out"));
    await attach("n", 7, "big.mp4", 5);
    await settled();
    expect(here().waiting).toMatchObject([{ kind: "attach", mark: "failed", problem: TEXT.uploadBroke }]);
    expect(store.current.offline).toBe(false);
  });

  it("only waits when Proton cannot be reached", async () => {
    api.waitingStore.attach.mockRejectedValue(new api.OfflineError("timed out"));
    api.readItem.mockRejectedValue(new api.OfflineError("offline"));
    await attach("n", 7, "big.mp4", 5);
    await settled();
    expect(here().waiting).toMatchObject([{ kind: "attach", mark: undefined }]);
    expect(store.current.offline).toBe(true);
  });
});

describe("a new item that is not a note", () => {
  const empty: ExtraField = { name: "API Key", kind: "hidden", value: "", isEmpty: true };
  const filled: ExtraField = { name: "API Key", kind: "hidden", value: "k" };
  const item = { kind: "custom", itemId: null, title: "Shop", local: "draft" } as const;

  it("is made with what was typed in its fields, in one call", async () => {
    api.createItem.mockResolvedValue("made");
    show({ ...item, fields: [empty] });
    changeField("n", empty, filled);
    await settled();
    expect(api.createItem).toHaveBeenCalledTimes(1);
    expect(api.createItem.mock.calls[0]).toMatchObject(["v", null, "custom", "Shop", "", [filled]]);
    expect(api.changeField).not.toHaveBeenCalled();
    expect(here()).toMatchObject({ itemId: "made", fields: [filled], waiting: undefined, local: undefined });
  });

  it("is not made twice when the answer was lost, and its fields are looked for", async () => {
    api.createItem.mockRejectedValueOnce(new api.OfflineError());
    show({ ...item, fields: [empty] });
    changeField("n", empty, filled);
    await settled();
    const inProton = note({ id: "made", itemId: "made", kind: "custom", title: "Shop", fields: [filled] });
    api.readContent.mockResolvedValue({ notes: [inProton], folders: [], unopened: new Set() });
    api.readItem.mockResolvedValue({ note: inProton, files: [] });
    store.set({ offline: false });
    await saveAll();
    expect(api.readContent).toHaveBeenCalledWith("v", ["custom"]);
    expect(api.createItem).toHaveBeenCalledTimes(1);
    expect(api.changeField).not.toHaveBeenCalled();
    expect(here()).toMatchObject({ itemId: "made", waiting: undefined });
  });
});

describe("a new note whose answer was lost", () => {
  it("does not take over another new one that looks the same", async () => {
    const sent = { title: "Same", text: "", known: [] };
    store.set({ ...INITIAL_STATE, phase: "ready", vaults: [{ name: "V", shareId: "v" }], vaultId: "v", contents: { v: { folders: [], notes: [note({ itemId: null, title: "Same", local: "dirty", sent }), note({ id: "second", itemId: "theirs", title: "Same" })] } } });
    api.readContent.mockResolvedValue({ notes: [note({ id: "theirs", itemId: "theirs", title: "Same" })], folders: [], unopened: new Set() });
    api.createNote.mockResolvedValue("mine");
    await saveAll();
    expect(api.createNote).toHaveBeenCalledTimes(1);
    expect(store.current.contents.v!.notes.map(({ itemId }) => itemId)).toEqual(["mine", "theirs"]);
  });
});

describe("what is typed in a field", () => {
  const story: ExtraField = { name: "Story", kind: "text", value: "Once" };
  const longer = { ...story, value: "Once upon" };
  const whole = { ...story, value: "Once upon a time" };

  it("shows at once and goes to Proton as one change when the note is left", async () => {
    show({ fields: [story] });
    writeField("n", story, longer);
    writeField("n", longer, whole);
    await settled();
    expect(here().waiting).toMatchObject([{ from: story, to: whole }]);
    expect(api.changeField).not.toHaveBeenCalled();
    await waitingQueue.flush("n");
    expect(api.changeField.mock.calls).toEqual([["v", "real", story, whole]]);
    expect(here()).toMatchObject({ fields: [whole], waiting: undefined });
  });

  it("waits for its own rest when more is typed while it is sent", async () => {
    show({ fields: [story] });
    writeField("n", story, longer);
    api.changeField.mockImplementationOnce(async () => writeField("n", longer, whole));
    await waitingQueue.flush("n");
    expect(api.changeField).toHaveBeenCalledTimes(1);
    expect(here()).toMatchObject({ fields: [longer], waiting: [{ from: longer, to: whole }] });
    await waitingQueue.flush("n");
    expect(here()).toMatchObject({ fields: [whole], waiting: undefined });
  });
});

describe("a section changed on another device too", () => {
  const SHOP: ExtraField = { name: "Shopping", kind: "text", value: "lemons" };
  const MINE: ExtraField = { ...SHOP, value: "lemons, salt" };
  const THEIRS: ExtraField = { ...SHOP, value: "limes" };

  it("stays as theirs, and the one from here gets a name of its own", async () => {
    show({ fields: [SHOP] });
    api.changeField.mockRejectedValueOnce(new Error("The field is not there any more")).mockResolvedValue(undefined);
    api.readItem.mockResolvedValue({ note: note({ fields: [THEIRS] }), files: [] });
    writeField("n", SHOP, MINE);
    await waitingQueue.flush("n");
    expect(here().fields).toEqual([THEIRS]);
    expect(here().waiting).toMatchObject([{ kind: "field", from: null, to: { ...MINE, name: "Shopping 2" } }]);
    await waitingQueue.flush("n");
    expect(api.changeField).toHaveBeenLastCalledWith("v", "real", null, { ...MINE, name: "Shopping 2" });
    expect(here().fields).toEqual([THEIRS, { ...MINE, name: "Shopping 2" }]);
  });

  it("takes along what was typed while it was on its way", async () => {
    show({ fields: [SHOP] });
    const LATER: ExtraField = { ...MINE, value: "lemons, salt, rice" };
    api.changeField.mockImplementationOnce(async () => {
      writeField("n", MINE, LATER);
      throw new Error("The field is not there any more");
    });
    api.readItem.mockResolvedValue({ note: note({ fields: [THEIRS] }), files: [] });
    writeField("n", SHOP, MINE);
    await waitingQueue.flush("n");
    await waitingQueue.flush("n");
    expect(api.changeField).toHaveBeenCalledTimes(2);
    expect(here()).toMatchObject({ fields: [THEIRS, { ...LATER, name: "Shopping 2" }], waiting: undefined });
  });

  it("does not take the own one for theirs when the answer to it was lost", async () => {
    show({ fields: [SHOP] });
    const LATER: ExtraField = { ...MINE, value: "lemons, salt, rice" };
    api.changeField.mockRejectedValueOnce(new Error("no answer")).mockResolvedValue(undefined);
    api.readItem.mockResolvedValue({ note: note({ fields: [MINE] }), files: [] });
    writeField("n", SHOP, MINE);
    await waitingQueue.flush("n");
    expect(here().waiting).toMatchObject([{ mark: "failed" }]);
    writeField("n", MINE, LATER);
    await waitingQueue.flush("n");
    expect(api.changeField).toHaveBeenLastCalledWith("v", "real", MINE, LATER);
    expect(here()).toMatchObject({ fields: [LATER], waiting: undefined });
  });

  it("is done when they wrote the same", async () => {
    show({ fields: [SHOP] });
    api.changeField.mockRejectedValueOnce(new Error("The field is not there any more"));
    api.readItem.mockResolvedValue({ note: note({ fields: [MINE] }), files: [] });
    writeField("n", SHOP, MINE);
    await waitingQueue.flush("n");
    expect(here()).toMatchObject({ fields: [MINE], waiting: undefined });
  });
});
