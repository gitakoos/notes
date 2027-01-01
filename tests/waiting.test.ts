import { describe, expect, it } from "vitest";
import type { Attachment, ExtraField, FieldChange, Note, NoteChange } from "../src/pass/model";
import { asNew, fieldsOf, filesFrom, hasOldSecrets, holdsNew, isBlank, isDone, isMeant, madeWith, markOf, shownFiles, withFieldChange } from "../src/pass/waiting";

const PIN: ExtraField = { name: "Pin", kind: "hidden", value: "12" };
const DOOR: ExtraField = { name: "Door", kind: "hidden", value: "34" };
const SHOP: ExtraField = { name: "Shop", kind: "text", value: "corner" };
const change = (from: ExtraField | null, to: ExtraField | null, over: Partial<FieldChange> = {}): FieldChange => ({ id: "c", kind: "field", from, to, ...over });
const file = (id: string, name = id): Attachment => ({ id, name, mime: "", size: 1 });
const attach = (id: string, over: Partial<NoteChange> = {}): NoteChange => ({ id, kind: "attach", name: `${id}.png`, size: 5, ...over }) as NoteChange;
const detach = (of: Attachment): NoteChange => ({ id: "d", kind: "detach", file: of });
const note = (over: Partial<Note> = {}): Note => ({ id: "n", itemId: "n", shareId: "v", folderId: null, title: "n", text: "", fields: [], hasFiles: false, created: "", modified: "", ...over });

describe("a change of a field that only waits here", () => {
  it("is one change with the one before it", () => {
    expect(withFieldChange([change(null, PIN)], change(PIN, DOOR, { id: "2" }))).toMatchObject([{ id: "c", from: null, to: DOOR }]);
  });

  it("leaves nothing when a new field is deleted again", () => {
    expect(withFieldChange([change(null, PIN)], change(PIN, null))).toEqual([]);
  });

  it("leaves nothing when it gets back what Proton has", () => {
    expect(withFieldChange([change(PIN, DOOR)], change(DOOR, PIN))).toEqual([]);
  });

  it("deletes the field Proton has, not the new value it never got", () => {
    expect(withFieldChange([change(PIN, DOOR)], change(DOOR, null))).toMatchObject([{ from: PIN, to: null }]);
  });

  it("stands after one that is on its way", () => {
    expect(withFieldChange([change(null, PIN, { mark: "pending" })], change(PIN, null, { id: "2" }))).toHaveLength(2);
  });

  it("stands after one Proton may have already", () => {
    expect(withFieldChange([change(null, PIN, { tried: true })], change(PIN, null, { id: "2" }))).toHaveLength(2);
  });

  it("takes the place of a refused one, which is not refused any more", () => {
    expect(withFieldChange([change(null, PIN, { mark: "failed", problem: "no", tried: true })], change(PIN, DOOR))).toEqual([{ ...change(null, DOOR), mark: undefined, problem: undefined, tried: true, sent: PIN }]);
  });

  it("still goes when it was changed back, but Proton may have it", () => {
    expect(withFieldChange([change(DOOR, PIN, { mark: "failed", tried: true })], change(PIN, DOOR))).toMatchObject([{ from: DOOR, to: DOOR, sent: PIN }]);
  });
});

describe("the fields that are shown", () => {
  it("have a new one at the end and a changed one in its place", () => {
    expect(fieldsOf(note({ fields: [PIN], waiting: [change(PIN, DOOR), change(null, SHOP)] }))).toEqual([DOOR, SHOP]);
  });

  it("have a deleted one no more", () => {
    expect(fieldsOf(note({ fields: [PIN, SHOP], waiting: [change(PIN, null)] }))).toEqual([SHOP]);
  });

  it("find a hidden field of the kept copy, which has no value there", () => {
    expect(fieldsOf(note({ fields: [{ ...PIN, value: "" }], waiting: [change(PIN, null)] }))).toEqual([]);
  });

  it("have a new one once when Proton has it already", () => {
    expect(fieldsOf(note({ fields: [PIN], waiting: [change(null, PIN, { tried: true })] }))).toEqual([PIN]);
  });
});

describe("the files that are shown", () => {
  it("are the ones in Proton and the ones that wait, without the deleted ones", () => {
    const { list, rest } = shownFiles(note({ hasFiles: true, waiting: [attach("new"), detach(file("a"))] }), [file("a"), file("b")]);
    expect(list.map(({ id }) => id)).toEqual(["b", "new"]);
    expect(rest).toBeNull();
  });

  it("have the waiting ones while the others are not known", () => {
    expect(shownFiles(note({ hasFiles: true, waiting: [attach("new")] }), undefined)).toMatchObject({ list: [{ id: "new" }], rest: "loading" });
  });
});

describe("a change whose answer was lost", () => {
  it("is done when the new field is there", () => {
    expect(isDone(change(null, PIN), { fields: [PIN], files: [] })).toBe(true);
    expect(isDone(change(null, PIN), { fields: [], files: [] })).toBe(false);
  });

  it("is done when the deleted field is gone", () => {
    expect(isDone(change(PIN, null), { fields: [SHOP], files: [] })).toBe(true);
    expect(isDone(change(PIN, null), { fields: [PIN], files: [] })).toBe(false);
  });

  it("is not done when the field is gone and the new value is not there", () => {
    expect(isDone(change(PIN, DOOR), { fields: [SHOP], files: [] })).toBe(false);
  });

  it("is done when there is a file with the name that was not there before", () => {
    const sent = attach("new", { known: ["old"] });
    expect(isDone(sent, { fields: [], files: [file("old", "new.png")] })).toBe(false);
    expect(isDone(sent, { fields: [], files: [file("old", "new.png"), file("x", "new.png")] })).toBe(true);
  });
});

describe("the mark of a note", () => {
  it("is the worst of all that belongs to it", () => {
    expect(markOf(note())).toBeUndefined();
    expect(markOf(note({ waiting: [attach("a")] }))).toBe("dirty");
    expect(markOf(note({ waiting: [attach("a", { mark: "pending" })] }))).toBe("pending");
    expect(markOf(note({ local: "dirty", waiting: [attach("a", { mark: "failed" })] }))).toBe("failed");
  });
});

describe("a note that becomes a new one", () => {
  it("takes its fields with a value and its waiting files", () => {
    const { fields, hasFiles, waiting } = asNew(note({ fields: [PIN, { ...DOOR, value: "" }], hasFiles: true, waiting: [change(PIN, SHOP), attach("a", { tried: true, known: ["x"] }), detach(file("b"))] }));
    expect(fields).toEqual([]);
    expect(hasFiles).toBe(false);
    expect(waiting).toMatchObject([{ kind: "field", from: null, to: SHOP }, { id: "a", kind: "attach" }]);
    expect(waiting?.[1]?.tried).toBeUndefined();
  });

  it("takes a section that has only a title", () => {
    const section: ExtraField = { name: "Later", kind: "text", value: "", isEmpty: true };
    expect(asNew(note({ fields: [section] })).waiting).toMatchObject([{ kind: "field", from: null, to: section }]);
  });

  it("keeps the empty fields of an item, and names the ones of a section after it", () => {
    const empty: ExtraField = { name: "Host", kind: "text", value: "", isEmpty: true };
    const inSection: ExtraField = { ...PIN, place: "s0", section: "Live" };
    const { fields, waiting } = asNew(note({ kind: "custom", fields: [empty, inSection] }));
    const named = { ...PIN, name: "Live: Pin" };
    expect(fields).toEqual([empty, { ...named, value: "", isEmpty: true }]);
    expect(waiting).toMatchObject([{ from: { ...named, value: "", isEmpty: true }, to: named }]);
  });

  it("keeps the security of a network as a text", () => {
    const security: ExtraField = { name: "security", kind: "text", value: "WPA2", place: "security" };
    expect(madeWith(asNew(note({ kind: "wifi", fields: [security] }))).fields).toEqual([{ name: "Security", kind: "text", value: "WPA2" }]);
  });

  it("is made with all its fields but the fixed ones, which go after it", () => {
    const host: ExtraField = { name: "Host", kind: "text", value: "box" };
    const key: ExtraField = { name: "private-key", kind: "hidden", value: "k", place: "private-key" };
    const parts = asNew(note({ kind: "ssh-key", fields: [key, host] }));
    const made = madeWith(parts);
    expect(made.fields).toMatchObject([host]);
    expect(parts.waiting?.filter(({ id }) => !made.done.has(id))).toMatchObject([{ to: key }]);
  });

  it("would lose nothing that is only deleted", () => {
    expect(holdsNew(note({ waiting: [change(PIN, null), detach(file("b"))] }))).toBe(false);
    expect(holdsNew(note({ waiting: [change(null, PIN)] }))).toBe(true);
  });
});

describe("a hidden value that waited", () => {
  const contents = (waiting?: NoteChange[]) => ({ v: { folders: [], notes: [note({ waiting })] } });

  it("is old once it does not wait any more", () => {
    expect(hasOldSecrets(contents([change(null, PIN)]), contents())).toBe(true);
    expect(hasOldSecrets(contents([change(null, PIN)]), contents([change(null, PIN)]))).toBe(false);
  });

  it("is nothing special when it is a plain field", () => {
    expect(hasOldSecrets(contents([change(null, SHOP)]), contents())).toBe(false);
  });
});

describe("fields with the same name", () => {
  it("are told apart by their section", () => {
    const [test, live] = [{ ...PIN, place: "s0" }, { ...PIN, place: "s1" }];
    expect(isMeant(test, live)).toBe(false);
    expect(fieldsOf(note({ fields: [test, live], waiting: [change(live, { ...live, value: "9" })] }))).toEqual([test, { ...live, value: "9" }]);
  });

  it("are not read again when Proton has them empty", () => {
    expect(isBlank({ ...PIN, value: "" })).toBe(true);
    expect(isBlank({ ...PIN, value: "", isEmpty: true })).toBe(false);
  });
});

describe("the files that go with one call", () => {
  const PICTURES: NoteChange[] = [attach("a", { size: 4 }), attach("b", { size: 4 }), attach("c", { size: 4 })];
  const ids = (waiting: NoteChange[], from: string, files = 10, bytes = 100): string[] => filesFrom(waiting, from, files, bytes).map(({ id }) => id);

  it("begin with the one that is next", () => {
    expect(ids(PICTURES, "b")).toEqual(["b", "c"]);
  });

  it("are not more than one call takes", () => {
    expect(ids(PICTURES, "a", 2)).toEqual(["a", "b"]);
    expect(ids(PICTURES, "a", 10, 8)).toEqual(["a", "b"]);
  });

  it("have a large one alone", () => {
    expect(ids([attach("a", { size: 500 }), attach("b", { size: 4 })], "a")).toEqual(["a"]);
  });

  it("end before one Proton may have and before another change", () => {
    expect(ids([PICTURES[0]!, attach("b", { tried: true })], "a")).toEqual(["a"]);
    expect(ids([PICTURES[0]!, change(null, PIN), PICTURES[1]!], "a")).toEqual(["a"]);
  });
});
