import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Note } from "../src/pass/model";

const api = vi.hoisted(() => ({
  attachFiles: vi.fn(),
  closeOpened: vi.fn(),
  createFolder: vi.fn(),
  createVault: vi.fn(),
  exportHost: { open: vi.fn(), note: vi.fn(), file: vi.fn() },
  importNotes: vi.fn(),
  listAttachments: vi.fn(),
  listVaults: vi.fn(),
  pickFolder: vi.fn(),
  readContent: vi.fn(),
  readItem: vi.fn(),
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
const { EVERYTHING } = await import("../src/pass/choice");
const { dropRefused, exportVault, importInto, survey } = await import("../src/transfer");

const file = (id: number, place: string) => ({ id, place, size: 1, created: 1, modified: 2 });
const TEXTS: Record<number, string> = { 1: "# Beds\nsee [[Welcome]]\n![[bed.png]]", 2: "hello" };
const BEDS = file(1, "Garden/Beds.md");
const WELCOME = file(2, "Welcome.md");
const PICTURE = file(3, "bed.png");
const UNUSED = file(4, "unused.png");
const surveyed = (of: ReturnType<typeof file>, files: ReturnType<typeof file>[] = []) => ({ file: of, title: "", length: 10, fitsWhole: true, files });
const SOURCE = { folder: { name: "Vault", files: [BEDS, WELCOME, PICTURE, UNUSED] }, notes: [surveyed(BEDS, [PICTURE]), surveyed(WELCOME)], others: [PICTURE, UNUSED] };
const note = (id: string, over: Partial<Note>): Note => ({ id, itemId: id, shareId: "v", folderId: null, title: id, text: "", modified: "2026-01-02 10:00:00", fields: [], hasFiles: false, ...over }) as Note;
const quiet = { step: () => undefined, rests: () => undefined, isStopped: () => false };

let there: Note[];

/** The files that went to Proton, in order: the note, the file and its name. */
const sentFiles = (): unknown[] => api.attachFiles.mock.calls.flatMap(([, files]) => files.map(({ itemId, fileId, name }: Record<string, unknown>) => [itemId, fileId, name]));

beforeEach(() => {
  vi.resetAllMocks();
  there = [];
  store.set({ ...INITIAL_STATE, vaults: [{ shareId: "v", vaultId: "v", name: "Mine" }] as never, contents: { v: { folders: [], notes: [] } } });
  api.readContent.mockImplementation(async () => ({ folders: [{ id: "f", parentId: null, name: "Garden" }].slice(api.createFolder.mock.calls.length ? 0 : 1), notes: there, unopened: new Set() }));
  api.readPicked.mockImplementation(async (id: number) => new TextEncoder().encode(TEXTS[id]));
  api.createFolder.mockResolvedValue("f");
  api.listAttachments.mockResolvedValue([]);
  api.attachFiles.mockImplementation(async (_: string, files: unknown[]) => files.map(() => true));
  api.importNotes.mockImplementation(async (_: string, notes: unknown[]) => notes.map((_note, index) => `new${index}`));
});

describe("survey", () => {
  it("tells how long each note is and which files are in it, and makes nothing", async () => {
    api.readPicked.mockImplementation(async (id: number) => new TextEncoder().encode(id === 2 ? "x".repeat(25_001) : TEXTS[id]));
    const found = await survey({ name: "Vault", files: [BEDS, WELCOME, PICTURE, file(4, "unused.png")] } as never);
    expect(found.notes).toMatchObject([{ file: BEDS, title: "Beds", files: [PICTURE] }, { file: WELCOME, length: 25_001, fitsWhole: true, files: [] }]);
    expect(api.importNotes).not.toHaveBeenCalled();
  });
});

describe("a note over what Proton takes", () => {
  it("is known before the import", async () => {
    api.readPicked.mockResolvedValue(new TextEncoder().encode("ő".repeat(24_000)));
    expect((await survey({ name: "Vault", files: [WELCOME] } as never)).notes).toMatchObject([{ length: 24_000, fitsWhole: false }]);
  });
});

describe("importInto", () => {
  it("makes nothing when it cannot see what the vault has", async () => {
    api.readContent.mockRejectedValue(new Error("no answer"));
    await expect(importInto(SOURCE as never, EVERYTHING, "v", quiet)).rejects.toThrow(TEXT.refreshFailed);
    expect(api.importNotes).not.toHaveBeenCalled();
  });

  it("sends no note again when it cannot see which ones an error left there", async () => {
    api.importNotes.mockImplementation(async () => {
      api.readContent.mockRejectedValue(new Error("no answer"));
      throw new Error("unexpected answer");
    });
    await expect(importInto(SOURCE as never, EVERYTHING, "v", quiet)).rejects.toThrow(TEXT.refreshFailed);
    expect(api.importNotes).toHaveBeenCalledTimes(1);
  });

  it("leaves no folder behind that Proton did not make, and makes it with the next try", async () => {
    api.createFolder.mockRejectedValueOnce(new Error("not allowed by policy"));
    await expect(importInto(SOURCE as never, EVERYTHING, "v", quiet)).rejects.toThrow();
    expect(store.current.contents.v!.folders).toEqual([]);
    expect(api.importNotes).not.toHaveBeenCalled();
    await importInto(SOURCE as never, EVERYTHING, "v", quiet);
    expect(api.importNotes.mock.calls.at(-1)![1][0].folderId).toBe("f");
  });

  it("waits for a folder that is only here", async () => {
    store.set({ contents: { v: { folders: [{ id: "new-1", parentId: null, name: "Garden", local: "failed" }], notes: [] } } });
    await importInto(SOURCE as never, EVERYTHING, "v", quiet);
    expect(api.createFolder).toHaveBeenCalledTimes(1);
    expect(api.importNotes.mock.calls[0]![1][0].folderId).toBe("f");
  });

  it("takes a long note over whole when that is chosen", async () => {
    api.readPicked.mockResolvedValue(new TextEncoder().encode("x".repeat(30_000)));
    await importInto({ ...SOURCE, notes: [surveyed(WELCOME)] } as never, { ...EVERYTHING, split: "whole" }, "v", quiet);
    expect(api.importNotes.mock.calls[0]![1][0].note).toHaveLength(30_000);
  });

  it("does not send a whole note that Proton would refuse, and tells it", async () => {
    api.readPicked.mockResolvedValue(new TextEncoder().encode("x".repeat(60_000)));
    const result = await importInto({ ...SOURCE, notes: [surveyed(WELCOME)] } as never, { ...EVERYTHING, split: "whole" }, "v", quiet);
    expect(api.importNotes).not.toHaveBeenCalled();
    expect(result.failures).toEqual([{ name: "Welcome.md", why: TEXT.tooLong }]);
  });

  it("makes more notes of a long one, each with the dates and the files of its part", async () => {
    api.readPicked.mockResolvedValue(new TextEncoder().encode(`${"one ".repeat(4000)}\n\n## Two\n![[bed.png]]\n${"two ".repeat(4000)}`));
    await importInto({ ...SOURCE, notes: [surveyed(BEDS, [PICTURE])] } as never, EVERYTHING, "v", quiet);
    expect(api.importNotes.mock.calls[0]![1]).toMatchObject([{ title: "Beds", folderId: "f", modified: 2 }, { title: "Beds (2): Two", folderId: "f", modified: 2 }]);
    expect(sentFiles()).toEqual([["new1", 3, "bed.png"]]);
  });

  it("leaves out a folder and the sort of a file that were not chosen", async () => {
    await importInto(SOURCE as never, { ...EVERYTHING, without: new Set(["Garden"]) }, "v", quiet);
    expect(api.createFolder).not.toHaveBeenCalled();
    expect(api.importNotes.mock.calls[0]![1]).toMatchObject([{ title: "Welcome" }]);
    await importInto(SOURCE as never, { ...EVERYTHING, sorts: new Set() }, "v", quiet);
    expect(api.attachFiles).not.toHaveBeenCalled();
  });

  it("puts the files no note has into one note when that is chosen", async () => {
    const result = await importInto({ ...SOURCE, notes: [surveyed(BEDS, [PICTURE]), surveyed(WELCOME)] } as never, { ...EVERYTHING, unlinked: true }, "v", quiet);
    expect(api.importNotes.mock.calls[0]![1].at(-1)).toMatchObject({ title: TEXT.attachments, note: "", folderId: null });
    expect(sentFiles().at(-1)).toEqual(["new2", 4, "unused.png"]);
    expect(result.left).toBe(0);
  });

  it("tells what it does and how much of each is done", async () => {
    const seen: string[] = [];
    await importInto(SOURCE as never, EVERYTHING, "v", { ...quiet, step: ({ now, counts }) => void seen.push(`${now}: ${counts.map(({ done, total }) => `${done}/${total}`).join(" ")}`) });
    expect(seen).toEqual(["Garden/Beds.md: 0/2", "Welcome.md: 1/2", `${TEXT.importChecks}: 0/1 0/2 0/1`, "Garden: 0/1 0/2 0/1", ": 1/1 0/2 0/1", "Beds: 1/1 0/2 0/1", "bed.png: 1/1 2/2 0/1", ": 1/1 2/2 1/1"]);
  });

  it("counts a note whose files it did not get to as not reached", async () => {
    let isStopped = false;
    api.importNotes.mockImplementation(async (_: string, notes: unknown[]) => {
      isStopped = true;
      return notes.map((_note, index) => `new${index}`);
    });
    expect(await importInto(SOURCE as never, EVERYTHING, "v", { ...quiet, isStopped: () => isStopped })).toMatchObject({ notes: 2, files: 0, rest: 1 });
    expect(api.attachFiles).not.toHaveBeenCalled();
  });

  it("makes the folders, then the notes in them, then attaches what their text shows", async () => {
    const result = await importInto(SOURCE as never, EVERYTHING, "v", quiet);
    expect(api.createFolder.mock.calls[0]).toContain("Garden");
    expect(api.importNotes.mock.calls[0]![1]).toMatchObject([{ title: "Beds", folderId: "f", created: 1, modified: 2 }, { title: "Welcome", note: "hello", folderId: null }]);
    expect(sentFiles()).toEqual([["new0", 3, "bed.png"]]);
    expect(result).toMatchObject({ notes: 2, files: 1, same: 0, left: 1, failures: [] });
  });

  it("does not make a note again, but attaches the file it still lacks", async () => {
    await importInto(SOURCE as never, EVERYTHING, "v", quiet);
    const made = api.importNotes.mock.calls[0]![1] as { title: string; note: string }[];
    const folders = [{ id: "f", parentId: null, name: "Garden" }];
    there = [note("a", { title: made[0]!.title, text: made[0]!.note, folderId: "f" }), note("b", { title: "Welcome", text: "hello" })];
    api.readContent.mockImplementation(async () => ({ folders, notes: there, unopened: new Set() }));
    store.set({ contents: { v: { folders, notes: there } } as never });
    api.importNotes.mockClear();
    api.attachFiles.mockClear();
    const result = await importInto(SOURCE as never, EVERYTHING, "v", quiet);
    expect(api.importNotes).not.toHaveBeenCalled();
    expect(sentFiles()).toEqual([["a", 3, "bed.png"]]);
    expect(result).toMatchObject({ notes: 0, same: 2 });
  });

  it("puts the notes of a folder Proton refuses, and of the folders in it, into the one above", async () => {
    api.createFolder.mockImplementation(async (_: string, _parent: string | null, name: string) => {
      if (name === "Beds") throw new Error("too many folders");
      return "f";
    });
    const source = { ...SOURCE, notes: [surveyed(file(2, "Garden/Beds/Old/Welcome.md"))] };
    const result = await importInto(source as never, EVERYTHING, "v", quiet);
    expect(api.createFolder).toHaveBeenCalledTimes(2);
    expect(api.importNotes.mock.calls[0]![1]).toMatchObject([{ title: "Welcome", folderId: "f" }]);
    expect(store.current.contents.v!.folders.map(({ name }) => name)).toEqual(["Garden"]);
    expect(result).toMatchObject({ notes: 1, failures: [{ name: "Garden/Beds", why: "too many folders" }] });
  });

  it("does not take an item that is not a note for the note", async () => {
    there = [note("a", { kind: "wifi", title: "Welcome", text: "hello" })];
    expect(await importInto({ ...SOURCE, notes: [surveyed(WELCOME)] } as never, EVERYTHING, "v", quiet)).toMatchObject({ notes: 1, same: 0 });
  });

  it("knows a note again that went into the folder above", async () => {
    api.createFolder.mockRejectedValue(new Error("too many folders"));
    there = [note("a", { title: "Welcome", text: "hello" })];
    const source = { ...SOURCE, notes: [surveyed(file(2, "Garden/Welcome.md"))] };
    expect(await importInto(source as never, EVERYTHING, "v", quiet)).toMatchObject({ notes: 0, same: 1 });
    expect(api.importNotes).not.toHaveBeenCalled();
  });

  it("takes over the rest when Proton refuses one note", async () => {
    api.importNotes.mockImplementation(async (_: string, notes: { title: string }[]) => {
      if (notes.some(({ title }) => title === "Welcome")) throw new Error("refused");
      return ["new"];
    });
    const result = await importInto(SOURCE as never, EVERYTHING, "v", quiet);
    expect(result.notes).toBe(1);
    expect(result.failures).toEqual([{ name: "Welcome.md", why: "refused" }]);
  });

  it("does not make a note again that is there although Proton answered with an error", async () => {
    api.importNotes.mockImplementationOnce(async (_: string, notes: { title: string; note: string }[]) => {
      there = [note("w", { title: notes[1]!.title, text: notes[1]!.note })];
      throw new Error("unexpected answer");
    });
    const result = await importInto(SOURCE as never, EVERYTHING, "v", quiet);
    expect(api.importNotes.mock.calls.map(([, notes]) => notes.map(({ title }: Note) => title))).toEqual([["Beds", "Welcome"], ["Beds"]]);
    expect(result).toMatchObject({ notes: 2, failures: [] });
  });

  it("ends with what is done when it is stopped after too many requests", async () => {
    let isStopped = false;
    api.importNotes.mockImplementation(async () => {
      isStopped = true;
      throw new Error("429 Too Many Requests");
    });
    expect(await importInto(SOURCE as never, EVERYTHING, "v", { ...quiet, isStopped: () => isStopped })).toMatchObject({ notes: 0, failures: [] });
  });

  it("goes on without a file whose upload broke off while Proton can be reached", async () => {
    api.attachFiles.mockRejectedValue(new api.OfflineError("offline"));
    api.readItem.mockResolvedValue({ note: null, files: [] });
    expect(await importInto(SOURCE as never, EVERYTHING, "v", quiet)).toMatchObject({ notes: 2, files: 0, rest: 0, failures: [{ name: "bed.png", why: TEXT.uploadBroke }] });
  });

  it("stops at a file when Proton cannot be reached either", async () => {
    api.attachFiles.mockRejectedValue(new api.OfflineError("offline"));
    api.readItem.mockRejectedValue(new api.OfflineError("offline"));
    await expect(importInto(SOURCE as never, EVERYTHING, "v", quiet)).rejects.toBeInstanceOf(api.OfflineError);
  });

  it("stops at once when the connection is lost", async () => {
    api.importNotes.mockRejectedValue(new api.OfflineError("offline"));
    await expect(importInto(SOURCE as never, EVERYTHING, "v", quiet)).rejects.toThrow();
    expect(api.importNotes).toHaveBeenCalledTimes(1);
  });
});

describe("the files of an import", () => {
  const pictures = (count: number, size = 1) => Array.from({ length: count }, (_, at) => ({ ...file(10 + at, `p${at}.png`), size }));
  const sourceWith = (files: ReturnType<typeof file>[]) => {
    api.readPicked.mockResolvedValue(new TextEncoder().encode(files.map(({ place }) => `![[${place}]]`).join("\n")));
    return { folder: { name: "Vault", files: [WELCOME, ...files] }, notes: [surveyed(WELCOME, files)], others: files } as never;
  };
  const tooMany = () => new Error("429 Too Many Requests");
  const runs = (): number[] => api.attachFiles.mock.calls.map(([, files]) => files.length);

  beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] }));
  afterEach(() => void vi.useRealTimers());

  it("go ten at a time", async () => {
    await importInto(sourceWith(pictures(12)), EVERYTHING, "v", quiet);
    expect(runs()).toEqual([10, 2]);
  });

  it("go in smaller parts when they are big", async () => {
    await importInto(sourceWith(pictures(3, 9_000_000)), EVERYTHING, "v", quiet);
    expect(runs()).toEqual([2, 1]);
  });

  it("go on after one Proton refuses, without that one", async () => {
    api.attachFiles.mockResolvedValueOnce([true, new Error("refused"), null]);
    const result = await importInto(sourceWith(pictures(3)), EVERYTHING, "v", quiet);
    expect(sentFiles().slice(3)).toEqual([["new0", 12, "p2.png"]]);
    expect(result).toMatchObject({ files: 2, rest: 0, failures: [{ name: "p1.png", why: "refused" }] });
  });

  it("wait five minutes after too many requests, then go on with what is missing", async () => {
    api.attachFiles.mockResolvedValueOnce([true, tooMany()]);
    const rests: (number | null)[] = [];
    const from = Date.now();
    const work = importInto(sourceWith(pictures(2)), EVERYTHING, "v", { ...quiet, rests: (until) => void rests.push(until && Math.round((until - from) / 60_000)) });
    await vi.advanceTimersByTimeAsync(299_000);
    expect(runs()).toEqual([2]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await work).toMatchObject({ files: 2, failures: [] });
    expect(sentFiles().at(-1)).toEqual(["new0", 11, "p1.png"]);
    expect(rests).toEqual([5, null]);
  });

  it("rest once when several were refused with one call", async () => {
    api.attachFiles.mockResolvedValueOnce([true, tooMany(), tooMany(), tooMany()]);
    const rests = vi.fn();
    const work = importInto(sourceWith(pictures(4)), EVERYTHING, "v", { ...quiet, rests });
    await vi.advanceTimersByTimeAsync(310_000);
    expect(await work).toMatchObject({ files: 4, failures: [] });
    expect(rests).toHaveBeenCalledTimes(2);
  });

  it("are not called failed when a single one arrived although the call broke off", async () => {
    api.attachFiles.mockRejectedValueOnce(new Error("unexpected answer"));
    api.listAttachments.mockResolvedValue([{ name: "p0.png" }]);
    expect(await importInto(sourceWith(pictures(1)), EVERYTHING, "v", quiet)).toMatchObject({ files: 1, failures: [] });
    expect(runs()).toEqual([1]);
  });

  it("wait longer each time Proton refuses again, and give up in the end", async () => {
    api.attachFiles.mockRejectedValue(tooMany());
    const waits: number[] = [];
    const work = importInto(sourceWith(pictures(1)), EVERYTHING, "v", { ...quiet, rests: (until) => void (until && waits.push(Math.round((until - Date.now()) / 60_000))) });
    const ended = expect(work).rejects.toThrow("429");
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    await ended;
    expect(waits).toEqual([5, 10, 15, 30, 30, 30]);
  });

  it("are not sent again when they are there although the call broke off", async () => {
    api.attachFiles.mockRejectedValueOnce(new Error("unexpected answer"));
    api.listAttachments.mockResolvedValue([{ name: "p0.png" }]);
    const result = await importInto(sourceWith(pictures(3)), EVERYTHING, "v", quiet);
    expect(sentFiles().slice(3)).toEqual([["new0", 11, "p1.png"], ["new0", 12, "p2.png"]]);
    expect(runs()).toEqual([3, 1, 1]);
    expect(result).toMatchObject({ files: 3, failures: [] });
  });

  it("are all left out at once when the plan has no attachments", async () => {
    api.attachFiles.mockRejectedValue(new Error("File attachments are not allowed for this account"));
    const result = await importInto(sourceWith(pictures(12)), EVERYTHING, "v", quiet);
    expect(runs()).toEqual([10]);
    expect(result.failures).toHaveLength(12);
    expect(result).toMatchObject({ notes: 1, files: 0, rest: 0 });
  });

  it("are looked up only for a note that has some", async () => {
    const source = sourceWith(pictures(1));
    await importInto(source, EVERYTHING, "v", quiet);
    const made = api.importNotes.mock.calls[0]![1][0] as { title: string; note: string };
    there = [note("a", { title: made.title, text: made.note, hasFiles: true })];
    store.set({ contents: { v: { folders: [], notes: there } } });
    api.listAttachments.mockResolvedValue([{ name: "p0.png" }]);
    api.attachFiles.mockClear();
    expect(await importInto(source, EVERYTHING, "v", quiet)).toMatchObject({ same: 1, files: 0 });
    expect(api.attachFiles).not.toHaveBeenCalled();
  });
});

describe("a vault Proton refused for an import", () => {
  const show = (notes: Note[]): void => store.set({ vaults: [{ shareId: "new-1", name: "Mine", local: "failed" }], contents: { "new-1": { folders: [], notes } } });

  it("goes when nothing is in it", () => {
    show([]);
    dropRefused("new-1");
    expect(store.current.vaults).toEqual([]);
  });

  it("stays with the notes that are only in it", () => {
    show([note("a", { shareId: "new-1", itemId: null })]);
    dropRefused("new-1");
    expect(store.current.contents["new-1"]!.notes).toHaveLength(1);
  });
});

describe("exportVault", () => {
  it("tells how many notes it did not get to when the connection is lost", async () => {
    store.set({ contents: { v: { folders: [], notes: [note("a", {}), note("b", {})] } } });
    api.exportHost.open.mockResolvedValue(1);
    api.exportHost.note.mockResolvedValueOnce(undefined).mockRejectedValue(new api.OfflineError("offline"));
    expect(await exportVault("v", "Mine", quiet)).toMatchObject({ notes: 1, rest: 1, problem: TEXT.offline });
  });

  it("ends when Proton keeps refusing, and tells how many notes it did not get to", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    store.set({ contents: { v: { folders: [], notes: [note("a", { hasFiles: true }), note("b", { hasFiles: true })] } } });
    api.exportHost.open.mockResolvedValue(1);
    api.listAttachments.mockRejectedValue(new Error("429 Too Many Requests"));
    const work = exportVault("v", "Mine", quiet);
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000);
    expect(await work).toMatchObject({ notes: 0, rest: 2, problem: TEXT.tooMany });
    vi.useRealTimers();
  });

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

/** Last, because everything after it is in the time in which nothing is sent. */
describe("importInto after a refusal", () => {
  it("waits when Proton refuses to tell what the vault has, then goes on", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const { rest } = await import("../src/refusals");
    api.readContent.mockImplementationOnce(async () => {
      rest();
      throw new Error("429 Too Many Requests");
    });
    const work = importInto(SOURCE as never, EVERYTHING, "v", quiet);
    await vi.advanceTimersByTimeAsync(320_000);
    expect(await work).toMatchObject({ notes: 2, files: 1, failures: [] });
    vi.useRealTimers();
  });
});
